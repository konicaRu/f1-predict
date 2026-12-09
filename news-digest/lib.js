// Инфраструктура news-digest: БД (с ретраем обрывов), пульс в job_runs, отправка в Telegram.
// Паттерн — scripts/telegram/lib.js (своя копия: каждый пакет в репо самостоятельный).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('pg');

// Сначала переменная окружения (GitHub Actions), иначе корневой .env (локальный запуск).
function readEnv(key) {
  if (process.env[key]) return process.env[key].trim();
  const file = path.join(__dirname, '..', '.env');
  const env = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const m = env.match(new RegExp(`^${key}=(.+)$`, 'm'));
  if (!m) throw new Error(`${key} не задан (env или .env)`);
  return m[1].trim();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const transient = (e) =>
  e.code === undefined || e.code === '57014' || /terminated|timeout|ECONN|ETIMEDOUT|EPIPE|EAI_AGAIN|fetch failed|network/i.test(e.message || '');

let client = null;
async function ensure() {
  if (client) return client;
  client = new Client({
    connectionString: readEnv('SUPABASE_DB_URL'),
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    // Без него запрос на молча оборванном соединении висит бесконечно (живьём 2026-12-09: прогон
    // завис >8 мин). Таймаут → ошибка → ретрай в q() на новом соединении.
    query_timeout: 30000,
    keepAlive: true,
  });
  client.on('error', () => {
    client = null;
  });
  await client.connect();
  return client;
}

// Ретраит только транзиентные обрывы соединения; ошибки БД/RLS — сразу наверх (конституция §4).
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

// Пульс для сторожа (0028). Сюда — только падение прогона целиком: сторож шлёт тревогу на каждую
// строку errors[], а сбои отдельных источников живут в news_runs.report (см. 0035).
async function recordRun(job, ok, errors = []) {
  try {
    await q('insert into job_runs (job, ok, errors, run_key) values ($1, $2, $3, $4) on conflict (run_key) do nothing', [
      job,
      ok,
      errors.map((e) => String(e).slice(0, 500)),
      crypto.randomUUID(),
    ]);
  } catch (e) {
    console.warn(`recordRun: не удалось записать пульс ${job}: ${e.message}`);
  }
}

// По умолчанию простой текст (отчёт); html: true — Telegram HTML (новости, текст экранирует вызывающий).
// Сетевой сбой — до 3 попыток; ответ Telegram с ошибкой (4xx) не повторяем.
async function sendTelegram(text, { chatId = readEnv('TELEGRAM_ADMIN_CHAT_ID'), silent = false, html = false } = {}) {
  const token = readEnv('TELEGRAM_BOT_TOKEN');
  for (let a = 1; ; a++) {
    let res;
    try {
      res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text.slice(0, 4096),
          disable_web_page_preview: true,
          disable_notification: silent,
          ...(html ? { parse_mode: 'HTML' } : {}),
        }),
      });
    } catch (e) {
      if (a >= 3) throw e;
      await sleep(3000 * a);
      continue;
    }
    if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return;
  }
}

// Необязательная переменная: null, если не задана (GITHUB_TOKEN есть только в Actions).
function optEnv(key) {
  try {
    return readEnv(key);
  } catch {
    return null;
  }
}

module.exports = { readEnv, optEnv, q, close, recordRun, sendTelegram };
