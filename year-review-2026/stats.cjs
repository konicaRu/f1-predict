// Считает все цифры итогов: node year-review-2026/stats.cjs → data/stats.json
const fs = require('fs');
const path = require('path');
const { load, ownText, msk } = require('./posts.cjs');

const DATA = path.join(__dirname, 'data');
// Слово целиком: \b в JavaScript не понимает кириллицу.
const word = (list) => new RegExp(`(?<![а-яёa-z])(${list})(?![а-яёa-z])`, 'i');
const DRIVERS = {
  Норрис: word('ландо|норрис[а-я]*|нориса?'),
  Ферстаппен: word('макс(а|у|ом|е)?|ферстап[а-я]*|верстап[а-я]*'),
  Антонелли: word('кими|антонелли'),
  Рассел: word('расс?ел{1,2}(а|у|ом|е)?|джордж(а|у|ем|е)?|жорик(а|у)?'),
  Леклер: word('шарл(ь|я|ю|ем|е)|леклер[а-я]*'),
  Хэмилтон: word('льюис[а-я]*|х[эе]мил[а-я]*|хэм(а|у)?'),
  Пиастри: word('оскар(а|у|ом)?|пиаст?ри'),
  Алонсо: word('алонсо|фернандо|нандо'),
  Стролл: word('стролл(а|у|ом)?|лэнс(а|у)?'),
  Гасли: word('гасли'), Колапинто: word('колапинто'), Окон: word('окон(а|у)?|эстебан(а|у)?'),
  Бирман: word('бирман(а|у)?|берман(а|у)?'), Хаджар: word('ха?о?джар(а|у|ом)?|ходжара?|аджара?'),
  Лоусон: word('лоусон(а|у|ом)?'), Линдблад: word('линд?блад(а|у)?'), Сайнс: word('сайнс(а|у)?|карлос(а|у)?'),
  Албон: word('алб[оа]н(а|у)?'), Хюлькенберг: word('хюлькенберг[а-я]*|халк(а|у)?|нико'), Бортолето: word('бортолето|габи'),
  Перес: word('перес(а|у)?|чеко'), Боттас: word('бот{1,2}ас(а|у)?'),
};
const TEAMS = {
  Макларен: word('макларен[а-я]*|мак(а|у|е|ом|и|ов|ам|ами|ах)?|mclaren[а-я]*'),
  Феррари: word('фер{1,2}ар{1,2}и|ferrari'),
  Мерседес: word('мерседес[а-я]*|мерс(а|у|е|ом|ы|ов|ам|ами)?|mercedes'),
  'Ред Булл': word('ред ?-?бул{1,2}[а-я]*|рб|(?<!младш[а-я]+ )бык(и|ов|ам|ами)|red ?bull|rbr'),
  Астон: word('астон(а|у|е|ом|ы|ам)?|aston'),
  Ауди: word('ауди|audi'), Альпин: word('альпин(а|у|е)?|alpine'), Вильямс: word('вильямс(а|у|е|ом)?|williams'),
  Хаас: word('хаас(а|у|е)?|haas'), Кадиллак: word('кадил{1,2}ак(а|у|е)?|cadillac'),
  'Рейсинг Буллз': word('рейсинг бул{1,2}з|racing bulls|младш[а-я]+ быки|младших быков'),
};

const group = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map());
const top = (map) => [...map].map(([k, v]) => [k, v.length ?? v]).sort((a, b) => b[1] - a[1]);

