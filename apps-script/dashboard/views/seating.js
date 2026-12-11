/*
 * Seating: Sort, then look at the result and fix anything by hand. The room map with each table's
 * count and a dot where something is wrong, find a person, the checks in plain words, what needs
 * a person (with the fix as a button), the waiters, and a table's people in the side panel, where
 * each person can be moved to another table or kept in place for the next Sort.
 *
 * The script sends state.last (the last Sort, from task 1), state.seat (everyone in SM Seating,
 * and how many were moved or kept by hand) and state.waiters. Hand changes go through SM_api:
 * move, keep and letGo (Task 2 in Main.gs); each one checks the seating again right away.
 *
 * Dec 11: state.behind lists who is coming with no seat yet and who is seated but isn't coming.
 * A notice above the room seats them all (seatWaiting) or takes them all off (takeOff); a table's
 * panel can add one person there (Add someone) or take one person off (Not coming). Nobody else
 * moves.
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;
  // The table open in the side panel (its ring stays on the map) and the person found by name.
  // Both start over when another meal is in progress.
  var selected = null, found = null, shownMeal = null;
  // The table whose panel shows the Add someone box.
  var addingAt = null;

  function tone(result) { return /^pass$/i.test(result) ? 'ok' : /^warning$/i.test(result) ? 'warn' : /^fail$/i.test(result) ? 'bad' : 'quiet'; }
  // A check's result in words on the page: Passes, Needs a look, Fails (SM Check says Pass,
  // Warning, Fail). Anything else is shown as it is.
  var WORDS = { ok: 'Passes', warn: 'Needs a look', bad: 'Fails' };
  function word(result) { return WORDS[tone(result)] || String(result || ''); }
  function seatedAt(last, num) { return last && last.tables[String(num)]; }
  function peopleAt(num) { return ((SM.state.seat && SM.state.seat.people) || []).filter(function (p) { return String(p.table) === String(num); }); }

  // Tables a check's details name ("table 12", "Tables 3 and 4"), with the worst result for each,
  // so the map can put a dot where something is wrong. A check that names more than a few tables
  // is about the whole seating (the Together sort repeats tablemates on purpose, for example), so
  // it is left off the map: a dot on every table helps nobody find the one to fix.
  var MOST_FLAGGED = 6;
  function flagsFromChecks(last) {
    var flags = {};
    last.check.forEach(function (r) {
      var t = tone(r.result), named = [];
      if (t !== 'warn' && t !== 'bad') return;
      var m, re = /\btables?\s+((?:\d+(?:\s*(?:,|and|&)\s*)?)+)/gi;
      while ((m = re.exec(r.details || ''))) {
        m[1].split(/\s*(?:,|and|&)\s*/).forEach(function (n) { if (n && named.indexOf(n) < 0) named.push(n); });
      }
      if (named.length > MOST_FLAGGED) return;
      named.forEach(function (n) { if (flags[n] !== 'bad') flags[n] = t; });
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
      label: 'Table ' + t.num + ', ' + SM.plural(n, 'person', 'people') + ' at ' + SM.plural(t.seats, 'seat') + (flag === 'bad' ? ', more than its seats' : !seated.faculty ? ', no faculty' : flag ? ', a check needs a look' : '') + (found1 ? ', ' + found.name + ' sits here' : '') };
  }

  // ---------- Before the first Sort ----------

  function emptyState(state) {
    var note = ui.field({ id: 'sort-note', label: 'Note (optional)', placeholder: 'For example: first try for Candlelight' }) +
      '<p class="muted tiny">Kept with this sort in the spreadsheet\'s log.</p>';
    var same = state.meal && state.meal.sameTables;
    return '<div class="card">' + ui.empty({
      title: 'Nobody is seated yet',
      body: !state.people ? 'Sort needs the student list first. Set up says what is missing.'
        : SM.plural(state.people.total, 'person', 'people') + ' to seat at ' + SM.plural(state.people.tablesSet, 'table') + '. ' +
          (same ? 'Everyone who was at ' + same.name + ' keeps their table, and Sort picks the waiters again.' : 'Sort uses the Set up choices, and you can move people by hand afterwards.'),
      actions: ui.button('Sort', { kind: 'primary', size: 'large', action: 'sort', busy: SM.busy === 'sort', disabled: !state.people || !!SM.busy })
    }) + '<div class="seat-note">' + note + '</div></div>';
  }

  // ---------- After a Sort ----------

  function summary(state) {
    var last = state.last, c = last.counts, hand = state.seat || { moved: 0, kept: 0 };
    // Who is waiting comes first: the checks only look at the people who are seated.
    var result = ui.behindBadges(state) + ui.checkResults(c);
    var handLine = [hand.moved ? SM.plural(hand.moved, 'person', 'people') + ' moved by hand' : '', hand.kept ? hand.kept + ' kept in place' : ''].filter(Boolean).join(' · ');
    var buttons = '<div class="row-gap">' + ui.button('Check again', { kind: 'plain', action: 'checkAgain', busy: SM.busy === 'checkAgain', disabled: !!SM.busy, aria: 'Check again after changing SM Seating in the spreadsheet', attrs: { title: 'After changing SM Seating in the spreadsheet' } }) +
      ui.button('Shuffle', { action: 'shuffle', busy: SM.busy === 'shuffle', disabled: !!SM.busy, aria: 'Shuffle: sort again with a different shuffle' }) +
      ui.button('Sort again', { action: 'sort', busy: SM.busy === 'sort', disabled: !!SM.busy }) + '</div>';
    var same = state.meal && state.meal.sameTables;
    var meta = [last.run ? 'Sorted ' + SM.when(last.run.time) + ' by ' + last.run.who : '', same ? 'Same tables as ' + same.name : '', handLine].filter(Boolean).join(' · ');
    return '<section class="card" aria-label="The last sort"><div class="seat-summary"><div><div class="seat-results">' + result + '</div>' +
      '<p class="muted small seat-meta">' + esc(meta) + '</p></div>' + buttons + '</div></section>';
  }

  // Above the room: who is coming with no seat yet, and who is seated but isn't coming, each with
  // one button that seats them all, or takes them all off.
  function behindNotices(state) {
    var b = SM.behind(state), out = '';
    if (b.waiting.people) {
      out += ui.notice({ tone: 'warn', lines: [SM.behindSentence('waiting', b.waiting.people)], detail: SM.behindNames(b.waiting.items),
        actions: ui.button('Seat them', { kind: 'primary', size: 'small', action: 'seatWaiting', busy: SM.busy === 'seatWaiting', disabled: !!SM.busy }) });
    }
    if (b.extra.people) {
      out += ui.notice({ tone: 'warn', lines: [SM.behindSentence('extra', b.extra.people)], detail: SM.behindNames(b.extra.items),
        actions: ui.button('Take them off', { size: 'small', action: 'takeOffExtra', busy: SM.busy === 'takeOff', disabled: !!SM.busy }) });
    }
    return out ? '<div class="behind">' + out + '</div>' : '';
  }

  function findBox() {
    return ui.combobox({ id: 'find-person', label: 'Find a person', hideLabel: true, placeholder: 'Find a person', input: 'findType', cls: 'seat-find', value: found ? found.name : undefined });
  }

  function roomCard(state, draft) {
    var last = state.last, flags = flagsFromChecks(last);
    return ui.card({
      title: 'The room',
      aside: findBox(),
      body: ui.roomMap({ tables: draft.tables, action: 'openTable', selected: selected, label: 'Tables after the sort. Use the arrow keys to move between tables, and Enter to open one.', look: function (t) { return tableLook(t, last, flags); } }) +
        '<div class="room-legend"><span>' + ui.dot('warn') + 'No faculty, or a check needs a look</span><span>' + ui.dot('bad') + 'More people than seats</span><span><i class="is-off"></i>Not set</span>' +
        '<span class="how">Click a table to see who sits there and move people.</span></div>'
    });
  }

  function checksCard(last) {
    var open = last.check.filter(function (r) { return tone(r.result) === 'warn' || tone(r.result) === 'bad'; });
    var checked = last.check.filter(function (r) { return tone(r.result) !== 'quiet'; }), off = last.check.length - checked.length;
    var item = function (r) {
      var i = last.check.indexOf(r);
      return '<li><button type="button" class="list-row row-button" data-action="openCheck" data-check="' + i + '">' + ui.dot(tone(r.result)) +
        '<span class="main"><span class="title">' + esc(r.rule) + '</span></span><span class="aside result is-' + tone(r.result) + '">' + esc(word(r.result)) + '</span>' + SM.icons.chevron + '</button></li>';
    };
    var body = open.length ? '<ul class="list">' + open.map(item).join('') + '</ul>' : '<p class="muted">Every check passes.</p>';
    body += '<details class="more"><summary class="btn btn-plain btn-small">' + (checked.length === 1 ? 'The 1 check' : 'All ' + checked.length + ' checks') + SM.icons.chevron + '</summary><ul class="list">' + checked.map(item).join('') + '</ul>' +
      (off ? '<p class="muted small">' + (off === 1 ? '1 rule is' : off + ' rules are') + ' off, or not used for this kind of meal, so ' + (off === 1 ? 'it isn\'t' : 'they aren\'t') + ' checked.</p>' : '') + '</details>';
    return ui.card({ title: 'Checks', body: body });
  }

  // A fix for one SM Needs you row, where the page has one.
  function needFix(n) {
    var text = (n[2] || '') + ' ' + (n[0] || '');
    var who = (SM.state.directory || []).filter(function (p) { return p.name === n[1]; });
    if (n[0] === 'Coming, no seat') {
      var w = behindItem('waiting', n[1]);
      return w ? ui.button('Seat them', { size: 'small', action: 'seatWaiting', disabled: !!SM.busy, attrs: { 'data-id': w.id }, aria: 'Seat ' + w.name }) : '';
    }
    if (n[0] === 'Seated, not coming') {
      var x = behindItem('extra', n[1]);
      return x ? ui.button('Take off', { size: 'small', action: 'takeOffExtra', disabled: !!SM.busy, attrs: { 'data-key': x.key }, aria: 'Take ' + x.name + ' off' }) : '';
    }
    if (/add them to Not attending/i.test(text) && who.length === 1) return ui.button('Not coming', { size: 'small', action: 'needNotComing', attrs: { 'data-id': who[0].id } });
    // Left out because of what they wrote: People has "Seat them anyway".
    if (/^Left out: wrote/.test(n[2] || '')) return ui.button('Open People', { size: 'small', action: 'go', attrs: { 'data-view': 'people' } });
    if (/faculty form|Faculty list|Colleague|guest/i.test(text)) return ui.tabLink('Faculty', 'Open answers', { size: 'small' });
    if (/No faculty at this table/i.test(text)) return ui.button('Open table', { size: 'small', action: 'openTable', attrs: { 'data-table': String(n[1]).replace(/\D+/g, '') } });
    return '';
  }
  // The item of state.behind's waiting or extra list that a name belongs to.
  function behindItem(kind, name) {
    return SM.behind()[kind].items.filter(function (it) { return it.name === name || (it.names || []).indexOf(name) >= 0; })[0];
  }
  function needsCard(last) {
    if (!last.needs.count) return ui.card({ title: 'Needs you', body: '<p class="muted">Nothing needs a person right now.</p>' });
    var body = '<ul class="list">' + last.needs.first.map(function (n) {
      return '<li class="list-row">' + ui.dot('warn') + '<div class="main"><div class="title">' + esc(n[1] || n[0]) + '</div><div class="meta">' + esc(n[2]) + '</div></div>' + needFix(n) + '</li>';
    }).join('') + '</ul>' +
      (last.needs.count > last.needs.first.length ? '<p class="muted small">And ' + (last.needs.count - last.needs.first.length) + ' more.</p>' : '') +
      '<div class="more">' + ui.tabLink('SM Needs you', 'Open all ' + last.needs.count + ' in SM Needs you', { size: 'small' }) + '</div>';
    return ui.card({ title: 'Needs you', aside: ui.badge(String(last.needs.count), 'warn'), body: body });
  }

  function waitersCard(state) {
    var w = state.waiters;
    if (!w) return '';
    var forms = Object.keys(w.byForm).filter(function (f) { return w.byForm[f].waiters || w.byForm[f].assistants; });
    var table = forms.length ? '<table class="data-table"><thead><tr><th scope="col">Form</th><th scope="col">Waiters</th><th scope="col">Assistants</th></tr></thead><tbody>' +
      forms.map(function (f) { return '<tr><th scope="row">' + ui.formChip(f) + '</th><td>' + esc(w.byForm[f].waiters) + '</td><td>' + esc(w.byForm[f].assistants) + '</td></tr>'; }).join('') + '</tbody></table>'
      : '<p class="muted">Nobody waits at this meal.</p>';
    var y = w.year, total = y.none + y.once + y.more || 1;
    var bar = '<div class="seat-bar" aria-hidden="true"><span style="width:' + (100 * y.none / total) + '%"></span><span style="width:' + (100 * y.once / total) + '%"></span><span style="width:' + (100 * y.more / total) + '%"></span></div>';
    return ui.card({
      title: 'Waiters',
      body: '<h3 class="subhead">This meal</h3>' + table +
        '<h3 class="subhead">The year so far, counting this meal</h3>' + bar +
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
  // Seated, but not coming: their key is in state.behind's extra list.
  function notComing(p) { return !!p.key && SM.behind().extra.items.some(function (it) { return it.key === p.key; }); }
  // Takes a person off this table, with their guests. Someone still coming goes on Not coming for
  // this meal too; the box asks first.
  function offButton(p) {
    var out = notComing(p);
    return ui.button(out ? 'Take off' : 'Not coming', { size: 'small', kind: 'plain', action: 'notComingPerson', disabled: !!SM.busy, attrs: { 'data-key': p.key },
      aria: out ? 'Take ' + p.name + ' off this table: they aren\'t coming' : p.name + ' isn\'t coming: take them off this table' });
  }
  function personRow(p) {
    var marks = [];
    if (notComing(p)) marks.push(ui.badge('Not coming', 'warn'));
    if (p.role) marks.push(ui.badge(p.role, 'info'));
    if (p.locked) marks.push(ui.badge('Kept here', 'quiet'));
    if (p.moved) marks.push(ui.badge('Moved by hand', 'quiet'));
    var guest = p.kind === 'Guest';
    var what = p.kind === 'Student' ? ui.formChip(p.form) : ui.kindChip(p.kind);
    return '<li class="list-row person-row' + (found && found.key === p.key && p.key ? ' is-found' : '') + '"><div class="main"><div class="person-line"><span class="title">' + esc(p.name) + '</span>' + what + marks.join('') + '</div>' +
      (guest ? '<div class="meta">Moves with their host.</div>' : '<div class="person-actions">' + moveSelect(p) + keepButton(p) + offButton(p) + '</div>') + '</div></li>';
  }
  // People coming with no seat who can sit at this table (not those kept at, or sitting with
  // their household at, another one).
  function addable(num) {
    return SM.behind().waiting.items.filter(function (it) { return it.table === null || it.table === undefined || String(it.table) === String(num); });
  }
  // Add someone: a button, then the name box with the people coming who have no seat.
  function addPart(num) {
    var list = addable(num);
    if (!list.length) return '';
    if (addingAt !== num) {
      return '<div class="panel-add">' + ui.button('Add someone', { size: 'small', action: 'addSomeone', disabled: !!SM.busy, attrs: { 'data-table': String(num) },
        aria: 'Add someone who is coming but has no seat to table ' + num }) + '<span class="muted small">' + esc(SM.plural(list.length, 'person', 'people') + ' coming with no seat yet') + '</span></div>';
    }
    return '<div class="panel-add">' + ui.combobox({ id: 'add-person', label: 'Add someone to table ' + num, placeholder: 'Name of someone coming with no seat', input: 'addType', listLabel: 'People coming with no seat' }) +
      '<p class="muted small">They sit here even if the table is full. Their household and guests come with them.</p></div>';
  }
  function tablePanel(num) {
    var t = SM.state.tables.filter(function (x) { return x.num === num; })[0];
    if (!t || !SM.state.last) return;
    var everyone = peopleAt(num), body;
    if (!everyone.length) body = '<p class="muted">Nobody is seated at this table.</p>';
    else {
      var adults = everyone.filter(function (p) { return p.kind === 'Faculty' || p.kind === 'Guest'; });
      var students = everyone.filter(function (p) { return p.kind !== 'Faculty' && p.kind !== 'Guest'; });
      body = '<h3 class="subhead">Adults and guests</h3>' + (adults.length ? '<ul class="list">' + adults.map(personRow).join('') + '</ul>' : '<p class="muted small">No faculty at this table. Move one here from another table.</p>') +
        '<h3 class="subhead">Students</h3><ul class="list">' + students.map(personRow).join('') + '</ul>';
    }
    body = addPart(num) + body;
    var n = everyone.length;
    SM.panel.open({ key: 'table-' + num, title: 'Table ' + num, sub: n + ' of ' + SM.plural(t.seats, 'seat') + (n > t.seats ? ' · ' + (n - t.seats) + ' too many' : '') + (t.row ? ' · row ' + t.row : ''), body: body });
    if (addingAt === num) showAddable(num);
  }
  function checkPanel(i) {
    var r = SM.state.last.check[i];
    if (!r) return;
    var details = String(r.details || 'No details.').replace(/\.\s+(?=[A-Z])/g, '.\n').split('\n');
    SM.panel.open({ key: 'check-' + i, title: r.rule, sub: word(r.result), body: '<div class="notice is-' + tone(r.result) + '">' + ui.dot(tone(r.result)) + '<div class="body">' +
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
    flag: function (state) { return state.last && SM.behind(state).any ? { tone: 'warn', words: 'someone to seat or take off' } : null; },
    render: function (state, draft) {
      var mealId = state.meal ? state.meal.id : '';
      if (mealId !== shownMeal) { shownMeal = mealId; selected = null; found = null; addingAt = null; }
      var last = state.last;
      var head = '<div class="view-head"><h1 id="view-title">Seating</h1>' + (last ? SM.figures([[last.seated.students, 'students'], [last.seated.faculty, 'faculty'],
        last.seated.guests ? [last.seated.guests, last.seated.guests === 1 ? 'guest' : 'guests'] : null, [Object.keys(last.tables).length, 'tables']]) : '') + '</div>';
      if (!last) return head + emptyState(state);
      return head + '<div class="stack">' + summary(state) + behindNotices(state) + '<div class="grid-2"><div class="stack">' + roomCard(state, draft) + waitersCard(state) + '</div><div class="stack">' + checksCard(state.last) + needsCard(state.last) + '</div></div></div>' +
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
    if (selected !== n) addingAt = null;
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
      if (SM.answered(answer, false)) SM.toast(answer.message + ' Take them off at the top of Seating to free their seat.');
    });
  });

  // ---------- Seat someone, or take someone off (Dec 11) ----------

  // Seat them: everyone coming with no seat, or one (data-id, from Needs you), at tables the tool
  // picks. Nobody already seated moves.
  SM.on('seatWaiting', function (el) {
    var id = el.getAttribute('data-id'), ids = id ? [id] : SM.behind().waiting.items.map(function (it) { return it.id; });
    if (!ids.length) return;
    SM.run('seatWaiting', { ids: ids }).then(function (answer) { afterChange(answer); });
  });
  // Take them off: everyone seated who isn't coming, or one (data-key).
  SM.on('takeOffExtra', function (el) {
    var key = el.getAttribute('data-key'), keys = key ? [key] : SM.behind().extra.items.map(function (it) { return it.key; });
    if (!keys.length) return;
    SM.run('takeOff', { keys: keys }).then(function (answer) { afterChange(answer); });
  });
  // Not coming, in a table's panel: asks, then takes them off (with their guests) and adds them to
  // Not coming for this meal.
  SM.on('notComingPerson', function (el) {
    var key = el.getAttribute('data-key'), p = person(key);
    if (!p) return;
    var out = notComing(p), guests = p.kind === 'Faculty' ? peopleAt(p.table).filter(function (g) { return g.kind === 'Guest' && g.host === key; }).length : 0;
    var who = guests ? p.name + ' and their ' + (guests === 1 ? 'guest' : guests + ' guests') : p.name;
    var lines = out ? ['They aren\'t coming, so their seat can go to someone else.']
      : [guests ? p.name + ' will be added to Not coming for this meal. ' + (guests === 1 ? 'Their guest comes' : 'Their guests come') + ' off with them.' : 'They\'ll be added to Not coming for this meal.'];
    SM.dialog({
      title: 'Take ' + who + ' off table ' + p.table + '?',
      body: lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join(''),
      confirm: 'Take off',
      onConfirm: function () { SM.run('takeOff', { keys: [key], notComing: true }).then(function (answer) { afterChange(answer); }); }
    });
  });
  // Add someone, in a table's panel: the name box, with everyone who can sit there to start.
  SM.on('addSomeone', function (el) {
    addingAt = Number(el.getAttribute('data-table')) || null;
    if (addingAt) tablePanel(addingAt);
  });
  var addList = [];
  function showAddable(num, typed) {
    var input = document.getElementById('add-person');
    if (!input) return;
    var all = addable(num);
    addList = typed && typed.trim() ? SM.suggest(typed, all, 6) : all.slice(0, 6);
    ui.options(input, addList.map(function (it) { return { text: it.name, meta: it.what + (it.people > 1 ? ' · ' + SM.plural(it.people, 'seat') : '') }; }), function (i) {
      var it = addList[i];
      if (!it) return;
      addingAt = null;
      SM.run('seatWaiting', { ids: [it.id], table: num }).then(function (answer) { afterChange(answer); });
    });
    input.focus();
  }
  SM.onInput('addType', function (el) { if (addingAt) showAddable(addingAt, el.value); });

  // ---------- Find a person ----------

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
    ui.options(el, lastList.map(function (p) { return { text: p.name, meta: 'Table ' + p.table }; }), pick);
  });
}());
