// Точка входа news-digest: node run.js collect|digest [--dry-run]
//   collect — обход источников → (Фаза 1: дедуп, отбор, метки, срочное) → отчёт о прогоне
//   digest  — дайджест недели (Фаза 1)
//   --dry-run — без БД и Telegram, отчёт печатается в консоль
// Каждый прогон: строка в news_runs (отчёт), пульс в job_runs (news:<mode>), отчёт в личку владельцу.
const config = require('./config.json');
const { q, close, recordRun, sendTelegram } = require('./lib');
const { formatReport, shouldSendReport, isQuietHours } = require('./publish/report');

// Сборщики по типу источника: async (source) => [{ url, title, text, image_url, published_at }].
// Фаза 0 — пусто: все источники в отчёте как «ждут сборщика». Фаза 1 добавит rss.
const COLLECTORS = {};

const MODES = ['collect', 'digest'];

async function collect(report) {
  for (const source of config.sources) {
    const collector = COLLECTORS[source.type];
    if (!collector) {
      report.sources.push({ id: source.id, name: source.name, type: source.type, status: 'pending' });
      continue;
    }
    try {
      const items = await collector(source);
      report.sources.push({ id: source.id, name: source.name, type: source.type, status: items.length ? 'ok' : 'empty', items: items.length });
    } catch (e) {
      report.sources.push({ id: source.id, name: source.name, type: source.type, status: 'error', error: e.message.slice(0, 200) });
    }
  }
  if (!Object.keys(COLLECTORS).length) report.notes.push('Фаза 0: каркас работает, сборщики появятся в Фазе 1.');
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
    await (mode === 'collect' ? collect : digest)(report);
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
