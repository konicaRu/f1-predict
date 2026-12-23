// Тихие часы 21:00-10:00 МСК — единые для всех проектов владельца (решение 2026-12-23).
// Крону верить нельзя: GitHub запускает прогоны с опозданием на часы, поэтому время
// проверяем в момент отправки. Те же границы — в news-digest/publish/report.js, watchdog/checks.ts,
// admin-notify/format.ts и в шагах «Тревога админу» трёх workflow.
function isQuietHours(date = new Date()) {
  const h = (date.getUTCHours() + 3) % 24; // МСК = UTC+3 круглый год
  return h >= 21 || h < 10;
}

module.exports = { isQuietHours };
