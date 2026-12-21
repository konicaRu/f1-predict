// Посты X по ссылкам: ленты X мы не читаем (D3), но если запись источника ссылается на пост в X
// (заявление команды, цитата журналиста), подставляем его текст через FxEmbed — публичный сервис
// встраивания постов (api.fxtwitter.com, без ключа). Только отдельные посты по ссылке, не ленты.
// findXStatuses и formatStatus — чистые (тесты в xlinks.test.js), createXEnricher — сеть.

const API = 'https://api.fxtwitter.com/2/status/';
const UA = 'F1NewsDigest/1.0 (+https://github.com/konicaRu/f1-predict)';
const TIMEOUT_MS = 10000;
const MAX_PER_ITEM = 2;
const MAX_POST_CHARS = 600;
const MAX_TEXT = 2500;

// x.com, twitter.com и зеркала встраивания (fxtwitter, vxtwitter, fixupx…), в том числе mobile./www.
const STATUS_RE = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/(\w{1,15})\/status(?:es)?\/(\d{5,20})/gi;

// → [{ handle, id, url }] без повторов, в порядке появления.
function findXStatuses(...texts) {
  const out = [];
  const seen = new Set();
  for (const t of texts) {
    for (const m of String(t || '').matchAll(STATUS_RE)) {
      if (seen.has(m[2])) continue;
      seen.add(m[2]);
      out.push({ handle: m[1], id: m[2], url: `https://x.com/${m[1]}/status/${m[2]}` });
    }
  }
  return out;
}

// Пост FxEmbed → «[X @handle] текст» (+ цитируемый пост); tombstone/пустой → null.
function formatStatus(status) {
  if (!status || status.type !== 'status') return null;
  const who = status.author?.screen_name ? `@${status.author.screen_name}` : 'X';
  let text = String(status.text || '').replace(/\s+/g, ' ').trim();
  const quote = status.quote?.type === 'status' && status.quote.text ? status.quote : null;
  if (quote) text += ` [цитирует @${quote.author?.screen_name || '?'}: ${quote.text.replace(/\s+/g, ' ').trim()}]`;
  if (!text) return null;
  return `[X ${who}] ${text.slice(0, MAX_POST_CHARS)}`;
}

async function fetchStatus(id, fetchImpl = fetch) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(API + id, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ac.signal });
    if (!res.ok) return null;
    const json = await res.json();
    return json.status || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Дополняет text у записей со ссылками на X (item.x_links от сборщиков). Не больше max запросов за прогон;
// сбой FxEmbed не роняет запись — она уходит как есть. stats — в отчёт о прогоне.
function createXEnricher({ max = 40, fetchImpl = fetch } = {}) {
  const stats = { found: 0, added: 0, failed: 0 };
  const cache = new Map();
  async function enrich(items) {
    for (const it of items) {
      const links = (it.x_links || []).slice(0, MAX_PER_ITEM);
      if (!links.length) continue;
      stats.found += links.length;
      const parts = [];
      for (const l of links) {
        if (!cache.has(l.id)) {
          if (cache.size >= max) break;
          cache.set(l.id, formatStatus(await fetchStatus(l.id, fetchImpl)));
        }
        const p = cache.get(l.id);
        if (p) parts.push(p);
        else stats.failed++;
      }
      if (!parts.length) continue;
      stats.added += parts.length;
      it.text = [it.text, ...parts].filter(Boolean).join('\n\n').slice(0, MAX_TEXT);
    }
    return items;
  }
  return { enrich, stats };
}

module.exports = { findXStatuses, formatStatus, fetchStatus, createXEnricher };
