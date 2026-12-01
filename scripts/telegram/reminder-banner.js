// Баннер-напоминание «<ИМЯ>, ТВОЕГО ПРОГНОЗА ЕЩЁ НЕТ! МЫ ЖДЁМ ТЕБЯ!» (2026-11-27).
// В день дедлайна deadline() шлёт в общий чат по такому баннеру каждому, кто ещё не поставил
// прогноз, — один раз на участника и гонку (журнал prediction_reminders, миграция 0032).
//
// Устроено как «Спасибо за прогноз» в admin-notify: Cloudflare Workers AI рисует сцену в стиле
// страны гонки (пустая машина ждёт на старте) и пустой картуш, текст пишем мы. Логика стиля
// и проверки места под текст — общая: supabase/functions/_shared/race-banner.mjs. Здесь текст
// динамический (имя), поэтому рисуем его не готовой картинкой, а HTML в Chromium (Playwright уже
// есть в CI ради карточек досье) региональным шрифтом из scripts/banner/fonts.
const fs = require('fs');
const path = require('path');
const { readEnv } = require('./lib');

const FONT_DIR = path.join(__dirname, '..', 'banner', 'fonts');
const SHARED = path.join(__dirname, '..', '..', 'supabase', 'functions', '_shared');
const FONTS = JSON.parse(fs.readFileSync(path.join(SHARED, 'banner-fonts.json'), 'utf8'));
const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const WIDTH = 1536;
const HEIGHT = 512;
const MAX_SCENES = 3;

let sharedP;
const shared = () => (sharedP ??= import(path.join(SHARED, 'race-banner.mjs')));

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isTransient(status, message) {
  if (/\b4006\b|daily free allocation/.test(message)) return false;
  return status === 429 || status >= 500;
}

