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
 *     done: function (state) { }    optional: true shows the step's number in ink (finished)
 *   });
 *   SM.on('removePerson', function (el) { ... });   what a button with data-action="removePerson" does
 *   SM.onChange('rename', function (el) { ... });   what a field with data-change="rename" does
 *   SM.edit(function (draft) { draft.event.seats = 9; });   change a setting; saves a moment later
 *   SM.api('sort', { replace: true }).then(function (answer) { ... });   ask the script
 *
 * The page talks to the script only through SM.api, which calls SM_api in Main.gs with
 * google.script.run. Every answer carries the whole state, so the page redraws from it (a question,
 * confirm, comes without it, since nothing changed).
 * Anything that comes from the spreadsheet goes through SM.esc() before it is put on the page.
 *
 * Settings (Dec 10): the page sends only the settings the person changed (SM.changes), with the
 * fingerprint of the tabs it was drawn from (SM.loaded), never the whole set. A page open since
 * before someone changed a setting in the spreadsheet so can't put the old value back: the script
 * saves the person's own changes, keeps everything else, and refuses (stale) when the person
 * changed the same setting, so the page says to reload.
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
    stale: false,       // true when the spreadsheet changed a setting this page was changing
    loaded: '',         // the fingerprint of the settings tabs the page's settings came from
    where: 'web',       // 'web' (its own tab) or 'dialog' (a box inside the spreadsheet)
    ui: {}
  };
  var actions = {}, changes = {}, inputs = {};
  // base: the settings as the spreadsheet had them when the page last heard (flat keys, as in
  // SM.flat), for each setting the person hasn't changed since. Changes are the draft minus base.
  var base = null, saveTimer = null, saveInFlight = null;
  var WATCHDOG_MS = 45000;

  // ---------- Small helpers ----------

  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function plural(n, word, many) { return n + ' ' + (n === 1 ? word : many || word + 's'); }
  // "346 students · 56 faculty · 46 tables": numbers first, a middle dot between.
  // The word for one of a counted thing: a count of 1 says "1 table", never "1 tables".
  var ONE = { tables: 'table', students: 'student', seats: 'seat', guests: 'guest', people: 'person', meals: 'meal', waiters: 'waiter', assistants: 'assistant',
    checks: 'check', rules: 'rule', forms: 'form', rows: 'row', names: 'name', answers: 'answer', moves: 'move', times: 'time' };
  function label(n, word) { return Number(n) === 1 && ONE[word] ? ONE[word] : word; }
  function stats(parts) {
    return '<p class="stats">' + parts.filter(Boolean).map(function (p) {
      return typeof p === 'string' ? '<span>' + p + '</span>' : '<span><b>' + esc(p[0]) + '</b> ' + esc(label(p[0], p[1])) + '</span>';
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

  // The big numbers: a band of serif numerals with small labels under them. parts are
  // [number, label] pairs; a part that is null is left out. o: { small: true } for a smaller band.
  function figures(parts, o) {
    return '<ul class="figures' + (o && o.small ? ' is-small' : '') + '">' + parts.filter(Boolean).map(function (p) {
      return '<li class="figure"><span class="figure-num">' + esc(p[0]) + '</span><span class="figure-label">' + esc(label(p[0], p[1])) + '</span></li>';
    }).join('') + '</ul>';
  }

  SM.esc = esc;
  SM.copy = copy;
  SM.plural = plural;
  SM.stats = stats;
  SM.figures = figures;
  SM.niceDate = niceDate;
  SM.when = when;
  SM.suggest = suggest;
  SM.formTone = formTone;

  // Small inline drawings, only for controls that do something: the menu arrow (and the arrow on
  // a row or a "Show all" that opens), close, and the drag handle. No icon library, no decoration.
  var ICONS = {
    chevron: '<svg class="chev" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',
    close: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
    grip: '<svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><rect x="2.5" y="2" width="2" height="2"/><rect x="7.5" y="2" width="2" height="2"/><rect x="2.5" y="7" width="2" height="2"/><rect x="7.5" y="7" width="2" height="2"/><rect x="2.5" y="12" width="2" height="2"/><rect x="7.5" y="12" width="2" height="2"/></svg>'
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

  // The school's name in the serif with a short crimson bar under it, and the tool's name beside
  // it in the small labels. Text only: no crest, no griffin, no logo artwork.
  SM.ui.wordmark = function () {
    return '<div class="brand"><span class="wordmark">Pomfret</span><span class="brand-name">Seated Meals</span></div>';
  };

  // A button. kind: 'primary' (one per screen), 'secondary' (the default) or 'plain' (text only).
  // o: { action, kind, size: 'small' or 'large', disabled, busy (shows a spinner and says what is
  // happening: busyText, or the words for the action on its way in SM.BUSY_WORDS), label for
  // screen readers (aria), id, attrs }.
  SM.ui.button = function (text, o) {
    o = o || {};
    var cls = 'btn' + (o.kind === 'primary' ? ' btn-primary' : o.kind === 'plain' ? ' btn-plain' : '') + (o.size ? ' btn-' + o.size : '');
    if (o.busy) text = o.busyText || SM.BUSY_WORDS[SM.busy] || text;
    var a = Object.assign({ type: 'button', class: cls, id: o.id, 'data-action': o.action, disabled: o.disabled || o.busy, 'aria-label': o.busy ? undefined : o.aria }, o.attrs || {});
    return '<button' + attrs(a) + '>' + (o.busy ? '<span class="spin" aria-hidden="true"></span>' : '') + esc(text) + '</button>';
  };
  // A link that looks like a button (for opening a file or a tab in a new browser tab).
  SM.ui.linkButton = function (text, href, o) {
    o = o || {};
    var cls = 'btn' + (o.kind === 'primary' ? ' btn-primary' : o.kind === 'plain' ? ' btn-plain' : '') + (o.size ? ' btn-' + o.size : '');
    return '<a' + attrs({ class: cls, href: href, target: '_blank', rel: 'noopener' }) + '>' + esc(text) + '</a>';
  };
  // A card: one section of the screen's sheet. Its title is a small uppercase label with a rule
  // under it, with something on the right of the title (aside, as HTML) and a body (HTML). A hint
  // under the title is only for something the person needs to know right then.
  SM.ui.card = function (o) {
    var head = o.title ? '<div class="card-head"><div><h2>' + esc(o.title) + '</h2>' + (o.hint ? '<p class="card-sub">' + esc(o.hint) + '</p>' : '') + '</div>' + (o.aside || '') + '</div>' : '';
    return '<section' + attrs({ class: 'card' + (o.cls ? ' ' + o.cls : ''), id: o.id, 'aria-label': o.title }) + '>' + head + (o.body || '') + '</section>';
  };
  // A switch with its label (and a hint). o: { id, label, hint, on, change, attrs }. The word "On"
  // or "Off" beside it comes from the stylesheet (.switch-word), so it follows the click at once.
  SM.ui.switch = function (o) {
    var input = '<input' + attrs(Object.assign({ type: 'checkbox', role: 'switch', class: 'switch', id: o.id, 'data-change': o.change, checked: !!o.on }, o.attrs || {})) + '>';
    return '<label class="switch-row"' + attrs({ for: o.id }) + '><span class="switch-text">' + esc(o.label) + (o.hint ? '<small>' + esc(o.hint) + '</small>' : '') + '</span>' +
      '<span class="switch-control">' + input + SM.ui.switchWord + '</span></label>';
  };
  SM.ui.switchWord = '<span class="switch-word" aria-hidden="true"></span>';
  // A number with minus and plus buttons. o: { id, label, value, min, max, change }. The change
  // handler gets the input, whose value is already a whole number within min and max.
  SM.ui.stepper = function (o) {
    var v = isNaN(o.value) || o.value === null ? '' : o.value;
    return '<div class="stepper-field"><label class="label"' + attrs({ for: o.id }) + '>' + esc(o.label) + '</label><div class="stepper">' +
      '<button' + attrs({ type: 'button', 'data-action': 'stepper', 'data-for': o.id, 'data-by': -1, 'aria-label': 'Fewer: ' + o.label, tabindex: -1 }) + '>−</button>' +
      '<input' + attrs({ type: 'number', inputmode: 'numeric', id: o.id, value: v, min: o.min, max: o.max, step: 1, 'data-change': o.change, 'data-min': o.min, 'data-max': o.max }) + '>' +
      '<button' + attrs({ type: 'button', 'data-action': 'stepper', 'data-for': o.id, 'data-by': 1, 'aria-label': 'More: ' + o.label, tabindex: -1 }) + '>+</button></div></div>';
  };
  // An on/off chip: a checkbox, the form's square and its name. o: { label, on, change, value,
  // form (shows that form's square), attrs }.
  SM.ui.chip = function (o) {
    var tone = o.form !== undefined ? formTone(o.form) : 0;
    return '<label class="chip' + (o.on ? ' is-on' : '') + '"><input' + attrs(Object.assign({ type: 'checkbox', class: 'checkbox', 'data-change': o.change, value: o.value, checked: !!o.on }, o.attrs || {})) + '>' +
      (tone ? '<span class="dot tone-' + tone + '" aria-hidden="true"></span>' : '') + esc(o.label) + '</label>';
  };
  // A form's name with its square, for lists of people. No form ('Faculty', 'Guests') gets a
  // plain gray square: SM.ui.kindChip.
  SM.ui.formChip = function (form) {
    var tone = formTone(form);
    return '<span class="form-chip' + (tone ? ' tone-' + tone : '') + '"><span class="dot" aria-hidden="true"></span>' + esc(form || 'No form') + '</span>';
  };
  SM.ui.kindChip = function (text) { return '<span class="form-chip"><span class="dot" aria-hidden="true"></span>' + esc(text) + '</span>'; };
  SM.ui.formDot = function (form) { var tone = formTone(form); return '<span class="dot' + (tone ? ' tone-' + tone : '') + '" aria-hidden="true"></span>'; };
  // A large radio choice. o: { name, value, title, hint, on, change, extra (HTML inside the card) }.
  SM.ui.choice = function (o) {
    return '<label class="choice' + (o.on ? ' is-on' : '') + '"><input' + attrs({ type: 'radio', class: 'radio', name: o.name, value: o.value, checked: !!o.on, 'data-change': o.change }) + '>' +
      '<span class="choice-title">' + esc(o.title) + '</span><span class="choice-hint">' + esc(o.hint) + '</span>' + (o.extra || '') + '</label>';
  };
  // One row of a list. o: { title, meta, lead (HTML before), aside (HTML after), actions (HTML) }.
  SM.ui.row = function (o) {
    return '<li class="list-row">' + (o.lead || '') + '<div class="main"><div class="title">' + esc(o.title) + '</div>' + (o.meta ? '<div class="meta">' + esc(o.meta) + '</div>' : '') + '</div>' +
      (o.aside ? '<div class="aside">' + o.aside + '</div>' : '') + (o.actions || '') + '</li>';
  };
  // A small square for a check result: 'ok' (green), 'warn' (ochre) or 'bad' (crimson). It never
  // stands alone: there are always words beside it.
  SM.ui.dot = function (tone) { return '<span class="dot is-' + esc(tone) + '" aria-hidden="true"></span>'; };
  // Words with a small square before them, for a result or a status: 'ok', 'warn', 'bad', 'info'
  // (a small uppercase label, no square) or 'quiet' (gray words, no square). No pills.
  SM.ui.badge = function (text, tone) { return '<span class="badge is-' + esc(tone || 'quiet') + '">' + esc(text) + '</span>'; };
  // The result of the checks in words: "18 of 18 checks pass", or "1 check fails" and "2 need a
  // look". counts is a Sort's { pass, warning, fail }.
  SM.ui.checkResults = function (counts) {
    var c = counts, out = [];
    if (c.fail) out.push(SM.ui.badge(plural(c.fail, 'check') + (c.fail === 1 ? ' fails' : ' fail'), 'bad'));
    if (c.warning) out.push(SM.ui.badge((c.fail ? c.warning : plural(c.warning, 'check')) + (c.warning === 1 ? ' needs' : ' need') + ' a look', 'warn'));
    if (!out.length) out.push(SM.ui.badge(c.pass === 1 ? '1 of 1 check passes' : c.pass + ' of ' + c.pass + ' checks pass', 'ok'));
    return out.join('');
  };
  // A message at the top of a screen or card. o: { tone, lines: [...], detail, actions }. tone is
  // 'bad' or 'warn' for something to fix, 'ok' for a check that passes, and 'info' (the default)
  // for a plain note, with an ink square: green, ochre and crimson are only for check results.
  // detail is a quieter line under the message (the names, say).
  SM.ui.notice = function (o) {
    var lines = o.lines || [], tone = o.tone || 'info';
    var body = lines.length === 1 ? '<p>' + esc(lines[0]) + '</p>' : '<p>' + esc(o.title || 'A few things to fix:') + '</p><ul>' + lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>';
    if (o.detail) body += '<p class="notice-detail">' + esc(o.detail) + '</p>';
    return '<div class="notice is-' + esc(tone) + '" role="' + (tone === 'bad' ? 'alert' : 'status') + '">' + SM.ui.dot(tone) +
      '<div class="body">' + body + '</div>' + (o.actions || '') + '</div>';
  };

  // ---------- Who is behind the seating (Dec 11) ----------

  // After a Sort, answers keep coming. state.behind (from the script) lists the people who are
  // coming but have no seat yet (waiting) and the people seated who aren't coming (extra), each as
  // { people, items }. Seating, Share and the steps say so until they are seated or taken off.
  SM.behind = function (state) {
    var b = (state || SM.state || {}).behind || {}, none = { people: 0, items: [] };
    return { waiting: b.waiting || none, extra: b.extra || none, any: !!((b.waiting && b.waiting.people) || (b.extra && b.extra.people)) };
  };
  // "2 people are coming but have no seat yet." and "1 person is seated but isn't coming."
  SM.behindSentence = function (kind, n) {
    if (kind === 'waiting') return n === 1 ? '1 person is coming but has no seat yet.' : n + ' people are coming but have no seat yet.';
    return n === 1 ? '1 person is seated but isn\'t coming.' : n + ' people are seated but aren\'t coming.';
  };
  // Their names: the first five, then "and 3 more".
  SM.behindNames = function (items) {
    var names = items.map(function (it) { return it.name; });
    if (names.length > 5) return names.slice(0, 5).join(', ') + ' and ' + (names.length - 5) + ' more';
    return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names.join('');
  };
  // The line under a title says what is waiting before the checks: "2 coming, no seat yet".
  SM.ui.behindBadges = function (state) {
    var b = SM.behind(state), out = '';
    if (b.waiting.people) out += SM.ui.badge(b.waiting.people + ' coming, no seat yet', 'warn');
    if (b.extra.people) out += SM.ui.badge(b.extra.people + ' seated, not coming', 'warn');
    return out;
  };
  // An empty state: a title in the serif, a line or two, and at most one main button.
  SM.ui.empty = function (o) {
    return '<div class="empty"><h2>' + esc(o.title) + '</h2>' +
      (o.body ? '<p>' + esc(o.body) + '</p>' : '') + (o.actions ? '<div class="actions">' + o.actions + '</div>' : '') + '</div>';
  };
  // Light blocks in the shape of what is loading. kind: 'lines', 'card' or 'page'.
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
          if (answer.state) take(answer.state, answer.saved && input ? input.changes : null);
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

  // ---------- The settings: only what the person changed ----------

  // What the button or the top bar says while the script works, in plain words. The times are what
  // the live spreadsheet takes, more or less.
  SM.BUSY_WORDS = {
    load: 'Reading the spreadsheet, about 10 seconds',
    sort: 'Sorting, about 15 seconds',
    shuffle: 'Shuffling, about 15 seconds',
    checkAgain: 'Checking, about 10 seconds',
    makeLists: 'Making the lists, about 15 seconds',
    saveToYear: 'Saving to the year, about 10 seconds',
    printList: 'Getting the list ready, about 10 seconds',
    newMeal: 'Starting the meal, about 10 seconds',
    addNotComing: 'Adding, a few seconds',
    removeNotComing: 'Updating, a few seconds',
    seatAnyway: 'Saving, a few seconds',
    move: 'Moving, a few seconds',
    keep: 'Keeping them here, a few seconds',
    letGo: 'Letting them go, a few seconds',
    seatWaiting: 'Seating them, a few seconds',
    takeOff: 'Taking them off, a few seconds'
  };

  // The settings as flat keys: event.<name>, rule.<id>.on, rule.<id>.value, rules.order and
  // table.<number>. The script's copy is SMPanel.flat in core/panel.js; tests/settings.test.cjs
  // checks the two agree. Forms for waiters and assistants that name every form are null (All),
  // and are kept in the forms' own order, so the same choice always looks the same.
  var EVENT_KEYS = ['name', 'date', 'sort', 'togetherBy', 'seats', 'adults', 'waiters', 'assistants', 'waiterForms', 'assistantForms', 'seatNoAnswer', 'seatChorus', 'familyOwnTable'];
  function flat(s, forms) {
    var out = {};
    EVENT_KEYS.forEach(function (k) {
      var v = s.event[k] === undefined ? null : s.event[k];
      if (/Forms$/.test(k) && forms && Array.isArray(v)) v = v.length === forms.length && forms.every(function (f) { return v.indexOf(f) >= 0; }) ? null : forms.filter(function (f) { return v.indexOf(f) >= 0; });
      out['event.' + k] = v;
    });
    s.rules.forEach(function (r) { out['rule.' + r.id + '.on'] = !!r.on; out['rule.' + r.id + '.value'] = r.value === undefined ? null : r.value; });
    out['rules.order'] = s.rules.map(function (r) { return r.id; });
    s.tables.forEach(function (t) { out['table.' + t.num] = !!t.inUse; });
    return out;
  }
  function same(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }
  function formsNow() { return (SM.state && SM.state.choices && SM.state.choices.forms) || []; }
  // Puts one flat setting into a draft ({ event, rules, tables }).
  function put(draft, key, value) {
    var m;
    if ((m = key.match(/^event\.(\w+)$/))) draft.event[m[1]] = copy(value);
    else if ((m = key.match(/^rule\.(\w+)\.(on|value)$/))) draft.rules.forEach(function (r) { if (r.id === m[1]) r[m[2]] = value; });
    else if (key === 'rules.order') draft.rules.sort(function (a, b) { return order(value, a.id) - order(value, b.id); });
    else if ((m = key.match(/^table\.(\d+)$/))) draft.tables.forEach(function (t) { if (String(t.num) === m[1]) t.inUse = !!value; });
  }
  function order(list, id) { var i = (list || []).indexOf(id); return i < 0 ? 999 : i; }
  SM.flat = flat;

  // What the person changed on this page and the script hasn't saved yet: { key: { was, now } }.
  SM.changes = function () {
    if (!SM.draft || !base) return {};
    var now = flat(SM.draft, formsNow()), out = {};
    Object.keys(now).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(base, k) && !same(base[k], now[k])) out[k] = { was: base[k], now: now[k] }; });
    return out;
  };
  SM.unsaved = function () { return Object.keys(SM.changes()).length > 0; };

  // A new state from the script. saved is the changes the script just saved (when it says so).
  // Each setting the person hasn't changed follows the spreadsheet. One they changed keeps their
  // value, and what it was before (so the script can still tell if the spreadsheet changed it
  // too), unless the spreadsheet now says the same. loaded moves on only when nothing the person
  // changed is out of step with the spreadsheet.
  function take(state, saved) {
    SM.state = state;
    var fresh = flat(state, state.choices && state.choices.forms);
    if (!SM.draft || !base) {
      SM.draft = { event: copy(state.event), rules: copy(state.rules), tables: copy(state.tables) };
      base = fresh;
      SM.loaded = state.loaded || '';
      return;
    }
    if (saved) Object.keys(saved).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(base, k)) base[k] = copy(saved[k].now); });
    var mine = flat(SM.draft, state.choices && state.choices.forms), draft = { event: copy(state.event), rules: copy(state.rules), tables: copy(state.tables) }, inStep = true;
    Object.keys(fresh).forEach(function (k) {
      var changed = Object.prototype.hasOwnProperty.call(base, k) && Object.prototype.hasOwnProperty.call(mine, k) && !same(base[k], mine[k]);
      if (changed && !same(mine[k], fresh[k])) {
        put(draft, k, mine[k]);
        if (!same(base[k], fresh[k])) inStep = false;
      } else base[k] = copy(fresh[k]);
    });
    Object.keys(base).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(fresh, k)) delete base[k]; });
    SM.draft = draft;
    if (inStep) SM.loaded = state.loaded || '';
  }
  // Forgets the person's unsaved changes: the next state is taken as it is.
  function forget() { SM.draft = null; base = null; SM.stale = false; clearTimeout(saveTimer); }

  function showStopped(lines, tone) {
    SM.notice = { tone: tone || 'bad', lines: lines };
    SM.render();
  }
  // The spreadsheet changed a setting this page was changing: nothing was saved. Says so, with a
  // Reload button, and stops saving until the page is reloaded.
  function showStale(text) {
    SM.stale = true;
    SM.saving = 'problem';
    clearTimeout(saveTimer);
    SM.notice = { tone: 'warn', lines: [text], actions: SM.ui.button('Reload', { kind: 'primary', size: 'small', action: 'reload' }) };
    SM.render();
  }
  // Shows what an answer says: problems and stopped at the top of the screen, a message as a toast.
  // Returns true when the action worked.
  SM.answered = function (answer, okText) {
    if (!answer) return false;
    if (answer.stale) { showStale(answer.stopped); return false; }
    if (answer.problems && answer.problems.length) { showStopped(answer.problems); return false; }
    if (answer.stopped) { showStopped([answer.stopped], answer.busy ? 'warn' : 'bad'); return false; }
    SM.notice = null;
    SM.render();
    if (okText !== false && (okText || answer.message)) SM.toast(okText || String(answer.message).split('\n')[0]);
    return true;
  };
  // What every action sends besides its own input: the person's changes and where they came from.
  function withChanges(input) { return Object.assign({ changes: SM.changes(), loaded: SM.loaded }, input || {}); }

  // Runs an action that changes the seating (sort, shuffle, check again, ...): waits for a save on
  // its way, sends any change with it (the script saves it first), marks the page busy, and draws
  // the answer.
  SM.run = function (action, input) {
    if (SM.busy) return Promise.resolve(null);
    clearTimeout(saveTimer);
    SM.busy = action;
    SM.render();
    return (saveInFlight || Promise.resolve()).then(function () {
      return SM.api(action, withChanges(input));
    }).then(function (answer) {
      SM.busy = '';
      if (answer && answer.stale) { showStale(answer.stopped); return answer; }
      if (SM.unsaved() && !SM.stale) saveSoon();
      SM.render();
      return answer;
    });
  };

  // Changes the draft, redraws, and saves a moment later.
  SM.edit = function (fn) {
    fn(SM.draft);
    SM.notice = SM.stale ? SM.notice : null;
    SM.render();
    saveSoon();
  };
  function saveSoon() {
    clearTimeout(saveTimer);
    if (SM.stale) return;
    saveTimer = setTimeout(save, 700);
  }
  function save() {
    if (SM.stale) return;
    if (saveInFlight || SM.busy) { saveSoon(); return; }
    if (!SM.unsaved()) { SM.saving = 'idle'; renderSaveStatus(); return; }
    SM.saving = 'saving';
    renderSaveStatus();
    saveInFlight = SM.api('saveSettings', withChanges()).then(function (answer) {
      saveInFlight = null;
      if (!answer) { SM.saving = 'problem'; renderSaveStatus(); return; }
      if (answer.stale) { showStale(answer.stopped); return; }
      if (answer.problems && answer.problems.length) { SM.saving = 'problem'; showStopped(answer.problems); return; }
      if (answer.stopped) { SM.saving = 'problem'; showStopped([answer.stopped], answer.busy ? 'warn' : 'bad'); if (answer.busy) saveSoon(); return; }
      SM.saving = 'saved';
      if (SM.unsaved()) saveSoon();
      SM.render();
    });
  }
  // Saves now if anything is waiting. Resolves when it is saved.
  SM.flush = function () {
    clearTimeout(saveTimer);
    return (saveInFlight || Promise.resolve()).then(function () { if (SM.unsaved() && !SM.stale) { save(); return saveInFlight; } });
  };

  // ---------- Drawing ----------

  function renderSaveStatus() {
    var el = $('save-status');
    if (!el) return;
    var text = { idle: '', saving: 'Saving…', saved: 'Saved', problem: 'Not saved' }[SM.saving] || '';
    // A move, keep or let go has no button of its own to say so: the top bar does.
    if (/^(move|keep|letGo|removeNotComing|seatWaiting|takeOff)$/.test(SM.busy)) text = SM.BUSY_WORDS[SM.busy];
    el.textContent = text;
    el.className = 'save-status' + (SM.saving === 'problem' && !SM.busy ? ' is-problem' : '');
  }

  function mealLabel() {
    var e = (SM.draft || SM.state).event;
    return '<span class="meal">' + esc(e.name || 'This meal') + '</span>' + (e.date ? '<span class="date">' + esc(niceDate(e.date)) + '</span>' : '');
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
      SM.ui.wordmark() + '<span class="divider" aria-hidden="true"></span>' +
      '<div class="switcher"><button type="button" class="switcher-button" id="meal-switcher" aria-haspopup="menu" aria-expanded="false" aria-controls="meal-menu" data-action="toggleMenu">' +
      mealLabel() + ICONS.chevron + '</button>' + switcherMenu() + '</div>' +
      '<span class="save-status" id="save-status" role="status" aria-live="polite"></span>' +
      '<span class="spacer"></span>' +
      (u.email ? '<span class="who"><span class="sr-only">Signed in as </span>' + esc(u.email) + '</span>' : '') +
      '</header>';
  }
  function renderSteps() {
    var list = steps();
    if (!list.some(function (v) { return v.name === SM.current; })) return '<nav class="steps" aria-label="Steps"><button type="button" class="step" data-action="go" data-view="' + esc(list.length ? list[0].name : 'setup') + '">← Back to ' + esc((SM.state.event || {}).name || 'the meal') + '</button></nav>';
    // "1 Set up · 2 People · 3 Seating · 4 Share": the number in the serif, in ink once the step
    // is finished. The current step has a crimson rule under it. A step whose flag says so gets a
    // small square after its name (Seating, while someone waits for a seat or to come off).
    return '<nav class="steps" role="tablist" aria-label="Steps">' + list.map(function (v, i) {
      var on = v.name === SM.current, done = v.done ? !!v.done(SM.state) : false, flag = v.flag ? v.flag(SM.state) : null;
      return (i ? '<span class="step-sep" aria-hidden="true">·</span>' : '') +
        '<button' + attrs({ type: 'button', class: 'step' + (done ? ' is-done' : ''), role: 'tab', 'aria-selected': on ? 'true' : 'false', 'data-action': 'go', 'data-view': v.name, id: 'step-' + v.name, tabindex: on ? 0 : -1 }) + '>' +
        '<span class="step-num">' + (i + 1) + '</span>' + esc(v.label) + (flag ? SM.ui.dot(flag.tone) + '<span class="sr-only"> (' + esc(flag.words) + ')</span>' : '') +
        (done ? '<span class="sr-only"> (done)</span>' : '') + '</button>';
    }).join('') + '</nav>';
  }
  // The phone layout: the meal's summary and the lists link, read-only.
  function renderPhone() {
    var s = SM.state, p = s.people, last = s.last, meal = s.meal || {};
    var body = '<h1>' + esc(s.event.name) + '</h1><p class="phone-date label">' + esc(niceDate(s.event.date, true)) + '</p>';
    if (p) body += '<div class="phone-part">' + figures([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null, [p.tablesSet, 'tables']], { small: true }) + '</div>';
    if (last) body += '<div class="phone-part row-gap">' + SM.ui.behindBadges(s) + SM.ui.checkResults(last.counts) + '</div>';
    if (meal.listsUrl) body += '<div class="phone-part">' + SM.ui.linkButton('Open the lists', meal.listsUrl, { kind: 'primary' }) + '</div>';
    body += '<p class="phone-part muted small">To change this meal, open the link on a laptop.</p>';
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
    var mark = '<div class="mark">' + SM.ui.wordmark() + '</div>';
    if (kind === 'access') {
      centerPage(mark + '<h1>Ask for access to Seated Meals</h1><p>' + esc(detail) + '</p>' +
        (email ? '<p class="muted small">You\'re signed in as ' + esc(email) + '. If that\'s the wrong account, open this link in a Chrome window or profile signed in to your Pomfret account only, or in an Incognito window.</p>' : ''));
    } else if (kind === 'accounts') {
      centerPage(mark + '<h1>Open this link with your Pomfret account only</h1>' +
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
    centerPage('<div class="mark">' + SM.ui.wordmark() + '</div><h1>The dashboard has its own link</h1>' +
      '<p>It works best in its own browser tab. Bookmark it there, so next time you can go straight to it.</p>' +
      '<div class="actions">' + SM.ui.linkButton('Open in a new tab', url, { kind: 'primary' }) + SM.ui.button('Use it here instead', { action: 'useHere' }) + '</div>');
  }
  function linkCard(url) {
    centerPage('<div class="mark">' + SM.ui.wordmark() + '</div><h1>The dashboard link</h1><p>Bookmark it, or send it to anyone who helps with seated meals. It only works for people who can edit this spreadsheet.</p>' +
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
    $('frame').innerHTML = '<header class="topbar">' + SM.ui.wordmark() + '<span class="divider"></span>' +
      '<div class="skeleton" style="width:180px;height:16px"></div></header><nav class="steps" aria-hidden="true">' +
      ['Set up', 'People', 'Seating', 'Share'].map(function () { return '<span class="step"><span class="skeleton" style="width:72px;height:12px"></span></span>'; }).join('') + '</nav>' +
      '<main class="view" aria-busy="true"><div class="view-head"><div class="skeleton" style="width:240px;height:40px"></div>' +
      '<p class="loading-words" role="status"><span class="spin" aria-hidden="true"></span>' + esc(SM.BUSY_WORDS.load) + '</p></div>' + SM.ui.skeleton('page') + '</main>';
  }
  function start() {
    forget();
    SM.notice = null;
    SM.saving = 'idle';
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
