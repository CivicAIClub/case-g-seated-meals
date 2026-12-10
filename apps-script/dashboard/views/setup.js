/*
 * Set up: how tables are built, which tables are set, what each table gets, who waits, the rules
 * in order, and the faculty switches. Every change saves a moment later (SM.edit), into the
 * Event, Rules and Tables tabs. What is rarely changed (the meal's name and date, the season, the
 * shuffle number) is under More settings.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  // A table's seats, using the Seats per table being edited for tables that follow it.
  function seatsOf(t, state, draft) { return t.seats === state.event.seats ? draft.event.seats || 0 : t.seats; }

  function tablesCard(state, draft) {
    var set = draft.tables.filter(function (t) { return t.inUse; }), seats = 0;
    set.forEach(function (t) { seats += seatsOf(t, state, draft); });
    var coming = state.people ? state.people.total : null;
    var short = coming !== null && coming > seats;
    var map = ui.roomMap({
      tables: draft.tables, action: 'toggleTable', pressed: true, label: 'Tables in the dining hall. Press a table to set or clear it.',
      look: function (t) { return { cls: t.inUse ? 'is-set' : 'is-off', pressed: t.inUse, label: 'Table ' + t.num + (t.inUse ? ', set' : ', not set') }; }
    });
    var legend = '<div class="room-legend"><span><i class="is-set"></i>Set: a solid circle</span><span><i class="is-off"></i>Not set: a dashed circle</span><span class="how">Click a table to set or clear it, or drag across several.</span></div>';
    var line = SM.figures([[set.length, set.length === 1 ? 'table' : 'tables'], [seats, 'seats'], coming === null ? null : [coming, 'coming']], { small: true });
    var warn = short ? ui.notice({ tone: 'warn', lines: [(coming - seats === 1 ? 'There is 1 more person' : 'There are ' + (coming - seats) + ' more people') + ' coming than seats. Set more tables, or add seats at each table.'] }) : '';
    return ui.card({ title: 'Tables', body: map + legend + '<div class="tables-count">' + line + '</div>' + (warn ? '<div style="margin-top:var(--s4)">' + warn + '</div>' : '') });
  }

  function buildCard(state, draft) {
    var e = draft.event, same = state.meal && state.meal.sameTables;
    // A lunch rotation: everyone keeps their table from an earlier meal, so the choice below only
    // matters for anyone who wasn't there.
    var note = same ? ui.notice({ tone: 'info', lines: ['Everyone who was at ' + same.name + ' keeps their table. Sort picks the waiters again, and seats anyone new the way you choose here.'] }) : '';
    var select = '<select class="select" id="together-by" data-change="togetherBy" aria-label="Keep together by"' + (e.sort !== 'Together' ? ' disabled' : '') + '>' +
      state.choices.together.map(function (t) { return '<option' + (t === e.togetherBy ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>';
    return ui.card({
      title: 'How tables are built',
      body: note + '<div class="choices" role="radiogroup" aria-label="How tables are built">' +
        ui.choice({ name: 'sort', value: 'Mixed', change: 'sort', on: e.sort === 'Mixed', title: 'Mix the forms', hint: 'Every table gets students from each form.' }) +
        ui.choice({ name: 'sort', value: 'Together', change: 'sort', on: e.sort === 'Together', title: 'Keep groups together', hint: 'A group shares a table, or neighboring tables if it is too big for one.', extra: select }) +
        '</div>'
    });
  }

  function eachTableCard(draft) {
    var e = draft.event;
    return ui.card({
      title: 'At each table',
      body: '<div class="steppers">' +
        ui.stepper({ id: 'seats', label: 'Seats', value: e.seats, min: 1, max: 30, change: 'perTable' }) +
        ui.stepper({ id: 'adults', label: 'Faculty', value: e.adults, min: 0, max: 10, change: 'perTable' }) +
        ui.stepper({ id: 'waiters', label: 'Waiters', value: e.waiters, min: 0, max: 5, change: 'perTable' }) +
        ui.stepper({ id: 'assistants', label: 'Assistants', value: e.assistants, min: 0, max: 5, change: 'perTable' }) + '</div>'
    });
  }

  function whoWaitsCard(state, draft) {
    var forms = state.choices.forms, byForm = (state.people && state.people.byForm) || {};
    function row(key, title) {
      var list = draft.event[key], eligible = 0;
      forms.forEach(function (f) { if (!list || list.indexOf(f) >= 0) eligible += byForm[f] || 0; });
      return '<div class="waits-row"><div class="row-head"><h3>' + esc(title) + '</h3>' +
        (state.people ? '<span class="muted small tabular">' + esc(SM.plural(eligible, 'student')) + ' can</span>' : '') + '</div><div class="chips">' +
        forms.map(function (f) { return ui.chip({ label: f, form: f, value: f, on: !list || list.indexOf(f) >= 0, change: key }); }).join('') + '</div></div>';
    }
    return ui.card({ title: 'Who waits', body: row('waiterForms', 'Waiters come from') + row('assistantForms', 'Assistants come from') });
  }

  function rulesCard(state, draft) {
    var sort = draft.event.sort, meal = state.meal || {}, off = meal.rulesOff || [];
    var items = draft.rules.map(function (r, i) {
      // A same-tables meal turns off the rules against repeat tables (Sort does this, not the Rules tab).
      var sameOff = off.indexOf(r.id) >= 0;
      var idle = sameOff || (r.onlyFor && r.onlyFor !== sort), why = '';
      if (sameOff) why = 'Off for this meal: everyone keeps their table from ' + meal.sameTables.name + '.';
      else if (idle) why = r.onlyFor === 'Together' ? 'Only used when groups are kept together.' : 'Only used when the forms are mixed.';
      else if (r.missing && r.on) why = 'The student list has no ' + r.needs + ' column, so this can\'t be checked.';
      var text = esc(r.text);
      if (r.hasValue) text = text.replace('this many', '<input class="inline-num" type="number" min="1" step="1" id="rule-value-' + esc(r.id) + '" data-change="ruleValue" data-rule="' + i + '" value="' + esc(r.value) + '" aria-label="How many">');
      return '<li class="rank-row' + (r.on ? '' : ' is-off') + (idle ? ' is-idle' : '') + '" data-rank="' + i + '">' +
        '<button type="button" class="handle" id="rule-handle-' + esc(r.id) + '" data-rule="' + i + '" draggable="true" aria-label="Move rule ' + (i + 1) + ': ' + esc(r.text) + '. Use the up and down arrow keys.">' + SM.icons.grip + '</button>' +
        '<span class="rank-num">' + (i + 1) + '</span>' +
        '<span class="rank-text">' + text + (why ? '<span class="why">' + esc(why) + '</span>' : '') + '</span>' +
        '<label class="switch-control"><input type="checkbox" role="switch" class="switch" id="rule-on-' + esc(r.id) + '" data-change="ruleOn" data-rule="' + i + '"' + (r.on ? ' checked' : '') + ' aria-label="Use this rule: ' + esc(r.text) + '">' + SM.ui.switchWord + '</label></li>';
    }).join('');
    return ui.card({
      title: 'Rules, most important first',
      aside: ui.button('Back to the usual order', { kind: 'plain', size: 'small', action: 'rulesDefault' }),
      body: '<ol class="ranked" id="rules">' + items + '</ol>'
    });
  }

  function facultyCard(draft) {
    var e = draft.event;
    return ui.card({
      title: 'Faculty',
      body: ui.switch({ id: 'seatChorus', change: 'facultySwitch', on: e.seatChorus, label: 'Seat Festival Chorus faculty', hint: 'Off for Candlelight, when they eat early.' }) +
        ui.switch({ id: 'familyOwnTable', change: 'facultySwitch', on: e.familyOwnTable, label: 'Families get their own table', hint: 'Faculty bringing family are the only faculty at their table.' }) +
        ui.switch({ id: 'seatNoAnswer', change: 'facultySwitch', on: e.seatNoAnswer, label: 'Seat faculty who didn\'t answer', hint: 'Uses the Faculty list.' })
    });
  }

  function moreCard(state, draft) {
    var e = draft.event, p = state.people;
    return '<details class="card" id="more-settings"><summary>More settings' + SM.icons.chevron + '</summary><div class="fields">' +
      ui.field({ id: 'meal-name', label: 'Meal name', value: e.name, change: 'mealName' }) +
      ui.field({ id: 'meal-date', label: 'Date', type: 'date', value: e.date, change: 'mealDate' }) +
      ui.field({ id: 'season', label: 'Season', value: p ? p.season : '', readonly: true }) +
      ui.field({ id: 'shuffle-number', label: 'Shuffle number', value: state.event.seed, readonly: true }) +
      '</div><p class="muted small row-gap" style="margin-top:var(--s4)">Season, form names and column names are set in the Event tab. ' + ui.tabLink('Event', 'Open the Event tab', { size: 'small' }) + '</p></details>';
  }

  SM.view('setup', {
    label: 'Set up', step: 1,
    done: function (state) { return !!state.people && state.tables.some(function (t) { return t.inUse; }); },
    render: function (state, draft) {
      var p = state.people;
      var head = '<div class="view-head"><h1 id="view-title">Set up</h1>' +
        (p ? SM.figures([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null]) : '') + '</div>';
      var problems = !p && state.problems.length ? ui.notice({ tone: 'bad', lines: state.problems }) : '';
      return head + problems + '<div class="grid-2"><div class="stack">' + buildCard(state, draft) + tablesCard(state, draft) + eachTableCard(draft) + whoWaitsCard(state, draft) + '</div>' +
        '<div class="stack">' + rulesCard(state, draft) + facultyCard(draft) + moreCard(state, draft) + '</div></div>' +
        '<div class="view-foot">' + ui.button('Next: People', { kind: 'primary', action: 'go', attrs: { 'data-view': 'people' } }) + '</div>';
    },
    after: function (root) { wireRuleDrag(root); wireTableDrag(root); }
  });

  // ---------- What the controls do ----------

  SM.onChange('sort', function (el) { SM.edit(function (d) { d.event.sort = el.value; }); });
  SM.onChange('togetherBy', function (el) { SM.edit(function (d) { d.event.togetherBy = el.value; }); });
  SM.onChange('perTable', function (el) {
    var n = SM.wholeValue(el);
    if (isNaN(n)) return;
    SM.edit(function (d) { d.event[el.id] = n; });
  });
  SM.onChange('facultySwitch', function (el) { SM.edit(function (d) { d.event[el.id] = el.checked; }); });
  ['waiterForms', 'assistantForms'].forEach(function (key) {
    SM.onChange(key, function () {
      var boxes = document.querySelectorAll('input[data-change="' + key + '"]'), list = [];
      Array.prototype.forEach.call(boxes, function (b) { if (b.checked) list.push(b.value); });
      SM.edit(function (d) { d.event[key] = list; });
    });
  });
  SM.on('toggleTable', function (el) {
    if (Date.now() < swallowClickUntil) return;
    var num = Number(el.getAttribute('data-table'));
    SM.edit(function (d) { d.tables.forEach(function (t) { if (t.num === num) t.inUse = !t.inUse; }); });
  });
  SM.onChange('ruleOn', function (el) { SM.edit(function (d) { d.rules[Number(el.getAttribute('data-rule'))].on = el.checked; }); });
  SM.onChange('ruleValue', function (el) {
    var n = parseInt(el.value, 10);
    if (isNaN(n) || n < 1) return;
    SM.edit(function (d) { d.rules[Number(el.getAttribute('data-rule'))].value = n; });
  });
  SM.onChange('mealName', function (el) { SM.edit(function (d) { d.event.name = el.value.trim(); }); });
  SM.onChange('mealDate', function (el) { if (el.value) SM.edit(function (d) { d.event.date = el.value; }); });
  SM.on('rulesDefault', function () {
    var order = (SM.state.choices.ruleOrder || []);
    SM.edit(function (d) { d.rules.sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); }); });
    SM.toast('Rules are back in the usual order.');
  });

  // Dragging across the room map sets (or clears) every table the pointer passes over: the first
  // table decides which. A plain click still toggles one table, and the keyboard works as before.
  var swallowClickUntil = 0;
  function wireTableDrag(root) {
    var room = root.querySelector('[data-room]');
    if (!room || !room.querySelector('[data-action="toggleTable"]')) return;
    var drag = null;
    function tableAt(ev) { var el = document.elementFromPoint(ev.clientX, ev.clientY); return el && el.closest ? el.closest('[data-action="toggleTable"]') : null; }
    room.addEventListener('pointerdown', function (ev) {
      var t = ev.target.closest('[data-action="toggleTable"]');
      if (!t || ev.button !== 0) return;
      drag = { on: t.getAttribute('aria-pressed') !== 'true', nums: [Number(t.getAttribute('data-table'))], moved: false };
    });
    room.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var t = tableAt(ev);
      if (!t) return;
      var n = Number(t.getAttribute('data-table'));
      if (drag.nums.indexOf(n) >= 0) return;
      drag.nums.push(n);
      drag.moved = true;
      drag.nums.forEach(function (k) {
        var b = room.querySelector('[data-table="' + k + '"]');
        if (b) { b.classList.toggle('is-set', drag.on); b.classList.toggle('is-off', !drag.on); }
      });
    });
    function finish() {
      if (!drag) return;
      var d = drag;
      drag = null;
      if (!d.moved) return;
      swallowClickUntil = Date.now() + 300;
      SM.edit(function (draft) { draft.tables.forEach(function (t) { if (d.nums.indexOf(t.num) >= 0) t.inUse = d.on; }); });
      SM.toast((d.on ? 'Set ' : 'Cleared ') + SM.plural(d.nums.length, 'table') + '.');
    }
    room.addEventListener('pointerup', finish);
    room.addEventListener('pointerleave', function () { if (drag && drag.moved) finish(); else drag = null; });
  }

  // Moves a rule from one place to another, and keeps the focus on its handle.
  function moveRule(from, to) {
    if (to < 0 || to >= SM.draft.rules.length || to === from) return;
    var id = SM.draft.rules[from].id;
    SM.edit(function (d) { d.rules.splice(to, 0, d.rules.splice(from, 1)[0]); });
    var handle = document.getElementById('rule-handle-' + id);
    if (handle) handle.focus();
  }
  document.addEventListener('keydown', function (ev) {
    var h = ev.target.closest && ev.target.closest('.handle');
    if (!h || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
    ev.preventDefault();
    var i = Number(h.getAttribute('data-rule'));
    moveRule(i, i + (ev.key === 'ArrowUp' ? -1 : 1));
  });
  // Dragging a rule by its handle to a new place.
  function wireRuleDrag(root) {
    var list = root.querySelector('#rules');
    if (!list) return;
    var from = null;
    function rowOf(el) { return el && el.closest ? el.closest('.rank-row') : null; }
    list.addEventListener('dragstart', function (ev) {
      var h = ev.target.closest('.handle');
      if (!h) return;
      from = Number(h.getAttribute('data-rule'));
      rowOf(h).classList.add('is-dragging');
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', String(from));
      ev.dataTransfer.setDragImage(rowOf(h), 20, 20);
    });
    list.addEventListener('dragover', function (ev) {
      if (from === null) return;
      ev.preventDefault();
      var row = rowOf(ev.target);
      Array.prototype.forEach.call(list.querySelectorAll('.is-over'), function (r) { r.classList.remove('is-over'); });
      if (row && Number(row.getAttribute('data-rank')) !== from) row.classList.add('is-over');
    });
    list.addEventListener('drop', function (ev) {
      ev.preventDefault();
      var row = rowOf(ev.target), start = from;
      from = null;
      if (start !== null && row) moveRule(start, Number(row.getAttribute('data-rank')));
      else SM.render();
    });
    list.addEventListener('dragend', function () { if (from !== null) { from = null; SM.render(); } });
  }
}());
