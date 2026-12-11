'use strict';
// What the dashboard page sends with an action (app.js, SM.changes): only the settings the person
// changed on the page, as { key: { was, now } }, and state.loaded, the fingerprint of the Event,
// Rules and Tables tabs the page was drawn from. A test changes a copy of a state's settings
// (settingsOf) the way a person would, then sends it with sent().
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadCore } = require('./core.cjs');
const { SMPanel } = loadCore();

const DASHBOARD = path.join(__dirname, '..', '..', 'apps-script', 'dashboard');

// The settings a state shows, as the page keeps them.
function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
// The input for an action: what changed from state to settings (nothing, when settings is left
// out), the state's fingerprint, and anything in more.
function sent(state, settings, more) {
  const changes = JSON.parse(JSON.stringify(SMPanel.changes(state, settings || settingsOf(state))));
  return Object.assign({ changes, loaded: state.loaded }, more || {});
}

// The page's scripts (app.js, then the views) in the order index.html includes them.
function pageScripts() {
  const index = fs.readFileSync(path.join(DASHBOARD, 'index.html'), 'utf8');
  return [...index.matchAll(/\/\*! include (\S+\.js) \*\//g)].map(m => path.join(DASHBOARD, m[1]));
}

// The page itself (app.js and the views) in a sandbox, talking to a fake spreadsheet (from
// loadBundle) the way google.script.run does: each call answers a moment later, as text. Nothing
// is drawn: SM.render does nothing, so a test reads SM's own state (SM.draft, SM.stale, SM.notice)
// and the HTML a view returns. Returns { SM, calls (the actions sent), fatal (errors shown),
// click(action, attrs) (a click on a button with that data-action and those attributes),
// frame() (the whole page as SM.render draws it: the top bar, the steps and the screen) }.
function openPage(b) {
  const nothing = () => {}, none = () => null, listeners = {}, frame = { innerHTML: '' };
  const document = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    getElementById: id => (id === 'frame' ? frame : null), querySelector: none, querySelectorAll: () => [],
    body: { getAttribute: none, contains: () => false }, activeElement: null, execCommand: nothing
  };
  const calls = [];
  function runner() {
    let ok = nothing, fail = nothing;
    const r = {
      withSuccessHandler(f) { ok = f; return r; },
      withFailureHandler(f) { fail = f; return r; },
      SM_api(action, json) {
        calls.push(action);
        setImmediate(() => { let out; try { out = b.context.SM_api(action, json); } catch (e) { fail(e); return; } ok(out); });
      }
    };
    return r;
  }
  const google = { script: { get run() { return runner(); } } };
  const context = vm.createContext({ document, window: { scrollTo: nothing }, navigator: {}, google, setTimeout, clearTimeout, setImmediate, console, Promise });
  for (const file of pageScripts()) vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  const SM = context.SM, fatal = [], draw = SM.render;
  SM.render = nothing;
  SM.toast = nothing;
  SM.fatal = (kind, message) => { fatal.push([kind, message]); };
  function click(action, attrs = {}) {
    const el = { disabled: false, closest: none, getAttribute: n => (n === 'data-action' ? action : n in attrs ? String(attrs[n]) : null) };
    listeners.click({ target: { closest: sel => (sel === '[data-action]' ? el : null) }, preventDefault: nothing });
  }
  return { SM, calls, fatal, click, frame: () => { draw(); return frame.innerHTML; } };
}

module.exports = { settingsOf, sent, openPage, pageScripts };
