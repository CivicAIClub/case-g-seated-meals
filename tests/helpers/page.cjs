'use strict';
// What the dashboard page sends with an action (app.js, SM.changes): only the settings the person
// changed on the page, as { key: { was, now } }, and state.loaded, the fingerprint of the Event,
// Rules and Tables tabs the page was drawn from. A test changes a copy of a state's settings
// (settingsOf) the way a person would, then sends it with sent().
const { loadCore } = require('./core.cjs');
const { SMPanel } = loadCore();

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

module.exports = { settingsOf, sent };
