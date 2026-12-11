'use strict';
// Dec 11: seat one person, or take one off, without sorting again. After a Sort, a faculty member
// answers late, a student is added, someone goes on Not coming. The page shows who is coming with
// no seat and who is seated but isn't coming (state.behind), seats them (seatWaiting) or takes
// them off (takeOff), and nobody else moves: every row already in SM Seating stays as it was, cell
// by cell. Runs the paste file in the fake spreadsheet on practice data, through SM_api as the page
// calls it. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { sent, settingsOf } = require('./helpers/page.cjs');

// Practice data, sorted once from the page.
function sorted() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  const s = b.api('load').state;
  const r = b.api('sort', sent(s, null, { note: 'first try' }));
  assert.equal(r.stopped, undefined, r.stopped);
  return { b, state: r.state, planted: b.context.SMPractice.make().planted };
}
function ok(r) { assert.equal(r.stopped, undefined, r.stopped); assert.equal(r.problems, undefined, r.problems && r.problems.join(' ')); return r; }
const seating = b => b.sheet('SM Seating').rows().map(r => r.slice());
const COL = { Table: 0, Name: 1, Kind: 2, Form: 3, Role: 4, Email: 5, Locked: 6, Why: 7 };
const body = rows => rows.slice(2);
const needs = b => b.sheet('SM Needs you').rows().map(r => r.join(' | '));
function load(b) { return ok(b.api('load')).state; }

// What a person does in the spreadsheet after the Sort: a faculty answer comes in (and, for
// someone new, a Faculty list row), or a student is added to Students.
function answer(b, { name, email, guests = 'No Guests', colleagues = 'No preference', newText = 'I prefer to sit with family or a veteran colleague', list = true, group = '' }) {
  const words = name.split(' '), first = words[0], last = words.slice(1).join(' ');
  if (list) b.sheet('Faculty list').data.push([name, email, group]);
  b.sheet('Faculty').data.push(['12/02/2026 9:00:00', email, last + ', ' + first.charAt(0), 'YES', 'NO', guests, '', colleagues, newText]);
}
function listName(b, email) { return b.sheet('Faculty list').rows().find(r => r[1] === email)[0]; }
function addStudent(b, first, last) {
  const tab = b.sheet('Students'), row = tab.data.find((r, i) => i > 0 && r[3] && r[6] === 'Fall').slice();
  row[0] = first; row[1] = first; row[2] = last; row[3] = (first + '.' + last).toLowerCase() + '@example.org';
  tab.data.push(row);
  return row[3];
}
const LATE_FIRSTS = ['Lark', 'Moss', 'Nyx', 'Onyx', 'Pike', 'Rook', 'Sorrel', 'Thane', 'Vesper', 'Wick'];

// Tables in use, each with its seats, people and faculty, from SM Seating's rows.
function room(state, rows) {
  const out = {};
  state.tables.filter(t => t.inUse).forEach(t => { out[t.num] = { seats: t.seats, used: 0, faculty: 0, guests: 0 }; });
  body(rows).forEach(r => {
    const t = out[Number(r[COL.Table])];
    if (!t) return;
    t.used++;
    if (r[COL.Kind] === 'Faculty') t.faculty++;
    if (r[COL.Kind] === 'Guest') t.guests++;
  });
  return out;
}
// The rows from before, less the rows taken off: what SM Seating should be after a take off.
function without(rows, gone) { return rows.filter(r => !gone(r)); }

// ---------- Task 1: who is behind ----------

test('right after a Sort, nobody is coming without a seat and nobody is seated who isn\'t coming', () => {
  const { b, state } = sorted();
  assert.deepEqual(state.behind.waiting, { people: 0, items: [] });
  assert.deepEqual(state.behind.extra, { people: 0, items: [] });
  assert.ok(!needs(b).some(r => /Coming, no seat|Seated, not coming/.test(r)));
});

test('a faculty answer after the Sort is listed as coming with no seat, and SM Needs you says so', () => {
  const { b, planted } = sorted();
  const email = planted.facultyNoAnswer[0], name = listName(b, email);
  answer(b, { name, email, list: false });
  const s = load(b);
  assert.equal(s.behind.waiting.people, 1);
  assert.deepEqual(s.behind.waiting.items.map(i => [i.id, i.name, i.what]), [[email, name, 'Faculty']]);
  assert.equal(s.behind.extra.people, 0);
  ok(b.api('checkAgain', sent(s)));
  assert.ok(needs(b).some(r => r.includes(name) && r.includes('Coming, but has no seat. Seat them on Seating.')), 'one SM Needs you row for them');
});

