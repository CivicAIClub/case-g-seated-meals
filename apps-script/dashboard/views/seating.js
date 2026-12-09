/*
 * Seating: Sort, then look at the result. The room map with each table's count, the checks in
 * plain words, what needs a person, and who sits at a table (in the side panel).
 *
 * Owned by task 2. This first version (task 1) carries over what the old in-sheet dashboard did:
 * Sort, Shuffle, Check again, the checks and a table's people.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;
  var selected = null;

  function tone(result) { return /^pass$/i.test(result) ? 'ok' : /^warning$/i.test(result) ? 'warn' : /^fail$/i.test(result) ? 'bad' : 'quiet'; }

  function seatedAt(last, num) { return last && last.tables[String(num)]; }
  function tableLook(t, last) {
    var seated = seatedAt(last, t.num);
    if (!t.inUse) return { cls: 'is-off', label: 'Table ' + t.num + ', not set' };
    if (!seated) return { cls: 'is-on', count: 0, label: 'Table ' + t.num + ', nobody seated' };
    var n = seated.students + seated.faculty + seated.guests, flag = n > t.seats ? 'bad' : !seated.faculty ? 'warn' : '';
    return { cls: 'is-on', count: n, flag: flag, label: 'Table ' + t.num + ', ' + SM.plural(n, 'person', 'people') + (flag === 'bad' ? ', more than its seats' : flag === 'warn' ? ', no faculty' : '') };
  }

  function emptyState(state) {
    var note = ui.field({ id: 'sort-note', label: 'Note for the run log (optional)', placeholder: 'For example: first try for Candlelight' });
    return '<div class="card">' + ui.empty({
      art: 'table', title: 'Nobody is seated yet',
      body: state.people ? 'Sort seats everyone using the Set up choices. You can move people by hand afterwards.' : 'Sort needs the student list first. Set up says what is missing.',
      actions: ui.button('Sort', { kind: 'primary', size: 'large', action: 'sort', busy: SM.busy === 'sort', disabled: !state.people || !!SM.busy })
    }) + '<div style="max-width:360px;margin:0 auto var(--s5)">' + note + '</div></div>';
  }

  function summary(state) {
    var last = state.last, c = last.counts, need = c.warning + c.fail, checks = c.pass + need;
    var line = SM.stats([[last.seated.students, 'students'], [last.seated.faculty, 'faculty'], last.seated.guests ? [last.seated.guests, last.seated.guests === 1 ? 'guest' : 'guests'] : null, [Object.keys(last.tables).length, 'tables']]);
    var result = need ? ui.badge(SM.plural(need, 'check') + (need === 1 ? ' needs' : ' need') + ' a look', c.fail ? 'bad' : 'warn') : ui.badge(checks + ' of ' + checks + ' checks pass', 'ok');
    var buttons = '<div class="row-gap">' + ui.button('Check again', { kind: 'plain', action: 'checkAgain', busy: SM.busy === 'checkAgain', disabled: !!SM.busy }) +
      ui.button('Shuffle', { action: 'shuffle', busy: SM.busy === 'shuffle', disabled: !!SM.busy }) + ui.button('Sort again', { action: 'sort', busy: SM.busy === 'sort', disabled: !!SM.busy }) + '</div>';
    return '<div class="card"><div class="card-head" style="margin-bottom:0;align-items:center"><div class="row-gap">' + line + result + '</div>' + buttons + '</div>' +
      (last.run ? '<p class="muted small" style="margin-top:var(--s2)">Sorted ' + esc(last.run.time) + ' by ' + esc(last.run.who) + '</p>' : '') + '</div>';
  }

  function checksCard(last) {
    var open = last.check.filter(function (r) { return tone(r.result) === 'warn' || tone(r.result) === 'bad'; });
    var item = function (r) { return '<li class="list-row">' + ui.dot(tone(r.result)) + '<div class="main"><div class="title">' + esc(r.rule) + '</div>' + (r.details ? '<div class="meta">' + esc(r.details) + '</div>' : '') + '</div></li>'; };
    var body = open.length ? '<ul class="list">' + open.map(item).join('') + '</ul>' : '<p class="muted">Every check passes.</p>';
    body += '<details style="margin-top:var(--s3)"><summary class="btn btn-plain btn-small">All ' + last.check.length + ' checks</summary><ul class="list">' + last.check.map(item).join('') + '</ul></details>';
    return ui.card({ title: 'Checks', body: body });
  }

  function needsCard(last) {
    if (!last.needs.count) return ui.card({ title: 'Needs you', body: '<p class="muted">Nothing needs a person right now.</p>' });
    var body = '<ul class="list">' + last.needs.first.map(function (n) { return ui.row({ title: n[1] || n[0], meta: n[2] }); }).join('') + '</ul>' +
      (last.needs.count > last.needs.first.length ? '<p class="muted small">And ' + (last.needs.count - last.needs.first.length) + ' more.</p>' : '') +
      '<div style="margin-top:var(--s2)">' + ui.tabLink('SM Needs you', 'Open all ' + last.needs.count + ' in SM Needs you', { size: 'small' }) + '</div>';
    return ui.card({ title: 'Needs you', aside: ui.badge(String(last.needs.count), 'warn'), body: body });
  }

  function roomCard(state, draft) {
    var last = state.last;
    return ui.card({
      title: 'The room', hint: 'Click a table to see who sits there.',
      body: ui.roomMap({ tables: draft.tables, action: 'openTable', selected: selected, label: 'Tables after the sort', look: function (t) { return tableLook(t, last); } }) +
        '<div class="room-legend"><span>' + ui.dot('warn') + 'No faculty</span><span>' + ui.dot('bad') + 'More people than seats</span><span><i class="is-off"></i>Not set</span></div>'
    });
  }

  function tablePanel(num) {
    var last = SM.state.last, seated = seatedAt(last, num), t = SM.state.tables.filter(function (x) { return x.num === num; })[0];
    if (!t) return;
    var body;
    if (!seated) body = '<p class="muted">Nobody is seated at this table.</p>';
    else {
      var adults = seated.people.filter(function (p) { return p[1] === 'Faculty' || p[1] === 'Guest'; });
      var students = seated.people.filter(function (p) { return p[1] !== 'Faculty' && p[1] !== 'Guest'; });
      body = '<h3 style="margin-bottom:var(--s1)">Adults</h3><ul class="list">' + adults.map(function (p) { return ui.row({ title: p[0], meta: p[1] }); }).join('') + '</ul>' +
        '<h3 style="margin:var(--s4) 0 var(--s1)">Students</h3><ul class="list">' + students.map(function (p) {
          return ui.row({ title: p[0], aside: (p[2] ? ui.badge(p[2], 'quiet') + ' ' : '') + ui.formChip(p[1]) });
        }).join('') + '</ul>';
    }
    var n = seated ? seated.students + seated.faculty + seated.guests : 0;
    SM.panel.open({ key: 'table-' + num, title: 'Table ' + num, sub: SM.plural(n, 'person', 'people') + ' · ' + t.seats + ' seats' + (t.row ? ' · row ' + t.row : ''), body: body });
  }

  SM.view('seating', {
    label: 'Seating', step: 3,
    done: function (state) { return !!state.last && !state.last.counts.fail; },
    render: function (state, draft) {
      var head = '<div class="view-head"><div><h1 id="view-title">Seating</h1><p>Sort, look over the tables, and fix anything by hand.</p></div></div>';
      if (!state.last) return head + emptyState(state);
      return head + '<div class="stack">' + summary(state) + '<div class="grid-2"><div class="stack">' + roomCard(state, draft) + '</div><div class="stack">' + checksCard(state.last) + needsCard(state.last) + '</div></div></div>';
    }
  });

  // Sort or Shuffle. A seating that already exists is replaced only after asking.
  function sort(action, replace) {
    var noteEl = document.getElementById('sort-note'), note = noteEl ? noteEl.value.trim() : '';
    SM.run(action, { note: note, replace: !!replace }).then(function (answer) {
      if (answer && answer.confirm) {
        SM.dialog({
          title: action === 'shuffle' ? 'Shuffle the seating?' : 'Sort again?',
          body: '<p>This replaces the current seating, including any changes made by hand. People in Locked seats stay where they are.</p>',
          confirm: action === 'shuffle' ? 'Shuffle' : 'Sort again',
          onConfirm: function () { sort(action, true); }
        });
        return;
      }
      if (SM.answered(answer, false)) SM.toast(SM.plural(answer.state.last.seated.students, 'student') + ' and ' + answer.state.last.seated.faculty + ' faculty seated.');
    });
  }
  SM.on('sort', function () { sort('sort', false); });
  SM.on('shuffle', function () { sort('shuffle', false); });
  SM.on('checkAgain', function () { SM.run('checkAgain').then(function (answer) { SM.answered(answer, 'Checked again.'); }); });
  SM.on('openTable', function (el) {
    selected = Number(el.getAttribute('data-table'));
    SM.render();
    tablePanel(selected);
  });
}());
