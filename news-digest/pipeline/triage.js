// Отбор пачкой (D8): для каждой новой записи нейросеть решает — новость ли это, к какой истории
// относится (существующей или новой), важность 1–5, опровержение ли, на кого ссылается.
// buildTriagePrompt / normalizeTriage — чистые (тесты в triage.test.js), runTriage — БД + нейросеть.
const { computeLabel } = require('./label');

const TEXT_CHARS = 300;

function buildTriagePrompt(items, stories) {
  const storyLines = stories.length ? stories.map((s) => `${s.id}: ${s.title_ru}`).join('\n') : '(none yet)';
  const itemLines = items
    .map((i) => JSON.stringify({ id: i.id, src: i.source_name, tier: i.tier, title: i.title, text: (i.text || '').slice(0, TEXT_CHARS) }))
    .join('\n');
  return `You are the editor of a Formula 1 news digest for Russian-speaking fans.
Classify each input item. Rules:
- is_news: true only if the item reports a concrete F1 fact, event or rumour: driver/team/staff moves and
  contracts, team ownership/entries, regulations and FIA decisions, penalties, car launches/tests,
  technical developments, calendar, health, statements revealing plans. false for: opinion/columns
  without new facts, rankings/listicles, quizzes, galleries, season recaps, betting, merchandise,
  lifestyle, and other series (F2, F3, F1 Academy, MotoGP, IndyCar, WEC, Formula E) unless the item is
  about F1 itself.
- story: if the item reports the same event as an EXISTING story below, its numeric id. Otherwise a new
  key "n1", "n2", ... — items of this batch about the same new event must share the key.
  One story = one subject and its direct developments: a penalty and the appeal against it, a rumoured
  move and its confirmation, a departure and the named replacement are ONE story — reuse the existing
  id. A new story only for a genuinely different event (another person, team or decision).
- story_title_ru: for a new key only — a concise neutral Russian headline of the event (max 90 chars).
  Use Russian spelling of names (Ферстаппен, Хэмилтон, Норрис, Леклер).
- importance: 5 = major (driver signs with or leaves a team, team principal changes, team sale/entry/
  exit, big penalty or rule change, serious injury); 4 = significant; 3 = notable; 2 = minor; 1 = trivia.
  At most 3 for: results, recaps and reactions of a race or test already held; junior series and
  academies (F1 Academy, F2, F3) even when the item is news.
- is_denial: true only if the item reports an official denial of the story by the team, driver or FIA.
- refers_to: the outlet the item explicitly cites as the original source of the claim, otherwise null.
For is_news=false items set story to null.
Return JSON: {"items":[{"id":<id>,"is_news":<bool>,"story":<id|"nK"|null>,"story_title_ru":<string|null>,
"importance":<1-5>,"is_denial":<bool>,"refers_to":<string|null>}]} with one entry per input item.

EXISTING STORIES (id: title):
${storyLines}

ITEMS:
${itemLines}`;
}

