// Сообщения с новостями владельцу: срочное, смена метки, дайджест недели.
// format* — чистые (тесты в news.test.js); send* — БД + нейросеть + Telegram.
// Разметка — Telegram HTML: источники короткими ссылками-названиями (у Google News адреса по 200+ символов).
const { LABELS, EMOJI } = require('../pipeline/label');
const { summarizeStory } = require('../pipeline/summary');
const { fmtMsk } = require('./report');

const TIER_RANK = { official: 0, trusted: 1, rumour: 2, signal: 3 };
const TG_LIMIT = 4000; // запас до 4096

// Ссылки истории: сначала самые надёжные, по одной на издателя, signal не показываем.
function sourceLinks(items, sourcesById, max) {
  const sorted = items
    .filter((i) => i.tier !== 'signal')
    .sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier] || new Date(b.published_at || 0) - new Date(a.published_at || 0));
  const seen = new Set();
  const out = [];
  for (const i of sorted) {
    const src = sourcesById[i.source_id] || { name: i.source_id };
    const pub = src.publisher || i.source_id;
    if (seen.has(pub)) continue;
    seen.add(pub);
    out.push({ name: src.name, url: i.url, tier: i.tier });
    if (out.length >= max) break;
  }
  return out;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const linkHtml = (l) => `<a href="${esc(l.url).replace(/"/g, '&quot;')}">${esc(l.name)}</a>${l.tier === 'rumour' ? ' (слух)' : ''}`;
const linksLine = (links) => links.map(linkHtml).join(' · ');

function formatStory(story, links) {
  const lines = [`${LABELS[story.label]} · важность ${story.importance}/5`, `<b>${esc(story.title_ru)}</b>`];
  if (story.summary_ru) lines.push('', esc(story.summary_ru));
  lines.push('', `Источники: ${linksLine(links)}`);
  return lines.join('\n');
}

function formatLabelChange(story, link) {
  const lines = [`${EMOJI[story.sent_label]}→${EMOJI[story.label]} <b>${esc(story.title_ru)}</b>`, `Теперь: ${LABELS[story.label]}`];
  if (link) lines.push(`Источник: ${linkHtml(link)}`);
  return lines.join('\n');
}

// Дайджест → одно или несколько сообщений (лимит Telegram), истории не режем посередине.
function formatDigest(entries, now) {
  const from = new Date(now.getTime() - 7 * 86400000);
  const head = `📅 <b>Дайджест недели F1</b> · ${fmtMsk(from).slice(0, 6)} – ${fmtMsk(now).slice(0, 6)}`;
  if (!entries.length) return [`${head}\n\nЗа неделю заметных новостей не было.`];
  const blocks = entries.map(({ story, links }, k) => {
    const b = [`${k + 1}. ${EMOJI[story.label]} <b>${esc(story.title_ru)}</b>`];
    if (story.summary_ru) b.push(esc(story.summary_ru));
    if (links.length) b.push(linksLine(links));
    return b.join('\n');
  });
  const messages = [];
  let cur = head;
  for (const b of blocks) {
    if ((cur + '\n\n' + b).length > TG_LIMIT) {
      messages.push(cur);
      cur = b;
    } else cur += '\n\n' + b;
  }
  messages.push(cur);
  return messages;
}

async function storyItems(q, storyId, sourcesById) {
  const { rows } = await q(
    `select source_id, tier, url, title, text, published_at from news_items where story_id = $1
      order by published_at desc nulls last limit 12`,
    [storyId],
  );
  return rows.map((r) => ({ ...r, source_name: sourcesById[r.source_id]?.name || r.source_id }));
}

const MSK_DAY_START = `date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`;
const HAS_REAL_SOURCE = `exists (select 1 from news_items i where i.story_id = s.id and i.tier <> 'signal')`;

// Срочное: важность ≥ порога, свежая (есть запись моложе N часов), не больше urgent_per_day за сутки МСК.
async function sendUrgent({ q, llm, config, sourcesById, send }) {
  const { rows: [{ n }] } = await q(`select count(*)::int n from news_stories where sent_at >= ${MSK_DAY_START}`);
  const room = config.urgent_per_day - n;
  if (room <= 0) return 0;
  const { rows } = await q(
    `select s.* from news_stories s
      where s.sent_at is null and s.importance >= $1 and ${HAS_REAL_SOURCE}
        and exists (select 1 from news_items i where i.story_id = s.id and i.tier <> 'signal'
                     and coalesce(i.published_at, i.fetched_at) > now() - make_interval(hours => $2))
      order by s.importance desc, s.updated_at desc limit $3`,
    [config.urgent_importance, config.urgent_max_age_hours, room],
  );
  let sent = 0;
  for (const story of rows) {
    const items = await storyItems(q, story.id, sourcesById);
    const sum = await summarizeStory({ q, llm, config, story, items });
    if (sum) Object.assign(story, sum);
    await send(formatStory(story, sourceLinks(items, sourcesById, 4)));
    await q('update news_stories set sent_at = now(), sent_label = label where id = $1', [story.id]);
    sent++;
  }
  return sent;
}

async function sendLabelChanges({ q, sourcesById, send }) {
  const { rows } = await q(`select * from news_stories where sent_at is not null and label <> sent_label`);
  for (const story of rows) {
    const [link] = sourceLinks(await storyItems(q, story.id, sourcesById), sourcesById, 1);
    await send(formatLabelChange(story, link));
    await q('update news_stories set sent_label = label where id = $1', [story.id]);
  }
  return rows.length;
}

async function sendDigest({ q, llm, config, sourcesById, send, now = new Date() }) {
  const { rows } = await q(
    `select s.* from news_stories s
      where s.first_seen_at > now() - interval '7 days' and s.digest_at is null and ${HAS_REAL_SOURCE}
      order by s.importance desc, s.updated_at desc limit $1`,
    [config.digest_size],
  );
  const entries = [];
  for (const story of rows) {
    const items = await storyItems(q, story.id, sourcesById);
    if (!story.summary_ru) {
      const sum = await summarizeStory({ q, llm, config, story, items });
      if (sum) Object.assign(story, sum);
    }
    entries.push({ story, links: sourceLinks(items, sourcesById, 2) });
  }
  for (const m of formatDigest(entries, now)) await send(m);
  if (rows.length) await q('update news_stories set digest_at = now() where id = any($1)', [rows.map((r) => r.id)]);
  return rows.length;
}

module.exports = { sourceLinks, formatStory, formatLabelChange, formatDigest, sendUrgent, sendLabelChanges, sendDigest };
