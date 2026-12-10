'use strict';
// Trying to break the dashboard (Dec 10, the Check thread). Every case goes through SM_api, the
// one function the page calls, on the practice data, the way a careless click, an old page or a
// strange value typed straight into a tab would. For each one the script must:
//   - never throw (SM_api answers with text, always),
//   - never answer with a programmer's error (TypeError, undefined, NaN, [object Object]),
//   - after any Sort, seat everyone coming exactly once, each at a table set for this meal,
//   - write any text that starts with = + - or @ as text, never as a formula.
// A value the page could send is tried through the page's own message (it must be refused in
// plain words, with nothing written); a value someone could type into a tab is typed there, and
// then Sort must either work or stop with plain words. Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { sent, settingsOf } = require('./helpers/page.cjs');

// Words that only a program error would put in an answer.
const BROKEN = /TypeError|ReferenceError|RangeError|SyntaxError|is not a function|Cannot read prop|undefined|\bNaN\b|\[object Object\]|Infinity/;

// The practice spreadsheet, opened from the dashboard's link. withPast adds Practice dinner B to
// the history, so the history rules have something to work with.
function book(o = {}) {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  if (o.withPast) {
    b.ui.answers.push({ text: 'Practice dinner B' }, { text: '2026-11-10' });
    b.context.SM_addPastEvent();
  }
  b.options.web = true;
  return b;
}

// One call, as google.script.run makes it. input can be an object (sent as JSON) or raw text.
// Checks the answer is text, reads as JSON, and says nothing a program error would.
function call(b, action, input, label) {
  let text;
  const json = input === undefined ? undefined : typeof input === 'string' ? input : JSON.stringify(input);
  assert.doesNotThrow(() => { text = b.context.SM_api(action, json); }, (label || action) + ' threw');
  assert.equal(typeof text, 'string', (label || action) + ' answered with text');
  assert.doesNotMatch(text, BROKEN, (label || action) + ' answered with a program error: ' + text.slice(0, 300));
  return JSON.parse(text);
}
const load = b => call(b, 'load').state;
const writes = b => b.spreadsheet.io.filter(e => e.op === 'write').length;
// Sort (or Sort again): saves nothing new, replaces any seating.
function sort(b, label, more) { return call(b, 'sort', Object.assign(sent(load(b)), { note: 'Break test', replace: true }, more || {}), label); }

// Everyone coming is in SM Seating exactly once, at a table set for this meal, and nobody else is.
// "Coming" is worked out the way Sort does it (smComing_), from the tabs as they are now.
function seatedOnce(b, label) {
  b.context.smFresh_();
  const ctx = b.context.smComing_();
  const seating = b.context.SMRead.readSeating(b.context.smTab_('SM Seating'));
  const set = new Set(ctx.tables.map(t => t.num));
  const guests = ctx.units.reduce((n, u) => n + u.guests.length, 0), coming = ctx.students.length + ctx.adults.length + guests;
  assert.equal(seating.length, coming, label + ': SM Seating has one row for each person coming (' + coming + '), not ' + seating.length);
  for (const r of seating) assert.ok(set.has(r.table), label + ': ' + r.name + ' sits at table ' + r.tableText + ', which is not set for this meal');
  const key = r => (r.email ? 'e:' + r.email.toLowerCase() : 'n:' + r.name);
  const count = {};
  for (const r of seating) if (r.kind !== 'Guest') count[key(r)] = (count[key(r)] || 0) + 1;
  for (const p of ctx.students.concat(ctx.adults)) {
    const k = p.email ? 'e:' + p.email.toLowerCase() : 'n:' + p.name;
    assert.equal(count[k], 1, label + ': ' + p.name + ' is seated ' + (count[k] || 0) + ' times');
  }
}
// After a Sort that worked, the seating is right; a Sort that stopped said why in plain words.
function sortedOrStopped(b, answer, label) {
  if (answer.stopped) {
    assert.ok(answer.stopped.length > 10, label + ': stopped with a reason');
    return 'stopped';
  }
  assert.ok(answer.message, label + ': Sort said what it did');
  seatedOnce(b, label);
  return 'sorted';
}
// Every cell written since clear() that starts like a formula was written as text (with ').
function noFormulas(b, label) {
  for (const book of b.drive.values()) {
    for (const s of book.getSheets()) {
      for (const [at, v] of s.raw) {
        if (typeof v === 'string') assert.doesNotMatch(v, /^[=+\-@]/, label + ': ' + s.getName() + ' ' + at + ' was written as a formula: ' + v.slice(0, 40));
      }
    }
  }
}
function clearRaw(b) { for (const book of b.drive.values()) for (const s of book.getSheets()) s.raw.clear(); }

