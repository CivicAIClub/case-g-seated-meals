'use strict';
// The dashboard's own link: the web app. In a web app no spreadsheet is open, so the script opens
// the one whose ID it saved (smBook_), checks that the signed-in person can open it, and makes two
// people take turns (the script lock). These run the paste file in the fake spreadsheet with no
// active spreadsheet, the way Apps Script runs the web app. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');

const URL = 'https://script.example.org/macros/s/practice/exec';
const KEY = 'SM_SPREADSHEET_ID';

function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
// Practice tabs, made the usual way (the menu, in the spreadsheet), to start a web app bundle with.
function practiceTabs() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  return Object.fromEntries([...b.sheets].map(([name, sheet]) => [name, sheet.data]));
}
// The web app: no spreadsheet open, and the spreadsheet's ID saved earlier.
function webApp(o = {}) {
  return loadBundle(o.empty ? {} : practiceTabs(), Object.assign({ web: true, properties: { [KEY]: 'practice-book-1' } }, o));
}
function attr(html, name) {
  const m = html.match(new RegExp('<body[^>]*\\s' + name + '="([^"]*)"'));
  return m ? m[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))) : null;
}

test('the web app opens the saved spreadsheet and Sort works through SM_api', () => {
  const b = webApp();
  assert.equal(b.context.SpreadsheetApp.getActiveSpreadsheet(), null, 'no spreadsheet open, as in a web app');
  const students = JSON.stringify(b.sheet('Students').data);

  let r = b.api('load');
  assert.deepEqual(Object.keys(r), ['state']);
  assert.equal(r.state.book.name, 'Seated Meals practice');
  assert.equal(r.state.book.url, 'https://sheets.example.org/d/practice-book-1/edit');
  assert.equal(r.state.people.students, 325);

  r = b.api('sort', { settings: settingsOf(r.state), note: 'from its own tab' });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.match(r.message, /^Seated 325 students and \d+ faculty at 46 tables\./);
  assert.equal(b.sheet('SM Run log').rows()[1][1], 'tester@example.org · from its own tab', 'the run log says who, from their Google sign-in');
  assert.equal(JSON.stringify(b.sheet('Students').data), students);
  assert.equal(b.lock.taken > 0 && !b.lock.held, true, 'the sort took the lock and let it go');
  assert.deepEqual([...b.properties.keys()], [KEY], 'the spreadsheet\'s ID is the only Script Property');

  r = b.api('checkAgain', { settings: settingsOf(r.state) });
  assert.match(r.message, /^Checked: 0 failures/);
});

test('doGet gives the page in its own tab, sized for a phone too', () => {
  const page = webApp().context.doGet();
  assert.equal(attr(page.getContent(), 'data-where'), 'web');
  assert.equal(attr(page.getContent(), 'data-mode'), 'app');
  assert.equal(page.title, 'Seated Meals');
  assert.equal(page.meta.viewport, 'width=device-width, initial-scale=1');
});