test('a seated student added to Not coming is listed as seated but not coming, with their table', () => {
  const { b, state } = sorted();
  const p = state.seat.people.find(x => x.kind === 'Student' && !x.role);
  const r = ok(b.api('addNotComing', sent(state, null, { ids: [p.key], why: 'Sick' })));
  assert.equal(r.state.behind.waiting.people, 0);
  assert.deepEqual(r.state.behind.extra.items.map(i => [i.key, i.name, String(i.table)]), [[p.key, p.name, String(p.table)]]);
  ok(b.api('checkAgain', sent(r.state)));
  assert.ok(needs(b).some(x => x.includes(p.name) && x.includes('Seated at table ' + p.table + ', but not coming. Take them off on Seating.')));
});

// ---------- Task 3: seat people who are coming and have no seat ----------

test('one late faculty member is seated at a table with room and the fewest faculty, and no other row changes', () => {
  const { b, planted } = sorted();
  const email = planted.facultyNoAnswer[1], name = listName(b, email);
  answer(b, { name, email, list: false });
  const s = load(b), before = seating(b), tables = room(s, before);
  const r = ok(b.api('seatWaiting', sent(s, null, { ids: [s.behind.waiting.items[0].id] })));
  const after = seating(b);
  assert.deepEqual(after.slice(0, before.length), before, 'every row already there is the same, cell by cell');
  assert.equal(after.length, before.length + 1);
  const row = after[after.length - 1], num = Number(row[COL.Table]);
  assert.deepEqual([row[COL.Name], row[COL.Kind], row[COL.Role], row[COL.Email]], [name, 'Faculty', '', email]);
  assert.match(row[COL.Why], /^Seated late/);
  assert.ok(tables[num].used < tables[num].seats, 'the table had room');
  const fewest = Math.min(...Object.values(tables).filter(t => t.used < t.seats && !t.guests).map(t => t.faculty));
  assert.equal(tables[num].faculty, fewest, 'the fewest faculty of the tables with room');
  assert.match(r.message, new RegExp('^Seated ' + name + ' at table ' + num + '\\. .*check'));
  assert.equal(r.state.behind.waiting.people, 0);
  assert.ok(!needs(b).some(x => x.includes('Coming, no seat')));
  assert.equal(b.sheet('SM Run log').rows().length, 2, 'seating someone is a check, not a new Sort');
});

test('a new faculty couple with two guests sits together at one table, with both guests', () => {
  const { b } = sorted();
  answer(b, { name: 'Arden Lateworth', email: 'arden.lateworth@example.org', guests: 'My faculty spouse will join me', colleagues: '', newText: '' });
  answer(b, { name: 'Rowan Lateworth', email: 'rowan.lateworth@example.org', guests: '2 non-faculty family member', colleagues: '', newText: '' });
  const s = load(b);
  assert.equal(s.behind.waiting.people, 4);
  assert.equal(s.behind.waiting.items.length, 1, 'one household, seated as one');
  assert.match(s.behind.waiting.items[0].name, /^Arden Lateworth and Rowan Lateworth \(with 2 guests\)$|^Rowan Lateworth and Arden Lateworth \(with 2 guests\)$/);
  const before = seating(b), tables = room(s, before);
  // The practice room has a seat or two free at each table: no table has four together.
  const first = b.api('seatWaiting', sent(s, null, { ids: ['rowan.lateworth@example.org'] }));
  assert.match(first.stopped, /^No seat for .*Lateworth \(with 2 guests\): no table set has 4 free seats together\. The \d+ tables set have \d+ free seats in all\. Set another table/);
  assert.deepEqual(seating(b), before, 'nothing written');
  // Mr. Gibbs sets another table, and seats them again: the page saves the table first.
  const settings = settingsOf(s), spare = settings.tables.find(t => !t.inUse);
  spare.inUse = true;
  ok(b.api('seatWaiting', sent(s, settings, { ids: ['rowan.lateworth@example.org'] })));
  const after = seating(b), added = after.slice(before.length);
  assert.deepEqual(after.slice(0, before.length), before);
  assert.equal(added.length, 4);
  assert.deepEqual(added.map(r => r[COL.Kind]).sort(), ['Faculty', 'Faculty', 'Guest', 'Guest']);
  const nums = new Set(added.map(r => Number(r[COL.Table])));
  assert.equal(nums.size, 1, 'one table for all four');
  assert.equal([...nums][0], spare.num, 'the table just set, the only one with room for four');
  added.filter(r => r[COL.Kind] === 'Guest').forEach(g => assert.equal(g[COL.Email], 'rowan.lateworth@example.org'));
  assert.equal(load(b).behind.waiting.people, 0);
});

