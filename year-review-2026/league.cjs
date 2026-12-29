// Итоги лиги прогнозов: node year-review-2026/league.cjs → data/league.json (база только читается).
const fs = require('fs');
const path = require('path');

const BOT = 'GridBot';
const DRIVERS = {
  Antonelli: 'Антонелли', Verstappen: 'Ферстаппен', Hamilton: 'Хэмилтон', Norris: 'Норрис', Leclerc: 'Леклер', Russell: 'Рассел',
  Piastri: 'Пиастри', Lindblad: 'Линдблад', Lawson: 'Лоусон', Alonso: 'Алонсо', Gasly: 'Гасли', 'Hülkenberg': 'Хюлькенберг',
  Bearman: 'Бирман', Bortoleto: 'Бортолето', Hadjar: 'Хаджар', Sainz: 'Сайнс', Tsunoda: 'Цунода', Colapinto: 'Колапинто',
  Ocon: 'Окон', Albon: 'Албон', Stroll: 'Стролл', 'Pérez': 'Перес', Bottas: 'Боттас',
};
const TEAMS = { Mercedes: 'Мерседес', 'Red Bull': 'Ред Булл', McLaren: 'Макларен', Ferrari: 'Феррари' };
const TRACKS = {
  Belgian: 'Спа', Hungarian: 'Будапешт', Dutch: 'Зандворт', Italian: 'Монца', Spanish: 'Мадрид', Azerbaijan: 'Баку', Bahrain: 'Малайзия',
  Singapore: 'Сингапур', 'United States': 'Остин', Mexico: 'Мехико', Brazilian: 'Сан-Паулу', 'Las Vegas': 'Вегас', Qatar: 'Катар', 'Abu Dhabi': 'Абу-Даби',
};
const WEIGHTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const slot = (i, x) => (x < 0 ? 0 : Math.max(0, WEIGHTS[i] - 2 * Math.abs(x - i)) + (x === i ? 3 : 0));

const counter = () => { const m = new Map(); return { add: (k, v = 1) => m.set(k, (m.get(k) || 0) + v), get: (k) => m.get(k) || 0, top: () => [...m].sort((a, b) => b[1] - a[1]) }; };
const sum = (a) => a.reduce((x, y) => x + y, 0);
const pct = (list, of) => list.map(([k, n]) => [k, n, Math.round((100 * n) / of)]);

