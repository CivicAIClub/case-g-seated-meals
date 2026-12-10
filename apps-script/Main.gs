/*
 * Seated Meals: the Google Sheets side.
 *
 * The menu, what each menu item does, the dashboard's side of the script (its own web page, and
 * SM_api, the one function the page calls), reading the tabs and every write. This is the only
 * file that touches SpreadsheetApp. The seating itself is in the core files (SMRead, SMHistory,
 * SMSeat, SMOutput, SMPractice, SMPanel), which never call Sheets.
 *
 * Every write goes through the helpers near the bottom, and each one throws on a tab it isn't for,
 * so the program can never write to the tabs people fill in (Students, Faculty, Faculty list,
 * Past event). Only Make practice data writes those, through its own helper.
 *
 * The dashboard is a web app made from this same script: Execute as "User accessing the web app",
 * for people in the school's domain. Each person acts with their own Google permissions, so only
 * people who can edit the spreadsheet can see or change anything. A web app has no "active"
 * spreadsheet, so smBook_() opens it by the ID that every menu item saves.
 */

var SM_SETUP_TABS = ['Event', 'Rules', 'Tables', 'Not attending', 'Locked seats', 'Seating history', 'Waiter history'];
var SM_HISTORY_TABS = ['Seating history', 'Waiter history'];
var SM_APPEND_TABS = ['Seating history', 'Waiter history', 'SM Run log'];
var SM_PRACTICE_TABS = ['Students', 'Faculty', 'Faculty list', 'Not attending', 'Past event'];
var SM_SETTINGS_TABS = ['Event', 'Rules', 'Tables'];
// Tabs the dashboard reads on top of SM_READ_TABS, to show the last result.
var SM_RESULT_TABS = ['SM Check', 'SM Needs you', 'SM Run log'];
var SM_READ_TABS = ['Event', 'Rules', 'Tables', 'Students', 'Faculty', 'Faculty list', 'Not attending', 'Locked seats', 'Seating history', 'Waiter history', 'SM Seating', 'Past event'];

// The one Script Property: the main spreadsheet's ID, so the web app knows which file to open.
var SM_BOOK_KEY = 'SM_SPREADSHEET_ID';
// How long a write waits for someone else's to finish before giving up, and what it says then.
var SM_LOCK_WAIT_MS = 10000;
var SM_BUSY = 'Someone else is sorting right now. Try again in a minute.';
// Size of the dashboard when it opens inside the spreadsheet instead of in its own tab.
var SM_DIALOG_SIZE = [1080, 680];

// ---------- Menu ----------

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Seated Meals')
    .addItem('Open dashboard', 'SM_openDashboard')
    .addItem('Get the dashboard link', 'SM_getDashboardLink')
    .addSeparator()
    .addItem('Sort', 'SM_sort')
    .addItem('Sort again with a new shuffle', 'SM_sortAgain')
    .addItem('Check again', 'SM_checkAgain')
    .addSeparator()
    .addItem('Save this event to history', 'SM_saveToHistory')
    .addItem('Add a past event to history', 'SM_addPastEvent')
    .addSeparator()
    .addItem('Make practice data', 'SM_makePracticeData')
    .addToUi();
}

function SM_sort() { smRun_(function () { return smSort_(false); }); }
function SM_sortAgain() { smRun_(function () { return smSort_(true); }); }
function SM_checkAgain() { smRun_(function () { smEnsureSetup_(); return smWithLock_(smCheckAgain_); }); }
function SM_saveToHistory() { smRun_(smSaveToHistory_); }
function SM_addPastEvent() { smRun_(smAddPastEvent_); }
function SM_makePracticeData() { smRun_(function () { return smWithLock_(smMakePracticeData_); }); }

// Runs one menu item and shows its finish message, or what stopped it and what to do next. Every
// menu item first saves this spreadsheet's ID, so the dashboard's own link can find it.
function smRun_(action) {
  var ui = SpreadsheetApp.getUi();
  SM_BOOK_CACHE = null;
  try {
    smRememberBook_();
    var message = action();
    if (message) ui.alert('Seated Meals', message, ui.ButtonSet.OK);
  } catch (e) {
    if (e && e.busy) ui.alert('Seated Meals', SM_BUSY, ui.ButtonSet.OK);
    else ui.alert('Seated Meals stopped', smMessage_(e) + '\n\nFix the problem above, then run the menu item again.', ui.ButtonSet.OK);
  }
}
function smAsk_(question, buttons) {
  var ui = SpreadsheetApp.getUi();
  return ui.alert('Seated Meals', question, buttons);
}
// Asks for a line of text. Returns null on Cancel.
function smPrompt_(title, question) {
  var ui = SpreadsheetApp.getUi(), r = ui.prompt(title, question, ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return null;
  return String(r.getResponseText()).trim();
}

// ---------- Which spreadsheet ----------

// The main spreadsheet for this run. From the menu it is the open spreadsheet. In the web app there
// is none, so it is opened by the ID in Script Properties, with the signed-in person's own access.
// Cached for one run; every entry point (smRun_, SM_api, doGet) clears the cache first.
var SM_BOOK_CACHE = null;
function smBook_() {
  if (SM_BOOK_CACHE) return SM_BOOK_CACHE;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var id = PropertiesService.getScriptProperties().getProperty(SM_BOOK_KEY);
    if (!id) throw smError_('notLinked', 'This dashboard isn\'t connected to a spreadsheet yet. Open the Seated Meals spreadsheet and choose Seated Meals > Get the dashboard link.');
    try { ss = SpreadsheetApp.openById(id); } catch (e) { throw smError_('noAccess', smMessage_(e)); }
  }
  SM_BOOK_CACHE = ss;
  return ss;
}
// Saves the open spreadsheet's ID (the only Script Property the program keeps). Menu items only.
function smRememberBook_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(SM_BOOK_KEY) !== ss.getId()) props.setProperty(SM_BOOK_KEY, ss.getId());
}
// Opens the spreadsheet and reads its name, which fails for someone who can't open it. Returns
// null when it worked, or what to tell the person.
function smAccessProblem_() {
  try { smBook_().getName(); return null; } catch (e) { return smAccessMessage_(e); }
}
function smAccessMessage_(e) {
  if (e && e.kind === 'notLinked') return e.message;
  return 'This Google account can\'t open the Seated Meals spreadsheet. Ask Mr. Gibbs to share it with you, with edit access, then reload this page.';
}

// ---------- Small helpers ----------

