/*
 * The component kit, for npm run preview at /kit. Every component from app.js, drawn with the
 * page's own styles, on practice data. It runs in the browser and lives only in scripts/, so it is
 * never in the paste file. Use it to see a change to styles.css or app.js everywhere at once.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  function section(title, hint, body) {
    return '<section class="kit-section"><h2>' + esc(title) + '</h2><p>' + esc(hint) + '</p>' + body + '</section>';
  }
  // A swatch for each color token, with its value read from the page's own :root.
  function swatches(names) {
    var css = getComputedStyle(document.documentElement);
    return '<div class="kit-swatches">' + names.map(function (n) {
      return '<div class="kit-swatch"><div style="background:var(' + n + ')"></div><span><span class="kit-token">' + esc(n) + '</span><br>' + esc(css.getPropertyValue(n).trim()) + '</span></div>';
    }).join('') + '</div>';
  }
  function gap() { return '<div style="height:var(--s3)"></div>'; }

  function render() {
    var s = SM.state, forms = s.choices.forms, demoTables = s.tables.slice(0, 19);
    var body = '';
    body += section('Color', 'Pomfret\'s crimson, paper and ink. Green, ochre and crimson squares only for check results, always with words. Four muted form colors, never crimson.',
      swatches(['--crimson', '--crimson-dark', '--paper', '--white', '--ink', '--black']) + gap() +
      swatches(['--muted', '--rule', '--rule-paper', '--faint', '--pass', '--look']) + gap() +
      swatches(['--look-ink', '--form-1', '--form-2', '--form-3', '--form-4']));
    body += section('Type', 'The serif (Didot on a Mac) for page titles, the meal\'s name, big numbers and table numbers, never below 20 px. Avenir Next for everything else. Small uppercase labels with wide spacing.',
      '<div class="kit-type">' + ui.wordmark() +
      '<p class="kit-serif" style="font-size:var(--display-56)">Seating</p><p class="kit-serif" style="font-size:var(--display-32)">Candlelight</p>' +
      '<p class="kit-serif" style="font-size:var(--display-24)">Candlelight 2026 Seating</p><p class="kit-serif" style="font-size:var(--display-20)">Table 12</p>' +
      '<h2>A section label</h2><h3>A smaller label</h3>' +
      '<p>Body text at 15. Every table gets students from each form.</p><p class="small muted">Secondary text at 13.</p><p class="tiny muted">Small print at 12.</p></div>');
    body += section('Big numbers', 'Counts as a band of serif numerals with small labels under them.',
      SM.figures([[325, 'students'], [69, 'faculty'], [6, 'guests'], [46, 'tables']]) + gap() + SM.figures([[46, 'tables'], [460, 'seats'], [400, 'coming']], { small: true }) +
      gap() + SM.stats([[86, 'answered'], 'newest Fri, Nov 6']));
    body += section('Buttons', 'One main button per screen, crimson. Secondary: an ink outline. Plain: crimson words, underlined on hover. Square corners.',
      '<div class="row-gap">' + ui.button('Make the lists', { kind: 'primary' }) + ui.button('Shuffle') + ui.button('Back to the usual order', { kind: 'plain' }) +
      ui.button('Sorting', { kind: 'primary', busy: true }) + ui.button('Not now', { disabled: true }) + ui.button('Small', { size: 'small' }) + ui.button('Large', { kind: 'primary', size: 'large' }) + '</div>');
    body += '<div class="grid-2"><div class="stack">';
    body += section('Section', 'Each screen is one white sheet. A section is a small label with a rule under it.',
      ui.card({ title: 'At each table', aside: ui.button('Plain action', { kind: 'plain', size: 'small' }), body: '<p>Section body.</p>' }));
    body += section('Switch', 'Square, with the word beside it. On: a crimson track, the knob at the right, "On". Off: a white track with a gray edge, the knob at the left, "Off".', ui.card({ body: ui.switch({ id: 'kit-s1', label: 'Seat Festival Chorus faculty', hint: 'Off for Candlelight, when they eat early.', on: false }) +
      ui.switch({ id: 'kit-s2', label: 'Families get their own table', on: true }) }));
    body += section('Stepper', 'Whole numbers with minus and plus.', ui.card({ body: '<div class="steppers">' + ui.stepper({ id: 'kit-seats', label: 'Seats', value: 10, min: 1, max: 30 }) +
      ui.stepper({ id: 'kit-fac', label: 'Faculty', value: 2, min: 0, max: 10 }) + ui.stepper({ id: 'kit-w', label: 'Waiters', value: 1, min: 0, max: 5 }) + ui.stepper({ id: 'kit-a', label: 'Assistants', value: 1, min: 0, max: 5 }) + '</div>' }));
    body += section('Forms and checkboxes', 'A form is a small square in its color and its name in ink. As an on/off chip it has a checkbox: ticked, a crimson box with a white check mark; not ticked, an empty white box with an ink edge.',
      ui.card({ body: '<div class="chips">' + forms.map(function (f, i) { return ui.chip({ label: f, form: f, value: f, on: i > 0 && i < 3 }); }).join('') + '</div>' +
      '<div class="row-gap" style="margin-top:var(--s4)"><input type="checkbox" class="checkbox" checked aria-label="Ticked"><span>Ticked</span><input type="checkbox" class="checkbox" aria-label="Not ticked"><span>Not ticked</span></div>' +
      '<div class="row-gap" style="margin-top:var(--s4)">' + forms.map(function (f) { return ui.formChip(f); }).join('') + ui.kindChip('Faculty') + ui.kindChip('Guests') + '</div>' }));
    body += section('Choice', 'A big either-or. The one picked has a 2 px crimson edge and a filled dot; the others a hairline and an empty dot.', '<div class="choices">' + ui.choice({ name: 'kit-sort', value: 'a', on: true, title: 'Mix the forms', hint: 'Every table gets students from each form.' }) +
      ui.choice({ name: 'kit-sort', value: 'b', title: 'Keep groups together', hint: 'A group shares a table, or neighboring tables.' }) + '</div>');
    body += section('Room map', 'Thin ink circles on paper, the number in the serif. Not set: dashed. Selected: crimson. A problem: a small square at the upper right. On Set up, a table that is set is a solid ink circle.',
      ui.roomMap({ tables: demoTables, selected: 5, look: function (t) {
        return t.num === 7 ? { cls: 'is-on', count: 9, flag: 'warn' } : t.num === 12 ? { cls: 'is-on', count: 11, flag: 'bad' } : t.num > 16 ? { cls: 'is-off' } : { cls: 'is-on', count: 9 };
      } }) + '<div class="room-legend"><span>' + ui.dot('warn') + 'No faculty, or a check needs a look</span><span>' + ui.dot('bad') + 'More people than seats</span><span><i class="is-off"></i>Not set</span></div>' + gap() +
      ui.roomMap({ tables: demoTables.slice(0, 8), look: function (t) { return t.num > 5 ? { cls: 'is-off' } : { cls: 'is-set' }; } }) +
      '<div class="room-legend"><span><i class="is-set"></i>Set: a solid circle</span><span><i class="is-off"></i>Not set: a dashed circle</span></div>');
    body += '</div><div class="stack">';
    body += section('List rows', 'A title, a line under it, and something on the right.', ui.card({ body: '<ul class="list">' +
      ui.row({ title: 'Avery Testwood', meta: 'Not coming: on a trip · every meal', actions: ui.button('Remove', { kind: 'plain', size: 'small' }) }) +
      ui.row({ title: 'Blake Samplefield', aside: ui.badge('Waiter', 'info') + ui.formChip(forms[1]) }) +
      ui.row({ lead: ui.dot('warn'), title: 'Logan Protomere', meta: 'Answered the faculty form twice. Used the later answer.' }) + '</ul>' }));
    body += section('Check results', 'No pills: words with a small square. Green passes, ochre needs a look (in ochre words), crimson fails (in bold black words). Color is never the only signal.',
      '<div class="row-gap">' + ui.checkResults({ pass: 18, warning: 0, fail: 0 }) + '</div>' + gap() + '<div class="row-gap">' + ui.checkResults({ pass: 15, warning: 2, fail: 1 }) + '</div>' +
      gap() + '<ul class="list">' + [['Every table has at least one adult', 'bad', 'Fails'], ['Tables evenly filled (within one person)', 'warn', 'Needs a look'], ['Everyone coming has exactly one seat', 'ok', 'Passes']].map(function (r) {
        return '<li><button type="button" class="list-row row-button">' + ui.dot(r[1]) + '<span class="main"><span class="title">' + esc(r[0]) + '</span></span><span class="aside result is-' + r[1] + '">' + esc(r[2]) + '</span>' + SM.icons.chevron + '</button></li>';
      }).join('') + '</ul>' + gap() +
      '<div class="row-gap">' + ui.badge('Ready', 'ok') + ui.badge('Out of date', 'warn') + ui.badge('Lists made', 'info') + ui.badge('Planning') + ui.badge('13', 'warn') + '</div>');
    body += section('Notices', 'White, a hairline and a square. The square and the words carry the tone.', ui.notice({ tone: 'warn', lines: ['There are 12 more people coming than seats. Set more tables.'] }) +
      ui.notice({ tone: 'bad', title: 'Not saved:', lines: ['Give the meal a name.', 'Set at least one table.'] }) + ui.notice({ tone: 'info', lines: ['Everyone who was at the winter dinner keeps their table.'] }));
    body += section('Side panel, toast and dialog', 'Square, white, a hairline, no shadow. Ink at 40% behind the panel and the dialog.',
      '<div class="row-gap">' + ui.button('Open a side panel', { action: 'kitPanel' }) + ui.button('Show a toast', { action: 'kitToast' }) + ui.button('Open a dialog', { action: 'kitDialog' }) + '</div>' +
      '<div class="toast" style="margin-top:var(--s4)"><span class="grow">Moved Drew Placeholder to table 6.</span><button type="button">Undo</button></div>');
    body += section('Loading blocks', 'The page\'s shape in light rules while it loads.', ui.skeleton('card'));
    body += section('Empty state', 'What a screen shows before there is anything, with one main button.', '<div class="card">' +
      ui.empty({ title: 'Nobody is seated yet', body: 'Sort seats everyone using the Set up choices.', actions: ui.button('Sort', { kind: 'primary' }) }) + '</div>');
    body += '</div></div>';
    document.getElementById('frame').innerHTML = SM.chrome.top() + SM.chrome.steps() + '<main class="view" id="view" data-kit-ready><div class="view-head"><div><h1 id="view-title">Component kit</h1>' +
      '<p>Every part of the page, from styles.css and app.js. Preview only.</p></div></div>' + body + '</main>';
  }

  SM.on('kitPanel', function () {
    SM.panel.open({ key: 'kit', title: 'Table 5', sub: '9 of 10 seats · row A', body: '<h3 class="subhead">Adults and guests</h3><ul class="list">' + SM.ui.row({ title: 'Casey Mockstone', aside: SM.ui.kindChip('Faculty') }) + '</ul>' +
      '<h3 class="subhead">Students</h3><ul class="list">' + SM.ui.row({ title: 'Drew Placeholder', aside: SM.ui.formChip(SM.state.choices.forms[0]) }) + '</ul>', foot: SM.ui.button('Close', { action: 'closePanel' }) });
  });
  SM.on('kitToast', function () { SM.toast('Moved Drew Placeholder to table 6.', { undo: function () { SM.toast('Moved back.'); } }); });
  SM.on('kitDialog', function () {
    SM.dialog({ title: 'Sort again?', body: '<p>You moved 3 people by hand. Sorting again keeps the 2 you kept in place and redoes the rest.</p>', confirm: 'Sort again' });
  });

  SM.current = 'setup';
  SM.chrome.shell();
  SM.api('load').then(function (answer) { if (answer) render(); });
}());
