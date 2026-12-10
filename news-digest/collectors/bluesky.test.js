const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFeed } = require('./bluesky');

const author = { did: 'did:plc:abc', handle: 'chrismedlandf1.bsky.social' };
const FEED = {
  feed: [
    { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k1', author,
      record: { text: 'Hearing Cadillac will confirm its second driver next week.\nMore soon.', createdAt: '2026-12-09T10:00:00Z' },
      embed: { $type: 'app.bsky.embed.images#view', images: [{ thumb: 'https://cdn.bsky.app/t1.jpg' }] } } },
    { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k2', author,
      record: { text: '', createdAt: '2026-12-09T11:00:00Z' },
      embed: { $type: 'app.bsky.embed.external#view', external: { title: 'Why Ferrari is rethinking 2027', description: 'Analysis', thumb: 'https://cdn.bsky.app/t2.jpg' } } } },
    { reason: { $type: 'app.bsky.feed.defs#reasonRepost' }, post: { uri: 'at://x/app.bsky.feed.post/9', author: { handle: 'other' }, record: { text: 'repost' } } },
    { post: { uri: 'at://did:plc:abc/app.bsky.feed.post/3k3', author, record: { text: '  ', createdAt: '2026-12-09T12:00:00Z' } } },
  ],
};

test('parseFeed: свой пост, пост-ссылка; репост и пустой пропущены', () => {
  const items = parseFeed(FEED);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    url: 'https://bsky.app/profile/chrismedlandf1.bsky.social/post/3k1',
    title: 'Hearing Cadillac will confirm its second driver next week.',
    text: 'Hearing Cadillac will confirm its second driver next week.\nMore soon.',
    image_url: 'https://cdn.bsky.app/t1.jpg',
    published_at: new Date('2026-12-09T10:00:00Z'),
  });
  assert.equal(items[1].title, 'Why Ferrari is rethinking 2027');
  assert.equal(items[1].text, 'Why Ferrari is rethinking 2027\nAnalysis');
  assert.equal(items[1].image_url, 'https://cdn.bsky.app/t2.jpg');
});

test('parseFeed: пустой ответ', () => {
  assert.deepEqual(parseFeed({}), []);
  assert.deepEqual(parseFeed(null), []);
});
