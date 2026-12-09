const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFeed, cleanText, cleanGoogleNews } = require('./rss');

test('RSS 2.0: CDATA, HTML в описании, сущности, дата, картинка', () => {
  const xml = `<?xml version="1.0"?><rss><channel><title>X</title>
    <item><title><![CDATA[Hamilton &amp; Ferrari: "Wir sind bereit"]]></title>
      <link>https://example.de/a?id=1</link>
      <description>&lt;p&gt;Der Brite &lt;b&gt;spricht&lt;/b&gt; &#252;ber 2027&lt;/p&gt;</description>
      <pubDate>Wed, 09 Dec 2026 14:09:04 +0100</pubDate>
      <media:content url="https://img.example.de/1.jpg" medium="image"/>
    </item>
    <item><title>Без ссылки</title></item>
  </channel></rss>`;
  const items = parseFeed(xml);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], {
    url: 'https://example.de/a?id=1',
    title: 'Hamilton & Ferrari: "Wir sind bereit"',
    text: 'Der Brite spricht über 2027',
    image_url: 'https://img.example.de/1.jpg',
    published_at: new Date('2026-12-09T13:09:04Z'),
  });
});

test('Atom: ссылка alternate, summary, published', () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>F</title>
    <entry><title type="html">Norris extends</title>
      <link rel="self" href="https://x.com/self"/><link rel="alternate" href="https://x.com/news/1"/>
      <summary>Short text</summary><published>2026-12-09T10:00:00Z</published></entry></feed>`;
  const [i] = parseFeed(xml);
  assert.equal(i.url, 'https://x.com/news/1');
  assert.equal(i.title, 'Norris extends');
  assert.equal(i.text, 'Short text');
  assert.equal(i.published_at.toISOString(), '2026-12-09T10:00:00.000Z');
  assert.equal(i.image_url, null);
});

test('битая дата → null, а не Invalid Date', () => {
  const [i] = parseFeed('<rss><item><title>T</title><link>https://a.b/c</link><pubDate>вчера</pubDate></item></rss>');
  assert.equal(i.published_at, null);
});

test('cleanText: двойное экранирование и пробелы', () => {
  assert.equal(cleanText('  a&amp;amp;b \n\t c '), 'a&b c');
});

test('Google News: снимаем « - Издание» и анонс-дубль заголовка', () => {
  const out = cleanGoogleNews(
    { url: 'https://news.google.com/x', title: 'Verstappen: Neue Ära bei Red Bull - auto motor und sport', text: 'Verstappen: Neue Ära bei Red Bull auto motor und sport', image_url: null, published_at: null },
    'auto motor und sport',
  );
  assert.equal(out.title, 'Verstappen: Neue Ära bei Red Bull');
  assert.equal(out.text, '');
});

test('YouTube Atom: описание из media:description, превью из media:thumbnail', () => {
  const xml = `<feed><entry><title>Unboxing our 2027 car</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
    <published>2026-12-09T12:00:00+00:00</published><media:group><media:title>Unboxing</media:title>
    <media:thumbnail url="https://i.ytimg.com/vi/abc/hqdefault.jpg" width="480" height="360"/>
    <media:description>First look at the new car</media:description></media:group></entry></feed>`;
  const [i] = parseFeed(xml);
  assert.equal(i.url, 'https://www.youtube.com/watch?v=abc');
  assert.equal(i.text, 'First look at the new car');
  assert.equal(i.image_url, 'https://i.ytimg.com/vi/abc/hqdefault.jpg');
});
