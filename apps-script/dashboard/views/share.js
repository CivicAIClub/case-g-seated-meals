/*
 * Share: make the lists file (and update it), print the By table list, save this meal to the
 * year, and start the next meal.
 *
 * The lists file is a separate Google Sheet with only the four shared lists, so the main
 * spreadsheet (student data, faculty answers) is never shared. state.meal says whether it is
 * made, its link, and whether the seating changed since (stale).
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  // "2026-12-09 14:05" as "Wed, Dec 9 at 2:05 PM".
  function when(t) {
    var m = String(t || '').match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/);
    if (!m) return SM.niceDate(t);
    var h = +m[2], ampm = h < 12 ? 'AM' : 'PM';
    return SM.niceDate(m[1]) + ' at ' + ((h % 12) || 12) + ':' + m[3] + ' ' + ampm;
  }
  SM.when = when;

  function listsCard(state) {
    var meal = state.meal, busy = SM.busy === 'makeLists';
    if (!meal.listsMade) {
      return ui.card({
        title: 'The lists', hint: 'By first name, By form, By table and Faculty, in a Google Sheet of their own.',
        body: '<p>The file has names, forms, tables and roles only, so it is safe to share. The main spreadsheet, with student data and faculty answers, stays private.</p>' +
          '<div class="row-gap" style="margin-top:var(--s4)">' + ui.button('Make the lists', { kind: 'primary', action: 'makeLists', busy: busy, disabled: !!SM.busy }) + '</div>'
      });
    }
    var stale = meal.stale ? ui.notice({ tone: 'warn', lines: ['The seating changed after these lists were made. Update them.'] }) : '';
    var buttons = '<div class="row-gap" style="margin-top:var(--s4)">' +
      (meal.stale ? ui.button('Update the lists', { kind: 'primary', action: 'makeLists', busy: busy, disabled: !!SM.busy }) + ui.linkButton('Open', meal.listsUrl)
        : ui.linkButton('Open', meal.listsUrl, { kind: 'primary' }) + ui.button('Update the lists', { action: 'makeLists', busy: busy, disabled: !!SM.busy })) +
      ui.button('Copy link', { kind: 'plain', action: 'copyListsLink' }) + '</div>';
    return ui.card({
      title: 'The lists', aside: meal.stale ? ui.badge('Out of date', 'warn') : ui.badge('Ready', 'ok'),
      body: stale + '<ul class="list"><li class="list-row"><span class="file-mark" aria-hidden="true">' + SM.icons.sheet + '</span><div class="main"><div class="title">' + esc(meal.listsName) + '</div>' +
        '<div class="meta">Made ' + esc(when(meal.listsAt)) + (meal.listsBy ? ' by ' + esc(meal.listsBy) : '') + '</div></div></li></ul>' + buttons +
        '<div class="share-how"><p><b>To share it:</b> open the file, click Share, and add the people or groups who need the lists as Viewers.</p>' +
        '<p>Or, under General access, pick the school and "Viewer", then send the link. Anyone you share it with sees only these four lists.</p></div>'
    });
  }

  function printCard() {
    return ui.card({
      title: 'Print', hint: 'The By table list on clean pages: every table with its faculty, guests and students.',
      body: ui.button('Print the By table list', { action: 'printList', busy: SM.busy === 'printList', disabled: !!SM.busy })
    });
  }

  function yearCard(state) {
    var meal = state.meal;
    if (meal.saved) {
      return ui.card({
        title: 'After the meal', aside: ui.badge('Saved to the year', 'ok'),
        body: '<p>' + esc(meal.name) + '\'s seats and waiters count toward fairness at the next meal' + (meal.savedAt ? ' (saved ' + esc(when(meal.savedAt)) + ')' : '') + '.</p>' +
          '<div class="row-gap" style="margin-top:var(--s4)">' + ui.button('Start the next meal', { kind: meal.listsMade && !meal.stale ? 'primary' : 'secondary', action: 'go', attrs: { 'data-view': 'newMeal' } }) +
          ui.button('Save again', { kind: 'plain', action: 'saveToYear', disabled: !!SM.busy }) + '</div>'
      });
    }
    return ui.card({
      title: 'After the meal', hint: 'Saving the meal counts its seats and waiters toward fairness at the next one.',
      body: '<div class="row-gap">' + ui.button('Save this meal to the year', { action: 'saveToYear', busy: SM.busy === 'saveToYear', disabled: !!SM.busy }) +
        ui.button('Start the next meal', { kind: 'plain', action: 'go', attrs: { 'data-view': 'newMeal' } }) + '</div>'
    });
  }

  SM.view('share', {
    label: 'Share', step: 4,
    done: function (state) { return !!(state.meal && state.meal.listsMade && !state.meal.stale); },
    render: function (state) {
      var meal = state.meal || {};
      var head = '<div class="view-head"><div><h1 id="view-title">Share</h1><p>The lists you send to the school, in their own file.</p></div></div>';
      if (!state.last) {
        return head + '<div class="card">' + ui.empty({ art: 'sheet', title: 'Nothing to share yet', body: 'Sort first. Then you can make the lists here, in a separate file that is safe to share.',
          actions: ui.button('Go to Seating', { kind: 'primary', action: 'go', attrs: { 'data-view': 'seating' } }) }) + '</div>';
      }
      var last = state.last;
      head = '<div class="view-head"><div><h1 id="view-title">Share</h1>' + SM.stats([[last.seated.students, 'students'], [last.seated.faculty, 'faculty'],
        last.seated.guests ? [last.seated.guests, last.seated.guests === 1 ? 'guest' : 'guests'] : null, [Object.keys(last.tables).length, 'tables']]) + '</div></div>';
      return head + '<div class="grid-2"><div class="stack">' + listsCard(state) + '</div><div class="stack">' + printCard() + yearCard(state) + '</div></div>' +
        (meal.sameTables ? '<p class="muted small" style="margin-top:var(--s4)">Everyone coming keeps their table from ' + esc(meal.sameTables.name) + '.</p>' : '');
    }
  });

  // ---------- What the buttons do ----------

  SM.on('makeLists', function () {
    var again = SM.state.meal && SM.state.meal.listsMade;
    SM.run('makeLists').then(function (answer) {
      if (!answer) return;
      SM.answered(answer, again ? 'Lists updated' : 'Lists made');
    });
  });

  SM.on('copyListsLink', function () {
    var url = SM.state.meal && SM.state.meal.listsUrl;
    if (!url) return;
    function done() { SM.toast('Link copied'); }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { SM.toast('Copy it from the file instead: Share > Copy link'); });
    else SM.toast('Copy it from the file instead: Share > Copy link');
  });

  // Save to the year: the script answers with what to ask (before the meal's date, or replacing
  // rows already in history), then the page sends it again once the person says yes.
  SM.on('saveToYear', function () {
    SM.run('saveToYear').then(function (answer) {
      if (!answer) return;
      if (answer.confirm !== 'saveToYear') { SM.answered(answer); return; }
      var meal = SM.state.meal, lines = [];
      lines.push('<p>Its seats and waiters go into the year, so the next meal gives other students a turn to wait and new tablemates.</p>');
      if (answer.early) lines.push(ui.notice({ tone: 'warn', lines: [meal.name + ' is on ' + SM.niceDate(meal.date) + ', which hasn\'t happened yet. Save it after the meal, unless the seating is final.'] }));
      if (answer.replace) lines.push('<p class="muted small">The year already has ' + esc(meal.name) + '. Saving again replaces those rows with this seating.</p>');
      SM.dialog({
        title: 'Save ' + meal.name + ' to the year?', body: lines.join(''), confirm: answer.replace ? 'Replace and save' : 'Save to the year',
        onConfirm: function () {
          SM.run('saveToYear', { confirmed: true }).then(function (a) { if (a) SM.answered(a, 'Saved to the year'); });
        }
      });
    });
  });

  // Print: the By table list, drawn into a print-only part of the page, then the browser's print.
  SM.on('printList', function () {
    if (SM.busy) return;
    SM.busy = 'printList';
    SM.render();
    SM.api('printList').then(function (answer) {
      SM.busy = '';
      SM.render();
      if (!answer || answer.stopped) { if (answer) SM.answered(answer); return; }
      var p = answer.print, box = document.getElementById('print-area');
      if (!box) { box = document.createElement('div'); box.id = 'print-area'; document.body.appendChild(box); }
      box.innerHTML = '<h1>' + esc(p.title) + ' · ' + esc(SM.niceDate(p.date, true)) + '</h1><div class="print-tables">' + p.tables.map(function (t) {
        return '<section class="print-table"><h2>' + esc(t.table) + '</h2><ul>' + t.people.map(function (x) {
          return '<li><span>' + esc(x[0]) + '</span>' + (x[2] ? '<b>' + esc(x[2]) + '</b>' : '') + (x[1] ? '<i>' + esc(x[1]) + '</i>' : '') + '</li>';
        }).join('') + '</ul></section>';
      }).join('') + '</div>';
      window.print();
    });
  });
}());
