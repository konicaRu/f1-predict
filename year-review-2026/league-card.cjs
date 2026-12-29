// Картинки лиги в духе телеграфики гонок: node year-review-2026/league-card.cjs → out/l-*.png (нужен Chrome).
const fs = require('fs');
const path = require('path');
const { shoot, esc, num, plural } = require('./card.cjs');
const { BOT } = require('./league.cjs');

const SHORT = 3; // столько прогнозов и меньше — короткая карточка
const RED = '#e10600'; const PURPLE = '#b14cff';
const points = (n) => `${num(n)} ${plural(n, 'очко', 'очка', 'очков')}`;
const hits = (n) => `${n} ${plural(n, 'точное попадание', 'точных попадания', 'точных попаданий')}`;
const times = (n) => `${n} ${plural(n, 'раз', 'раза', 'раз')}`;
const racesN = (n) => `${n} ${plural(n, 'гонка', 'гонки', 'гонок')}`;
const guesses = (n) => `${n} ${plural(n, 'прогноз', 'прогноза', 'прогнозов')}`;

const CSS = `*{box-sizing:border-box;margin:0}body{width:1400px;padding:0 56px 48px;position:relative;overflow-x:hidden;background:#101018;color:#fff;font-family:Bahnschrift,'Segoe UI',sans-serif}
.bg{position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,#0000 0 520px,#101018 900px),repeating-linear-gradient(45deg,#ffffff06 0 4px,#0000 4px 8px),repeating-linear-gradient(-45deg,#00000040 0 4px,#0000 4px 8px),linear-gradient(115deg,#1b1b27,#101018)}
.bg i{position:absolute;top:-40px;height:720px;transform:skewX(-24deg)}
.top{display:flex;align-items:stretch;height:64px;margin:0 -56px;background:#000}.top b{background:${RED};padding:0 58px 0 56px;font-size:32px;line-height:64px;font-style:italic;letter-spacing:1px;clip-path:polygon(0 0,100% 0,calc(100% - 28px) 100%,0 100%)}.top span{padding-left:22px;font-size:24px;line-height:64px;letter-spacing:3px;text-transform:uppercase;color:#d5d5de}
.top em{margin-left:auto;width:176px;background:repeating-conic-gradient(#fff 0 25%,#000 0 50%) 0 0/32px 32px;clip-path:polygon(28px 0,100% 0,100% 100%,0 100%)}
h1{font-size:128px;line-height:1;font-style:italic;font-weight:700;text-transform:uppercase;letter-spacing:-1px}
.grid{display:grid;grid-template-columns:repeat(12,1fr);gap:20px;margin-top:20px}
.t{background:linear-gradient(180deg,#242432,#1a1a25);border-top:5px solid var(--c);border-right:5px solid var(--c);border-top-right-radius:26px;padding:20px 26px 24px}
.l{font-size:21px;letter-spacing:1.5px;text-transform:uppercase;color:#a9a9ba;margin-bottom:8px}.m{font-size:42px;line-height:1.1;font-weight:700;font-style:italic;text-transform:uppercase}.s{font-size:24px;line-height:1.3;color:#d5d5de;margin-top:6px}.x{font-size:20px;color:#9292a6;margin-top:14px}
.n{font-size:74px;line-height:1;font-weight:700;font-style:italic}
.r{display:grid;grid-template-columns:34px 8px 176px 1fr 46px 70px;align-items:center;gap:14px;height:48px;font-size:27px;border-bottom:1px solid #ffffff14}.r i{height:28px;background:var(--k)}.r div{height:16px;background:var(--k);transform:skewX(-20deg)}.r b{text-align:right;font-size:29px}.r u{text-decoration:none;text-align:right;color:#a9a9ba;font-size:24px}.r span:first-child{color:#a9a9ba;text-align:center}
.tw{display:grid;grid-template-columns:52px 10px 1fr 92px 112px 84px;align-items:center;gap:14px;height:62px;margin-bottom:5px;background:#0c0c13;padding-right:18px;font-size:31px}.tw>span:first-child{height:62px;line-height:62px;text-align:center;background:#fff;color:#101018;font-weight:700}.tw i{height:40px;background:var(--k)}.tw b,.tw u,.tw s{text-align:right;text-decoration:none}.tw u,.tw s{font-size:25px;color:#b9b9c8}.tw.lead>span:first-child{background:${RED};color:#fff}.tw.h{height:30px;background:none;font-size:17px;color:#9292a6;text-transform:uppercase}.tw.h *{font-size:17px!important;height:auto!important;line-height:1.2!important;background:none!important;color:#9292a6!important;font-weight:400!important}
.p{display:inline-flex;align-items:center;gap:12px;background:#0c0c13;padding:9px 18px 9px 0;margin:4px 12px 4px 0;font-size:25px}.p i{width:8px;height:30px;background:var(--k)}.p b{color:#fff}.p span{color:#b9b9c8}
.ch{display:grid;gap:8px;margin-top:6px}.ch>div{text-align:center;min-width:0}.ch section{height:150px;display:flex;flex-direction:column;justify-content:flex-end}.ch b{font-size:25px}.ch section div{transform:skewX(-6deg)}.ch p{font-size:17px;margin:8px -8px 0;color:#a9a9ba;white-space:nowrap}
.f{margin-top:26px;font-size:20px;color:#9292a6}`;