// MAIN: { user123: 'Имя', … } — кто соревнуется. Лежит в data/people.json, в git не попадает.
function build(exportJson, labels, MAIN) {
  const joy = new Set(labels.joy); const sad = new Set(labels.sad); const pasted = new Set(labels.pasted);
  const notDriver = new Set(labels.notDriver || []);
  const { own: raw, forwarded } = load(exportJson);
  // Ответы Алисы приходят от имени того, кто спросил, — это не его пост.
  const own = raw.filter((p) => !/^@alisa (отвечает|нарисовала)/i.test(p.text));
  const written = own.filter((p) => !pasted.has(p.id));
  const byId = new Map(exportJson.messages.map((m) => [m.id, m]));
  const main = own.filter((p) => MAIN[p.uid]);
  const notTeam = new Set(labels.notTeam || []);
  // Доля — от всех упоминаний: пост, где названы двое, даёт два упоминания.
  const mentions = (list, dict, skip) => {
    const all = top(new Map(Object.entries(dict).map(([n, re]) => [n, list.filter((p) => !skip.has(p.id) && re.test(p.text)).length])));
    const sum = all.reduce((n, [, c]) => n + c, 0);
    return all.filter(([, c]) => c).map(([n, c]) => [n, c, Math.round((100 * c) / sum)]);
  };
  const drivers = (list) => mentions(list, DRIVERS, notDriver);
  const teams = (list) => mentions(list, TEAMS, notTeam);
  const hour = (p) => Number(p.at.slice(11, 13));
  const longest = (list) => [...list].sort((a, b) => b.text.length - a.text.length).slice(0, 3)
    .map((p) => ({ id: p.id, name: MAIN[p.uid] || p.from, len: p.text.length, text: p.text }));

  const people = Object.entries(MAIN).map(([uid, name]) => {
    const mine = main.filter((p) => p.uid === uid); const text = written.filter((p) => p.uid === uid);
    const j = mine.filter((p) => joy.has(p.id)).length; const s = mine.filter((p) => sad.has(p.id)).length;
    const replies = mine.map((p) => byId.get(p.replyTo)).filter((m) => m && MAIN[m.from_id] && m.from_id !== uid);
    const hours = Array(24).fill(0); mine.forEach((p) => { hours[hour(p)] += 1; });
    return {
      uid, name, posts: mine.length, chars: text.reduce((n, p) => n + p.text.length, 0),
      forwards: forwarded.filter((m) => m.from_id === uid).length, joy: j, sad: s, joyShare: Math.round((100 * j) / (j + s)),
      longest: longest(text), drivers: drivers(text), teams: teams(text), hours, night: hours.slice(0, 6).reduce((a, b) => a + b, 0),
      replies: mine.filter((p) => byId.get(p.replyTo)).length, replyTo: top(group(replies, (m) => MAIN[m.from_id])),
      photos: mine.filter((p) => p.media === 'photo').length, days: new Set(mine.map((p) => p.at.slice(0, 10))).size,
      bestDay: top(group(mine, (p) => p.at.slice(0, 10)))[0],
    };
  }).sort((a, b) => b.posts - a.posts);

  const targets = new Map();
  exportJson.messages.forEach((m) => {
    if (m.type !== 'message' || !m.reply_to_message_id || !msk(m).startsWith('2026') || m.from === 'Алиса AI') return;
    targets.set(m.reply_to_message_id, (targets.get(m.reply_to_message_id) || 0) + 1);
  });
  const ownIds = new Set(own.map((p) => p.id));
  return {
    until: own.at(-1).at.slice(0, 10), total: own.length, forwards: forwarded.length,
    months: top(group(own, (p) => p.at.slice(0, 7))), days: top(group(own, (p) => p.at.slice(0, 10))).slice(0, 5),
    longest: longest(written), drivers: drivers(written), teams: teams(written), people,
    quiet: top(group(own.filter((p) => !MAIN[p.uid]), (p) => p.from)),
    discussed: [...targets].filter(([id]) => ownIds.has(id)).sort((a, b) => b[1] - a[1]).slice(0, 6)
      .map(([id, n]) => ({ id, n, name: byId.get(id).from, at: msk(byId.get(id)), text: ownText(byId.get(id)) })),
  };
}

module.exports = { build, DRIVERS, TEAMS };

if (require.main === module) {
  const root = path.join(__dirname, '..');
  const dir = process.argv[2] || path.join(root, fs.readdirSync(root).filter((d) => d.startsWith('chatexport_')).sort().at(-1));
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const stats = build(read(path.join(dir, 'result.json')), read(path.join(DATA, 'labels.json')), read(path.join(DATA, 'people.json')));
  fs.writeFileSync(path.join(DATA, 'stats.json'), JSON.stringify(stats, null, 1));
  console.log(`${path.basename(dir)}: ${stats.total} постов, до ${stats.until}`);
}
