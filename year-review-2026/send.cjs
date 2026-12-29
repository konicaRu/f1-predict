// Отправка картинок в группу лиги: каждая отдельным сообщением, сначала общая.
// Лига прогнозов: добавить слово league. Без --send только проверяет группу и файлы. Отправленное помнит data/sent.json: повтор не задваивает.
const fs = require('fs');
const path = require('path');
const { readEnv } = require('../scripts/telegram/lib');
const { isQuietHours } = require('../scripts/telegram/quiet-hours');

const at = (...p) => path.join(__dirname, ...p);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const SENT = at('data', 'sent.json');

async function api(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${readEnv('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', body, signal: AbortSignal.timeout(60000),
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
  const slugs = [league ? 'l-group' : 'group', ...names.map((p) => cards[p.name].slug)];
  const files = slugs.map((s) => [s, fs.readFileSync(at('out', `${s}.png`))]);
  const chatId = readEnv('TELEGRAM_CHAT_ID');
  const chat = await api('getChat', form({ chat_id: chatId }));
  console.log(`Группа: ${chat.title} (${chat.type})`);
  if (chat.title !== texts.group) throw new Error(`ждали группу «${texts.group}»`);
  const sent = fs.existsSync(SENT) ? json(SENT) : {};
  for (const [slug, png] of files) {
    if (sent[slug]) { console.log(`${slug}: уже отправлено, сообщение ${sent[slug]}`); continue; }
    if (!process.argv.includes('--send')) { console.log(`${slug}: готово, ${Math.round(png.length / 1024)} КБ`); continue; }
    if (isQuietHours()) throw new Error('тихие часы 21:00–10:00 МСК');
    const m = await api('sendPhoto', form({ chat_id: chatId, photo: new File([png], `${slug}.png`, { type: 'image/png' }) }));
    sent[slug] = m.message_id;
    fs.writeFileSync(SENT, JSON.stringify(sent));
    console.log(`${slug}: отправлено, сообщение ${m.message_id}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}
main().catch((e) => { console.error(`Ошибка: ${e.message}`); process.exitCode = 1; });
