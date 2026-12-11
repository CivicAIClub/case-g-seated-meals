'use strict';
// Speed (Dec 10): in Apps Script, every read of a tab (getValues) costs time, and the IMPORTRANGE
// tabs cost the most. So each call to SM_api reads a tab at most once, unless a write changed it,
// builds the model at most once, and the yes/no questions (Sort again?, Save to the year?) build
// nothing. These tests run a whole meal through SM_api against the fake spreadsheet, which logs
// every read and write, and check that:
//   - no action reads a tab twice without writing to that tab in between,
//   - no action reads more tabs than it did on Dec 10 (MOST below: lower a number when an action
//     gets faster; never raise one),
//   - the state an action answers with is what a fresh load shows, so nothing stale was kept.
// Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { sent, settingsOf } = require('./helpers/page.cjs');

// Reads per action on Dec 10, after the speed work, on the practice data with one past event and
// one faculty member who wrote they're on leave. From Seat them anyway on, the meal has a row in
// SM Meals, which the model reads too (one more read). Before (PR 9) the same actions read 12 to
// 56 tabs; the PR has the table. Seating someone late and taking someone off came on Dec 11, as
// fast as a move (Take someone off also writes Not attending, which the model reads).
const MOST = {
  'Open the dashboard, before a Sort': 10,
  'Change a setting': 11,
  'Sort, first time': 14,
  'Open the dashboard, after a Sort': 14,
  'Sort again? (the question)': 3,
  'Sort again': 14,
  'Shuffle': 15,
  'Check again': 14,
  'Match a pasted list': 14,
  'Not coming: add': 15,
  'Not coming: remove': 15,
  'Seat them anyway': 15,
  'Move a person': 16,
  'Keep in place': 17,
  'Let go': 17,
  'Seat someone who answered late': 16,
  'Take someone off': 17,
  'Make the lists': 16,
  'Print': 15,
  'The year': 15,
  'Save to the year? (the question)': 3,
  'Save to the year': 18,
  'New meal': 14
};
// Models built per action: one at most, two when the action writes a tab the model reads (the
// state after the write must show it), none for a question.
const BUILDS = { 'Not coming: add': 2, 'Seat them anyway': 2, 'Take someone off': 2, 'Sort again? (the question)': 0, 'Save to the year? (the question)': 0 };

function book() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.ui.answers.push({ text: 'Practice dinner B' }, { text: '2026-11-10' });
  b.context.SM_addPastEvent();
  // A faculty member who wrote they're away, for Seat them anyway.
  const f = b.sheet('Faculty');
  const row = ['11/03/2026 9:00:00', 'quill.awayton@example.org', 'Awayton, Q', 'YES', 'NO', '0', '', 'I will be on paternity leave', ''];
  f.getRange(f.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  b.options.web = true;
  let builds = 0;
  const real = b.context.SMRead.readWorkbook;
  b.context.SMRead.readWorkbook = function (...a) { builds++; return real.apply(this, a); };
  return { b, builds: () => builds, reset: () => { builds = 0; } };
}

// Runs one action and returns { answer, reads, builds, repeats }: repeats lists each tab read again
// with no write to it since its last read.
function run(t, action, input) {
  const io = t.b.spreadsheet.io;
  io.length = 0;
  t.reset();
  const answer = t.b.api(action, input);
  const last = {}, repeats = [];
  io.forEach((e, i) => {
    if (e.op === 'read') {
      if (e.tab in last) repeats.push(e.tab + ' (read ' + (last[e.tab] + 1) + ' and ' + (i + 1) + ')');
      last[e.tab] = i;
    } else if (e.op === 'write') delete last[e.tab];
  });
  return { answer, reads: io.filter(e => e.op === 'read').length, builds: t.builds(), repeats };
}

