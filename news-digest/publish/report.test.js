const test = require('node:test');
const assert = require('node:assert/strict');
const { formatReport, shouldSendReport, isQuietHours, digestDue, errorStreak, fmtMsk } = require('./report');

const started = new Date('2026-12-09T09:17:00Z'); // 12:17 МСК
const finished = new Date('2026-12-09T09:17:48Z');

test('fmtMsk: UTC+3 и русский месяц', () => {
  assert.equal(fmtMsk(started), '09 дек 12:17');
  assert.equal(fmtMsk(new Date('2026-12-31T22:30:00Z')), '01 янв 01:30');
});

test('полный отчёт: источники, ошибки, счётчики, нейросеть', () => {
  const text = formatReport({
    mode: 'collect',
    startedAt: started,
    finishedAt: finished,
    sources: [
      { name: 'BBC', status: 'ok', type: 'rss' },
      { name: 'Speedweek', status: 'error', error: 'HTTP 403', errorStreak: 1, type: 'rss' },
      { name: 'Bild', status: 'error', error: 'таймаут', errorStreak: 3, type: 'rss' },
      { name: 'Blick', status: 'empty', type: 'rss' },
      { name: 'IG McLaren', status: 'pending', type: 'instagram' },
    ],
    counts: { fresh: 63, duplicates: 41, news: 9, storiesNew: 2, storiesUpdated: 3, labels: { confirmed: 1, trusted: 2, rumour: 2 }, sent: 1 },
    llm: { primary: 5, fallback: 1, failed: 1, errors: ['gemini-3.5-flash: HTTP 429'], fallbackReasons: { 'gemini-3.5-flash-lite: HTTP 503: overloaded': 1 } },
  });
  const lines = text.split('\n');
  assert.equal(lines[0], '🛠 Прогон news:collect · 09 дек 12:17 МСК · 48 с');
  assert.ok(text.includes('Источники: 4 опрошено · ✅ 1 · ⚠️ 1 пусто · ❌ 2 ошибка'));
  assert.ok(text.includes('  ❌ Speedweek — HTTP 403\n'));
  assert.ok(text.includes('  ❌ Bild — таймаут · ❗ сломан 3 прогонов подряд'));
  assert.ok(!text.includes('Blick'));
  assert.ok(text.includes('⏸ 1 источников ждут сборщика (instagram)'));
  assert.ok(text.includes('Записи: 63 новых · 41 дублей отброшено · 9 признаны новостями'));
  assert.ok(text.includes('метки: 🟢1 🟡2 🟠2 🔴0'));
  assert.ok(text.includes('Отправлено: 1 срочных'));
  assert.ok(text.includes('Нейросеть: 6 запросов · фолбэк 1 · сбоев 1\n  ❌ gemini-3.5-flash: HTTP 429\n  ↪️ фолбэк ×1: gemini-3.5-flash-lite: HTTP 503: overloaded'));
});

test('падение прогона видно второй строкой', () => {
  const text = formatReport({ mode: 'digest', startedAt: started, finishedAt: finished, sources: [], fatal: 'БД недоступна' });
  assert.equal(text.split('\n')[1], '💥 Прогон упал: БД недоступна');
});

test('режим errors: молчим при разовой ошибке и пустом источнике; шлём при сломанном источнике или падении', () => {
  const base = { mode: 'collect', startedAt: started, finishedAt: finished };
  assert.equal(shouldSendReport('errors', { ...base, sources: [{ status: 'ok' }] }), false);
  assert.equal(shouldSendReport('errors', { ...base, sources: [{ status: 'error', errorStreak: 1 }] }), false);
  assert.equal(shouldSendReport('errors', { ...base, sources: [{ status: 'empty' }] }), false);
  assert.equal(shouldSendReport('errors', { ...base, sources: [{ status: 'error', errorStreak: 3 }] }), true);
  assert.equal(shouldSendReport('errors', { ...base, sources: [], llm: { failed: 1 } }), true);
  assert.equal(shouldSendReport('errors', { ...base, sources: [], fatal: 'x' }), true);
  assert.equal(shouldSendReport('every', { ...base, sources: [{ status: 'ok' }] }), true);
});

