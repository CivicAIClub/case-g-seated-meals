'use strict';
// Task 2, the Seating screen's hand changes: moving a person to another table, keeping a person in
// place for the next Sort (a Locked seats row for this meal), letting them go, and what Sort again
// asks after hand changes. Runs the paste file in the fake spreadsheet on practice data, through
// SM_api as the page calls it. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');

function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
// Practice data, sorted once from the page.
function sorted() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  let s = b.api('load').state;
  const r = b.api('sort', { settings: settingsOf(s), note: 'first try' });
  assert.equal(r.stopped, undefined, r.stopped);
  return { b, state: r.state };
}
function student(state, n = 0) { return state.seat.people.filter(p => p.kind === 'Student' && !p.role)[n]; }
function tableOf(state, key) { return state.seat.people.find(p => p.key === key).table; }
function seatsAt(state, num) { return state.tables.find(t => t.num === num).seats; }
function countAt(state, num) { return state.seat.people.filter(p => String(p.table) === String(num)).length; }
function checkRow(b, words) { return b.sheet('SM Check').rows().find(r => String(r[0]).includes(words)); }

test('moving a student puts them at the new table, marks the move, and checks right away', () => {
  const { b, state } = sorted();
  const p = student(state), from = Number(p.table), to = state.tables.find(t => t.inUse && t.num !== from).num;
  const r = b.api('move', { key: p.key, to });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.match(r.message, new RegExp('^' + p.name + ' moved to table ' + to + '\\.'));
  assert.equal(Number(tableOf(r.state, p.key)), to);
  const moved = r.state.seat.people.find(x => x.key === p.key);
  assert.equal(moved.moved, true);
  assert.equal(moved.why, 'Moved by hand from table ' + from);
  assert.equal(r.state.seat.moved, 1);
  assert.equal(countAt(r.state, to), countAt(state, to) + 1);
  assert.equal(b.sheet('SM Run log').rows().length, 2, 'a move is a check, not a new Sort');
});

test('a move that overfills a table is flagged, and Undo puts them back as they were', () => {
  const { b, state } = sorted();
  const target = state.tables.find(t => t.inUse), room = target.seats - countAt(state, target.num);
  const movers = state.seat.people.filter(p => p.kind === 'Student' && !p.role && Number(p.table) !== target.num).slice(0, room + 1);
  let s = state, r;
  movers.slice(0, room).forEach(p => { r = b.api('move', { key: p.key, to: target.num }); assert.equal(r.moved.over, false); s = r.state; });
  const p = movers[room], from = Number(p.table);
  r = b.api('move', { key: p.key, to: target.num });
  assert.equal(r.moved.over, true);
  assert.match(r.message, new RegExp('Table ' + target.num + ' now has ' + (target.seats + 1) + ' people for ' + target.seats + ' seats\\.$'));
  const row = checkRow(b, 'more people than');
  assert.equal(row[1], 'Fail', 'SM Check fails the seats limit');
  assert.match(String(row[2]), new RegExp('[Tt]able ' + target.num + '\\b'));
  assert.ok(r.state.last.counts.fail >= 1);

  const undo = b.api('move', { key: p.key, to: from, why: p.why });
  assert.equal(undo.stopped, undefined, undo.stopped);
  const back = undo.state.seat.people.find(x => x.key === p.key);
  assert.equal(Number(back.table), from);
  assert.equal(back.moved, false, 'Undo puts their Why back');
  assert.equal(undo.state.seat.moved, room);
  assert.equal(checkRow(b, 'more people than')[1], 'Pass');
});

