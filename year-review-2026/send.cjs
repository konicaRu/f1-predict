// Отправка картинок в группу лиги: каждая отдельным сообщением, сначала общая.
// Лига прогнозов: добавить слово league. Порядок: общий ролик, общая карточка, затем с последнего места к первому
// ролик человека и его карточка; у кого ролика нет, уходит только карточка.
// Без --send только проверяет группу и файлы. Отправленное помнит data/sent.json: повтор не задваивает.
const fs = require('fs');
const path = require('path');
const { readEnv } = require('../scripts/telegram/lib');
const { isQuietHours } = require('../scripts/telegram/quiet-hours');

const at = (...p) => path.join(__dirname, ...p);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const SENT = at('data', 'sent.json');

async function api(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${readEnv('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', body, signal: AbortSignal.timeout(180000),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.error_code} ${data.description}`);
  return data.result;
}
const form = (fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); return f; };

async function main() {
  const texts = json(at('data', 'texts.json'));
  const league = process.argv.includes('league');
  const cards = league ? json(at('data', 'league-texts.json')).people : texts.people;
  const names = league ? json(at('data', 'league.json')).users : json(at('data', 'stats.json')).people;
  const slugs = names.map((p) => cards[p.name].slug);
  const files = league
    ? ['l-group', ...slugs.reverse()].flatMap((s) => [`${s}.mp4`, `${s}.png`]).filter((f) => f.endsWith('.png') || fs.existsSync(at('out', f)))
    : ['group', ...slugs].map((s) => `${s}.png`);
  const chatId = readEnv('TELEGRAM_CHAT_ID');
  const chat = await api('getChat', form({ chat_id: chatId }));
  console.log(`Группа: ${chat.title} (${chat.type})`);
  if (chat.title !== texts.group) throw new Error(`ждали группу «${texts.group}»`);
  const sent = fs.existsSync(SENT) ? json(SENT) : {};
  for (const file of files) {
    const key = league ? file : file.replace('.png', ''); // итоги чата записаны без расширения
    const bytes = fs.readFileSync(at('out', file));
    if (sent[key]) { console.log(`${file}: уже отправлено, сообщение ${sent[key]}`); continue; }
    if (!process.argv.includes('--send')) { console.log(`${file}: готово, ${Math.round(bytes.length / 1024)} КБ`); continue; }
    if (isQuietHours()) throw new Error('тихие часы 21:00–10:00 МСК');
    const [width, height] = file === 'l-group.mp4' ? [1920, 1080] : [768, 1344];
    const m = file.endsWith('.mp4')
      ? await api('sendVideo', form({ chat_id: chatId, video: new File([bytes], file, { type: 'video/mp4' }), width, height, supports_streaming: true }))
      : await api('sendPhoto', form({ chat_id: chatId, photo: new File([bytes], file, { type: 'image/png' }) }));
    sent[key] = m.message_id;
    fs.writeFileSync(SENT, JSON.stringify(sent));
    console.log(`${file}: отправлено, сообщение ${m.message_id}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
main().catch((e) => { console.error(`Ошибка: ${e.message}`); process.exitCode = 1; });
