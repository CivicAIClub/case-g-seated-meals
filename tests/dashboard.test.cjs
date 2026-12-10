'use strict';
// The dashboard: reading the tabs into what the page shows (SMPanel.state), turning what a
// person picked into the cells to change (SMPanel.edits), and SM_api, the one function the page
// calls, run against the fake spreadsheet the way Apps Script runs the paste file. The page's
// own clicks are tried in the preview (npm run preview); here the page's source is checked for
// what it may and may not contain. Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { core, practiceTabs, workbook, student, setEvent } = require('./helpers/fixtures.cjs');
const { plain } = require('./helpers/core.cjs');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { settingsOf, sent } = require('./helpers/page.cjs');
const { page: joinPage, pageFiles } = require('../scripts/build-apps-script.cjs');
const { SMPanel, SMRead, SMSeat, SMOutput } = core;

const root = path.join(__dirname, '..');
const page = joinPage();
// The page's own source files: index.html, styles.css, app.js and views/*.js.
const SOURCES = pageFiles().map(rel => [rel, fs.readFileSync(path.join(root, rel), 'utf8')]);

// Applies edits to plain tab values, the way setSettings_ does in the spreadsheet.
function apply(tabs, edits) {
  for (const name of SMPanel.TABS) {
    const e = edits.tabs[name];
    e.cells.forEach(c => { tabs[name][c.row - 1][c.col - 1] = c.value; });
    e.append.forEach(row => tabs[name].push(row));
  }
}
function sorted(tabs) {
  const model = SMRead.readWorkbook(tabs), result = SMSeat.sort(model), out = SMOutput.allTabs(model, result, true);
  for (const name of Object.keys(out)) tabs[name] = SMOutput.grid(out[name].rows);
  return result;
}

// ---------- SMPanel.state ----------

test('the state has this dinner\'s choices, the rules in rank order, the room and who is coming', () => {
  const s = plain(SMPanel.state(practiceTabs({ withPast: true }).tabs));
  assert.deepEqual(s.event, { name: 'Candlelight', date: '2026-12-15', sort: 'Mixed', togetherBy: 'Advisory', seats: 10, adults: 2, waiters: 1, assistants: 1,
    waiterForms: null, assistantForms: null, seatNoAnswer: false, seatChorus: false, familyOwnTable: true, seed: 1 });
  assert.deepEqual(s.choices, { together: ['Advisory', 'Sport', 'Form', 'Boarding or day', 'Gender'], forms: ['Senior', 'Junior', 'Sophomore', 'Freshman'],
    ruleOrder: ['forms', 'perForm', 'tablemates', 'waited', 'neighbors', 'gender', 'boarding', 'sameStudents', 'sameFaculty'] });
  assert.deepEqual(s.rules.map(r => r.id), ['forms', 'perForm', 'tablemates', 'waited', 'neighbors', 'gender', 'boarding', 'sameStudents', 'sameFaculty']);
  assert.deepEqual(s.rules[0], { id: 'forms', text: 'At least this many forms at each table', on: true, value: 3, hasValue: true, onlyFor: 'Mixed', needs: '', missing: false });
  assert.equal(s.rules.find(r => r.id === 'neighbors').onlyFor, 'Together');
  assert.equal(s.tables.length, 47);
  assert.deepEqual(s.tables[46], { num: 47, row: 'E', inUse: false, seats: 10 });
  const byForm = s.people.byForm;
  delete s.people.byForm;
  assert.deepEqual(s.people, { students: 325, faculty: 69, guests: 6, total: 400, tablesSet: 46, seats: 460, season: 'Fall 2026 - 2027', notAttending: 25, locked: 0, chorus: 9 });
  assert.deepEqual(Object.keys(byForm), ['Senior', 'Junior', 'Sophomore', 'Freshman'], 'students coming, by form, for "who can wait"');
  assert.equal(Object.values(byForm).reduce((a, b) => a + b, 0), 325);
  assert.equal(s.last, null, 'nothing is sorted yet');
  assert.ok(s.problems.some(p => /9 in the Festival Chorus/.test(p)), 'notes for the finish message are listed');
});

