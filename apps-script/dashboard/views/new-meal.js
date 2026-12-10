/*
 * New meal: name, date, and which settings to start from (a past meal's, or the usual defaults),
 * with "Same tables as" for lunch rotations. Opened from the meal switcher, from Share after a
 * meal, and from a meal in The year, as a dialog.
 *
 * When the meal in progress has a seating that isn't saved to the year, the dialog says so and
 * offers to save it first (the default) or leave it out.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  function option(value, text, on) { return '<option' + SM.attrs({ value: value, selected: on }) + '>' + esc(text) + '</option>'; }
  function select(id, label, options, hint) {
    return '<div class="field"><label class="label" for="' + id + '">' + esc(label) + '</label><select class="select" id="' + id + '">' + options + '</select>' +
      (hint ? '<small class="muted">' + esc(hint) + '</small>' : '') + '</div>';
  }
  function mealText(m) { return m.name + ' · ' + SM.niceDate(m.date); }

  // o: what to fill in (name, date, from, sameTables, keep) and problems from the last try.
  function open(o) {
    o = o || {};
    var state = SM.state, meal = state.meal, meals = state.meals || [];
    var unsaved = !!state.last && !meal.saved;
    var from = o.from !== undefined ? o.from : meal.id;
    var fromOptions = meals.filter(function (m) { return m.current || m.hasSettings; }).map(function (m) {
      return option(m.id, mealText(m) + (m.current ? ' (this meal)' : ''), m.id === from);
    }).join('') + option('', 'The usual settings', from === '');
    var sameOptions = option('', 'No: seat everyone again', !o.sameTables) + meals.filter(function (m) { return m.status === 'Saved' || (m.current && state.last); }).map(function (m) {
      return option(m.id, mealText(m) + (m.current && !meal.saved ? ' (saved first)' : ''), m.id === o.sameTables);
    }).join('');
    var body = '';
    if (o.problems && o.problems.length) body += ui.notice({ tone: 'bad', lines: o.problems });
    if (unsaved) {
      var keep = o.keep !== 'drop';
      body += '<div class="notice is-warn" role="status">' + ui.dot('warn') + '<div class="body"><p>' + esc(meal.name) + ' isn\'t saved to the year yet.</p>' +
        '<div class="radio-list"><label><input type="radio" class="radio" name="nm-keep" value="save"' + (keep ? ' checked' : '') + '> Save it to the year first, so its waiters and tablemates count</label>' +
        '<label><input type="radio" class="radio" name="nm-keep" value="drop"' + (keep ? '' : ' checked') + '> Start without saving it (its seating is left out of the year)</label></div></div></div>';
    }
    // People on Not coming for every meal stay off the new meal too. Rows typed before the Meal
    // column existed count as every meal, so a list made for one dinner can linger.
    var every = ((state.attendance && state.attendance.notComing) || []).filter(function (r) { return r.every; }).length;
    if (every) body += '<p class="muted small nm-note">' + (every === 1 ? '1 person is' : every + ' people are') + ' on Not coming for every meal, so they stay off this one too. Check the list on People after you start.</p>';
    body += '<div class="fields nm-fields">' + ui.field({ id: 'nm-name', label: 'Name', value: o.name || '', placeholder: 'Winter advisory dinner' }) +
      ui.field({ id: 'nm-date', label: 'Date', type: 'date', value: o.date || '' }) + '</div>' +
      '<div class="stack" style="gap:var(--s3);margin-top:var(--s4)">' + select('nm-from', 'Start from the settings of', fromOptions, 'How tables are built, which tables are set, who waits and the rules.') +
      select('nm-same', 'Same tables as', sameOptions, 'For lunch rotations: everyone keeps their table, and the waiters are picked again.') + '</div>';
    SM.dialog({
      title: 'New meal', body: body, confirm: 'Start the meal',
      onConfirm: function (d) {
        var keepEl = d.querySelector('input[name="nm-keep"]:checked');
        var input = { name: d.querySelector('#nm-name').value.trim(), date: d.querySelector('#nm-date').value, from: d.querySelector('#nm-from').value, sameTables: d.querySelector('#nm-same').value };
        if (unsaved) { input.saveFirst = !keepEl || keepEl.value === 'save'; input.dropCurrent = !input.saveFirst; }
        start(input, keepEl ? keepEl.value : 'save');
      }
    });
    var name = document.getElementById('nm-name');
    if (name) name.focus();
  }

  function start(input, keep) {
    if (SM.busy) return;
    SM.busy = 'newMeal';
    SM.render();
    SM.flush().then(function () { return SM.api('newMeal', input); }).then(function (answer) {
      SM.busy = '';
      if (!answer) { SM.render(); return; }
      var again = Object.assign({}, input, { keep: keep });
      if (answer.problems && answer.problems.length) { SM.render(); open(Object.assign(again, { problems: answer.problems })); return; }
      if (answer.confirm === 'unsaved') { SM.render(); open(again); return; }
      if (answer.stopped) { SM.answered(answer); return; }
      SM.current = 'setup';
      SM.go('setup');
      SM.toast(String(answer.message || 'Started').split('\n')[0]);
    });
  }

  SM.view('newMeal', { label: 'New meal', open: open });
}());
