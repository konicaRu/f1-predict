// Отчёт о прогоне агента для владельца (решение D12 в PLAN.md): что опрошено, с каким результатом,
// что извлечено, ошибки. Чистые функции — без сети и БД, покрыты report.test.js.

const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const BROKEN_STREAK = 3; // столько прогонов подряд с ошибкой — источник считаем сломанным

// МСК = UTC+3 круглый год (в России нет перехода на летнее время).
function fmtMsk(date) {
  const d = new Date(date.getTime() + 3 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// Тихие часы проекта 23:00-10:00 МСК (как у тревог в workflow): отчёт приходит, но без звука.
function isQuietHours(date) {
  const h = (date.getUTCHours() + 3) % 24;
  return h >= 23 || h < 10;
}

function hasProblems(report) {
  return Boolean(report.fatal) || report.sources.some((s) => s.status === 'error' || s.status === 'empty');
}

// every — после каждого прогона; errors — только когда что-то не так. daily — Фаза 4 (пока как every).
function shouldSendReport(reportMode, report) {
  if (reportMode === 'errors') return hasProblems(report);
  return true;
}

function formatReport(report) {
  const { mode, startedAt, finishedAt, sources = [], counts, llm, notes = [], fatal } = report;
  const secs = Math.max(0, Math.round((finishedAt - startedAt) / 1000));
  const lines = [`🛠 Прогон news:${mode} · ${fmtMsk(startedAt)} МСК · ${secs} с`];
  if (fatal) lines.push(`💥 Прогон упал: ${fatal}`);

  const polled = sources.filter((s) => s.status !== 'pending');
  const by = (st) => sources.filter((s) => s.status === st);
  if (polled.length) {
    lines.push(
      `Источники: ${polled.length} опрошено · ✅ ${by('ok').length} · ⚠️ ${by('empty').length} пусто · ❌ ${by('error').length} ошибка`,
    );
    for (const s of by('error')) {
      const streak = s.errorStreak >= BROKEN_STREAK ? ` · ❗ сломан ${s.errorStreak} прогонов подряд` : '';
      lines.push(`  ❌ ${s.name} — ${s.error}${streak}`);
    }
    for (const s of by('empty')) lines.push(`  ⚠️ ${s.name} — 0 записей`);
  }
  const pending = by('pending');
  if (pending.length) {
    const types = [...new Set(pending.map((s) => s.type))].join(', ');
    lines.push(`⏸ ${pending.length} источников ждут сборщика (${types})`);
  }

  if (counts) {
    lines.push(`Записи: ${counts.fresh} новых · ${counts.duplicates} дублей отброшено · ${counts.news} признаны новостями`);
    const l = counts.labels || {};
    lines.push(
      `Истории: ${counts.storiesNew} новых · ${counts.storiesUpdated} обновлено · метки: 🟢${l.confirmed || 0} 🟡${l.trusted || 0} 🟠${l.rumour || 0} 🔴${l.denied || 0}`,
    );
    lines.push(`Отправлено: ${counts.sent} ${mode === 'digest' ? 'в дайджесте' : 'срочных'}`);
  }
  if (llm) lines.push(`Нейросеть: Gemini ${llm.primary} запросов · фолбэк ${llm.fallback} · картинки ${llm.images}`);
  for (const n of notes) lines.push(`ℹ️ ${n}`);
  return lines.join('\n');
}

module.exports = { formatReport, shouldSendReport, hasProblems, isQuietHours, fmtMsk, BROKEN_STREAK };
