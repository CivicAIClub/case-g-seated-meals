'use strict';
// Task 3 of the web dashboard: the lists file, SM Meals, saving a meal to the year, starting the
// next meal (from a past meal's settings, or with the same tables), and the year view. These run
// the paste file in the fake spreadsheet as the web app does. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { loadCore, plain } = require('./helpers/core.cjs');

const KEY = 'SM_SPREADSHEET_ID';
const core = loadCore();
const { SMMeals, SMLists, SMOutput } = core;

let practice = null;
// Practice data made through the menu once, then copied into each new web app.
function practiceTabs() {
  if (!practice) {
    const b = loadBundle();
    b.context.SM_makePracticeData();
    practice = JSON.stringify(Object.fromEntries([...b.sheets].map(([name, sheet]) => [name, sheet.data])));
  }
  return JSON.parse(practice);
}
function webApp(o = {}) {
  return loadBundle(practiceTabs(), Object.assign({ web: true, properties: { [KEY]: 'practice-book-1' } }, o));
}
function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
function ok(r) { assert.equal(r.stopped, undefined, r.stopped); assert.equal(r.problems, undefined, JSON.stringify(r.problems)); return r; }
function sort(b, o = {}) {
  const state = b.api('load').state;
  return ok(b.api('sort', Object.assign({ settings: settingsOf(state), replace: true }, o)));
}
function saveToYear(b) { return ok(b.api('saveToYear', { confirmed: true })); }
// SM Seating as { email: { table, role } } for students and faculty.
function seating(b) {
  const out = {};
  b.sheet('SM Seating').rows().slice(2).forEach(r => { if (r[5] && (r[2] === 'Student' || r[2] === 'Faculty')) out[String(r[5]).toLowerCase()] = { table: r[0], role: r[4], kind: r[2] }; });
  return out;
}
function mealsTab(b) { return plain(SMMeals.read(b.sheet('SM Meals').rows())); }
function created(b) { return [...b.drive.keys()].filter(k => k.startsWith('created-book-')); }

// ---------- The lists file ----------

test('the lists file has only the four lists, each with only its shared tab\'s columns, ready to print', () => {
  const b = webApp();
  sort(b);
  const r = ok(b.api('makeLists', {}));
  assert.match(r.message, /^Made the lists: Candlelight 2026 Seating\.$/);
  const file = b.drive.get(r.lists.id);
  assert.equal(file.getName(), 'Candlelight 2026 Seating');
  assert.deepEqual(file.getSheets().map(s => s.getName()), ['By first name', 'By form', 'By table', 'Faculty'], 'the empty default tab is gone, nothing else is there');
  const shared = SMOutput.SHARED_HEADERS;
  for (const [tab, from] of SMLists.FROM) {
    const s = file.getSheetByName(tab), rows = s.rows();
    assert.deepEqual(plain(rows[0]), plain(shared[from]), tab + ' has the shared columns');
    assert.ok(rows.every(row => row.length === shared[from].length), tab + ' has no other columns');
    assert.deepEqual(rows, b.sheet(from).rows(), tab + ' matches ' + from);
    assert.equal(s.getFrozenRows(), 1);
    assert.ok(s.isBold(1), tab + ' header is bold');
    assert.equal(s.bandings.length, 1, tab + ' has light banding');
    assert.equal(s.getColumnWidth(1), SMLists.WIDTHS[tab][0]);
    // Pomfret's look: a crimson header with white bold words, white and paper bands.
    for (let col = 1; col <= shared[from].length; col++) {
      assert.equal(s.format.get('1,' + col + ':background'), '#aa182c', tab + ' header is crimson');
      assert.equal(s.format.get('1,' + col + ':color'), '#ffffff', tab + ' header words are white');
      assert.ok(s.isBold(1, col), tab + ' header is bold');
    }
    assert.deepEqual(s.bandings[0].colors, { header: '#aa182c', first: '#ffffff', second: '#f3f2ee' }, tab + ' bands are white and paper');
    const tableCol = shared[from].indexOf('Table') + 1;
    if (tableCol) assert.ok(rows.slice(1).every((row, i) => s.isBold(i + 2, tableCol)), tab + ' table numbers are bold');
  }
  assert.ok(file.getSheetByName('By table').isBold(2), 'each table\'s row is bold');
  // Nothing private: no email anywhere in the file.
  const all = JSON.stringify(file.getSheets().map(s => s.rows()));
  assert.ok(!/@example\.org/.test(all), 'no emails in the lists file');
  assert.equal(file.editors.join(), 'tester@example.org', 'shared with nobody');
});