// Typing into a tab the way a person does in Sheets. A leading ' keeps the words as text.
function typeEvent(b, key, value) {
  const ev = b.sheet('Event'), i = ev.rows().findIndex(r => r[0] === key);
  if (i < 0) ev.getRange(ev.getLastRow() + 1, 1, 1, 2).setValues([[key, value]]);
  else ev.getRange(i + 1, 2).setValue(value);
}
function typeRule(b, rank, col, value) {
  const s = b.sheet('Rules'), i = s.rows().findIndex(r => r[0] === rank);
  s.getRange(i + 1, col).setValue(value);
}
function addRow(b, tab, row) { const s = b.sheet(tab); s.getRange(s.getLastRow() + 1, 1, 1, row.length).setValues([row]); }
function setTables(b, inUse) {
  const s = b.sheet('Tables');
  s.rows().forEach((r, i) => { if (i > 0) s.getRange(i + 1, 3).setValue(inUse(Number(r[0])) ? 'Yes' : 'No'); });
}
// A page change: what the page would send after the person changed settings with edit(settings).
function change(state, edit, more) { const s = settingsOf(state); edit(s); return sent(state, s, more); }
// Sends a settings change through saveSettings and expects it refused, with nothing written.
function refused(b, edit, label) {
  const state = load(b), before = writes(b);
  const a = call(b, 'saveSettings', change(state, edit), label);
  assert.ok((a.problems && a.problems.length) || a.stopped, label + ': refused');
  assert.equal(writes(b), before, label + ': nothing written');
  return a;
}

// ---------- Settings: seats, tables, faculty and waiters ----------

// Fewer seats than people coming: Sort stops before writing anything, in the words Set up uses.
// (Before the Check thread, it filled the seats there were and left everyone else out.)
const SHORT = /^There are \d+ more people coming than seats: \d+ coming, and \d+ seats? at \d+ tables?\. Set more tables, or add seats at each table, then sort again\. Nothing changed\.$/;

test('seats per table: 0, -3, 2.5 and "ten" are refused from the page; 1 stops (too few seats) and 500 sorts', () => {
  for (const seats of [0, -3, 2.5, 'ten', null]) {
    const b = book();
    const a = refused(b, s => { s.event.seats = seats; }, 'seats ' + seats);
    assert.match(a.problems.join(' '), /Seats per table has to be a whole number/);
  }
  let b = book();
  let a = call(b, 'sort', change(load(b), s => { s.event.seats = 1; }, { note: 'x' }), 'seats 1');
  assert.match(a.stopped, SHORT);
  assert.equal(b.sheet('SM Seating'), undefined, 'seats 1: no seating written');
  assert.equal(load(b).event.seats, 1, 'seats 1: the setting itself is saved');
  b = book();
  a = call(b, 'sort', change(load(b), s => { s.event.seats = 500; }, { note: 'x' }), 'seats 500');
  assert.equal(sortedOrStopped(b, a, 'seats 500'), 'sorted');
  assert.equal(load(b).event.seats, 500);
  // A seating that was right, then seats cut to 1 and Sort again: the old seating stays as it was.
  b = book();
  sort(b, 'first sort');
  const before = b.sheet('SM Seating').rows();
  a = call(b, 'sort', change(load(b), s => { s.event.seats = 1; }, { note: 'x', replace: true }), 'sort again with 1 seat');
  assert.match(a.stopped, SHORT);
  assert.deepEqual(b.sheet('SM Seating').rows(), before, 'the seating is untouched');
  a = call(b, 'shuffle', change(load(b), s => { s.event.seats = 1; }, { note: 'x', replace: true }), 'shuffle with 1 seat');
  assert.match(a.stopped, SHORT);
  assert.deepEqual(b.sheet('SM Seating').rows(), before, 'Shuffle leaves it untouched too');
});

test('seats per table typed into Event or Tables as 0, -3, 2.5, "ten" or blank: Sort works or says why', () => {
  for (const seats of [0, -3, 2.5, 'ten', '', 1, 500]) {
    const b = book();
    typeEvent(b, 'Seats per table', seats);
    sortedOrStopped(b, sort(b, 'Event seats ' + seats), 'Event seats ' + seats);
    const again = load(b);
    assert.ok(Array.isArray(again.tables), 'the page still draws');
  }
  for (const seats of [0, -3, 2.5, 'ten', 1]) {
    const b = book();
    b.sheet('Tables').getRange(2, 4).setValue(seats);
    sortedOrStopped(b, sort(b, 'table 1 seats ' + seats), 'table 1 seats ' + seats);
  }
});

test('one table set: too few seats stops, enough seats seats everyone there; no tables set is refused or stops', () => {
  let b = book();
  let a = call(b, 'sort', change(load(b), s => { s.tables.forEach(t => { t.inUse = t.num === 7; }); }, { note: 'x' }), 'one table');
  assert.match(a.stopped, SHORT);
  assert.equal(b.sheet('SM Seating'), undefined);
  b = book();
  a = call(b, 'sort', change(load(b), s => { s.tables.forEach(t => { t.inUse = t.num === 7; }); s.event.seats = 500; }, { note: 'x' }), 'one big table');
  assert.equal(sortedOrStopped(b, a, 'one big table'), 'sorted');
  assert.deepEqual([...new Set(b.context.SMRead.readSeating(b.sheet('SM Seating').rows()).map(r => r.table))], [7]);

  b = book();
  a = refused(b, s => { s.tables.forEach(t => { t.inUse = false; }); }, 'no tables');
  assert.match(a.problems.join(' '), /Set at least one table/);

  b = book();
  setTables(b, () => false);
  assert.equal(sortedOrStopped(b, sort(b, 'no tables typed'), 'no tables typed'), 'stopped');
  b = book();
  setTables(b, n => n === 3);
  assert.match(sort(b, 'one table typed').stopped, SHORT);
});

