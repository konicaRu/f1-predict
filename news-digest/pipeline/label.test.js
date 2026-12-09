const test = require('node:test');
const assert = require('node:assert/strict');
const { computeLabel } = require('./label');

const it = (source_id, tier, extra = {}) => ({ source_id, tier, refers_to: null, is_denial: false, ...extra });
const pub = (id) => (['autosport', 'motorsport_com'].includes(id) ? 'msn' : id);

test('официальный источник → подтверждено', () => {
  assert.deepEqual(computeLabel([it('formula1', 'official'), it('bild', 'rumour')]), { label: 'confirmed', publishable: true });
});

test('два независимых надёжных → подтверждено', () => {
  assert.equal(computeLabel([it('bbc', 'trusted'), it('the_race', 'trusted')], pub).label, 'confirmed');
});

test('два издания одного владельца — не независимы → надёжный инсайд', () => {
  assert.equal(computeLabel([it('autosport', 'trusted'), it('motorsport_com', 'trusted')], pub).label, 'trusted');
});

test('пересказ «по данным X» не считается независимым', () => {
  assert.equal(computeLabel([it('amus', 'trusted'), it('bbc', 'trusted', { refers_to: 'auto motor und sport' })], pub).label, 'trusted');
});

test('один надёжный → надёжный инсайд', () => {
  assert.equal(computeLabel([it('amus', 'trusted'), it('bild', 'rumour')]).label, 'trusted');
});

test('только таблоиды → слух', () => {
  assert.deepEqual(computeLabel([it('bild', 'rumour'), it('f1_insider', 'rumour')]), { label: 'rumour', publishable: true });
});

test('опровержение в надёжном источнике сильнее подтверждения', () => {
  assert.equal(computeLabel([it('bbc', 'trusted'), it('the_race', 'trusted'), it('racer', 'trusted', { is_denial: true })]).label, 'denied');
});

test('«опровержение» только в таблоиде не считается', () => {
  assert.equal(computeLabel([it('amus', 'trusted'), it('bild', 'rumour', { is_denial: true })]).label, 'trusted');
});

test('только signal → не публикуем', () => {
  assert.deepEqual(computeLabel([it('planetf1', 'signal')]), { label: 'rumour', publishable: false });
});