test('making the lists twice updates the same file and never makes a second one', () => {
  const b = webApp();
  sort(b);
  const first = ok(b.api('makeLists', {}));
  assert.equal(first.lists.created, true);
  b.drive.get(first.lists.id).getSheetByName('Faculty').getRange(1, 1).setValue('Edited by hand');
  sort(b); // Sort again
  const second = ok(b.api('makeLists', {}));
  assert.match(second.message, /^Updated the lists: Candlelight 2026 Seating\.$/);
  assert.equal(second.lists.id, first.lists.id, 'the same file, so a link already sent keeps working');
  assert.equal(second.lists.created, false);
  assert.deepEqual(created(b), [first.lists.id], 'one lists file');
  const file = b.drive.get(first.lists.id);
  assert.equal(file.getSheetByName('Faculty').rows()[0][0], 'Name', 'updated from the seating');
  assert.deepEqual(file.getSheetByName('By table').rows(), b.sheet('SM By table').rows(), 'the new seating');
  assert.equal(file.getSheetByName('By table').bandings.length, 1, 'banding is replaced, not stacked');
  assert.equal(file.getSheets().length, 4);
});

test('the lists follow hand moves in SM Seating, and the page is told when the seating changed after them', () => {
  const b = webApp();
  sort(b);
  let r = ok(b.api('makeLists', {}));
  assert.equal(r.state.meal.stale, false);
  assert.equal(r.state.meal.listsUrl, b.drive.get(r.lists.id).getUrl(), 'the phone view reads this link');
  // A hand move: the first student on SM Seating goes to another table.
  const s = b.sheet('SM Seating'), rows = s.rows(), i = rows.findIndex((row, n) => n > 1 && row[2] === 'Student');
  const moved = rows[i][1], to = rows[i][0] === 1 ? 2 : 1;
  s.getRange(i + 1, 1).setValue(to);
  r = b.api('load');
  assert.equal(r.state.meal.stale, true, '"The seating changed after these lists were made"');
  r = ok(b.api('makeLists', {}));
  assert.equal(r.state.meal.stale, false);
  const block = ok(b.api('printList')).print.tables.find(t => t.table === 'Table ' + to);
  assert.ok(block.people.some(p => p[0] === moved), 'the moved student is at their new table');
  const byTable = b.drive.get(r.lists.id).getSheetByName('By table').rows();
  const at = byTable.findIndex(row => row[0] === 'Table ' + to), next = byTable.findIndex((row, n) => n > at && /^Table /.test(row[0]));
  assert.ok(byTable.slice(at, next).some(row => row[0] === moved), 'and so is the lists file');
});

