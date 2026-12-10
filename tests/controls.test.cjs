'use strict';
// On and off, obvious by shape and word (Dec 10), and the small fixes. These draw the real
// screens (app.js and the views, in a sandbox, against the fake spreadsheet) and read the
// stylesheet: every switch has its "On"/"Off" word, every checkbox is a box that turns crimson
// with a check mark, every choice card has a round dot and a 2 px crimson edge when picked, and
// on Set up a table that is set is a solid ink circle while one not set is a dashed circle. The
// screenshots in docs/screens show them; npm run preview /kit shows each in both states.
// Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { core } = require('./helpers/fixtures.cjs');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { openPage, pageScripts, sent } = require('./helpers/page.cjs');
const { STYLES } = require('../scripts/contrast.cjs');
const { SMRead, SMPanel } = core;

const css = fs.readFileSync(STYLES, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// The declarations of one exact selector in styles.css, joined.
function rule(selector) {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1].split(',').map(s => s.trim()).includes(selector)).map(m => m[2]);
  assert.ok(found.length, 'styles.css has ' + selector);
  return found.join(';').replace(/\s+/g, ' ');
}

async function screens(o = {}) {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  if (o.away) {
    const f = b.sheet('Faculty');
    f.getRange(f.getLastRow() + 1, 1, 1, 9).setValues([['11/01/2026 9:00:00', 'jules.twiceford@example.org', 'Twiceford, Jules', 'YES', 'NO', '0', 'I will be away that week', '', '']]);
    f.getRange(f.getLastRow() + 1, 1, 1, 9).setValues([['11/05/2026 9:00:00', 'jules.twiceford@example.org', 'Twiceford, Jules', 'YES', 'NO', '0', '', 'Anyone', '']]);
    f.getRange(f.getLastRow() + 1, 1, 1, 9).setValues([['11/03/2026 9:00:00', 'quill.awayton@example.org', 'Awayton, Quill', 'YES', 'NO', '0', '', 'I will be on paternity leave', '']]);
  }
  const page = openPage(b);
  await page.SM.api('load');
  if (o.sorted) await page.SM.run('sort', { note: 'test' });
  const SM = page.SM;
  return { b, page, SM, render: name => SM.views[name].render(SM.state, SM.draft) };
}

test('every switch says On or Off beside it, and an off rule is quieter with Off beside it', async () => {
  const { SM, render } = await screens();
  SM.draft.rules[5].on = false;
  const html = render('setup');
  const switches = html.match(/<input[^>]*role="switch"[^>]*>/g);
  assert.equal(switches.length, SM.draft.rules.length + 3, 'each rule and the three faculty settings');
  assert.equal((html.match(/role="switch"[^>]*><span class="switch-word" aria-hidden="true"><\/span>/g) || []).length, switches.length, 'the word right after each switch');
  const row = html.match(new RegExp('<li class="rank-row[^"]*" data-rank="5">[\\s\\S]*?</li>'))[0];
  assert.match(row, /class="rank-row is-off"/);
  assert.doesNotMatch(row, /checked/);
  // The word comes from the stylesheet, so it follows a click at once.
  assert.match(rule('.switch-word::before'), /content: "Off"/);
  assert.match(rule('.switch:checked + .switch-word::before'), /content: "On"/);
  // On: a crimson track with the knob at the right. Off: a white track, a gray edge, the knob at the left.
  assert.match(rule('.switch'), /border: 1px solid var\(--muted\); background: var\(--white\)/);
  assert.match(rule('.switch::after'), /left: 3px/);
  assert.match(rule('.switch:checked'), /background: var\(--crimson\); border-color: var\(--crimson\)/);
  assert.match(rule('.switch:checked::after'), /transform: translateX\(18px\)/);
  // An off rule's words are the quieter gray, which reads at 4.5:1 or better on white (look.test).
  assert.match(rule('.rank-row.is-off .rank-text'), /color: var\(--muted\)/);
  // Gray means off and nothing else: a rule that is on but waits for the other sort (Split groups,
  // with Mix the forms) keeps ink words, so it doesn't look off (found in the Check thread).
  assert.doesNotMatch(css, /\.is-idle \.rank-(text|num)/);
});

