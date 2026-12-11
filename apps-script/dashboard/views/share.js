/*
 * Share: make the lists file (and update it), print the By table list, save this meal to the
 * year, and start the next meal.
 *
 * The lists file is a separate Google Sheet with only the four shared lists, so the main
 * spreadsheet (student data, faculty answers) is never shared. state.meal says whether it is
 * made, its link, and whether the seating changed since (stale).
 *
 * Dec 11: while someone coming has no seat, or someone seated isn't coming (state.behind), a
 * notice above the lists says so, and making or updating the lists asks first.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  var when = SM.when;

  // Above the lists: the same sentences as on Seating, with the way there.
  function behindNotice(state) {
    var b = SM.behind(state), lines = [];
    if (b.waiting.people) lines.push(SM.behindSentence('waiting', b.waiting.people));
    if (b.extra.people) lines.push(SM.behindSentence('extra', b.extra.people));
    if (!lines.length) return '';
    return ui.notice({ tone: 'warn', lines: [lines.join(' ')], actions: ui.button('Go to Seating', { size: 'small', action: 'go', attrs: { 'data-view': 'seating' } }) });
  }
  // What the box asks before making the lists while someone is behind: "2 people who are coming
  // aren't on these lists. Make the lists anyway?"
  function behindQuestion(state, again) {
    var b = SM.behind(state), w = b.waiting.people, x = b.extra.people, first;
    if (!w && !x) return '';
    var missing = w === 1 ? '1 person who is coming isn\'t' : w + ' people who are coming aren\'t';
    var extra = x === 1 ? '1 person who isn\'t coming is' : x + ' people who aren\'t coming are';
    if (w && x) first = missing + ' on these lists, and ' + (x === 1 ? '1 who isn\'t coming is.' : x + ' who aren\'t coming are.');
    else first = (w ? missing : extra) + ' on these lists.';
    return first + ' ' + (again ? 'Update' : 'Make') + ' the lists anyway?';
  }

  function listsCard(state) {
    var meal = state.meal, busy = SM.busy === 'makeLists';
    if (!meal.listsMade) {
      return ui.card({
        title: 'The lists',
        body: '<p>By first name, By form, By table and Faculty, in a Google Sheet of their own. It has names, forms, tables and roles only, so it is safe to share. The main spreadsheet, with student data and faculty answers, stays private.</p>' +
          '<div class="row-gap" style="margin-top:var(--s4)">' + ui.button('Make the lists', { kind: 'primary', action: 'makeLists', busy: busy, disabled: !!SM.busy }) + '</div>'
      });
    }
    var stale = meal.stale ? ui.notice({ tone: 'warn', lines: ['The seating changed after these lists were made. Update them.'] }) : '';
    var buttons = '<div class="row-gap" style="margin-top:var(--s4)">' +
      (meal.stale ? ui.button('Update the lists', { kind: 'primary', action: 'makeLists', busy: busy, busyText: 'Updating the lists, about 15 seconds', disabled: !!SM.busy }) + ui.linkButton('Open', meal.listsUrl)
        : ui.linkButton('Open', meal.listsUrl, { kind: meal.saved ? 'secondary' : 'primary' }) + ui.button('Update the lists', { action: 'makeLists', busy: busy, busyText: 'Updating the lists, about 15 seconds', disabled: !!SM.busy })) +
      ui.button('Copy link', { kind: 'plain', action: 'copyListsLink' }) + '</div>';
    return ui.card({
      title: 'The lists', aside: meal.stale ? ui.badge('Out of date', 'warn') : ui.badge('Ready', 'ok'),
      body: stale + '<p class="lists-file">' + esc(meal.listsName) + '</p>' +
        '<p class="muted small">Made ' + esc(when(meal.listsAt)) + (meal.listsBy ? ' by ' + esc(meal.listsBy) : '') + '</p>' + buttons +
        '<div class="share-how"><p><b>To share it:</b> open the file, click Share, and add the people or groups who need the lists as Viewers.</p>' +
        '<p>Or, under General access, pick the school and "Viewer", then send the link. Anyone you share it with sees only these four lists.</p></div>'
    });
  }

  function printCard() {
    return ui.card({
      title: 'Print',
      body: '<p>Every table with its faculty, guests and students, on clean pages.</p><div class="row-gap" style="margin-top:var(--s4)">' +
        ui.button('Print the By table list', { action: 'printList', busy: SM.busy === 'printList', disabled: !!SM.busy }) + '</div>'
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
      title: 'After the meal',
      body: '<p>Saving the meal counts its seats and waiters toward fairness at the next one.</p><div class="row-gap" style="margin-top:var(--s4)">' + ui.button('Save this meal to the year', { action: 'saveToYear', busy: SM.busy === 'saveToYear', disabled: !!SM.busy }) +
        ui.button('Start the next meal', { kind: 'plain', action: 'go', attrs: { 'data-view': 'newMeal' } }) + '</div>'
    });
  }

  SM.view('share', {
    label: 'Share', step: 4,
    done: function (state) { return !!(state.meal && state.meal.listsMade && !state.meal.stale); },
    render: function (state) {
      var meal = state.meal || {};
      var head = '<div class="view-head"><h1 id="view-title">Share</h1></div>';
      if (!state.last) {
        return head + '<div class="card">' + ui.empty({ title: 'Nothing to share yet', body: 'Sort first. Then you can make the lists here, in a separate file that is safe to share.',
          actions: ui.button('Go to Seating', { kind: 'primary', action: 'go', attrs: { 'data-view': 'seating' } }) }) + '</div>';
      }
      var last = state.last;
      head = '<div class="view-head"><h1 id="view-title">Share</h1>' + SM.figures([[last.seated.students, 'students'], [last.seated.faculty, 'faculty'],
        last.seated.guests ? [last.seated.guests, last.seated.guests === 1 ? 'guest' : 'guests'] : null, [Object.keys(last.tables).length, 'tables']]) + '</div>';
      return head + behindNotice(state) + '<div class="grid-2"><div class="stack">' + listsCard(state) + '</div><div class="stack">' + printCard() + yearCard(state) + '</div></div>' +
        (meal.sameTables ? '<p class="muted small" style="margin-top:var(--s4)">Everyone coming keeps their table from ' + esc(meal.sameTables.name) + '.</p>' : '');
    }
  });

  // ---------- What the buttons do ----------

  SM.on('makeLists', function () {
    var again = SM.state.meal && SM.state.meal.listsMade, question = behindQuestion(SM.state, again);
    function make() {
      SM.run('makeLists').then(function (answer) {
        if (!answer) return;
        SM.answered(answer, again ? 'Lists updated' : 'Lists made');
      });
    }
    if (!question) { make(); return; }
    SM.dialog({ title: again ? 'Update the lists?' : 'Make the lists?', body: '<p>' + esc(question) + '</p>', confirm: again ? 'Update the lists' : 'Make the lists', onConfirm: make });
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
