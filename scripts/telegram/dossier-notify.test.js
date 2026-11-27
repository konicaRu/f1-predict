const { test } = require('node:test');
const assert = require('node:assert/strict');
const { raceweek, deadline, sendReminderBanners, reminderCaption } = require('./notify');
const race = { id: 42, season: 2026, round: 21, name: 'Las Vegas Grand Prix', deadline_utc: '2026-11-19T20:00:00Z', race_datetime_utc: '2026-11-22T04:00:00Z', raceweek_announced_at: null };
const empty = { circuit: null, winners: null, sources: [], warnings: [] };

test('announcement marks only after successful delivery, skips already announced races', async () => {
  const events = [];
  await raceweek({ getRaces: async () => [race, { ...race, id: 43, raceweek_announced_at: '2026-11-16' }],
    getDossier: async () => empty, send: async m => { assert.match(m.richHtml, /Приём прогнозов открыт/); events.push('send'); },
    markAnnounced: async id => events.push(`mark:${id}`) });
  assert.deepEqual(events, ['send', 'mark:42']);
});
test('failed send does not mark announcement as delivered', async () => {
  let marked = false;
  await assert.rejects(raceweek({ getRaces: async () => [race], getDossier: async () => empty,
    send: async () => { throw new Error('network'); }, markAnnounced: async () => { marked = true; } }), /network/);
  assert.equal(marked, false);
});
test('dossier failure still delivers base announcement and records warning', async () => {
  let sent = false;
  const warnings = [];
  await raceweek({ getRaces: async () => [race], getDossier: async () => { throw new Error('source down'); }, warnings,
    send: async m => { sent = true; assert.match(m.richHtml, /временно недоступно/); }, markAnnounced: async () => {} });
  assert.equal(sent, true);
  assert.match(warnings[0], /source down/);
});
test('each reminder fetches weather anew, expired races excluded, missing names only on deadline day', async () => {
  let loaded = 0, missing = 0, sent = 0;
  const historyOptions = [];
  const options = { getRaces: async () => [race, { ...race, deadline_utc: '2026-11-01T00:00:00Z' }], now: new Date('2026-11-19T10:00:00Z'),
    getDossier: async (_, opts) => { loaded++; historyOptions.push(opts.includeHistory); return empty; },
    getMissing: async () => { missing++; return ['Iceman']; }, reminders: async () => {},
    send: async m => { sent++; assert.match(m.richHtml, /Iceman/); assert.match(m.richHtml, /Последние победители/); } };
  await deadline(options); await deadline(options);
  assert.deepEqual([loaded, missing, sent], [2, 2, 2]);
  assert.deepEqual(historyOptions, [true, true]);
  await deadline({ ...options, now: new Date('2026-11-18T10:00:00Z'), send: async m => assert.doesNotMatch(m.richHtml, /Ещё не сделали/) });
  assert.equal(missing, 2);
});

test('deadline passes a pre-send guard that blocks delivery once voting has closed', async () => {
  let guard;
  const base = { getRaces: async () => [race], getDossier: async () => empty, getMissing: async () => [],
    now: new Date('2026-11-19T19:58:00Z'), send: async (_m, _b, _w, transport) => { guard = transport.beforeSend; } };
  await deadline({ ...base, clock: () => new Date('2026-11-19T19:59:59Z') });
  assert.doesNotThrow(() => guard());
  await deadline({ ...base, clock: () => new Date('2026-11-19T20:00:00Z') });
  assert.throws(() => guard(), /закрыто/);
});

test('new card is used only Monday and Thursday in Moscow, Wednesday retains the previous format', async () => {
  for (const [at, format] of [
    ['2026-11-16T07:05:00Z', 'card'],
    ['2026-11-18T07:05:00Z', 'legacy'],
    ['2026-11-19T07:05:00Z', 'card'],
    ['2026-11-18T21:05:00Z', 'card'], // уже четверг в Москве
    ['2026-11-17T07:05:00Z', 'legacy'],
  ]) {
    const sent = [], history = [];
    const options = { now: new Date(at), getRaces: async () => [race],
      getDossier: async (_, opts) => { history.push(opts.includeHistory); return empty; },
      getMissing: async () => [], send: async m => { sent.push(m); }, markAnnounced: async () => {} };
    await raceweek(options);
    await deadline(options);
    assert.deepEqual(sent.map(m => m.format), [format, format], at);
    assert.equal(history[1], true, at);
  }
});