test('another person whose account can\'t open the earlier lists file gets a new one, and is told to share it again', () => {
  const b = webApp();
  sort(b);
  const first = ok(b.api('makeLists', {}));
  b.drive.get(first.lists.id).editors = ['someone.else@example.org'];
  const second = ok(b.api('makeLists', {}));
  assert.notEqual(second.lists.id, first.lists.id);
  assert.match(second.message, /couldn't be opened with this account, so this is a new file\. Share it again\.$/);
  assert.equal(mealsTab(b)[0].listsId, second.lists.id, 'SM Meals points at the new file');
});

test('the lists writer refuses any tab but the four lists, and SM Meals\' writer refuses other columns', () => {
  const b = webApp();
  sort(b);
  const lists = b.context.SMLists.tabs(b.context.smCurrentLists_(b.context.smReadTabs_()).out);
  lists['Students'] = { rows: [['Email']], bold: [1], widths: [100] };
  assert.throws(() => b.context.writeListsFile_('', 'Test', lists), /only writes the four shared lists.*not "Students"/);
  delete lists['Students'];
  lists['By first name'].rows = [['First', 'Last', 'Form', 'Table', 'Role', 'Email']].concat(lists['By first name'].rows.slice(1));
  assert.throws(() => b.context.writeListsFile_('', 'Test', lists), /By first name list has the columns First, Last, Form, Table, Role, Email/);
  assert.deepEqual(created(b), [], 'nothing was made');
  assert.throws(() => b.context.writeMealsTab_([['Name', 'Email']]), /only writes SM Meals/);
});

// ---------- SM Meals and saving to the year ----------

test('a meal moves through Planning, Lists made and Saved, in SM Meals and on the page', () => {
  const b = webApp();
  let r = b.api('load');
  assert.equal(r.state.meal.status, 'Planning');
  assert.equal(r.state.meal.name, 'Candlelight');
  assert.equal(b.sheet('SM Meals'), undefined, 'nothing is written just by looking');
  sort(b);
  r = ok(b.api('makeLists', {}));
  assert.equal(r.state.meal.status, 'Lists made');
  assert.equal(r.state.meal.listsName, 'Candlelight 2026 Seating');
  assert.equal(r.state.meal.listsBy, 'tester@example.org');
  let rows = mealsTab(b);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].name, rows[0].date, rows[0].status, rows[0].now, rows[0].listsBy], ['Candlelight', '2026-12-15', 'Lists made', true, 'tester@example.org']);
  assert.equal(rows[0].settings.event.sort, 'Mixed', 'with a snapshot of its settings');
  assert.deepEqual(plain(b.sheet('SM Meals').rows()[0]), plain(SMMeals.HEADERS));

  r = ok(b.api('saveToYear', {}));
  assert.equal(r.confirm, 'saveToYear', 'it asks first');
  assert.equal(b.sheet('Seating history').rows().some(row => row[0] === 'Candlelight'), false, 'nothing saved yet');
  r = saveToYear(b);
  assert.match(r.message, /^Saved Candlelight to the year: \d+ seats and \d+ waiters and assistants\./);
  assert.equal(r.state.meal.status, 'Saved');
  rows = mealsTab(b);
  assert.equal(rows[0].status, 'Saved');
  assert.equal(rows[0].saved, '2026-12-01 09:00');
  assert.ok(b.sheet('Seating history').rows().some(row => row[0] === 'Candlelight' && core.SMRead.dateKey(row[1]) === '2026-12-15'));
  // Making the lists again after saving keeps the meal Saved.
  r = ok(b.api('makeLists', {}));
  assert.equal(r.state.meal.status, 'Saved');
});

test('saving before the meal\'s date warns, and saving again offers to replace the earlier rows', () => {
  const b = webApp();
  sort(b);
  let r = ok(b.api('saveToYear', {}));
  assert.deepEqual([r.confirm, r.early, r.replace, r.today], ['saveToYear', true, false, '2026-12-01'], 'Candlelight is Dec 15; the fake clock says Dec 1');
  saveToYear(b);
  r = ok(b.api('saveToYear', {}));
  assert.equal(r.replace, true);
  const count = () => b.sheet('Seating history').rows().filter(row => row[0] === 'Candlelight').length;
  const before = count();
  saveToYear(b);
  assert.equal(count(), before, 'replaced, not added twice');

  // A meal whose date has passed: no warning.
  const c = webApp();
  const state = c.api('load').state, s = settingsOf(state);
  s.event.date = '2026-11-20';
  ok(c.api('sort', { settings: s }));
  assert.equal(ok(c.api('saveToYear', {})).early, false);
});

test('saving from the menu (Save this event to history) shows the meal as saved too', () => {
  const b = webApp();
  sort(b);
  b.options.web = false;
  b.ui.answers.push('YES');
  b.context.SM_saveToHistory();
  b.options.web = true;
  assert.equal(b.api('load').state.meal.status, 'Saved');
});

// ---------- New meal ----------

