const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStatuses, pickXSources, xFeedsDown, collectX } = require('./x');

const post = (id, text, extra = {}) => ({
  type: 'status', id, text, author: { screen_name: 'NobleF1' }, created_at: 'Fri Dec 18 17:18:43 +0000 2026',
  replying_to: null, reposted_by: null, media: {}, ...extra,
});

test('parseStatuses: свои посты; репосты, ответы другим, эмодзи и чужие — пропущены', () => {
  const items = parseStatuses({ results: [
    post('1', 'Ferrari news\nDetails', { media: { photos: [{ url: 'https://pbs.twimg.com/1.jpg' }] } }),
    post('2', 'repost', { reposted_by: { screen_name: 'NobleF1' } }),
    post('3', 'reply', { replying_to: { screen_name: 'someone' } }),
    post('4', 'thread goes on', { replying_to: { screen_name: 'noblef1' } }),
    post('5', '🚨 😈'),
    post('6', 'alien', { author: { screen_name: 'other' } }),
    post('7', 'Look', { quote: { type: 'status', text: 'We confirm', author: { screen_name: 'ScuderiaFerrari' } } }),
    { type: 'tombstone' },
  ] }, 'noblef1');
  assert.deepEqual(items.map((i) => i.url.split('/').pop()), ['1', '4', '7']);
  assert.deepEqual(items[0], {
    url: 'https://x.com/NobleF1/status/1', title: 'Ferrari news', text: 'Ferrari news\nDetails',
    image_url: 'https://pbs.twimg.com/1.jpg', published_at: new Date('2026-12-18T17:18:43Z'),
  });
  assert.equal(items[2].text, 'Look\n[цитирует @ScuderiaFerrari: We confirm]');
  assert.deepEqual(parseStatuses(null, 'x'), []);
});

const src = (...ids) => ids.map((id) => ({ id, handle: id, type: 'x' }));

test('pickXSources: первыми — не читанные и давние, не больше max', () => {
  const previous = [
    { sources: [{ id: 'a', tried: true }, { id: 'b' }] },
    { sources: [{ id: 'b', tried: true }] },
  ];
  assert.deepEqual(pickXSources(src('a', 'b', 'c'), previous, 2).map((s) => s.id), ['c', 'b']);
});

test('xFeedsDown: только если молчат все ленты все прогоны подряд', () => {
  const bad = [{ type: 'x', tried: true, status: 'postponed' }, { type: 'x', status: 'postponed' }];
  const good = [...bad, { type: 'x', tried: true, status: 'empty' }];
  const prev = Array(5).fill({ sources: bad });
  assert.equal(xFeedsDown(bad, prev), true);
  assert.equal(xFeedsDown(good, prev), false);
  assert.equal(xFeedsDown(bad, prev.slice(1)), false);
  assert.equal(xFeedsDown(bad, [{ sources: good }, ...prev]), false);
});

test('collectX: два отказа подряд — остальные отложены без запроса', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    const h = url.split('/').at(-2);
    asked.push(h);
    return h === 'a' ? { ok: true, json: async () => ({ results: [] }) } : { ok: false, status: 500 };
  };
  const out = await collectX(src('a', 'b', 'c', 'd'), [], { pauseMs: 0, fetchImpl });
  assert.deepEqual(asked, ['a', 'b', 'c']);
  assert.deepEqual(out.get('a'), { status: 'fetched', items: [], tried: true });
  assert.deepEqual(out.get('c'), { status: 'postponed', error: 'HTTP 500', tried: true });
  assert.deepEqual(out.get('d'), { status: 'postponed' });
});
