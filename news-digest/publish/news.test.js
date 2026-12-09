const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceLinks, formatStory, formatLabelChange, formatDigest } = require('./news');

const SOURCES = {
  amus: { name: 'auto motor und sport' },
  bild: { name: 'Bild' },
  formula1: { name: 'formula1.com' },
  autosport: { name: 'Autosport', publisher: 'msn' },
  motorsport_com: { name: 'Motorsport.com', publisher: 'msn' },
  planetf1: { name: 'PlanetF1' },
};

test('sourceLinks: надёжные первыми, один на издателя, без signal, лимит', () => {
  const items = [
    { source_id: 'bild', tier: 'rumour', url: 'u-bild' },
    { source_id: 'planetf1', tier: 'signal', url: 'u-p' },
    { source_id: 'autosport', tier: 'trusted', url: 'u-as' },
    { source_id: 'motorsport_com', tier: 'trusted', url: 'u-msc' },
    { source_id: 'formula1', tier: 'official', url: 'u-f1' },
  ];
  assert.deepEqual(sourceLinks(items, SOURCES, 3).map((l) => l.url), ['u-f1', 'u-as', 'u-bild']);
});

test('formatStory: метка, важность, саммари, ссылки, пометка слуха', () => {
  const text = formatStory(
    { label: 'trusted', importance: 4, title_ru: 'Ferrari обсуждает продление', summary_ru: 'Коротко.' },
    [{ name: 'auto motor und sport', url: 'https://a', tier: 'trusted' }, { name: 'Bild', url: 'https://b', tier: 'rumour' }],
  );
  assert.equal(
    text,
    '🟡 Надёжный инсайд · важность 4/5\n<b>Ferrari обсуждает продление</b>\n\nКоротко.\n\nИсточники: <a href="https://a">auto motor und sport</a> · <a href="https://b">Bild</a> (слух)',
  );
});

test('formatLabelChange', () => {
  assert.equal(
    formatLabelChange({ title_ru: 'T', sent_label: 'rumour', label: 'confirmed' }, { name: 'formula1.com', url: 'https://f', tier: 'official' }),
    '🟠→🟢 <b>T</b>\nТеперь: 🟢 Подтверждено\nИсточник: <a href="https://f">formula1.com</a>',
  );
});

test('formatDigest: пусто и разбиение на сообщения по лимиту', () => {
  const now = new Date('2026-12-11T07:17:00Z');
  assert.match(formatDigest([], now)[0], /^📅 <b>Дайджест недели F1<\/b> · 04 дек – 11 дек\n\nЗа неделю заметных новостей не было\.$/);
  const big = Array.from({ length: 8 }, (_, k) => ({
    story: { label: 'confirmed', title_ru: `История ${k}`, summary_ru: 'ж'.repeat(900) },
    links: [{ name: 'BBC', url: 'https://b', tier: 'trusted' }],
  }));
  const msgs = formatDigest(big, now);
  assert.ok(msgs.length > 1);
  assert.ok(msgs.every((m) => m.length <= 4000));
  assert.ok(msgs[0].startsWith('📅') && msgs.join('\n').includes('8. 🟢 <b>История 7</b>'));
});

test('HTML экранируется: < > & в заголовке, кавычки в ссылке', () => {
  const text = formatStory({ label: 'rumour', importance: 2, title_ru: 'A <b> & C', summary_ru: null }, [
    { name: 'X&Y', url: 'https://a?b=1&c="2"', tier: 'trusted' },
  ]);
  assert.ok(text.includes('<b>A &lt;b&gt; &amp; C</b>'));
  assert.ok(text.includes('<a href="https://a?b=1&amp;c=&quot;2&quot;">X&amp;Y</a>'));
});