function smError_(kind, message) { var e = new Error(message); e.kind = kind; return e; }
function smMessage_(e) {
  var text = e && e.message ? e.message : String(e);
  if (/you do not have permission|access denied|PERMISSION_DENIED/i.test(text)) return 'This Google account can open the spreadsheet but can\'t change it. Ask Mr. Gibbs for edit access.';
  return text;
}
function smNow_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'); }
// The signed-in person's email, or '' when Google doesn't say.
function smUserEmail_() {
  try { return String(Session.getActiveUser().getEmail() || ''); } catch (e) { return ''; }
}
// What goes in SM Run log's "Who and why": the signed-in person's email, then their note.
function smWho_(note) {
  var email = smUserEmail_(), text = String(note || '').trim();
  if (email && text) return email + ' · ' + text;
  return email || text || 'Someone signed in (Google didn\'t say who)';
}
function smWebAppUrl_() {
  try { return String(ScriptApp.getService().getUrl() || ''); } catch (e) { return ''; }
}

// Runs fn while holding the script lock, so two people can't write at once. A second person waits
// up to SM_LOCK_WAIT_MS, then gets SM_BUSY. Nested calls in one run share the lock.
var SM_LOCKED = false;
function smWithLock_(fn) {
  if (SM_LOCKED) return fn();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(SM_LOCK_WAIT_MS)) { var e = new Error(SM_BUSY); e.busy = true; throw e; }
  SM_LOCKED = true;
  try { return fn(); } finally { SM_LOCKED = false; lock.releaseLock(); }
}

// ---------- Reading ----------

// Every tab the program reads, each with one getValues. A missing tab is null. The dashboard also
// reads the result tabs (more), to show the last Sort.
function smReadTabs_(more) {
  var ss = smBook_(), tabs = {};
  SM_READ_TABS.concat(more || []).forEach(function (name) {
    var s = ss.getSheetByName(name);
    tabs[name] = s && s.getLastRow() > 0 ? s.getDataRange().getValues() : null;
  });
  return tabs;
}
// Creates any missing setup tab with its defaults. Existing tabs are never touched.
function smEnsureSetup_() {
  var ss = smBook_(), missing = SM_SETUP_TABS.filter(function (name) { return !ss.getSheetByName(name); });
  if (!missing.length) return;
  var defaults = SMRead.setupDefaults();
  smWithLock_(function () { missing.forEach(function (name) { createTabOnce_(name, defaults[name]); }); });
}
function smHasData_(name) {
  var s = smBook_().getSheetByName(name);
  if (!s || s.getLastRow() === 0) return false;
  return s.getDataRange().getValues().some(function (row) { return row.some(function (v) { return String(v).trim() !== ''; }); });
}

// ---------- Sort ----------

function smSort_(newShuffle) {
  var ui = SpreadsheetApp.getUi(), label = newShuffle ? 'Sort again' : 'Sort';
  smEnsureSetup_();
  if (smBook_().getSheetByName('SM Seating')) {
    var ok = smAsk_('This replaces SM Seating and the shared tabs, including changes made by hand. Rows in Locked seats stay put. Continue?', ui.ButtonSet.OK_CANCEL);
    if (ok !== ui.Button.OK) return label + ' cancelled. Nothing changed.';
  }
  var who = smPrompt_(label, 'Who is running this, and why? (goes in SM Run log)');
  if (who === null) return label + ' cancelled. Nothing changed.';
  if (who === '') return label + ' needs an answer to "Who is running this, and why?" for SM Run log. Nothing changed; run it again and type a short answer.';
  return smWithLock_(function () { return smSortNow_(smWho_(who), newShuffle); });
}
// The sort itself: reads the tabs, seats everyone, rewrites the SM tabs and adds a line to SM Run
// log. The menu and the dashboard both end here, inside the lock.
function smSortNow_(who, newShuffle) {
  var tabs = smReadTabs_(), model = SMRead.readWorkbook(tabs);
  smSameTables_(model);
  if (newShuffle) {
    model.event.seed = model.event.seed + 1;
    setEventValue_('Seed', model.event.seed);
  }
  var result = SMSeat.sort(model), out = SMOutput.allTabs(model, result, true);
  SMOutput.TAB_ORDER.forEach(function (name) { if (out[name]) writeTab_(name, out[name]); });
  appendRows_('SM Run log', [SMOutput.runLogRow(model, result, who, smNow_())]);
  return SMOutput.sortMessage(model, result);
}

// ---------- Check again ----------

function smCheckAgain_() {
  var tabs = smReadTabs_(), model = SMRead.readWorkbook(tabs), seating = SMRead.readSeating(tabs['SM Seating']);
  smSameTables_(model);
  var result = SMSeat.checkAgain(model, seating), out = SMOutput.allTabs(model, result, false);
  SMOutput.TAB_ORDER.forEach(function (name) { if (out[name]) writeTab_(name, out[name]); });
  return SMOutput.checkMessage(result);
}

// ---------- The dashboard: its own link, and inside the spreadsheet ----------

// The web app. Anyone in the school's domain can open the link, but the page only works for people
// who can open the spreadsheet; everyone else gets a short page saying whom to ask.
function doGet() {
  SM_BOOK_CACHE = null;
  var problem = smAccessProblem_();
  if (problem) return smPage_({ where: 'web', mode: 'access', message: problem, email: smUserEmail_() });
  return smPage_({ where: 'web', mode: 'app' });
}

// From the menu. When the web app exists, a box offers to open it in its own tab (a browser only
// opens a new tab after a click), or to use it right there. Otherwise the page opens in the box.
function SM_openDashboard() {
  smRun_(function () {
    smEnsureSetup_();
    var url = smWebAppUrl_();
    var page = smPage_({ where: 'dialog', mode: url ? 'open' : 'app', url: url }).setWidth(SM_DIALOG_SIZE[0]).setHeight(SM_DIALOG_SIZE[1]);
    SpreadsheetApp.getUi().showModelessDialog(page, 'Seated Meals');
  });
}
// Shows the web app's link to bookmark or send. The ID is saved by smRun_ first.
function SM_getDashboardLink() {
  smRun_(function () {
    smEnsureSetup_();
    var url = smWebAppUrl_();
    if (!url) {
      return 'The dashboard doesn\'t have its own link yet. Someone who can edit the script sets it up once: Extensions > Apps Script > Deploy > New deployment > ' +
        'Web app. Execute as: User accessing the web app. Who has access: Anyone within your school. Deploy, then choose this menu item again.';
    }
    SpreadsheetApp.getUi().showModalDialog(smPage_({ where: 'dialog', mode: 'link', url: url }).setWidth(560).setHeight(300), 'The dashboard link');
  });
}

// The page, from the paste file (SM_DASHBOARD_HTML, put there by npm run bundle). Where it runs and
// what it shows first ride along as attributes on its body tag.
function smPage_(o) {
  if (typeof SM_DASHBOARD_HTML !== 'string') throw new Error('The dashboard page is missing. Paste the whole of SeatedMeals.gs into Code.gs again.');
  var attrs = ' data-where="' + smAttr_(o.where) + '" data-mode="' + smAttr_(o.mode || 'app') + '"';
  if (o.url) attrs += ' data-url="' + smAttr_(o.url) + '"';
  if (o.message) attrs += ' data-message="' + smAttr_(o.message) + '"';
  if (o.email) attrs += ' data-email="' + smAttr_(o.email) + '"';
  var page = HtmlService.createHtmlOutput(SM_DASHBOARD_HTML.replace('<body data-where="web">', '<body' + attrs + '>')).setTitle('Seated Meals');
  if (o.where === 'web') page.addMetaTag('viewport', 'width=device-width, initial-scale=1');
  return page;
}
function smAttr_(v) {
  return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
}