test('тихие часы 21:00-10:00 МСК', () => {
  assert.equal(isQuietHours(new Date('2026-12-09T17:59:00Z')), false); // 20:59 МСК
  assert.equal(isQuietHours(new Date('2026-12-09T18:00:00Z')), true); // 21:00
  assert.equal(isQuietHours(new Date('2026-12-09T03:17:00Z')), true); // 06:17
  assert.equal(isQuietHours(new Date('2026-12-09T06:59:00Z')), true); // 09:59
  assert.equal(isQuietHours(new Date('2026-12-09T07:00:00Z')), false); // 10:00
});

test('digestDue: с пятницы 00:00 МСК, раз в неделю, опоздавший — догоняет', () => {
  const thu = new Date('2026-12-17T20:59:00Z'); // чт 23:59 МСК
  const fri = new Date('2026-12-17T21:00:00Z'); // пт 00:00 МСК
  const sentSat = new Date('2026-12-12T00:37:00Z'); // прошлый дайджест, сб 03:37 МСК
  assert.equal(digestDue(thu, sentSat), false);
  assert.equal(digestDue(fri, sentSat), true);
  assert.equal(digestDue(new Date('2026-12-21T07:00:00Z'), sentSat), true); // пн — всё ещё должен
  assert.equal(digestDue(new Date('2026-12-19T07:00:00Z'), new Date('2026-12-18T07:00:00Z')), false); // сб, в пт ушёл
  assert.equal(digestDue(fri, null), true);
});

test('отчёт сбора без нейросети: только записи, без списка по источникам', () => {
  const text = formatReport({
    mode: 'collect',
    startedAt: started,
    finishedAt: finished,
    sources: [
      { id: 'bbc', name: 'BBC', status: 'ok', fresh: 2 },
      { id: 'race', name: 'The Race', status: 'ok', fresh: 5 },
      { id: 'blick', name: 'Blick', status: 'ok', fresh: 0 },
    ],
    counts: { fresh: 7, duplicates: 3, old: 40, maxAgeDays: 3 },
  });
  assert.ok(text.includes('Записи: 7 новых · 3 дублей отброшено · 40 старше 3 дн'));
  assert.ok(!text.includes('Новые по источникам'));
  assert.ok(!text.includes('Истории'));
  assert.ok(!text.includes('Отправлено'));
});

test('errorStreak: считает подряд идущие падения, обрывается на успехе', () => {
  const prev = [
    { sources: [{ id: 'x', status: 'error' }] },
    { sources: [{ id: 'x', status: 'error' }] },
    { sources: [{ id: 'x', status: 'ok' }] },
    { sources: [{ id: 'x', status: 'error' }] },
  ];
  assert.equal(errorStreak('x', prev), 3);
  assert.equal(errorStreak('y', prev), 1);
  assert.equal(errorStreak('x', []), 1);
});

test('ленты X: отложенные — не ошибка, полное молчание — проблема', () => {
  const report = {
    mode: 'collect',
    startedAt: started,
    finishedAt: finished,
    sources: [
      { id: 'bbc', name: 'BBC', type: 'rss', status: 'ok', fresh: 1 },
      { id: 'x_a', name: 'A', type: 'x', status: 'ok', tried: true, fresh: 1 },
      { id: 'x_b', name: 'B', type: 'x', status: 'postponed', tried: true, error: 'HTTP 500' },
      { id: 'x_c', name: 'C', type: 'x', status: 'postponed' },
    ],
  };
  const text = formatReport(report);
  assert.ok(text.includes('Источники: 2 опрошено'));
  assert.ok(text.includes('Ленты X: 1 из 2 прочитано · всего 3'));
  assert.equal(shouldSendReport('errors', report), false);
  assert.equal(shouldSendReport('errors', { ...report, xDown: true }), true);
});
