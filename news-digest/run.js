// Точка входа news-digest: node run.js collect|digest [--dry-run]
//   collect — обход источников → дедуп → news_items (дальше в Фазе 1: отбор, метки, срочное) → отчёт
//   digest  — дайджест недели (Фаза 1)
//   --dry-run — без БД и Telegram, отчёт печатается в консоль
// Каждый прогон: строка в news_runs (отчёт), пульс в job_runs (news:<mode>), отчёт в личку владельцу.
const config = require('./config.json');
const { q, close, recordRun, sendTelegram } = require('./lib');
const { formatReport, shouldSendReport, isQuietHours, errorStreak } = require('./publish/report');
const { collectRss } = require('./collectors/rss');
const { storeItems } = require('./pipeline/dedup');

// Сборщики по типу источника: async (source) => [{ url, title, text, image_url, published_at }].
// Тип без сборщика попадает в отчёт как «ждёт сборщика».
const COLLECTORS = { rss: collectRss };
const PARALLEL = 6; // одновременных запросов к источникам
const GN_PAUSE_MS = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MODES = ['collect', 'digest'];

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
async function storeSource(source, fetched, { dryRun }) {
  const base = { id: source.id, name: source.name, type: source.type };
  if (fetched.status !== 'fetched') return { ...base, ...fetched };
  const items = fetched.items;
  if (!items.length) return { ...base, status: 'empty', found: 0, fresh: 0 };
  if (dryRun) return { ...base, status: 'ok', found: items.length, fresh: 0, duplicates: 0, old: 0 };
  try {
    const stats = await storeItems(q, source, items, { maxAgeDays: config.max_age_days });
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
  const direct = config.sources.filter((s) => s.via !== 'google-news');
  const fetched = new Map();
  const gnDone = (async () => {
    for (const s of gn) {
      fetched.set(s.id, await fetchSource(s));
      await sleep(GN_PAUSE_MS);
    }
  })();
  for (let i = 0; i < direct.length; i += PARALLEL) {
    const batch = direct.slice(i, i + PARALLEL);
    const out = await Promise.all(batch.map(fetchSource));
    batch.forEach((s, k) => fetched.set(s.id, out[k]));
  }
  await gnDone;
  for (const s of config.sources) {
    const r = await storeSource(s, fetched.get(s.id), { dryRun });
    console.error(`· ${s.id}: ${r.status}${r.fresh !== undefined ? ` +${r.fresh}` : ''}${r.error ? ` (${r.error})` : ''}`); // прогресс в лог Actions
    report.sources.push(r);
  }
  for (const s of report.sources) if (s.status === 'error') s.errorStreak = errorStreak(s.id, previous);
  const sum = (k) => report.sources.reduce((a, s) => a + (s[k] || 0), 0);
  report.counts = { found: sum('found'), fresh: sum('fresh'), duplicates: sum('duplicates'), old: sum('old'), maxAgeDays: config.max_age_days };
  if (dryRun) report.notes.push(`dry-run: найдено ${report.counts.found} записей, в БД не писали`);
}

async function digest(report) {
  report.notes.push('Дайджест недели появится в Фазе 1.');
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
    await (mode === 'collect' ? collect : digest)(report, { dryRun });
  } catch (e) {
    report.fatal = e.message.slice(0, 300);
  }
  report.finishedAt = new Date();
  const ok = !report.fatal;
  const text = formatReport(report);
  console.log(text);
  if (dryRun) return ok;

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

  if (shouldSendReport(config.report_mode, report)) {
    try {
      await sendTelegram(formatReport(report), { silent: isQuietHours(report.finishedAt) });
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
