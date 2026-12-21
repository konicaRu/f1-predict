const test = require('node:test');
const assert = require('node:assert/strict');
const { findXStatuses, formatStatus, createXEnricher } = require('./xlinks');
const { parseChannel } = require('../collectors/telegram');
const { parseFeed } = require('../collectors/rss');

test('findXStatuses: x.com, twitter.com и зеркала; без повторов; профиль без поста — мимо', () => {
  const found = findXStatuses(
    'см. https://x.com/F1/status/2134722501439897994?s=46 и https://fxtwitter.com/nachez98/status/2130613084884508998',
    'повтор https://twitter.com/F1/status/2134722501439897994 и профиль https://x.com/parabolicaterra?s=11',
  );
  assert.deepEqual(found, [
    { handle: 'F1', id: '2134722501439897994', url: 'https://x.com/F1/status/2134722501439897994' },
    { handle: 'nachez98', id: '2130613084884508998', url: 'https://x.com/nachez98/status/2130613084884508998' },
  ]);
  assert.deepEqual(findXStatuses('', null, 'https://bsky.app/profile/x/post/1'), []);
});

test('formatStatus: автор, текст, цитата; tombstone → null', () => {
  const s = {
    type: 'status',
    text: 'We can confirm\nthe news',
    author: { screen_name: 'ScuderiaFerrari' },
    quote: { type: 'status', text: 'Original', author: { screen_name: 'F1' } },
  };
  assert.equal(formatStatus(s), '[X @ScuderiaFerrari] We can confirm the news [цитирует @F1: Original]');
  assert.equal(formatStatus({ type: 'tombstone', reason: 'deleted' }), null);
  assert.equal(formatStatus(null), null);
});

const fakeFetch = (byId) => async (url) => {
  const id = url.split('/').pop();
  calls.push(id);
  if (!byId[id]) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => ({ status: byId[id] }) };
};
let calls = [];

test('createXEnricher: дописывает текст, кэширует, считает недоступные, держит лимит запросов', async () => {
  calls = [];
  const x = createXEnricher({
    max: 2,
    fetchImpl: fakeFetch({ 1: { type: 'status', text: 'Hello', author: { screen_name: 'a' } } }),
  });
  const items = [
    { text: 'пост', x_links: [{ id: '1' }, { id: '2' }] },
    { text: 'ещё', x_links: [{ id: '1' }] },
    { text: 'третий', x_links: [{ id: '3' }] }, // лимит 2 запроса исчерпан
    { text: 'без ссылок' },
  ];
  await x.enrich(items);
  assert.equal(items[0].text, 'пост\n\n[X @a] Hello');
  assert.equal(items[1].text, 'ещё\n\n[X @a] Hello');
  assert.equal(items[2].text, 'третий');
  assert.deepEqual(calls, ['1', '2']);
  assert.deepEqual(x.stats, { found: 4, added: 2, failed: 1 });
});

test('сборщики: Telegram и RSS сохраняют ссылки на посты X в x_links', () => {
  const html = `<html><div class="tgme_widget_message_wrap"><div data-post="ch/5">
    <div class="tgme_widget_message_text" dir="auto">Заявление <a href="https://x.com/McLarenF1/status/123456789?s=46&amp;t=1">McLaren</a></div>
    <time datetime="2026-12-20T10:00:00+00:00"></time></div></div>`;
  assert.deepEqual(parseChannel(html)[0].x_links, [
    { handle: 'McLarenF1', id: '123456789', url: 'https://x.com/McLarenF1/status/123456789' },
  ]);
  const xml = `<rss><channel><item><title>Ferrari statement</title><link>https://example.com/a</link>
    <description>&lt;blockquote class="twitter-tweet"&gt;&lt;a href="https://twitter.com/ScuderiaFerrari/status/987654321"&gt;pic&lt;/a&gt;&lt;/blockquote&gt;</description>
    <pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate></item>
    <item><title>No links</title><link>https://example.com/b</link><description>plain</description></item></channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items[0].x_links[0].id, '987654321');
  assert.equal(items[1].x_links, undefined);
});
