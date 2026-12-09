const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTriagePrompt, normalizeTriage } = require('./triage');

test('промпт содержит истории и записи, текст обрезан', () => {
  const p = buildTriagePrompt(
    [{ id: 7, source_name: 'BBC Sport', tier: 'trusted', title: 'Norris signs', text: 'x'.repeat(1000) }],
    [{ id: 3, title_ru: 'Норрис продлил контракт' }],
  );
  assert.ok(p.includes('3: Норрис продлил контракт'));
  assert.ok(p.includes('"id":7'));
  assert.ok(!p.includes('x'.repeat(301)));
});

test('normalizeTriage: существующая, новая, не новость, мусор', () => {
  const res = {
    items: [
      { id: 1, is_news: true, story: 3, importance: 4, is_denial: false, refers_to: null },
      { id: 2, is_news: true, story: 'n1', story_title_ru: 'Audi сменила руководителя', importance: 5, refers_to: 'Bild' },
      { id: 3, is_news: false, story: null },
      { id: 4, is_news: true, story: 'n2', story_title_ru: '', importance: 3 }, // новая без заголовка — пропуск
      { id: 99, is_news: true, story: 3 }, // не из пачки
      { id: 1, is_news: false }, // повтор id
      { id: 5, is_news: true, story: 777, importance: 9 }, // неизвестная история, не строка — пропуск
    ],
  };
  const out = normalizeTriage(res, [1, 2, 3, 4, 5], [3]);
  assert.deepEqual(out, [
    { id: 1, is_news: true, story: 3, newKey: null, title_ru: null, importance: 4, is_denial: false, refers_to: null },
    { id: 2, is_news: true, story: null, newKey: 'n1', title_ru: 'Audi сменила руководителя', importance: 5, is_denial: false, refers_to: 'Bild' },
    { id: 3, is_news: false },
  ]);
});

test('normalizeTriage: битый ответ → пусто, важность вне диапазона → 2', () => {
  assert.deepEqual(normalizeTriage(null, [1], []), []);
  const [d] = normalizeTriage({ items: [{ id: 1, is_news: true, story: 'n1', story_title_ru: 'T', importance: 0 }] }, [1], []);
  assert.equal(d.importance, 2);
});
