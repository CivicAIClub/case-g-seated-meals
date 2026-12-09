/*
 * Seated Meals: the shared parts of the page.
 *
 * Everything lives on one object, SM. The views (views/*.js) use it like this:
 *
 *   SM.view('people', {             register a screen
 *     label: 'People', step: 2,     a step tab (screens without step, like The year, have no tab)
 *     render: function (state) {   return the screen's HTML, as text
 *       return SM.ui.card({ title: 'Who\'s coming', body: ... });
 *     },
 *     after: function (root) { },   optional: runs after the HTML is on the page
 *     done: function (state) { }    optional: true puts a check on the step tab
 *   });
 *   SM.on('removePerson', function (el) { ... });   what a button with data-action="removePerson" does
 *   SM.onChange('rename', function (el) { ... });   what a field with data-change="rename" does
 *   SM.edit(function (draft) { draft.event.seats = 9; });   change a setting; saves a moment later
 *   SM.api('sort', { replace: true }).then(function (answer) { ... });   ask the script
 *
 * The page talks to the script only through SM.api, which calls SM_api in Main.gs with
 * google.script.run. Every answer carries the whole state, so the page redraws from it.
 * Anything that comes from the spreadsheet goes through SM.esc() before it is put on the page.
 */
var SM = (function () {
  'use strict';

  var SM = {
    state: null,        // the last state the script sent: settings, people, the last sort, and more
    draft: null,        // the settings as the person has them now ({ event, rules, tables })
    views: {},          // every screen, by name
    current: 'setup',   // the screen on show
    busy: '',           // the action waiting for the script ('sort', 'shuffle', ...), or ''
    notice: null,       // a message at the top of the screen: { tone: 'bad' or 'warn', lines: [...] }
    saving: 'idle',     // 'idle', 'saving', 'saved' or 'problem'
    where: 'web',       // 'web' (its own tab) or 'dialog' (a box inside the spreadsheet)
    ui: {}
  };
  var actions = {}, changes = {}, inputs = {};
  var revision = 0, savedRevision = 0, saveTimer = null, saveInFlight = null;
  var WATCHDOG_MS = 45000;

  // ---------- Small helpers ----------

  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function plural(n, word, many) { return n + ' ' + (n === 1 ? word : many || word + 's'); }
  // "346 students · 56 faculty · 46 tables": numbers first, a middle dot between.
  function stats(parts) {
    return '<p class="stats">' + parts.filter(Boolean).map(function (p) {
      return typeof p === 'string' ? '<span>' + p + '</span>' : '<span><b>' + esc(p[0]) + '</b> ' + esc(p[1]) + '</span>';
    }).join('<span class="sep" aria-hidden="true">·</span>') + '</p>';
  }
  // A date written 2026-12-15 as "Tue, Dec 15".
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function niceDate(key, withYear) {
    var m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(key || '');
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    return DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate() + (withYear ? ', ' + d.getFullYear() : '');
  }
  // A time written "2026-12-09 14:05" as "Wed, Dec 9 at 2:05 PM". A date alone is a niceDate.
  function when(t) {
    var m = String(t || '').match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/);
    if (!m) return niceDate(t);
    var h = +m[2];
    return niceDate(m[1]) + ' at ' + ((h % 12) || 12) + ':' + m[3] + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  // People whose name has a word starting with each typed word ("cri dem" finds Cricket
  // Demobrook). list is [{ name, ... }]; returns at most limit of them, in the list's order.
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
  // Which of the four form colors a form gets: its place in the form list (seniors first).
  function formTone(form) {
    var forms = (SM.state && SM.state.choices && SM.state.choices.forms) || [];
    var i = forms.indexOf(form);
    return i < 0 ? 0 : (i % 4) + 1;
  }

  SM.esc = esc;
  SM.copy = copy;
  SM.plural = plural;
  SM.stats = stats;
  SM.niceDate = niceDate;
  SM.when = when;
  SM.suggest = suggest;
  SM.formTone = formTone;

  // Small inline drawings. No icon library: each is a few lines of SVG.
  var ICONS = {
    mark: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="3" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="21" r="1.6" fill="currentColor" stroke="none"/><circle cx="3" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="21" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="5.6" cy="5.6" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.4" cy="18.4" r="1.6" fill="currentColor" stroke="none"/><circle cx="18.4" cy="5.6" r="1.6" fill="currentColor" stroke="none"/><circle cx="5.6" cy="18.4" r="1.6" fill="currentColor" stroke="none"/></svg>',
    check: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7"/></svg>',
    chevron: '<svg class="chev" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
    close: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    grip: '<svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="3" r="1.3"/><circle cx="8.5" cy="3" r="1.3"/><circle cx="3.5" cy="8" r="1.3"/><circle cx="8.5" cy="8" r="1.3"/><circle cx="3.5" cy="13" r="1.3"/><circle cx="8.5" cy="13" r="1.3"/></svg>',
    table: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="32" cy="32" r="14"/><circle cx="32" cy="9" r="4"/><circle cx="32" cy="55" r="4"/><circle cx="9" cy="32" r="4"/><circle cx="55" cy="32" r="4"/><circle cx="16" cy="16" r="4"/><circle cx="48" cy="48" r="4"/><circle cx="48" cy="16" r="4"/><circle cx="16" cy="48" r="4"/></svg>',
    lock: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="16" y="28" width="32" height="24" rx="4"/><path d="M22 28v-6a10 10 0 0 1 20 0v6"/><circle cx="32" cy="40" r="2.5"/></svg>',
    people: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="24" cy="24" r="7"/><circle cx="42" cy="26" r="6"/><path d="M11 48c1-8 6-13 13-13s12 5 13 13M33 46c1-6 5-10 9-10s8 4 9 10"/></svg>',
    sheet: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="16" y="10" width="32" height="44" rx="3"/><path d="M16 22h32M16 32h32M16 42h32M28 10v44"/></svg>',
    calendar: '<svg width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="12" y="16" width="40" height="36" rx="4"/><path d="M12 26h40M22 10v10M42 10v10"/><circle cx="24" cy="36" r="2" fill="currentColor" stroke="none"/><circle cx="32" cy="36" r="2" fill="currentColor" stroke="none"/><circle cx="40" cy="36" r="2" fill="currentColor" stroke="none"/><circle cx="24" cy="44" r="2" fill="currentColor" stroke="none"/></svg>',
    accounts: '<svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="15" cy="15" r="5"/><path d="M6 31c1-6 5-9 9-9s8 3 9 9"/><circle cx="28" cy="13" r="4"/><path d="M26 21c4 0 7 3 8 8"/></svg>'
  };
  SM.icons = ICONS;

  // ---------- Components ----------
  // Each returns HTML as text. Clicks and changes are wired by name: data-action, data-change and
  // data-input on the element, and SM.on / SM.onChange / SM.onInput for what they do.

  // Extra attributes for an element: { 'data-id': 7 } becomes ' data-id="7"'.
  function attrs(o) {
    var out = '';
    Object.keys(o || {}).forEach(function (k) { if (o[k] !== undefined && o[k] !== null && o[k] !== false) out += ' ' + k + (o[k] === true ? '' : '="' + esc(o[k]) + '"'); });
    return out;
  }
  SM.attrs = attrs;

  // A button. kind: 'primary' (one per screen), 'secondary' (the default) or 'plain' (text only).
  // o: { action, kind, size: 'small' or 'large', disabled, busy (shows a spinner), label for
  // screen readers (aria), id, attrs }.
  SM.ui.button = function (text, o) {
    o = o || {};
    var cls = 'btn' + (o.kind === 'primary' ? ' btn-primary' : o.kind === 'plain' ? ' btn-plain' : '') + (o.size ? ' btn-' + o.size : '');
    var a = Object.assign({ type: 'button', class: cls, id: o.id, 'data-action': o.action, disabled: o.disabled || o.busy, 'aria-label': o.aria }, o.attrs || {});
    return '<button' + attrs(a) + '>' + (o.busy ? '<span class="spin" aria-hidden="true"></span>' : '') + esc(text) + '</button>';
  };
  // A link that looks like a button (for opening a file or a tab in a new browser tab).
  SM.ui.linkButton = function (text, href, o) {
    o = o || {};
    var cls = 'btn' + (o.kind === 'primary' ? ' btn-primary' : o.kind === 'plain' ? ' btn-plain' : '') + (o.size ? ' btn-' + o.size : '');
    return '<a' + attrs({ class: cls, href: href, target: '_blank', rel: 'noopener' }) + '>' + esc(text) + '</a>';
  };
  // A card: a white box with an optional title, a hint under it, something on the right of the
  // title (aside, as HTML), and a body (HTML).
  SM.ui.card = function (o) {
    var head = o.title ? '<div class="card-head"><div><h2>' + esc(o.title) + '</h2>' + (o.hint ? '<p class="card-sub">' + esc(o.hint) + '</p>' : '') + '</div>' + (o.aside || '') + '</div>' : '';
    return '<section' + attrs({ class: 'card' + (o.cls ? ' ' + o.cls : ''), id: o.id, 'aria-label': o.title }) + '>' + head + (o.body || '') + '</section>';
  };
  // A switch with its label (and a hint). o: { id, label, hint, on, change, attrs }.
  SM.ui.switch = function (o) {
    var input = '<input' + attrs(Object.assign({ type: 'checkbox', role: 'switch', class: 'switch', id: o.id, 'data-change': o.change, checked: !!o.on }, o.attrs || {})) + '>';
    return '<label class="switch-row"' + attrs({ for: o.id }) + '><span class="switch-text">' + esc(o.label) + (o.hint ? '<small>' + esc(o.hint) + '</small>' : '') + '</span>' + input + '</label>';
  };
  // A number with minus and plus buttons. o: { id, label, value, min, max, change }. The change
  // handler gets the input, whose value is already a whole number within min and max.
  SM.ui.stepper = function (o) {
    var v = isNaN(o.value) || o.value === null ? '' : o.value;
    return '<div class="stepper-field"><label class="label"' + attrs({ for: o.id }) + '>' + esc(o.label) + '</label><div class="stepper">' +
      '<button' + attrs({ type: 'button', 'data-action': 'stepper', 'data-for': o.id, 'data-by': -1, 'aria-label': 'Fewer: ' + o.label, tabindex: -1 }) + '>−</button>' +
      '<input' + attrs({ type: 'number', inputmode: 'numeric', id: o.id, value: v, min: o.min, max: o.max, step: 1, 'data-change': o.change, 'data-min': o.min, 'data-max': o.max }) + '>' +
      '<button' + attrs({ type: 'button', 'data-action': 'stepper', 'data-for': o.id, 'data-by': 1, 'aria-label': 'More: ' + o.label, tabindex: -1 }) + '>+</button></div></div>';
  };
  // An on/off chip. o: { label, on, change, value, form (shows that form's dot), attrs }.
  SM.ui.chip = function (o) {
    var tone = o.form !== undefined ? formTone(o.form) : 0;
    return '<label class="chip' + (o.on ? ' is-on' : '') + '"><input' + attrs(Object.assign({ type: 'checkbox', 'data-change': o.change, value: o.value, checked: !!o.on }, o.attrs || {})) + '>' +
      (tone ? '<span class="dot tone-' + tone + '"></span>' : '') + esc(o.label) + '<span class="tick">' + ICONS.check + '</span></label>';
  };
  // A form's name with its dot, for lists of people.
  SM.ui.formChip = function (form) {
    var tone = formTone(form);
    return '<span class="form-chip' + (tone ? ' tone-' + tone : '') + '"><span class="dot"></span>' + esc(form || 'No form') + '</span>';
  };
  SM.ui.formDot = function (form) { var tone = formTone(form); return '<span class="dot' + (tone ? ' tone-' + tone : '') + '" aria-hidden="true"></span>'; };
  // A large radio choice. o: { name, value, title, hint, on, change, extra (HTML inside the card) }.
  SM.ui.choice = function (o) {
    return '<label class="choice' + (o.on ? ' is-on' : '') + '"><input' + attrs({ type: 'radio', name: o.name, value: o.value, checked: !!o.on, 'data-change': o.change }) + '>' +
      '<span class="choice-title">' + esc(o.title) + '</span><span class="choice-hint">' + esc(o.hint) + '</span>' + (o.extra || '') + '</label>';
  };
  // One row of a list. o: { title, meta, lead (HTML before), aside (HTML after), actions (HTML) }.
  SM.ui.row = function (o) {
    return '<li class="list-row">' + (o.lead || '') + '<div class="main"><div class="title">' + esc(o.title) + '</div>' + (o.meta ? '<div class="meta">' + esc(o.meta) + '</div>' : '') + '</div>' +
      (o.aside ? '<div class="aside">' + o.aside + '</div>' : '') + (o.actions || '') + '</li>';
  };
  // A dot for a check result: 'ok', 'warn' or 'bad'.
  SM.ui.dot = function (tone) { return '<span class="dot is-' + esc(tone) + '" aria-hidden="true"></span>'; };
  SM.ui.badge = function (text, tone) { return '<span class="badge is-' + esc(tone || 'quiet') + '">' + esc(text) + '</span>'; };
  // A message at the top of a screen or card. o: { tone, lines: [...], actions }. tone is 'bad' or
  // 'warn' for something to fix, 'ok' for a check that passes, and 'info' (the default) for a
  // plain note, which takes the accent color: red, amber and green are only for check results.
  SM.ui.notice = function (o) {
    var lines = o.lines || [], tone = o.tone || 'info';
    var body = lines.length === 1 ? '<p>' + esc(lines[0]) + '</p>' : '<p>' + esc(o.title || 'A few things to fix:') + '</p><ul>' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
    return '<div class="notice is-' + esc(tone) + '" role="' + (tone === 'bad' ? 'alert' : 'status') + '">' + SM.ui.dot(tone) +
      '<div class="body">' + body + '</div>' + (o.actions || '') + '</div>';
  };
  // An empty state: a drawing, a title, a line or two, and at most one main button.
  SM.ui.empty = function (o) {
    return '<div class="empty">' + (o.art ? '<div class="art">' + (ICONS[o.art] || '') + '</div>' : '') + '<h2>' + esc(o.title) + '</h2>' +
      (o.body ? '<p>' + esc(o.body) + '</p>' : '') + (o.actions ? '<div class="actions">' + o.actions + '</div>' : '') + '</div>';
  };
  // Gray blocks in the shape of what is loading. kind: 'lines', 'card' or 'page'.
  SM.ui.skeleton = function (kind) {
    function lines(n) { var s = ''; for (var i = 0; i < n; i++) s += '<div class="skeleton sk-line" style="width:' + (90 - (i * 13) % 40) + '%"></div>'; return s; }
    if (kind === 'lines') return lines(3);
    var card = '<div class="card"><div class="skeleton sk-title"></div>' + lines(3) + '</div>';
    if (kind === 'card') return card;
    return '<div class="grid-2" aria-hidden="true"><div class="stack">' + card + '<div class="card"><div class="skeleton sk-title"></div><div class="skeleton sk-block"></div></div>' + card + '</div>' +
      '<div class="stack">' + card + card + '</div></div>';
  };
  // A text field. o: { id, label, value, type, change, input, placeholder, readonly }.
  SM.ui.field = function (o) {
    return '<div class="field"><label class="label"' + attrs({ for: o.id }) + '>' + esc(o.label) + '</label><input' +
      attrs({ class: 'input', id: o.id, type: o.type || 'text', value: o.value, placeholder: o.placeholder, readonly: o.readonly, 'data-change': o.change, 'data-input': o.input, autocomplete: 'off' }) + '></div>';
  };
  // A name field that suggests as someone types (add a person on People, find a person on
  // Seating). o: { id, label, hideLabel, placeholder, value, input (an SM.onInput name), cls }.
  // The input handler calls SM.ui.options to show what matches. Arrow keys move through the
  // suggestions, Enter or a click picks one, and Escape hides them.
  SM.ui.combobox = function (o) {
    return '<div class="field typeahead' + (o.cls ? ' ' + esc(o.cls) : '') + '"><label' + attrs({ class: 'label' + (o.hideLabel ? ' sr-only' : ''), for: o.id }) + '>' + esc(o.label) + '</label>' +
      '<input' + attrs({ class: 'input', id: o.id, autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': o.id + '-options', 'data-input': o.input, placeholder: o.placeholder, value: o.value }) + '>' +
      '<ul class="options"' + attrs({ id: o.id + '-options', role: 'listbox', 'aria-label': o.listLabel || 'People who match' }) + ' hidden></ul></div>';
  };
  // Shows suggestions under a combobox's field. items: [{ text, meta }]. pick(i) runs when the
  // person picks items[i]. No items hides the list.
  var comboPicks = {};
  SM.ui.options = function (input, items, pick) {
    var box = $(input.id + '-options');
    if (!box) return;
    comboPicks[input.id] = pick;
    if (!items.length) { box.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); return; }
    box.innerHTML = items.map(function (it, i) {
      return '<li' + attrs({ role: 'option', id: input.id + '-opt-' + i, class: 'option', 'data-i': i, 'aria-selected': i === 0 ? 'true' : 'false' }) + '><span>' + esc(it.text) + '</span><span class="meta">' + esc(it.meta || '') + '</span></li>';
    }).join('');
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-activedescendant', input.id + '-opt-0');
  };
  function hideOptions(input) {
    var box = $(input.id + '-options');
    if (box) box.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  // Keys on a combobox whose suggestions are showing. Returns true when it used the key.
  function comboKey(ev) {
    var input = ev.target, box = input && input.getAttribute && input.getAttribute('role') === 'combobox' ? $(input.id + '-options') : null;
    if (!box || box.hidden) return false;
    var opts = Array.prototype.slice.call(box.querySelectorAll('.option')), i = opts.findIndex(function (o) { return o.getAttribute('aria-selected') === 'true'; });
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      var next = (i + (ev.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach(function (o, k) { o.setAttribute('aria-selected', k === next ? 'true' : 'false'); });
      input.setAttribute('aria-activedescendant', opts[next].id);
    } else if (ev.key === 'Enter' && i >= 0) {
      hideOptions(input);
      if (comboPicks[input.id]) comboPicks[input.id](i);
    } else if (ev.key === 'Escape') {
      hideOptions(input);
    } else return false;
    ev.preventDefault();
    return true;
  }
  document.addEventListener('mousedown', function (ev) {
    var o = ev.target.closest && ev.target.closest('.options .option');
    if (!o) return;
    ev.preventDefault();
    var input = $(o.parentNode.id.replace(/-options$/, ''));
    if (!input) return;
    hideOptions(input);
    if (comboPicks[input.id]) comboPicks[input.id](Number(o.getAttribute('data-i')));
  });

  // A link to one of the main spreadsheet's tabs. In its own browser tab the page opens the
  // spreadsheet at that tab in a new tab; inside the spreadsheet it shows the tab behind the box.
  SM.ui.tabLink = function (name, text, o) {
    o = o || {};
    var book = SM.state && SM.state.book, id = book && book.tabs ? book.tabs[name] : undefined;
    var cls = 'btn btn-plain' + (o.size ? ' btn-' + o.size : '');
    if (SM.where === 'dialog') return '<button' + attrs({ type: 'button', class: cls, 'data-action': 'showTab', 'data-tab': name }) + '>' + esc(text || name) + '</button>';
    if (!book || id === undefined) return '<span class="muted">' + esc(text || name) + '</span>';
    return '<a' + attrs({ class: cls, href: book.url.replace(/#.*$/, '') + '#gid=' + id, target: '_blank', rel: 'noopener' }) + '>' + esc(text || name) + '</a>';
  };
  // The room: tables in their rows, drawn as round tables. o: { tables: [{ num, row, ... }],
  // look: function (table) returning { cls: 'is-on' or 'is-off', count, flag: 'warn' or 'bad',
  // label (for screen readers) }, action (what a click does), selected (a table number) }.
  // Arrow keys move between tables; Enter or Space does the click.
  SM.ui.roomMap = function (o) {
    var rows = {}, order = [];
    o.tables.forEach(function (t) { var k = t.row || '?'; if (!rows[k]) { rows[k] = []; order.push(k); } rows[k].push(t); });
    var first = true;
    return '<div class="room" role="group" aria-label="' + esc(o.label || 'The room') + '" data-room>' + order.map(function (k) {
      return '<div class="room-row"><span class="row-label" aria-hidden="true">' + esc(k) + '</span><div class="room-tables">' + rows[k].map(function (t) {
        var look = o.look(t), selected = o.selected === t.num;
        var tab = selected || (o.selected === undefined || o.selected === null) && first ? 0 : -1;
        first = false;
        return '<button' + attrs({ type: 'button', class: 'tbl ' + (look.cls || '') + (selected ? ' is-selected' : ''), 'data-action': o.action, 'data-table': t.num,
          'aria-label': look.label || 'Table ' + t.num, 'aria-pressed': o.pressed ? String(!!look.pressed) : undefined, tabindex: tab, 'data-room-table': true }) + '>' +
          esc(t.num) + (look.count !== undefined ? '<span class="count">' + esc(look.count) + '</span>' : '') + (look.flag ? '<span class="flag is-' + esc(look.flag) + '"></span>' : '') + '</button>';
      }).join('') + '</div></div>';
    }).join('') + '</div>';
  };

  // ---------- Side panel, toast and dialog ----------

  var panelReturn = null;
  SM.panel = {
    // o: { title, sub, body (HTML), foot (HTML), key (to tell which panel is open) }
    open: function (o) {
      panelReturn = panelReturn || document.activeElement;
      $('panel').innerHTML = '<div class="panel-head"><div><h2 id="panel-title">' + esc(o.title) + '</h2>' + (o.sub ? '<p>' + esc(o.sub) + '</p>' : '') + '</div>' +
        '<button type="button" class="icon-btn" data-action="closePanel" aria-label="Close">' + ICONS.close + '</button></div>' +
        '<div class="panel-body">' + (o.body || '') + '</div>' + (o.foot ? '<div class="panel-foot">' + o.foot + '</div>' : '');
      $('panel').setAttribute('data-key', o.key || '');
      $('panel').classList.add('is-open');
      $('panel').removeAttribute('aria-hidden');
      $('scrim').classList.add('is-open');
      var close = $('panel').querySelector('[data-action="closePanel"]');
      if (close) close.focus();
    },
    close: function () {
      $('panel').classList.remove('is-open');
      $('panel').setAttribute('aria-hidden', 'true');
      $('panel').setAttribute('data-key', '');
      $('scrim').classList.remove('is-open');
      if (panelReturn && document.body.contains(panelReturn)) panelReturn.focus();
      panelReturn = null;
    },
    isOpen: function (key) { return $('panel').classList.contains('is-open') && (key === undefined || $('panel').getAttribute('data-key') === String(key)); }
  };
  // A short message at the bottom for a few seconds. o: { undo: function } adds an Undo button.
  // One at a time: a new message replaces the one on show (and its Undo), so they never pile up.
  SM.toast = function (text, o) {
    o = o || {};
    $('toasts').innerHTML = '';
    var box = document.createElement('div');
    box.className = 'toast';
    box.setAttribute('role', 'status');
    box.innerHTML = '<span class="grow">' + esc(text) + '</span>' + (o.undo ? '<button type="button">Undo</button>' : '');
    $('toasts').appendChild(box);
    var gone = false;
    function remove() { if (!gone) { gone = true; box.remove(); } }
    if (o.undo) box.querySelector('button').addEventListener('click', function () { remove(); o.undo(); });
    setTimeout(remove, o.ms || (o.undo ? 6000 : 3500));
  };
  // Asks before something hard to undo. o: { title, body (HTML), confirm (the button's words),
  // cancel, onConfirm }. Escape or Cancel closes it and does nothing.
  SM.dialog = function (o) {
    var d = $('dialog');
    // Plain buttons, not a form: nothing on this page submits anything anywhere.
    d.innerHTML = '<div class="dialog-body"><h2 id="dialog-title">' + esc(o.title) + '</h2>' + (o.body || '') + '</div>' +
      '<div class="dialog-foot">' + (o.cancel === false ? '' : '<button type="button" class="btn" data-dialog="cancel">' + esc(o.cancel || 'Cancel') + '</button>') +
      (o.confirm ? '<button type="button" class="btn btn-primary" data-dialog="confirm" id="dialog-confirm">' + esc(o.confirm) + '</button>' : '') + '</div>';
    var answered = false;
    function finish(value) {
      if (answered) return;
      answered = true;
      if (d.open) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
      if (value === 'confirm' && o.onConfirm) o.onConfirm(d); else if (value !== 'confirm' && o.onCancel) o.onCancel();
    }
    d.querySelectorAll('[data-dialog]').forEach(function (b) { b.addEventListener('click', function () { finish(b.getAttribute('data-dialog')); }); });
    d.onclose = function () { finish('cancel'); };   // Escape closes the box: the same as Cancel
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
    var focus = d.querySelector('[autofocus]') || $('dialog-confirm');
    if (focus) focus.focus();
  };

  // ---------- Registering screens and what controls do ----------

  SM.view = function (name, def) { def.name = name; SM.views[name] = def; };
  SM.on = function (name, fn) { actions[name] = fn; };
  SM.onChange = function (name, fn) { changes[name] = fn; };
  SM.onInput = function (name, fn) { inputs[name] = fn; };

  // The screens with a step tab, in order.
  function steps() {
    return Object.keys(SM.views).map(function (k) { return SM.views[k]; }).filter(function (v) { return v.step; }).sort(function (a, b) { return a.step - b.step; });
  }
  SM.go = function (name) {
    if (!SM.views[name]) return;
    if (SM.views[name].open) { SM.views[name].open(); return; }
    SM.current = name;
    SM.notice = null;
    if (SM.panel.isOpen()) SM.panel.close();
    SM.render();
    window.scrollTo(0, 0);
    var h = document.querySelector('#view h1');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  };

  // ---------- Talking to the script ----------

  // Is this error Google's "more than one account" problem? Google serves the page under the
  // browser's first signed-in account, which can't reach the script.
  function isAccountsError(message) { return /PERMISSION_DENIED|Authorization is required|ScriptError: We're sorry|reading from storage|permission/i.test(message || ''); }

  // Calls SM_api in Main.gs. Resolves with the script's answer (after drawing its state), or with
  // null when the call failed (the page then shows what to do). Never rejects.
  SM.api = function (action, input) {
    return new Promise(function (resolve) {
      var finished = false;
      var watchdog = setTimeout(function () { if (!finished) { finished = true; SM.fatal('slow'); resolve(null); } }, WATCHDOG_MS);
      function done(answer) { finished = true; clearTimeout(watchdog); resolve(answer); }
      if (typeof google === 'undefined' || !google.script || !google.script.run) { done(null); SM.fatal('error', 'This page has to be opened from its link or from the Seated Meals menu.'); return; }
      google.script.run
        .withSuccessHandler(function (json) {
          if (finished) return;
          var answer;
          try { answer = JSON.parse(json); } catch (e) { done(null); SM.fatal('error', 'The script sent an answer the page couldn\'t read.'); return; }
          if (answer.noAccess) { done(null); SM.fatal('access', answer.noAccess, answer.email); return; }
          if (answer.state) take(answer.state);
          done(answer);
        })
        .withFailureHandler(function (err) {
          if (finished) return;
          var message = err && err.message ? err.message : String(err);
          done(null);
          if (isAccountsError(message)) SM.fatal('accounts', message);
          else showStopped(['Something went wrong talking to the spreadsheet: ' + message, 'Reload the page and try again. If it happens again, tell Cayden or Luke what you clicked.']);
        })
        .SM_api(action, input === undefined ? '' : JSON.stringify(input));
    });
  };

  // A new state from the script. The draft follows it unless the person changed something since.
  function take(state) {
    SM.state = state;
    if (!SM.draft || revision === savedRevision) SM.draft = { event: copy(state.event), rules: copy(state.rules), tables: copy(state.tables) };
  }
  function showStopped(lines, tone) {
    SM.notice = { tone: tone || 'bad', lines: lines };
    SM.render();
  }
  // Shows what an answer says: problems and stopped at the top of the screen, a message as a toast.
  // Returns true when the action worked.
  SM.answered = function (answer, okText) {
    if (!answer) return false;
    if (answer.problems && answer.problems.length) { showStopped(answer.problems); return false; }
    if (answer.stopped) { showStopped([answer.stopped], answer.busy ? 'warn' : 'bad'); return false; }
    SM.notice = null;
    SM.render();
    if (okText !== false && (okText || answer.message)) SM.toast(okText || String(answer.message).split('\n')[0]);
    return true;
  };

  // Runs an action that changes the seating (sort, shuffle, check again, ...): saves any change
  // first, marks the page busy, and draws the answer.
  SM.run = function (action, input) {
    if (SM.busy) return Promise.resolve(null);
    clearTimeout(saveTimer);
    SM.busy = action;
    SM.render();
    var sent = revision;
    return SM.api(action, Object.assign({ settings: SM.settings() }, input || {})).then(function (answer) {
      SM.busy = '';
      // The script saves the settings before it does the action, so a clean answer means saved.
      if (answer && answer.message !== undefined && !answer.problems && !answer.stopped) { savedRevision = sent; if (revision === sent) take(SM.state); }
      else if (SM.unsaved()) saveSoon();
      SM.render();
      return answer;
    });
  };

  // ---------- The settings: change, then save a moment later ----------

  // What gets saved: only the choices, in the shape SMPanel.edits checks.
  SM.settings = function () {
    var e = SM.draft.event, all = SM.state.choices.forms;
    function forms(list) { return !list || list.length === all.length ? null : list; }
    return {
      event: { name: e.name, date: e.date, sort: e.sort, togetherBy: e.togetherBy, seats: e.seats, adults: e.adults, waiters: e.waiters, assistants: e.assistants,
        waiterForms: forms(e.waiterForms), assistantForms: forms(e.assistantForms), seatNoAnswer: e.seatNoAnswer, seatChorus: e.seatChorus, familyOwnTable: e.familyOwnTable },
      rules: SM.draft.rules.map(function (r) { return { id: r.id, on: r.on, value: r.value }; }),
      tables: SM.draft.tables.map(function (t) { return { num: t.num, inUse: t.inUse }; })
    };
  };
  // Changes the draft, redraws, and saves a moment later.
  SM.edit = function (fn) {
    fn(SM.draft);
    revision++;
    SM.notice = null;
    SM.render();
    saveSoon();
  };
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  function save() {
    if (saveInFlight) { saveSoon(); return; }
    var sent = revision;
    SM.saving = 'saving';
    renderSaveStatus();
    saveInFlight = SM.api('saveSettings', { settings: SM.settings() }).then(function (answer) {
      saveInFlight = null;
      if (!answer) { SM.saving = 'problem'; renderSaveStatus(); return; }
      if (answer.problems && answer.problems.length) { SM.saving = 'problem'; showStopped(answer.problems); return; }
      if (answer.stopped) { SM.saving = 'problem'; showStopped([answer.stopped], answer.busy ? 'warn' : 'bad'); if (answer.busy) saveSoon(); return; }
      savedRevision = sent;
      SM.saving = 'saved';
      if (revision === sent) take(SM.state);
      SM.render();
    });
  }
  // Saves now if anything is waiting. Resolves when it is saved.
  SM.flush = function () {
    if (revision === savedRevision && !saveInFlight) return Promise.resolve();
    clearTimeout(saveTimer);
    return (saveInFlight || Promise.resolve()).then(function () { if (revision !== savedRevision) { save(); return saveInFlight; } });
  };
  SM.unsaved = function () { return revision !== savedRevision; };

  // ---------- Drawing ----------

  function renderSaveStatus() {
    var el = $('save-status');
    if (!el) return;
    var text = { idle: '', saving: 'Saving…', saved: 'Saved', problem: 'Not saved' }[SM.saving] || '';
    el.textContent = text;
    el.className = 'save-status' + (SM.saving === 'problem' ? ' is-problem' : '');
  }

  function mealLabel() {
    var e = (SM.draft || SM.state).event;
    return '<span>' + esc(e.name || 'This meal') + '</span>' + (e.date ? '<span class="date">· ' + esc(niceDate(e.date)) + '</span>' : '');
  }
  // The meal switcher's menu: other meals (when the state has them), New meal, The year.
  function switcherMenu() {
    var meals = (SM.state.meals || []).filter(function (m) { return !m.current; });
    var e = SM.state.event;
    var items = '<li class="menu-label" role="presentation">This meal</li>' +
      '<li role="none"><button type="button" class="menu-item is-current" role="menuitem" data-action="closeMenu"><span>' + esc(e.name) + '</span><span class="meta">' + esc(niceDate(e.date)) + '</span></button></li>';
    if (meals.length) {
      items += '<li class="menu-label" role="presentation">Other meals</li>' + meals.map(function (m) {
        return '<li role="none"><button type="button" class="menu-item" role="menuitem" data-action="openMeal" data-meal="' + esc(m.id || m.name) + '"><span>' + esc(m.name) + '</span><span class="meta">' + esc(niceDate(m.date)) + '</span></button></li>';
      }).join('');
    }
    items += '<li role="none"><hr></li>' +
      '<li role="none"><button type="button" class="menu-item" role="menuitem" data-action="go" data-view="newMeal">New meal</button></li>' +
      '<li role="none"><button type="button" class="menu-item" role="menuitem" data-action="go" data-view="year">The year</button></li>';
    return '<ul class="menu" id="meal-menu" role="menu" hidden>' + items + '</ul>';
  }
  function renderTop() {
    var u = SM.state.user || {};
    return '<header class="topbar">' +
      '<div class="brand"><span style="color:var(--accent)">' + ICONS.mark + '</span>Seated Meals</div><span class="divider" aria-hidden="true"></span>' +
      '<div class="switcher"><button type="button" class="switcher-button" id="meal-switcher" aria-haspopup="menu" aria-expanded="false" aria-controls="meal-menu" data-action="toggleMenu">' +
      mealLabel() + ICONS.chevron + '</button>' + switcherMenu() + '</div>' +
      '<span class="save-status" id="save-status" role="status" aria-live="polite"></span>' +
      '<span class="spacer"></span>' +
      (u.email ? '<span class="avatar" title="Signed in as ' + esc(u.email) + '" aria-label="Signed in as ' + esc(u.email) + '">' + esc(u.initials || '?') + '</span>' : '') +
      '</header>';
  }
  function renderSteps() {
    var list = steps();
    if (!list.some(function (v) { return v.name === SM.current; })) return '<nav class="steps" aria-label="Steps"><button type="button" class="step" data-action="go" data-view="' + esc(list.length ? list[0].name : 'setup') + '">← Back to ' + esc((SM.state.event || {}).name || 'the meal') + '</button></nav>';
    return '<nav class="steps" role="tablist" aria-label="Steps">' + list.map(function (v, i) {
      var on = v.name === SM.current, done = v.done ? !!v.done(SM.state) : false;
      return '<button' + attrs({ type: 'button', class: 'step', role: 'tab', 'aria-selected': on ? 'true' : 'false', 'data-action': 'go', 'data-view': v.name, id: 'step-' + v.name, tabindex: on ? 0 : -1 }) + '>' +
        (done ? '<span class="check" aria-label="done">' + ICONS.check + '</span>' : '<span class="step-num">' + (i + 1) + '</span>') + esc(v.label) + '</button>';
    }).join('') + '</nav>';
  }
  // The phone layout: the meal's summary and the lists link, read-only.
  function renderPhone() {
    var s = SM.state, p = s.people, last = s.last, meal = s.meal || {};
    var body = '<div class="card"><h1 style="font-size:var(--text-20)">' + esc(s.event.name) + '</h1><p class="muted">' + esc(niceDate(s.event.date, true)) + '</p></div>';
    if (p) body += '<div class="card">' + stats([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null, [p.tablesSet, 'tables']]) + '</div>';
    if (last) {
      var need = last.counts.warning + last.counts.fail, total = last.counts.pass + need;
      body += '<div class="card"><p>' + SM.ui.dot(need ? (last.counts.fail ? 'bad' : 'warn') : 'ok') + ' ' + (need ? esc(plural(need, 'check')) + (need === 1 ? ' needs' : ' need') + ' a look' : esc(total + ' of ' + total) + ' checks pass') + '</p></div>';
    }
    if (meal.listsUrl) body += '<div class="card">' + SM.ui.linkButton('Open the lists', meal.listsUrl, { kind: 'primary' }) + '</div>';
    body += '<p class="muted small" style="margin-top:var(--s4)">To change this meal, open the link on a laptop.</p>';
    return '<div class="phone">' + body + '</div>';
  }

  // Draws the whole page from SM.state and SM.draft, keeping the focus where it was.
  SM.render = function () {
    if (!SM.state) return;
    var view = SM.views[SM.current] || SM.views.setup;
    var active = document.activeElement, focusId = active && active.id, caret = null;
    if (active && /^(INPUT|TEXTAREA)$/.test(active.tagName) && /text|search|number/.test(active.type || 'text')) { try { caret = [active.selectionStart, active.selectionEnd]; } catch (e) { caret = null; } }
    var menuOpen = $('meal-menu') && !$('meal-menu').hidden;
    var body = '';
    if (SM.notice) body += SM.ui.notice(SM.notice);
    body += view.render(SM.state, SM.draft);
    $('frame').innerHTML = renderTop() + renderSteps() + '<main class="view" id="view" aria-labelledby="view-title">' + body + '</main>' + renderPhone();
    renderSaveStatus();
    if (menuOpen) toggleMenu(true);
    if (view.after) view.after($('view'));
    if (focusId && $(focusId)) {
      $(focusId).focus({ preventScroll: true });
      if (caret) { try { $(focusId).setSelectionRange(caret[0], caret[1]); } catch (e) { /* not every input keeps a caret */ } }
    }
  };

  // ---------- Full-page cards: no access, more than one account, slow, open, link ----------

  function centerPage(html) { $('app').innerHTML = '<div class="center-page"><div class="card center-card">' + html + '</div></div>'; }
  SM.fatal = function (kind, detail, email) {
    var mark = '<div class="mark">' + ICONS.mark + '</div>';
    if (kind === 'access') {
      centerPage(mark + '<h1>Ask for access to Seated Meals</h1><p>' + esc(detail) + '</p>' +
        (email ? '<p class="muted small">You\'re signed in as ' + esc(email) + '. If that\'s the wrong account, open this link in a Chrome window or profile signed in to your Pomfret account only, or in an Incognito window.</p>' : ''));
    } else if (kind === 'accounts') {
      centerPage('<div class="mark">' + ICONS.accounts + '</div><h1>Open this link with your Pomfret account only</h1>' +
        '<p>Google opened the page with a different account than the one that can use Seated Meals. This happens when a browser is signed in to more than one Google account.</p>' +
        '<ol><li>Open a Chrome window or profile signed in to your Pomfret account only, or an Incognito window.</li><li>Paste this page\'s link there and sign in with your Pomfret account.</li></ol>' +
        '<p class="muted small">Google said: ' + esc(detail) + '</p><div class="actions">' + SM.ui.button('Try again', { kind: 'primary', action: 'reload' }) + '</div>');
    } else if (kind === 'slow') {
      centerPage(mark + '<h1>This is taking longer than it should</h1><p>The spreadsheet hasn\'t answered. Reload the page.</p>' +
        '<p>If it happens again, open the link in a Chrome window or profile signed in to your Pomfret account only, or in an Incognito window. Google sometimes mixes up accounts when a browser has more than one.</p>' +
        '<div class="actions">' + SM.ui.button('Reload', { kind: 'primary', action: 'reload' }) + '</div>');
    } else {
      centerPage(mark + '<h1>Seated Meals can\'t start</h1><p>' + esc(detail || 'Something went wrong.') + '</p><p>Reload the page. If it happens again, tell Cayden or Luke.</p>' +
        '<div class="actions">' + SM.ui.button('Reload', { kind: 'primary', action: 'reload' }) + '</div>');
    }
  };
  // Inside the spreadsheet, when the dashboard has its own link: offer to open it there.
  function openCard(url) {
    centerPage('<div class="mark">' + ICONS.mark + '</div><h1>The dashboard has its own link</h1>' +
      '<p>It works best in its own browser tab. Bookmark it there, so next time you can go straight to it.</p>' +
      '<div class="actions">' + SM.ui.linkButton('Open in a new tab', url, { kind: 'primary' }) + SM.ui.button('Use it here instead', { action: 'useHere' }) + '</div>');
  }
  function linkCard(url) {
    centerPage('<h1>The dashboard link</h1><p>Bookmark it, or send it to anyone who helps with seated meals. It only works for people who can edit this spreadsheet.</p>' +
      '<div class="copy-row"><input class="input" id="link-text" readonly aria-label="The dashboard link" value="' + esc(url) + '">' + SM.ui.button('Copy', { action: 'copyLink' }) + '</div>' +
      '<div class="actions">' + SM.ui.linkButton('Open it', url, { kind: 'primary' }) + '</div>');
  }

  // ---------- Starting ----------

  function shell() {
    $('app').innerHTML = '<div id="frame" class="app"></div><div class="scrim" id="scrim" data-action="closePanel"></div>' +
      '<aside class="panel" id="panel" aria-hidden="true" aria-labelledby="panel-title" role="dialog"></aside><div class="toasts" id="toasts" aria-live="polite"></div><dialog class="dialog" id="dialog" aria-labelledby="dialog-title"></dialog>';
  }
  // The page's shape in gray while the first answer comes.
  function loading() {
    $('frame').innerHTML = '<header class="topbar"><div class="brand"><span style="color:var(--accent)">' + ICONS.mark + '</span>Seated Meals</div><span class="divider"></span>' +
      '<div class="skeleton" style="width:180px;height:16px"></div></header><nav class="steps" aria-hidden="true">' +
      ['Set up', 'People', 'Seating', 'Share'].map(function (s) { return '<span class="step"><span class="skeleton" style="width:64px;height:14px"></span></span>'; }).join('') + '</nav>' +
      '<main class="view" aria-busy="true"><div class="skeleton" style="width:220px;height:28px;margin-bottom:24px"></div>' + SM.ui.skeleton('page') + '</main>';
  }
  function start() {
    shell();
    loading();
    var first = document.body.getAttribute('data-view');
    SM.api('load').then(function (answer) {
      if (!answer) return;
      if (first && SM.views[first] && !SM.views[first].open) SM.current = first;
      else if (!SM.views[SM.current]) SM.current = steps()[0].name;
      SM.render();
      if (answer.stopped) showStopped([answer.stopped], answer.busy ? 'warn' : 'bad');
      if (first && SM.views[first] && SM.views[first].open) SM.views[first].open();
    });
  }
  SM.boot = function () {
    var b = document.body;
    SM.where = b.getAttribute('data-where') || 'web';
    var mode = b.getAttribute('data-mode') || 'app';
    if (mode === 'kit') return;
    if (mode === 'access') { SM.fatal('access', b.getAttribute('data-message'), b.getAttribute('data-email')); return; }
    if (mode === 'accounts') { SM.fatal('accounts', b.getAttribute('data-message') || 'PERMISSION_DENIED'); return; }
    if (mode === 'open') { openCard(b.getAttribute('data-url')); return; }
    if (mode === 'link') { linkCard(b.getAttribute('data-url')); return; }
    start();
  };
  SM.start = start;
  // The frame's parts, for the component kit page in the preview.
  SM.chrome = { shell: shell, top: renderTop, steps: renderSteps };

  // ---------- Wiring: clicks, changes and keys ----------

  function toggleMenu(open) {
    var menu = $('meal-menu'), button = $('meal-switcher');
    if (!menu || !button) return;
    var show = open === undefined ? menu.hidden : open;
    menu.hidden = !show;
    button.setAttribute('aria-expanded', show ? 'true' : 'false');
  }
  SM.on('toggleMenu', function () { toggleMenu(); var first = document.querySelector('#meal-menu .menu-item'); if (first && !$('meal-menu').hidden) first.focus(); });
  SM.on('closeMenu', function () { toggleMenu(false); $('meal-switcher').focus(); });
  SM.on('go', function (el) { toggleMenu(false); SM.go(el.getAttribute('data-view')); });
  SM.on('closePanel', function () { SM.panel.close(); });
  SM.on('reload', function () { start(); });
  SM.on('useHere', function () { start(); });
  SM.on('copyLink', function () {
    var input = $('link-text');
    input.select();
    var done = function () { SM.toastOrNote('Copied'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(input.value).then(done, function () { document.execCommand('copy'); done(); });
    else { document.execCommand('copy'); done(); }
  });
  // The link card has no toast area; it changes the button's words instead.
  SM.toastOrNote = function (text) {
    if ($('toasts')) { SM.toast(text); return; }
    var b = document.querySelector('[data-action="copyLink"]');
    if (b) b.textContent = text;
  };
  SM.on('showTab', function (el) { SM.api('showTab', { name: el.getAttribute('data-tab') }).then(function (a) { if (a && a.stopped) showStopped([a.stopped]); }); });
  // Minus and plus on a stepper: change the number, then let the field's change handler save it.
  SM.on('stepper', function (el) {
    var input = $(el.getAttribute('data-for'));
    if (!input) return;
    var n = parseInt(input.value, 10);
    input.value = clampWhole(isNaN(n) ? 0 : n + Number(el.getAttribute('data-by')), input);
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  function clampWhole(n, input) {
    var min = input.getAttribute('data-min'), max = input.getAttribute('data-max');
    if (min !== null && min !== '' && n < Number(min)) n = Number(min);
    if (max !== null && max !== '' && n > Number(max)) n = Number(max);
    return n;
  }
  // The value of a stepper's field as a whole number within its limits, or NaN when it is blank.
  SM.wholeValue = function (input) {
    var n = parseInt(input.value, 10);
    return isNaN(n) ? NaN : clampWhole(n, input);
  };

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-action]');
    if (!el || el.disabled) {
      if (!ev.target.closest('.switcher')) toggleMenu(false);
      return;
    }
    if (!el.closest('.switcher')) toggleMenu(false);
    var fn = actions[el.getAttribute('data-action')];
    if (fn) { ev.preventDefault(); fn(el, ev); }
  });
  document.addEventListener('change', function (ev) {
    var el = ev.target.closest('[data-change]');
    if (!el) return;
    var fn = changes[el.getAttribute('data-change')];
    if (fn) fn(el, ev);
  });
  document.addEventListener('input', function (ev) {
    var el = ev.target.closest('[data-input]');
    if (!el) return;
    var fn = inputs[el.getAttribute('data-input')];
    if (fn) fn(el, ev);
  });
  document.addEventListener('keydown', function (ev) {
    // Suggestions under a name field take arrows, Enter and Escape first.
    if (comboKey(ev)) return;
    // Escape closes the meal menu, then the side panel.
    if (ev.key === 'Escape') {
      if ($('meal-menu') && !$('meal-menu').hidden) { toggleMenu(false); $('meal-switcher').focus(); return; }
      if (SM.panel.isOpen()) { SM.panel.close(); return; }
    }
    // Up and down move through the meal menu.
    if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && ev.target.closest && ev.target.closest('#meal-menu')) {
      var items = Array.prototype.slice.call(document.querySelectorAll('#meal-menu .menu-item')), i = items.indexOf(ev.target);
      if (items.length) { items[(i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); ev.preventDefault(); }
      return;
    }
    // Left and right move between the step tabs.
    if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && ev.target.classList && ev.target.classList.contains('step')) {
      var tabs = Array.prototype.slice.call(document.querySelectorAll('.step[role="tab"]')), j = tabs.indexOf(ev.target);
      if (j >= 0) { var next = tabs[(j + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]; SM.go(next.getAttribute('data-view')); if ($(next.id)) $(next.id).focus(); ev.preventDefault(); }
      return;
    }
    // Arrow keys move between the tables on a room map.
    if (/^Arrow/.test(ev.key) && ev.target.hasAttribute && ev.target.hasAttribute('data-room-table')) {
      moveInRoom(ev.target, ev.key);
      ev.preventDefault();
    }
  });
  // Moves the focus from one table to the next on the map: left and right along a row, up and
  // down to the nearest table in the row above or below.
  function moveInRoom(from, key) {
    var room = from.closest('[data-room]'), rows = Array.prototype.slice.call(room.querySelectorAll('.room-tables'));
    var row = from.closest('.room-tables'), r = rows.indexOf(row), list = Array.prototype.slice.call(row.querySelectorAll('[data-room-table]')), i = list.indexOf(from), to = null;
    if (key === 'ArrowLeft') to = list[i - 1];
    else if (key === 'ArrowRight') to = list[i + 1];
    else {
      var other = rows[r + (key === 'ArrowDown' ? 1 : -1)];
      if (other) {
        var x = from.getBoundingClientRect().left, best = null, bestGap = Infinity;
        Array.prototype.forEach.call(other.querySelectorAll('[data-room-table]'), function (t) { var gap = Math.abs(t.getBoundingClientRect().left - x); if (gap < bestGap) { bestGap = gap; best = t; } });
        to = best;
      }
    }
    if (!to) return;
    Array.prototype.forEach.call(room.querySelectorAll('[data-room-table]'), function (t) { t.setAttribute('tabindex', '-1'); });
    to.setAttribute('tabindex', '0');
    to.focus();
  }

  return SM;
}());
