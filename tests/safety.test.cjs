'use strict';
// Safety: no network, mail, Drive, Docs or Forms; no Node or browser globals or newer JavaScript in
// the Apps Script code; Sheets and the other Apps Script services only in Main.gs, each only in
// the functions named below; writes only in the write helpers; and no school emails or Google
// Docs links in any tracked file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const CORE = fs.readdirSync(path.join(root, 'core')).filter(f => f.endsWith('.js')).map(f => 'core/' + f);
const GS = fs.readdirSync(path.join(root, 'apps-script')).filter(f => f.endsWith('.gs')).map(f => 'apps-script/' + f);
const PASTE = 'paste-into-apps-script/SeatedMeals.gs';
const WRITE_HELPERS = ['writeTab_', 'createTabOnce_', 'appendRows_', 'rewriteHistory_', 'setEventValue_', 'setSettings_', 'writePracticeTabs_', 'makeRoom_'];
// Write helpers that tasks 2 and 3 of the web dashboard add, in their own sections of Main.gs.
// Each refuses every tab but its own: Not attending and Locked seats rows (task 2), SM Meals, the
// lists file's four shared tabs, and removing the last meal's SM tabs when a new meal starts (task 3).
const TASK2_WRITE_HELPERS = ['addPeopleRows_', 'removePeopleRows_'];
const TASK3_WRITE_HELPERS = ['writeMealsTab_', 'writeListsFile_', 'clearMealTabs_'];
const ALL_WRITE_HELPERS = WRITE_HELPERS.concat(TASK2_WRITE_HELPERS, TASK3_WRITE_HELPERS);
// Where in Main.gs each Apps Script service may be used. Anywhere else is a test failure.
const ONLY_IN = [
  [/\bSpreadsheetApp\.getActiveSpreadsheet\b/, 'getActiveSpreadsheet', ['smBook_', 'smRememberBook_']],
  [/\bSpreadsheetApp\.openById\b/, 'SpreadsheetApp.openById', ['smBook_', 'writeListsFile_']],
  [/\bSpreadsheetApp\.create\b/, 'SpreadsheetApp.create', ['writeListsFile_']],
  [/\bgetUi\(/, 'getUi (menu paths only; the web app has none)', ['onOpen', 'smRun_', 'smAsk_', 'smPrompt_', 'smSort_', 'smAskReplace_', 'SM_openDashboard', 'SM_getDashboardLink']],
  [/\bPropertiesService\b/, 'PropertiesService', ['smBook_', 'smRememberBook_']],
  [/\bLockService\b/, 'LockService', ['smWithLock_']],
  [/\bScriptApp\b/, 'ScriptApp', ['smWebAppUrl_']],
  [/\bSession\.get(Active|Effective)User\b/, 'the signed-in person', ['smUserEmail_']]
];
const MAIN_START = 'Seated Meals: the Google Sheets side.';
const { DASHBOARD_START } = require('../scripts/build-apps-script.cjs');
// The paste file ends with the dashboard page as text. That part runs in the browser, not in Apps
// Script, so it has its own rules (tests/dashboard.test.cjs) and is left out of the scans here.
function scriptPart(paste) {
  const at = paste.indexOf(DASHBOARD_START);
  assert.ok(at > 0, 'the paste file ends with the dashboard page');
  return paste.slice(0, paste.lastIndexOf('\n', at));
}

// Blanks out comments but keeps strings, regex literals and line numbers, so findings name the
// right line.
function stripComments(src) {
  let out = '', i = 0, quote = null, prev = '';
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += n || ''; i += 2; continue; }
      if (c === quote || (quote !== '`' && c === '\n')) quote = null;
      i++; continue;
    }
    if (c === '/' && n === '*') { const end = src.indexOf('*/', i + 2); const chunk = src.slice(i, end < 0 ? src.length : end + 2); out += chunk.replace(/[^\n]/g, ' '); i += chunk.length; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '/' && /[(,=:[!&|?{};]/.test(prev)) {
      // A regex literal: copy it through to its closing slash.
      let j = i + 1, inClass = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true; else if (src[j] === ']') inClass = false; else if (src[j] === '/' && !inClass) break;
        j++;
      }
      out += src.slice(i, j + 1); i = j + 1; prev = '/'; continue;
    }
    out += c;
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out;
}
function findings(rel, text, patterns) {
  const out = [];
  stripComments(text).split('\n').forEach((line, i) => patterns.forEach(([re, what]) => { if (re.test(line)) out.push(rel + ':' + (i + 1) + ' ' + what + ': ' + line.trim().slice(0, 120)); }));
  return out;
}