// Проверка ответа: неизвестные id и мусор отбрасываем; запись без валидного ответа остаётся
// неразобранной (is_news null) и уйдёт в следующий прогон.
function normalizeTriage(result, batchIds, storyIds) {
  const want = new Set(batchIds);
  const known = new Set(storyIds);
  const out = [];
  const seen = new Set();
  for (const r of (result && Array.isArray(result.items) && result.items) || []) {
    const id = Number(r.id);
    if (!want.has(id) || seen.has(id)) continue;
    seen.add(id);
    if (r.is_news !== true) {
      out.push({ id, is_news: false });
      continue;
    }
    let story = null;
    let newKey = null;
    if (known.has(Number(r.story))) story = Number(r.story);
    else if (typeof r.story === 'string' && r.story.trim() && typeof r.story_title_ru === 'string' && r.story_title_ru.trim()) newKey = r.story.trim();
    else continue; // новость без истории — не разобрана
    const imp = Math.round(Number(r.importance));
    out.push({
      id,
      is_news: true,
      story,
      newKey,
      title_ru: newKey ? r.story_title_ru.trim().slice(0, 200) : null,
      importance: imp >= 1 && imp <= 5 ? imp : 2,
      is_denial: r.is_denial === true,
      refers_to: typeof r.refers_to === 'string' && r.refers_to.trim() ? r.refers_to.trim().slice(0, 100) : null,
    });
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// → { processed, news, storiesNew, storiesUpdated, touched: [story ids] }
async function runTriage({ q, llm, config, sourcesById }) {
  const cfg = config.triage;
  const stats = { processed: 0, news: 0, storiesNew: 0, storiesUpdated: 0, touched: [] };
  // bigint из pg приходит строкой — приводим id к числам (normalizeTriage сравнивает числа).
  const { rows: pendingRaw } = await q(
    `select id, source_id, tier, title, text from news_items where is_news is null order by fetched_at, id limit $1`,
    [cfg.max_per_run],
  );
  const pending = pendingRaw.map((r) => ({ ...r, id: Number(r.id) }));
  if (!pending.length) return stats;
  const stories = (
    await q(`select id, title_ru from news_stories where updated_at > now() - interval '7 days' order by updated_at desc limit 200`)
  ).rows.map((r) => ({ id: Number(r.id), title_ru: r.title_ru }));
  const created = new Set();
  const updated = new Set();

  for (let i = 0; i < pending.length; i += cfg.batch) {
    if (i) await sleep(cfg.pause_ms); // бесплатные лимиты считают запросы в минуту
    const batch = pending.slice(i, i + cfg.batch).map((p) => ({ ...p, source_name: sourcesById[p.source_id]?.name || p.source_id }));
    let decisions;
    try {
      const res = await llm.ask(config.llm.triage, buildTriagePrompt(batch, stories));
      decisions = normalizeTriage(res, batch.map((b) => b.id), stories.map((s) => s.id));
    } catch (e) {
      break; // нейросеть недоступна — остаток уйдёт в следующий прогон (ошибка уже в llm.stats)
    }
    const keyToId = new Map();
    for (const d of decisions) {
      stats.processed++;
      if (!d.is_news) {
        await q('update news_items set is_news = false where id = $1', [d.id]);
        continue;
      }
      stats.news++;
      let storyId = d.story;
      if (!storyId) {
        storyId = keyToId.get(d.newKey);
        if (!storyId) {
          const { rows } = await q(
            `insert into news_stories (title_ru, importance, label) values ($1, $2, 'rumour') returning id`,
            [d.title_ru, d.importance],
          );
          storyId = Number(rows[0].id);
          keyToId.set(d.newKey, storyId);
          stories.unshift({ id: storyId, title_ru: d.title_ru }); // следующие пачки видят новую историю
          created.add(storyId);
        }
      } else if (!created.has(storyId)) updated.add(storyId);
      await q('update news_items set is_news = true, story_id = $2, is_denial = $3, refers_to = $4 where id = $1', [
        d.id,
        storyId,
        d.is_denial,
        d.refers_to,
      ]);
      await q('update news_stories set importance = greatest(importance, $2), updated_at = now() where id = $1', [storyId, d.importance]);
    }
  }

  // Метки затронутых историй — по всем их записям.
  const touched = [...created, ...updated];
  if (touched.length) {
    const { rows } = await q(`select story_id, source_id, tier, refers_to, is_denial from news_items where story_id = any($1)`, [touched]);
    const publisherOf = (id) => sourcesById[id]?.publisher || id;
    for (const id of touched) {
      const { label } = computeLabel(rows.filter((r) => Number(r.story_id) === id), publisherOf);
      await q('update news_stories set label = $2 where id = $1', [id, label]);
    }
  }
  stats.storiesNew = created.size;
  stats.storiesUpdated = updated.size;
  stats.touched = touched;
  return stats;
}

module.exports = { buildTriagePrompt, normalizeTriage, runTriage };