// ---------- SM_api: the one function the page calls ----------

// Every action the page can ask for. run(input) gets what the page sent and returns an object with
// at most one of: message (it worked), problems (what the page sent can't be saved), confirm (ask
// the person first, then send again with replace: true). write: true runs it inside the script lock.
// Tasks 2 and 3 add their actions in their sections below, as SM_ACTIONS.name = { write, run }.
var SM_ACTIONS = {
  load: { write: false, run: function () { return {}; } },
  saveSettings: { write: true, run: smApiSave_ },
  sort: { write: true, run: function (input) { return smApiSort_(input, false); } },
  shuffle: { write: true, run: function (input) { return smApiSort_(input, true); } },
  checkAgain: { write: true, run: smApiCheck_ },
  showTab: { write: false, run: smApiShowTab_ }
};
// More of what the page gets with every answer. Tasks 2 and 3 push a function (tabs, state) that
// adds a key to state. tabs has SM_READ_TABS and SM_RESULT_TABS; push a tab name onto
// SM_RESULT_TABS to have it read too.
var SM_STATE_PARTS = [];

// Takes the action's name and its input as text (JSON), and answers with text (JSON): always
// { state } (everything the page shows) plus what the action returned, or { stopped } with what a
// person has to fix, or { noAccess } when this account can't open the spreadsheet. Never throws.
function SM_api(action, json) {
  SM_BOOK_CACHE = null;
  var step = Object.prototype.hasOwnProperty.call(SM_ACTIONS, action) ? SM_ACTIONS[action] : null, input, out;
  if (!step) return JSON.stringify({ stopped: 'The page asked for "' + action + '", which this script doesn\'t have. Reload the page; if it happens again, the script needs pasting again.' });
  try { input = json ? JSON.parse(json) : {}; } catch (e) { return JSON.stringify({ stopped: 'The page sent something the script couldn\'t read. Reload the page.' }); }
  var problem = smAccessProblem_();
  if (problem) return JSON.stringify({ noAccess: problem, email: smUserEmail_() });
  try {
    smEnsureSetup_();
    out = step.write ? smWithLock_(function () { return step.run(input); }) : step.run(input);
  } catch (e) {
    out = { stopped: e && e.busy ? SM_BUSY : smMessage_(e) };
    if (e && e.busy) out.busy = true;
  }
  out.state = smState_();
  return JSON.stringify(out);
}

// Everything the page shows: the settings and last result (SMPanel.state), who is signed in, the
// spreadsheet's name, link and tab IDs (so the page can link to a tab), and what tasks add.
function smState_() {
  var ss = smBook_(), tabs = smReadTabs_(SM_RESULT_TABS), state = SMPanel.state(tabs), ids = {};
  ss.getSheets().forEach(function (s) { ids[s.getName()] = s.getSheetId(); });
  state.user = SMPanel.user(smUserEmail_());
  state.book = { name: ss.getName(), url: ss.getUrl(), tabs: ids };
  SM_STATE_PARTS.forEach(function (add) { add(tabs, state); });
  return state;
}

// Saves what the page shows into Event, Rules and Tables. Returns { problems, count }.
function smDashSave_(settings) {
  var e = SMPanel.edits(smReadTabs_(), settings);
  if (e.problems.length) return { problems: e.problems, count: 0 };
  SM_SETTINGS_TABS.forEach(function (name) { setSettings_(name, e.tabs[name]); });
  return { problems: [], count: SMPanel.editCount(e) };
}
function smApiSave_(input) {
  var saved = smDashSave_(input.settings);
  return saved.problems.length ? { problems: saved.problems } : { message: saved.count ? 'Saved' : 'Nothing to save' };
}
// Sort or Shuffle: saves the settings, then sorts. A seating that already exists is replaced only
// when the page says replace: true, after asking the person.
function smApiSort_(input, newShuffle) {
  if (smBook_().getSheetByName('SM Seating') && !input.replace) return { confirm: 'replace' };
  var saved = smDashSave_(input.settings);
  if (saved.problems.length) return { problems: saved.problems };
  return { message: smSortNow_(smWho_(input.note), newShuffle) };
}
function smApiCheck_(input) {
  var saved = smDashSave_(input.settings);
  if (saved.problems.length) return { problems: saved.problems };
  return { message: smCheckAgain_() };
}
// Inside the spreadsheet, shows one of its tabs behind the dashboard. (In the page's own tab, the
// page links to the tab instead.)
function smApiShowTab_(input) {
  var name = String(input.name || ''), ss = smBook_();
  if (SM_READ_TABS.concat(SMOutput.TAB_ORDER, SM_RESULT_TABS).indexOf(name) < 0) return { stopped: 'The dashboard can\'t open "' + name + '".' };
  var s = ss.getSheetByName(name);
  if (!s) return { stopped: 'There is no ' + name + ' tab yet.' };
  ss.setActiveSheet(s);
  return {};
}

// ======== Task 2: a meal (Set up, People, Seating) ========
// The People screen (who's coming, Not coming to this meal, pasted lists, the faculty answers) and
// the Seating screen's hand changes (move a person, keep them in place, let them go). Every hand
// change rewrites SM Seating and then checks again, so the checks follow it right away.

// What the People and Seating screens need on top of task 1's state: state.attendance (the People
// screen), state.directory (names to suggest as someone types), state.seat (everyone in SM
// Seating, and how many were moved or kept by hand) and state.waiters (this meal and the year).
SM_STATE_PARTS.push(function (tabs, state) {
  var model;
  try { model = SMRead.readWorkbook(tabs); } catch (e) { return; }
  var ctx;
  try { ctx = SMSeat.prepare(model); } catch (e) { ctx = null; }
  if (ctx) state.attendance = SMAttendance.summary(model, ctx, tabs['Not attending']);
  state.directory = SMAttendance.choices(model);
  if (tabs['SM Seating']) {
    var people = SMMoves.people(tabs['SM Seating']), hand = SMMoves.handCounts(tabs['SM Seating'], model);
    state.seat = { people: people, moved: hand.moved, kept: hand.kept };
    state.waiters = SMAttendance.waiters(model, people);
  }
});

// The page sends its settings with every action (SM.run). Save them first, as Sort does, so a
// setting changed a moment ago isn't lost. Returns problems to show, or null.
function smTask2Save_(input) {
  if (!input || !input.settings) return null;
  var saved = smDashSave_(input.settings);
  return saved.problems.length ? saved.problems : null;
}
// Reads the model for this meal, or stops with what to fix.
function smTask2Model_() { return SMRead.readWorkbook(smReadTabs_()); }