test('a spreadsheet with no students still shows its settings, and says what to fix', () => {
  const d = SMRead.setupDefaults();
  const s = plain(SMPanel.state({ Event: d.Event, Rules: d.Rules, Tables: d.Tables }));
  assert.equal(s.people, null);
  assert.equal(s.event.name, 'Candlelight');
  assert.equal(s.rules.length, 9);
  assert.deepEqual(s.problems, ['The Students tab is missing or empty. Download the student file as CSV and import it as a tab named Students.']);
  assert.deepEqual(s.choices.together, ['Advisory', 'Sport', 'Form', 'Boarding or day', 'Gender', 'Dorm'], 'every choice is offered until Students says which columns exist');
});

test('a rule that needs a column Students lacks is marked, and a typed Together by is kept as a choice', () => {
  const students = [];
  for (let i = 0; i < 20; i++) students.push(student('Kid' + i, 'Testwood' + i));
  const tabs = workbook({ students, faculty: [], tableCount: 2, event: { 'Together by': 'Nickname' } });
  tabs.Students = tabs.Students.map(r => r.filter((_, i) => tabs.Students[0][i] !== 'Gender'));
  const s = plain(SMPanel.state(tabs));
  assert.equal(s.rules.find(r => r.id === 'gender').missing, true);
  assert.equal(s.rules.find(r => r.id === 'boarding').missing, false);
  assert.ok(!s.choices.together.includes('Gender'));
  assert.equal(s.event.togetherBy, 'Nickname');
  assert.ok(s.choices.together.includes('Nickname'));
});

test('after a Sort the state has the result: counts, every check, each table\'s people and what needs a person', () => {
  const { tabs } = practiceTabs({ withPast: true });
  sorted(tabs);
  tabs['SM Run log'] = [SMOutput.RUN_LOG_HEADERS, ['2026-12-03 14:00', 'Tester, trying it']];
  const last = plain(SMPanel.state(tabs)).last;
  assert.deepEqual(last.seated, { students: 325, faculty: 69, guests: 6 });
  assert.deepEqual(last.counts, { pass: 18, warning: 0, fail: 0, notChecked: 3 });
  assert.equal(last.check.length, 21);
  assert.deepEqual(last.check[0], { rule: 'Everyone coming has exactly one seat', result: 'Pass', details: '325 students and 69 faculty, each seated once.' });
  assert.equal(Object.keys(last.tables).length, 46);
  const t1 = last.tables['1'];
  assert.equal(t1.people.length, t1.students + t1.faculty + t1.guests);
  assert.ok(t1.people.some(p => p[1] === 'Faculty') && t1.people.some(p => p[2] === 'Waiter'));
  assert.equal(last.needs.count, 13);
  assert.equal(last.needs.first.length, 5);
  assert.deepEqual(last.run, { time: '2026-12-03 14:00', who: 'Tester, trying it' });
  // In a real spreadsheet the time comes back as a Date.
  tabs['SM Run log'] = [SMOutput.RUN_LOG_HEADERS, [new Date(2026, 11, 8, 13, 25), 'Tester, again']];
  assert.deepEqual(plain(SMPanel.state(tabs)).last.run, { time: '2026-12-08 13:25', who: 'Tester, again' });
});

// ---------- SMPanel.edits ----------

test('saving what the page already shows changes nothing', () => {
  const { tabs } = practiceTabs({ withPast: true });
  const e = plain(SMPanel.edits(tabs, settingsOf(plain(SMPanel.state(tabs)))));
  assert.deepEqual(e.problems, []);
  assert.equal(SMPanel.editCount(e), 0);
});

