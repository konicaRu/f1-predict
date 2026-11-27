const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

// Читает переменную напрямую из корневого .env (без пакета dotenv — по образцу scripts/export/lib.js).
function readEnv(key) {
  const env = fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8');
  const m = env.match(new RegExp(`^${key}=(.+)$`, 'm'));
  if (!m) throw new Error(`${key} не найден в .env`);
  return m[1].trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const transient = (e) =>
  e.code === undefined || e.code === '57014' || /terminated|ECONN|ETIMEDOUT|EPIPE|EAI_AGAIN|fetch failed|network/i.test(e.message || '');

let client = null;
async function ensure() {
  if (client) return client;
  client = new Client({
    connectionString: readEnv('SUPABASE_DB_URL'),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    keepAlive: true,
  });
  // Без этого обработчика обрыв простаивающего соединения (напр. пока checkDriverPool() занят
  // долгим importDrivers()) кидает необработанный 'error' на EventEmitter и валит весь процесс —
  // тот же паттерн, что уже есть в scripts/import/lib.js.
  client.on('error', () => {
    client = null;
  });
  await client.connect();
  return client;
}

// Ретраит транзиентные обрывы соединения — тот же паттерн, что scripts/import/lib.js.
// Живьём воспроизведено: соединение, простаивавшее пока checkDriverPool() ждал долгий
// importDrivers() (сетевые вызовы к Jolpica), рвётся пулером Supabase и следующий же q()
// на этом клиенте падает с "Connection terminated unexpectedly" — без ретрая это убивало
// весь прогон notify.js (raceweek/deadline), не только автопроверку состава.
async function q(text, params) {
  for (let a = 1; a <= 6; a++) {
    try {
      const c = await ensure();
      return await c.query(text, params);
    } catch (e) {
      try {
        if (client) await client.end();
      } catch (_) {
        /* уже закрыт */
      }
      client = null;
      if (!transient(e) || a === 6) throw e;
      await sleep(1200 * a);
    }
  }
}

async function close() {
  if (client) {
    try {
      await client.end();
    } catch (_) {
      /* уже закрыт */
    }
    client = null;
  }
}

// Пульс для сторожа (миграция 0028): одна строка на прогон. Best-effort — никогда не бросает:
// если не записали пульс, сторож сам заметит отсутствие пульса, а основной прогон важнее.
// run_key генерируем ДО q(): его ретрай повторяет вставку с тем же ключом, и если первая на самом
// деле прошла (ответ потерялся при обрыве соединения), повтор тихо упрётся в on conflict.
async function recordRun(job, ok, errors = []) {
  try {
    await q('insert into job_runs (job, ok, errors, run_key) values ($1, $2, $3, $4) on conflict (run_key) do nothing', [
      job,
      ok,
      errors.map((e) => String(e).slice(0, 500)),
      require('crypto').randomUUID(),
    ]);
  } catch (e) {
    console.warn(`recordRun: не удалось записать пульс ${job}: ${e.message}`);
  }
}

async function sendTelegram(text, chatIdOverride) {
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  const chatId = chatIdOverride ?? readEnv('TELEGRAM_CHAT_ID');
  const body = { chat_id: chatId, text, parse_mode: 'HTML' };
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram API error: ${JSON.stringify(data)}`);
  return data;
}

// Caption ограничен 1024 символами Telegram (у sendMessage — 4096), это учтено в вызывающем коде.
//
// Скачиваем файл сами и грузим как multipart, а не передаём photoUrl напрямую — Telegram живьём
// (2026-09-10) стабильно отвечал 400 "failed to get HTTP URL content" на баннер с GitHub Pages,
// хотя файл нормально отдавался (200, 525КБ, 2400×800 — все лимиты Telegram по URL-фото с запасом).
// Известная нестабильность их собственного фетчера по URL, не проблема на нашей стороне — обходим,
// не полагаясь на их сеть.
async function sendTelegramPhoto(photoUrl, caption, replyMarkup) {
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  const chatId = readEnv('TELEGRAM_CHAT_ID');

  const imgRes = await fetch(photoUrl);
  if (!imgRes.ok) throw new Error(`Не удалось скачать баннер ${photoUrl}: HTTP ${imgRes.status}`);
  const imgBuf = Buffer.from(await imgRes.arrayBuffer());

  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('parse_mode', 'HTML');
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
  form.append('photo', new Blob([imgBuf]), 'banner.png');

  const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram API error: ${JSON.stringify(data)}`);
  return data;
}

// Фото из памяти (base64), а не по URL: так adminflush досылает утром баннер «Спасибо за прогноз»,
// который admin-notify положил в очередь ночью (миграция 0031, колонка photo_b64).
async function sendTelegramPhotoBase64(photoB64, caption, chatId, replyMarkup) {
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append('parse_mode', 'HTML');
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
  form.append('photo', new Blob([Buffer.from(photoB64, 'base64')], { type: 'image/jpeg' }), 'banner.jpg');
  const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram API error: ${JSON.stringify(data)}`);
  return data;
}

async function sendTelegramDossier(message, replyMarkup, onFallback, { beforeSend } = {}) {
  return require('./dossier-message').deliverDossier(message, {
    token: readEnv('TELEGRAM_BOT_TOKEN'), chatId: readEnv('TELEGRAM_CHAT_ID'), replyMarkup, onFallback, beforeSend,
  });
}

module.exports = { readEnv, q, close, recordRun, sendTelegram, sendTelegramPhoto, sendTelegramPhotoBase64, sendTelegramDossier };