test('a new meal started from a past meal gets that meal\'s settings back; from the defaults gets the usual ones', () => {
  const b = webApp();
  let state = b.api('load').state, s = settingsOf(state);
  s.event.sort = 'Together'; s.event.togetherBy = 'Advisory'; s.event.seats = 9; s.event.waiters = 2;
  s.event.waiterForms = ['Junior', 'Sophomore'];
  s.rules = s.rules.slice().reverse(); s.rules[0].on = false;
  s.tables.find(t => t.num === 47).inUse = true; s.tables.find(t => t.num === 3).inUse = false;
  ok(b.api('saveSettings', { settings: s }));
  sort(b);
  saveToYear(b);
  const candlelight = settingsOf(b.api('load').state);

  let r = ok(b.api('newMeal', { name: 'Winter advisory dinner', date: '2027-01-26', from: '' }));
  assert.match(r.message, /^Started Winter advisory dinner\./);
  state = r.state;
  assert.equal(state.event.name, 'Winter advisory dinner');
  assert.equal(state.event.date, '2027-01-26');
  assert.equal(state.event.sort, 'Mixed', 'the usual defaults');
  assert.equal(state.event.seats, 10);
  assert.equal(state.last, null, 'the last meal\'s seating is gone from the main spreadsheet');
  for (const tab of SMOutput.TAB_ORDER) assert.equal(b.sheet(tab), undefined, tab + ' removed');
  assert.equal(state.meal.status, 'Planning');
  assert.deepEqual(state.meal.rulesOff, [], 'no rules are turned off for a meal that doesn\'t keep tables');
  assert.deepEqual(state.meals.map(m => [m.name, m.status, !!m.current]).filter(m => m[0] !== 'Practice dinner A'), [['Winter advisory dinner', 'Planning', true], ['Candlelight', 'Saved', false]]);

  r = ok(b.api('newMeal', { name: 'Candlelight again', date: '2027-02-09', from: SMMeals.id('Candlelight', '2026-12-15') }));
  const again = settingsOf(r.state);
  assert.deepEqual(again.event, Object.assign({}, candlelight.event, { name: 'Candlelight again', date: '2027-02-09' }));
  assert.deepEqual(again.rules, candlelight.rules);
  assert.deepEqual(again.tables, candlelight.tables);
  const rows = mealsTab(b);
  assert.deepEqual(rows.map(m => [m.name, m.status, m.now]), [['Candlelight', 'Saved', false], ['Winter advisory dinner', 'Planning', false], ['Candlelight again', 'Planning', true]]);
});

test('a new meal asks about a seating that isn\'t saved to the year: save it first, or leave it out', () => {
  const b = webApp();
  sort(b);
  let r = ok(b.api('newMeal', { name: 'Lunch', date: '2027-01-05', from: '' }));
  assert.deepEqual([r.confirm, r.name], ['unsaved', 'Candlelight']);
  assert.equal(b.api('load').state.event.name, 'Candlelight', 'nothing changed');
  r = ok(b.api('newMeal', { name: 'Lunch', date: '2027-01-05', from: '', saveFirst: true }));
  assert.ok(b.sheet('Seating history').rows().some(row => row[0] === 'Candlelight'), 'saved first');
  assert.equal(r.state.meals.find(m => m.name === 'Candlelight').status, 'Saved');

  const c = webApp();
  sort(c);
  r = ok(c.api('newMeal', { name: 'Lunch', date: '2027-01-05', from: '', dropCurrent: true }));
  assert.ok(!c.sheet('Seating history').rows().some(row => row[0] === 'Candlelight'), 'left out of the year');
  assert.equal(r.state.meals.find(m => m.name === 'Candlelight').status, 'Planning');
  assert.equal(r.state.meal.name, 'Lunch');
});

test('New meal refuses what can\'t work, in plain words', () => {
  const b = webApp();
  sort(b);
  saveToYear(b);
  assert.deepEqual(b.api('newMeal', { name: '', date: 'soon' }).problems, ['Give the new meal a name.', 'Pick the new meal\'s date.']);
  assert.deepEqual(b.api('newMeal', { name: 'Candlelight', date: '2026-12-15' }).problems, ['Candlelight on 2026-12-15 is already saved to the year. Pick another name or date.', 'Candlelight on 2026-12-15 is the meal in progress. Give the new meal its own name or date.']);
  assert.deepEqual(b.api('newMeal', { name: 'Lunch', date: '2027-01-05', sameTables: 'nothing|2027-01-01' }).problems, ['"Same tables as" needs a meal saved to the year. Save it first, or pick another.']);
});