// races: {id, round, name, deadline, res[]}; preds: {name, race, positions[], points, exact, created}; drivers: {id: {name, team}}
function build(races, preds, drivers) {
  const last = (id) => drivers[id].name.split(' ').pop();
  const who = (id) => DRIVERS[last(id)] || last(id);
  const team = (id) => TEAMS[drivers[id].team] || drivers[id].team;
  const colors = Object.fromEntries(Object.keys(drivers).flatMap((id) => [[who(id), drivers[id].team_color], [team(id), drivers[id].team_color]]).filter(([, c]) => c));
  const track = (r) => Object.entries(TRACKS).find(([k]) => r.name.startsWith(k))?.[1] || r.name;
  races = [...races].sort((a, b) => a.round - b.round);
  const byId = new Map(races.map((r) => [r.id, r]));
  preds = preds.filter((p) => byId.has(p.race));
  const people = preds.filter((p) => p.name !== BOT);

  const firsts = (list) => {
    const d = counter(); const t = counter();
    for (const p of list) { d.add(who(p.positions[0])); t.add(team(p.positions[0])); }
    return { drivers: pct(d.top(), list.length), teams: pct(t.top(), list.length), get: d.get };
  };
  const missed = (list) => {
    const m = counter();
    for (const p of list) for (const id of byId.get(p.race).res) if (!p.positions.includes(id)) m.add(who(id));
    return m.top();
  };

  // Лучший в гонке среди людей; при равных очках гонка засчитана обоим.
  const kings = counter();
  let botWins = 0; let duels = 0; const overBot = counter(); const withBot = counter();
  for (const r of races) {
    const here = people.filter((p) => p.race === r.id); if (!here.length) continue;
    const best = Math.max(...here.map((p) => p.points));
    here.filter((p) => p.points === best).forEach((p) => kings.add(p.name));
    const bot = preds.find((p) => p.race === r.id && p.name === BOT);
    if (!bot) continue;
    duels++; if (bot.points > best) botWins++;
    for (const p of here) { withBot.add(p.name); if (p.points > bot.points) overBot.add(p.name); }
  }

  const users = [...new Set(preds.map((p) => p.name))].map((name) => {
    const list = preds.filter((p) => p.name === name).sort((a, b) => byId.get(a.race).round - byId.get(b.race).round);
    const f = firsts(list); const three = counter(); const earned = counter(); const exact = counter(); let inTop = 0; let winners = 0;
    for (const p of list) {
      const { res } = byId.get(p.race);
      if (p.positions[0] === res[0]) winners++;
      p.positions.forEach((id, i) => {
        const x = res.indexOf(id); if (i < 3) three.add(who(id)); if (x >= 0) inTop++; if (x === i) exact.add(who(id));
        earned.add(who(id), slot(i, x));
      });
    }
    // Любимчик: чаще всех в тройке, при равенстве — чаще первым.
    const [fav, favN] = three.top().sort((a, b) => b[1] - a[1] || f.get(b[0]) - f.get(a[0]))[0];
    const best = [...list].sort((a, b) => b.points - a.points || b.exact - a.exact)[0];
    const before = list.map((p) => (Date.parse(byId.get(p.race).deadline) - Date.parse(p.created)) / 6e4).filter((m) => m > 0);
    return {
      name, races: list.length, points: sum(list.map((p) => p.points)), exact: sum(list.map((p) => p.exact)), winners, inTop,
      favorite: { name: fav, n: favN }, first: f.drivers, firstTeams: f.teams, lucky: earned.top()[0], exactBy: exact.top(), missed: missed(list),
      best: { track: track(byId.get(best.race)), points: best.points, exact: best.exact }, lastMinute: Math.round(Math.min(...before)),
      chart: races.map((r) => [track(r), list.find((p) => p.race === r.id)?.points ?? null]), overBot: [overBot.get(name), withBot.get(name)],
    };
  }).sort((a, b) => b.points - a.points);

  const tracks = races.map((r) => {
    const here = people.filter((p) => p.race === r.id);
    return { track: track(r), exact: sum(here.map((p) => p.exact)), people: here.length };
  }).filter((t) => t.people);
  return {
    colors, races: races.length, humanPreds: people.length, users, kings: kings.top(), first: firsts(people), underrated: missed(people),
    tracks: [...tracks].sort((a, b) => b.exact - a.exact),
    fog: [...tracks].sort((a, b) => a.exact / a.people - b.exact / b.people)[0], bot: { wins: botWins, duels },
  };
}

module.exports = { build, BOT };

if (require.main === module) {
  const { q, close } = require('../scripts/telegram/lib');
  (async () => {
    const races = (await q('select r.id, r.round, r.name, r.deadline_utc deadline, s.positions res from races r join results s on s.race_id = r.id where r.scored and r.season = 2026')).rows;
    const preds = (await q('select u.display_name name, p.race_id race, p.positions, s.points, s.exact_hits exact, p.created_at created from predictions p join users u on u.id = p.user_id join scores s on s.user_id = p.user_id and s.race_id = p.race_id')).rows;
    const drivers = Object.fromEntries((await q('select id, name, team, team_color from drivers')).rows.map((d) => [d.id, d]));
    const data = build(races, preds, drivers);
    fs.writeFileSync(path.join(__dirname, 'data', 'league.json'), JSON.stringify(data, null, 1));
    console.log(`${data.races} гонок, ${preds.length} прогнозов, участников ${data.users.length}`);
  })().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(close);
}