const tile = (span, label, body, color = RED) => `<div class="t" style="grid-column:span ${span};--c:${color}"><div class="l">${esc(label)}</div>${body}</div>`;
const m = (t) => `<div class="m">${esc(t)}</div>`;
const s = (t) => `<div class="s">${esc(t)}</div>`;
const x = (t) => `<div class="x">${esc(t)}</div>`;

function page(d, title, head, tiles, color) {
  return `<!doctype html><meta charset="utf-8"><title></title><style>${CSS}</style><div class="bg"><i style="right:150px;width:210px;background:linear-gradient(180deg,${color}66,#0000)"></i><i style="right:90px;width:26px;background:linear-gradient(180deg,${color},#0000)"></i><i style="right:-60px;width:110px;background:linear-gradient(180deg,${RED}88,#0000)"></i></div>
<div class="top"><b>F1 PREDICT</b><span>${esc(title)}</span><em></em></div>${head}<div class="grid">${tiles.join('')}</div>
<div class="f">${racesN(d.races)} лиги в 2026 году: от Бельгии до Абу-Даби</div><script>document.title=Math.ceil(document.documentElement.getBoundingClientRect().height)</script>`;
}

const paint = (d) => (name) => d.colors[name] || '#8a8a99';
const rows = (d, list) => list.map(([name, n, p], i) => `<div class="r" style="--k:${paint(d)(name)}"><span>${i + 1}</span><i></i><span>${esc(name)}</span><div style="width:${Math.max(4, Math.round((100 * n) / list[0][1]))}%"></div><b>${n}</b><u>${p}%</u></div>`).join('');
const plates = (d, list) => list.map(([name, n]) => `<div class="p" style="--k:${paint(d)(name)}"><i></i><b>${esc(name)}</b><span>${times(n)}</span></div>`).join('');
const own = (d, u) => paint(d)(u.firstTeams[0][0]); // цвет участника — команда, которую он чаще ставил первой

