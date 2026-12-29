const test = require('node:test');
const assert = require('node:assert');
const { build } = require('./league.cjs');

const ids = 'abcdefghijkl'.split('');
const drivers = Object.fromEntries(ids.map((id) => [id, { name: `X ${id.toUpperCase()}`, team: id < 'c' ? 'Mercedes' : 'Ferrari' }]));
const top = (s) => s.split('');
const races = [
  { id: 1, round: 10, name: 'Belgian Grand Prix', deadline: '2026-07-01T10:00:00Z', res: top('abcdefghij') },
  { id: 2, round: 11, name: 'Hungarian Grand Prix', deadline: '2026-07-08T10:00:00Z', res: top('bacdefghik') },
];
const pred = (name, race, order, points, exact, created = '2026-06-30T10:00:00Z') => ({ name, race, positions: top(order), points, exact, created });

test('награды без бота, ничья засчитана обоим, бот против людей', () => {
  const s = build(races, [
    pred('Один', 1, 'abcdefghij', 131, 10), pred('GridBot', 1, 'bacdefghij', 90, 8),
    pred('Один', 2, 'abcdefghij', 60, 7, '2026-07-08T09:48:00Z'), pred('Два', 2, 'abcdefghij', 60, 7), pred('GridBot', 2, 'bacdefghik', 131, 10),
  ], drivers);
  assert.deepEqual(s.kings, [['Один', 2], ['Два', 1]]);
  assert.deepEqual(s.bot, { wins: 1, duels: 2 });
  assert.equal(s.humanPreds, 3); assert.deepEqual(s.first.drivers, [['A', 3, 100]]); assert.deepEqual(s.first.teams, [['Мерседес', 3, 100]]);
  assert.deepEqual(s.underrated, [['K', 2]]);
  const one = s.users[0];
  assert.equal(one.name, 'GridBot'); assert.equal(s.users[1].lastMinute, 12); assert.deepEqual(s.users[1].overBot, [1, 2]);
});

test('любимчик: чаще в тройке, при равенстве — чаще первым; пропущенная гонка пустая', () => {
  const u = build(races, [pred('Один', 1, 'cabdefghij', 50, 1)], drivers).users[0];
  assert.deepEqual(u.favorite, { name: 'C', n: 1 }); assert.deepEqual(u.best, { track: 'Спа', points: 50, exact: 1 });
  assert.deepEqual(u.chart, [['Спа', 50], ['Будапешт', null]]);
});
