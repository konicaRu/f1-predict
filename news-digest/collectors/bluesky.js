// Сборщик Bluesky: лента автора через публичный API (public.api.bsky.app) — без ключей и аккаунта.
// parseFeed — чистая функция (тесты в bluesky.test.js), collectBluesky — сеть.
const { titleOf } = require('./telegram');
const { findXStatuses } = require('../pipeline/xlinks');

const API = 'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed';
const UA = 'F1NewsDigest/1.0 (+https://github.com/konicaRu/f1-predict)';
const TIMEOUT_MS = 20000;
const MAX_TEXT = 1500;

// Ссылка на пост: at://did/app.bsky.feed.post/<rkey> → https://bsky.app/profile/<handle>/post/<rkey>
function postUrl(post) {
  const rkey = String(post.uri || '').split('/').pop();
  return `https://bsky.app/profile/${post.author?.handle || post.author?.did}/post/${rkey}`;
}

// → [{ url, title, text, image_url, published_at }]. Репосты чужого (есть reason) пропускаем — это не
// слова автора; ответы отсекает filter=posts_no_replies. Пост без текста, но со ссылкой — берём заголовок
// ссылки; совсем пустой — пропускаем.
function parseFeed(json) {
  const items = [];
  for (const entry of (json && json.feed) || []) {
    if (entry.reason) continue;
    const post = entry.post || {};
    const rec = post.record || {};
    const embed = post.embed || {};
    const ext = embed.external || embed.media?.external || null;
    const images = embed.images || embed.media?.images || [];
    const own = String(rec.text || '').trim();
    const linkText = ext ? [ext.title, ext.description].filter(Boolean).join('\n') : '';
    const text = [own, linkText].filter(Boolean).join('\n').trim();
    if (!text) continue;
    const date = rec.createdAt ? new Date(rec.createdAt) : null;
    const item = {
      url: postUrl(post),
      title: titleOf(own || ext.title),
      text: text.slice(0, MAX_TEXT),
      image_url: images[0]?.thumb || ext?.thumb || null,
      published_at: date && !Number.isNaN(date.getTime()) ? date : null,
    };
    const facetLinks = (rec.facets || []).flatMap((f) => (f.features || []).map((x) => x.uri));
    const x = findXStatuses(ext?.uri, ...facetLinks, own);
    if (x.length) item.x_links = x;
    items.push(item);
  }
  return items;
}

async function collectBluesky(source) {
  const url = `${API}?filter=posts_no_replies&limit=30&actor=${encodeURIComponent(source.handle)}`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ac.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'таймаут' : `сеть: ${e.cause?.code || e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).replace(/\s+/g, ' ').slice(0, 120)}`);
  return parseFeed(await res.json());
}

module.exports = { collectBluesky, parseFeed, postUrl };
