// Сборщик публичных Telegram-каналов через веб-превью t.me/s/<канал> — без ключей и аккаунта.
// parseChannel — чистая функция (тесты в telegram.test.js), collectTelegram — сеть.
const { cleanText } = require('./rss');
const { findXStatuses } = require('../pipeline/xlinks');

const UA = 'Mozilla/5.0 (compatible; F1NewsDigest/1.0; +https://github.com/konicaRu/f1-predict)';
const TIMEOUT_MS = 20000;
const MAX_TEXT = 1500;
const TITLE_CHARS = 140;

// Первая строка поста — заголовок (обрезаем по слову), весь текст — анонс.
function titleOf(text) {
  const first = text.split(/\n/)[0].trim() || text;
  if (first.length <= TITLE_CHARS) return first;
  const cut = first.slice(0, TITLE_CHARS);
  return cut.slice(0, cut.lastIndexOf(' ') > 60 ? cut.lastIndexOf(' ') : TITLE_CHARS) + '…';
}

// → [{ url, title, text, image_url, published_at }]; посты без текста (только фото/видео) пропускаем —
// их подписи нет, а распознавание картинок — Фаза 3.
function parseChannel(html) {
  const items = [];
  const blocks = html.split(/(?=<div class="tgme_widget_message_wrap)/).slice(1);
  for (const b of blocks) {
    const post = (b.match(/data-post="([^"]+)"/) || [])[1];
    if (!post) continue;
    const m = b.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!m) continue;
    // <br> → перевод строки, чтобы отделить заголовок от текста; остальное чистит cleanText.
    const lines = m[1].split(/<br\s*\/?>/i).map(cleanText).filter(Boolean);
    if (!lines.length) continue;
    const text = lines.join('\n');
    const dt = (b.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
    const date = dt ? new Date(dt) : null;
    const img = (b.match(/tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/) || [])[1] || null;
    const item = {
      url: `https://t.me/${post}`,
      title: titleOf(lines[0]),
      text: text.slice(0, MAX_TEXT),
      image_url: img,
      published_at: date && !Number.isNaN(date.getTime()) ? date : null,
    };
    // Ссылки на посты X — в href (текст ссылки часто просто слово); текст подставит pipeline/xlinks.
    const x = findXStatuses(m[1].replace(/&amp;/g, '&'));
    if (x.length) item.x_links = x;
    items.push(item);
  }
  return items;
}

async function collectTelegram(source) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`https://t.me/s/${source.channel}`, { headers: { 'User-Agent': UA }, signal: ac.signal });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'таймаут' : `сеть: ${e.cause?.code || e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  if (!html.includes('tgme_channel_info')) throw new Error('канал не найден или закрыт превью');
  return parseChannel(html);
}

module.exports = { collectTelegram, parseChannel, titleOf };