test('"Same tables as" keeps everyone\'s table from that meal and picks the waiters again', () => {
  const b = webApp();
  sort(b);
  saveToYear(b);
  const first = seating(b);
  let r = ok(b.api('newMeal', { name: 'Lunch rotation 1', date: '2027-01-05', from: SMMeals.id('Candlelight', '2026-12-15'), sameTables: SMMeals.id('Candlelight', '2026-12-15') }));
  assert.match(r.message, /Everyone coming keeps their table from Candlelight; Sort picks the waiters again\./);
  assert.deepEqual(r.state.meal.sameTables, { name: 'Candlelight', date: '2026-12-15' });
  assert.deepEqual(r.state.meal.rulesOff, ['tablemates', 'sameStudents', 'sameFaculty'], 'Set up shows these rules as off for this meal');
  r = sort(b);
  const second = seating(b);
  const both = Object.keys(second).filter(e => first[e]);
  assert.ok(both.length > 350, 'nearly everyone was at both');
  assert.deepEqual(both.filter(e => String(second[e].table) !== String(first[e].table)), [], 'everyone keeps their table');
  const waitedFirst = Object.keys(first).filter(e => first[e].role), waitedNow = Object.keys(second).filter(e => second[e].role);
  assert.ok(waitedNow.length >= 80, 'every table has its waiters');
  assert.ok(waitedNow.filter(e => waitedFirst.includes(e)).length < waitedNow.length / 4, 'mostly new waiters: last meal\'s waiters had their turn');
  const check = b.sheet('SM Check').rows();
  assert.equal(check.find(row => row[0] === 'Locked seats are honored')[1], 'Pass');
  assert.ok(!check.some(row => /tablemate|same table number/i.test(row[0]) && /^(Fail|Warning)$/.test(row[1])), 'the rules against repeat tables are off for this meal');
  assert.deepEqual(b.sheet('Locked seats').rows().length <= 1, true, 'Locked seats is not changed');
  // Check again keeps the same rules off.
  r = ok(b.api('checkAgain', { settings: settingsOf(r.state) }));
  assert.match(r.message, /^Checked: 0 failures/);
});

test('a new meal not named Candlelight seats the Festival Chorus faculty; one named Candlelight keeps what it copies', () => {
  const b = webApp();
  assert.equal(b.api('load').state.event.seatChorus, false, 'Candlelight leaves the chorus out');
  sort(b);
  saveToYear(b);
  const candlelight = SMMeals.id('Candlelight', '2026-12-15');
  let r = ok(b.api('newMeal', { name: 'Winter advisory dinner', date: '2027-01-26', from: candlelight }));
  assert.match(r.message, /^Started Winter advisory dinner\. Festival Chorus faculty are seated: they eat early only at Candlelight\.$/);
  assert.equal(r.state.event.seatChorus, true);
  r = ok(b.api('newMeal', { name: 'Sit-down lunch', date: '2027-02-02', from: '' }));
  assert.equal(r.state.event.seatChorus, true, 'from the usual settings too');
  r = ok(b.api('newMeal', { name: 'Candlelight 2027', date: '2027-12-14', from: candlelight }));
  assert.equal(r.state.event.seatChorus, false, 'Candlelight again leaves them out');
  assert.doesNotMatch(r.message, /Chorus/);
  assert.equal(SMMeals.isCandlelight('Candle light dinner'), true);
  assert.equal(SMMeals.isCandlelight('Winter advisory dinner'), false);
});