test('someone the spreadsheet isn\'t shared with gets the access page, and nothing is read or written', () => {
  const b = webApp({ user: 'stranger@example.org', editors: ['owner@example.org'] });
  const before = JSON.stringify([...b.sheets.keys()]);

  const html = b.context.doGet().getContent();
  assert.equal(attr(html, 'data-mode'), 'access');
  assert.equal(attr(html, 'data-email'), 'stranger@example.org', 'the page says which account they are signed in with');
  assert.match(attr(html, 'data-message'), /^This Google account can't open the Seated Meals spreadsheet\. Ask Mr\. Gibbs to share it with you, with edit access, then reload this page\.$/);
  assert.ok(!/Seated 325|Candlelight/.test(html.replace(/<script[\s\S]*<\/script>/g, '')), 'no names or settings in the page');

  for (const action of ['load', 'sort', 'saveSettings']) {
    const r = b.api(action, { settings: {} });
    assert.deepEqual(Object.keys(r).sort(), ['email', 'noAccess'], action);
    assert.match(r.noAccess, /can't open the Seated Meals spreadsheet/);
  }
  assert.equal(JSON.stringify([...b.sheets.keys()]), before, 'no tabs added');
  assert.equal(b.lock.taken, 0);
});

test('before anyone has chosen Get the dashboard link, the page says how to connect it', () => {
  const b = loadBundle({}, { web: true });
  const r = b.api('load');
  assert.equal(r.noAccess, 'This dashboard isn\'t connected to a spreadsheet yet. Open the Seated Meals spreadsheet and choose Seated Meals > Get the dashboard link.');
  assert.equal(attr(b.context.doGet().getContent(), 'data-mode'), 'access');
});

test('a second Sort while the lock is held gets the busy message and changes nothing', () => {
  const b = webApp();
  const s = settingsOf(b.api('load').state);
  b.lock.heldByOther = true;
  const r = b.api('sort', { settings: s });
  assert.equal(r.stopped, 'Someone else is sorting right now. Try again in a minute.');
  assert.equal(r.busy, true);
  assert.equal(b.sheet('SM Seating'), undefined, 'nothing sorted');
  assert.equal(b.sheet('SM Run log'), undefined);
  assert.equal(r.state.event.name, 'Candlelight', 'the page still gets the state to show');
  assert.equal(b.api('saveSettings', { settings: Object.assign(s, { event: Object.assign({}, s.event, { name: 'Winter dinner' }) }) }).busy, true, 'saving waits its turn too');
  assert.equal(b.sheet('Event').rows().find(x => x[0] === 'Event name')[1], 'Candlelight');

  // Reading doesn't need the lock.
  assert.deepEqual(Object.keys(b.api('load')), ['state']);

  // The menu says the same.
  b.lock.heldByOther = false;
  const m = loadBundle(practiceTabs());
  m.lock.heldByOther = true;
  m.ui.answers.push({ text: 'Practice run' });
  m.context.SM_sort();
  assert.equal(m.ui.lastMessage(), 'Someone else is sorting right now. Try again in a minute.');
  assert.equal(m.sheet('SM Seating'), undefined);
});

test('a Sort that stops lets go of the lock', () => {
  const b = loadBundle({}, { web: true, properties: { [KEY]: 'practice-book-1' } });
  const r = b.api('sort', { settings: settingsOf(b.api('load').state) });
  assert.match(r.stopped, /^The Students tab is missing or empty/);
  assert.equal(b.lock.held, false);
  b.lock.heldByOther = false;
  assert.match(b.api('sort', { settings: settingsOf(r.state) }).stopped, /^The Students tab is missing or empty/, 'and the next one can take it');
});

test('Get the dashboard link saves the spreadsheet\'s ID and shows the link', () => {
  const b = loadBundle(practiceTabs(), { url: URL });
  b.context.SM_getDashboardLink();
  assert.equal(b.properties.get(KEY), 'practice-book-1');
  const box = b.ui.shown.find(s => s.kind === 'modal');
  assert.equal(box.title, 'The dashboard link');
  assert.equal(attr(box.page.getContent(), 'data-mode'), 'link');
  assert.equal(attr(box.page.getContent(), 'data-url'), URL);
});

test('without a web app yet, Get the dashboard link explains the one-time setup', () => {
  const b = loadBundle(practiceTabs());
  b.context.SM_getDashboardLink();
  assert.match(b.ui.lastMessage(), /^The dashboard doesn't have its own link yet\..*Execute as: User accessing the web app\. Who has access: Anyone within your school\./);
  assert.equal(b.properties.get(KEY), 'practice-book-1', 'the ID is saved anyway, so the link works once it exists');
});

test('Open dashboard offers its own tab when there is a link, and opens in the box when there isn\'t', () => {
  let b = loadBundle(practiceTabs(), { url: URL });
  b.context.SM_openDashboard();
  let box = b.ui.shown.find(s => s.kind === 'dialog');
  assert.deepEqual([attr(box.page.getContent(), 'data-where'), attr(box.page.getContent(), 'data-mode'), attr(box.page.getContent(), 'data-url')], ['dialog', 'open', URL]);
  assert.deepEqual([box.page.width, box.page.height], [1080, 680]);

  b = loadBundle(practiceTabs());
  b.context.SM_openDashboard();
  box = b.ui.shown.find(s => s.kind === 'dialog');
  assert.deepEqual([attr(box.page.getContent(), 'data-where'), attr(box.page.getContent(), 'data-mode')], ['dialog', 'app']);
  assert.equal(b.properties.get(KEY), 'practice-book-1', 'every menu item saves the ID');
});

test('the ID is only rewritten when it changed', () => {
  const b = loadBundle(practiceTabs(), { properties: { [KEY]: 'practice-book-1' } });
  let writes = 0;
  const props = b.context.PropertiesService.getScriptProperties();
  b.context.PropertiesService.getScriptProperties = () => Object.assign({}, props, { setProperty(k, v) { writes++; return props.setProperty(k, v); } });
  b.context.SM_checkAgain();
  assert.equal(writes, 0);
});

test('page attributes are escaped, so a message can\'t break the page', () => {
  const b = loadBundle({}, { web: true, user: '"><script>x</script>@example.org', editors: ['owner@example.org'], properties: { [KEY]: 'practice-book-1' } });
  const html = b.context.doGet().getContent();
  assert.ok(!html.includes('"><script>x'), 'no raw quote or tag from the email');
  assert.equal(attr(html, 'data-email'), '"><script>x</script>@example.org');
});

test('a person whose run Google can\'t name still gets a line in the run log', () => {
  const b = webApp({ user: '' , editors: [''] });
  const r = b.api('sort', { settings: settingsOf(b.api('load').state) });
  assert.equal(r.stopped, undefined, r.stopped);
  assert.equal(b.sheet('SM Run log').rows()[1][1], 'Someone signed in (Google didn\'t say who)');
});
