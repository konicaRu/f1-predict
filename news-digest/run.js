// Точка входа news-digest: node run.js collect|digest|llmcheck [--dry-run]
//   collect  — сбор → дедуп → news_items → нейросеть: отбор и истории → метки → (днём) смена меток, срочное,
//              дайджест недели, если пора → отчёт (только при проблемах)
//   digest   — дайджест недели вручную (до digest_size историй за 7 дней) → отчёт
// Тихие часы 21:00-10:00 МСК: сообщений нет вовсе, отложенное уходит первым дневным прогоном.
//   llmcheck — пробный запрос к каждой модели из цепочек (диагностика квот/доступа) → отчёт
//   --dry-run — только сбор, без БД, нейросети и Telegram; отчёт в консоль
// Каждый прогон: строка в news_runs (отчёт), пульс в job_runs (news:<mode>); отчёт в личку — по report_mode.
const config = require('./config.json');
const { q, close, recordRun, sendTelegram, optEnv } = require('./lib');
const { createLlm } = require('./pipeline/llm');
const { runTriage } = require('./pipeline/triage');
const { sendUrgent, sendLabelChanges, sendDigest } = require('./publish/news');
const { formatReport, shouldSendReport, isQuietHours, digestDue, errorStreak } = require('./publish/report');
const { collectRss } = require('./collectors/rss');
const { collectTelegram } = require('./collectors/telegram');
const { collectBluesky } = require('./collectors/bluesky');
const { collectX, xFeedsDown } = require('./collectors/x');
const { storeItems } = require('./pipeline/dedup');
const { createXEnricher } = require('./pipeline/xlinks');

// Сборщики по типу источника: async (source) => [{ url, title, text, image_url, published_at }].
// Ленты X (type x) — отдельно, collectX: у них общий лимит и очередь.
// Тип без сборщика попадает в отчёт как «ждёт сборщика».
const COLLECTORS = { rss: collectRss, telegram: collectTelegram, bluesky: collectBluesky };
const PARALLEL = 6; // одновременных запросов к источникам
const GN_PAUSE_MS = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MODES = ['collect', 'digest', 'llmcheck'];
const sourcesById = Object.fromEntries(config.sources.map((s) => [s.id, s]));
const llm = createLlm({ geminiKey: optEnv('GEMINI_API_KEY'), githubToken: optEnv('GITHUB_TOKEN') });

// Новости — тем же ботом в личку (в тихие часы не вызывается).
const sendNews = (text) => sendTelegram(text, { html: true });
const MSK_DAY_START = `date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`;

// Один источник: только сеть. Ошибка источника не роняет прогон, а идёт в отчёт.
async function fetchSource(source) {
  const collector = COLLECTORS[source.type];
  if (!collector) return { status: 'pending' };
  try {
    return { status: 'fetched', items: await collector(source) };
  } catch (e) {
    return { status: 'error', error: e.message.slice(0, 200) };
  }
}

// Запись в БД — строго по очереди: у pg одно соединение, а ретрай обрыва в q() закрывает его
// и убивал бы параллельные запросы соседних источников (живьём 2026-12-09: 4 источника разом).
async function storeSource(source, fetched, { dryRun, enrich }) {
  const base = { id: source.id, name: source.name, type: source.type };
  if (fetched.tried) base.tried = true; // очередь лент X (pickXSources)
  if (fetched.status !== 'fetched') return { ...base, ...fetched };
  const items = fetched.items;
  if (!items.length) return { ...base, status: 'empty', found: 0, fresh: 0 };
  if (dryRun) return { ...base, status: 'ok', found: items.length, fresh: 0, duplicates: 0, old: 0 };
  try {
    const stats = await storeItems(q, source, items, { maxAgeDays: config.max_age_days, enrich });
    return { ...base, status: 'ok', ...stats };
  } catch (e) {
    return { ...base, status: 'error', found: items.length, error: `запись в БД: ${e.message.slice(0, 180)}` };
  }
}

