'use strict';
// Task 2, the People screen: matching a pasted list to students and faculty, Not coming to this
// meal or every meal (the Meal column in Not attending), and what the People screen shows. Runs
// the paste file in the fake spreadsheet on practice data. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');

function practice() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  return b;
}
// Adds a row at the bottom of a tab, the way a person types one in.
function addRow(b, tab, row) {
  const s = b.sheet(tab);
  s.getRange(s.getLastRow() + 1, 1, 1, row.length).setValues([row]);
}
function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
// A Students row by its shown name ("Cricket Demobrook" is legal name Gray, nickname Cricket).
function studentRow(b, first, last) {
  const rows = b.sheet('Students').rows(), h = rows[0];
  return rows.find(r => (r[h.indexOf('Nickname')] || r[h.indexOf('FirstName')]) === first && r[h.indexOf('LastName')] === last);
}

test('a pasted list matches nicknames, swapped names and emails, and says which names match two people or nobody', () => {
  const b = practice();
  // A second student with exactly the same name as one already there, so that name matches two.
  const twin = studentRow(b, 'Finley', 'Demoford').slice(), h = b.sheet('Students').rows()[0];
  twin[h.indexOf('Email')] = 'finley.demoford.2@example.org';
  addRow(b, 'Students', twin);

  const pasted = [
    'Cricket Demobrook',          // the nickname
    'Demobrook, Gray',            // the legal name, last name first
    'Scout Demoford \'28',        // a nickname with a class year after it
    'Finley Demoford',            // two students have this name
    'Zephyr Nobodyhere',          // nobody
    '',
    'ellis.fillshaw@example.org'  // a faculty member, by email
  ].join('\n');
  const r = b.api('matchList', { text: pasted });
  assert.equal(r.stopped, undefined, r.stopped);
  const m = r.match;
  assert.deepEqual(m.matched.map(x => [x.typed, x.person.name]), [
    ['Cricket Demobrook', 'Cricket Demobrook'],
    ['Scout Demoford \'28', 'Scout Demoford'],
    ['ellis.fillshaw@example.org', 'Ellis Fillshaw']
  ], 'the legal name, last name first, is the same person as the nickname, so it is matched once');
  assert.equal(m.matched[2].person.what, 'Faculty');
  assert.equal(m.ambiguous.length, 1);
  assert.equal(m.ambiguous[0].typed, 'Finley Demoford');
  assert.deepEqual(m.ambiguous[0].choices.map(c => c.email).sort(), ['finley.demoford.2@example.org', 'finley.demoford@example.org']);
  assert.equal(m.notFound.length, 1);
  assert.equal(m.notFound[0].typed, 'Zephyr Nobodyhere');
  assert.ok(m.notFound[0].closest.length > 0, 'the nearest names are offered');
  assert.equal(b.sheet('Not attending').rows().length, 26, 'matching writes nothing');
});

test('a list pasted from a spreadsheet, with tabs and bullets, is read one person per line', () => {
  const b = practice();
  const r = b.api('matchList', { text: 'Cricket\tDemobrook\n• Scout Demoford\n1. Ellis Fillshaw\nDemoford, Scout, Demobrook, Cricket' });
  assert.deepEqual(r.match.matched.map(x => x.person.name), ['Cricket Demobrook', 'Scout Demoford', 'Ellis Fillshaw']);
  assert.equal(r.match.notFound.length, 4, 'a line of names with commas is split at each comma, and half-names find nobody');
});

test('adding people to Not coming for this meal writes Meal, and they are no longer seated', () => {
  const b = practice();
  let s = b.api('load').state;
  const before = s.people.students;
  const ids = ['cricket', 'scout'].map(n => s.directory.find(p => p.name.toLowerCase().startsWith(n + ' demo')).id);
  const r = b.api('addNotComing', { ids, why: 'Festival Chorus, eats early', every: false, settings: settingsOf(s) });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.match(r.message, /^Added 2 to Not coming for /);
  const rows = b.sheet('Not attending').rows();
  assert.deepEqual(rows[0], ['Email', 'Name', 'Why', 'Meal'], 'the tab gets a Meal header');
  assert.deepEqual(rows.slice(-2).map(x => x[3]), [s.event.name, s.event.name]);
  assert.equal(r.state.people.students, before - 2);
  const list = r.state.attendance.notComing;
  assert.equal(list.filter(x => !x.every).length, 2, 'two for this meal');
  assert.equal(list.filter(x => x.every).length, 25, 'and the older rows count as every meal');

  const again = b.api('addNotComing', { ids: ids.slice(0, 1), why: 'twice', every: false });
  assert.equal(again.message, 'Already on the list.');
  assert.equal(b.sheet('Not attending').rows().length, rows.length);
});