test('a faculty member moves with their guests', () => {
  const { b, state } = sorted();
  const guest = state.seat.people.find(p => p.kind === 'Guest');
  const host = state.seat.people.find(p => p.kind === 'Faculty' && p.table === guest.table && guest.name.includes(p.name));
  assert.ok(host, 'practice data has a guest with their host');
  const to = state.tables.find(t => t.inUse && String(t.num) !== String(host.table)).num;
  const r = b.api('move', { key: host.key, to });
  assert.match(r.message, /and 1 guest moved|and \d guests moved/);
  const guestsNow = r.state.seat.people.filter(p => p.kind === 'Guest' && p.name.includes(host.name));
  assert.ok(guestsNow.length && guestsNow.every(g => Number(g.table) === to));
  assert.equal(guest.key, '', 'guests can\'t be picked on their own');
  assert.match(b.api('move', { key: '', to }).stopped, /isn't in the seating/);
});

test('a move to a table not set for this meal is refused, and nothing changes', () => {
  const { b, state } = sorted();
  const off = state.tables.find(t => !t.inUse);
  const before = JSON.stringify(b.sheet('SM Seating').rows());
  const r = b.api('move', { key: student(state).key, to: off.num });
  assert.match(r.stopped, new RegExp('Table ' + off.num + ' isn\'t set for this meal'));
  assert.equal(JSON.stringify(b.sheet('SM Seating').rows()), before);
});

test('a person kept in place stays put through Sort again, and letting go removes the lock', () => {
  const { b, state } = sorted();
  const p = student(state, 5), at = Number(p.table);
  let r = b.api('keep', { key: p.key });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.match(r.message, new RegExp(p.name + ' stays at table ' + at));
  const locks = b.sheet('Locked seats').rows();
  assert.deepEqual(locks[0], ['Email', 'Name', 'Table', 'Why', 'Meal']);
  assert.deepEqual(locks.at(-1), [p.key, p.name, at, 'Kept in place on the dashboard', state.event.name]);
  assert.equal(r.state.seat.kept, 1);
  assert.equal(r.state.seat.people.find(x => x.key === p.key).locked, true);
  assert.match(b.api('move', { key: p.key, to: at + 1 }).stopped, /kept in place/);

  for (const action of ['shuffle', 'sort']) {
    r = b.api(action, { settings: settingsOf(r.state), replace: true });
    assert.equal(r.stopped, undefined, r.stopped);
    assert.equal(Number(tableOf(r.state, p.key)), at, action + ' keeps them at table ' + at);
  }
  assert.equal(checkRow(b, 'Locked seats')[1], 'Pass');

  r = b.api('letGo', { key: p.key });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.equal(b.sheet('Locked seats').rows().length, 1, 'their row is gone');
  assert.equal(r.state.seat.kept, 0);
  assert.equal(r.state.seat.people.find(x => x.key === p.key).locked, false);
});

test('a lock for another meal doesn\'t hold anyone at this meal', () => {
  const { b, state } = sorted();
  const p = student(state, 3), other = state.tables.find(t => t.inUse && String(t.num) !== String(p.table)).num;
  const s = b.sheet('Locked seats');
  s.getRange(1, 5).setValue('Meal');
  s.getRange(2, 1, 1, 5).setValues([[p.key, p.name, other, 'For Millbrook Day', 'Millbrook Day']]);
  let r = b.api('sort', { settings: settingsOf(state), replace: true });
  assert.equal(r.state.seat.kept, 0);
  s.getRange(2, 5).setValue('');
  r = b.api('sort', { settings: settingsOf(state), replace: true });
  assert.equal(Number(tableOf(r.state, p.key)), other, 'a blank Meal holds them at every meal');
  assert.equal(r.state.seat.kept, 1);
});

test('Sort again after hand changes asks first, with how many were moved and how many stay', () => {
  const { b, state } = sorted();
  let s = state;
  const people = [student(s, 0), student(s, 1), student(s, 2)];
  for (const p of people) {
    const to = s.tables.find(t => t.inUse && String(t.num) !== String(tableOf(s, p.key)) && countAt(s, t.num) < t.seats).num;
    s = b.api('move', { key: p.key, to }).state;
  }
  s = b.api('keep', { key: people[0].key }).state;
  s = b.api('keep', { key: student(s, 10).key }).state;
  assert.deepEqual([s.seat.moved, s.seat.kept], [3, 2]);

  const ask = b.api('sort', { settings: settingsOf(s) });
  assert.equal(ask.confirm, 'replace');
  assert.deepEqual(ask.hand, { moved: 3, kept: 2 }, 'You moved 3 people by hand. Sorting again keeps the 2 you kept in place.');
  assert.equal(b.sheet('SM Run log').rows().length, 2, 'nothing sorted until they say yes');
  const r = b.api('sort', { settings: settingsOf(s), replace: true });
  assert.deepEqual([r.state.seat.moved, r.state.seat.kept], [0, 2], 'the moves are redone; the kept stay');
});

test('a Locked seats tab from before the Meal column gets one when a person is kept', () => {
  const { b, state } = sorted();
  b.sheet('Locked seats').clearContents();
  b.sheet('Locked seats').getRange(1, 1, 1, 4).setValues([['Email', 'Name', 'Table', 'Why']]);
  const p = student(state, 2);
  b.api('keep', { key: p.key });
  assert.deepEqual(b.sheet('Locked seats').rows()[0], ['Email', 'Name', 'Table', 'Why', 'Meal']);
  assert.equal(b.sheet('Locked seats').rows()[1][4], state.event.name);
});
