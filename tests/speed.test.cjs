'use strict';
// The dashboard's Sort goes through SM_api like every other button. On practice data (about 350
// students and 60 faculty) it has to finish well inside Apps Script's limits, so this checks it
// takes under 5 seconds in Node. Every name and email is invented.

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');

const LIMIT_MS = 5000;

function webApp() {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  return b;
}
function settingsOf(state) {
  return { event: Object.assign({}, state.event), rules: state.rules.map(r => ({ id: r.id, on: r.on, value: r.value })), tables: state.tables.map(t => ({ num: t.num, inUse: t.inUse })) };
}
function timedSort(b, change) {
  const s = settingsOf(b.api('load').state);
  if (change) change(s);
  const start = Date.now();
  const r = b.api('sort', { settings: s, replace: true });
  const ms = Date.now() - start;
  assert.equal(r.stopped, undefined, r.stopped);
  assert.equal(r.problems, undefined, JSON.stringify(r.problems));
  assert.ok(r.state.last && r.state.last.check.length > 0, 'the sort wrote its checks');
  return ms;
}

test('Sort through SM_api on practice data finishes in under 5 seconds (Mixed)', () => {
  const ms = timedSort(webApp());
  assert.ok(ms < LIMIT_MS, 'Mixed sort took ' + ms + ' ms');
});

test('Sort through SM_api on practice data finishes in under 5 seconds (Together by advisory)', () => {
  const ms = timedSort(webApp(), s => { s.event.sort = 'Together'; s.event.togetherBy = 'Advisory'; });
  assert.ok(ms < LIMIT_MS, 'Together sort took ' + ms + ' ms');
});
