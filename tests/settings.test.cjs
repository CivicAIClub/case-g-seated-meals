'use strict';
// Settings from an old page (Dec 10). The page used to send every setting with every click, so a
// page left open put old values back over changes made since in the spreadsheet or another
// window. Now it sends only what the person changed ({ key: { was, now } }) and the fingerprint of
// the Event, Rules and Tables tabs it was drawn from. With no overlap the script saves only those
// changes and keeps everything else; when the tabs changed a setting the page is changing too, it
// writes nothing and the page says to reload. These run the page itself (app.js, in a sandbox)
// against the fake spreadsheet, and SM_api directly. Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const { core } = require('./helpers/fixtures.cjs');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { openPage, sent, settingsOf } = require('./helpers/page.cjs');
const { SMPanel } = core;

const STALE = 'These settings changed in the spreadsheet since this page opened. Reload to see them.';

function book() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  return b;
}
// An Event value as the tab has it, and a way to change it the way a person types in the tab.
function eventValue(b, key) { return b.sheet('Event').rows().find(r => r[0] === key)[1]; }
function typeInEvent(b, key, value) {
  const ev = b.sheet('Event'), i = ev.rows().findIndex(r => r[0] === key);
  ev.getRange(i + 1, 2).setValue(value);
}
function ruleOn(b, rank) { return b.sheet('Rules').rows().find(r => r[0] === rank)[2]; }
const writes = b => b.spreadsheet.io.filter(e => e.op === 'write').length;
async function open(b) { const page = openPage(b); await page.SM.api('load'); return page; }

test('the page and the script turn settings into the same keys and values', () => {
  const b = book();
  const page = openPage(b), state = b.api('load').state, forms = state.choices.forms;
  const variants = [state, Object.assign({}, state, { event: Object.assign({}, state.event, { waiterForms: [forms[2], forms[0]], assistantForms: forms.slice().reverse(), seats: 9 }) })];
  for (const s of variants) {
    const mine = page.SM.flat(s, forms), theirs = SMPanel.flat(s);
    assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort());
    for (const k of Object.keys(theirs)) {
      if (/Forms$/.test(k)) {
        // The page writes forms in the forms' own order, and every form as All (null).
        const set = v => (v === null ? forms.slice() : v.slice()).sort();
        assert.deepEqual(set(mine[k]), set(theirs[k]), k);
      } else assert.deepEqual(mine[k], theirs[k], k);
    }
  }
});

test('a page opened before a change in the spreadsheet saves its own change and keeps that one', async () => {
  const b = book();
  const page = await open(b);
  typeInEvent(b, 'Waiters per table', 2);
  page.SM.edit(d => { d.event.seats = 9; });
  await page.SM.flush();
  assert.equal(page.SM.stale, false);
  assert.equal(eventValue(b, 'Seats per table'), 9, 'the page\'s change is saved');
  assert.equal(eventValue(b, 'Waiters per table'), 2, 'the spreadsheet\'s change is kept');
  assert.equal(page.SM.draft.event.waiters, 2, 'and the page now shows it');
  assert.equal(page.SM.loaded, b.api('load').state.loaded, 'the page is in step again');
});

test('two windows changing different settings both keep their change', async () => {
  const b = book();
  const one = await open(b), two = await open(b);
  one.SM.edit(d => { d.event.seats = 9; d.tables.find(t => !t.inUse).inUse = true; });
  await one.SM.flush();
  two.SM.edit(d => { d.rules[0].on = false; d.event.sort = 'Together'; });
  await two.SM.flush();
  assert.equal(two.SM.stale, false);
  assert.equal(eventValue(b, 'Seats per table'), 9);
  assert.equal(eventValue(b, 'Sort'), 'Together');
  assert.equal(ruleOn(b, 1), 'No');
  const state = b.api('load').state;
  assert.ok(state.tables.every(t => t.inUse), 'the table the first window set is still set');
  // And the first window, saving again, doesn't undo the second's changes.
  one.SM.edit(d => { d.event.adults = 3; });
  await one.SM.flush();
  assert.equal(one.SM.stale, false);
  assert.equal(eventValue(b, 'Sort'), 'Together');
  assert.equal(ruleOn(b, 1), 'No');
  assert.equal(eventValue(b, 'Adults per table'), 3);
});

