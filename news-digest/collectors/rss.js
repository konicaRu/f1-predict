// Сборщик RSS 2.0 / Atom без зависимостей (YAGNI, D11): ленты изданий простые, полноценный
// XML-парсер не нужен. parseFeed — чистая функция (тесты в rss.test.js), collectRss — сеть.

const { findXStatuses } = require('../pipeline/xlinks');
const UA = 'Mozilla/5.0 (compatible; F1NewsDigest/1.0; +https://github.com/konicaRu/f1-predict)';
const TIMEOUT_MS = 20000;
const MAX_TEXT = 1500; // анонса хватает нейросети; полный текст статей не храним

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function unwrapCdata(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

// Текст элемента: CDATA → сущности → без HTML-тегов → схлопнутые пробелы.
function cleanText(raw) {
  if (!raw) return '';
  let s = unwrapCdata(raw);
  s = decodeEntities(s); // в RSS HTML часто экранирован: &lt;p&gt; → <p>
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s); // двойное экранирование (&amp;amp;) встречается
  return s.replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}

function attr(block, name, attrName) {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${attrName}=["']([^"']+)["'][^>]*>`, 'i'));
  return m ? decodeEntities(m[1]) : '';
}

function parseDate(s) {
  const d = new Date(cleanText(s));
  return Number.isNaN(d.getTime()) ? null : d;
}

function atomLink(block) {
  const links = [...block.matchAll(/<link\s[^>]*>/gi)].map((m) => m[0]);
  const alt = links.find((l) => /rel=["']alternate["']/i.test(l)) || links.find((l) => !/rel=/i.test(l)) || links[0];
  const m = alt && alt.match(/href=["']([^"']+)["']/i);
  return m ? decodeEntities(m[1]) : '';
}

function imageOf(block) {
  return (
    attr(block, 'media:content', 'url') ||
    attr(block, 'media:thumbnail', 'url') ||
    (/<enclosure\s[^>]*type=["']image/i.test(block) ? attr(block, 'enclosure', 'url') : '') ||
    null
  );
}

// → [{ url, title, text, image_url, published_at }]
function parseFeed(xml) {
  const items = [];
  const isAtom = !/<item[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blocks = xml.match(isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const b of blocks) {
    const title = cleanText(tag(b, 'title'));
    const url = isAtom ? atomLink(b) : cleanText(tag(b, 'link')) || cleanText(tag(b, 'guid'));
    if (!title || !/^https?:\/\//i.test(url)) continue;
    // YouTube (Atom) кладёт описание видео в media:description.
    const raw = isAtom ? tag(b, 'summary') || tag(b, 'content') || tag(b, 'media:description') : tag(b, 'description') || tag(b, 'content:encoded');
    const text = cleanText(raw);
    const date = isAtom
      ? parseDate(tag(b, 'published') || tag(b, 'updated'))
      : parseDate(tag(b, 'pubDate') || tag(b, 'dc:date'));
    const item = { url, title, text: text.slice(0, MAX_TEXT), image_url: imageOf(b), published_at: date };
    const x = findXStatuses(url, decodeEntities(unwrapCdata(raw))); // встроенные посты X — текст подставит pipeline/xlinks
    if (x.length) item.x_links = x;
    items.push(item);
  }
  return items;
}

// Google News: заголовок «Текст - Издание», а анонс — это тот же заголовок со ссылкой. Чистим оба.
function cleanGoogleNews(item, sourceName) {
  const m = item.title.match(/^(.*\S)\s+[-–—]\s+([^-–—]+)$/);
  const title = m ? m[1] : item.title;
  const text = item.text && !item.text.startsWith(title.slice(0, 40)) ? item.text : '';
  return { ...item, title, text };
}

// Один повтор: на 429 (Google News ограничивает частоту) — через 15 с, на сетевой сбой/таймаут/5xx — через 3 с.
// 403/404 и «не RSS» не повторяем: это не временное.
async function collectRss(source) {
  try {
    return await fetchAndParse(source);
  } catch (e) {
    const wait = e.message === 'HTTP 429' ? 15000 : /^(сеть|таймаут|HTTP 5)/.test(e.message) ? 3000 : 0;
    if (!wait) throw e;
    await new Promise((r) => setTimeout(r, wait));
    return fetchAndParse(source);
  }
}

async function fetchAndParse(source) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(source.url, {
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5' },
      signal: ac.signal,
      redirect: 'follow',
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'таймаут' : `сеть: ${e.cause?.code || e.message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(xml)) throw new Error('ответ не RSS/Atom (формат сменился?)');
  const items = parseFeed(xml);
  return source.via === 'google-news' ? items.map((i) => cleanGoogleNews(i, source.name)) : items;
}

module.exports = { collectRss, parseFeed, cleanText, cleanGoogleNews };