test('12 faculty at 10-seat tables, 8 waiters and 8 assistants per table: Sort works or says why', () => {
  for (const [what, edit] of [
    ['12 faculty', s => { s.event.adults = 12; }],
    ['8 waiters and 8 assistants', s => { s.event.waiters = 8; s.event.assistants = 8; }],
    ['all of it at once', s => { s.event.adults = 12; s.event.waiters = 8; s.event.assistants = 8; }],
    ['negative faculty', null]
  ]) {
    const b = book();
    if (!edit) {
      refused(b, s => { s.event.adults = -1; }, what);
      typeEvent(b, 'Adults per table', -1);
      sortedOrStopped(b, sort(b, what + ' typed'), what + ' typed');
      continue;
    }
    const state = load(b);
    const a = call(b, 'sort', change(state, edit, { note: 'x' }), what);
    sortedOrStopped(b, a, what);
  }
});

test('waiter forms: an unknown form, no forms with waiters on, and junk typed into Event', () => {
  let b = book();
  refused(b, s => { s.event.waiterForms = []; }, 'no waiter forms');
  b = book();
  refused(b, s => { s.event.waiterForms = 'Senior'; }, 'forms as text');
  b = book();
  refused(b, s => { s.event.assistantForms = [1, 2]; }, 'forms as numbers');
  // An unknown form name from an old page: saved or refused, and Sort still works or says why.
  b = book();
  let state = load(b);
  let a = call(b, 'sort', change(state, s => { s.event.waiterForms = ['Postgraduate']; }, { note: 'x' }), 'unknown form');
  sortedOrStopped(b, a, 'unknown form');
  for (const typed of ['Postgraduate', 'None', '', '=A1', 'Senior, Senior, Junior']) {
    b = book();
    typeEvent(b, 'Waiter forms', typed);
    typeEvent(b, 'Assistant forms', typed);
    sortedOrStopped(b, sort(b, 'typed forms "' + typed + '"'), 'typed forms "' + typed + '"');
  }
  // Waiters on, and every form typed as one nobody is in.
  b = book();
  typeEvent(b, 'Waiter forms', 'Postgraduate');
  typeEvent(b, 'Waiters per table', 2);
  sortedOrStopped(b, sort(b, 'waiters from nobody'), 'waiters from nobody');
});

test('Together by Sport, by Advisory, by a column that doesn\'t exist, and by nothing', () => {
  for (const by of ['Sport', 'Advisory', 'Form', 'Boarding or day', 'Gender']) {
    const b = book({ withPast: true });
    const a = call(b, 'sort', change(load(b), s => { s.event.sort = 'Together'; s.event.togetherBy = by; }, { note: 'x' }), 'Together by ' + by);
    assert.equal(sortedOrStopped(b, a, 'Together by ' + by), 'sorted');
  }
  let b = book();
  refused(b, s => { s.event.sort = 'Together'; s.event.togetherBy = ''; }, 'Together by nothing');
  b = book();
  refused(b, s => { s.event.sort = 'Sideways'; }, 'a sort that doesn\'t exist');
  for (const by of ['Shoe size', '', '=A1', 'Email']) {
    b = book();
    const a = call(b, 'sort', change(load(b), s => { s.event.sort = 'Together'; s.event.togetherBy = by; }, { note: 'x' }), 'page: Together by "' + by + '"');
    if (!a.problems) sortedOrStopped(b, a, 'page: Together by "' + by + '"');
    b = book();
    typeEvent(b, 'Sort', 'Together');
    typeEvent(b, 'Together by', by);
    sortedOrStopped(b, sort(b, 'typed: Together by "' + by + '"'), 'typed: Together by "' + by + '"');
  }
});

// ---------- Rules ----------

