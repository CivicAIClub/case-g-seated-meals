/*
 * People: who's coming, who is set aside and why, Not coming to this meal (type a name or paste a
 * list), the faculty who wrote they won't be at this meal, and the faculty answers.
 *
 * The script sends state.attendance (SMAttendance.summary in core/attendance.js) and
 * state.directory (every student and faculty member's name, for suggestions as someone types).
 * Changes go through SM_api: addNotComing, removeNotComing, matchList and seatAnyway (Main.gs).
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  // The person picked in the "add one person" field, and the pasted-list panel's state.
  var picked = null, showAll = false;
  var paste = { text: '', why: '', every: false, result: null, picks: {}, busy: false };

  // ---------- Pieces of the screen ----------

  function comingCard(a) {
    var c = a.coming, s = a.setAside;
    var forms = '<ul class="list">' + c.forms.map(function (f) {
      return '<li class="list-row">' + ui.formChip(f) + '<span class="grow"></span><span class="num">' + esc(c.byForm[f] || 0) + '</span></li>';
    }).join('') +
      '<li class="list-row">' + ui.kindChip('Faculty') + '<span class="grow"></span><span class="num">' + esc(c.faculty) + '</span></li>' +
      (c.guests ? '<li class="list-row">' + ui.kindChip('Guests') + '<span class="grow"></span><span class="num">' + esc(c.guests) + '</span></li>' : '') + '</ul>';
    var aside = [];
    if (s.notComing) aside.push([s.notComing, 'not coming to this meal', 'Listed below, with each reason.']);
    if (s.away) aside.push([s.away, 'faculty who wrote they won\'t be here', 'Listed under "Not coming, from what they wrote", with their words.']);
    if (s.chorus) aside.push([s.chorus, 'Festival Chorus faculty', 'They eat early, so they aren\'t seated. Set up has the switch.']);
    if (s.otherSeasons) aside.push([s.otherSeasons, SM.plural(s.otherSeasons, 'student').replace(/^\d+ /, '') + ' only in other seasons', 'Not in ' + s.season + ', so not seated. They are listed in SM Needs you.']);
    var setAside = aside.length ? '<h3 class="subhead">Set aside</h3><ul class="list">' + aside.map(function (x) {
      return '<li class="list-row"><span class="num big-num">' + esc(x[0]) + '</span><div class="main"><div class="title">' + esc(x[1]) + '</div><div class="meta">' + esc(x[2]) + '</div></div></li>';
    }).join('') + '</ul>' : '<p class="muted small subhead">Nobody is set aside.</p>';
    return ui.card({ title: 'Who\'s coming', body: forms + setAside });
  }

  function scopeSelect(id, every, change) {
    return '<select class="select" id="' + id + '" aria-label="For which meals"' + (change ? ' data-change="' + change + '"' : '') + '>' +
      '<option value="this"' + (every ? '' : ' selected') + '>This meal</option><option value="every"' + (every ? ' selected' : '') + '>Every meal</option></select>';
  }

  function addOne() {
    return '<div class="add-one" role="group" aria-label="Add one person">' +
      ui.combobox({ id: 'nc-name', label: 'Name', input: 'ncType', placeholder: 'Type a name', value: picked ? picked.name : undefined }) +
      ui.field({ id: 'nc-why', label: 'Why (optional)', placeholder: 'Team trip' }) +
      '<div class="field"><label class="label" for="nc-scope">For</label>' + scopeSelect('nc-scope', false) + '</div>' +
      '<div class="field">' + ui.button('Add', { action: 'ncAdd', disabled: !picked || !!SM.busy, busy: SM.busy === 'addNotComing' }) + '</div></div>';
  }

  function notComingCard(a) {
    var list = a.notComing.slice().sort(function (x, y) { return (x.every ? 1 : 0) - (y.every ? 1 : 0) || x.name.localeCompare(y.name); });
    var row = function (r) {
      var lead = r.found ? (r.what === 'Faculty' ? ui.kindChip('Faculty') : ui.formChip(r.what)) : ui.badge('Matches nobody', 'warn');
      return '<li class="list-row">' + '<div class="main"><div class="title">' + esc(r.name) + '</div><div class="meta">' + esc(r.why || 'No reason given') + '</div></div>' +
        '<div class="aside">' + lead + ui.badge(r.every ? 'Every meal' : 'This meal', 'quiet') + '</div>' +
        '<button type="button" class="icon-btn" data-action="ncRemove" data-row="' + esc(r.row) + '" aria-label="' + esc(r.name) + ' is coming after all: remove from the list"' + (SM.busy ? ' disabled' : '') + '>' + SM.icons.close + '</button></li>';
    };
    // This meal's rows first. A long list shows its first ten, and the rest behind "Show all".
    var SHOW = 10, rows = !list.length ? '<p class="muted">Everyone is coming. Add anyone who isn\'t, by name or from a pasted list.</p>'
      : '<ul class="list">' + list.slice(0, SHOW).map(row).join('') + '</ul>' + (list.length > SHOW ? '<details class="more"' + (showAll ? ' open' : '') + ' data-remember="ncShowAll"><summary class="btn btn-plain btn-small">Show all ' + list.length + SM.icons.chevron + '</summary><ul class="list">' + list.slice(SHOW).map(row).join('') + '</ul></details>' : '');
    return ui.card({
      title: 'Not coming to ' + (a.meal || 'this meal'),
      aside: ui.button('Paste a list', { action: 'pasteOpen', size: 'small' }),
      body: addOne() + '<div class="nc-list">' + rows + '</div>'
    });
  }

  // Faculty who answered Yes for the year but wrote, in this answer or an earlier one, that they
  // won't be at this meal. They are left out unless someone seats them anyway; the choice holds
  // for this meal only.
  function awayCard(a) {
    if (!a.away || !a.away.length) return '';
    var rows = a.away.map(function (x) {
      var when = x.earlier ? ' · in an earlier answer' + (x.earlier === true ? '' : ', ' + SM.niceDate(x.earlier, true)) : '';
      var meta = '"' + x.note + '"' + when;
      var action = x.seated
        ? ui.badge('Seated anyway', 'quiet') + ui.button('Leave them out', { size: 'small', kind: 'plain', action: 'leaveOut', disabled: !!SM.busy, busy: SM.busy === 'seatAnyway' && busyId === x.id, attrs: { 'data-id': x.id }, aria: 'Leave ' + x.name + ' out of this meal again' })
        : ui.button('Seat them anyway', { size: 'small', action: 'seatAnyway', disabled: !!SM.busy, busy: SM.busy === 'seatAnyway' && busyId === x.id, attrs: { 'data-id': x.id }, aria: 'Seat ' + x.name + ' at this meal anyway' });
      return '<li class="list-row">' + ui.kindChip('Faculty') + '<div class="main"><div class="title">' + esc(x.name) + '</div><div class="meta">' + esc(meta) + '</div></div>' +
        '<div class="aside">' + action + '</div></li>';
    }).join('');
    return ui.card({
      title: 'Not coming, from what they wrote',
      hint: 'They answered the faculty form but wrote that they won\'t be at this meal, so they aren\'t seated. If that\'s wrong, seat them anyway. The next meal leaves them out again.',
      body: '<ul class="list">' + rows + '</ul>'
    });
  }

  function facultyCard(a) {
    var f = a.faculty;
    var head = SM.stats([[f.answered, 'answered'], f.newest ? 'newest ' + SM.niceDate(f.newest) : null]);
    var body = head;
    if (f.noAnswer) {
      var seated = f.seatNoAnswer ? 'Seated anyway (Set up has the switch).' : 'Not seated unless they answer, or Set up says to seat them.';
      body += '<details class="more"><summary class="btn btn-plain btn-small">' + esc(SM.plural(f.noAnswer.length, 'person', 'people')) + ' haven\'t answered' + SM.icons.chevron + '</summary>' +
        '<p class="muted small">' + esc(seated) + '</p><ul class="list">' + f.noAnswer.map(function (p) { return ui.row({ title: p.name }); }).join('') + '</ul></details>';
    } else {
      body += '<p class="muted small">Add a Faculty list tab to see who hasn\'t answered.</p>';
    }
    if (f.families.length) {
      body += '<h3 class="subhead">Guests and spouses</h3><ul class="list">' + f.families.map(function (x) {
        var what = [x.spouse ? 'Faculty couple' : '', x.guests ? SM.plural(x.guests, 'guest') : ''].filter(Boolean).join(' · ');
        return ui.row({ title: x.name, aside: esc(what) });
      }).join('') + '</ul>';
    }
    if (f.items.length) {
      body += '<h3 class="subhead">Needs you ' + ui.badge(String(f.items.length), 'warn') + '</h3><ul class="list">' + f.items.map(function (it, i) {
        var fix = it.fix === 'notComing' && it.id ? ui.button('Not coming', { size: 'small', action: 'ncFromNeeds', attrs: { 'data-id': it.id, 'data-name': it.name } })
          : ui.tabLink('Faculty', 'Open answers', { size: 'small' });
        return '<li class="list-row">' + ui.dot('warn') + '<div class="main"><div class="title">' + esc(it.name || 'Faculty') + '</div><div class="meta">' + esc(it.problem) + '</div></div>' + fix + '</li>';
      }).join('') + '</ul>';
    }
    return ui.card({ title: 'Faculty answers', aside: ui.tabLink('Faculty', 'Open the Faculty tab', { size: 'small' }), body: body });
  }

  SM.view('people', {
    label: 'People', step: 2,
    done: function (state) { return !!state.attendance; },
    render: function (state) {
      var p = state.people, a = state.attendance;
      var head = '<div class="view-head"><h1 id="view-title">People</h1>' +
        (p ? SM.figures([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null]) : '') + '</div>';
      if (!p || !a) {
        return head + '<div class="card">' + ui.empty({ title: 'No students yet', body: 'Add the student list to the spreadsheet as a tab named Students, and the faculty answers as a tab named Faculty. Then reload this page.' }) + '</div>';
      }
      return head + '<div class="grid-2"><div class="stack">' + notComingCard(a) + awayCard(a) + '</div><div class="stack">' + comingCard(a) + facultyCard(a) + '</div></div>' +
        '<div class="view-foot">' + ui.button('Next: Seating', { kind: 'primary', action: 'go', attrs: { 'data-view': 'seating' } }) + '</div>';
    }
  });

  // ---------- Seat them anyway, or leave them out again ----------

  var busyId = '';
  function seatAnyway(el, seat) {
    var id = el.getAttribute('data-id');
    busyId = id;
    SM.run('seatAnyway', { id: id, seat: seat }).then(function (answer) {
      busyId = '';
      SM.answered(answer);
    });
  }
  SM.on('seatAnyway', function (el) { seatAnyway(el, true); });
  SM.on('leaveOut', function (el) { seatAnyway(el, false); });

  // ---------- Add one person ----------

  function choose(id) {
    var p = (SM.state.directory || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var why = document.getElementById('nc-why'), scope = document.getElementById('nc-scope');
    var keep = { why: why ? why.value : '', scope: scope ? scope.value : 'this' };
    picked = p;
    SM.render();
    if (document.getElementById('nc-why')) { document.getElementById('nc-why').value = keep.why; document.getElementById('nc-scope').value = keep.scope; document.getElementById('nc-why').focus(); }
  }
  var suggested = [];
  SM.onInput('ncType', function (el) {
    if (picked && el.value !== picked.name) { picked = null; var b = document.querySelector('[data-action="ncAdd"]'); if (b) b.disabled = true; }
    suggested = SM.suggest(el.value, SM.state.directory || []);
    ui.options(el, suggested.map(function (p) { return { text: p.name, meta: p.what }; }), function (i) { choose(suggested[i].id); });
  });

  // Adds people, then offers Undo (which takes the new rows off again).
  function add(ids, why, every, label) {
    return SM.run('addNotComing', { ids: ids, why: why, every: every }).then(function (answer) {
      if (!SM.answered(answer, false)) return false;
      var added = (answer.state.attendance ? answer.state.attendance.notComing : []).filter(function (r) { return ids.indexOf(r.id) >= 0; });
      SM.toast(answer.message, answer.added ? { undo: function () { removeRows(added); } } : {});
      return true;
    });
  }
  // Takes rows off Not attending one at a time, bottom first so the row numbers stay right.
  function removeRows(rows) {
    var list = rows.slice().sort(function (a, b) { return b.row - a.row; });
    (function next() {
      var r = list.shift();
      if (!r) return;
      SM.run('removeNotComing', { row: r.row, email: r.email, name: r.name, label: r.name }).then(function (answer) { if (SM.answered(answer, false)) next(); });
    }());
  }
  SM.on('ncAdd', function () {
    if (!picked) return;
    var why = document.getElementById('nc-why').value.trim(), every = document.getElementById('nc-scope').value === 'every';
    var p = picked;
    add([p.id], why, every).then(function (ok) { if (ok) { picked = null; SM.render(); var n = document.getElementById('nc-name'); if (n) n.focus(); } });
  });
  SM.on('ncRemove', function (el) {
    var row = Number(el.getAttribute('data-row')), r = SM.state.attendance.notComing.filter(function (x) { return x.row === row; })[0];
    if (!r) return;
    SM.run('removeNotComing', { row: r.row, email: r.email, name: r.name, label: r.name }).then(function (answer) {
      if (!SM.answered(answer, false)) return;
      SM.toast(answer.message, r.id ? { undo: function () { add([r.id], r.why, r.every); } } : {});
    });
  });
  document.addEventListener('toggle', function (ev) { if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-remember') === 'ncShowAll') showAll = ev.target.open; }, true);
  SM.on('ncFromNeeds', function (el) { add([el.getAttribute('data-id')], 'Said so on the faculty form', false); });

  // ---------- Paste a list ----------

  function pasteBody() {
    var r = paste.result, html = '<div class="field"><label class="label" for="paste-text">Names, one per line</label>' +
      '<textarea class="input paste-text" id="paste-text" rows="' + (r ? 4 : 10) + '" data-input="pasteText" placeholder="Paste from an email or a spreadsheet. Emails work too.">' + esc(paste.text) + '</textarea></div>' +
      '<div class="fields paste-fields">' + ui.field({ id: 'paste-why', label: 'Why (optional)', value: paste.why, placeholder: 'For example: Festival Chorus', input: 'pasteWhy' }) +
      '<div class="field"><label class="label" for="paste-scope">For</label>' + scopeSelect('paste-scope', paste.every, 'pasteScope') + '</div></div>';
    if (!r) return html;
    var total = r.matched.length + r.ambiguous.length + r.notFound.length;
    html += '<div class="paste-result" aria-live="polite">' + SM.stats([[r.matched.length, 'matched'], [r.ambiguous.length, 'more than one match'], [r.notFound.length, 'not found']]);
    if (!total) html += '<p class="muted">No names in the list.</p>';
    if (r.ambiguous.length) {
      html += '<h3 class="subhead">More than one match: pick who they meant</h3>' + r.ambiguous.map(function (x, i) {
        return '<fieldset class="pick"><legend>' + esc(x.typed) + '</legend>' + x.choices.concat([{ id: '', name: 'Nobody: skip this line', what: '' }]).map(function (c, j) {
          var id = 'amb-' + i + '-' + j;
          return '<label class="pick-row" for="' + id + '"><input type="radio" class="radio" name="amb-' + i + '" id="' + id + '" value="' + esc(c.id) + '" data-change="pastePick" data-line="a' + i + '"' + ((paste.picks['a' + i] || '') === c.id ? ' checked' : '') + '>' +
            '<span class="pick-text"><span>' + esc(c.name) + '</span>' + (c.what || c.email ? '<span class="meta">' + esc([c.what, c.email].filter(Boolean).join(' · ')) + '</span>' : '') + '</span></label>';
        }).join('') + '</fieldset>';
      }).join('');
    }
    if (r.notFound.length) {
      html += '<h3 class="subhead">Not found</h3><ul class="list">' + r.notFound.map(function (x, i) {
        var near = x.closest.length ? '<select class="select" id="nf-' + i + '" data-change="pastePick" data-line="n' + i + '" aria-label="Did they mean: ' + esc(x.typed) + '"><option value="">Skip it</option>' +
          x.closest.map(function (c) { return '<option value="' + esc(c.id) + '"' + (paste.picks['n' + i] === c.id ? ' selected' : '') + '>' + esc(c.name + ' (' + c.what + ')') + '</option>'; }).join('') + '</select>' : '';
        return '<li class="list-row nf-row">' + ui.dot('warn') + '<div class="main"><div class="title">' + esc(x.typed) + '</div><div class="meta">Nobody by that name.' + (near ? ' Did they mean one of these?' : '') + '</div>' + near + '</div></li>';
      }).join('') + '</ul>';
    }
    if (r.matched.length) {
      html += '<h3 class="subhead">Matched</h3><ul class="list">' + r.matched.map(function (x, i) {
        var id = 'm-' + i, on = paste.picks['m' + i] !== '';
        return '<li class="list-row"><input type="checkbox" class="checkbox" id="' + id + '" data-change="pasteKeep" data-line="m' + i + '"' + (on ? ' checked' : '') + ' aria-label="Add ' + esc(x.person.name) + '">' +
          '<label class="main" for="' + id + '"><div class="title">' + esc(x.person.name) + '</div>' + (x.typed !== x.person.name ? '<div class="meta">Typed "' + esc(x.typed) + '"</div>' : '') + '</label>' +
          '<div class="aside">' + (x.person.what === 'Faculty' ? ui.kindChip('Faculty') : ui.formChip(x.person.what)) + '</div></li>';
      }).join('') + '</ul>';
    }
    return html + '</div>';
  }
  // The ids the person has picked: matched lines not unticked, and any chosen choice.
  function pasteIds() {
    var r = paste.result, ids = [];
    if (!r) return ids;
    r.matched.forEach(function (x, i) { if (paste.picks['m' + i] !== '') ids.push(x.person.id); });
    Object.keys(paste.picks).forEach(function (k) { if (k.charAt(0) !== 'm' && paste.picks[k]) ids.push(paste.picks[k]); });
    return ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  }
  function pasteFoot() {
    if (!paste.result) return ui.button('Cancel', { action: 'closePanel' }) + ui.button('Find these people', { kind: 'primary', action: 'pasteMatch', busy: paste.busy, disabled: !paste.text.trim() });
    var n = pasteIds().length;
    return ui.button('Change the list', { kind: 'plain', action: 'pasteEdit' }) + ui.button('Add ' + SM.plural(n, 'person', 'people') + ' to Not coming', { kind: 'primary', action: 'pasteAdd', disabled: !n || !!SM.busy, busy: SM.busy === 'addNotComing' });
  }
  function drawPaste() {
    var focus = document.activeElement && document.activeElement.id;
    SM.panel.open({ key: 'paste', title: 'Paste a list', sub: 'Matched by email, nickname, legal name, either order, or last name and first initial.', body: pasteBody(), foot: pasteFoot() });
    var el = focus && document.getElementById(focus);
    if (el && el.closest('#panel')) el.focus();
    else if (!paste.result) { var t = document.getElementById('paste-text'); if (t) t.focus(); }
  }
  SM.on('pasteOpen', function () { paste = { text: '', why: '', every: false, result: null, picks: {}, busy: false }; drawPaste(); });
  SM.onInput('pasteText', function (el) { paste.text = el.value; var b = document.querySelector('[data-action="pasteMatch"]'); if (b) b.disabled = !paste.text.trim(); });
  SM.onInput('pasteWhy', function (el) { paste.why = el.value; });
  SM.onChange('pasteScope', function (el) { paste.every = el.value === 'every'; });
  SM.onChange('pastePick', function (el) { paste.picks[el.getAttribute('data-line')] = el.value; refreshFoot(); });
  SM.onChange('pasteKeep', function (el) {
    if (el.checked) delete paste.picks[el.getAttribute('data-line')]; else paste.picks[el.getAttribute('data-line')] = '';
    refreshFoot();
  });
  function refreshFoot() { var f = document.querySelector('#panel .panel-foot'); if (f) f.innerHTML = pasteFoot(); }
  SM.on('pasteEdit', function () { paste.result = null; paste.picks = {}; drawPaste(); });
  SM.on('pasteMatch', function () {
    paste.busy = true;
    refreshFoot();
    SM.api('matchList', { text: paste.text }).then(function (answer) {
      paste.busy = false;
      if (!answer) return;
      if (answer.problems || answer.stopped) { SM.toast((answer.problems || [answer.stopped])[0]); refreshFoot(); return; }
      paste.result = answer.match;
      paste.picks = {};
      drawPaste();
      var first = document.querySelector('#panel .paste-result');
      if (first) first.setAttribute('tabindex', '-1');
    });
  });
  SM.on('pasteAdd', function () {
    var ids = pasteIds();
    if (!ids.length) return;
    SM.panel.close();
    add(ids, paste.why.trim(), paste.every);
  });
}());
