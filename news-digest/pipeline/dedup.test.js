const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUrl, titleHash, prepare } = require('./dedup');

test('normalizeUrl: без трекинга и якоря, нужные параметры остаются', () => {
  assert.equal(
    normalizeUrl('https://WWW.Example.com/a?id=5&utm_source=rss&utm_medium=x#top'),
    'https://www.example.com/a?id=5',
  );
  assert.equal(normalizeUrl('не url'), 'не url');
});

test('titleHash: регистр, пунктуация и диакритика не важны', () => {
  assert.equal(titleHash('Pérez: «Ich bin bereit!»'), titleHash('perez ich bin bereit'));
  assert.notEqual(titleHash('Norris wins'), titleHash('Piastri wins'));
});

test('prepare: старые, дубли внутри ленты, кандидаты', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  const items = [
    { url: 'https://a.b/1', title: 'One', published_at: new Date('2026-12-09T08:00:00Z') },
    { url: 'https://a.b/1?utm_source=x', title: 'One again', published_at: null }, // тот же URL
    { url: 'https://a.b/2', title: 'ONE!', published_at: null }, // тот же заголовок
    { url: 'https://a.b/3', title: 'Old', published_at: new Date('2026-12-01T00:00:00Z') },
    { url: 'https://a.b/4', title: 'Fresh, no date', published_at: null },
  ];
  const out = prepare(items, { maxAgeDays: 3, now });
  assert.equal(out.old, 1);
  assert.equal(out.duplicates, 2);
  assert.deepEqual(out.candidates.map((c) => c.url), ['https://a.b/1', 'https://a.b/4']);
  assert.ok(out.candidates.every((c) => c.title_hash.length === 40));
});
