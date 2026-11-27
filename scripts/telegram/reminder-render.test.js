// Настоящая отрисовка баннера-напоминания в Chromium на синтетических сценах (без Cloudflare).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { renderReminderBanner } = require('./reminder-banner');

// Сцена 1536×512: слева пёстрые полосы, справа (по желанию) пустая светлая панель.
async function sceneJpeg(page, withPanel) {
  await page.setContent(`<div id="s" style="position:relative;width:1536px;height:512px;
    background:repeating-linear-gradient(45deg,#30405a 0 16px,#d8b070 16px 32px)">
    ${withPanel ? '<div style="position:absolute;left:900px;top:90px;width:550px;height:340px;background:#f4ecd8"></div>' : ''}
  </div>`);
  return page.locator('#s').screenshot({ type: 'jpeg', quality: 92 });
}

test('reminder banner: text goes into the empty panel; busy scene falls back after retries', async () => {
  const browser = await chromium.launch({ headless: true, timeout: 15000 });
  try {
    const page = await browser.newPage({ viewport: { width: 1536, height: 512 } });
    const panel = await sceneJpeg(page, true);
    const busy = await sceneJpeg(page, false);

    let calls = 0;
    const ok = await renderReminderBanner(browser, { raceName: 'Abu Dhabi Grand Prix', displayName: 'Martini',
      generate: async () => { calls++; return panel; } });
    assert.deepEqual([ok.fallback, ok.scenes, calls], [false, 1, 1]);
    assert.deepEqual([...ok.jpeg.subarray(0, 2)], [0xff, 0xd8]);

    calls = 0;
    const fb = await renderReminderBanner(browser, { raceName: 'Monaco Grand Prix', displayName: 'Pavel',
      generate: async () => { calls++; return busy; } });
    assert.deepEqual([fb.fallback, calls], [true, 3]);
  } finally {
    await browser.close();
  }
});
