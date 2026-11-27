// Общая логика баннеров к гонке (2026-11-27): стиль страны гонки, промпт сцены и поиск
// пустого картуша под текст. Чистые функции без зависимостей — модуль импортируют и Edge Function
// admin-notify (Deno, «Спасибо за прогноз»), и scripts/telegram (Node, напоминание в день дедлайна).
//
// Принцип: модель рисует сцену и ПУСТОЙ картуш в стиле страны, а текст пишем мы — бесплатные
// модели путают кириллицу («СДЕЛАБА» вместо «СДЕЛАЛА»), а проверка Gemini такие ошибки пропускала.
// Перед наложением текста картинка проверяется: под текст должен быть ровный светлый участок
// достаточного размера — тогда текст ничего не перекрывает и читается. Нет такого участка —
// сцену перерисовываем.

// fontKey — ключ в banner-fonts.json (файл шрифта в scripts/banner/fonts/ и цвет текста): шрифт
// подобран под регион из системных шрифтов с кириллицей (пользователь отказался качать сторонние).
const STYLES = [
  {
    match: ['abu dhabi', 'qatar', 'bahrain', 'saudi'],
    region: 'arabic',
    fontKey: 'arabic',
    art: '1950s vintage Arabian Gulf travel poster, hand-painted gouache, sand gold, turquoise and deep red palette, arabesque geometric ornament border',
    cartouche: 'an ornate Arabic-style cartouche with arabesque ornament frame',
  },
  {
    match: ['japan', 'chinese', 'china', 'singapore', 'malaysia'],
    region: 'asia',
    fontKey: 'asia',
    art: '1950s vintage East Asian travel poster, woodblock print style, vermilion red, indigo, cream and black palette, cloud and wave motifs',
    cartouche: 'a lacquered East Asian style frame panel with cloud motifs',
  },
  {
    match: ['miami', 'las vegas', 'united states', 'canad'],
    region: 'america',
    fontKey: 'america',
    art: '1950s vintage American roadside and diner poster, bright pastel turquoise, cherry red and chrome, starbursts',
    cartouche: 'a retro 1950s American sign panel with chrome rim and starbursts',
  },
  {
    match: ['mexico', 'brazil', 'spanish', 'barcelona', 'spain'],
    region: 'latin',
    fontKey: 'latin',
    art: '1950s vintage Latin travel poster, warm terracotta, sun yellow, emerald and magenta palette, folk ornament',
    cartouche: 'a sunny folk-art painted tile panel with floral border',
  },
  {
    match: ['monaco', 'italian', 'italy', 'emilia', 'austria', 'hungar', 'azerbaijan', 'baku'],
    region: 'europe',
    fontKey: 'europe',
    art: '1950s vintage European riviera travel poster, hand-painted lithograph, cream, Mediterranean blue and racing red palette',
    cartouche: 'an elegant classical cartouche with gilded baroque frame',
  },
];

const DEFAULT_STYLE = {
  match: [],
  region: 'classic',
  fontKey: 'classic',
  art: '1950s vintage hand-painted motor racing poster, aged cream paper, bold red, dark green and gold palette, checkered flags',
  cartouche: 'a classic vintage racing poster plaque with gold double border',
  ink: [120, 24, 24],
};

export function styleForRace(raceName) {
  const n = String(raceName ?? '').toLowerCase();
  return STYLES.find((s) => s.match.some((m) => n.includes(m))) ?? DEFAULT_STYLE;
}

const COLORS = ['red', 'dark green', 'silver', 'blue', 'yellow', 'orange', 'white', 'black and gold', 'teal', 'burgundy'];
const WEATHER = [
  'at golden sunset', 'on a bright sunny morning', 'in light rain with spray behind the wheels',
  'at dusk under the first floodlights', 'on a misty early morning', 'under dramatic stormy clouds',
  'on a hot hazy afternoon', 'at night under circuit lights',
];

export function pickScene(rand = Math.random) {
  const pick = (list) => list[Math.floor(rand() * list.length) % list.length];
  return { color: pick(COLORS), number: 1 + (Math.floor(rand() * 99) % 99), weather: pick(WEATHER) };
}

// kind: 'thanks' — пилот довольный мчит по трассе; 'reminder' — пустая машина ждёт на старте.
// В промпт попадает только название гонки: содержимое чьего-либо прогноза — никогда (слепой прогноз).
export function buildScenePrompt(kind, raceName, scene, style = styleForRace(raceName)) {
  const action = kind === 'reminder'
    ? `an empty ${scene.color} retro open-wheel race car with number ${scene.number} waits alone on the starting grid with its cockpit open, a pit crew member in overalls waves an invitation to come and drive`
    : `a smiling driver in leather helmet and goggles races a ${scene.color} retro open-wheel race car with number ${scene.number}`;
  return (
    `Wide horizontal banner, ${style.art}. ` +
    `Scene on the LEFT 45% of the image: at the ${raceName} ${scene.weather}, ${action}, ` +
    `with recognisable local scenery of that place in the background. ` +
    `On the RIGHT 50% of the image: a large RECTANGULAR panel with straight edges in the style of ${style.cartouche}, ` +
    `ornament only along its thin border; the inside of the panel is a big completely EMPTY plain light ivory area, ` +
    `blank, nothing inside it. Absolutely no text, no letters, no words, no numbers except on the car, no logos anywhere.`
  );
}