test('every action reads each tab at most once unless it wrote it, builds the model once, and reads no more than on Dec 10', () => {
  const t = book();
  let state = null;
  const seen = [];
  function act(label, action, input) {
    const r = run(t, action, input);
    assert.equal(r.answer.stopped, undefined, label + ' stopped');
    assert.deepEqual(r.answer.problems || [], [], label + ' has problems');
    assert.deepEqual(r.repeats, [], label + ' reads a tab twice with no write between');
    assert.ok(r.reads <= MOST[label], label + ' read ' + r.reads + ' tabs; it read at most ' + MOST[label] + ' on Dec 10');
    assert.ok(r.builds <= (label in BUILDS ? BUILDS[label] : 1), label + ' built the model ' + r.builds + ' times');
    if (r.answer.state) {
      // The state the action answers with is what a fresh load shows: nothing stale was kept.
      const fresh = t.b.api('load').state;
      assert.deepEqual(r.answer.state, fresh, label + ': its state is what the spreadsheet says now');
      state = r.answer.state;
    }
    seen.push(label);
    return r.answer;
  }

  act('Open the dashboard, before a Sort', 'load');
  const changed = settingsOf(state);
  changed.event.seats = 9;
  assert.equal(act('Change a setting', 'saveSettings', sent(state, changed)).saved, true);
  act('Sort, first time', 'sort', sent(state, null, { note: 'm' }));
  act('Open the dashboard, after a Sort', 'load');
  const question = act('Sort again? (the question)', 'sort', sent(state, null, { note: 'm' }));
  assert.equal(question.confirm, 'replace');
  assert.equal(question.state, undefined, 'a question carries no state: nothing changed');
  act('Sort again', 'sort', sent(state, null, { note: 'm', replace: true }));
  act('Shuffle', 'shuffle', sent(state, null, { note: 'm', replace: true }));
  act('Check again', 'checkAgain', sent(state));
  const a = state.directory.find(p => p.what === 'Junior');
  act('Match a pasted list', 'matchList', { text: a.name + '\nNobody Atall' });
  act('Not coming: add', 'addNotComing', { ids: [a.id], why: 'Trip', every: false });
  const row = state.attendance.notComing.find(r => r.id === a.id);
  act('Not coming: remove', 'removeNotComing', { row: row.row, email: row.email, name: row.name });
  const away = state.attendance.away.find(x => /Awayton/.test(x.name));
  assert.ok(away, 'the faculty member on leave is listed under Not coming, from what they wrote');
  act('Seat them anyway', 'seatAnyway', { id: away.id, seat: true });
  const p = state.seat.people.find(x => x.kind === 'Student' && !x.locked);
  const to = state.tables.find(x => x.inUse && String(x.num) !== String(p.table)).num;
  act('Move a person', 'move', { key: p.key, to });
  act('Keep in place', 'keep', { key: p.key });
  act('Let go', 'letGo', { key: p.key });
  // Dec 11: a student added to Students after the Sort is seated, then can't come after all.
  const st = t.b.sheet('Students'), late = st.rows().find((r, i) => i > 0 && r[3] && r[6] === 'Fall').slice();
  late[0] = 'Lark'; late[1] = 'Lark'; late[2] = 'Lateson'; late[3] = 'lark.lateson@example.org';
  st.getRange(st.getLastRow() + 1, 1, 1, late.length).setValues([late]);
  assert.equal(act('Seat someone who answered late', 'seatWaiting', { ids: ['lark.lateson@example.org'] }).seated, 1);
  assert.equal(act('Take someone off', 'takeOff', { keys: ['lark.lateson@example.org'], notComing: true }).removed, 1);
  act('Make the lists', 'makeLists', sent(state));
  act('Print', 'printList', {});
  act('The year', 'year', {});
  assert.equal(act('Save to the year? (the question)', 'saveToYear', sent(state)).confirm, 'saveToYear');
  act('Save to the year', 'saveToYear', sent(state, null, { confirmed: true }));
  act('New meal', 'newMeal', { name: 'Winter dinner', date: '2027-01-20', from: '', sameTables: '' });
  assert.deepEqual(seen, Object.keys(MOST), 'every action in MOST was tried, in order');
});

test('saving settings that change nothing writes nothing and reads nothing twice', () => {
  const t = book();
  const state = t.b.api('load').state;
  const r = run(t, 'saveSettings', sent(state));
  assert.equal(t.b.spreadsheet.io.filter(e => e.op === 'write').length, 0);
  assert.deepEqual(r.repeats, []);
});

test('the reading cache lasts one call: a change made in the spreadsheet between calls shows', () => {
  const t = book();
  const before = t.b.api('load').state;
  const ev = t.b.sheet('Event'), i = ev.rows().findIndex(r => r[0] === 'Seats per table');
  ev.getRange(i + 1, 2).setValue(12);
  const after = t.b.api('load').state;
  assert.equal(before.event.seats, 10);
  assert.equal(after.event.seats, 12);
  assert.notEqual(after.loaded, before.loaded, 'the fingerprint follows the tabs');
});