test('checkboxes: an empty white box with an ink edge, or a crimson box with a white check mark', async () => {
  const { SM, render } = await screens();
  SM.draft.event.waiterForms = SM.state.choices.forms.slice(0, 2);
  const html = render('setup');
  const chips = html.match(/<label class="chip[^"]*"><input[^>]*>/g);
  assert.equal(chips.length, SM.state.choices.forms.length * 2);
  for (const c of chips) assert.match(c, /type="checkbox" class="checkbox"/);
  assert.equal(chips.filter(c => /checked/.test(c)).length, SM.state.choices.forms.length + 2, 'all assistants, two waiter forms');
  assert.match(rule('.checkbox'), /border: 1px solid var\(--ink\); border-radius: var\(--corner\); background: var\(--white\)/);
  assert.match(rule('.checkbox:checked'), /background: var\(--crimson\); border-color: var\(--crimson\)/);
  assert.match(rule('.checkbox:checked::after'), /border: solid var\(--white\); border-width: 0 2px 2px 0/);
});

test('choice cards: the one picked has a 2 px crimson edge and a filled dot', async () => {
  const { render } = await screens();
  const html = render('setup');
  const cards = html.match(/<label class="choice[^"]*"><input[^>]*>/g);
  assert.equal(cards.length, 2);
  assert.match(cards[0], /^<label class="choice is-on"><input type="radio" class="radio"[^>]*checked/);
  assert.match(cards[1], /^<label class="choice"><input type="radio" class="radio"/);
  assert.doesNotMatch(cards[1], /checked/);
  assert.match(rule('.choice.is-on'), /border: 2px solid var\(--crimson\)/);
  assert.match(rule('.choice'), /border: 1px solid var\(--faint\)/);
  assert.match(rule('.radio'), /border: 1px solid var\(--ink\); border-radius: 50%; background: var\(--white\)/);
  assert.match(rule('.radio:checked::after'), /background: var\(--crimson\)/);
});

test('every checkbox and radio on every screen is drawn as one of these', () => {
  for (const file of pageScripts()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/<input type="(checkbox|radio)"([^>]*)/g)) {
      const cls = /class="(\w+)"/.exec(m[2]);
      assert.ok(cls && (m[1] === 'radio' ? ['radio'] : ['checkbox', 'switch']).includes(cls[1]), path.basename(file) + ': ' + m[0].slice(0, 80));
    }
    for (const m of text.matchAll(/type: '(checkbox|radio)'([^}]*)/g)) assert.match(m[2], /class: '(checkbox|switch|radio)'/, path.basename(file) + ': ' + m[0].slice(0, 80));
  }
  assert.doesNotMatch(css, /accent-color/, 'no browser-drawn boxes left');
});

test('Set up\'s room: a table that is set is a solid ink circle, one not set a dashed circle, and the legend says both', async () => {
  const { SM, render } = await screens();
  const off = SM.draft.tables.find(t => !t.inUse), on = SM.draft.tables.find(t => t.inUse);
  const html = render('setup');
  assert.match(html, new RegExp('class="tbl is-set"[^>]*data-table="' + on.num + '"'));
  assert.match(html, new RegExp('class="tbl is-off"[^>]*data-table="' + off.num + '"'));
  assert.match(html, /<i class="is-set"><\/i>Set: a solid circle/);
  assert.match(html, /<i class="is-off"><\/i>Not set: a dashed circle/);
  assert.match(rule('.tbl.is-set'), /background: var\(--ink\); border-color: var\(--ink\); color: var\(--white\)/);
  assert.match(rule('.tbl.is-off'), /border-style: dashed; border-color: var\(--faint\); color: var\(--muted\)/);
  assert.match(rule('.room-legend i.is-set'), /background: var\(--ink\)/);
});