test('the year view names the meal a same-tables lunch copied', () => {
  const b = webApp();
  sort(b);
  saveToYear(b);
  const id = SMMeals.id('Candlelight', '2026-12-15');
  ok(b.api('newMeal', { name: 'Lunch rotation 1', date: '2027-01-05', from: id, sameTables: id }));
  sort(b);
  saveToYear(b);
  const y = ok(b.api('year')).year;
  assert.equal(y.meals[0].name, 'Lunch rotation 1');
  assert.match(y.meals[0].about, /^Same tables as Candlelight · 46 tables · 10 seats at each$/);
  assert.doesNotMatch(y.meals[1].about, /^Same tables/, 'Candlelight itself says how it was sorted');
});

test('"Same tables as" the meal in progress works when New meal saves it first', () => {
  const b = webApp();
  sort(b);
  const id = SMMeals.id('Candlelight', '2026-12-15');
  const r = ok(b.api('newMeal', { name: 'Lunch rotation 1', date: '2027-01-05', from: id, sameTables: id, saveFirst: true }));
  assert.deepEqual(r.state.meal.sameTables, { name: 'Candlelight', date: '2026-12-15' });
  assert.equal(r.state.meals.find(m => m.name === 'Candlelight').status, 'Saved');
});

// ---------- Two meals back to back, and the year ----------

test('two meals back to back: waiter turns carry over, and the year view counts them', () => {
  const b = webApp();
  sort(b);
  ok(b.api('makeLists', {}));
  saveToYear(b);
  const candlelight = seating(b);
  let r = ok(b.api('newMeal', { name: 'Winter advisory dinner', date: '2027-01-26', from: SMMeals.id('Candlelight', '2026-12-15') }));
  const s = settingsOf(r.state);
  s.event.sort = 'Together'; s.event.togetherBy = 'Advisory';
  ok(b.api('saveSettings', { settings: s }));
  sort(b);
  const winter = seating(b);
  const again = Object.keys(winter).filter(e => winter[e].role && candlelight[e] && candlelight[e].role);
  const waiters = Object.keys(winter).filter(e => winter[e].role);
  assert.ok(again.length < waiters.length / 4, 'Candlelight\'s waiters mostly don\'t wait again at the next meal (' + again.length + ' of ' + waiters.length + ')');
  ok(b.api('makeLists', {}));
  saveToYear(b);
  assert.equal(created(b).length, 2, 'one lists file per meal');

  r = ok(b.api('year'));
  const y = r.year;
  assert.deepEqual(y.meals.map(m => [m.name, m.status]), [['Winter advisory dinner', 'Saved'], ['Candlelight', 'Saved'], ['Practice dinner A', 'Saved']]);
  assert.ok(y.meals[0].listsUrl && y.meals[1].listsUrl);
  assert.match(y.meals[0].about, /^Groups together by advisory · 46 tables · 10 seats at each$/);
  assert.equal(y.waiters.since, '2026-08-01');
  assert.equal(y.waiters.meals, 3, 'Practice dinner A, Candlelight and the winter dinner');
  const total = y.waiters.byForm.reduce((n, f) => n + f.once + f.more, 0);
  const waitedEver = new Set(b.sheet('Waiter history').rows().slice(1).map(row => String(row[2]).toLowerCase()));
  assert.ok(total > 0 && total <= waitedEver.size);
  for (const f of y.waiters.byForm) assert.equal(f.never + f.once + f.more, f.students, f.form);
  assert.deepEqual(Object.keys(y.sources), ['students', 'faculty', 'facultyList', 'history']);
  assert.equal(y.sources.students.count, 350, 'everyone in this season\'s student list, coming or not');
  assert.match(y.sources.students.season, /^Fall 2026/);
  assert.ok(y.sources.faculty.count > 50);
  assert.equal(y.sources.history.meals, 3);
});

test('the year view and New meal work before anything is sorted', () => {
  const b = webApp();
  const y = ok(b.api('year')).year;
  assert.deepEqual(y.meals.map(m => [m.name, m.status, !!m.current]), [['Candlelight', 'Planning', true], ['Practice dinner A', 'Saved', false]]);
  assert.equal(y.waiters.byForm.length, 4);
  const r = ok(b.api('newMeal', { name: 'Sundial dinner', date: '2027-09-07', from: '' }));
  assert.equal(r.state.event.name, 'Sundial dinner');
  assert.deepEqual(mealsTab(b).map(m => [m.name, m.status, m.now]), [['Candlelight', 'Planning', false], ['Sundial dinner', 'Planning', true]]);
});

