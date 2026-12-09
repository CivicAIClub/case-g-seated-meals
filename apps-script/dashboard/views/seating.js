/*
 * Seating: Sort, then look at the result and fix anything by hand. The room map with each table's
 * count and a dot where something is wrong, find a person, the checks in plain words, what needs
 * a person (with the fix as a button), the waiters, and a table's people in the side panel, where
 * each person can be moved to another table or kept in place for the next Sort.
 *
 * The script sends state.last (the last Sort, from task 1), state.seat (everyone in SM Seating,
 * and how many were moved or kept by hand) and state.waiters. Hand changes go through SM_api:
 * move, keep and letGo (Task 2 in Main.gs); each one checks the seating again right away.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;
  var selected = null, found = null;

  function tone(result) { return /^pass$/i.test(result) ? 'ok' : /^warning$/i.test(result) ? 'warn' : /^fail$/i.test(result) ? 'bad' : 'quiet'; }
  function seatedAt(last, num) { return last && last.tables[String(num)]; }
  function peopleAt(num) { return ((SM.state.seat && SM.state.seat.people) || []).filter(function (p) { return String(p.table) === String(num); }); }

  // Tables a check's details name ("table 12", "Tables 3 and 4"), with the worst result for each,
  // so the map can put a dot where something is wrong.
  function flagsFromChecks(last) {
    var flags = {};
    last.check.forEach(function (r) {
      var t = tone(r.result);
      if (t !== 'warn' && t !== 'bad') return;
      var m, re = /\btables?\s+((?:\d+(?:\s*(?:,|and|&)\s*)?)+)/gi;
      while ((m = re.exec(r.details || ''))) {
        m[1].split(/\s*(?:,|and|&)\s*/).forEach(function (n) { if (n && flags[n] !== 'bad') flags[n] = t; });
      }
    });
    return flags;
  }

  function tableLook(t, last, flags) {
    var seated = seatedAt(last, t.num);
    if (!t.inUse) return { cls: 'is-off', label: 'Table ' + t.num + ', not set' };
    if (!seated) return { cls: 'is-on', count: 0, label: 'Table ' + t.num + ', nobody seated' };
    var n = seated.students + seated.faculty + seated.guests;
    var flag = n > t.seats ? 'bad' : !seated.faculty ? 'warn' : flags[String(t.num)] || '';
    var found1 = found && String(found.table) === String(t.num);
    return { cls: 'is-on' + (found1 ? ' is-found' : ''), count: n, flag: flag,
      label: 'Table ' + t.num + ', ' + SM.plural(n, 'person', 'people') + ' at ' + t.seats + ' seats' + (flag === 'bad' ? ', more than its seats' : !seated.faculty ? ', no faculty' : flag ? ', a check needs a look' : '') + (found1 ? ', ' + found.name + ' sits here' : '') };
  }

  // ---------- Before the first Sort ----------

  function emptyState(state) {
    var note = ui.field({ id: 'sort-note', label: 'Note for the run log (optional)', placeholder: 'For example: first try for Candlelight' });
    return '<div class="card">' + ui.empty({
      art: 'table', title: 'Nobody is seated yet',
      body: state.people ? SM.plural(state.people.total, 'person', 'people') + ' to seat at ' + SM.plural(state.people.tablesSet, 'table') + '. Sort uses the Set up choices, and you can move people by hand afterwards.' : 'Sort needs the student list first. Set up says what is missing.',
      actions: ui.button('Sort', { kind: 'primary', size: 'large', action: 'sort', busy: SM.busy === 'sort', disabled: !state.people || !!SM.busy })
    }) + '<div class="seat-note">' + note + '</div></div>';
  }

  // ---------- After a Sort ----------

  function summary(state) {
    var last = state.last, c = last.counts, need = c.warning + c.fail, checks = c.pass + need, hand = state.seat || { moved: 0, kept: 0 };
    var line = SM.stats([[last.seated.students, 'students'], [last.seated.faculty, 'faculty'], last.seated.guests ? [last.seated.guests, last.seated.guests === 1 ? 'guest' : 'guests'] : null, [Object.keys(last.tables).length, 'tables']]);
    var result = need ? ui.badge(SM.plural(need, 'check') + ' need' + (need === 1 ? 's' : '') + ' a look', c.fail ? 'bad' : 'warn') : ui.badge(checks + ' of ' + checks + ' checks pass', 'ok');
    var handLine = [hand.moved ? SM.plural(hand.moved, 'person', 'people') + ' moved by hand' : '', hand.kept ? hand.kept + ' kept in place' : ''].filter(Boolean).join(' · ');
    var buttons = '<div class="row-gap">' + ui.button('Check again', { kind: 'plain', action: 'checkAgain', busy: SM.busy === 'checkAgain', disabled: !!SM.busy, aria: 'Check again after changing SM Seating in the spreadsheet' }) + ui.button('Shuffle', { action: 'shuffle', busy: SM.busy === 'shuffle', disabled: !!SM.busy, aria: 'Shuffle: sort again with a different shuffle' }) +
      ui.button('Sort again', { action: 'sort', busy: SM.busy === 'sort', disabled: !!SM.busy }) + '</div>';
    return '<div class="card"><div class="card-head seat-summary"><div class="row-gap">' + line + result + '</div>' + buttons + '</div>' +
      '<p class="muted small seat-meta">' + (last.run ? 'Sorted ' + esc(last.run.time) + ' by ' + esc(last.run.who) : '') + (handLine ? (last.run ? ' · ' : '') + esc(handLine) : '') + '</p></div>';
  }

  function findBox() {
    return '<div class="field typeahead seat-find"><label class="label" for="find-person">Find a person</label>' +
      '<input class="input" id="find-person" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="find-options" data-input="findType" placeholder="Type a name" value="' + esc(found ? found.name : '') + '">' +
      '<ul class="options" id="find-options" role="listbox" aria-label="People who match" hidden></ul></div>';
  }

  function roomCard(state, draft) {
    var last = state.last, flags = flagsFromChecks(last);
    return ui.card({
      title: 'The room', hint: 'Click a table to see who sits there and move people.',
      aside: findBox(),
      body: ui.roomMap({ tables: draft.tables, action: 'openTable', selected: selected, label: 'Tables after the sort. Use the arrow keys to move between tables, and Enter to open one.', look: function (t) { return tableLook(t, last, flags); } }) +
        '<div class="room-legend"><span>' + ui.dot('warn') + 'No faculty, or a check needs a look</span><span>' + ui.dot('bad') + 'More people than seats</span><span><i class="is-off"></i>Not set</span></div>'
    });
  }

  function checksCard(last) {
    var open = last.check.filter(function (r) { return tone(r.result) === 'warn' || tone(r.result) === 'bad'; });
    var item = function (r) {
      var i = last.check.indexOf(r);
      return '<li><button type="button" class="list-row row-button" data-action="openCheck" data-check="' + i + '">' + ui.dot(tone(r.result)) +
        '<span class="main"><span class="title">' + esc(r.rule) + '</span></span><span class="aside">' + esc(r.result) + '</span>' + SM.icons.chevron + '</button></li>';
    };
    var body = open.length ? '<ul class="list">' + open.map(item).join('') + '</ul>' : '<p class="muted">Every check passes.</p>';
    body += '<details class="seat-more"><summary class="btn btn-plain btn-small">All ' + last.check.length + ' checks' + SM.icons.chevron + '</summary><ul class="list">' + last.check.map(item).join('') + '</ul></details>';
    return ui.card({ title: 'Checks', body: body });
  }

  // A fix for one SM Needs you row, where the page has one.
  function needFix(n) {
    var text = (n[2] || '') + ' ' + (n[0] || '');
    var who = (SM.state.directory || []).filter(function (p) { return p.name === n[1]; });
    if (/add them to Not attending/i.test(text) && who.length === 1) return ui.button('Not coming', { size: 'small', action: 'needNotComing', attrs: { 'data-id': who[0].id } });
    if (/faculty form|Faculty list|Colleague|guest/i.test(text)) return ui.tabLink('Faculty', 'Open answers', { size: 'small' });
    if (/No faculty at this table/i.test(text)) return ui.button('Open table', { size: 'small', action: 'openTable', attrs: { 'data-table': String(n[1]).replace(/\D+/g, '') } });
    return '';
  }
  function needsCard(last) {
    if (!last.needs.count) return ui.card({ title: 'Needs you', body: '<p class="muted">Nothing needs a person right now.</p>' });
    var body = '<ul class="list">' + last.needs.first.map(function (n) {
      return '<li class="list-row">' + ui.dot('warn') + '<div class="main"><div class="title">' + esc(n[1] || n[0]) + '</div><div class="meta">' + esc(n[2]) + '</div></div>' + needFix(n) + '</li>';
    }).join('') + '</ul>' +
      (last.needs.count > last.needs.first.length ? '<p class="muted small">And ' + (last.needs.count - last.needs.first.length) + ' more.</p>' : '') +
      '<div class="seat-link">' + ui.tabLink('SM Needs you', 'Open all ' + last.needs.count + ' in SM Needs you', { size: 'small' }) + '</div>';
    return ui.card({ title: 'Needs you', aside: ui.badge(String(last.needs.count), 'warn'), body: body });
  }

  function waitersCard(state) {
    var w = state.waiters;
    if (!w) return '';
    var forms = Object.keys(w.byForm).filter(function (f) { return w.byForm[f].waiters || w.byForm[f].assistants; });
    var table = forms.length ? '<table class="seat-table"><thead><tr><th scope="col">Form</th><th scope="col" class="n">Waiters</th><th scope="col" class="n">Assistants</th></tr></thead><tbody>' +
      forms.map(function (f) { return '<tr><td>' + ui.formChip(f) + '</td><td class="n">' + esc(w.byForm[f].waiters) + '</td><td class="n">' + esc(w.byForm[f].assistants) + '</td></tr>'; }).join('') + '</tbody></table>'
      : '<p class="muted">Nobody waits at this meal.</p>';
    var y = w.year, total = y.none + y.once + y.more || 1;
    var bar = '<div class="seat-bar" aria-hidden="true"><span style="width:' + (100 * y.none / total) + '%"></span><span style="width:' + (100 * y.once / total) + '%"></span><span style="width:' + (100 * y.more / total) + '%"></span></div>';
    return ui.card({
      title: 'Waiters',
      body: '<h3 class="seat-sub">This meal</h3>' + table +
        '<h3 class="seat-sub">The year so far, counting this meal</h3>' + bar +
        '<ul class="seat-key"><li><i class="k0"></i><b>' + esc(y.none) + '</b> haven\'t waited</li><li><i class="k1"></i><b>' + esc(y.once) + '</b> once</li><li><i class="k2"></i><b>' + esc(y.more) + '</b> twice or more</li></ul>'
    });
  }

  // ---------- A table's people, in the side panel ----------

  function moveSelect(p) {
    var tables = SM.state.tables.filter(function (t) { return t.inUse && String(t.num) !== String(p.table); });
    return '<select class="select select-small" data-change="movePerson" data-key="' + esc(p.key) + '" aria-label="Move ' + esc(p.name) + ' to another table"' + (p.locked || SM.busy ? ' disabled' : '') + '>' +
      '<option value="">Move to…</option>' + tables.map(function (t) {
        var n = peopleAt(t.num).length;
        return '<option value="' + esc(t.num) + '">Table ' + esc(t.num) + ' · ' + n + ' of ' + esc(t.seats) + (n >= t.seats ? ' (full)' : '') + '</option>';
      }).join('') + '</select>';
  }
  function keepButton(p) {
    return p.locked ? ui.button('Let go', { size: 'small', kind: 'plain', action: 'letGo', disabled: !!SM.busy, attrs: { 'data-key': p.key }, aria: 'Let ' + p.name + ' go: they can move when you sort again' })
      : ui.button('Keep here', { size: 'small', kind: 'plain', action: 'keepPerson', disabled: !!SM.busy, attrs: { 'data-key': p.key }, aria: 'Keep ' + p.name + ' at this table when you sort again' });
  }
  function personRow(p) {
    var marks = [];
    if (p.role) marks.push(ui.badge(p.role, 'info'));
    if (p.locked) marks.push(ui.badge('Kept here', 'quiet'));
    if (p.moved) marks.push(ui.badge('Moved by hand', 'quiet'));
    var guest = p.kind === 'Guest';
    var what = p.kind === 'Student' ? ui.formChip(p.form) : '<span class="form-chip"><span class="dot"></span>' + esc(p.kind) + '</span>';
    return '<li class="list-row person-row' + (found && found.key === p.key && p.key ? ' is-found' : '') + '"><div class="main"><div class="person-line"><span class="title">' + esc(p.name) + '</span>' + what + marks.join('') + '</div>' +
      (guest ? '<div class="meta">Moves with their host.</div>' : '<div class="person-actions">' + moveSelect(p) + keepButton(p) + '</div>') + '</div></li>';
  }
  function tablePanel(num) {
    var t = SM.state.tables.filter(function (x) { return x.num === num; })[0];
    if (!t || !SM.state.last) return;
    var everyone = peopleAt(num), body;
    if (!everyone.length) body = '<p class="muted">Nobody is seated at this table.</p>';
    else {
      var adults = everyone.filter(function (p) { return p.kind === 'Faculty' || p.kind === 'Guest'; });
      var students = everyone.filter(function (p) { return p.kind !== 'Faculty' && p.kind !== 'Guest'; });
      body = '<h3 class="seat-sub">Adults and guests</h3>' + (adults.length ? '<ul class="list">' + adults.map(personRow).join('') + '</ul>' : '<p class="muted small">No faculty at this table. Move one here from another table.</p>') +
        '<h3 class="seat-sub">Students</h3><ul class="list">' + students.map(personRow).join('') + '</ul>';
    }
    var n = everyone.length;
    SM.panel.open({ key: 'table-' + num, title: 'Table ' + num, sub: n + ' of ' + t.seats + ' seats' + (n > t.seats ? ' · ' + (n - t.seats) + ' too many' : '') + (t.row ? ' · row ' + t.row : ''), body: body });
  }
  function checkPanel(i) {
    var r = SM.state.last.check[i];
    if (!r) return;
    var details = String(r.details || 'No details.').replace(/\.\s+(?=[A-Z])/g, '.\n').split('\n');
    SM.panel.open({ key: 'check-' + i, title: r.rule, sub: r.result, body: '<div class="notice is-' + (tone(r.result) === 'ok' ? 'info' : tone(r.result)) + '">' + ui.dot(tone(r.result)) + '<div class="body">' +
      details.map(function (d) { return '<p>' + esc(d) + '</p>'; }).join('') + '</div></div>' +
      '<p class="muted small" style="margin-top:var(--s4)">' + ui.tabLink('SM Check', 'Open SM Check', { size: 'small' }) + '</p>' });
  }
  // Redraws an open table panel after the state changed (a move, a keep).
  function refreshPanel() {
    if (selected !== null && SM.panel.isOpen('table-' + selected)) tablePanel(selected);
  }

  SM.view('seating', {
    label: 'Seating', step: 3,
    done: function (state) { return !!state.last && !state.last.counts.fail; },
    render: function (state, draft) {
      var head = '<div class="view-head"><div><h1 id="view-title">Seating</h1><p>Sort, look over the tables, and fix anything by hand.</p></div></div>';
      if (!state.last) return head + emptyState(state);
      return head + '<div class="stack">' + summary(state) + '<div class="grid-2"><div class="stack">' + roomCard(state, draft) + waitersCard(state) + '</div><div class="stack">' + checksCard(state.last) + needsCard(state.last) + '</div></div></div>' +
        '<div class="view-foot">' + ui.button('Next: Share', { kind: 'primary', action: 'go', attrs: { 'data-view': 'share' } }) + '</div>';
    }
  });

  // ---------- Sort, Shuffle and Check again ----------

  // A seating that already exists is replaced only after asking. The question says what hand
  // changes are lost and which stay.
  function sort(action, replace) {
    var noteEl = document.getElementById('sort-note'), note = noteEl ? noteEl.value.trim() : '';
    SM.run(action, { note: note, replace: !!replace }).then(function (answer) {
      if (answer && answer.confirm) {
        var h = answer.hand || { moved: 0, kept: 0 }, lines = [];
        if (h.moved) lines.push('You moved ' + SM.plural(h.moved, 'person', 'people') + ' by hand. Sorting again ' + (h.kept ? 'keeps the ' + h.kept + ' you kept in place and redoes the rest.' : (h.moved === 1 ? 'redoes that move.' : 'redoes those moves.')));
        else if (h.kept) lines.push('Sorting again keeps the ' + h.kept + ' you kept in place and redoes everyone else.');
        else lines.push('This replaces the current seating. Anyone kept in place stays where they are.');
        SM.dialog({
          title: action === 'shuffle' ? 'Shuffle the seating?' : 'Sort again?',
          body: lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join(''),
          confirm: action === 'shuffle' ? 'Shuffle' : 'Sort again',
          onConfirm: function () { sort(action, true); }
        });
        return;
      }
      if (SM.answered(answer, false)) {
        found = null;
        SM.toast(SM.plural(answer.state.last.seated.students, 'student') + ' and ' + answer.state.last.seated.faculty + ' faculty seated.');
        refreshPanel();
      }
    });
  }
  SM.on('sort', function () { sort('sort', false); });
  SM.on('shuffle', function () { sort('shuffle', false); });
  SM.on('checkAgain', function () { SM.run('checkAgain').then(function (answer) { SM.answered(answer, 'Checked again.'); }); });
  SM.on('openTable', function (el) {
    var n = Number(el.getAttribute('data-table'));
    if (!n) return;
    if (SM.current !== 'seating') { SM.go('seating'); }
    selected = n;
    SM.render();
    tablePanel(selected);
  });
  SM.on('openCheck', function (el) { checkPanel(Number(el.getAttribute('data-check'))); });

  // ---------- Hand changes ----------

  function person(key) { return ((SM.state.seat && SM.state.seat.people) || []).filter(function (p) { return p.key === key; })[0]; }
  function afterChange(answer, undo) {
    var ok = SM.answered(answer, false);
    refreshPanel();
    if (ok) SM.toast(String(answer.message), undo ? { undo: undo } : {});
    return ok;
  }
  SM.onChange('movePerson', function (el) {
    var key = el.getAttribute('data-key'), to = Number(el.value), p = person(key);
    if (!to || !p) return;
    var from = Number(p.table), why = p.why;
    SM.run('move', { key: key, to: to }).then(function (answer) {
      afterChange(answer, function () { SM.run('move', { key: key, to: from, why: why }).then(function (a) { afterChange(a); }); });
    });
  });
  SM.on('keepPerson', function (el) {
    var key = el.getAttribute('data-key');
    SM.run('keep', { key: key }).then(function (answer) {
      afterChange(answer, function () { SM.run('letGo', { key: key }).then(function (a) { afterChange(a); }); });
    });
  });
  SM.on('letGo', function (el) {
    var key = el.getAttribute('data-key');
    SM.run('letGo', { key: key }).then(function (answer) {
      afterChange(answer, function () { SM.run('keep', { key: key }).then(function (a) { afterChange(a); }); });
    });
  });
  SM.on('needNotComing', function (el) {
    SM.run('addNotComing', { ids: [el.getAttribute('data-id')], why: 'Said so on the faculty form', every: false }).then(function (answer) {
      if (SM.answered(answer, false)) SM.toast(answer.message + ' Sort again to give their seat to someone else.');
    });
  });

  // ---------- Find a person ----------

  function findOptions(input, list) {
    var box = document.getElementById('find-options');
    if (!box) return;
    if (!list.length) { box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
    box.innerHTML = list.map(function (p, i) {
      return '<li role="option" id="find-opt-' + i + '" class="option" data-i="' + i + '" aria-selected="' + (i === 0 ? 'true' : 'false') + '"><span>' + esc(p.name) + '</span><span class="meta">Table ' + esc(p.table) + '</span></li>';
    }).join('');
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', 'find-opt-0');
  }
  var lastList = [];
  function pick(i) {
    var p = lastList[i];
    if (!p) return;
    found = p;
    selected = Number(p.table) || null;
    SM.render();
    if (selected) tablePanel(selected);
  }
  SM.onInput('findType', function (el) {
    if (!el.value.trim()) { found = null; }
    lastList = SM.suggest(el.value, (SM.state.seat && SM.state.seat.people) || [], 6);
    findOptions(el, lastList);
  });
  document.addEventListener('keydown', function (ev) {
    if (!ev.target || ev.target.id !== 'find-person') return;
    var box = document.getElementById('find-options');
    if (!box || box.hidden) return;
    var opts = Array.prototype.slice.call(box.querySelectorAll('.option')), i = opts.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      var next = (i + (ev.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach(function (o, k) { o.setAttribute('aria-selected', k === next ? 'true' : 'false'); });
      ev.target.setAttribute('aria-activedescendant', opts[next].id);
    } else if (ev.key === 'Enter' && i >= 0) { ev.preventDefault(); pick(i); }
    else if (ev.key === 'Escape') { box.hidden = true; ev.target.setAttribute('aria-expanded', 'false'); ev.stopPropagation(); }
  });
  document.addEventListener('mousedown', function (ev) {
    var o = ev.target.closest && ev.target.closest('#find-options .option');
    if (o) { ev.preventDefault(); pick(Number(o.getAttribute('data-i'))); }
  });

  // ---------- This screen's own styles (task 5 moves shared ones into styles.css) ----------
  var css = document.createElement('style');
  css.textContent =
    '.seat-note { max-width: 360px; margin: 0 auto var(--s5); }' +
    '.seat-summary { margin-bottom: 0; align-items: center; }' +
    '.seat-meta { margin-top: var(--s2); }' +
    '.seat-find { width: 240px; margin: 0; }' +
    '.seat-find .label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }' +
    '.seat-more { margin-top: var(--s3); }' +
    '.seat-more summary { list-style: none; }' +
    '.seat-more summary::-webkit-details-marker { display: none; }' +
    '.seat-more[open] summary .chev { transform: rotate(180deg); }' +
    '.seat-link { margin-top: var(--s2); }' +
    '.seat-sub { font-size: var(--text-13); font-weight: var(--semibold); color: var(--ink-2); margin: var(--s4) 0 var(--s2); }' +
    '.seat-sub:first-child { margin-top: 0; }' +
    '.row-button { width: 100%; background: none; border: 0; border-top: 1px solid var(--line); text-align: left; cursor: pointer; font: inherit; color: inherit; padding: var(--s3) var(--s2); border-radius: 0; }' +
    'li:first-child > .row-button { border-top: 0; }' +
    '.row-button:hover { background: var(--sunk); }' +
    '.row-button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }' +
    '.row-button .chev { transform: rotate(-90deg); color: var(--ink-4); flex: none; }' +
    '.seat-table { width: 100%; border-collapse: collapse; font-size: var(--text-13); }' +
    '.seat-table th { text-align: left; font-weight: var(--medium); color: var(--ink-3); padding: var(--s1) 0; border-bottom: 1px solid var(--line); }' +
    '.seat-table td { padding: var(--s2) 0; border-bottom: 1px solid var(--line); }' +
    '.seat-table .n { text-align: right; font-variant-numeric: tabular-nums; width: 88px; }' +
    '.seat-bar { display: flex; height: 8px; border-radius: var(--radius-pill); overflow: hidden; background: var(--sunk); }' +
    '.seat-bar span:nth-child(1), .seat-key .k0 { background: var(--line-strong); }' +
    '.seat-bar span:nth-child(2), .seat-key .k1 { background: var(--accent); }' +
    '.seat-bar span:nth-child(3), .seat-key .k2 { background: var(--ink-2); }' +
    '.seat-key { list-style: none; padding: 0; margin: var(--s3) 0 0; display: flex; flex-wrap: wrap; gap: var(--s2) var(--s4); color: var(--ink-2); font-size: var(--text-13); }' +
    '.seat-key b { font-variant-numeric: tabular-nums; color: var(--ink); }' +
    '.seat-key i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: var(--s2); vertical-align: -1px; }' +
    '.person-row { align-items: flex-start; }' +
    '.person-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s2); }' +
    '.person-row .meta { margin-top: var(--s1); }' +
    '.person-row.is-found { background: var(--accent-soft); margin: 0 calc(-1 * var(--s3)); padding-left: var(--s3); padding-right: var(--s3); border-radius: var(--radius-sm); }' +
    '.person-actions { display: flex; align-items: center; gap: var(--s2); margin-top: var(--s2); }' +
    '.select-small { height: 32px; font-size: var(--text-13); padding-top: 0; padding-bottom: 0; width: 170px; }' +
    '.tbl.is-found { box-shadow: 0 0 0 3px var(--accent); }' +
    '.badge.is-info { background: var(--accent-soft); color: var(--accent-hover); }';
  document.head.appendChild(css);
}());
