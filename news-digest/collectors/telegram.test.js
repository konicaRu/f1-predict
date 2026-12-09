const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChannel, titleOf } = require('./telegram');

const HTML = `<html><div class="tgme_channel_info"></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="simply_formula/101">
  <a class="tgme_widget_message_photo_wrap" style="width:800px;background-image:url('https://cdn.t.me/p1.jpg')"></a>
  <div class="tgme_widget_message_text js-message_text" dir="auto"><b>Ферстаппен подарил шлем Ламбьязе</b><br/><br/>Подпись: &quot;Друзья навсегда&quot; <a href="https://x">ссылка</a></div>
  <a class="tgme_widget_message_date" href="https://t.me/simply_formula/101"><time datetime="2026-12-09T09:28:30+00:00" class="time">09:28</time></a>
</div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="simply_formula/102">
  <a class="tgme_widget_message_photo_wrap" style="background-image:url('https://cdn.t.me/p2.jpg')"></a>
  <time datetime="2026-12-09T10:00:00+00:00"></time>
</div></div></html>`;

test('parseChannel: пост с текстом → запись; пост без текста пропущен', () => {
  const items = parseChannel(HTML);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0], {
    url: 'https://t.me/simply_formula/101',
    title: 'Ферстаппен подарил шлем Ламбьязе',
    text: 'Ферстаппен подарил шлем Ламбьязе\nПодпись: "Друзья навсегда" ссылка',
    image_url: 'https://cdn.t.me/p1.jpg',
    published_at: new Date('2026-12-09T09:28:30Z'),
  });
});

test('titleOf: длинная первая строка режется по слову с многоточием', () => {
  const long = 'Слово '.repeat(40).trim();
  const t = titleOf(long);
  assert.ok(t.length <= 141 && t.endsWith('…') && !t.includes('Слов…'));
  assert.equal(titleOf('Коротко'), 'Коротко');
});
