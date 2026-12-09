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
  function swatches(names) {
    return '<div class="kit-swatches">' + names.map(function (n) {
      return '<div class="kit-swatch"><div style="background:var(' + n + ')"></div><span>' + esc(n) + '</span></div>';
    }).join('') + '</div>';
  }

  function render() {
    var s = SM.state, forms = s.choices.forms, demoTables = s.tables.slice(0, 19);
    var body = '';
    body += section('Color', 'One accent. Red, amber and green only for check results. Four muted form colors.',
      swatches(['--accent', '--accent-soft', '--ink', '--ink-2', '--ink-3', '--line', '--page', '--card']) + '<div style="height:12px"></div>' +
      swatches(['--ok-dot', '--warn-dot', '--bad-dot', '--form-1', '--form-2', '--form-3', '--form-4']));
    body += section('Type', 'The computer\'s own font. Sizes 28, 20, 16, 14, 13 and 12.',
      '<div class="card"><h1>Candlelight seating</h1><p style="font-size:var(--text-20);font-weight:600;margin-top:8px">Rules, most important first</p>' +
      '<h2 style="margin-top:8px">At each table</h2><p style="margin-top:8px">Body text at 14. Every table gets students from each form.</p>' +
      '<p class="small muted" style="margin-top:4px">Secondary text at 13.</p><p class="tiny muted">Small print at 12.</p>' +
      '<div style="margin-top:12px">' + SM.stats([[346, 'students'], [56, 'faculty'], [46, 'tables']]) + '</div></div>');
    body += section('Buttons', 'One main button per screen. Everything else is secondary or plain.',
      '<div class="card row-gap">' + ui.button('Make the lists', { kind: 'primary' }) + ui.button('Shuffle') + ui.button('Back to the usual order', { kind: 'plain' }) +
      ui.button('Sorting', { kind: 'primary', busy: true }) + ui.button('Not now', { disabled: true }) + ui.button('Small', { size: 'small' }) + ui.button('Large', { kind: 'primary', size: 'large' }) + '</div>');
    body += '<div class="grid-2"><div class="stack">';
    body += section('Card', 'White, a 1 px border and 12 px corners.', ui.card({ title: 'At each table', hint: 'A hint line under the title.', aside: ui.button('Plain action', { kind: 'plain', size: 'small' }), body: '<p>Card body.</p>' }));
    body += section('Switch', 'On and off, with a label and a hint.', ui.card({ body: ui.switch({ id: 'kit-s1', label: 'Seat Festival Chorus faculty', hint: 'Off for Candlelight, when they eat early.', on: false }) +
      ui.switch({ id: 'kit-s2', label: 'Families get their own table', on: true }) }));
    body += section('Stepper', 'Whole numbers with minus and plus.', ui.card({ body: '<div class="steppers">' + ui.stepper({ id: 'kit-seats', label: 'Seats', value: 10, min: 1, max: 30 }) +
      ui.stepper({ id: 'kit-fac', label: 'Faculty', value: 2, min: 0, max: 10 }) + ui.stepper({ id: 'kit-w', label: 'Waiters', value: 1, min: 0, max: 5 }) + ui.stepper({ id: 'kit-a', label: 'Assistants', value: 1, min: 0, max: 5 }) + '</div>' }));
    body += section('Chips', 'On and off, with the form\'s dot.', ui.card({ body: '<div class="chips">' + forms.map(function (f, i) { return ui.chip({ label: f, form: f, value: f, on: i > 0 && i < 3 }); }).join('') + '</div>' +
      '<div class="row-gap" style="margin-top:16px">' + forms.map(function (f) { return ui.formChip(f); }).join('') + '</div>' }));
    body += section('Choice cards', 'A big either-or.', '<div class="choices">' + ui.choice({ name: 'kit-sort', value: 'a', on: true, title: 'Mix the forms', hint: 'Every table gets students from each form.' }) +
      ui.choice({ name: 'kit-sort', value: 'b', title: 'Keep groups together', hint: 'A group shares a table, or neighboring tables.' }) + '</div>');
    body += section('Room map', 'Round tables in their rows. Arrow keys move between them.', ui.card({ body: ui.roomMap({ tables: demoTables, selected: 5, look: function (t) {
      return t.num === 7 ? { cls: 'is-on', count: 9, flag: 'warn' } : t.num === 12 ? { cls: 'is-on', count: 11, flag: 'bad' } : t.num > 16 ? { cls: 'is-off' } : { cls: 'is-on', count: 9 };
    } }) }));
    body += '</div><div class="stack">';
    body += section('List rows', 'A title, a line under it, and something on the right.', ui.card({ body: '<ul class="list">' +
      ui.row({ title: 'Avery Testwood', meta: 'Not coming: on a trip · every meal', actions: ui.button('Remove', { kind: 'plain', size: 'small' }) }) +
      ui.row({ title: 'Blake Samplefield', aside: ui.badge('Waiter', 'quiet') + ' ' + ui.formChip(forms[1]) }) +
      ui.row({ lead: ui.dot('ok'), title: 'Everyone coming has exactly one seat', meta: '325 students and 69 faculty, each seated once.' }) + '</ul>' }));
    body += section('Notices and badges', 'Check results only use red, amber and green.', ui.notice({ tone: 'warn', lines: ['There are 12 more people coming than seats. Set more tables.'] }) +
      ui.notice({ tone: 'bad', title: 'Not saved:', lines: ['Give the meal a name.', 'Set at least one table.'] }) + ui.notice({ tone: 'info', lines: ['Saved to the year.'] }) +
      '<div class="row-gap">' + ui.badge('18 of 18 checks pass', 'ok') + ui.badge('2 need a look', 'warn') + ui.badge('1 check fails', 'bad') + ui.badge('Planning') + '</div>');
    body += section('Side panel, toast and dialog', 'Details slide in from the right. A toast can offer Undo. A dialog asks before something hard to undo.',
      '<div class="card row-gap">' + ui.button('Open a side panel', { action: 'kitPanel' }) + ui.button('Show a toast', { action: 'kitToast' }) + ui.button('Open a dialog', { action: 'kitDialog' }) + '</div>');
    body += section('Loading blocks', 'The page\'s shape in gray while it loads.', ui.skeleton('card'));
    body += section('Empty state', 'What a screen shows before there is anything, with one main button.', '<div class="card">' +
      ui.empty({ art: 'table', title: 'Nobody is seated yet', body: 'Sort seats everyone using the Set up choices.', actions: ui.button('Sort', { kind: 'primary' }) }) + '</div>');
    body += '</div></div>';
    document.getElementById('frame').innerHTML = SM.chrome.top() + SM.chrome.steps() + '<main class="view" id="view" data-kit-ready><div class="view-head"><div><h1 id="view-title">Component kit</h1>' +
      '<p>Every part of the page, from styles.css and app.js. Preview only.</p></div></div>' + body + '</main>';
  }

  SM.on('kitPanel', function () {
    SM.panel.open({ key: 'kit', title: 'Table 5', sub: '9 people · 10 seats · row A', body: '<ul class="list">' + SM.ui.row({ title: 'Casey Mockstone', meta: 'Faculty' }) +
      SM.ui.row({ title: 'Drew Placeholder', aside: SM.ui.formChip(SM.state.choices.forms[0]) }) + '</ul>', foot: SM.ui.button('Close', { action: 'closePanel' }) });
  });
  SM.on('kitToast', function () { SM.toast('Moved Drew Placeholder to table 6.', { undo: function () { SM.toast('Moved back.'); } }); });
  SM.on('kitDialog', function () {
    SM.dialog({ title: 'Sort again?', body: '<p>You moved 3 people by hand. Sorting again keeps the 2 you kept in place and redoes the rest.</p>', confirm: 'Sort again' });
  });

  SM.current = 'setup';
  SM.chrome.shell();
  SM.api('load').then(function (answer) { if (answer) render(); });
}());