async function collect(report, { dryRun }) {
  const previous = dryRun
    ? []
    : (await q(`select report from news_runs where mode = 'collect' order by started_at desc limit 5`)).rows.map((r) => r.report);
  // Google News отвечает 429 на частые запросы — его источники по одному с паузой, остальные параллельно.
  const gn = config.sources.filter((s) => s.via === 'google-news');
  const xs = config.sources.filter((s) => s.type === 'x');
  const direct = config.sources.filter((s) => s.via !== 'google-news' && s.type !== 'x');
  const fetched = new Map();
  const gnDone = (async () => {
    for (const s of gn) {
      fetched.set(s.id, await fetchSource(s));
      await sleep(GN_PAUSE_MS);
    }
  })();
  const xDone = collectX(xs, previous, { max: config.x_per_run });
  for (let i = 0; i < direct.length; i += PARALLEL) {
    const batch = direct.slice(i, i + PARALLEL);
    const out = await Promise.all(batch.map(fetchSource));
    batch.forEach((s, k) => fetched.set(s.id, out[k]));
  }
  await gnDone;
  for (const [id, r] of await xDone) fetched.set(id, r);
  const x = createXEnricher();
  for (const s of config.sources) {
    const r = await storeSource(s, fetched.get(s.id), { dryRun, enrich: x.enrich });
    console.error(`· ${s.id}: ${r.status}${r.fresh !== undefined ? ` +${r.fresh}` : ''}${r.error ? ` (${r.error})` : ''}`); // прогресс в лог Actions
    report.sources.push(r);
  }
  for (const s of report.sources) if (s.status === 'error') s.errorStreak = errorStreak(s.id, previous);
  report.xDown = xFeedsDown(report.sources, previous);
  const sum = (k) => report.sources.reduce((a, s) => a + (s[k] || 0), 0);
  report.counts = { found: sum('found'), fresh: sum('fresh'), duplicates: sum('duplicates'), old: sum('old'), maxAgeDays: config.max_age_days };
  if (x.stats.found) report.counts.x = x.stats;
  if (dryRun) {
    report.notes.push(`dry-run: найдено ${report.counts.found} записей, в БД не писали`);
    return;
  }

  // Нейросеть: отбор новых записей и склейка историй, затем метки (внутри runTriage).
  const tri = await runTriage({ q, llm, config, sourcesById });
  report.counts.news = tri.news;
  report.counts.processed = tri.processed;
  report.counts.storiesNew = tri.storiesNew;
  report.counts.storiesUpdated = tri.storiesUpdated;
  report.counts.labels = {};
  if (tri.touched.length) {
    const { rows } = await q(`select label, count(*)::int n from news_stories where id = any($1) group by label`, [tri.touched]);
    for (const r of rows) report.counts.labels[r.label] = r.n;
  }
  const { rows: [{ n: left }] } = await q(`select count(*)::int n from news_items where is_news is null`);
  if (left) report.notes.push(`не разобрано нейросетью: ${left} записей — уйдут в следующий прогон`);

  if (isQuietHours(new Date())) {
    report.notes.push('тихие часы — сообщения отложены до 10:00 МСК');
    return;
  }
  report.counts.labelChanges = await sendLabelChanges({ q, sourcesById, send: sendNews });
  report.counts.sent = await sendUrgent({ q, llm, config, sourcesById, send: sendNews });

  // Дайджест недели — здесь, а не отдельным кроном: тот GitHub запускал с опозданием на часы, в том числе ночью.
  const { rows: [{ last }] } = await q(`select max(started_at) last from news_runs where mode = 'digest' and ok`);
  if (digestDue(new Date(), last)) {
    const d = { mode: 'digest', startedAt: new Date(), sources: [], notes: ['из ежечасного сбора'] };
    d.counts = { sent: await sendDigest({ q, llm, config, sourcesById, send: sendNews }) };
    d.finishedAt = new Date();
    await q('insert into news_runs (mode, started_at, finished_at, ok, report) values ($1, $2, $3, true, $4)', [
      'digest', d.startedAt, d.finishedAt, JSON.stringify(d),
    ]);
    report.counts.digest = d.counts.sent;
  }
}