const BANNED = [
  [/\bUrlFetchApp\b/, 'UrlFetchApp'], [/\bMailApp\b/, 'MailApp'], [/\bGmailApp\b/, 'GmailApp'], [/\bDriveApp\b/, 'DriveApp'],
  [/\bDocumentApp\b/, 'DocumentApp'], [/\bFormApp\b/, 'FormApp'], [/\bCalendarApp\b/, 'CalendarApp'], [/\bSlidesApp\b/, 'SlidesApp'],
  [/\bContactsApp\b/, 'ContactsApp'], [/\bCacheService\b/, 'CacheService'], [/\bJdbc\b/, 'Jdbc'], [/\bDrive\.(Files|Permissions|Drives)\b/, 'the Drive service'],
  [/\bScriptApp\.(newTrigger|getProjectTriggers|deleteTrigger)\b/, 'triggers'], [/\b(addEditor|addEditors|addViewer|addViewers|removeEditor|removeViewer|setSharing)\(/, 'sharing'],
  [/https?:\/\//, 'a web address'], [/\bfetch\(/, 'fetch('],
  [/\brequire\(/, 'require('], [/\bmodule\.exports\b/, 'module.exports'], [/\bprocess\./, 'process'], [/\bBuffer\b/, 'Buffer'], [/\b__dirname\b/, '__dirname'],
  [/\bwindow\./, 'window'], [/\bdocument\./, 'document'], [/\bglobalThis\b/, 'globalThis'], [/\bsetTimeout\(/, 'setTimeout'], [/\bsetInterval\(/, 'setInterval'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'], [/\bconsole\./, 'console'],
  [/\?\.[^\d]/, 'optional chaining (?.)'], [/\?\?/, '?? operator'], [/\bclass\s+\w+/, 'a class'], [/Object\.groupBy/, 'Object.groupBy'], [/\.toSorted\(/, '.toSorted('],
  [/\.findLast\(/, '.findLast('], [/\.at\(/, '.at('], [/\.replaceAll\(/, '.replaceAll('], [/\bstructuredClone\b/, 'structuredClone'],
  [/\bMath\.random\b/, 'Math.random'], [/\bDate\.now\b/, 'Date.now'], [/\binstanceof\s+Date\b/, 'instanceof Date'],
  [/\bTODO\b|\bFIXME\b/, 'a TODO or FIXME']
];
const WRITES = /\.(setValues?|appendRow|clear|clearContents|clearFormats|deleteRows?|deleteColumns?|insertSheet|deleteSheet|insertRows(?:After|Before)?|insertColumns(?:After|Before)?)\(/;

test('the Apps Script code uses no network, mail, Drive, Docs, Forms, globals or newer JavaScript', () => {
  const all = [];
  for (const rel of CORE.concat(GS)) all.push(...findings(rel, read(rel), BANNED));
  all.push(...findings(PASTE, scriptPart(read(PASTE)), BANNED));
  assert.deepEqual(all, []);
});

test('only Main.gs touches SpreadsheetApp, the clock or any other Apps Script service', () => {
  const all = [];
  const services = [[/\bSpreadsheetApp\b/, 'SpreadsheetApp'], [/\bnew Date\(\s*\)/, 'the clock'], [/\b(Session|Utilities|LockService|PropertiesService|ScriptApp|HtmlService)\b/, 'an Apps Script service']];
  for (const rel of CORE.concat(GS.filter(f => !f.endsWith('Main.gs')))) all.push(...findings(rel, read(rel), services));
  const paste = scriptPart(read(PASTE)), start = paste.indexOf(MAIN_START);
  assert.ok(start > 0, 'the paste file contains Main.gs');
  all.push(...findings(PASTE + ' (before Main.gs)', paste.slice(0, start), services));
  assert.deepEqual(all, []);
});

// Which function each line of Main.gs is in: '' for lines at the top level.
function linesWithFunction(text) {
  let current = '';
  return stripComments(text).split('\n').map((line, i) => {
    const m = line.match(/^function (\w+)\(/);
    if (m) current = m[1];
    else if (/^\S/.test(line) && !/^}/.test(line)) current = '';
    return { n: i + 1, line, fn: current };
  });
}
function mainParts() {
  const paste = scriptPart(read(PASTE));
  return [['apps-script/Main.gs', read('apps-script/Main.gs')], [PASTE + ' (Main.gs part)', paste.slice(paste.indexOf(MAIN_START))]];
}

test('every write is inside a write helper', () => {
  const all = [];
  for (const rel of CORE.concat(GS.filter(f => !f.endsWith('Main.gs')))) all.push(...findings(rel, read(rel), [[WRITES, 'a write method']]));
  const paste = scriptPart(read(PASTE));
  all.push(...findings(PASTE + ' (before Main.gs)', paste.slice(0, paste.indexOf(MAIN_START)), [[WRITES, 'a write method']]));
  for (const [rel, text] of mainParts()) {
    for (const { n, line, fn } of linesWithFunction(text)) {
      if (WRITES.test(line) && ALL_WRITE_HELPERS.indexOf(fn) < 0) all.push(rel + ':' + n + ' write outside the write helpers (in ' + (fn || 'top level') + '): ' + line.trim());
    }
  }
  assert.deepEqual(all, []);
  assert.ok(WRITE_HELPERS.every(h => new RegExp('^function ' + h + '\\(', 'm').test(read('apps-script/Main.gs'))), 'every write helper exists');
});

test('each Apps Script service is used only in the functions allowed to use it', () => {
  const all = [];
  for (const [rel, text] of mainParts()) {
    for (const { n, line, fn } of linesWithFunction(text)) {
      for (const [re, what, allowed] of ONLY_IN) if (re.test(line) && allowed.indexOf(fn) < 0) all.push(rel + ':' + n + ' ' + what + ' in ' + (fn || 'top level') + ': ' + line.trim());
    }
  }
  assert.deepEqual(all, []);
  // The tasks' write helpers are allowed above only if they also stay write helpers.
  for (const h of TASK2_WRITE_HELPERS.concat(TASK3_WRITE_HELPERS)) assert.ok(ALL_WRITE_HELPERS.includes(h));
});

test('the only Script Property is the main spreadsheet\'s ID', () => {
  const main = stripComments(read('apps-script/Main.gs'));
  const uses = [...main.matchAll(/\.(getProperty|setProperty|deleteProperty|setProperties|deleteAllProperties|getProperties)\(([^)]*)\)/g)].map(m => m[1] + '(' + m[2].split(',')[0].trim() + ')');
  assert.ok(uses.length >= 2, 'smBook_ reads it and smRememberBook_ saves it');
  assert.deepEqual([...new Set(uses)].sort(), ['getProperty(SM_BOOK_KEY)', 'setProperty(SM_BOOK_KEY)']);
  assert.match(main, /var SM_BOOK_KEY = 'SM_SPREADSHEET_ID';/);
});

test('no file says @OnlyCurrentDoc any more: the web app opens the spreadsheet by its ID', () => {
  for (const rel of ['apps-script/Main.gs', PASTE]) assert.ok(!/@OnlyCurrentDoc/.test(read(rel)), rel);
});

test('no tracked file has a school email address or a Google Docs or Sheets link', () => {
  let tracked;
  try { tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean); }
  catch (e) { tracked = []; }
  assert.ok(tracked.length > 10, 'git ls-files lists the repo');
  const domain = new RegExp('@' + 'pomfret\\.org', 'i'), docs = new RegExp('docs\\.' + 'google\\.com', 'i');
  const bad = [];
  for (const rel of tracked) {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    if (domain.test(text)) bad.push(rel + ': school email domain');
    if (docs.test(text)) bad.push(rel + ': Google Docs or Sheets link');
  }
  assert.deepEqual(bad, []);
});

test('the comment stripper keeps code and drops comments', () => {
  assert.equal(stripComments('a // UrlFetchApp\nb /* MailApp */ c').replace(/\s+/g, ' ').trim(), 'a b c');
  assert.match(stripComments("var s = 'http://x'; // y"), /http:\/\/x/);
  assert.match(stripComments('var r = /a\\/\\/b/; // z'), /a\\\/\\\/b/);
});