// 45 с на попытку — как в admin-notify: 2026-11-30 Cloudflare однажды не уложился в 20 с дважды.
async function generateScene(prompt, { timeoutMs = 45000, attempts = 2 } = {}) {
  const accountId = readEnv('CLOUDFLARE_ACCOUNT_ID');
  const token = readEnv('CLOUDFLARE_API_TOKEN');
  for (let a = 1; a <= attempts; a++) {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', String(WIDTH));
    form.append('height', String(HEIGHT));
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const err = new Error(`Workers AI HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
        // 4xx — наша ошибка; 429 с кодом 4006 — кончилась дневная бесплатная квота (до 00:00 UTC):
        // повтор бесполезен. Обычный 429 (лимит в минуту) и 5xx проходят сами.
        err.transient = isTransient(res.status, err.message);
        throw err;
      }
      const data = await res.json();
      if (typeof data?.result?.image !== 'string') throw new Error('Workers AI: пустой ответ');
      return Buffer.from(data.result.image, 'base64');
    } catch (e) {
      if (e.transient === false || a === attempts) throw e;
      console.warn(`reminder-banner: Workers AI попытка ${a}/${attempts} не удалась (${e.message}), повтор`);
      await new Promise((r) => setTimeout(r, 1000 * a));
    }
  }
  throw new Error('недостижимо');
}

function fontFace(fontKey) {
  const b64 = fs.readFileSync(path.join(FONT_DIR, FONTS[fontKey].file)).toString('base64');
  return `@font-face { font-family: 'BannerFont'; src: url(data:font/otf;base64,${b64}); }`;
}

// box — участок под текст в долях картинки; null — запасная кремовая панель справа. Панель
// непрозрачная: если модель всё же написала на сцене свой текст, он не должен просвечивать.
function bannerHtml(sceneJpeg, lines, fontKey, box) {
  const [r, g, b] = FONTS[fontKey].ink;
  const area = box ?? { x: 0.47, y: 0.1, w: 0.49, h: 0.8 };
  const px = (v, total) => `${Math.round(v * total)}px`;
  const panel = box ? '' : `<div style="position:absolute;left:${px(0.42, WIDTH)};top:0;right:0;bottom:0;
    background:linear-gradient(90deg, rgba(246,236,212,0) 0, rgb(246,236,212) 140px)"></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    ${fontFace(fontKey)}
    html, body { margin: 0; padding: 0; }
    #banner { position: relative; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; }
    #banner img { position: absolute; inset: 0; width: 100%; height: 100%; }
    #text { position: absolute; left: ${px(area.x, WIDTH)}; top: ${px(area.y, HEIGHT)};
      width: ${px(area.w, WIDTH)}; height: ${px(area.h, HEIGHT)};
      display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
      font-family: 'BannerFont'; color: rgb(${r},${g},${b}); line-height: 1.05; }
    #text div { white-space: nowrap; text-shadow: 0 0 3px #f6ecd4, 0 0 6px #f6ecd4, 0 0 9px #f6ecd4; }
    #text .name { font-size: 1.3em; margin-bottom: 0.1em; }
    #text .rule { width: 55%; height: 4px; background: #b88c34; margin: 0.25em 0; }
    #text .call { color: #1c482d; font-size: 0.8em; }
  </style></head><body><div id="banner">
    <img src="data:image/jpeg;base64,${sceneJpeg.toString('base64')}">
    ${panel}
    <div id="text"><div class="name">${escapeHtml(lines[0])}</div><div>${escapeHtml(lines[1])}</div>
      <div>${escapeHtml(lines[2])}</div><div class="rule"></div><div class="call">${escapeHtml(lines[3])}</div></div>
  </div></body></html>`;
}

// В браузере: картинка → сетка яркостей той же функцией grayGrid, что в Deno (передаём её исходник).
async function sceneGray(page, sceneJpeg, grayGridSrc, gw, gh) {
  await page.setContent(`<img id="s" src="data:image/jpeg;base64,${sceneJpeg.toString('base64')}">`);
  return page.evaluate(async ({ src, gw, gh }) => {
    const img = document.getElementById('s');
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    // eslint-disable-next-line no-eval
    const grayGrid = eval(`(${src})`);
    return Array.from(grayGrid(data, c.width, c.height, gw, gh));
  }, { src: grayGridSrc, gw, gh });
}

// Подгоняет кегль так, чтобы все строки влезли в участок, и снимает баннер в JPEG.
async function shoot(page, html) {
  await page.setContent(html);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const box = document.getElementById('text');
    let size = 120;
    box.style.fontSize = `${size}px`;
    const fits = () => [...box.children].every((el) => el.scrollWidth <= box.clientWidth) && box.scrollHeight <= box.clientHeight;
    while (size > 14 && !fits()) { size -= 2; box.style.fontSize = `${size}px`; }
  });
  return page.locator('#banner').screenshot({ type: 'jpeg', quality: 88 });
}

// generate — подмена генератора в тестах; по умолчанию Cloudflare.
async function renderReminderBanner(browser, { raceName, displayName, generate = generateScene, maxScenes = MAX_SCENES }) {
  const m = await shared();
  const style = m.styleForRace(raceName);
  const ink = FONTS[style.fontKey].ink;
  const lines = m.reminderLines(displayName);
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  try {
    let last = null;
    for (let n = 1; n <= maxScenes; n++) {
      const scene = await generate(m.buildScenePrompt('reminder', raceName, m.pickScene(), style));
      last = scene;
      const gray = await sceneGray(page, scene, m.grayGrid.toString(), m.GRID_W, m.GRID_H);
      const found = m.findTextBox(gray);
      const inner = found && m.insetBox(found);
      if (inner && m.contrastRatio(ink, m.meanLuma(gray, inner)) >= m.MIN_CONTRAST) {
        return { jpeg: await shoot(page, bannerHtml(scene, lines, style.fontKey, inner)), scenes: n, fallback: false };
      }
      console.warn(`reminder-banner: на сцене ${n}/${maxScenes} нет пустого места под текст, перерисовываю`);
    }
    return { jpeg: await shoot(page, bannerHtml(last, lines, style.fontKey, null)), scenes: maxScenes, fallback: true };
  } finally {
    await page.close();
  }
}

module.exports = { renderReminderBanner, bannerHtml, isTransient };