test('each choice is saved to its own cell, and reading the tabs again gives it back', () => {
  const { tabs } = practiceTabs({ withPast: true });
  const before = JSON.stringify(tabs.Event.map(r => r[2])), s = settingsOf(plain(SMPanel.state(tabs)));
  Object.assign(s.event, { name: 'Millbrook Dinner', date: '2027-02-10', sort: 'Together', togetherBy: 'Sport', seats: 9, adults: 1, waiters: 2, assistants: 0,
    waiterForms: ['Junior', 'Sophomore'], assistantForms: [], seatNoAnswer: true, seatChorus: true, familyOwnTable: false });
  s.rules = [s.rules[2], s.rules[0], s.rules[1]].concat(s.rules.slice(3));
  s.rules[1].value = 4;
  s.rules[3].on = false;
  s.rules.find(r => r.id === 'gender').on = true;
  s.tables.forEach(t => { t.inUse = t.num <= 40; });
  const e = plain(SMPanel.edits(tabs, s));
  assert.deepEqual(e.problems, []);
  assert.deepEqual(e.tabs.Event.cells.find(c => c.value === 'Millbrook Dinner'), { row: 2, col: 2, value: 'Millbrook Dinner' });
  assert.equal(e.tabs.Tables.cells.length, 6, 'tables 41 to 46 are taken out; 47 was already out');
  apply(tabs, e);
  const now = plain(SMPanel.state(tabs));
  // No assistants are picked, so "from no forms" is kept as All.
  assert.deepEqual(settingsOf(now), Object.assign({}, s, { event: Object.assign({}, s.event, { assistantForms: null }) }));
  assert.equal(tabs.Event.find(r => r[0] === 'Assistant forms')[1], 'All');
  assert.deepEqual(now.rules.map(r => r.id).slice(0, 3), ['tablemates', 'forms', 'perForm']);
  assert.deepEqual(plain(tabs.Rules.slice(1).map(r => r[0])), [2, 3, 1, 4, 5, 6, 7, 8, 9], 'the rank column says the new order; rows stay where they are');
  assert.equal(tabs.Event.find(r => r[0] === 'Waiter forms')[1], 'Junior, Sophomore');
  assert.equal(tabs.Event.find(r => r[0] === 'Festival Chorus')[1], 'Seat');
  assert.equal(tabs.Event.find(r => r[0] === 'Faculty bringing family')[1], 'Shared');
  assert.equal(JSON.stringify(tabs.Event.map(r => r[2])), before, 'notes are untouched');
  assert.ok(tabs.Event.some(r => /^Column: /.test(r[0])), 'so are the column keyword rows');
  assert.equal(SMPanel.editCount(plain(SMPanel.edits(tabs, s))), 0, 'saving again changes nothing');
});

test('a setting whose row is missing or unreadable is written, and a missing rule is added', () => {
  const { tabs } = practiceTabs({ withPast: true });
  tabs.Event = tabs.Event.filter(r => r[0] !== 'Festival Chorus');
  setEvent(tabs.Event, 'Sort', 'shuffle');
  tabs.Rules = tabs.Rules.filter(r => !/waited/.test(r[1]));
  const s = settingsOf(plain(SMPanel.state(tabs)));
  assert.equal(s.event.sort, 'Mixed', 'the unreadable Sort fell back to Mixed');
  const e = plain(SMPanel.edits(tabs, s));
  assert.deepEqual(e.tabs.Event.append, [['Festival Chorus', "Don't seat", "For faculty who answered Yes to the Festival Chorus question: Don't seat (they eat early at Candlelight), or Seat (any other dinner)."]]);
  assert.ok(e.tabs.Event.cells.some(c => c.value === 'Mixed'), 'the unreadable cell is rewritten');
  assert.deepEqual(e.tabs.Rules.append, [[9, 'Each table has a student who has waited before', 'No', '', 'Uses Waiter history.']]);
  apply(tabs, e);
  assert.deepEqual(plain(SMRead.readEvent(tabs.Event)).warnings.filter(w => /Sort|Chorus/.test(w)), []);
  assert.equal(SMPanel.editCount(plain(SMPanel.edits(tabs, settingsOf(plain(SMPanel.state(tabs)))))), 0);
});

test('choices that can\'t be used are refused in plain words, and nothing is saved', () => {
  const { tabs } = practiceTabs({ withPast: true });
  const s = settingsOf(plain(SMPanel.state(tabs)));
  Object.assign(s.event, { name: '  ', date: '2026-13-45', sort: 'Random', seats: 0, adults: -1, waiters: 1.5, waiterForms: [] });
  s.rules[0].value = 0;
  s.tables.forEach(t => { t.inUse = false; });
  const e = plain(SMPanel.edits(tabs, s));
  assert.equal(e.tabs, undefined);
  assert.deepEqual(e.problems, ['Give the dinner a name.', 'Pick the dinner\'s date.', 'Pick how tables are built: mixed, or groups together.',
    'Seats per table has to be a whole number of at least 1.', 'Faculty per table has to be a whole number of at least 0.', 'Waiters per table has to be a whole number of at least 0.',
    'Pick at least one form for waiters, or set waiters per table to 0.', '"At least this many forms at each table" has to be a whole number of at least 1.', 'Set at least one table for this dinner.']);
  assert.deepEqual(plain(SMPanel.edits(tabs, {})).problems, ['The dashboard sent nothing to save. Close it and open it again.']);
  const twice = settingsOf(plain(SMPanel.state(tabs)));
  twice.rules.push({ id: 'forms', on: true, value: 3 }, { id: 'made up', on: true, value: 1 });
  assert.equal(plain(SMPanel.edits(tabs, twice)).problems.length, 2);
});