// A pasted list, matched to students and faculty. Nothing is written: the page shows the matches
// and adds the people the person picks with addNotComing.
SM_ACTIONS.matchList = { write: false, run: function (input) {
  var text = String(input.text || '');
  if (text.trim() === '') return { problems: ['Paste a list of names first, one per line.'] };
  if (text.length > 50000) return { problems: ['That list is too long to match at once. Paste up to about a thousand names.'] };
  return { match: SMAttendance.matchList(text, smTask2Model_()) };
} };

// Adds people to Not attending, for this meal (every: false) or every meal (every: true). input:
// { ids: [student or faculty ids], why, every }. People already on the list for this meal are skipped.
SM_ACTIONS.addNotComing = { write: true, run: function (input) {
  var problems = smTask2Save_(input);
  if (problems) return { problems: problems };
  var model = smTask2Model_(), tabs = smReadTabs_(), byId = {}, already = {};
  SMAttendance.directory(model).forEach(function (p) { byId[p.id] = p; });
  SMAttendance.notComing(tabs['Not attending'], model).forEach(function (r) { if (r.id) already[r.id] = true; });
  var ids = (input.ids || []).map(String), meal = input.every ? '' : model.event.name, items = [], skipped = 0, seen = {};
  ids.forEach(function (id) {
    var p = byId[id];
    if (!p || seen[id]) return;
    seen[id] = true;
    if (already[id]) { skipped++; return; }
    items.push(SMAttendance.notComingItem(p, input.why, meal));
  });
  if (!items.length) return skipped ? { message: (skipped === 1 ? 'Already on the list.' : 'All of them are already on the list.') } : { problems: ['Pick at least one person to add.'] };
  addPeopleRows_('Not attending', SMAttendance.rowsFor('Not attending', tabs['Not attending'], items));
  return { message: 'Added ' + items.length + ' to Not coming' + (input.every ? ' for every meal.' : ' for ' + model.event.name + '.') + (skipped ? ' ' + skipped + ' already there.' : ''), added: items.length };
} };

// Takes one row off Not attending. input: { row, email, name }, as the page showed it; the row is
// removed only if it still says that, so a tab changed by hand in the meantime is never touched.
SM_ACTIONS.removeNotComing = { write: true, run: function (input) {
  var problems = smTask2Save_(input);
  if (problems) return { problems: problems };
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']), row = Number(input.row);
  var r = SMRead.readNotAttending(tabs['Not attending'], ev).filter(function (x) { return x.row === row; })[0];
  if (!r || SMRead.norm(r.email) !== SMRead.norm(input.email) || (!r.email && SMRead.nameKey(r.name) !== SMRead.nameKey(input.name))) {
    return { stopped: 'Not attending changed since this page was drawn, so nothing was removed. Look again and try once more.' };
  }
  removePeopleRows_('Not attending', [row]);
  return { message: (input.label || r.name || r.email) + ' is coming again.' };
} };

// Writes a changed SM Seating and checks it, the same as Check again.
function smTask2Seating_(values) {
  writeTab_('SM Seating', { rows: values, bold: [SMMoves.layout(values).headerRow + 1], freeze: SMMoves.layout(values).headerRow + 1 });
  return smCheckAgain_();
}

// Moves a person to another table. input: { key, to, why (Undo only: their Why before) }.
SM_ACTIONS.move = { write: true, run: function (input) {
  var problems = smTask2Save_(input);
  if (problems) return { problems: problems };
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']), tables = SMRead.readTables(tabs['Tables'], ev);
  var m = SMMoves.move(tabs['SM Seating'], String(input.key || ''), input.to, tables, input.why === undefined ? {} : { why: String(input.why) });
  smTask2Seating_(m.values);
  var who = m.names[0] + (m.names.length > 1 ? ' and ' + SMRead.text(m.names.length - 1) + (m.names.length === 2 ? ' guest' : ' guests') : '');
  return { message: who + ' moved to table ' + m.to + '.' + (m.over ? ' Table ' + m.to + ' now has ' + m.count + ' people for ' + m.seats + ' seats.' : ''),
    moved: { from: m.from, to: m.to, over: m.over, count: m.count, seats: m.seats } };
} };

// Keeps a person at their table for this meal's next Sort: a Locked seats row for this meal.
SM_ACTIONS.keep = { write: true, run: function (input) {
  var problems = smTask2Save_(input);
  if (problems) return { problems: problems };
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']);
  var k = SMMoves.keep(tabs['SM Seating'], String(input.key || ''), ev.name);
  addPeopleRows_('Locked seats', SMAttendance.rowsFor('Locked seats', tabs['Locked seats'], [k.item]));
  smTask2Seating_(k.values);
  return { message: k.name + ' stays at table ' + k.table + ' when you sort again.' };
} };

// Lets a kept person go: removes their Locked seats rows for this meal.
SM_ACTIONS.letGo = { write: true, run: function (input) {
  var problems = smTask2Save_(input);
  if (problems) return { problems: problems };
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']);
  var g = SMMoves.letGo(tabs['SM Seating'], String(input.key || ''), tabs['Locked seats'], ev);
  if (g.rows.length) removePeopleRows_('Locked seats', g.rows);
  smTask2Seating_(g.values);
  return { message: g.name + ' can move when you sort again.' };
} };

// Sort and Shuffle ask before replacing a seating. The question says what is lost: how many people
// were moved by hand, and how many kept in place stay put.
['sort', 'shuffle'].forEach(function (name) {
  var task1 = SM_ACTIONS[name].run;
  SM_ACTIONS[name] = { write: true, run: function (input) {
    var out = task1(input);
    if (out && out.confirm) {
      var tabs = smReadTabs_();
      try { out.hand = SMMoves.handCounts(tabs['SM Seating'], SMRead.readWorkbook(tabs)); } catch (e) { out.hand = { moved: 0, kept: 0 }; }
    }
    return out;
  } };
});
// ======== End of Task 2 ========

// ======== Task 3: lists, the year, and moving between meals ========
// The meals of the year live in SM Meals (core/meals.js), one row per meal. The meal in progress
// is the one in the Event tab. Its lists file is a separate spreadsheet (core/lists.js), made and
// updated by writeListsFile_. Saving to the year is Save this event to history plus the meal's
// SM Meals row. A new meal gets its settings from a past meal or the usual defaults, and can keep
// everyone at their table from a past meal ("Same tables as", for lunch rotations).

