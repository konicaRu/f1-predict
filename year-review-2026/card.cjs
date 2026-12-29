// Картинки итогов: node year-review-2026/card.cjs → out/*.png, общая и личные (нужен Chrome).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { scene } = require('./scene.cjs');

const W = 1400; const GROUP_H = 1975; const PERSON_H = 1770;
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f');
const plural = (n, one, few, many) => { const d = n % 10; const h = n % 100; return d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many; };
const posts = (n) => `${num(n)} ${plural(n, 'пост', 'поста', 'постов')}`;

const share = (n, of) => `${Math.max(1, Math.round((100 * n) / of))}%`;

const CSS = `*{box-sizing:border-box;margin:0}body{width:${W}px;position:relative;overflow:hidden;font-family:'Segoe UI',sans-serif;color:#1c2452}
.bg{position:absolute;inset:0}.head{position:absolute;left:44px;top:128px;display:flex;gap:28px;align-items:center;color:#fff;text-shadow:0 2px 12px #0a2a6a99}
.ava{width:150px;height:150px;border-radius:50%;border:8px solid #fff;background:#0b0e14;display:grid;place-items:center;font:700 62px Bahnschrift;color:#fff;text-shadow:none;box-shadow:0 8px 24px #0a2a6a66}.ava b{color:#00e5ff}
.head small{display:block;font:600 30px Bahnschrift;letter-spacing:3px}.head h1{font:600 66px/1.1 Bahnschrift}
.tag{position:absolute;right:56px;top:0;width:176px;padding:122px 0 44px;text-align:center;font:700 27px/1.05 Bahnschrift;background:repeating-conic-gradient(#0b0e14 0 25%,#fff 0 50%) 0 0/44px 44px no-repeat,#fff;background-size:44px 44px,auto;background-repeat:repeat-x,repeat;clip-path:polygon(0 0,100% 0,100% 100%,50% 86%,0 100%);color:#0b0e14}.tag i{font-style:normal;color:#ff2e63}
.grid{position:absolute;left:44px;top:318px;width:1020px;display:grid;grid-template-columns:repeat(12,1fr);gap:22px}
.t{position:relative;border-radius:22px;padding:22px 26px;background:linear-gradient(140deg,#ffffffee,#e6f1ffd9);border:2px solid #fff;box-shadow:0 10px 28px #0d3a8a40}
.t .i{position:absolute;right:20px;top:18px;font-size:42px;line-height:1}.l{font:600 20px/1.2 Bahnschrift;letter-spacing:1.2px;text-transform:uppercase;color:#48558a;padding-right:56px}
.n{font:700 58px/1.05 Bahnschrift;color:#1f2a9c}.m{font:700 40px/1.1 Bahnschrift;color:#1f2a9c;margin:4px 0}.s{font-size:22px;line-height:1.3}.q{font-size:24px;line-height:1.32;margin-top:8px}
.chip{display:inline-block;margin:10px 8px 0 0;padding:4px 14px;border-radius:11px;background:#cddfff;font-size:21px;font-weight:600}
.r{display:grid;grid-template-columns:38px 146px 1fr 62px 60px;align-items:center;gap:8px;font-size:25px;font-weight:600;margin-top:9px}.l+.r{margin-top:26px}.r .b{height:20px;border-radius:10px;background:linear-gradient(90deg,#00c8e6,#3b56e0)}.r.top .b{background:linear-gradient(90deg,#ff2e63,#ff8a3d)}.r u{text-decoration:none;text-align:right;font:600 23px Bahnschrift;color:#48558a}.r em{font:700 28px Bahnschrift;text-align:right}.r span:first-child{font-size:31px;text-align:center}
.h{display:flex;align-items:flex-end;gap:5px;height:92px;margin-top:14px}.h i{flex:1;border-radius:4px 4px 0 0;background:#7f9cf0}.h i.p{background:#ff2e63}.ax{display:flex;justify-content:space-between;font-size:17px;color:#48558a}
.mood{position:relative;height:20px;border-radius:10px;margin:26px 0 12px;background:linear-gradient(90deg,#3b56e0,#00c8e6,#ffc83d)}.mood b{position:absolute;top:-9px;width:38px;height:38px;margin-left:-19px;border-radius:50%;background:#fff;border:7px solid #ff2e63}
.foot{position:absolute;left:44px;bottom:52px;font-size:20px;font-weight:600;color:#33509a}`;

