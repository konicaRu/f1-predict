// Баннер «Спасибо за прогноз» к admin-уведомлению о прогнозе (заменил шутку Gemini, 2026-11-27).
//
// Cloudflare Workers AI (FLUX.2 klein 4B, бесплатно 10 000 нейронов в сутки, ~110 на картинку)
// рисует сцену в стиле страны гонки (1950-е) и ПУСТОЙ картуш справа. Текст пишем мы — готовым
// блоком в региональном шрифте (banner-assets.ts): модели путают кириллицу.
//
// Проверка перед наложением (../_shared/race-banner.mjs): под текст нужен ровный светлый участок
// достаточного размера и контраст с цветом текста не ниже 4.5 — тогда текст ничего не перекрывает
// и читается. Нет такого участка — сцену перерисовываем (до MAX_SCENES раз), а если так и не
// вышло — накрываем последнюю сцену запасной кремовой панелью с текстом.
//
// Слепой прогноз не страдает: в промпт идёт только название гонки, содержимое прогноза — нет.
import { decode, Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import {
  buildScenePrompt,
  contrastRatio,
  findTextBox,
  grayGrid,
  insetBox,
  meanLuma,
  MIN_CONTRAST,
  pickScene,
  styleForRace,
} from '../_shared/race-banner.mjs';
import FONTS from '../_shared/banner-fonts.json' with { type: 'json' };
import { OVERLAY_PNG_B64, THANKS_TEXT_B64 } from './banner-assets.ts';

export const BANNER_WIDTH = 1536;
export const BANNER_HEIGHT = 512;
const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const MAX_SCENES = 3;
// Общий срок на баннер. Функцию ограничивает Supabase (150 с на запрос на бесплатном плане);
// pg_net перестаёт ждать через 60 с (0030), но функцию это не прерывает — только пишет журнал.
const TOTAL_MS = 120000;
const MIN_ATTEMPT_MS = 8000; // меньше — Cloudflare заведомо не успеет, попытку не начинаем

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

// 429 и 5xx у Workers AI обычно проходят сами (перегрузка, лимит в минуту); 4xx — наша ошибка.
// Исключение: исчерпанная дневная бесплатная квота тоже приходит как 429, но с кодом 4006
// (поймано живьём 2026-11-27) — до 00:00 UTC повтор бесполезен.
export function isTransient(status: number, body: string): boolean {
  if (/\b4006\b|daily free allocation/.test(body)) return false;
  return status === 429 || status >= 500;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function generateOnce(prompt: string, accountId: string, token: string, timeoutMs: number): Promise<Uint8Array> {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('width', String(BANNER_WIDTH));
  form.append('height', String(BANNER_HEIGHT));

  // Таймаут обязателен: fetch() сам не размыкается на подвисшем соединении (урок 2026-09-23).
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${MODEL}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text();
      const err = new Error(`Workers AI HTTP ${res.status}: ${body.slice(0, 300)}`);
      (err as { transient?: boolean }).transient = isTransient(res.status, body);
      throw err;
    }
    const data = await res.json();
    const b64 = data?.result?.image;
    if (typeof b64 !== 'string' || b64 === '') throw new Error('Workers AI: пустой ответ');
    return fromB64(b64);
  } finally {
    clearTimeout(timer);
  }
}

// Обычно Cloudflare отвечает за 5-10 с, но 2026-11-30 в 23:09 МСК обе попытки по 20 с оборвались
// по таймауту («The signal has been aborted»), через несколько часов — снова 6-8 с. Поэтому ждём
// дольше (до 45 с на попытку), но не дольше общего срока deadline (см. makeThanksImage).
export async function generateScene(
  prompt: string,
  accountId: string,
  token: string,
  { timeoutMs = 45000, attempts = 2, deadline = Infinity }: { timeoutMs?: number; attempts?: number; deadline?: number } = {},
): Promise<Uint8Array> {
  for (let a = 1; a <= attempts; a++) {
    const left = deadline - Date.now();
    if (left < MIN_ATTEMPT_MS) throw new Error(`Workers AI: не хватило времени на попытку ${a}/${attempts}`);
    try {
      return await generateOnce(prompt, accountId, token, Math.min(timeoutMs, left));
    } catch (e) {
      // Обрыв сети и сработавший таймаут — тоже транзиентные: HTTP-статуса у них нет вовсе.
      const transient = (e as { transient?: boolean }).transient ?? true;
      if (!transient || a === attempts) throw e;
      console.warn(`admin-notify: Workers AI попытка ${a}/${attempts} не удалась (${(e as Error).message}), повтор`);
      await sleep(1000 * a);
    }
  }
  throw new Error('недостижимо');
}