SM_RESULT_TABS.push(SMMeals.TAB);
SM_ACTIONS.makeLists = { write: true, run: smApiMakeLists_ };
SM_ACTIONS.saveToYear = { write: true, run: smApiSaveToYear_ };
SM_ACTIONS.newMeal = { write: true, run: smApiNewMeal_ };
SM_ACTIONS.year = { write: false, run: smApiYear_ };
SM_ACTIONS.printList = { write: false, run: smApiPrintList_ };
// Every answer says which meal is in progress, its lists file and status, and the other meals.
SM_STATE_PARTS.push(function (tabs, state) {
  var ev = SMRead.readEvent(tabs['Event'] || SMRead.setupDefaults()['Event']), v = SMMeals.view(SMMeals.read(tabs[SMMeals.TAB]), ev, smMealsContext_(tabs));
  state.meal = v.meal;
  state.meals = v.meals;
});

function smToday_() { return smNow_().slice(0, 10); }
// What SMMeals.view needs besides the meals: the history's meals, SM Seating's fingerprint, today.
function smMealsContext_(tabs) {
  var ev = SMRead.readEvent(tabs['Event'] || SMRead.setupDefaults()['Event']);
  var history = SMMeals.historyMeals({ seatingHistory: SMRead.readSeatingHistory(tabs['Seating history'], ev), waiterHistory: SMRead.readWaiterHistory(tabs['Waiter history'], ev) });
  return { inHistory: history, seatingKey: SMMeals.fingerprint(tabs['SM Seating']), today: smToday_() };
}
// The meals in SM Meals.
function smReadMeals_() {
  var s = smBook_().getSheetByName(SMMeals.TAB);
  return SMMeals.read(s && s.getLastRow() > 0 ? s.getDataRange().getValues() : null);
}
// For a "Same tables as" meal: everyone keeps their table from that meal, in memory, for this
// Sort or Check again. Does nothing for any other meal.
function smSameTables_(model) {
  var meal = SMMeals.current(smReadMeals_(), model.event);
  if (meal.sameTables) SMMeals.applySameTables(model, meal.sameTables);
}
// The settings snapshot for the meal in progress, from the tabs as they are now.
function smSnapshot_(tabs) { return SMMeals.snapshot(SMPanel.state(tabs)); }
// The working list and its checks, with every hand change, as the shared tabs would show them.
function smCurrentLists_(tabs) {
  if (!tabs['SM Seating']) throw new Error('Nobody is seated yet. Sort first, then make the lists.');
  var model = SMRead.readWorkbook(tabs);
  smSameTables_(model);
  var result = SMSeat.checkAgain(model, SMRead.readSeating(tabs['SM Seating']));
  return { model: model, out: SMOutput.allTabs(model, result, false) };
}

// Make the lists (or update them): writes the four shared lists into the meal's lists file, made
// the first time in the signed-in person's Drive. Saves the settings the page sent first.
function smApiMakeLists_(input) {
  if (input.settings) { var saved = smDashSave_(input.settings); if (saved.problems.length) return { problems: saved.problems }; }
  var tabs = smReadTabs_(SM_RESULT_TABS), now = smCurrentLists_(tabs), ev = now.model.event;
  var meals = SMMeals.read(tabs[SMMeals.TAB]), meal = SMMeals.current(meals, ev);
  var file = writeListsFile_(meal.listsId, SMMeals.fileName(ev.name, ev.date), SMLists.tabs(now.out));
  meal.listsId = file.id;
  meal.listsUrl = file.url;
  meal.listsMade = smNow_();
  meal.listsBy = smUserEmail_() || 'Someone signed in';
  meal.seatingKey = SMMeals.fingerprint(tabs['SM Seating']);
  if (meal.status !== SMMeals.SAVED) meal.status = SMMeals.LISTS;
  meal.settings = smSnapshot_(tabs);
  writeMealsTab_(SMMeals.rows(SMMeals.put(meals, meal)));
  var message = (file.created ? 'Made the lists: ' : 'Updated the lists: ') + file.name + '.';
  if (file.lost) message += ' The earlier lists file couldn\'t be opened with this account, so this is a new file. Share it again.';
  return { message: message, lists: { id: file.id, url: file.url, name: file.name, created: file.created } };
}

// Save this meal to the year: its seats and waiters go into the history tabs (replacing its own
// earlier rows), and its SM Meals row says Saved. The first call only asks: the answer is
// { confirm: 'saveToYear', early, replace } and the page sends it again with confirmed: true.
function smApiSaveToYear_(input) {
  var tabs = smReadTabs_(SM_RESULT_TABS), ev = SMRead.readEvent(tabs['Event']);
  if (!tabs['SM Seating']) return { stopped: 'Nobody is seated yet. Sort first, then save the meal to the year.' };
  if (!input.confirmed) return { confirm: 'saveToYear', early: smToday_() < ev.date, replace: smHistoryHas_(ev.name, ev.date), today: smToday_() };
  var counts = smSaveToHistoryNow_().match(/\d+/g) || [0, 0];
  var meals = SMMeals.read(tabs[SMMeals.TAB]), meal = SMMeals.current(meals, ev);
  meal.status = SMMeals.SAVED;
  meal.saved = smNow_();
  meal.settings = smSnapshot_(tabs);
  writeMealsTab_(SMMeals.rows(SMMeals.put(meals, meal)));
  return { message: 'Saved ' + ev.name + ' to the year: ' + counts[0] + ' seats and ' + counts[1] + ' waiters and assistants. The next meal\'s Sort counts them.' };
}