test('text that Sheets would read as a formula is saved as text', () => {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  const state = b.api('load').state, s = settingsOf(state);
  s.event.name = '=HYPERLINK("x")';
  assert.equal(b.api('saveSettings', sent(state, s)).state.event.name, '=HYPERLINK("x")');
  assert.equal(b.sheet('Event').raw.get('2,2'), "'=HYPERLINK(\"x\")");
});

test('the signed-in person\'s initials for the top bar come from their email', () => {
  assert.deepEqual(plain(SMPanel.user('avery.testwood@example.org')), { email: 'avery.testwood@example.org', initials: 'AT' });
  assert.deepEqual(plain(SMPanel.user('jmockstone@example.org')), { email: 'jmockstone@example.org', initials: 'JM' });
  assert.deepEqual(plain(SMPanel.user('')), { email: '', initials: '' });
});

// ---------- SM_api, the one function the page calls ----------

test('load, change the choices, Sort, Check again and Shuffle, all through SM_api', () => {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.ui.answers.push({ text: 'Practice dinner B' }, { text: '2026-11-10' });
  b.context.SM_addPastEvent();
  const shownBefore = b.ui.shown.length;
  const studentsBefore = JSON.stringify(b.sheet('Students').data), facultyBefore = JSON.stringify(b.sheet('Faculty').data);

  let r = b.api('load');
  assert.deepEqual(Object.keys(r), ['state']);
  assert.equal(r.state.last, null);
  assert.deepEqual(r.state.user, { email: 'tester@example.org', initials: 'TE' });
  assert.equal(r.state.book.name, 'Seated Meals practice');
  assert.equal(typeof r.state.book.tabs['SM Seating'], 'undefined', 'no SM Seating tab before a Sort');
  assert.equal(typeof r.state.book.tabs.Event, 'number', 'each tab\'s ID, so the page can link to it');
  const s = settingsOf(r.state);

  // Sort with the chorus seated and two rules swapped. No "who and why": the run log gets the
  // signed-in email, and the note when there is one.
  s.event.seatChorus = true;
  s.rules = [s.rules[1], s.rules[0]].concat(s.rules.slice(2));
  r = b.api('sort', sent(r.state, s, { note: 'from the dashboard' }));
  assert.match(r.message, /^Seated 325 students and 78 faculty at 46 tables\. 0 rules not fully met\./);
  assert.deepEqual(r.state.last.seated, { students: 325, faculty: 78, guests: 6 });
  assert.deepEqual(r.state.last.run, { time: '2026-12-01 09:00', who: 'tester@example.org · from the dashboard' });
  assert.equal(r.state.event.seatChorus, true);
  assert.deepEqual(r.state.rules.map(x => x.id).slice(0, 2), ['perForm', 'forms']);
  assert.equal(b.sheet('Event').rows().find(x => x[0] === 'Festival Chorus')[1], 'Seat');
  assert.equal(b.sheet('SM Run log').rows()[1][1], 'tester@example.org · from the dashboard');
  assert.equal(JSON.stringify(b.sheet('Students').data), studentsBefore, 'the dashboard never writes Students');
  assert.equal(JSON.stringify(b.sheet('Faculty').data), facultyBefore, 'or Faculty');
  assert.equal(b.ui.shown.length, shownBefore, 'no pop-up boxes: the page shows the messages itself');

  assert.equal(r.saved, true, 'the page is told its changes were saved');
  // A second Sort would replace hand edits, so the script asks first. The question comes back
  // without the state: nothing changed, so the page keeps what it shows.
  const sorted = r.state;
  r = b.api('shuffle', sent(sorted));
  assert.equal(r.confirm, 'replace');
  assert.equal(r.state, undefined);
  assert.equal(b.sheet('SM Run log').rows().length, 2, 'nothing was sorted');
  const seatingBefore = JSON.stringify(b.sheet('SM Seating').rows());
  r = b.api('shuffle', sent(sorted, null, { replace: true }));
  assert.equal(r.saved, undefined, 'nothing to save, so nothing saved');
  assert.equal(r.state.event.seed, 2);
  assert.notEqual(JSON.stringify(b.sheet('SM Seating').rows()), seatingBefore);
  assert.equal(r.state.last.counts.fail, 0);
  assert.equal(b.sheet('SM Run log').rows()[2][1], 'tester@example.org', 'no note: just the email');

  // A hand edit, then Check again. The map's counts follow the edit.
  const rows = b.sheet('SM Seating').data, i = rows.findIndex((row, k) => k > 1 && row[2] === 'Student' && row[0] === 5);
  const at5 = r.state.last.tables['5'].students, at6 = r.state.last.tables['6'].students;
  rows[i][0] = 6;
  r = b.api('checkAgain', sent(r.state));
  assert.match(r.message, /^Checked: 0 failures, \d+ warnings?\. Read SM Check\.$/);
  assert.deepEqual([r.state.last.tables['5'].students, r.state.last.tables['6'].students], [at5 - 1, at6 + 1]);

  // Saving settings alone, a moment after a change.
  const t = settingsOf(r.state);
  t.tables.find(x => x.num === 12).inUse = false;
  const before = r.state;
  r = b.api('saveSettings', sent(before, t));
  assert.equal(r.message, 'Saved');
  assert.equal(b.sheet('Tables').rows().find(x => x[0] === 12)[2], 'No');
  assert.equal(b.api('saveSettings', sent(r.state, t)).message, 'Nothing to save');
  assert.equal(b.api('saveSettings', sent(before, t)).message, 'Nothing to save', 'the same change sent twice is no conflict');
});

