// Саммари истории на русском по её записям (D7: своими словами, без перепечатки).

function buildSummaryPrompt(story, items) {
  const lines = items
    .map((i) => JSON.stringify({ src: i.source_name, tier: i.tier, title: i.title, text: (i.text || '').slice(0, 600) }))
    .join('\n');
  return `You write a Formula 1 news digest for Russian-speaking fans.
Write in Russian about ONE story using ONLY the facts in the items below. Do not invent details.
- title_ru: neutral headline, max 90 characters.
- summary_ru: 2-3 short sentences: what happened, who reports or says it, what comes next if known.
  If the claim comes only from tabloids or fan sources ("rumour" tier), say it is a rumour
  ("по слухам", "по данным Bild"). Use Russian spelling of names (Ферстаппен, Хэмилтон, Леклер).
Return JSON {"title_ru": "...", "summary_ru": "..."}.

Current working title: ${story.title_ru}
ITEMS:
${lines}`;
}

function normalizeSummary(res, fallbackTitle) {
  const title = typeof res?.title_ru === 'string' && res.title_ru.trim() ? res.title_ru.trim().slice(0, 200) : fallbackTitle;
  const summary = typeof res?.summary_ru === 'string' && res.summary_ru.trim() ? res.summary_ru.trim().slice(0, 900) : null;
  return { title_ru: title, summary_ru: summary };
}

// Пишет саммари в БД и возвращает его; при сбое нейросети — null (история уйдёт без саммари).
async function summarizeStory({ q, llm, config, story, items }) {
  try {
    const res = await llm.ask(config.llm.summary, buildSummaryPrompt(story, items));
    const out = normalizeSummary(res, story.title_ru);
    if (!out.summary_ru) return null;
    await q('update news_stories set title_ru = $2, summary_ru = $3 where id = $1', [story.id, out.title_ru, out.summary_ru]);
    return out;
  } catch {
    return null;
  }
}

module.exports = { buildSummaryPrompt, normalizeSummary, summarizeStory };