test('a late student is seated where the rules fit best, at a table with room', () => {
  const { b } = sorted();
  const email = addStudent(b, 'Lark', 'Lateson');
  const s = load(b), before = seating(b), tables = room(s, before);
  assert.deepEqual(s.behind.waiting.items.map(i => i.id), [email]);
  const r = ok(b.api('seatWaiting', sent(s, null, { ids: [email] })));
  const after = seating(b), row = after[after.length - 1], num = Number(row[COL.Table]);
  assert.deepEqual(after.slice(0, before.length), before);
  assert.deepEqual([row[COL.Name], row[COL.Kind], row[COL.Role]], ['Lark Lateson', 'Student', '']);
  assert.ok(row[COL.Form], 'their form is filled in');
  assert.ok(tables[num].used < tables[num].seats);
  assert.match(r.message, /^Seated Lark Lateson at table \d+\./);
});

test('five late students are seated at once, the same way every time', () => {
  function run() {
    const { b } = sorted();
    const ids = LATE_FIRSTS.slice(0, 5).map(f => addStudent(b, f, 'Lateson'));
    const s = load(b), before = seating(b);
    const r = ok(b.api('seatWaiting', sent(s, null, { ids })));
    const after = seating(b);
    assert.deepEqual(after.slice(0, before.length), before);
    assert.equal(after.length, before.length + 5);
    assert.equal(r.state.behind.waiting.people, 0);
    const tables = room(s, after);
    Object.values(tables).forEach(t => assert.ok(t.used <= t.seats, 'no table over its seats'));
    return after.slice(before.length).map(x => x[COL.Name] + '@' + x[COL.Table]);
  }
  assert.deepEqual(run(), run());
});

test('a late faculty member who asked for a seated colleague sits at that colleague\'s table when it has room', () => {
  const { b, state, planted } = sorted();
  const rows = seating(b), tables = room(state, rows);
  // A colleague at a table with room, no guests and more than one faculty member with different
  // last names (so not a household): not where the fewest-faculty choice would go.
  const lastOf = r => String(r[COL.Name]).split(' ').slice(-1)[0];
  const mate = body(rows).find(r => {
    const t = tables[Number(r[COL.Table])];
    if (r[COL.Kind] !== 'Faculty' || !t || t.used >= t.seats || t.guests || t.faculty < 2) return false;
    const fac = body(rows).filter(x => x[COL.Kind] === 'Faculty' && x[COL.Table] === r[COL.Table]);
    return new Set(fac.map(lastOf)).size === fac.length;
  });
  assert.ok(mate, 'practice data has such a table');
  const email = planted.facultyNoAnswer[2], name = listName(b, email);
  answer(b, { name, email, list: false, colleagues: mate[COL.Name] });
  const s = load(b);
  ok(b.api('seatWaiting', sent(s, null, { ids: [email] })));
  const after = seating(b), row = after[after.length - 1];
  assert.deepEqual(after.slice(0, rows.length), rows);
  assert.equal(String(row[COL.Table]), String(mate[COL.Table]));
  assert.match(row[COL.Why], new RegExp('asked to sit with ' + mate[COL.Name]));
});

test('with no room anywhere it says so with the counts, and writes nothing', () => {
  const { b, state } = sorted();
  const tables = room(state, seating(b)), free = Object.values(tables).reduce((n, t) => n + t.seats - t.used, 0);
  assert.ok(free > 0 && free < 200, 'practice data leaves a few seats free');
  const ids = [];
  for (let i = 0; i <= free; i++) ids.push(addStudent(b, LATE_FIRSTS[i % 10] + String.fromCharCode(97 + Math.floor(i / 10)), 'Fullroom'));
  let s = load(b);
  // Every free seat but none past it: all but one are seated, and the last is told why not.
  let r = ok(b.api('seatWaiting', sent(s, null, { ids })));
  assert.equal(r.seated, free);
  assert.match(r.message, /No seat for .+: no table set has 1 free seat/);
  s = r.state;
  assert.equal(s.behind.waiting.people, 1);
  const before = seating(b), writes = b.sheet('SM Seating').writes;
  r = b.api('seatWaiting', sent(s, null, { ids: [s.behind.waiting.items[0].id] }));
  assert.match(r.stopped, /no table set has 1 free seat\. The \d+ tables set have 0 free seats in all\./);
  assert.match(r.stopped, /Nothing changed\.$/);
  assert.deepEqual(seating(b), before);
  assert.equal(b.sheet('SM Seating').writes, writes, 'SM Seating isn\'t written');
});