test('a problem in the spreadsheet comes back as words on the page, with the settings still there', () => {
  const b = loadBundle();
  let r = b.api('load');
  assert.equal(r.state.people, null);
  r = b.api('sort', sent(r.state));
  assert.equal(r.stopped, 'The Students tab is missing or empty. Download the student file as CSV and import it as a tab named Students.');
  assert.equal(r.state.event.name, 'Candlelight');
  r = b.api('checkAgain', sent(r.state));
  assert.match(r.stopped, /^The Students tab is missing or empty/);
  const bad = settingsOf(r.state);
  bad.event.name = ' ';
  assert.deepEqual(b.api('saveSettings', sent(r.state, bad)).problems, ['Give the dinner a name.']);
});

test('SM_api turns away an action it doesn\'t have and input it can\'t read, and never throws', () => {
  const b = loadBundle();
  assert.match(JSON.parse(b.context.SM_api('deleteEverything', '{}')).stopped, /^The page asked for "deleteEverything", which this script doesn't have/);
  assert.match(JSON.parse(b.context.SM_api('toString', '{}')).stopped, /which this script doesn't have/, 'not even one every object has');
  assert.match(JSON.parse(b.context.SM_api('load', '{not json')).stopped, /couldn't read/);
  assert.deepEqual(Object.keys(JSON.parse(b.context.SM_api('load'))), ['state']);
});

test('the page can show one of the spreadsheet\'s tabs inside the spreadsheet, and only those', () => {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  assert.deepEqual(Object.keys(b.api('showTab', { name: 'Not attending' })), ['state']);
  assert.equal(b.spreadsheet.active, 'Not attending');
  assert.equal(b.api('showTab', { name: 'SM By table' }).stopped, 'There is no SM By table tab yet.');
  assert.equal(b.api('showTab', { name: 'Secrets' }).stopped, 'The dashboard can\'t open "Secrets".');
  assert.equal(b.spreadsheet.active, 'Not attending');
});

test('setSettings_ refuses every tab but Event, Rules and Tables', () => {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  for (const name of ['Students', 'Faculty', 'Faculty list', 'Past event', 'Not attending', 'Seating history', 'SM Seating']) {
    assert.throws(() => b.context.setSettings_(name, { cells: [{ row: 2, col: 1, value: 'x' }], append: [] }), /setSettings_ only writes Event, Rules and Tables/, name);
  }
});

// ---------- The page itself ----------

test('the page loads nothing from outside and keeps nothing in the browser', () => {
  const banned = [[/https?:/i, 'a web address'], [/\/\/[a-z0-9-]+\.[a-z]{2,}/i, 'a web address'], [/\bfetch\s*\(/, 'fetch('], [/XMLHttpRequest|WebSocket|EventSource|sendBeacon/, 'a network call'],
    [/<script[^>]*\ssrc\s*=/i, 'a script from a file'], [/<link\b/i, 'a linked file'], [/@import|url\s*\(/i, 'a linked style or image'], [/@font-face/i, 'a web font'],
    [/<(img|iframe|object|embed|video|audio|form)\b/i, 'an embedded file or a form'], [/\beval\s*\(|new Function\b/, 'eval'],
    [/localStorage|sessionStorage|indexedDB|document\.cookie/, 'browser storage'], [/\bwindow\.open\b|location\.(href|assign|replace)/, 'opening another page'],
    [/google\.script\.host/, 'google.script.host (the page also runs in its own tab, where there is no host)']];
  const found = [];
  for (const [rel, text] of SOURCES) text.split('\n').forEach((line, i) => banned.forEach(([re, what]) => { if (re.test(line)) found.push(rel + ':' + (i + 1) + ' ' + what + ': ' + line.trim().slice(0, 100)); }));
  assert.deepEqual(found, []);
});

test('the page only calls SM_api, only through SM.api, and only with actions the script has', () => {
  const b = loadBundle();
  // The code without its comments, which mention google.script.run when they explain it.
  const all = SOURCES.map(([, text]) => text.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')).join('\n');
  assert.deepEqual([...new Set([...all.matchAll(/google\.script\.(\w+)/g)].map(m => m[1]))], ['run'], 'nothing but google.script.run');
  assert.equal((all.match(/google\.script\.run\b(?!\))/g) || []).length, 1, 'called in one place, SM.api (the other mention only checks that it exists)');
  assert.equal((all.match(/\.SM_api\(/g) || []).length, 1, 'and it calls SM_api only');
  const asked = [...new Set([...all.matchAll(/SM\.(?:api|run)\('(\w+)'/g)].map(m => m[1]))].sort();
  assert.ok(asked.includes('load') && asked.includes('saveSettings'));
  for (const action of asked) assert.ok(!/which this script doesn't have/.test(JSON.parse(b.context.SM_api(action, '{}')).stopped || ''), action);
  // Actions named in data-action that SM.run sends on, like sort and shuffle, are checked too.
  for (const action of ['sort', 'shuffle', 'checkAgain']) assert.equal(typeof b.context.SM_ACTIONS[action], 'object', action);
});

test('the page shows what comes from the spreadsheet as text, never as markup', () => {
  // Everything from the spreadsheet goes through esc() (or a component that calls it) before it is
  // put into the page. This catches the usual slip: a state value added to HTML without esc().
  const risky = [];
  for (const [rel, text] of SOURCES) {
    if (!rel.endsWith('.js')) continue;
    text.split('\n').forEach((line, i) => {
      if (/\+\s*(p\[\d\]|n\[\d\]|r\.(rule|details|result|text|name)|t\.row|e\.(name|togetherBy)|last\.run\.\w+|state\.event\.name|u\.email)\s*(\+|;|\))/.test(line)) risky.push(rel + ':' + (i + 1) + ': ' + line.trim().slice(0, 120));
    });
  }
  assert.deepEqual(risky, []);
  assert.match(SOURCES.find(([rel]) => rel.endsWith('app.js'))[1], /function esc\(v\) \{ return String\(.*replace\(\/\[&<>"'\]\/g/);
});

test('every view file registers one screen, and the page includes each of them', () => {
  const views = SOURCES.filter(([rel]) => /\/views\/[\w-]+\.js$/.test(rel));
  assert.deepEqual(views.map(([rel]) => rel.split('/').pop()).sort(), ['new-meal.js', 'people.js', 'seating.js', 'setup.js', 'share.js', 'year.js']);
  const index = SOURCES.find(([rel]) => rel.endsWith('index.html'))[1];
  for (const [rel, text] of views) {
    assert.equal((text.match(/SM\.view\('/g) || []).length, 1, rel);
    assert.ok(index.includes('/*! include views/' + rel.split('/').pop() + ' */'), rel + ' is in index.html');
  }
});
