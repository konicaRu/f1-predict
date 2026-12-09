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

// Сколько прогонов подряд (включая текущий) источник падал. previous — отчёты прошлых прогонов, новые первыми.
function errorStreak(sourceId, previous) {
  let n = 1;
  for (const rep of previous) {
    const s = (rep.sources || []).find((x) => x.id === sourceId);
    if (!s || s.status !== 'error') break;
    n++;
  }
  return n;
}

function hasProblems(report) {
  return Boolean(report.fatal) || (report.llm?.failed || 0) > 0 || report.sources.some((s) => s.status === 'error' || s.status === 'empty');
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
    // Части появляются по мере готовности конвейера: сбор (Фаза 1, шаги 1–2) → отбор → истории → отправка.
    if (counts.fresh !== undefined) {
      const parts = [`${counts.fresh} новых`, `${counts.duplicates} дублей отброшено`];
      if (counts.old) parts.push(`${counts.old} старше ${counts.maxAgeDays} дн`);
      if (counts.processed !== undefined) parts.push(`нейросеть разобрала ${counts.processed}, из них новостей ${counts.news}`);
      else if (counts.news !== undefined) parts.push(`${counts.news} признаны новостями`);
      lines.push(`Записи: ${parts.join(' · ')}`);
    }
    const fresh = sources.filter((s) => s.fresh > 0).sort((a, b) => b.fresh - a.fresh);
    if (fresh.length) lines.push(`Новые по источникам: ${fresh.map((s) => `${s.name} ${s.fresh}`).join(' · ')}`);
    if (counts.storiesNew !== undefined) {
      const l = counts.labels || {};
      lines.push(
        `Истории: ${counts.storiesNew} новых · ${counts.storiesUpdated} обновлено · метки: 🟢${l.confirmed || 0} 🟡${l.trusted || 0} 🟠${l.rumour || 0} 🔴${l.denied || 0}`,
      );
    }
    if (counts.sent !== undefined) {
      const changes = counts.labelChanges ? ` · ${counts.labelChanges} смен меток` : '';
      lines.push(`Отправлено: ${counts.sent} ${mode === 'digest' ? 'историй в дайджесте' : 'срочных'}${changes}`);
    }
  }
  if (llm && llm.primary + llm.fallback + llm.failed > 0) {
    lines.push(`Нейросеть: ${llm.primary + llm.fallback} запросов · фолбэк ${llm.fallback} · сбоев ${llm.failed}`);
    for (const e of llm.errors || []) lines.push(`  ❌ ${e.slice(0, 300)}`);
    for (const [why, n] of Object.entries(llm.fallbackReasons || {})) lines.push(`  ↪️ фолбэк ×${n}: ${why}`);
  }
  for (const n of notes) lines.push(`ℹ️ ${n}`);
  return lines.join('\n');
}

module.exports = { formatReport, shouldSendReport, hasProblems, isQuietHours, errorStreak, fmtMsk, BROKEN_STREAK };