// New meal: { name, date, from, sameTables, saveFirst, dropCurrent }. from is the meal whose
// settings to start from ('' for the usual defaults), sameTables the meal whose tables everyone
// keeps ('' for none). When the meal in progress has a seating that isn't saved to the year, the
// page says whether to save it first or leave it out; without either, the answer is
// { confirm: 'unsaved' }. Then Event, Rules and Tables get the new meal's settings, the last
// meal's SM tabs are removed (its seating is in history, and its lists are in their own file),
// and SM Meals gets the new meal, in progress.
function smApiNewMeal_(input) {
  var tabs = smReadTabs_(SM_RESULT_TABS), ev = SMRead.readEvent(tabs['Event']), meals = SMMeals.read(tabs[SMMeals.TAB]);
  var ctx = smMealsContext_(tabs), history = ctx.inHistory, cur = SMMeals.current(meals, ev);
  var curSaved = cur.status === SMMeals.SAVED || !!history[SMMeals.id(cur.name, cur.date)];
  if (tabs['SM Seating'] && !curSaved && !input.saveFirst && !input.dropCurrent) return { confirm: 'unsaved', name: cur.name };
  // The meal in progress counts as saved for "Same tables as" when it is about to be saved.
  var willSave = !!(tabs['SM Seating'] && !curSaved && input.saveFirst), check = {};
  Object.keys(history).forEach(function (k) { check[k] = history[k]; });
  if (willSave) check[SMMeals.id(cur.name, cur.date)] = { name: cur.name, date: cur.date };
  var problems = SMMeals.newMealProblems(input, meals, ev, check);
  if (problems.length) return { problems: problems };

  // The meal in progress: saved to the year first when asked, and its settings kept either way.
  cur.settings = smSnapshot_(tabs);
  if (willSave) {
    smSaveToHistoryNow_();
    cur.status = SMMeals.SAVED;
    cur.saved = smNow_();
    history[SMMeals.id(cur.name, cur.date)] = { name: cur.name, date: cur.date };
  }
  cur.now = false;
  meals = SMMeals.put(meals, cur);

  // The new meal's settings: a past meal's (this one included), or the usual defaults.
  var name = SMRead.text(input.name), date = SMRead.text(input.date), snap;
  if (input.from) {
    var from = input.from === SMMeals.id(ev.name, ev.date) ? cur : SMMeals.byId(input.from, meals, history);
    snap = from && from.settings;
  } else {
    var d = SMRead.setupDefaults(), defaults = {};
    Object.keys(tabs).forEach(function (k) { defaults[k] = tabs[k]; });
    defaults['Event'] = d['Event']; defaults['Rules'] = d['Rules']; defaults['Tables'] = d['Tables'];
    snap = SMMeals.snapshot(SMPanel.state(defaults));
  }
  if (!snap) return { problems: ['The meal to copy settings from has no saved settings. Pick another, or the usual settings.'] };
  var settings = SMMeals.restore(snap, name, date, SMPanel.state(tabs).tables);
  var e = SMPanel.edits(tabs, settings);
  if (e.problems.length) return { problems: e.problems };
  SM_SETTINGS_TABS.forEach(function (tab) { setSettings_(tab, e.tabs[tab]); });
  clearMealTabs_();

  var same = input.sameTables ? SMMeals.byId(input.sameTables, meals, history) : null;
  var meal = SMMeals.current(meals.filter(function (m) { return !m.now; }), { name: name, date: date });
  meal.status = meal.status === SMMeals.SAVED ? SMMeals.PLANNING : meal.status;
  meal.sameTables = same ? { name: same.name, date: same.date } : null;
  meal.settings = settings;
  writeMealsTab_(SMMeals.rows(SMMeals.put(meals, meal)));
  var chorus = settings.event.seatChorus && !snap.event.seatChorus ? ' Festival Chorus faculty are seated: they eat early only at Candlelight.' : '';
  return { message: 'Started ' + name + '.' + (same ? ' Everyone coming keeps their table from ' + same.name + '; Sort picks the waiters again.' : '') + chorus, started: true };
}

// The year view: every meal, waiter fairness by form, and where the data comes from.
function smApiYear_() {
  var tabs = smReadTabs_(SM_RESULT_TABS), ev = SMRead.readEvent(tabs['Event']), model = null;
  try { model = SMRead.readWorkbook(tabs); } catch (e) { model = null; }
  return { year: SMMeals.year(SMMeals.read(tabs[SMMeals.TAB]), ev, model, smMealsContext_(tabs)) };
}
// The By table list, as blocks, for the page's Print button.
function smApiPrintList_() {
  var now = smCurrentLists_(smReadTabs_(SM_RESULT_TABS)), ev = now.model.event;
  return { print: { title: ev.name, date: ev.date, tables: SMLists.printBlocks(now.out['SM By table']) } };
}
// ======== End of Task 3 ========

// ---------- History ----------

// True when Seating history or Waiter history already has rows for this event.
function smHistoryHas_(eventName, date) {
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']);
  var seats = SMRead.readSeatingHistory(tabs['Seating history'], ev), waits = SMRead.readWaiterHistory(tabs['Waiter history'], ev);
  return SMHistory.hasEvent(seats, eventName, date) || SMHistory.hasEvent(waits, eventName, date);
}
// Removes an event's rows from both history tabs, after the person agreed to replace them.
function smRemoveFromHistory_(eventName, date) {
  var tabs = smReadTabs_();
  rewriteHistory_('Seating history', SMHistory.withoutEvent('Seating history', tabs['Seating history'], eventName, date));
  rewriteHistory_('Waiter history', SMHistory.withoutEvent('Waiter history', tabs['Waiter history'], eventName, date));
}
// Asks before replacing rows of an event already in history. Returns false if the person says no.
function smAskReplace_(eventName, date) {
  if (!smHistoryHas_(eventName, date)) return true;
  var ui = SpreadsheetApp.getUi();
  return smAsk_('History already has ' + eventName + ' on ' + date + '. Replace those rows with this list?', ui.ButtonSet.YES_NO) === ui.Button.YES;
}

function smSaveToHistory_() {
  smEnsureSetup_();
  var ev = SMRead.readEvent(smReadTabs_()['Event']);
  if (!smAskReplace_(ev.name, ev.date)) return 'Nothing saved. History still has the earlier rows for ' + ev.name + ' on ' + ev.date + '.';
  return smWithLock_(smSaveToHistoryNow_);
}
// Saves SM Seating to the history tabs as this event, replacing any earlier rows for it. Call it
// inside the lock, after the person said yes to replacing.
function smSaveToHistoryNow_() {
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']), seating = SMRead.readSeating(tabs['SM Seating']);
  var rows = SMHistory.rowsToSave(seating, ev.name, ev.date);
  if (smHistoryHas_(ev.name, ev.date)) smRemoveFromHistory_(ev.name, ev.date);
  if (rows.seats.length) appendRows_('Seating history', rows.seats);
  if (rows.waiters.length) appendRows_('Waiter history', rows.waiters);
  return 'Saved ' + rows.seats.length + ' seats and ' + rows.waiters.length + ' waiters to history. The next Sort will use them.';
}

function smAddPastEvent_() {
  smEnsureSetup_();
  var tabs = smReadTabs_();
  if (!tabs['Past event']) throw new Error('There is no Past event tab. Paste one past seating list into a tab named Past event, with a Name column (or first and last name columns) and a Table column.');
  var name = smPrompt_('Add a past event to history', 'What was the event called? (for example: Candlelight 2025)');
  if (name === null || name === '') return 'Nothing added. Run it again and type the event\'s name.';
  var dateText = smPrompt_('Add a past event to history', 'What was its date? (YYYY-MM-DD, for example 2025-12-16)');
  if (dateText === null) return 'Nothing added.';
  var date = SMRead.dateKey(dateText);
  if (!date) return 'Nothing added: "' + dateText + '" is not a date like 2025-12-16. Run it again.';
  var model = SMRead.readWorkbook(tabs), past = SMRead.readPastEvent(tabs['Past event'], model.event);
  var res = SMHistory.matchPastEvent(past, model.students, model.adults);
  var rows = SMHistory.pastRows(res.matched, name, date);
  if (!smAskReplace_(name, date)) return 'Nothing added. History still has the earlier rows for ' + name + ' on ' + date + '.';
  smWithLock_(function () {
    if (smHistoryHas_(name, date)) smRemoveFromHistory_(name, date);
    if (rows.seats.length) appendRows_('Seating history', rows.seats);
    if (rows.waiters.length) appendRows_('Waiter history', rows.waiters);
    writeTab_('SM Needs you', SMOutput.needsTab(res.needs));
  });
  return SMOutput.pastEventMessage(res, past.length, name, date);
}

