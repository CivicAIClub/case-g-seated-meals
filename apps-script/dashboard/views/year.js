/*
 * The year: every meal with its date, status and lists link, waiter fairness by form, and where
 * the data comes from. Opened from the meal switcher; it has no step tab. Earlier meals are
 * read-only: a meal opens in the side panel, and can be the start of a new meal.
 *
 * The year's numbers come from SM_api's year action, asked for when the view opens and again
 * whenever something changed.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;
  var data = null, dataFor = null, loading = false, pending = null;

  var TONE = { 'Planning': 'quiet', 'Lists made': 'info', 'Saved': 'ok' };
  function status(m) { return ui.badge(m.status, TONE[m.status] || 'quiet'); }

  function load() {
    if (loading) return;
    loading = true;
    SM.api('year').then(function (answer) {
      loading = false;
      if (answer && answer.year) { data = answer.year; dataFor = SM.state; }
      if (SM.current === 'year') SM.render();
      if (pending && data) { var id = pending; pending = null; mealPanel(id); }
    });
  }

  function mealsCard() {
    var rows = data.meals.map(function (m) {
      var meta = SM.niceDate(m.date, true) + (m.about ? ' · ' + m.about : '');
      return '<li class="list-row"><div class="main"><button type="button" class="link-title" data-action="mealDetails" data-meal="' + esc(m.id) + '">' + esc(m.name) + '</button>' +
        '<div class="meta">' + esc(meta) + '</div></div><div class="aside row-gap">' + (m.current ? ui.badge('This meal', 'quiet') : '') + status(m) +
        (m.listsUrl ? ui.linkButton('Lists', m.listsUrl, { kind: 'plain', size: 'small' }) : '') + '</div></li>';
    }).join('');
    return ui.card({ title: 'Meals', hint: 'Newest first. Earlier meals are kept as they were; open one to see its settings.', body: '<ul class="list">' + rows + '</ul>',
      aside: ui.button('New meal', { action: 'go', attrs: { 'data-view': 'newMeal' } }) });
  }

  function waitersCard() {
    var w = data.waiters;
    if (!w) return ui.card({ title: 'Waiters this year', body: '<p class="muted">The student list can\'t be read yet, so there is nothing to count. Set up says what is missing.</p>' });
    var head = '<thead><tr><th scope="col">Form</th><th scope="col">Students</th><th scope="col">Haven\'t waited</th><th scope="col">Once</th><th scope="col">Twice or more</th></tr></thead>';
    var rows = w.byForm.map(function (f) {
      return '<tr><th scope="row">' + ui.formChip(f.form) + '</th><td>' + f.students + '</td><td>' + f.never + '</td><td>' + f.once + '</td><td>' + f.more + '</td></tr>';
    }).join('');
    return ui.card({
      title: 'Waiters this year', hint: 'Waiters and assistants since ' + SM.niceDate(w.since, true) + ', from ' + SM.plural(w.meals, 'meal') + ' in the year. Sort gives a turn to those who have waited least.',
      body: '<table class="data-table">' + head + '<tbody>' + rows + '</tbody></table>'
    });
  }

  function sourcesCard() {
    var s = data.sources;
    if (!s) return ui.card({ title: 'Where the data comes from', body: '<p class="muted">The student list can\'t be read yet. Set up says what is missing.</p>' });
    function row(title, meta, tab) { return ui.row({ title: title, meta: meta, actions: ui.tabLink(tab, 'Open the tab', { size: 'small' }) }); }
    var list = [
      row('Students', s.students.count + ' students · ' + s.students.season + (s.students.setAside ? ' · ' + s.students.setAside + ' from other seasons set aside' : '') + ' · updates on its own', s.students.tab),
      row('Faculty answers', s.faculty.count + ' answers' + (s.faculty.newest ? ' · newest ' + SM.niceDate(s.faculty.newest) : ''), s.faculty.tab),
      row('Faculty list', s.facultyList.has ? s.facultyList.count + ' people' : 'Missing. With it, the tool knows full names for colleague requests and who hasn\'t answered.', s.facultyList.tab),
      row('Meals in history', SM.plural(s.history.meals, 'meal') + ' · their seats and waiters count toward fairness', s.history.tab)
    ];
    return ui.card({ title: 'Where the data comes from', body: '<ul class="list">' + list.join('') + '</ul>' });
  }

  function mealPanel(id) {
    var m = data && data.meals.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var rows = [['Status', m.status]];
    if (m.about) rows.push(['Settings', m.about]);
    if (m.sameTables) rows.push(['Same tables as', m.sameTables.name + ' · ' + SM.niceDate(m.sameTables.date)]);
    if (m.listsAt) rows.push(['Lists made', SM.when(m.listsAt) + (m.listsBy ? ' by ' + m.listsBy : '')]);
    if (m.savedAt) rows.push(['Saved to the year', SM.when(m.savedAt)]);
    var body = '<ul class="list">' + rows.map(function (r) { return ui.row({ title: r[1], meta: r[0] }); }).join('') + '</ul>';
    body += m.current ? '<p class="muted small" style="margin-top:var(--s3)">This is the meal in progress. Change it in Set up.</p>'
      : '<p class="muted small" style="margin-top:var(--s3)">' + (m.status === 'Saved' ? 'Saved meals stay as they were.' : 'This meal was started but not saved to the year.') + '</p>';
    var foot = (m.listsUrl ? ui.linkButton('Open the lists', m.listsUrl) : '') +
      (m.hasSettings || m.current ? ui.button('New meal from these settings', { kind: 'primary', action: 'newMealFrom', attrs: { 'data-meal': m.id } }) : '');
    SM.panel.open({ title: m.name, sub: SM.niceDate(m.date, true), body: body, foot: foot, key: 'meal:' + m.id });
  }

  SM.view('year', {
    label: 'The year',
    render: function () {
      var head = '<div class="view-head"><div><h1 id="view-title">The year</h1><p>Every seated meal this school year.</p></div></div>';
      if (!data) return head + '<div class="stack" aria-busy="true">' + ui.skeleton('card') + ui.skeleton('card') + '</div>';
      return head + '<div class="grid-2"><div class="stack">' + mealsCard() + '</div><div class="stack">' + waitersCard() + sourcesCard() + '</div></div>';
    },
    after: function () { if (dataFor !== SM.state) load(); }
  });

  SM.on('mealDetails', function (el) { mealPanel(el.getAttribute('data-meal')); });
  SM.on('newMealFrom', function (el) { SM.panel.close(); SM.views.newMeal.open({ from: el.getAttribute('data-meal') }); });
  // The meal switcher's other meals open here, read-only.
  SM.on('openMeal', function (el) {
    pending = el.getAttribute('data-meal');
    var menu = document.getElementById('meal-menu');
    if (menu) menu.hidden = true;
    SM.go('year');
    if (data && dataFor === SM.state) { var id = pending; pending = null; mealPanel(id); }
  });
}());