const tile = (span, icon, label, body) => `<div class="t" style="grid-column:span ${span}"><div class="i">${icon}</div><div class="l">${label}</div>${body}</div>`;
const rows = (list, icons) => list.map(([name, n, pct], i) => `<div class="r${i ? '' : ' top'}"><span>${icons[i] || ''}</span><span>${esc(name)}</span><div class="b" style="width:${Math.round((100 * n) / list[0][1])}%"></div><em>${num(n)}</em><u>${pct}%</u></div>`).join('');
const TOP = ['1', '2', '3', '4', '5'];
const said = (list, n = 4) => `${rows(list.slice(0, n), TOP)}<div class="s" style="font-size:18px;margin-top:10px;color:#48558a">% от всех упоминаний</div>`;

function groupHtml(s, t) {
  const [month, monthN] = s.months[0]; const [day, dayN] = s.days[0]; const [, mm, dd] = day.split('-').map(Number);
  const author = (id) => [...s.longest, ...s.discussed].find((x) => x.id === id);
  const owl = [...s.people].sort((a, b) => b.night - a.night)[0]; const talk = author(t.discussed.id); const long = author(t.longest.id);
  const cap = MONTHS[Number(month.slice(5)) - 1];
  const tiles = [
    tile(6, '💬', 'Своих постов за год', `<div class="n">${num(s.total)}</div><span class="chip">+ ${num(s.forwards)} ${plural(s.forwards, 'пересылка', 'пересылки', 'пересылок')}</span>`),
    tile(6, '🔥', 'Самый жаркий месяц', `<div class="m" style="font-size:36px">${cap[0].toUpperCase()}${cap.slice(1)} · ${posts(monthN)}</div><div class="s">${esc(t.month)}</div><span class="chip">${share(monthN, s.total)} всех постов года</span>`),
    tile(7, '🏆', 'Кто больше всех писал', rows(s.people.map((p) => [p.name, p.posts, Math.round((100 * p.posts) / s.total)]), ['🥇', '🥈', '🥉', '🌸'])),
    tile(5, '📅', 'Самый активный день', `<div class="n">${dd} ${OF[mm - 1]}</div><span class="chip">${posts(dayN)} · ${share(dayN, s.total)} года</span><div class="s" style="margin-top:10px">${esc(t.day)}</div>`),
    tile(7, '📜', 'Самый крупный пост', `<div class="m">${esc(long.name)} · ${long.len} ${plural(long.len, 'знак', 'знака', 'знаков')}</div><div class="q">«${esc(t.longest.quote)}»</div><span class="chip">${esc(t.longest.note)}</span>`),
    tile(5, '☀️', 'Самый добрый пост', `<div class="m">${esc(t.joy.name)}</div><div class="q">«${esc(t.joy.quote)}»</div>`),
    tile(6, '🏎️', 'О ком говорили чаще', said(s.drivers, 5)),
    tile(6, '🏁', 'О какой команде говорили', said(s.teams, 5)),
    tile(7, '🗣️', 'Самый обсуждаемый пост', `<div class="m">${esc(t.discussed.name)} · ${talk.n} ${plural(talk.n, 'ответ', 'ответа', 'ответов')}</div><div class="q">«${esc(t.discussed.quote)}»</div>`),
    tile(5, '🦉', 'Ночной житель', `<div class="m">${esc(owl.name)}</div><div class="s">${posts(owl.night)} с полуночи до шести утра</div><span class="chip">${share(owl.night, owl.posts)} своих постов</span>`),
    tile(12, '👀', 'Тихие наблюдатели', `<div style="padding-right:64px">${s.quiet.map(([n, c]) => `<span class="chip">${esc(t.quiet[n] || n)} · ${c}</span>`).join('')}</div>`),
  ].join('');
  return page(s, 'Ф<b>1</b>', t.group, tiles, 2026, GROUP_H);
}

function page(s, badge, title, tiles, seed, H) {
  const [, um, ud] = s.until.split('-').map(Number);
  return `<!doctype html><meta charset="utf-8"><style>${CSS}body{height:${H}px}</style><div class="bg">${scene(W, H, seed)}</div>
<div class="tag">F1<br><i>PREDICT</i></div><div class="head"><div class="ava"><span>${badge}</span></div><div><small>ИТОГИ 2026 ГОДА</small><h1>${esc(title)}</h1></div></div>
<div class="grid">${tiles}</div><div class="foot">Посты с 1 января по ${ud} ${OF[um - 1]} 2026, без пересылок и ботов</div>`;
}