function leagueHtml(d, t) {
  const people = d.users.filter((u) => u.name !== BOT); const max = (f) => [...people].sort((a, b) => f(b) - f(a))[0];
  const champ = people[0]; const sniper = max((u) => u.exact); const seer = max((u) => u.winners); const record = max((u) => u.best.points);
  const steady = max((u) => u.points / u.races); const late = max((u) => -u.lastMinute);
  const on = (u, who) => u.exactBy.find(([n]) => n === who)?.[1] || 0;
  const nose = max((u) => on(u, 'Антонелли') / u.races); const kings = d.kings.filter(([, n]) => n === d.kings[0][1]);
  const lead = d.users[0].points;
  const tower = `<div class="tw h"><span></span><i></i><span></span><b>Очки</b><u>От лидера</u><s>Гонки</s></div>${d.users.map((u, i) => `<div class="tw${i ? '' : ' lead'}" style="--k:${own(d, u)}"><span>${i + 1}</span><i></i><span>${esc(u.name)}${u.name === BOT ? ' <small style="font-size:18px;color:#9292a6">БОТ</small>' : ''}</span><b>${u.points}</b><u>${i ? `−${lead - u.points}` : 'лидер'}</u><s>${u.races}</s></div>`).join('')}${x('Цвет полоски — команда, которую участник чаще ставил первой')}`;
  const tiles = [
    tile(7, 'Таблица очков', tower),
    `<div style="grid-column:span 5;display:grid;gap:20px;grid-template-rows:1.25fr 1fr">${tile(1, 'Чемпион лиги', `<div class="n" style="font-size:96px;text-transform:uppercase">${esc(champ.name)}</div>${s(`${points(champ.points)} за ${racesN(champ.races)}`)}`, '#ffd200')}${tile(1, 'Снайпер', m(sniper.name) + s(hits(sniper.exact)))}</div>`,
    tile(4, 'Короли гонок', m(kings.map(([n]) => n).join(' и ')) + s(`По ${times(kings[0][1])} лучшие в гонке среди людей`)),
    tile(4, 'Видит победителя', m(seer.name) + s(`Победитель гонки угадан ${times(seer.winners)} из ${seer.races}`)),
    tile(4, 'Рекорд сезона', m(record.name) + s(`${record.best.track}: ${points(record.best.points)}, ${hits(record.best.exact)}`), PURPLE),
    tile(4, 'Стабильность', m(steady.name) + s(`Около ${Math.round(steady.points / steady.races)} очка за каждую гонку, ${racesN(steady.races)}`)),
    tile(4, 'Чутьё на Антонелли', m(nose.name) + s(`${guesses(nose.races)} — и ${hits(on(nose, 'Антонелли'))}`)),
    tile(4, 'В последний момент', m(late.name) + s(`Прогноз за ${late.lastMinute} ${plural(late.lastMinute, 'минуту', 'минуты', 'минут')} до дедлайна`)),
    tile(6, 'Кому отдавали победу', rows(d, d.first.drivers) + x(`Кто стоял первым в ${d.humanPreds} прогнозах, без бота`)),
    tile(6, 'Какой команде отдавали победу', rows(d, d.first.teams) + x('Команда гонщика, который стоял первым')),
    tile(7, 'Места силы', d.tracks.slice(0, 3).map((k, i) => `<div class="tw${i ? '' : ' lead'}" style="grid-template-columns:52px 1fr auto"><span>${i + 1}</span><span>${esc(k.track)}</span><u>${hits(k.exact)}</u></div>`).join('')),
    tile(5, 'Туман в хрустальном шаре', m(d.fog.track) + s(`Всего ${hits(d.fog.exact)} на ${{ 2: 'двоих', 3: 'троих', 4: 'четверых', 5: 'пятерых' }[d.fog.people]}`), '#8a8a99'),
    tile(12, 'Недооценённые лигой', plates(d, d.underrated.slice(0, 3)) + x('Столько раз гонщик был в топ-10, а в прогнозе его не было')),
  ];
  return page(d, 'Итоги 2026 года', `<h1 style="margin:58px 0 44px">${esc(t.group)}</h1>`, tiles, RED);
}

