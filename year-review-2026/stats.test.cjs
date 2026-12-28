const test = require('node:test');
const assert = require('node:assert');
const { build } = require('./stats.cjs');

const at = (iso) => String(Date.parse(iso) / 1000);
const msg = (id, uid, text, iso, extra = {}) => ({ id, type: 'message', from: uid, from_id: uid, date_unixtime: at(iso), text_entities: [{ type: 'plain', text }], ...extra });
const run = (messages, labels = {}) => build({ messages }, { joy: [], sad: [], pasted: [], ...labels }, { a: 'А', b: 'Б' });

test('год считается по Москве, пересылки и ответы Алисы не свои посты', () => {
  const s = run([
    msg(1, 'a', 'ещё 2025', '2025-12-31T20:59:00Z'), msg(2, 'a', 'уже 2026', '2025-12-31T21:01:00Z'),
    msg(3, 'a', 'чужое', '2026-02-01T10:00:00Z', { forwarded_from: 'Канал' }), msg(4, 'b', '@alisa отвечает: да', '2026-02-01T10:00:00Z'),
  ]);
  assert.equal(s.total, 1); assert.equal(s.forwards, 1); assert.equal(s.people[0].night, 1);
});

test('команды: доля от всех упоминаний, младшие быки не Ред Булл', () => {
  const s = run([
    msg(1, 'a', 'Маки и Феррари рядом', '2026-02-01T10:00:00Z'), msg(2, 'a', 'мак хорош', '2026-02-01T10:00:00Z'),
    msg(3, 'b', 'младшие быки', '2026-02-01T10:00:00Z'), msg(4, 'b', 'сгоняем в мак за кофе', '2026-02-01T10:00:00Z'),
  ], { notTeam: [4] });
  assert.deepEqual(s.teams, [['Макларен', 2, 50], ['Феррари', 1, 25], ['Рейсинг Буллз', 1, 25]]);
});

test('в самый крупный пост не идут цитата, ссылка и вставленная статья', () => {
  const s = run([
    msg(1, 'a', 'статья '.repeat(50), '2026-02-01T10:00:00Z'),
    msg(2, 'b', 'моё мнение https://example.com/very/long/link', '2026-02-01T10:00:00Z', { text_entities: [{ type: 'blockquote', text: 'цитата '.repeat(20) }, { type: 'plain', text: 'моё мнение https://example.com/very/long/link' }] }),
  ], { pasted: [1] });
  assert.deepEqual([s.longest[0].id, s.longest[0].text], [2, 'моё мнение']);
});