test('People lists faculty who wrote they\'re not coming, with their words, an earlier answer\'s date, and Seat them anyway', async () => {
  const { SM, render } = await screens({ away: true });
  // Just the card, so a failure shows only it.
  const card = () => { const h = render('people'), i = h.indexOf('<section class="card" aria-label="Not coming, from what they wrote">'); return i < 0 ? '' : h.slice(i, h.indexOf('</section>', i)); };
  let html = card();
  assert.match(html, /<h2>Not coming, from what they wrote<\/h2>/);
  assert.match(html, /Awayton, Quill<\/div><div class="meta">&#34;I will be on paternity leave&#34;<\/div>/);
  assert.match(html, /Twiceford, Jules<\/div><div class="meta">&#34;I will be away that week&#34; · in an earlier answer, \w+, Nov 1, 2026<\/div>/);
  assert.equal((html.match(/data-action="seatAnyway"/g) || []).length, 2);
  // Seat them anyway: the row says so and offers Leave them out.
  const quill = SM.state.attendance.away.find(a => /Awayton/.test(a.name));
  await SM.run('seatAnyway', { id: quill.id, seat: true });
  html = card();
  assert.match(html, /Seated anyway/);
  assert.equal((html.match(/data-action="leaveOut"/g) || []).length, 1);
});

test('Share: The lists, Print and After the meal each have the same heading with its rule', async () => {
  const { SM, render } = await screens({ sorted: true });
  const heads = html => [...html.matchAll(/<section class="card"[^>]*><div class="card-head"><div><h2>([^<]+)<\/h2>/g)].map(m => m[1]);
  assert.deepEqual(heads(render('share')), ['The lists', 'Print', 'After the meal']);
  await SM.run('makeLists');
  assert.deepEqual(heads(render('share')), ['The lists', 'Print', 'After the meal'], 'with the lists made too');
  assert.match(rule('.card-head'), /border-bottom: var\(--section-rule\)/);
});

test('the busy button says what is happening, in plain words', async () => {
  const { SM, render } = await screens({ sorted: true });
  SM.busy = 'sort';
  assert.match(render('seating'), /Sorting, about 15 seconds/);
  SM.busy = 'makeLists';
  assert.match(render('share'), /Making the lists, about 15 seconds/);
  SM.busy = '';
  for (const k of ['load', 'sort', 'shuffle', 'checkAgain', 'makeLists', 'saveToYear', 'printList', 'newMeal', 'seatAnyway', 'move']) assert.ok(SM.BUSY_WORDS[k], k);
});

test('counts say "1 table", never "1 tables"', async () => {
  for (const [n, out] of [[0, '0 tables'], [1, '1 table'], [2, '2 tables']]) assert.equal(SMRead.plural(n, 'table'), out);
  assert.equal(SMRead.plural(1, 'person', 'people'), '1 person');
  const { SM } = await screens();
  assert.equal(SM.plural(1, 'table'), '1 table');
  assert.match(SM.stats([[1, 'tables'], [1, 'seats']]), />1<\/[^>]+>\s*table</);
  assert.doesNotMatch(SM.stats([[1, 'tables'], [1, 'seats']]), /\btables\b|\bseats\b/);
  assert.doesNotMatch(SM.figures([[1, 'tables'], [1, 'students']]), /\btables\b|\bstudents\b/);
  // A sort at one table.
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  const state = b.api('load').state;
  const one = { event: Object.assign({}, state.event, { seats: 30, adults: 1 }), rules: state.rules, tables: state.tables.map(t => ({ num: t.num, inUse: t.num === state.tables[0].num })) };
  const r = b.api('sort', sent(state, one, { note: 'test' }));
  if (r.message) assert.doesNotMatch(r.message, /\b1 (tables|seats|students|rules)\b/);
  for (const p of r.problems || []) assert.doesNotMatch(p, /\b1 (tables|seats|people|students)\b/);
  // 30 seats for everyone coming: Sort stops before writing (the Check thread), and says so per table.
  if (r.stopped) assert.match(r.stopped, /seats at 1 table\./);
  assert.ok(r.message || r.stopped || (r.problems && r.problems.length));
});

test('the script refuses dates that don\'t exist', () => {
  for (const bad of ['2026-02-30', '2026-02-29', '2027-04-31', '2026-13-01', '2026-00-10']) assert.equal(SMRead.dateKey(bad), '', bad);
  for (const good of ['2028-02-29', '2026-12-15', '2027-01-31']) assert.equal(SMRead.dateKey(good), good, good);
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  const state = b.api('load').state;
  const r = b.api('saveSettings', { changes: { 'event.date': { was: state.event.date, now: '2026-02-30' } }, loaded: state.loaded });
  assert.ok(r.problems && r.problems.some(p => /date/i.test(p)), JSON.stringify(r.problems));
  assert.equal(b.api('load').state.event.date, '2026-12-15', 'not saved');
  const meal = b.api('newMeal', { name: 'Leap dinner', date: '2026-02-30', from: '', sameTables: '' });
  assert.ok(meal.problems && meal.problems.some(p => /date/i.test(p)), JSON.stringify(meal));
});

test('the Get the dashboard link box is big enough to show the link and its buttons', () => {
  const b = loadBundle(undefined, { url: 'https://script.google.com/a/macros/example.org/s/practice/exec' });
  b.context.SM_makePracticeData();
  b.context.SM_getDashboardLink();
  const box = b.ui.shown.find(s => s.kind === 'modal');
  assert.ok(box.page.width >= 600 && box.page.height >= 460, box.page.width + ' x ' + box.page.height);
});