type Box = { x: number; y: number; w: number; h: number };

async function decodeImage(bytes: Uint8Array, what: string): Promise<Image> {
  const img = await decode(bytes);
  if (!(img instanceof Image)) throw new Error(`${what}: ожидалась картинка, а не анимация`);
  return img;
}

// Где писать текст на этой сцене: участок в долях картинки, или null — сцена не годится.
export function textBoxFor(scene: Image, ink: number[]): Box | null {
  const gray = grayGrid(scene.bitmap, scene.width, scene.height);
  const box = findTextBox(gray);
  if (!box) return null;
  const inner = insetBox(box);
  if (contrastRatio(ink, meanLuma(gray, inner)) < MIN_CONTRAST) return null;
  return inner;
}

// Вписывает блок текста в участок (с сохранением пропорций, по центру) и кодирует в JPEG.
export async function placeText(scene: Image, textPng: Uint8Array, box: Box): Promise<Uint8Array> {
  const text = await decodeImage(textPng, 'блок текста');
  const bw = box.w * scene.width, bh = box.h * scene.height;
  const scale = Math.min(bw / text.width, bh / text.height);
  text.resize(Math.max(1, Math.round(text.width * scale)), Math.max(1, Math.round(text.height * scale)));
  const x = Math.round(box.x * scene.width + (bw - text.width) / 2);
  const y = Math.round(box.y * scene.height + (bh - text.height) / 2);
  scene.composite(text, x, y);
  return await scene.encodeJPEG(88);
}

async function withOverlay(scene: Image): Promise<Uint8Array> {
  scene.composite(await decodeImage(fromB64(OVERLAY_PNG_B64), 'запасной слой'), 0, 0);
  return await scene.encodeJPEG(88);
}

export type ThanksBanner = { jpeg: Uint8Array; prompt: string; scenes: number; fallback: boolean };

export async function makeThanksImage(
  raceName: string,
  generate: (prompt: string, deadline: number) => Promise<Uint8Array>,
  { maxScenes = MAX_SCENES, totalMs = TOTAL_MS } = {},
): Promise<ThanksBanner> {
  const style = styleForRace(raceName);
  const font = (FONTS as Record<string, { ink: number[] }>)[style.fontKey];
  const deadline = Date.now() + totalMs;
  let last: Image | null = null;
  let lastPrompt = '';
  let prompt = '';
  for (let n = 1; n <= maxScenes; n++) {
    prompt = buildScenePrompt('thanks', raceName, pickScene(), style);
    let bytes: Uint8Array;
    try {
      bytes = await generate(prompt, deadline);
    } catch (e) {
      // Первая сцена не вышла — баннера нет, отдаём ошибку наверх (уведомление уйдёт текстом).
      // Есть сцена без места под текст — лучше она с запасной панелью, чем ничего.
      if (!last) throw e;
      console.warn(`admin-notify: сцена ${n}/${maxScenes} не сгенерирована (${(e as Error).message}), беру прошлую с панелью`);
      break;
    }
    const scene = await decodeImage(bytes, 'сцена');
    if (scene.width !== BANNER_WIDTH || scene.height !== BANNER_HEIGHT) scene.resize(BANNER_WIDTH, BANNER_HEIGHT);
    const box = textBoxFor(scene, font.ink);
    if (box) {
      return { jpeg: await placeText(scene, fromB64(THANKS_TEXT_B64[style.fontKey]), box), prompt, scenes: n, fallback: false };
    }
    console.warn(`admin-notify: на сцене ${n}/${maxScenes} нет пустого места под текст, перерисовываю`);
    last = scene;
    lastPrompt = prompt;
    if (deadline - Date.now() < MIN_ATTEMPT_MS) break;
  }
  return { jpeg: await withOverlay(last!), prompt: lastPrompt, scenes: maxScenes, fallback: true };
}
