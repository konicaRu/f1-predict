// Дедуп и запись сырых записей в news_items.
// Дубль = тот же URL (после нормализации) или тот же нормализованный заголовок за последние 7 дней
// (перепечатка / смена URL трекинг-параметрами). Чистые функции покрыты dedup.test.js.
const crypto = require('crypto');

const TRACKING = /^(utm_|fbclid$|gclid$|ocid$|cmpid$|xtor$|at_medium$|at_campaign$)/i;
const TITLE_WINDOW_DAYS = 7;

function normalizeUrl(raw) {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.toLowerCase();
    return u.toString();
  } catch {
    return raw;
  }
}

function titleHash(title) {
  const norm = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // диакритика: Pérez = Perez
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return crypto.createHash('sha1').update(norm).digest('hex');
}

// Делит записи источника: слишком старые / дубли внутри самой ленты / кандидаты на вставку.
function prepare(items, { maxAgeDays, now = new Date() }) {
  const cutoff = now.getTime() - maxAgeDays * 86400000;
  const seen = new Set();
  const out = { old: 0, duplicates: 0, candidates: [] };
  for (const it of items) {
    if (it.published_at && it.published_at.getTime() < cutoff) {
      out.old++;
      continue;
    }
    const url = normalizeUrl(it.url);
    const hash = titleHash(it.title);
    if (seen.has(url) || seen.has(hash)) {
      out.duplicates++;
      continue;
    }
    seen.add(url);
    seen.add(hash);
    out.candidates.push({ ...it, url, title_hash: hash });
  }
  return out;
}

// → { found, old, duplicates, fresh }
// enrich(fresh) — необязательный шаг перед вставкой (подстановка постов X): только для новых записей,
// чтобы не ходить в сеть за уже известными.
async function storeItems(q, source, items, { maxAgeDays, enrich }) {
  const prep = prepare(items, { maxAgeDays });
  const stats = { found: items.length, old: prep.old, duplicates: prep.duplicates, fresh: 0 };
  if (!prep.candidates.length) return stats;

  const { rows: existing } = await q(
    `select url, title_hash from news_items
      where url = any($1) or (title_hash = any($2) and fetched_at > now() - make_interval(days => $3))`,
    [prep.candidates.map((c) => c.url), prep.candidates.map((c) => c.title_hash), TITLE_WINDOW_DAYS],
  );
  const known = new Set(existing.flatMap((r) => [r.url, r.title_hash]));
  const fresh = prep.candidates.filter((c) => !known.has(c.url) && !known.has(c.title_hash));
  stats.duplicates += prep.candidates.length - fresh.length;
  if (!fresh.length) return stats;
  if (enrich) await enrich(fresh);

  // Одна вставка на источник; on conflict — страховка от гонки двух прогонов.
  const { rowCount } = await q(
    `insert into news_items (source_id, url, title, text, image_url, lang, tier, published_at, title_hash)
     select $1, u.url, u.title, nullif(u.text, ''), u.image_url, $2, $3, u.published_at, u.title_hash
       from unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::timestamptz[], $9::text[])
         as u(url, title, text, image_url, published_at, title_hash)
     on conflict (url) do nothing`,
    [
      source.id,
      source.lang,
      source.tier,
      fresh.map((c) => c.url),
      fresh.map((c) => c.title.slice(0, 500)),
      fresh.map((c) => c.text || ''),
      fresh.map((c) => c.image_url),
      fresh.map((c) => c.published_at),
      fresh.map((c) => c.title_hash),
    ],
  );
  stats.fresh = rowCount;
  stats.duplicates += fresh.length - rowCount;
  return stats;
}

module.exports = { normalizeUrl, titleHash, prepare, storeItems };
