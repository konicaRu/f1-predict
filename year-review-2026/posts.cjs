// Выгрузка Telegram (result.json) → собственные посты людей за 2026 год.
// Пересылки отброшены; в сообщении с цитатой остаётся только дописанный текст.
const YEAR = 2026;
const BOTS = new Set(['f1_predict_bot', 'Алиса AI']);
const MSK = 3 * 3600;

const msk = (m) => new Date((Number(m.date_unixtime) + MSK) * 1000).toISOString();
const isBot = (m) => Boolean(m.via_bot) || BOTS.has(m.from);

function ownText(m) {
  return (m.text_entities || [])
    .filter((e) => e.type !== 'blockquote')
    .map((e) => e.text).join('').trim();
}

function load(exportJson) {
  const year = exportJson.messages.filter((m) => m.type === 'message' && msk(m).startsWith(String(YEAR)));
  const people = year.filter((m) => !BOTS.has(m.from));
  const forwarded = people.filter((m) => m.forwarded_from || m.forwarded_from_id);
  const own = people
    .filter((m) => !m.forwarded_from && !m.forwarded_from_id && !isBot(m))
    .map((m) => ({
      id: m.id, from: m.from, uid: m.from_id, at: msk(m), text: ownText(m).replace(/https?:\/\/\S+/g, '').trim(),
      media: m.media_type || (m.photo ? 'photo' : m.mime_type || null), replyTo: m.reply_to_message_id || null,
    }));
  return { all: year, people, forwarded, own };
}

module.exports = { load, ownText, msk, YEAR, BOTS };