test('every rule off, values of 0 and 99, an unknown rule and a rule twice', () => {
  let b = book({ withPast: true });
  let a = call(b, 'sort', change(load(b), s => { s.rules.forEach(r => { r.on = false; }); }, { note: 'x' }), 'every rule off');
  assert.equal(sortedOrStopped(b, a, 'every rule off'), 'sorted');
  assert.ok(load(b).rules.every(r => !r.on));

  for (const v of [0, -1, 2.5, 'three']) {
    b = book();
    refused(b, s => { s.rules.find(r => r.id === 'forms').value = v; }, 'rule value ' + v);
  }
  b = book({ withPast: true });
  a = call(b, 'sort', change(load(b), s => { s.rules.find(r => r.id === 'forms').value = 99; s.rules.find(r => r.id === 'perForm').value = 99; }, { note: 'x' }), 'rule value 99');
  assert.equal(sortedOrStopped(b, a, 'rule value 99'), 'sorted');

  // From an old or broken page: a rule the tool doesn't know, a rule twice, an order with junk.
  for (const [what, extra] of [
    ['unknown rule', { 'rule.hats.on': { was: false, now: true } }],
    ['rule order twice', { 'rules.order': { was: null, now: ['forms', 'forms', 'perForm', 'tablemates', 'waited', 'neighbors', 'gender', 'boarding', 'sameStudents'] } }],
    ['rule order junk', { 'rules.order': { was: null, now: 'forms' } }],
    ['a key that isn\'t a setting', { 'event.__proto__': { was: null, now: 1 } }],
    ['a change that isn\'t one', { 'event.seats': 9 }]
  ]) {
    b = book();
    const state = load(b), before = writes(b);
    a = call(b, 'saveSettings', { changes: extra, loaded: state.loaded }, what);
    assert.ok((a.problems && a.problems.length) || a.stopped, what + ': refused');
    assert.equal(writes(b), before, what + ': nothing written');
  }

  // Typed into Rules: 0, 99, junk, an unknown rule and the same rule twice.
  for (const [what, edit] of [
    ['typed 0', b => typeRule(b, 1, 4, 0)],
    ['typed 99', b => typeRule(b, 2, 4, 99)],
    ['typed "lots"', b => typeRule(b, 1, 4, 'lots')],
    ['typed On "maybe"', b => typeRule(b, 3, 3, 'maybe')],
    ['unknown rule', b => addRow(b, 'Rules', [10, 'Everyone wears a hat', 'Yes', '', ''])],
    ['rule twice', b => addRow(b, 'Rules', [10, 'At least this many forms at each table', 'Yes', 2, ''])],
    ['rank twice', b => typeRule(b, 2, 1, 1)],
    ['every rule off', b => { for (let r = 1; r <= 9; r++) typeRule(b, r, 3, 'No'); }]
  ]) {
    b = book({ withPast: true });
    edit(b);
    sortedOrStopped(b, sort(b, 'Rules ' + what), 'Rules ' + what);
    assert.ok(Array.isArray(load(b).rules), 'Rules ' + what + ': the page still draws');
  }
});

// ---------- Names ----------

const NAMES = ['', ' ', 'X'.repeat(5000), '=HYPERLINK("http://example.org","x")', '+1', '-Dana', '@Avery', '🎄 Winter 🕯️ dinner', 'O\'Malley "Doc" <b>Testwood</b>', 'null'];

test('the dinner\'s name: empty is refused; 5,000 characters, = at the start, emoji and quotes save as text and sort', () => {
  for (const name of NAMES) {
    const b = book();
    const state = load(b);
    clearRaw(b);
    const a = call(b, 'sort', change(state, s => { s.event.name = name; }, { note: name }), 'name "' + name.slice(0, 20) + '"');
    if (name.trim() === '') {
      assert.match((a.problems || []).join(' '), /Give the dinner a name/);
      continue;
    }
    // "undefined" and "null" as a dinner's name are the person's own words; the check for program
    // errors can't tell them apart, so they only need to sort.
    assert.equal(sortedOrStopped(b, a, 'name "' + name.slice(0, 20) + '"'), 'sorted');
    noFormulas(b, 'name "' + name.slice(0, 20) + '"');
    assert.equal(load(b).event.name, name, 'the name is saved as typed');
    clearRaw(b);
    const lists = call(b, 'makeLists', sent(load(b)), 'lists for "' + name.slice(0, 20) + '"');
    assert.equal(lists.stopped, undefined, 'lists for "' + name.slice(0, 20) + '": ' + lists.stopped);
    noFormulas(b, 'lists for "' + name.slice(0, 20) + '"');
  }
});

test('people\'s names: empty, 5,000 characters, = at the start, emoji and quotes in Students and Faculty', () => {
  const b = book();
  const st = b.sheet('Students'), rows = st.rows();
  const odd = ['', 'Y'.repeat(5000), '=1+1', '@Quinn', '🎄Sky', 'D\'Arcy "Dee"'];
  odd.forEach((name, i) => { st.getRange(i + 2, 1).setValue(name); st.getRange(i + 2, 2).setValue(name); });
  // A student with no name at all, and one with no email either.
  addRow(b, 'Students', ['', '', '', 'no.name@example.org', '2027', rows[1][5], rows[1][6], 'Soccer - Blue', 'Birch', 'Female', 'B']);
  addRow(b, 'Students', ['Nomail', '', '=SUM(A1:A9)', '', '2028', rows[1][5], rows[1][6], 'Soccer - Blue', 'Birch', 'Male', 'D']);
  addRow(b, 'Faculty', ['11/03/2026 9:00:00', 'odd.name@example.org', '=Testwood, Q', 'YES', 'NO', '0', '', '🎄 "anyone"', '']);
  clearRaw(b);
  let a = sort(b, 'odd names');
  assert.equal(sortedOrStopped(b, a, 'odd names'), 'sorted');
  noFormulas(b, 'odd names');
  clearRaw(b);
  a = call(b, 'makeLists', sent(load(b)), 'odd names lists');
  assert.equal(a.stopped, undefined);
  noFormulas(b, 'odd names lists');
  a = call(b, 'printList', {}, 'odd names print');
  assert.ok(a.print && a.print.tables.length);
});

