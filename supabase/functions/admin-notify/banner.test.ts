import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { decode, Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import {
  buildScenePrompt,
  contrastRatio,
  findTextBox,
  grayGrid,
  GRID_H,
  GRID_W,
  pickScene,
  reminderLines,
  styleForRace,
} from '../_shared/race-banner.mjs';
import FONTS from '../_shared/banner-fonts.json' with { type: 'json' };
import { THANKS_TEXT_B64 } from './banner-assets.ts';
import { assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { BANNER_HEIGHT, BANNER_WIDTH, generateScene, makeThanksImage } from './banner.ts';

const seq = (...xs: number[]) => {
  let i = 0;
  return () => xs[i++ % xs.length];
};

// Синтетическая «сцена»: слева пёстрая полоса (машина/пейзаж), справа — пустая светлая панель
// заданного размера или такая же пестрота (сцена без места под текст).
function scene({ panel }: { panel: boolean }): Image {
  const img = new Image(BANNER_WIDTH, BANNER_HEIGHT);
  for (let y = 1; y <= BANNER_HEIGHT; y++) {
    for (let x = 1; x <= BANNER_WIDTH; x++) {
      const inPanel = panel && x > 900 && x < 1450 && y > 90 && y < 430;
      const stripes = ((x >> 3) + (y >> 3)) % 2 === 0 ? 0x30405aff : 0xd8b070ff;
      img.setPixelAt(x, y, inPanel ? 0xf4ecd8ff : stripes);
    }
  }
  return img;
}

Deno.test('styleForRace: Абу-Даби и Катар — арабский стиль, неизвестная гонка — классика', () => {
  assertEquals(styleForRace('Abu Dhabi Grand Prix').region, 'arabic');
  assertEquals(styleForRace('Qatar Grand Prix').region, 'arabic');
  assertEquals(styleForRace('Bahrain Grand Prix in Malaysia').region, 'arabic');
  assertEquals(styleForRace('Japanese Grand Prix').region, 'asia');
  assertEquals(styleForRace('Las Vegas Grand Prix').region, 'america');
  assertEquals(styleForRace('Monaco Grand Prix').region, 'europe');
  assertEquals(styleForRace('Narnia Grand Prix').region, 'classic');
});

Deno.test('каждый стиль имеет шрифт, цвет и готовый блок текста', () => {
  for (const race of ['Abu Dhabi', 'Japanese', 'Miami', 'Mexico City', 'Monaco', 'British']) {
    const key = styleForRace(`${race} Grand Prix`).fontKey;
    assert((FONTS as Record<string, unknown>)[key], `шрифт ${key} описан в banner-fonts.json`);
    assert(THANKS_TEXT_B64[key], `блок текста ${key} собран make-assets.py`);
  }
});

Deno.test('цвета текста читаются на светлом картуше (контраст ≥ 4.5)', () => {
  for (const [key, f] of Object.entries(FONTS as Record<string, { ink: number[] }>)) {
    assert(contrastRatio(f.ink, 235) >= 4.5, `${key}: контраст ${contrastRatio(f.ink, 235).toFixed(1)}`);
  }
});

Deno.test('pickScene: крайние значения rand дают валидную сцену', () => {
  for (const r of [0, 0.5, 0.999999]) {
    const s = pickScene(seq(r));
    assert(s.color && s.weather);
    assert(s.number >= 1 && s.number <= 99);
  }
});

Deno.test('buildScenePrompt: стиль страны, трасса, пустой картуш, запрет текста', () => {
  const s = { color: 'silver', number: 12, weather: 'in light rain' };
  const thanks = buildScenePrompt('thanks', 'Abu Dhabi Grand Prix', s);
  assertStringIncludes(thanks, 'Arabian');
  assertStringIncludes(thanks, 'Abu Dhabi Grand Prix');
  assertStringIncludes(thanks, 'number 12');
  assertStringIncludes(thanks, 'EMPTY');
  assertStringIncludes(thanks, 'no text');
  assertStringIncludes(buildScenePrompt('reminder', 'Abu Dhabi Grand Prix', s), 'waits alone on the starting grid');
});

Deno.test('reminderLines: нейтральная формулировка без рода', () => {
  assertEquals(reminderLines('Martini'), ['MARTINI,', 'ТВОЕГО ПРОГНОЗА', 'ЕЩЁ НЕТ!', 'МЫ ЖДЁМ ТЕБЯ!']);
});

Deno.test('findTextBox: находит пустую панель и не находит места на пёстрой сцене', () => {
  const withPanel = scene({ panel: true });
  const box = findTextBox(grayGrid(withPanel.bitmap, withPanel.width, withPanel.height));
  assert(box, 'панель найдена');
  assert(box!.x >= 900 / BANNER_WIDTH - 0.02 && box!.x + box!.w <= 1450 / BANNER_WIDTH + 0.02, 'по ширине внутри панели');
  assert(box!.y >= 90 / BANNER_HEIGHT - 0.03 && box!.y + box!.h <= 430 / BANNER_HEIGHT + 0.03, 'по высоте внутри панели');
  const busy = scene({ panel: false });
  assertEquals(findTextBox(grayGrid(busy.bitmap, busy.width, busy.height)), null);
});

Deno.test('grayGrid: размер сетки', () => {
  const img = scene({ panel: true });
  assertEquals(grayGrid(img.bitmap, img.width, img.height).length, GRID_W * GRID_H);
});

Deno.test('makeThanksImage: есть картуш — текст вписан с первой сцены, без запасной панели', async () => {
  let calls = 0;
  const jpeg = await scene({ panel: true }).encodeJPEG(90);
  const res = await makeThanksImage('Abu Dhabi Grand Prix', () => { calls++; return Promise.resolve(jpeg); });
  assertEquals([res.scenes, res.fallback, calls], [1, false, 1]);
  assertStringIncludes(res.prompt, 'Arabian');
  const out = await decode(res.jpeg);
  assertEquals([out.width, out.height], [BANNER_WIDTH, BANNER_HEIGHT]);
  // В панели появился текст: середина картуша больше не однотонная.
  const gray = grayGrid((out as Image).bitmap, out.width, out.height);
  assertEquals(findTextBox(gray, { minW: 0.3, minH: 0.6 }), null, 'панель занята текстом');
});

Deno.test('makeThanksImage: места нет ни на одной сцене — 3 попытки и запасная панель', async () => {
  let calls = 0;
  const jpeg = await scene({ panel: false }).encodeJPEG(90);
  const res = await makeThanksImage('Monaco Grand Prix', () => { calls++; return Promise.resolve(jpeg); });
  assertEquals([res.fallback, calls], [true, 3]);
  assertEquals([res.jpeg[0], res.jpeg[1]], [0xff, 0xd8]);
});

Deno.test('makeThanksImage: сцена не того размера приводится к размеру баннера', async () => {
  const small = new Image(800, 300).fill(0x336699ff);
  const res = await makeThanksImage('British Grand Prix', () => Promise.resolve(small.encodeJPEG(80)), { maxScenes: 1 });
  const out = await decode(res.jpeg);
  assertEquals([out.width, out.height], [BANNER_WIDTH, BANNER_HEIGHT]);
});

Deno.test('makeThanksImage: первая сцена не сгенерирована — ошибка наверх (уведомление уйдёт текстом)', async () => {
  await assertRejects(
    () => makeThanksImage('Abu Dhabi Grand Prix', () => Promise.reject(new Error('The signal has been aborted'))),
    Error,
    'aborted',
  );
});

Deno.test('makeThanksImage: сбой на второй сцене — прошлая сцена с запасной панелью, а не ошибка', async () => {
  const busy = await scene({ panel: false }).encodeJPEG(90);
  let calls = 0;
  const res = await makeThanksImage('Monaco Grand Prix', () => {
    calls++;
    return calls === 1 ? Promise.resolve(busy) : Promise.reject(new Error('timeout'));
  });
  assertEquals([res.fallback, calls], [true, 2]);
  assertStringIncludes(res.prompt, 'Monaco Grand Prix');
});

Deno.test('makeThanksImage: генератор получает общий срок ~120 с', async () => {
  const jpeg = await scene({ panel: true }).encodeJPEG(90);
  let got = 0;
  const before = Date.now();
  await makeThanksImage('British Grand Prix', (_p, deadline) => { got = deadline; return Promise.resolve(jpeg); });
  assert(got - before >= 119000 && got - before <= 121000, `срок ${got - before} мс`);
});

Deno.test('generateScene: срок истёк — попытка не начинается (без запроса в сеть)', async () => {
  await assertRejects(
    () => generateScene('p', 'acc', 'tok', { deadline: Date.now() + 1000 }),
    Error,
    'не хватило времени',
  );
});