test('renaming the meal in progress keeps its lists file', () => {
  const b = webApp();
  sort(b);
  const first = ok(b.api('makeLists', {}));
  const s = settingsOf(b.api('load').state);
  s.event.name = 'Candlelight Dinner';
  ok(b.api('saveSettings', { settings: s }));
  const r = ok(b.api('makeLists', {}));
  assert.equal(r.lists.id, first.lists.id);
  assert.equal(b.drive.get(r.lists.id).getName(), 'Candlelight Dinner 2026 Seating', 'renamed to match');
  assert.deepEqual(mealsTab(b).map(m => m.name), ['Candlelight Dinner']);
});

test('the print list is the By table list, table by table', () => {
  const b = webApp();
  sort(b);
  const p = ok(b.api('printList')).print;
  assert.equal(p.title, 'Candlelight');
  assert.equal(p.tables.length, 46);
  assert.equal(p.tables[0].table, 'Table 1');
  const people = p.tables.reduce((n, t) => n + t.people.length, 0);
  assert.equal(people, b.sheet('SM Seating').rows().length - 2, 'everyone seated, once');
});

// ---------- core/meals.js on its own ----------

test('SM Meals rows read back as the same meals', () => {
  const meals = [
    { name: 'Candlelight', date: '2026-12-15', status: 'Saved', now: false, listsId: 'abc', listsUrl: 'https://sheets.example.org/d/abc/edit', listsMade: '2026-12-10 10:00', listsBy: 'a@example.org', seatingKey: 's1-2', saved: '2026-12-16 08:00', sameTables: null, settings: { event: { sort: 'Mixed' } } },
    { name: 'Lunch', date: '2027-01-05', status: 'Planning', now: true, listsId: '', listsUrl: '', listsMade: '', listsBy: '', seatingKey: '', saved: '', sameTables: { name: 'Candlelight', date: '2026-12-15' }, settings: null }
  ];
  const back = plain(SMMeals.read(plain(SMMeals.rows(meals))));
  assert.deepEqual(back.map(m => { delete m.row; return m; }), meals);
  assert.equal(SMMeals.rows(meals)[2][10], 'Candlelight · 2026-12-15');
  // A date Sheets turned into a Date still reads.
  const rows = plain(SMMeals.rows(meals));
  rows[1][1] = new Date(2026, 11, 15);
  assert.equal(SMMeals.read(rows)[0].date, '2026-12-15');
});

test('the seating fingerprint ignores row order and changes with a move or a new waiter', () => {
  const values = [['note'], ['Table', 'Name', 'Kind', 'Form', 'Role', 'Email', 'Locked', 'Why'],
    [1, 'Avery Testwood', 'Student', 'Senior', 'Waiter', 'avery@example.org', '', ''], [1, 'Blake Sample', 'Student', 'Junior', '', 'blake@example.org', '', ''],
    [2, 'Casey Mock', 'Faculty', '', '', 'casey@example.org', '', '']];
  const key = SMMeals.fingerprint(values);
  assert.match(key, /^s[0-9a-f]+-3$/);
  assert.equal(SMMeals.fingerprint([values[0], values[1], values[4], values[3], values[2]]), key);
  const moved = JSON.parse(JSON.stringify(values)); moved[3][0] = 2;
  assert.notEqual(SMMeals.fingerprint(moved), key);
  const role = JSON.parse(JSON.stringify(values)); role[3][4] = 'Assistant';
  assert.notEqual(SMMeals.fingerprint(role), key);
  assert.equal(SMMeals.fingerprint(null), '');
});

test('the lists file is named for the meal and its year', () => {
  assert.equal(SMMeals.fileName('Candlelight', '2026-12-15'), 'Candlelight 2026 Seating');
  assert.equal(SMMeals.fileName('Sundial dinner 2027', '2027-09-07'), 'Sundial dinner 2027 Seating');
  assert.equal(SMMeals.fileName('Millbrook Day', '2027-04-20'), 'Millbrook Day 2027 Seating');
});