test('a Not attending row for another meal doesn\'t apply, and a blank Meal applies to every meal', () => {
  const b = practice();
  const before = b.api('load').state.people.students;
  const one = studentRow(b, 'Cricket', 'Demobrook'), two = studentRow(b, 'Scout', 'Demoford'), e = b.sheet('Students').rows()[0].indexOf('Email');
  b.sheet('Not attending').getRange(1, 4).setValue('Meal');
  addRow(b, 'Not attending', [one[e], 'Cricket Demobrook', 'Away for Millbrook Day', 'Millbrook Day']);
  let s = b.api('load').state;
  assert.equal(s.people.students, before, 'a row for another meal leaves them coming');
  assert.ok(!s.attendance.notComing.some(r => r.email === one[e]), 'and it isn\'t listed for this meal');
  addRow(b, 'Not attending', [two[e], 'Scout Demoford', 'On leave this term', '']);
  s = b.api('load').state;
  assert.equal(s.people.students, before - 1, 'a blank Meal means every meal');
  assert.equal(s.attendance.notComing.find(r => r.email === two[e]).every, true);
  addRow(b, 'Not attending', [one[e], 'Cricket Demobrook', 'Same meal, typed in lower case', s.event.name.toLowerCase()]);
  assert.equal(b.api('load').state.people.students, before - 2, 'the meal\'s name matches ignoring case');
});

test('every meal adds a row with a blank Meal, and removing a row checks it is still the same row', () => {
  const b = practice();
  let s = b.api('load').state;
  const id = s.directory.find(p => p.name === 'Ellis Fillshaw').id;
  let r = b.api('addNotComing', { ids: [id], why: 'On sabbatical', every: true });
  assert.match(r.message, /for every meal\.$/);
  const row = r.state.attendance.notComing.find(x => x.id === id);
  assert.equal(row.every, true);
  assert.equal(b.sheet('Not attending').rows().at(-1)[3] || '', '');

  r = b.api('removeNotComing', { row: row.row, email: 'someone.else@example.org', name: 'Someone Else' });
  assert.match(r.stopped, /changed since this page was drawn/);
  r = b.api('removeNotComing', { row: row.row, email: row.email, name: row.name });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.ok(!r.state.attendance.notComing.some(x => x.id === id));
  assert.equal(b.sheet('Not attending').rows().length, 26, 'only that row went');
});

test('the People screen counts who is coming and who is set aside, and lists the faculty answers', () => {
  const b = practice();
  const a = b.api('load').state.attendance;
  assert.equal(a.coming.students, 325);
  assert.equal(Object.values(a.coming.byForm).reduce((x, y) => x + y, 0), 325);
  assert.equal(a.setAside.notComing, 25);
  assert.ok(a.setAside.chorus > 0, 'Festival Chorus faculty are set aside at Candlelight');
  assert.ok(a.faculty.answered > 0 && /^\d{4}-\d{2}-\d{2}$/.test(a.faculty.newest));
  assert.ok(Array.isArray(a.faculty.noAnswer));
  assert.ok(a.faculty.families.some(f => f.spouse) && a.faculty.families.some(f => f.guests > 0));
  assert.ok(a.faculty.items.length > 0 && a.faculty.items.every(i => i.fix === 'faculty' || i.fix === 'notComing'));
});

test('only Not attending and Locked seats can be written by the People helpers', () => {
  const b = practice();
  assert.throws(() => b.context.addPeopleRows_('Students', { addMeal: false, header: ['x'], rows: [['x']] }), /only adds to Not attending and Locked seats/);
  assert.throws(() => b.context.removePeopleRows_('Faculty', [2]), /only removes from Not attending and Locked seats/);
});