// --- Поиск места под текст ---------------------------------------------------------------
//
// Вход — картинка, уменьшенная до сетки gw×gh (по пикселю на клетку) в оттенках серого, плюс
// карта «неровности» (локальный перепад яркости). Клетка годится под текст, если она светлая и
// ровная. Ищем самый большой прямоугольник из годных клеток в правой части (классический
// «максимальный прямоугольник в гистограмме»).

export const GRID_W = 192;
export const GRID_H = 64;

// RGBA-пиксели картинки (imagescript .bitmap в Deno, canvas getImageData в браузере Playwright)
// → сетка яркостей GRID_W×GRID_H усреднением по блокам. Именно усреднение, а не resize:
// у imagescript resize «ближайшим соседом», и фактура бумаги превращалась в шум — пустой
// картуш не находился (тест 2026-11-27).
export function grayGrid(rgba, width, height, gw = GRID_W, gh = GRID_H) {
  const sum = new Float64Array(gw * gh);
  const cnt = new Uint32Array(gw * gh);
  for (let y = 0; y < height; y++) {
    const gy = Math.min(gh - 1, Math.floor((y * gh) / height));
    for (let x = 0; x < width; x++) {
      const gx = Math.min(gw - 1, Math.floor((x * gw) / width));
      const i = (y * width + x) * 4;
      sum[gy * gw + gx] += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      cnt[gy * gw + gx]++;
    }
  }
  const gray = new Uint8Array(gw * gh);
  for (let i = 0; i < gray.length; i++) gray[i] = Math.round(sum[i] / Math.max(1, cnt[i]));
  return gray;
}

const LIGHT_MIN = 165; // ниже — фон тёмный, тёмный текст на нём читается плохо
const ROUGH_MAX = 14; // выше — на участке есть рисунок/детали сцены

// gray — Uint8Array/массив длины GRID_W*GRID_H (яркость 0..255) уменьшенной картинки.
export function roughnessMap(gray, gw = GRID_W, gh = GRID_H) {
  const rough = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const v = gray[y * gw + x];
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          m = Math.max(m, Math.abs(gray[yy * gw + xx] - v));
        }
      }
      rough[y * gw + x] = m;
    }
  }
  return rough;
}

// Возвращает {x, y, w, h} в долях картинки (0..1) или null, если ровного светлого участка
// нужного размера нет — тогда сцену надо перерисовать.
// Минимум 0.26×0.36 картинки (≈400×185 px на 1536×512): меньше — три строки текста станут мелкими.
export function findTextBox(gray, { gw = GRID_W, gh = GRID_H, minX = 0.4, minW = 0.26, minH = 0.36 } = {}) {
  const rough = roughnessMap(gray, gw, gh);
  const x0 = Math.floor(gw * minX);
  const heights = new Array(gw).fill(0);
  let best = null;
  for (let y = 0; y < gh; y++) {
    for (let x = x0; x < gw; x++) {
      const i = y * gw + x;
      const ok = gray[i] >= LIGHT_MIN && rough[i] <= ROUGH_MAX;
      heights[x] = ok ? heights[x] + 1 : 0;
    }
    // Максимальный прямоугольник в гистограмме heights[x0..gw).
    const stack = [];
    for (let x = x0; x <= gw; x++) {
      const h = x < gw ? heights[x] : 0;
      let start = x;
      while (stack.length && stack[stack.length - 1].h >= h) {
        const top = stack.pop();
        const w = x - top.start;
        const area = top.h * w;
        // Самый большой по площади может оказаться узкой полосой — текст туда не влезет.
        // Поэтому сравниваем только кандидатов, которые уже проходят по минимальным размерам.
        const fits = w >= minW * gw && top.h >= minH * gh;
        if (fits && (!best || area > best.area)) best = { area, x: top.start, y: y - top.h + 1, w, h: top.h };
        start = top.start;
      }
      stack.push({ start, h });
    }
  }
  if (!best) return null;
  const box = { x: best.x / gw, y: best.y / gh, w: best.w / gw, h: best.h / gh };
  if (box.w < minW || box.h < minH) return null;
  return box;
}

// Отступ внутрь найденного участка: текст не должен касаться рамки картуша.
export function insetBox(box, padX = 0.05, padY = 0.08) {
  return {
    x: box.x + box.w * padX,
    y: box.y + box.h * padY,
    w: box.w * (1 - 2 * padX),
    h: box.h * (1 - 2 * padY),
  };
}

// Средняя яркость участка (0..255) — для проверки контраста текста.
export function meanLuma(gray, box, gw = GRID_W, gh = GRID_H) {
  const xa = Math.floor(box.x * gw), xb = Math.ceil((box.x + box.w) * gw);
  const ya = Math.floor(box.y * gh), yb = Math.ceil((box.y + box.h) * gh);
  let s = 0, n = 0;
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) { s += gray[y * gw + x]; n++; }
  return n ? s / n : 0;
}

// Контраст по WCAG между цветом текста и серым фоном. 4.5 — порог «обычный текст читается».
export function contrastRatio(rgb, bgLuma) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const L1 = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  const L2 = lin(bgLuma);
  const [a, b] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (a + 0.05) / (b + 0.05);
}

export const MIN_CONTRAST = 4.5;

// Нейтрально, без рода («сделал/сделала»): пола в профиле нет. Фраза разбита на короткие строки —
// одной длинной строкой текст ужимался под ширину картуша и становился мелким.
export function reminderLines(displayName) {
  return [`${String(displayName).toUpperCase()},`, 'ТВОЕГО ПРОГНОЗА', 'ЕЩЁ НЕТ!', 'МЫ ЖДЁМ ТЕБЯ!'];
}
