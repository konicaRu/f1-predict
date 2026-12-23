const { mskWeekday, isDeadlineDayMsk, deadlineCatchUpDue, notVotedNames, podiumText, roundWinnerLine, rankStandings, predictButton, diffPoolAdditions, resultDiff } = require('./notify');
const { isQuietHours } = require('./quiet-hours');

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}` + (ok ? '' : `  actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`));
  return ok;
}

let fail = 0;

const DEADLINE_THU = '2026-07-23T20:00:00Z'; // обычная гонка — дедлайн в четверг
const DEADLINE_WED = '2026-09-23T20:00:00Z'; // Azerbaijan GP round 15 — дедлайн сдвинут на среду

if (!check('isDeadlineDayMsk: день до дедлайна -> false', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-22T12:00:00Z')), false)) fail++;
if (!check('isDeadlineDayMsk: день дедлайна утром -> true', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-23T09:00:00Z')), true)) fail++;
if (!check('isDeadlineDayMsk: день дедлайна вечером -> true', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-23T16:00:00Z')), true)) fail++;
if (!check('isDeadlineDayMsk: день после дедлайна -> false', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-24T09:00:00Z')), false)) fail++;
if (!check('isDeadlineDayMsk: граница 23:59 МСК дня дедлайна -> true', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-23T20:59:00Z')), true)) fail++;
if (!check('isDeadlineDayMsk: граница 00:01 МСК следующего дня -> false', isDeadlineDayMsk(DEADLINE_THU, new Date('2026-07-23T21:01:00Z')), false)) fail++;
if (!check('isDeadlineDayMsk: сдвинутый дедлайн (среда) -> true в среду', isDeadlineDayMsk(DEADLINE_WED, new Date('2026-09-23T10:00:00Z')), true)) fail++;
if (!check('isDeadlineDayMsk: сдвинутый дедлайн (среда) -> false в четверг', isDeadlineDayMsk(DEADLINE_WED, new Date('2026-09-24T10:00:00Z')), false)) fail++;

if (!check('mskWeekday: четверг', mskWeekday(DEADLINE_THU), 'четверг')) fail++;
if (!check('mskWeekday: среда (сдвинутый дедлайн Баку)', mskWeekday(DEADLINE_WED), 'среда')) fail++;

const users = [
  { id: '1', display_name: 'Павел' },
  { id: '2', display_name: 'Иван' },
  { id: '3', display_name: 'Аня' },
];
if (!check('notVotedNames: сортировка и исключение проголосовавших', notVotedNames(users, ['2']), ['Аня', 'Павел'])) fail++;
if (!check('notVotedNames: все проголосовали -> []', notVotedNames(users, ['1', '2', '3']), [])) fail++;
if (!check('notVotedNames: никто не проголосовал -> все, по алфавиту', notVotedNames(users, []), ['Аня', 'Иван', 'Павел'])) fail++;

const codeOf = new Map([
  ['ant', 'ANT'],
  ['ham', 'HAM'],
  ['pia', 'PIA'],
  ['lec', 'LEC'],
]);
if (!check('podiumText: первые 3 позиции через дефис', podiumText(['ant', 'ham', 'pia', 'lec'], codeOf), 'ANT-HAM-PIA')) fail++;

if (
  !check(
    'roundWinnerLine: один лидер',
    roundWinnerLine([
      { user: 'Dim', points: 69 },
      { user: 'Iceman', points: 43 },
    ]),
    '🏆 Лучший прогноз тура — Dim (69 очков)!',
  )
)
  fail++;
if (
  !check(
    'roundWinnerLine: ничья — через запятую',
    roundWinnerLine([
      { user: 'Dim', points: 50 },
      { user: 'Iceman', points: 50 },
      { user: 'Павел', points: 10 },
    ]),
    '🏆 Лучший прогноз тура — Dim, Iceman (50 очков)!',
  )
)
  fail++;
if (!check('roundWinnerLine: пусто -> null', roundWinnerLine([]), null)) fail++;

const standingsInput = [
  { id: '1', display_name: 'Dim', points: 69, exact: 1, best_race: 69 },
  { id: '2', display_name: 'Iceman', points: 43, exact: 0, best_race: 43 },
  { id: '3', display_name: 'Павел', points: 0, exact: 0, best_race: 0 },
];
if (
  !check(
    'rankStandings: сортировка по очкам, ранг 1,2,3',
    rankStandings(standingsInput).map((r) => [r.rank, r.display_name, r.points]),
    [
      [1, 'Dim', 69],
      [2, 'Iceman', 43],
      [3, 'Павел', 0],
    ],
  )
)
  fail++;

const tieInput = [
  { id: '1', display_name: 'Иван', points: 50, exact: 1, best_race: 50 },
  { id: '2', display_name: 'Аня', points: 50, exact: 1, best_race: 50 },
  { id: '3', display_name: 'Павел', points: 10, exact: 0, best_race: 10 },
];
if (
  !check(
    'rankStandings: ничья -> соревновательный ранг (1,1,3), тайбрейк по имени',
    rankStandings(tieInput).map((r) => [r.rank, r.display_name]),
    [
      [1, 'Аня'],
      [1, 'Иван'],
      [3, 'Павел'],
    ],
  )
)
  fail++;

if (!check(
  'predictButton: корректная структура inline-кнопки',
  predictButton(42),
  { inline_keyboard: [[{ text: '🏁 Сделать прогноз', url: 'https://t.me/che_f1_predict_bot/predict?startapp=predict_42' }]] },
)) fail++;

const currentPoolIds = new Set(['hamilton', 'norris']);
const activeDriverIds = new Set(['hamilton', 'norris', 'tsunoda']);
const codeToId = new Map([['TSU', 'tsunoda'], ['HAD', 'hadjar']]);

if (!check(
  'diffPoolAdditions: новый активный пилот вне пула -> добавление, источник jolpica',
  diffPoolAdditions(currentPoolIds, activeDriverIds, null, codeToId),
  [{ driverId: 'tsunoda', sources: ['jolpica'] }],
)) fail++;

if (!check(
  'diffPoolAdditions: OpenF1 подтверждает того же пилота -> оба источника',
  diffPoolAdditions(currentPoolIds, activeDriverIds, new Set(['TSU']), codeToId),
  [{ driverId: 'tsunoda', sources: ['jolpica', 'openf1'] }],
)) fail++;

if (!check(
  'diffPoolAdditions: OpenF1 видит пилота, которого ещё нет среди active -> тоже добавляется, источник openf1',
  diffPoolAdditions(currentPoolIds, new Set(['hamilton', 'norris']), new Set(['HAD']), codeToId),
  [{ driverId: 'hadjar', sources: ['openf1'] }],
)) fail++;

if (!check(
  'diffPoolAdditions: всё уже в пуле -> пусто',
  diffPoolAdditions(new Set(['hamilton', 'norris', 'tsunoda']), activeDriverIds, null, codeToId),
  [],
)) fail++;

if (!check(
  'diffPoolAdditions: OpenF1-код без соответствия в drivers -> игнорируется',
  diffPoolAdditions(currentPoolIds, new Set(['hamilton', 'norris']), new Set(['XXX']), codeToId),
  [],
)) fail++;

// Тихие часы — 21:00-10:00 МСК (МСК = UTC+3).
if (!check('isQuietHours: 20:59 МСК — можно', isQuietHours(new Date('2026-10-08T17:59:00Z')), false)) fail++;
if (!check('isQuietHours: 21:00 МСК — тихо', isQuietHours(new Date('2026-10-08T18:00:00Z')), true)) fail++;
if (!check('isQuietHours: 00:30 МСК — тихо', isQuietHours(new Date('2026-10-08T21:30:00Z')), true)) fail++;
if (!check('isQuietHours: 09:59 МСК — тихо', isQuietHours(new Date('2026-10-08T06:59:00Z')), true)) fail++;
if (!check('isQuietHours: 10:00 МСК — можно', isQuietHours(new Date('2026-10-08T07:00:00Z')), false)) fail++;

// Пересмотр результата после штрафа — реальный случай Монако 2026 (Гасли 3 → 7).
const monCodes = new Map([['gas', 'GAS'], ['had', 'HAD'], ['pia', 'PIA'], ['law', 'LAW'], ['lin', 'LIN'], ['x', 'X'], ['y', 'Y']]);
if (!check(
  'resultDiff: сдвиги внутри топ-10, по новой позиции',
  resultDiff(['a', 'b', 'gas', 'had', 'pia', 'law', 'lin'], ['a', 'b', 'had', 'pia', 'law', 'lin', 'gas'], monCodes),
  'HAD 4→3, PIA 5→4, LAW 6→5, LIN 7→6, GAS 3→7',
)) fail++;
if (!check(
  'resultDiff: вылет из топ-10 и новичок в нём',
  resultDiff(['a', 'x'], ['a', 'y'], monCodes),
  'Y вне топ-10→2, X 2→вне топ-10',
)) fail++;
if (!check('resultDiff: без изменений -> пусто', resultDiff(['a', 'b'], ['a', 'b'], monCodes), '')) fail++;

// deadlineCatchUpDue — догон пропавшего deadline-слота (инцидент 02–03.12.2026).
const AD = '2026-12-03T20:00:00Z'; // Абу-Даби, дедлайн чт 23:00 МСК
if (!check('догон: чт 10:47 МСК, сегодня не слали -> true', deadlineCatchUpDue(AD, [], new Date('2026-12-03T07:47:00Z')), true)) fail++;
if (!check('догон: ср 13:40 МСК (канун) -> true', deadlineCatchUpDue(AD, [], new Date('2026-12-02T10:40:00Z')), true)) fail++;
if (!check('догон: чт, но уже слали сегодня -> false', deadlineCatchUpDue(AD, ['2026-12-03T07:10:00Z'], new Date('2026-12-03T13:00:00Z')), false)) fail++;
if (!check('догон: чт, слали только вчера -> true', deadlineCatchUpDue(AD, ['2026-12-02T16:10:00Z'], new Date('2026-12-03T13:00:00Z')), true)) fail++;
if (!check('догон: чт 07:00 МСК (раньше слота) -> false', deadlineCatchUpDue(AD, [], new Date('2026-12-03T04:00:00Z')), false)) fail++;
if (!check('догон: вт (за 2 дня) -> false', deadlineCatchUpDue(AD, [], new Date('2026-12-01T10:40:00Z')), false)) fail++;
if (!check('догон: после дедлайна -> false', deadlineCatchUpDue(AD, [], new Date('2026-12-03T20:30:00Z')), false)) fail++;

console.log(fail === 0 ? 'ВСЕ 39 PASS' : `ПРОВАЛЕНО: ${fail}`);
process.exit(fail === 0 ? 0 : 1);