// ---------- Practice data ----------

function smMakePracticeData_() {
  var data = SMPractice.make();
  writePracticeTabs_(data);
  smEnsureSetup_();
  var tabs = smReadTabs_(), ev = SMRead.readEvent(tabs['Event']);
  if (!SMRead.readSeatingHistory(tabs['Seating history'], ev).length && !SMRead.readWaiterHistory(tabs['Waiter history'], ev).length) {
    appendRows_('Seating history', data.history['Seating history'].slice(1));
    appendRows_('Waiter history', data.history['Waiter history'].slice(1));
  }
  setEventValue_('Season', data.event.Season);
  return 'Made practice data: about 350 invented students, the faculty form\'s answers, a Faculty list, absences, and one past dinner in history.\n\n' +
    'Next: Seated Meals > Add a past event to history, with the name ' + data.pastEvent.name + ' and the date ' + data.pastEvent.date + '. Then Sort.';
}

// ---------- Write helpers (the only code that writes) ----------

// Real Google Sheets tabs have a fixed size (1,000 rows and 26 columns when new), and a write past
// it stops with an error. Adds rows or columns at the end first when a write needs them.
function makeRoom_(s, lastRow, lastColumn) {
  var rows = s.getMaxRows(), cols = s.getMaxColumns();
  if (lastRow > rows) s.insertRowsAfter(rows, lastRow - rows);
  if (lastColumn > cols) s.insertColumnsAfter(cols, lastColumn - cols);
}

// Rewrites one SM tab (never SM Run log): clears values and formats, writes the rows in one
// setValues, bolds the header and any section rows, and freezes the header.
function writeTab_(name, tab) {
  if (String(name).indexOf('SM ') !== 0 || name === 'SM Run log') throw new Error('writeTab_ only writes SM tabs other than SM Run log, not "' + name + '".');
  var ss = smBook_(), s = ss.getSheetByName(name) || ss.insertSheet(name);
  var grid = SMOutput.grid(tab.rows);
  s.clearContents();
  s.clearFormats();
  if (grid.length) {
    makeRoom_(s, grid.length, grid[0].length);
    s.getRange(1, 1, grid.length, grid[0].length).setValues(grid);
  }
  var bold = (tab.bold || []).map(function (r) { return 'A' + r + ':' + SMOutput.columnLetter(grid[0].length) + r; });
  if (bold.length) s.getRangeList(bold).setFontWeight('bold');
  s.setFrozenRows(tab.freeze || 1);
}

// Creates a setup tab with its default rows. Does nothing if the tab exists.
function createTabOnce_(name, rows) {
  if (SM_SETUP_TABS.indexOf(name) < 0) throw new Error('createTabOnce_ only creates setup tabs, not "' + name + '".');
  var ss = smBook_();
  if (ss.getSheetByName(name)) return false;
  var s = ss.insertSheet(name), grid = SMOutput.grid(rows);
  makeRoom_(s, grid.length, grid[0].length);
  s.getRange(1, 1, grid.length, grid[0].length).setValues(grid);
  s.getRangeList(['A1:' + SMOutput.columnLetter(grid[0].length) + '1']).setFontWeight('bold');
  s.setFrozenRows(1);
  return true;
}

// Adds rows at the bottom of a history tab or SM Run log. Creates the tab with its header if missing.
function appendRows_(name, rows) {
  if (SM_APPEND_TABS.indexOf(name) < 0) throw new Error('appendRows_ only adds to Seating history, Waiter history and SM Run log, not "' + name + '".');
  var ss = smBook_(), s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    var header = name === 'SM Run log' ? SMOutput.RUN_LOG_HEADERS : SMRead.setupDefaults()[name][0];
    makeRoom_(s, 1, header.length);
    s.getRange(1, 1, 1, header.length).setValues([header]);
    s.getRangeList(['A1:' + SMOutput.columnLetter(header.length) + '1']).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  if (!rows.length) return;
  var grid = SMOutput.grid(rows), start = s.getLastRow() + 1;
  makeRoom_(s, start + grid.length - 1, grid[0].length);
  s.getRange(start, 1, grid.length, grid[0].length).setValues(grid);
}

// Rewrites a history tab after the person agreed to replace one event's rows. This is the only
// time history rows are removed.
function rewriteHistory_(name, rows) {
  if (SM_HISTORY_TABS.indexOf(name) < 0) throw new Error('rewriteHistory_ only rewrites Seating history and Waiter history, not "' + name + '".');
  var s = smBook_().getSheetByName(name);
  if (!s) throw new Error('There is no ' + name + ' tab.');
  var grid = SMOutput.grid(rows);
  s.clearContents();
  if (grid.length) {
    makeRoom_(s, grid.length, grid[0].length);
    s.getRange(1, 1, grid.length, grid[0].length).setValues(grid);
  }
}

// Sets one value in the Event tab (Seed for Sort again, Season for practice data). Adds the row if missing.
function setEventValue_(key, value) {
  if (key !== 'Seed' && key !== 'Season') throw new Error('setEventValue_ only sets Seed or Season, not "' + key + '".');
  var s = smBook_().getSheetByName('Event');
  if (!s) throw new Error('There is no Event tab.');
  var values = s.getDataRange().getValues(), c = SMRead.columnsOf('Event', values, null);
  for (var i = 1; i < values.length; i++) {
    if (SMRead.norm(values[i][c.idx.Key]) === SMRead.norm(key)) { s.getRange(i + 1, c.idx.Value + 1).setValue(SMOutput.safeCell(value)); return; }
  }
  makeRoom_(s, values.length + 1, 3);
  s.getRange(values.length + 1, 1, 1, 3).setValues([[key, SMOutput.safeCell(value), '']]);
}

// Changes single cells, and adds rows at the bottom, in Event, Rules or Tables. Only the dashboard
// uses it, to save what a person picked there. Cells it isn't told about are left alone.
function setSettings_(name, edit) {
  if (SM_SETTINGS_TABS.indexOf(name) < 0) throw new Error('setSettings_ only writes Event, Rules and Tables, not "' + name + '".');
  var s = smBook_().getSheetByName(name);
  if (!s) throw new Error('There is no ' + name + ' tab.');
  edit.cells.forEach(function (c) { s.getRange(c.row, c.col).setValue(SMOutput.safeCell(c.value)); });
  if (!edit.append.length) return;
  var grid = SMOutput.grid(edit.append), start = s.getLastRow() + 1;
  makeRoom_(s, start + grid.length - 1, grid[0].length);
  s.getRange(start, 1, grid.length, grid[0].length).setValues(grid);
}