test('two windows changing the same setting: the later one writes nothing and says to reload', async () => {
  const b = book();
  const one = await open(b), two = await open(b);
  one.SM.edit(d => { d.event.seats = 9; });
  await one.SM.flush();
  two.SM.edit(d => { d.event.seats = 11; d.event.waiters = 2; });
  b.spreadsheet.io.length = 0;
  await two.SM.flush();
  assert.equal(writes(b), 0, 'nothing written, not even the waiters');
  assert.equal(two.SM.stale, true);
  assert.deepEqual([...two.SM.notice.lines], [STALE]);
  assert.match(two.SM.notice.actions, /data-action="reload"/);
  assert.equal(eventValue(b, 'Seats per table'), 9);
  assert.equal(eventValue(b, 'Waiters per table'), 1);
  // A stale page stops saving until it is reloaded.
  const before = two.calls.length;
  two.SM.edit(d => { d.event.adults = 4; });
  await two.SM.flush();
  assert.equal(two.calls.length, before, 'no save is sent');
});

test('a change in the spreadsheet to the setting the page is changing stops a Sort, and nothing is written', async () => {
  const b = book();
  const state = b.api('load').state;
  typeInEvent(b, 'Seats per table', 12);
  b.spreadsheet.io.length = 0;
  const r = b.api('sort', sent(state, Object.assign({}, settingsOf(state), { event: Object.assign({}, state.event, { seats: 9 }) }), { note: 'test' }));
  assert.deepEqual([r.stale, r.stopped, r.state], [true, STALE, undefined]);
  assert.equal(writes(b), 0);
  assert.equal(b.sheet('SM Seating'), undefined, 'not sorted');
  assert.equal(eventValue(b, 'Seats per table'), 12);
});

test('when the spreadsheet already says what the page wants, there is nothing to fight over', () => {
  const b = book();
  const state = b.api('load').state;
  typeInEvent(b, 'Seats per table', 9);
  const r = b.api('saveSettings', { changes: { 'event.seats': { was: 10, now: 9 } }, loaded: state.loaded });
  assert.equal(r.stale, undefined);
  assert.equal(eventValue(b, 'Seats per table'), 9);
});

test('a page from before this change is told to reload, and nothing is written', () => {
  const b = book();
  const state = b.api('load').state;
  b.spreadsheet.io.length = 0;
  const old = { event: Object.assign({}, state.event, { seats: 9 }), rules: state.rules, tables: state.tables };
  const r = b.api('saveSettings', { settings: old });
  assert.deepEqual(r.problems, ['This page is from an older version of Seated Meals. Reload it, then make the change again.']);
  assert.equal(writes(b), 0);
  assert.equal(eventValue(b, 'Seats per table'), 10);
});

test('settings the script doesn\'t know, or junk, are refused without an error', () => {
  const b = book();
  const state = b.api('load').state;
  for (const changes of [{ 'event.colour': { was: 1, now: 2 } }, { 'table.x': { was: true, now: false } }, { 'event.seats': 'nine' }, ['event.seats'], 'junk', { 'rules.order': { was: [], now: ['nope'] } }]) {
    const r = b.api('saveSettings', { changes, loaded: state.loaded });
    assert.ok((r.problems && r.problems.length) || r.stale || r.count === 0, JSON.stringify(changes));
    assert.doesNotMatch(JSON.stringify(r), /TypeError|undefined|NaN/);
  }
  assert.equal(eventValue(b, 'Seats per table'), 10);
});