// --- Баннеры-напоминания в день дедлайна (0032) ---
const users = [{ id: 'u1', display_name: 'MARTINI' }, { id: 'u2', display_name: 'Iceman' }];
function reminderDeps(over = {}) {
  const log = [];
  const claimed = new Set(over.alreadyClaimed ?? []);
  const deps = {
    getMissingUsers: async () => users,
    claim: async (id) => { if (claimed.has(id)) return false; claimed.add(id); log.push(`claim:${id}`); return true; },
    release: async (id) => { claimed.delete(id); log.push(`release:${id}`); },
    openRenderer: async () => ({
      render: async (u) => { if (over.failFor === u.id) throw new Error('quota'); return { jpeg: Buffer.from('jpg'), fallback: false }; },
      close: async () => log.push('close'),
    }),
    sendPhoto: async (_b64, caption, _chat, markup) => { log.push(`send:${caption.includes('MARTINI') ? 'u1' : 'u2'}`); assert.ok(markup.inline_keyboard); },
    warnings: [],
    ...over.deps,
  };
  return { deps, log };
}

test('reminder banners: one per missing user, renderer closed', async () => {
  process.env.TELEGRAM_CHAT_ID ??= '-100';
  const { deps, log } = reminderDeps();
  await sendReminderBanners(race, deps);
  assert.deepEqual(log, ['claim:u1', 'send:u1', 'claim:u2', 'send:u2', 'close']);
});

test('reminder banners: already reminded users are skipped (second deadline-day slot)', async () => {
  const { deps, log } = reminderDeps({ alreadyClaimed: ['u1', 'u2'] });
  await sendReminderBanners(race, deps);
  assert.deepEqual(log, []);
});

test('reminder banners: failure releases the claim, records warning, others still sent', async () => {
  const { deps, log } = reminderDeps({ failFor: 'u1' });
  await sendReminderBanners(race, deps);
  assert.deepEqual(log, ['claim:u1', 'release:u1', 'claim:u2', 'send:u2', 'close']);
  assert.match(deps.warnings[0], /MARTINI: quota/);
});

test('reminder banners: closed voting blocks sending and releases claims', async () => {
  const { deps, log } = reminderDeps({ deps: { ensureOpen: () => { throw new Error('Голосование закрыто'); } } });
  await sendReminderBanners(race, deps);
  assert.ok(!log.some((e) => e.startsWith('send')));
  assert.deepEqual(log.filter((e) => e.startsWith('release')), ['release:u1', 'release:u2']);
});

test('deadline: banners only on deadline day and only when someone is missing; their failure is not fatal', async () => {
  let calls = 0;
  const warnings = [];
  const base = { getRaces: async () => [race], getDossier: async () => empty, send: async () => {}, warnings,
    reminders: async () => { calls++; throw new Error('boom'); } };
  await deadline({ ...base, now: new Date('2026-11-19T10:00:00Z'), getMissing: async () => ['Iceman'] });
  await deadline({ ...base, now: new Date('2026-11-19T10:00:00Z'), getMissing: async () => [] });
  await deadline({ ...base, now: new Date('2026-11-18T10:00:00Z'), getMissing: async () => ['Iceman'] });
  assert.equal(calls, 1);
  assert.match(warnings.join('\n'), /баннеры-напоминания: boom/);
});

test('reminder caption: name, race and deadline time, HTML escaped', () => {
  const c = reminderCaption(race, { display_name: '<Dim>' });
  assert.match(c, /&lt;Dim&gt;/);
  assert.match(c, /Las Vegas Grand Prix/);
  assert.match(c, /23:00 МСК/);
});