function prophetHtml(d, t, u) {
  const w = t.people[u.name]; const place = d.users.indexOf(u) + 1; const bot = u.name === BOT; const short = u.races <= SHORT; const color = own(d, u);
  const best = Math.max(...u.chart.map(([, p]) => p || 0));
  const spotN = u.exactBy[0][1]; const spots = u.exactBy.filter(([, n]) => n === spotN).map(([n]) => n);
  const doubt = u.missed.filter(([, n]) => n > 1 && n >= (u.missed[2]?.[1] || 0));
  const head = `<div style="display:flex;align-items:center;gap:34px;margin:52px 0 0"><div style="font-size:210px;line-height:.86;font-weight:700;font-style:italic;color:${color}">${place}</div><div><div style="font-size:24px;letter-spacing:3px;color:#d5d5de">МЕСТО В ЛИГЕ ПРОРОКОВ</div><h1>${esc(u.name)}</h1></div></div>
<div style="display:flex;margin-top:34px;background:#0c0c13;border-left:12px solid ${color}"><div style="flex:1;padding:22px 30px"><div class="m" style="font-size:46px">${esc(w.title)}</div>${s(w.why)}</div><div style="background:${RED};padding:18px 40px 18px 70px;text-align:right;clip-path:polygon(38px 0,100% 0,100% 100%,0 100%)"><div class="n">${num(u.points)}</div><div style="font-size:24px">${plural(u.points, 'очко', 'очка', 'очков')} · ${short ? guesses(u.races) : racesN(u.races)}</div></div></div>`;
  const chart = `<div class="ch" style="grid-template-columns:repeat(${u.chart.length},1fr)">${u.chart.map(([name, p]) => `<div><section><b>${p ?? '—'}</b><div style="height:${p ? Math.round((112 * p) / best) : 3}px;background:${p === best ? PURPLE : p === null ? '#3a3a4a' : color}"></div></section><p>${esc(name)}</p></div>`).join('')}</div>${x('Фиолетовым — лучшая гонка, прочерк — гонка без прогноза')}`;
  const tiles = [
    tile(6, 'Любимый пилот', m(u.favorite.name) + s(`В тройке ${times(u.favorite.n)} из ${u.races} · ${Math.round((100 * u.favorite.n) / u.races)}%`), paint(d)(u.favorite.name)),
    tile(6, 'Счастливый пилот', m(u.lucky[0]) + s(`Принёс больше всех: ${points(u.lucky[1])}`), paint(d)(u.lucky[0])),
    tile(6, 'Кого ставит первым', rows(d, u.first)),
    tile(6, 'Какую команду ставит первой', rows(d, u.firstTeams)),
    tile(6, 'Моё место силы', m(u.best.track) + s(`${points(u.best.points)}, ${hits(u.best.exact)}`), PURPLE),
    tile(6, 'Точные попадания', `<div style="display:flex;align-items:center;gap:26px"><div class="n">${u.exact}</div><div class="s" style="margin:0">${spots.length > 1 ? `${spots.map(esc).join(' и ')} — по ${times(spotN)}` : `Чаще всего — ${esc(spots[0])}: ${times(spotN)}`}</div></div>`),
  ];
  if (bot) {
    tiles.push(tile(12, 'Люди против машины', m(`Бот обошёл всех людей в ${d.bot.wins} гонках из ${d.bot.duels}`) + `<div class="s" style="margin-bottom:10px">А вот кто обходил бота:</div>`
      + d.users.filter((p) => p.overBot[0]).sort((a, b) => b.overBot[0] - a.overBot[0]).map((p) => `<div class="p" style="--k:${own(d, p)}"><i></i><b>${esc(p.name)}</b><span>${times(p.overBot[0])}</span></div>`).join('')));
  } else if (!short) tiles.push(tile(12, 'Кому не верит', plates(d, doubt) + x('Столько раз гонщик был в топ-10, а в прогнозе его не было'), '#8a8a99'));
  if (!short) tiles.push(tile(12, 'Очки по гонкам', chart));
  return page(d, 'Итоги 2026 года', head, tiles, color);
}

if (require.main === module) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', f), 'utf8'));
  const d = read('league.json'); const t = read('league-texts.json');
  shoot(leagueHtml(d, t), 'l-group');
  d.users.forEach((u) => shoot(prophetHtml(d, t, u), t.people[u.name].slug));
}