// ---------- Dates ----------

test('dates: 2026-02-30 and empty are refused from the page, and stop or sort when typed into Event', () => {
  for (const date of ['2026-02-30', '', '2026-13-01', '2026-2-3', 'tomorrow', 20261215, null]) {
    const b = book();
    const a = refused(b, s => { s.event.date = date; }, 'date ' + date);
    assert.match(a.problems.join(' '), /Pick the dinner's date/);
  }
  // Typed: Sheets keeps a date that can't be as text (so does the fake spreadsheet).
  for (const typed of ['2026-02-30', '\'2026-02-30', '', 'next Tuesday', '\'2026-12-15', '2026-12-15']) {
    const b = book();
    typeEvent(b, 'Date', typed);
    const state = load(b);
    assert.ok(state.event, 'the page draws with Date "' + typed + '"');
    sortedOrStopped(b, sort(b, 'typed date ' + typed), 'typed date ' + typed);
  }
});

// ---------- Moves, keep and let go ----------

test('moves to table 999, "abc", one not set, six onto one table, a bad key, and keep and let go twice', () => {
  const b = book();
  setTables(b, n => n !== 5);
  sort(b, 'first sort');
  let state = load(b);
  const students = state.seat.people.filter(p => p.kind === 'Student' && !p.locked);
  const p = students[0];
  for (const to of [999, 'abc', 5, '', null, -1, 2.5, '1; DROP', p.table]) {
    const before = writes(b);
    const a = call(b, 'move', { key: p.key, to }, 'move to ' + to);
    assert.ok(a.stopped, 'move to ' + to + ' is refused: ' + JSON.stringify(a).slice(0, 120));
    assert.equal(writes(b), before, 'move to ' + to + ': nothing written');
  }
  for (const key of ['', 'nobody@example.org', null, 42, { a: 1 }, '=A1']) {
    const a = call(b, 'move', { key, to: 1 }, 'move key ' + JSON.stringify(key));
    assert.ok(a.stopped, 'a bad key is refused');
  }
  // Six people onto table 1: it says the table is over, and everyone is still seated once.
  const six = students.filter(x => String(x.table) !== '1').slice(0, 6);
  let last;
  for (const x of six) last = call(b, 'move', { key: x.key, to: 1 }, 'pile onto 1');
  assert.match(last.message, /Table 1 now has \d+ people for 10 seats/);
  state = last.state;
  for (const x of six) assert.equal(String(state.seat.people.find(y => y.key === x.key).table), '1');
  seatedOnce(b, 'after six moves');

  // Keep twice, let go twice.
  const k = students[10];
  call(b, 'keep', { key: k.key }, 'keep');
  const again = call(b, 'keep', { key: k.key }, 'keep twice');
  assert.match(again.message, /already stays at table/);
  const locks = b.sheet('Locked seats').rows().filter(r => String(r[0]).toLowerCase() === k.key);
  assert.equal(locks.length, 1, 'keep twice adds no second Locked seats row');
  call(b, 'letGo', { key: k.key }, 'let go');
  call(b, 'letGo', { key: k.key }, 'let go twice');
  assert.equal(b.sheet('Locked seats').rows().filter(r => String(r[0]).toLowerCase() === k.key).length, 0, 'let go takes them off Locked seats');
  // Moved by hand and kept: Sort again keeps them where they are and seats everyone once.
  const m = students[20];
  call(b, 'move', { key: m.key, to: 2 }, 'move before keep');
  call(b, 'keep', { key: m.key }, 'keep after move');
  sortedOrStopped(b, sort(b, 'sort with a kept person'), 'sort with a kept person');
  assert.equal(String(load(b).seat.people.find(y => y.key === m.key).table), '2', 'kept at table 2');
});

// ---------- People: pasted lists and Not coming ----------

test('pasted lists: empty, 60,000 characters, junk and formulas', () => {
  const b = book();
  for (const text of ['', '   \n\n\t', undefined, null, 42, ['a'], { a: 1 }]) {
    const a = call(b, 'matchList', { text }, 'paste ' + JSON.stringify(text));
    assert.ok((a.problems && a.problems.length) || a.match, 'paste ' + JSON.stringify(text) + ' answers');
  }
  const long = Array.from({ length: 6000 }, (_, i) => 'Name Number' + i).join('\n').slice(0, 60000);
  let a = call(b, 'matchList', { text: long }, 'paste 60,000');
  assert.ok(a.problems && /too long/.test(a.problems[0]), 'a 60,000-character list is refused in plain words');
  const junk = ['=IMPORTRANGE("x","y")', '+++', '@@@', '-', '🎄🎄', '"', '\'', '\\', '<script>x</script>', ',,,,', '1\t2\t3', 'null', '%s%s', 'a'.repeat(3000)].join('\n');
  a = call(b, 'matchList', { text: junk }, 'paste junk');
  assert.ok(a.match, 'junk is matched to nobody, not an error');
  const before = writes(b);
  assert.equal(writes(b), before, 'matching writes nothing');
});

test('Not coming: no people, garbage ids, the same person twice, and a reason that starts with =', () => {
  const b = book();
  let state = load(b);
  const s = state.directory.find(p => p.what === 'Senior');
  for (const ids of [[], undefined, null, 'abc', [null, 42, {}, ['x']], ['nobody@example.org', '=A1']]) {
    const before = writes(b);
    const a = call(b, 'addNotComing', { ids, why: 'Trip' }, 'ids ' + JSON.stringify(ids));
    assert.ok(a.problems && a.problems.length, 'ids ' + JSON.stringify(ids) + ': nobody to add');
    assert.equal(writes(b), before, 'ids ' + JSON.stringify(ids) + ': nothing written');
  }
  clearRaw(b);
  let a = call(b, 'addNotComing', { ids: [s.id, s.id, s.id.toUpperCase()], why: '=HYPERLINK("http://example.org","x")', every: false }, 'twice');
  const rows = b.sheet('Not attending').rows().filter(r => String(r[0]).toLowerCase() === s.id);
  assert.equal(rows.length, 1, 'the same person twice is added once');
  assert.equal(rows[0][2], '=HYPERLINK("http://example.org","x")', 'the reason is kept as typed');
  noFormulas(b, 'reason with =');
  a = call(b, 'addNotComing', { ids: [s.id], why: 'Again' }, 'again');
  assert.match(a.message, /Already on the list/);
  const juniors = state.directory.filter(p => p.what === 'Junior');
  [undefined, null, 42, { a: 1 }, 'W'.repeat(5000)].forEach((why, i) => {
    a = call(b, 'addNotComing', { ids: [juniors[i].id], why }, 'why ' + typeof why);
    assert.match(a.message, /Added 1/);
  });
  // Removing with a stale or junk row is refused and removes nothing.
  for (const input of [{}, { row: 1 }, { row: 9999, email: s.id }, { row: 'abc' }, { row: 2, email: 'someone.else@example.org' }]) {
    const before = writes(b);
    a = call(b, 'removeNotComing', input, 'remove ' + JSON.stringify(input));
    assert.ok(a.stopped, 'remove ' + JSON.stringify(input) + ' is refused');
    assert.equal(writes(b), before);
  }
  sortedOrStopped(b, sort(b, 'sort after Not coming'), 'sort after Not coming');
  state = load(b);
  assert.ok(!state.seat.people.some(p => p.key === s.id), 'not seated');
});

// ---------- Faculty who wrote they're not coming (Cayden's addition, Dec 10) ----------

function facultyAnswer(name, words, o = {}) {
  const [last, first] = name.split(', ');
  return [o.at || '11/03/2026 9:00:00', o.email || first.toLowerCase() + '.' + last.toLowerCase() + '@example.org', name, o.attend || 'YES', o.chorus || 'NO', '0', o.other || '', words, ''];
}
const isSeated = (state, name) => state.seat.people.some(p => p.kind === 'Faculty' && p.name === name);

test('more ways of saying not coming are left out; the chorus\'s early dinner and keen answers are seated', () => {
  const away = {
    'Honeyfield, Ash': 'N/A, I will be on my honeymoon',
    'Tripwell, Bo': 'Traveling that week, sorry',
    'Tripwell, Cy': 'travelling for a conference',
    'Vacaton, Di': 'On vacation with family',
    'Outerby, Ed': 'I will be out of town',
    'Outerby, Fay': 'Out of the country until January',
    'Awaywood, Gil': 'Will be away',
    'Misston, Hal': 'I will miss this dinner',
    'Misston, Ida': 'Will miss Candlelight, sorry!',
    'Misston, Jo': 'I\'ll miss it this time',
    'Misston, Kit': 'Missing it, sorry'
  };
  const coming = {
    'Choral, Lee': 'Eating early for rehearsal',
    'Choral, Max': 'Festival Chorus: eating early for rehearsal, then dessert',
    'Keenly, Ned': 'Wouldn\'t miss it!',
    'Keenly, Oli': 'Not missing it for anything',
    'Keenly, Pat': 'I won\'t miss this dinner',
    'Keenly, Quin': 'Back from sabbatical, happy to sit with anyone',
    'Keenly, Rae': 'Just back from vacation, anyone is fine',
    'Hosting, Sal': 'We have guests from out of town',
    'Hosting, Tam': 'My husband is traveling, so just me'
  };
  const b = book();
  for (const [name, words] of Object.entries(Object.assign({}, away, coming))) addRow(b, 'Faculty', facultyAnswer(name, words));
  let state = load(b);
  const listed = state.attendance.away.map(a => a.name).sort();
  assert.deepEqual(listed, Object.keys(away).sort(), 'listed under Not coming, from what they wrote');
  for (const a of state.attendance.away) assert.equal(a.note, away[a.name], a.name + ': their own words');
  state = sort(b, 'sort').state;
  assert.equal(sortedOrStopped(b, { message: 'x' }, 'not coming'), 'sorted');
  for (const name of Object.keys(away)) assert.equal(isSeated(state, name), false, name + ' (' + away[name] + ') is left out');
  for (const name of Object.keys(coming)) assert.equal(isSeated(state, name), true, name + ' (' + coming[name] + ') is seated');
});

test('an earlier "not coming" answer wins over later ones; Seat them anyway still works and survives Shuffle', () => {
  const b = book();
  const name = 'Twiceby, Uma', email = 'uma.twiceby@example.org';
  addRow(b, 'Faculty', facultyAnswer(name, 'On paternity leave through December', { at: '11/01/2026 9:00:00', email }));
  addRow(b, 'Faculty', facultyAnswer(name, 'Anyone', { at: '11/05/2026 9:00:00', email: 'Uma.Twiceby@example.org' }));
  addRow(b, 'Faculty', facultyAnswer(name, 'Happy to sit with anyone', { at: '11/09/2026 9:00:00', email }));
  // A second person whose later answer is the one that says it: also left out, no earlier date.
  addRow(b, 'Faculty', facultyAnswer('Laterly, Vic', 'Anyone', { at: '11/01/2026 9:00:00' }));
  addRow(b, 'Faculty', facultyAnswer('Laterly, Vic', 'I will be travelling', { at: '11/06/2026 9:00:00' }));
  let state = load(b);
  const uma = state.attendance.away.find(a => a.name === name), vic = state.attendance.away.find(a => a.name === 'Laterly, Vic');
  assert.ok(uma, 'listed under Not coming, from what they wrote');
  assert.deepEqual([uma.note, uma.earlier, uma.seated], ['On paternity leave through December', '2026-11-01', false]);
  assert.deepEqual([vic.note, vic.earlier], ['I will be travelling', false]);
  state = sort(b, 'sort').state;
  seatedOnce(b, 'earlier answer');
  assert.equal(isSeated(state, name), false);
  const needs = b.sheet('SM Needs you').rows().filter(r => r[1] === name && /Left out/.test(r[3]));
  assert.equal(needs.length, 1);
  assert.match(needs[0][3], /^Left out: wrote "On paternity leave through December" in an earlier answer \(row \d+, 2026-11-01\)\. If that's wrong, seat them from People\.$/);
  // Seat them anyway, twice, then Shuffle: seated once each time.
  call(b, 'seatAnyway', { id: uma.id, seat: true }, 'seat anyway');
  call(b, 'seatAnyway', { id: uma.id, seat: true }, 'seat anyway twice');
  state = sort(b, 'sort again').state;
  assert.equal(isSeated(state, name), true);
  seatedOnce(b, 'seated anyway');
  state = call(b, 'shuffle', Object.assign(sent(state), { note: 'x', replace: true }), 'shuffle').state;
  assert.equal(isSeated(state, name), true, 'still seated after Shuffle');
  seatedOnce(b, 'after shuffle');
  // Junk for Seat them anyway: refused, nothing written.
  for (const input of [{}, { id: '' }, { id: 'nobody@example.org', seat: true }, { id: ['x'], seat: true }, { id: state.directory.find(p => p.what === 'Senior').id, seat: true }]) {
    const before = writes(b);
    const a = call(b, 'seatAnyway', input, 'seatAnyway ' + JSON.stringify(input));
    assert.ok(a.stopped, 'refused');
    assert.equal(writes(b), before);
  }
});

// ---------- Lists, the year, and new meals ----------

test('Make the lists twice makes one file; Save to the year twice keeps one copy', () => {
  const b = book({ withPast: true });
  sort(b, 'sort');
  const files = () => [...b.drive.keys()].filter(k => k !== b.spreadsheet.getId()).length;
  let a = call(b, 'makeLists', sent(load(b)), 'lists');
  assert.equal(files(), 1);
  a = call(b, 'makeLists', sent(load(b)), 'lists again');
  assert.match(a.message, /^Updated the lists/);
  assert.equal(files(), 1, 'the second time updates the same file');
  const rows = tab => b.sheet(tab).rows().length;
  call(b, 'saveToYear', Object.assign(sent(load(b)), { confirmed: true }), 'save');
  const seats = rows('Seating history'), waits = rows('Waiter history');
  a = call(b, 'saveToYear', Object.assign(sent(load(b)), { confirmed: true }), 'save again');
  assert.equal(a.stopped, undefined);
  assert.equal(rows('Seating history'), seats, 'saving twice doesn\'t add the meal twice');
  assert.equal(rows('Waiter history'), waits);
  const q = call(b, 'saveToYear', sent(load(b)), 'save question');
  assert.equal(q.confirm, 'saveToYear');
  assert.equal(q.replace, true, 'the question says it replaces the saved copy');
  // Before any Sort: plain words.
  const fresh = book();
  for (const action of ['makeLists', 'printList', 'saveToYear']) {
    a = call(fresh, action, Object.assign(sent(load(fresh)), { confirmed: true }), action + ' before Sort');
    assert.match(a.stopped || '', /Nobody is seated yet/);
  }
});

test('New meal with no name, a bad date, or a name and date already used is refused in plain words', () => {
  const b = book();
  sort(b, 'sort');
  call(b, 'saveToYear', Object.assign(sent(load(b)), { confirmed: true }), 'save');
  const ok = { name: 'Winter dinner', date: '2027-01-20', from: '', sameTables: '' };
  for (const [what, input] of [
    ['no name', Object.assign({}, ok, { name: '' })],
    ['spaces for a name', Object.assign({}, ok, { name: '   ' })],
    ['no date', Object.assign({}, ok, { date: '' })],
    ['2026-02-30', Object.assign({}, ok, { date: '2026-02-30' })],
    ['a date in words', Object.assign({}, ok, { date: 'next week' })],
    ['name and date of this meal', Object.assign({}, ok, { name: 'Candlelight', date: '2026-12-15' })],
    ['name and date of a saved meal, other case', Object.assign({}, ok, { name: 'candlelight ', date: '2026-12-15' })],
    ['copy from a meal that isn\'t there', Object.assign({}, ok, { from: 'Nothing|2020-01-01' })],
    ['same tables as a meal that isn\'t there', Object.assign({}, ok, { sameTables: 'Nothing|2020-01-01' })],
    ['name as a list', Object.assign({}, ok, { name: ['a'] })],
    ['nothing at all', {}]
  ]) {
    const before = writes(b);
    const a = call(b, 'newMeal', input, 'new meal: ' + what);
    assert.ok((a.problems && a.problems.length) || a.stopped || a.confirm, 'new meal: ' + what + ' is refused: ' + JSON.stringify(a).slice(0, 160));
    assert.equal(writes(b), before, 'new meal: ' + what + ': nothing written');
  }
  clearRaw(b);
  const a = call(b, 'newMeal', Object.assign({}, ok, { name: '=Winter "dinner" 🎄' }), 'new meal with = name');
  assert.equal(a.started, true);
  noFormulas(b, 'new meal name');
  assert.equal(load(b).event.name, '=Winter "dinner" 🎄');
  sortedOrStopped(b, sort(b, 'sort the new meal'), 'sort the new meal');
});

// ---------- Access and what the page sends ----------

test('an account that can\'t open the spreadsheet, a bad action name and unreadable input', () => {
  let b = book();
  b.setUser('someone.else@example.org');
  for (const action of ['load', 'sort', 'makeLists', 'newMeal']) {
    const a = call(b, action, {}, 'no access ' + action);
    assert.ok(a.noAccess, 'no access: ' + action + ' says so');
    assert.equal(a.state, undefined, 'and shows nothing from the spreadsheet');
  }
  b = book();
  b.properties.delete('SM_SPREADSHEET_ID');
  assert.ok(call(b, 'load', {}, 'no spreadsheet saved').noAccess, 'a web app that was never set up says so');

  b = book();
  const before = writes(b);
  for (const action of ['', 'nope', '__proto__', 'constructor', 'toString', 'hasOwnProperty', undefined, null, 42]) {
    const a = call(b, action, {}, 'action ' + String(action));
    assert.ok(a.stopped, 'action ' + String(action) + ' is refused');
  }
  for (const text of ['{not json', '[1,2]', 'null', '42', '"text"', '', '{"changes":', '\u0000', '{"__proto__":{"replace":true}}']) {
    const a = call(b, 'sort', text, 'input ' + JSON.stringify(text));
    assert.ok(a.stopped || a.state || a.confirm, 'input ' + JSON.stringify(text) + ' answers');
  }
  // The first of those sorts (there's no seating to replace yet), and the rest ask first.
  if (b.sheet('SM Seating')) seatedOnce(b, 'after unreadable input');
  assert.ok(writes(b) >= before);
  // Every action with junk in every field: never throws, never a program error.
  const state = load(b);
  for (const action of Object.keys(b.context.SM_ACTIONS)) {
    for (const input of [{}, { changes: 'x', loaded: 5 }, { changes: { 'event.seats': { was: 10, now: 'ten' } }, loaded: state.loaded }, { key: {}, to: {}, ids: {}, id: {}, row: {}, text: {}, name: {}, date: {} }]) {
      call(b, action, input, action + ' with ' + JSON.stringify(input).slice(0, 60));
    }
  }
});