// Make practice data's own writer. Refuses unless Students and Faculty are empty, so it can never
// overwrite real data.
function writePracticeTabs_(data) {
  if (smHasData_('Students') || smHasData_('Faculty')) throw new Error('Make practice data only runs in a spreadsheet whose Students and Faculty tabs are empty. Make a new blank spreadsheet for practice.');
  var ss = smBook_();
  SM_PRACTICE_TABS.forEach(function (name) {
    var s = ss.getSheetByName(name) || ss.insertSheet(name), grid = SMOutput.grid(data.tabs[name]);
    s.clearContents();
    s.clearFormats();
    makeRoom_(s, grid.length, grid[0].length);
    s.getRange(1, 1, grid.length, grid[0].length).setValues(grid);
    s.getRangeList(['A1:' + SMOutput.columnLetter(grid[0].length) + '1']).setFontWeight('bold');
    s.setFrozenRows(1);
  });
}

// ======== Task 2 write helpers: rows in Not attending and Locked seats ========
var SM_PEOPLE_TABS = ['Not attending', 'Locked seats'];

// Adds rows at the bottom of Not attending or Locked seats. plan is SMAttendance.rowsFor's answer:
// { addMeal (write a Meal header first), header, rows }. Never touches the rows already there.
function addPeopleRows_(name, plan) {
  if (SM_PEOPLE_TABS.indexOf(name) < 0) throw new Error('addPeopleRows_ only adds to Not attending and Locked seats, not "' + name + '".');
  var s = smBook_().getSheetByName(name);
  if (!s) throw new Error('There is no ' + name + ' tab. Run any Seated Meals menu item once to create it.');
  if (s.getLastRow() === 0 || plan.addMeal) {
    makeRoom_(s, 1, plan.header.length);
    s.getRange(1, 1, 1, plan.header.length).setValues([plan.header]);
    s.getRangeList(['A1:' + SMOutput.columnLetter(plan.header.length) + '1']).setFontWeight('bold');
  }
  if (!plan.rows.length) return;
  var grid = SMOutput.grid(plan.rows), start = s.getLastRow() + 1;
  makeRoom_(s, start + grid.length - 1, grid[0].length);
  s.getRange(start, 1, grid.length, grid[0].length).setValues(grid);
}

// Removes rows (numbers counted from 1, never the header) from Not attending or Locked seats,
// bottom first so the numbers stay right.
function removePeopleRows_(name, rowNumbers) {
  if (SM_PEOPLE_TABS.indexOf(name) < 0) throw new Error('removePeopleRows_ only removes from Not attending and Locked seats, not "' + name + '".');
  var s = smBook_().getSheetByName(name);
  if (!s) throw new Error('There is no ' + name + ' tab.');
  rowNumbers.map(Number).filter(function (n, i, all) { return n > 1 && n <= s.getLastRow() && all.indexOf(n) === i; })
    .sort(function (a, b) { return b - a; }).forEach(function (n) { s.deleteRow(n); });
}
// ======== End of Task 2 write helpers ========

// ======== Task 3 write helpers: SM Meals and the lists file ========

// Rewrites SM Meals, the program's own list of the year's meals. Every cell is plain text, so
// Sheets never turns a date or a file ID into something else.
function writeMealsTab_(rows) {
  if (!rows.length || rows[0].join('|') !== SMMeals.HEADERS.join('|')) throw new Error('writeMealsTab_ only writes SM Meals, with its own columns.');
  var ss = smBook_(), s = ss.getSheetByName(SMMeals.TAB) || ss.insertSheet(SMMeals.TAB), grid = SMOutput.grid(rows);
  s.clearContents();
  makeRoom_(s, grid.length, grid[0].length);
  var range = s.getRange(1, 1, grid.length, grid[0].length);
  range.setNumberFormat('@');
  range.setValues(grid);
  s.getRangeList(['A1:' + SMOutput.columnLetter(grid[0].length) + '1']).setFontWeight('bold');
  s.setFrozenRows(1);
}

// Makes the meal's lists file, or updates it when fileId opens. Writes only the four shared
// lists (By first name, By form, By table, Faculty) and refuses anything else, removes the empty
// tab a new spreadsheet starts with, and makes each list ready to print in Pomfret's look
// (SMLists.LOOK): a frozen header row in crimson with white bold words, light paper banding, bold
// table or form rows, bold table numbers, and column widths. The file is the signed-in
// person's, in their Drive, shared with nobody: sharing is their own step in Google's Share box.
// Returns { id, url, name, created, lost } (lost: fileId was given but couldn't be opened).
function writeListsFile_(fileId, name, lists) {
  var problems = SMLists.problems(lists);
  if (problems.length) throw new Error('writeListsFile_ only writes the four shared lists. ' + problems.join(' '));
  var book = null, created = false, lost = false;
  if (fileId) { try { book = SpreadsheetApp.openById(fileId); } catch (e) { book = null; lost = true; } }
  if (!book) { book = SpreadsheetApp.create(name); created = true; }
  else if (book.getName() !== name) book.rename(name);
  SMLists.TAB_NAMES.forEach(function (tabName) {
    var tab = lists[tabName], s = book.getSheetByName(tabName) || book.insertSheet(tabName), grid = SMOutput.grid(tab.rows);
    s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).getBandings().forEach(function (b) { b.remove(); });
    s.clear();
    makeRoom_(s, grid.length, grid[0].length);
    var look = SMLists.LOOK, all = s.getRange(1, 1, grid.length, grid[0].length), header = s.getRange(1, 1, 1, grid[0].length);
    all.setValues(grid);
    all.applyRowBanding().setHeaderRowColor(look.header).setFirstRowColor(look.firstRow).setSecondRowColor(look.secondRow);
    header.setBackground(look.header);
    header.setFontColor(look.headerText);
    var bold = tab.bold.map(function (r) { return 'A' + r + ':' + SMOutput.columnLetter(grid[0].length) + r; });
    s.getRangeList(bold).setFontWeight('bold');
    var tableCol = SMLists.tableColumn(tabName);
    if (tableCol && grid.length > 1) s.getRange(2, tableCol, grid.length - 1, 1).setFontWeight('bold');
    s.setFrozenRows(1);
    tab.widths.forEach(function (w, i) { s.setColumnWidth(i + 1, w); });
  });
  book.getSheets().forEach(function (s) {
    if (SMLists.TAB_NAMES.indexOf(s.getName()) < 0 && s.getLastRow() === 0) book.deleteSheet(s);
  });
  return { id: book.getId(), url: book.getUrl(), name: book.getName(), created: created, lost: lost };
}

// Removes the last meal's SM tabs (SM Seating, the four shared tabs, SM Check, SM Needs you)
// when a new meal starts, after the person chose to save that meal to the year or leave it out.
// Its seating is in history when saved, and its lists are in their own file.
function clearMealTabs_() {
  var ss = smBook_();
  SMOutput.TAB_ORDER.forEach(function (name) {
    if (name.indexOf('SM ') !== 0) throw new Error('clearMealTabs_ only removes SM tabs, not "' + name + '".');
    var s = ss.getSheetByName(name);
    if (s) ss.deleteSheet(s);
  });
}
// ======== End of Task 3 write helpers ========