test('Add someone seats a person at the table picked by hand, even past its seats, and the check flags it', () => {
  const { b, state } = sorted();
  const tables = room(state, seating(b));
  const num = Number(Object.keys(tables).find(n => tables[n].used === tables[n].seats) || Object.keys(tables)[0]);
  const fill = tables[num].seats - tables[num].used;
  const ids = [];
  for (let i = 0; i <= fill; i++) ids.push(addStudent(b, LATE_FIRSTS[i], 'Handpick'));
  let s = load(b);
  const before = seating(b);
  // One at a time, the way Add someone does it.
  let r;
  ids.forEach(id => { r = ok(b.api('seatWaiting', sent(s, null, { ids: [id], table: num }))); s = r.state; });
  const after = seating(b);
  assert.deepEqual(after.slice(0, before.length), before);
  after.slice(before.length).forEach(row => { assert.equal(Number(row[COL.Table]), num); assert.equal(row[COL.Why], 'Seated late: picked by hand'); });
  assert.match(r.message, new RegExp('Table ' + num + ' now has ' + (tables[num].seats + 1) + ' people for ' + tables[num].seats + ' seats\\.'));
  const check = b.sheet('SM Check').rows().find(x => String(x[0]).includes('more people than'));
  assert.equal(check[1], 'Fail', 'the seats limit fails, as after a hand move');
  // A table not set for this meal is refused.
  const off = state.tables.find(t => !t.inUse);
  if (off) {
    const id = addStudent(b, 'Wren', 'Offtable');
    s = load(b);
    const n = seating(b).length;
    assert.match(b.api('seatWaiting', sent(s, null, { ids: [id], table: off.num })).stopped, /isn't set for this meal/);
    assert.equal(seating(b).length, n);
  }
});

test('seating someone who has a seat already writes nothing', () => {
  const { b, state } = sorted();
  const p = state.seat.people.find(x => x.kind === 'Student');
  const before = seating(b);
  const r = ok(b.api('seatWaiting', sent(state, null, { ids: [p.key] })));
  assert.match(r.message, new RegExp(p.name + ' already has a seat\\. Nothing changed\\.'));
  assert.deepEqual(seating(b), before);
  assert.deepEqual(b.api('seatWaiting', { ids: 'everyone' }).problems, ['Pick at least one person to seat.']);
  assert.deepEqual(b.api('seatWaiting', { ids: [3] }).problems, ['Pick at least one person to seat.']);
});

test('after the lists are made, seating someone late marks them out of date', () => {
  const { b, state } = sorted();
  ok(b.api('makeLists', sent(state)));
  const id = addStudent(b, 'Moss', 'Lateson');
  const s = load(b);
  assert.equal(s.meal.stale, false);
  const r = ok(b.api('seatWaiting', sent(s, null, { ids: [id] })));
  assert.equal(r.state.meal.stale, true);
});

// ---------- Task 4: take off people who aren't coming ----------

test('a student who isn\'t coming any more comes off their table, and nobody else changes', () => {
  const { b, state } = sorted();
  const p = state.seat.people.find(x => x.kind === 'Student' && !x.role);
  let s = ok(b.api('addNotComing', sent(state, null, { ids: [p.key], why: 'Sick' }))).state;
  const before = seating(b);
  const r = ok(b.api('takeOff', sent(s, null, { keys: [s.behind.extra.items[0].key] })));
  assert.deepEqual(seating(b), without(before, row => row[COL.Email] === p.key));
  assert.match(r.message, new RegExp('^Took ' + p.name + ' off table ' + p.table + '\\. '));
  assert.equal(r.state.behind.extra.people, 0);
});

test('when a waiter comes off, the student at that table who waited least takes over', () => {
  const { b, state } = sorted();
  const w = state.seat.people.find(x => x.role === 'Waiter');
  const ev = state.event, forms = ev.waiterForms;
  const waited = {};
  b.sheet('Waiter history').rows().slice(1).forEach(r => { const e = String(r[2]).toLowerCase(); waited[e] = (waited[e] || 0) + 1; });
  const could = state.seat.people.filter(x => x.kind === 'Student' && !x.role && String(x.table) === String(w.table) && (!forms || forms.indexOf(x.form) >= 0));
  assert.ok(could.length, 'someone at that table can wait');
  const before = seating(b);
  const r = ok(b.api('takeOff', sent(state, null, { keys: [w.key], notComing: true })));
  const after = seating(b), now = body(after).find(x => String(x[COL.Table]) === String(w.table) && x[COL.Role] === 'Waiter');
  assert.ok(now, 'the table has a waiter again');
  assert.equal(Math.min(...could.map(x => waited[x.key] || 0)), waited[String(now[COL.Email]).toLowerCase()] || 0, 'the one who waited least');
  assert.match(r.message, new RegExp(now[COL.Name] + ' is now table ' + w.table + '\'s waiter\\.'));
  // Every other row is as it was; the new waiter's Role is the only cell that changed.
  const expected = without(before, row => row[COL.Email] === w.key).map(row => row[COL.Email] === now[COL.Email] ? Object.assign(row.slice(), { [COL.Role]: 'Waiter' }) : row);
  assert.deepEqual(after, expected);
  // They are on Not coming for this meal now.
  assert.ok(b.sheet('Not attending').rows().some(x => x.includes(w.key) && x.includes('Taken off on Seating')));
  assert.equal(r.state.behind.extra.people, 0);
  assert.equal(r.state.behind.waiting.people, 0, 'they aren\'t waiting for a seat: they aren\'t coming');
});

test('a faculty member who can\'t come comes off with their guests, and goes on Not coming', () => {
  const { b, state } = sorted();
  const guest = state.seat.people.find(x => x.kind === 'Guest');
  const host = state.seat.people.find(x => x.kind === 'Faculty' && x.key === guest.host);
  const before = seating(b), mine = body(before).filter(x => x[COL.Kind] === 'Guest' && String(x[COL.Email]).toLowerCase() === host.key);
  assert.ok(mine.length >= 1);
  const r = ok(b.api('takeOff', sent(state, null, { keys: [host.key], notComing: true })));
  assert.deepEqual(seating(b), without(before, row => String(row[COL.Email]).toLowerCase() === host.key));
  assert.match(r.message, new RegExp('^Took ' + host.name + ' \\(with ' + mine.length + ' guests?\\) off table ' + host.table + '\\.'));
  assert.equal(r.state.behind.extra.people, 0);
  assert.equal(r.state.behind.waiting.people, 0);
});

test('taking off the last faculty member at a table leaves the table flagged, and moves nobody', () => {
  const { b, state } = sorted();
  const rows = seating(b), tables = room(state, rows);
  const num = Object.keys(tables).find(n => tables[n].faculty === 1 && !tables[n].guests);
  const f = body(rows).find(x => String(x[COL.Table]) === num && x[COL.Kind] === 'Faculty');
  const r = ok(b.api('takeOff', sent(state, null, { keys: [String(f[COL.Email]).toLowerCase()], notComing: true })));
  assert.deepEqual(seating(b), without(rows, row => row === f || (row[COL.Name] === f[COL.Name] && row[COL.Email] === f[COL.Email])));
  assert.match(r.message, new RegExp('Table ' + num + ' has no faculty now\\.'));
  assert.ok(needs(b).some(x => x.startsWith('Tables without an adult') && x.includes('| Table ' + num + ' |') && x.includes('No faculty at this table')), 'SM Needs you flags the table');
});

test('taking someone off twice says so plainly, and writes nothing the second time', () => {
  const { b, state } = sorted();
  const p = state.seat.people.find(x => x.kind === 'Student' && !x.role);
  ok(b.api('takeOff', sent(state, null, { keys: [p.key], notComing: true })));
  const before = seating(b), writes = b.sheet('SM Seating').writes, notComing = b.sheet('Not attending').rows().length;
  const r = ok(b.api('takeOff', sent(load(b), null, { keys: [p.key], notComing: true })));
  assert.equal(r.message, p.name + ' isn\'t seated any more. Nothing changed.');
  assert.deepEqual(seating(b), before);
  assert.equal(b.sheet('SM Seating').writes, writes);
  assert.equal(b.sheet('Not attending').rows().length, notComing, 'not added to Not coming twice');
});

test('Take them off only takes off people who aren\'t coming', () => {
  const { b, state } = sorted();
  const p = state.seat.people.find(x => x.kind === 'Student' && !x.role);
  const before = seating(b);
  const r = ok(b.api('takeOff', sent(state, null, { keys: [p.key] })));
  assert.equal(r.message, p.name + ' is coming, so they stay. Nothing changed.');
  assert.deepEqual(seating(b), before);
});