async function digest(report, { dryRun }) {
  if (dryRun) return report.notes.push('dry-run: дайджест не собирается');
  if (isQuietHours(new Date())) return report.notes.push('тихие часы — дайджест уйдёт днём из сбора');
  report.counts = { sent: await sendDigest({ q, llm, config, sourcesById, send: sendNews }) };
}

// Диагностика: каждая модель из цепочек отдельно — видно, у какой кончилась квота или нет доступа.
async function llmcheck(report) {
  const models = [...new Set([...config.llm.triage, ...config.llm.summary])];
  for (const m of models) {
    const probe = createLlm({ geminiKey: optEnv('GEMINI_API_KEY'), githubToken: optEnv('GITHUB_TOKEN') });
    const t = Date.now();
    try {
      await probe.ask([m], 'Reply with JSON {"ok": true}');
      report.notes.push(`✅ ${m} — ${Date.now() - t} мс`);
    } catch (e) {
      report.notes.push(`❌ ${m} — ${e.message.replace(/^все модели недоступны — /, '').slice(0, 200)}`);
    }
  }
}

async function main() {
  const mode = process.argv[2];
  const dryRun = process.argv.includes('--dry-run');
  if (!MODES.includes(mode)) {
    console.error(`usage: node run.js ${MODES.join('|')} [--dry-run]`);
    process.exit(2);
  }
  const report = { mode, startedAt: new Date(), sources: [], notes: [] };
  try {
    await { collect, digest, llmcheck }[mode](report, { dryRun });
  } catch (e) {
    report.fatal = e.message.slice(0, 300);
  }
  report.finishedAt = new Date();
  if (mode !== 'llmcheck') report.llm = llm.stats;
  const ok = !report.fatal;
  // Отчёт в Telegram: не в тихие часы; о проблеме (кроме падения) — не чаще раза в сутки МСК.
  let sendReport = !dryRun && mode !== 'llmcheck' && !isQuietHours(report.finishedAt) && shouldSendReport(config.report_mode, report);
  if (sendReport && !report.fatal && config.report_mode === 'errors') {
    try {
      const { rows } = await q(`select 1 from news_runs where started_at >= ${MSK_DAY_START} and report->>'reportSent' = 'true' limit 1`);
      sendReport = rows.length === 0;
    } catch {
      /* БД недоступна — отчёт всё равно шлём */
    }
  }
  report.reportSent = sendReport;
  const text = formatReport(report);
  console.log(text);
  if (dryRun) return ok;
  if (mode === 'llmcheck') {
    // Диагностика — не прогон агента: без news_runs/job_runs, только отчёт.
    await close();
    await sendTelegram(text);
    return ok;
  }

  try {
    await q('insert into news_runs (mode, started_at, finished_at, ok, report) values ($1, $2, $3, $4, $5)', [
      mode,
      report.startedAt,
      report.finishedAt,
      ok,
      JSON.stringify(report),
    ]);
  } catch (e) {
    console.error(`news_runs: ${e.message}`);
    report.fatal = report.fatal || `не записан отчёт в БД: ${e.message.slice(0, 200)}`;
  }
  await recordRun(`news:${mode}`, !report.fatal, report.fatal ? [report.fatal] : []);
  await close();

  if (sendReport) {
    try {
      await sendTelegram(formatReport(report));
    } catch (e) {
      console.error(`отчёт в Telegram не отправлен: ${e.message}`);
      return false;
    }
  }
  return !report.fatal;
}

main().then(
  (ok) => process.exit(ok ? 0 : 1),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