function personHtml(s, t, p) {
  const x = t.people[p.name]; const place = s.people.indexOf(p) + 1; const peak = p.hours.indexOf(Math.max(...p.hours)); const max = p.hours[peak];
  const [to, toN] = p.replyTo[0]; const len = p.longest.find((l) => l.id === x.longest.id).len; const note = (n) => (n ? `<span class="chip">${esc(n)}</span>` : '');
  const dayOfYear = Math.round((Date.parse(s.until) - Date.parse('2025-12-31')) / 864e5);
  const pages = Math.max(1, Math.round(p.chars / 1800));
  const tiles = [
    tile(5, ['🥇', '🥈', '🥉', '🌸'][place - 1], 'Своих постов за год', `<div class="n">${num(p.posts)}</div><span class="chip">${place} место · ${share(p.posts, s.total)} всех постов</span>`),
    tile(7, '🎖️', 'Звание года', `<div class="m" style="font-size:36px">${esc(x.title)}</div><div class="s">${esc(x.why)}</div>`),
    tile(5, '📚', 'Написано текста', `<div class="m" style="margin:10px 0">≈ ${pages} ${plural(pages, 'страница', 'страницы', 'страниц')}</div><div class="s">если издать книгой</div><span class="chip">${num(p.chars)} ${plural(p.chars, 'знак', 'знака', 'знаков')}</span>`),
    tile(7, '📜', 'Самый крупный пост', `<div class="m">${len} ${plural(len, 'знак', 'знака', 'знаков')}</div><div class="q">«${esc(x.longest.quote)}»</div>${note(x.longest.note)}`),
    tile(7, '☀️', 'Самый добрый пост', `<div class="q" style="font-size:29px;font-weight:600">«${esc(x.joy.quote)}»</div>${note(x.joy.note)}`),
    tile(5, '🌡️', 'Настроение', `<div class="mood"><b style="left:${p.joyShare}%"></b></div><div class="ax"><span>спокойный стратег</span><span>вечный оптимист</span></div><span class="chip">${posts(p.joy)} с радостью · ${share(p.joy, p.posts)}</span>`),
    tile(6, '⏰', 'Любимое время', `<div class="m" style="font-size:34px">${esc(x.time)}</div><div class="h">${p.hours.map((n, i) => `<i class="${i === peak ? 'p' : ''}" style="height:${Math.max(3, Math.round((100 * n) / max))}%"></i>`).join('')}</div><div class="ax"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div><div class="s">Пик — с ${peak} до ${peak + 1} ч</div>`),
    tile(6, '📆', 'Дней на связи', `<div class="n">${num(p.days)}</div><span class="chip">${share(p.days, dayOfYear)} дней года</span><span class="chip">${num(p.photos)} фото</span><div class="l" style="margin-top:24px">Ответы другим</div><div class="m" style="font-size:29px">${num(p.replies)} ${plural(p.replies, 'ответ', 'ответа', 'ответов')} · ${share(p.replies, p.posts)} своих постов</div><div class="s">Главный собеседник — ${esc(to)}: ${toN} ${plural(toN, 'ответ', 'ответа', 'ответов')}</div>`),
    x.instead ? tile(6, x.instead.icon, esc(x.instead.label), x.instead.items.map((i) => `<span class="chip">${esc(i)}</span>`).join(''))
      : tile(6, '🏎️', 'О ком говорит чаще', said(p.drivers)),
    tile(6, '🏁', 'О какой команде говорит', said(p.teams) + (x.team ? `<div class="q">«${esc(x.team.quote)}»</div>` : '')),
  ].join('');
  return page(s, esc(p.name[0]), p.name, tiles, 2026 + place, PERSON_H);
}

const chrome = () => [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const fileUrl = (file) => `file:///${file.replace(/\\/g, '/').replace(/^\//, '')}`;

// Без H высота берётся по содержимому: страница сама пишет её в <title>.
function shoot(html, name, H) {
  const out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `${name}.html`); fs.writeFileSync(file, html);
  H ||= Number(/<title>(\d+)/.exec(execFileSync(chrome(), ['--headless=new', '--disable-gpu', `--window-size=${W},900`, '--dump-dom', fileUrl(file)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000 }))[1]);
  execFileSync(chrome(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, `--screenshot=${path.join(out, `${name}.png`)}`, fileUrl(file)], { stdio: 'ignore', timeout: 60000 });
  console.log(`out/${name}.png`);
}

module.exports = { shoot, esc, num, plural };

if (require.main === module) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));
  const s = read('stats.json'); const t = read('texts.json');
  shoot(groupHtml(s, t), 'group', GROUP_H);
  s.people.forEach((p) => shoot(personHtml(s, t, p), t.people[p.name].slug, PERSON_H));
}
