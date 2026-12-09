/*
 * People: who's coming, who is set aside and why, Not coming to this meal (type a name or paste a
 * list), and the faculty answers.
 *
 * The script sends state.attendance (SMAttendance.summary in core/attendance.js) and
 * state.directory (every student and faculty member's name, for suggestions as someone types).
 * Changes go through SM_api: addNotComing, removeNotComing and matchList (Task 2 in Main.gs).
 */
(function () {
  'use strict';
  var ui = SM.ui, esc = SM.esc;

  // The person picked in the "add one person" field, and the pasted-list panel's state.
  var picked = null, showAll = false;
  var paste = { text: '', why: '', every: false, result: null, picks: {}, busy: false };

  // ---------- Suggestions as someone types ----------

  // People whose name has a word starting with each typed word ("cri dem" finds Cricket Demobrook).
  function suggest(typed, list, limit) {
    var words = String(typed || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
    if (!words.length) return [];
    var out = [];
    for (var i = 0; i < list.length && out.length < (limit || 6); i++) {
      var name = String(list[i].name).toLowerCase().split(/\s+/);
      if (words.every(function (w) { return name.some(function (n) { return n.indexOf(w) === 0; }); })) out.push(list[i]);
    }
    return out;
  }
  SM.suggest = suggest;

  // ---------- Pieces of the screen ----------

  function comingCard(a) {
    var c = a.coming, s = a.setAside;
    var forms = '<ul class="list">' + c.forms.map(function (f) {
      return '<li class="list-row">' + ui.formChip(f) + '<span class="grow"></span><span class="num">' + esc(c.byForm[f] || 0) + '</span></li>';
    }).join('') +
      '<li class="list-row"><span class="form-chip"><span class="dot"></span>Faculty</span><span class="grow"></span><span class="num">' + esc(c.faculty) + '</span></li>' +
      (c.guests ? '<li class="list-row"><span class="form-chip"><span class="dot"></span>Guests</span><span class="grow"></span><span class="num">' + esc(c.guests) + '</span></li>' : '') + '</ul>';
    var aside = [];
    if (s.notComing) aside.push([s.notComing, 'not coming to this meal', 'Listed below, with each reason.']);
    if (s.chorus) aside.push([s.chorus, 'Festival Chorus faculty', 'They eat early, so they aren\'t seated. Set up has the switch.']);
    if (s.otherSeasons) aside.push([s.otherSeasons, SM.plural(s.otherSeasons, 'student').replace(/^\d+ /, '') + ' only in other seasons', 'Not in ' + s.season + ', so not seated. They are listed in SM Needs you.']);
    var setAside = aside.length ? '<h3 class="people-sub">Set aside</h3><ul class="list">' + aside.map(function (x) {
      return '<li class="list-row"><span class="num people-num">' + esc(x[0]) + '</span><div class="main"><div class="title">' + esc(x[1]) + '</div><div class="meta">' + esc(x[2]) + '</div></div></li>';
    }).join('') + '</ul>' : '<p class="muted small people-sub">Nobody is set aside.</p>';
    return ui.card({ title: 'Who\'s coming', body: forms + setAside });
  }

  function scopeSelect(id, every, change) {
    return '<select class="select" id="' + id + '" aria-label="For which meals"' + (change ? ' data-change="' + change + '"' : '') + '>' +
      '<option value="this"' + (every ? '' : ' selected') + '>This meal</option><option value="every"' + (every ? ' selected' : '') + '>Every meal</option></select>';
  }

  function addOne() {
    return '<div class="add-one" role="group" aria-label="Add one person">' +
      '<div class="field typeahead"><label class="label" for="nc-name">Name</label>' +
      '<input class="input" id="nc-name" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="nc-options" data-input="ncType" placeholder="Type a student or faculty name"' +
      (picked ? ' value="' + esc(picked.name) + '"' : '') + '>' +
      '<ul class="options" id="nc-options" role="listbox" aria-label="Matching people" hidden></ul></div>' +
      ui.field({ id: 'nc-why', label: 'Why (optional)', placeholder: 'Away with a team' }) +
      '<div class="field"><label class="label" for="nc-scope">For</label>' + scopeSelect('nc-scope', false) + '</div>' +
      '<div class="field add-btn">' + ui.button('Add', { action: 'ncAdd', disabled: !picked || !!SM.busy, busy: SM.busy === 'addNotComing' }) + '</div></div>';
  }

  function notComingCard(a) {
    var list = a.notComing.slice().sort(function (x, y) { return (x.every ? 1 : 0) - (y.every ? 1 : 0) || x.name.localeCompare(y.name); });
    var row = function (r) {
      var lead = r.found ? (r.what === 'Faculty' ? '<span class="form-chip"><span class="dot"></span>Faculty</span>' : ui.formChip(r.what)) : ui.badge('Matches nobody', 'warn');
      return '<li class="list-row">' + '<div class="main"><div class="title">' + esc(r.name) + '</div><div class="meta">' + esc(r.why || 'No reason given') + '</div></div>' +
        '<div class="aside">' + lead + ' ' + ui.badge(r.every ? 'Every meal' : 'This meal', 'quiet') + '</div>' +
        '<button type="button" class="icon-btn" data-action="ncRemove" data-row="' + esc(r.row) + '" aria-label="' + esc(r.name) + ' is coming after all: remove from the list"' + (SM.busy ? ' disabled' : '') + '>' + SM.icons.close + '</button></li>';
    };
    // This meal's rows first. A long list shows its first ten, and the rest behind "Show all".
    var SHOW = 10, rows = !list.length ? '<p class="muted">Everyone is coming. Add anyone who isn\'t, by name or from a pasted list.</p>'
      : '<ul class="list">' + list.slice(0, SHOW).map(row).join('') + '</ul>' + (list.length > SHOW ? '<details class="people-more"' + (showAll ? ' open' : '') + ' data-remember="ncShowAll"><summary class="btn btn-plain btn-small">Show all ' + list.length + SM.icons.chevron + '</summary><ul class="list">' + list.slice(SHOW).map(row).join('') + '</ul></details>' : '');
    return ui.card({
      title: 'Not coming to ' + (a.meal || 'this meal'), hint: '"Every meal" is for someone away all term, such as on leave.',
      aside: ui.button('Paste a list', { action: 'pasteOpen', size: 'small' }),
      body: addOne() + '<div class="nc-list">' + rows + '</div>'
    });
  }

  function facultyCard(a) {
    var f = a.faculty;
    var head = SM.stats([[f.answered, 'answered'], f.newest ? 'newest ' + SM.niceDate(f.newest) : null]);
    var body = head;
    if (f.noAnswer) {
      var seated = f.seatNoAnswer ? 'Seated anyway (Set up has the switch).' : 'Not seated unless they answer, or Set up says to seat them.';
      body += '<details class="people-more"><summary class="btn btn-plain btn-small">' + esc(SM.plural(f.noAnswer.length, 'person', 'people')) + ' haven\'t answered' + SM.icons.chevron + '</summary>' +
        '<p class="muted small">' + esc(seated) + '</p><ul class="list">' + f.noAnswer.map(function (p) { return ui.row({ title: p.name }); }).join('') + '</ul></details>';
    } else {
      body += '<p class="muted small">Add a Faculty list tab to see who hasn\'t answered.</p>';
    }
    if (f.families.length) {
      body += '<h3 class="people-sub">Guests and spouses</h3><ul class="list">' + f.families.map(function (x) {
        var what = [x.spouse ? 'Faculty couple' : '', x.guests ? SM.plural(x.guests, 'guest') : ''].filter(Boolean).join(' · ');
        return ui.row({ title: x.name, aside: esc(what) });
      }).join('') + '</ul>';
    }
    if (f.items.length) {
      body += '<h3 class="people-sub">Needs you ' + ui.badge(String(f.items.length), 'warn') + '</h3><ul class="list">' + f.items.map(function (it, i) {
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
      var head = '<div class="view-head"><div><h1 id="view-title">People</h1><p>Who\'s coming to this meal, and who isn\'t.</p></div>' +
        (p ? SM.stats([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null]) : '') + '</div>';
      if (!p || !a) {
        return head + '<div class="card">' + ui.empty({ art: 'people', title: 'No students yet', body: 'Add the student list to the spreadsheet as a tab named Students, and the faculty answers as a tab named Faculty. Then reload this page.' }) + '</div>';
      }
      return head + '<div class="grid-2"><div class="stack">' + notComingCard(a) + '</div><div class="stack">' + comingCard(a) + facultyCard(a) + '</div></div>' +
        '<div class="view-foot">' + ui.button('Next: Seating', { kind: 'primary', action: 'go', attrs: { 'data-view': 'seating' } }) + '</div>';
    }
  });

  // ---------- Add one person ----------

  function showOptions(input, list) {
    var box = document.getElementById('nc-options');
    if (!box) return;
    if (!list.length) { box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
    box.innerHTML = list.map(function (p, i) {
      return '<li role="option" id="nc-opt-' + i + '" class="option" data-id="' + esc(p.id) + '" aria-selected="' + (i === 0 ? 'true' : 'false') + '"><span>' + esc(p.name) + '</span><span class="meta">' + esc(p.what) + '</span></li>';
    }).join('');
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', 'nc-opt-0');
  }
  function choose(id) {
    var p = (SM.state.directory || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var why = document.getElementById('nc-why'), scope = document.getElementById('nc-scope');
    var keep = { why: why ? why.value : '', scope: scope ? scope.value : 'this' };
    picked = p;
    SM.render();
    if (document.getElementById('nc-why')) { document.getElementById('nc-why').value = keep.why; document.getElementById('nc-scope').value = keep.scope; document.getElementById('nc-why').focus(); }
  }
  SM.onInput('ncType', function (el) {
    if (picked && el.value !== picked.name) { picked = null; var b = document.querySelector('[data-action="ncAdd"]'); if (b) b.disabled = true; }
    showOptions(el, suggest(el.value, SM.state.directory || []));
  });
  document.addEventListener('keydown', function (ev) {
    if (!ev.target || ev.target.id !== 'nc-name') return;
    var box = document.getElementById('nc-options');
    if (!box || box.hidden) return;
    var opts = Array.prototype.slice.call(box.querySelectorAll('.option')), i = opts.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      var next = (i + (ev.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach(function (o, k) { o.setAttribute('aria-selected', k === next ? 'true' : 'false'); });
      ev.target.setAttribute('aria-activedescendant', opts[next].id);
    } else if (ev.key === 'Enter' && i >= 0) { ev.preventDefault(); choose(opts[i].getAttribute('data-id')); }
    else if (ev.key === 'Escape') { box.hidden = true; ev.target.setAttribute('aria-expanded', 'false'); ev.stopPropagation(); }
  });
  document.addEventListener('mousedown', function (ev) {
    var o = ev.target.closest && ev.target.closest('#nc-options .option');
    if (o) { ev.preventDefault(); choose(o.getAttribute('data-id')); }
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
      html += '<h3 class="people-sub">More than one match: pick who they meant</h3>' + r.ambiguous.map(function (x, i) {
        return '<fieldset class="pick"><legend>' + esc(x.typed) + '</legend>' + x.choices.concat([{ id: '', name: 'Nobody: skip this line', what: '' }]).map(function (c, j) {
          var id = 'amb-' + i + '-' + j;
          return '<label class="pick-row" for="' + id + '"><input type="radio" name="amb-' + i + '" id="' + id + '" value="' + esc(c.id) + '" data-change="pastePick" data-line="a' + i + '"' + ((paste.picks['a' + i] || '') === c.id ? ' checked' : '') + '>' +
            '<span class="pick-text"><span>' + esc(c.name) + '</span>' + (c.what || c.email ? '<span class="meta">' + esc([c.what, c.email].filter(Boolean).join(' · ')) + '</span>' : '') + '</span></label>';
        }).join('') + '</fieldset>';
      }).join('');
    }
    if (r.notFound.length) {
      html += '<h3 class="people-sub">Not found</h3><ul class="list">' + r.notFound.map(function (x, i) {
        var near = x.closest.length ? '<select class="select" id="nf-' + i + '" data-change="pastePick" data-line="n' + i + '" aria-label="Did they mean: ' + esc(x.typed) + '"><option value="">Skip it</option>' +
          x.closest.map(function (c) { return '<option value="' + esc(c.id) + '"' + (paste.picks['n' + i] === c.id ? ' selected' : '') + '>' + esc(c.name + ' (' + c.what + ')') + '</option>'; }).join('') + '</select>' : '';
        return '<li class="list-row nf-row">' + ui.dot('warn') + '<div class="main"><div class="title">' + esc(x.typed) + '</div><div class="meta">Nobody by that name.' + (near ? ' Did they mean one of these?' : '') + '</div>' + near + '</div></li>';
      }).join('') + '</ul>';
    }
    if (r.matched.length) {
      html += '<h3 class="people-sub">Matched</h3><ul class="list">' + r.matched.map(function (x, i) {
        var id = 'm-' + i, on = paste.picks['m' + i] !== '';
        return '<li class="list-row"><input type="checkbox" class="check" id="' + id + '" data-change="pasteKeep" data-line="m' + i + '"' + (on ? ' checked' : '') + ' aria-label="Add ' + esc(x.person.name) + '">' +
          '<label class="main" for="' + id + '"><div class="title">' + esc(x.person.name) + '</div>' + (x.typed !== x.person.name ? '<div class="meta">Typed "' + esc(x.typed) + '"</div>' : '') + '</label>' +
          '<div class="aside">' + (x.person.what === 'Faculty' ? 'Faculty' : ui.formChip(x.person.what)) + '</div></li>';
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

  // ---------- This screen's own styles (task 5 moves shared ones into styles.css) ----------
  var css = document.createElement('style');
  css.textContent =
    '.people-sub { font-size: var(--text-14); font-weight: var(--semibold); margin: var(--s5) 0 var(--s1); display: flex; align-items: center; gap: var(--s2); }' +
    '.people-num { min-width: 32px; font-size: var(--text-16); font-weight: var(--semibold); }' +
    '.num { font-variant-numeric: tabular-nums; font-weight: var(--semibold); }' +
    '.grow { flex: 1; }' +
    '.add-one { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) auto auto; gap: var(--s3); align-items: end; margin-bottom: var(--s4); }' +
    '.add-one .field { margin: 0; }' +
    '.typeahead { position: relative; }' +
    '.options { position: absolute; z-index: 20; left: 0; right: 0; top: 100%; margin: var(--s1) 0 0; padding: var(--s1); list-style: none; background: var(--card); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); box-shadow: var(--lift); }' +
    '.option { display: flex; justify-content: space-between; gap: var(--s3); padding: var(--s2) var(--s3); border-radius: 6px; cursor: pointer; }' +
    '.option .meta, .pick-row .meta { color: var(--ink-3); font-size: var(--text-13); }' +
    '.option[aria-selected="true"], .option:hover { background: var(--accent-soft); }' +
    '.nc-list { border-top: 1px solid var(--line); }' +
    '.people-more { margin-top: var(--s3); }' +
    '.people-more summary { list-style: none; }' +
    '.people-more summary::-webkit-details-marker { display: none; }' +
    '.people-more[open] .chev { transform: rotate(180deg); }' +
    '.paste-text { width: 100%; height: auto; min-height: 96px; padding: var(--s2) var(--s3); resize: vertical; font: inherit; line-height: 1.5; }' +
    '.paste-fields { grid-template-columns: minmax(0, 1fr) auto; margin-top: var(--s3); }' +
    '.paste-result { margin-top: var(--s5); padding-top: var(--s4); border-top: 1px solid var(--line); }' +
    '.pick { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: var(--s2) var(--s3); margin: 0 0 var(--s3); }' +
    '.pick legend { font-weight: var(--medium); padding: 0 var(--s1); }' +
    '.pick-row { display: flex; align-items: flex-start; gap: var(--s2); padding: var(--s1) 0; cursor: pointer; }' +
    '.pick-text { display: flex; flex-direction: column; }' +
    '.nf-row { align-items: flex-start; }' +
    '.nf-row .dot { margin-top: 8px; }' +
    '.nf-row .select { margin-top: var(--s2); width: 100%; }' +
    '.check { width: 16px; height: 16px; accent-color: var(--accent); flex: none; }' +
    'label.main { cursor: pointer; }' +
    '@media (max-width: 1180px) { .add-one { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }';
  document.head.appendChild(css);
}());
