// Сборщик лент X через FxEmbed (api.fxtwitter.com/2/profile/{handle}/statuses, без ключа и аккаунта).
// Лимит на деле — не заявленные 1000/мин, а ~20–27 лент подряд, потом до ~15 минут 500/404 на всё подряд
// (замер 2026-12-24). Поэтому: не больше max_per_run лент за прогон с паузой, по очереди (давно не
// читанные — первыми), и остановка после двух отказов подряд. Отказ — «отложено», а не ошибка источника:
// 404 у живого аккаунта в это время ничего не значит.
// parseStatuses, pickXSources, xFeedsDown — чистые (тесты в x.test.js), collectX — сеть.
const { titleOf } = require('./telegram');

const API = 'https://api.fxtwitter.com/2/profile/';
const UA = 'NewsDigest/1.0';
const TIMEOUT_MS = 20000;
const MAX_TEXT = 1500;
const STOP_AFTER = 2; // отказов подряд — лимит исчерпан, дальше не стучимся

const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const clean = (t) => String(t || '').trim();

// → [{ url, title, text, image_url, published_at }]. Берём только свои посты: репосты и ответы другим
// пропускаем (продолжение своей ветки — берём), как и посты без единой буквы (эмодзи, только фото).
function parseStatuses(json, handle) {
  const items = [];
  for (const p of (json && json.results) || []) {
    if (p.type !== 'status' || p.reposted_by || !same(p.author?.screen_name, handle)) continue;
    if (p.replying_to && !same(p.replying_to.screen_name, handle)) continue;
    const own = clean(p.text);
    if (!/\p{L}/u.test(own)) continue;
    const quote = p.quote?.type === 'status' && clean(p.quote.text);
    const text = quote ? `${own}\n[цитирует @${p.quote.author?.screen_name || '?'}: ${quote}]` : own;
    const date = p.created_at ? new Date(p.created_at) : null;
    items.push({
      url: `https://x.com/${p.author.screen_name}/status/${p.id}`,
      title: titleOf(own),
      text: text.slice(0, MAX_TEXT),
      image_url: p.media?.photos?.[0]?.url || p.media?.videos?.[0]?.thumbnail_url || null,
      published_at: date && !Number.isNaN(date.getTime()) ? date : null,
    });
  }
  return items;
}

// Какие ленты читать сейчас. previous — отчёты прошлых прогонов, новые первыми; очередь — по давности
// попытки (не успеха), иначе переименованный аккаунт вечно стоял бы первым.
function pickXSources(sources, previous, max) {
  const age = (id) => {
    const i = previous.findIndex((r) => (r.sources || []).some((s) => s.id === id && s.tried));
    return i === -1 ? Infinity : i;
  };
  return sources
    .map((s, i) => ({ s, i, age: age(s.id) }))
    .sort((a, b) => (a.age === b.age ? a.i - b.i : b.age - a.age))
    .slice(0, max)
    .map((x) => x.s);
}

// X молчит целиком: ни одной удачной ленты ни сейчас, ни в runs прошлых прогонах подряд.
function xFeedsDown(current, previous, runs = 5) {
  const failed = (sources) => {
    const tried = (sources || []).filter((s) => s.type === 'x' && s.tried);
    return tried.length > 0 && tried.every((s) => s.status === 'postponed');
  };
  return failed(current) && previous.length >= runs && previous.slice(0, runs).every((r) => failed(r.sources));
}

async function fetchTimeline(handle, fetchImpl) {
  const res = await fetchImpl(`${API}${encodeURIComponent(handle)}/statuses?count=20`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseStatuses(await res.json(), handle);
}

// → Map(id → { status: 'fetched', items, tried } | { status: 'postponed', error?, tried? })
async function collectX(sources, previous, { max = 12, pauseMs = 3000, fetchImpl = fetch } = {}) {
  const out = new Map(sources.map((s) => [s.id, { status: 'postponed' }]));
  let refused = 0;
  for (const s of pickXSources(sources, previous, max)) {
    try {
      out.set(s.id, { status: 'fetched', items: await fetchTimeline(s.handle, fetchImpl), tried: true });
      refused = 0;
    } catch (e) {
      const error = e.name === 'TimeoutError' ? 'таймаут' : String(e.cause?.code || e.message).slice(0, 100);
      out.set(s.id, { status: 'postponed', error, tried: true });
      if (++refused >= STOP_AFTER) break;
    }
    if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
  }
  return out;
}

module.exports = { collectX, parseStatuses, pickXSources, xFeedsDown };
