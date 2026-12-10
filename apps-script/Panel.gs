// Generated from core/panel.js by npm run bundle. Edit core/panel.js, then rebuild.
/*
 * Seated Meals: the dashboard's settings.
 *
 * The dashboard is one page that shows the choices for a dinner (how tables are built, which
 * rules are on and in what order, which tables are set) and the result of the last Sort. This
 * file is the part of it with no Sheets calls: state() reads the tabs into one plain object for
 * the page to draw, and edits() turns what a person picked on the page into the cells to change
 * in the Event, Rules and Tables tabs. Main.gs does the reading and the writing.
 *
 * The page and the tabs always agree, because the page is drawn from the tabs and saves into the
 * tabs. Someone who would rather type into Event and Rules still can.
 */
var SMPanel = (function () {
  'use strict';

  var text = SMRead.text, norm = SMRead.norm, wholeNumber = SMRead.wholeNumber;

  // What Together can group by: the label shown, and the Students column it needs.
  var TOGETHER = [['Advisory', 'Advisory'], ['Sport', 'Sport'], ['Form', 'Form'], ['Boarding or day', 'Boarding or day'], ['Gender', 'Gender'], ['Dorm', 'Dorm']];
  // Rules that only one of the two sorts uses, and rules that need a Students column.
  var ONLY_FOR = { forms: 'Mixed', perForm: 'Mixed', neighbors: 'Together' };
  var NEEDS_COLUMN = { gender: 'Gender', boarding: 'Boarding or day' };
  var HAS_VALUE = { forms: true, perForm: true };
  var TABS = ['Event', 'Rules', 'Tables'];

  function ruleDefault(id) { return SMRead.RULE_DEFAULTS.filter(function (d) { return d.id === id; })[0]; }
  function eventNote(key) { var d = SMRead.EVENT_DEFAULTS.filter(function (e) { return e[0] === key; })[0]; return d ? d[2] : ''; }
  function yesNo(v) { return v ? 'Yes' : 'No'; }

  // ---------- Reading: the tabs as one object for the page ----------

  // A run log time as "2026-12-08 13:25". Sheets hands back a typed time as a Date.
  function timeText(v) {
    if (Object.prototype.toString.call(v) !== '[object Date]' || isNaN(v.getTime())) return text(v);
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return v.getFullYear() + '-' + two(v.getMonth() + 1) + '-' + two(v.getDate()) + ' ' + two(v.getHours()) + ':' + two(v.getMinutes());
  }

  // The last Sort or Check again, read back from the SM tabs, or null before the first Sort.
  function lastResult(tabs) {
    var seatingValues = tabs['SM Seating'], checkValues = tabs['SM Check'];
    if (!seatingValues || !seatingValues.length) return null;
    var seating;
    try { seating = SMRead.readSeating(seatingValues); } catch (e) { return null; }
    var last = { seated: { students: 0, faculty: 0, guests: 0 }, tables: {}, check: [], counts: { pass: 0, warning: 0, fail: 0, notChecked: 0 }, needs: { count: 0, first: [] }, run: null };
    seating.forEach(function (r) {
      var kind = norm(r.kind) === 'faculty' ? 'faculty' : norm(r.kind) === 'guest' ? 'guests' : 'students';
      last.seated[kind]++;
      var key = isNaN(r.table) ? r.tableText : String(r.table);
      var t = last.tables[key] || (last.tables[key] = { students: 0, faculty: 0, guests: 0, people: [] });
      t[kind]++;
      t.people.push([r.name, kind === 'faculty' ? 'Faculty' : kind === 'guests' ? 'Guest' : r.form, r.role]);
    });
    (checkValues || []).slice(1).forEach(function (row) {
      var rule = text(row[0]), result = text(row[1]);
      if (!rule) return;
      last.check.push({ rule: rule, result: result, details: text(row[2]) });
      var n = norm(result);
      if (n === 'pass') last.counts.pass++; else if (n === 'warning') last.counts.warning++; else if (n === 'fail') last.counts.fail++; else last.counts.notChecked++;
    });
    (tabs['SM Needs you'] || []).slice(1).forEach(function (row) {
      if (!text(row[0]) && !text(row[1])) return;
      last.needs.count++;
      if (last.needs.first.length < 5) last.needs.first.push([text(row[0]), text(row[1]), text(row[3])]);
    });
    var log = (tabs['SM Run log'] || []).filter(function (row) { return text(row[0]) !== ''; });
    if (log.length > 1) last.run = { time: timeText(log[log.length - 1][0]), who: text(log[log.length - 1][1]) };
    return last;
  }

  // The forms, seniors first, from Students (or the usual four when Students can't be read yet).
  // Only the student list is read here, not the whole workbook, so a save stays quick.
  function formsFrom(tabs) {
    try { return SMRead.readStudents(tabs['Students'], SMRead.readEvent(tabs['Event'] || SMRead.setupDefaults()['Event']), []).forms.slice(); } catch (e) { return SMRead.FORM_ORDER.slice(); }
  }

  // The page's settings as the tabs have them now: { ev, event, choices, rules, tables }. model
  // is SMRead.readWorkbook's answer when there is one (it says which Students columns exist and
  // the forms). With none, forms is the list to use (formsFrom when not given), and every
  // Together choice is offered.
  function settings(tabs, model, forms) {
    var defaults = SMRead.setupDefaults();
    var ev = SMRead.readEvent(tabs['Event'] || defaults['Event']);
    var rules = SMRead.readRules(tabs['Rules'] || defaults['Rules'], ev);
    var tables = SMRead.readTables(tabs['Tables'] || defaults['Tables'], ev), columns = {};
    forms = model ? model.forms.slice() : (forms || formsFrom(tabs)).slice();
    if (model) {
      var idx = SMRead.columnsOf('Students', tabs['Students'], model.event).idx;
      TOGETHER.forEach(function (t) { columns[t[1]] = idx[t[1]] >= 0; });
    }
    function formChoice(list) {
      if (!list) return null;
      return forms.filter(function (f) { return list.indexOf(norm(f)) >= 0; });
    }
    var together = TOGETHER.filter(function (t) { return !model || columns[t[1]]; }).map(function (t) { return t[0]; });
    var chosen = TOGETHER.filter(function (t) { return norm(t[0]) === norm(ev.togetherBy) || (norm(ev.togetherBy) === 'boarding' && t[0] === 'Boarding or day'); })[0];
    var togetherBy = chosen ? chosen[0] : ev.togetherBy;
    if (together.indexOf(togetherBy) < 0) together.push(togetherBy);
    return {
      ev: ev,
      event: {
        name: ev.name, date: ev.date, sort: ev.sort, togetherBy: togetherBy,
        seats: ev.seatsPerTable, adults: ev.adultsPerTable, waiters: ev.waitersPerTable, assistants: ev.assistantsPerTable,
        waiterForms: formChoice(ev.waiterForms), assistantForms: formChoice(ev.assistantForms),
        seatNoAnswer: ev.facultyNoAnswer === 'Seat', seatChorus: ev.chorus === 'Seat', familyOwnTable: ev.familyOwnTable, seed: ev.seed
      },
      choices: { together: together, forms: forms, ruleOrder: SMRead.RULE_DEFAULTS.map(function (d) { return d.id; }) },
      rules: rules.map(function (r) {
        var need = NEEDS_COLUMN[r.id];
        return { id: r.id, text: ruleDefault(r.id).text, on: r.on, value: r.value, hasValue: !!HAS_VALUE[r.id], onlyFor: ONLY_FOR[r.id] || '',
          needs: need || '', missing: !!(need && model && !columns[need]) };
      }),
      tables: tables.map(function (t) { return { num: t.num, row: t.row, inUse: t.inUse, seats: t.seats }; })
    };
  }

  // Everything the dashboard shows. Never throws for a problem a person can fix: the settings are
  // still returned, and the problem is listed in problems so the page can say what to do.
  // o.model() and o.coming() give the model and who's coming (SMSeat.prepare) when the caller has
  // them already (Main.gs builds them once per run); without o, they are worked out here.
  function state(tabs, o) {
    o = o || {};
    var problems = [], model = null, people = null, stopped = null;
    try {
      model = o.model ? o.model() : SMRead.readWorkbook(tabs);
      var ctx = o.coming ? o.coming() : SMSeat.prepare(model), guests = 0, seats = 0, byForm = {};
      ctx.units.forEach(function (u) { guests += u.guests.length; });
      ctx.tables.forEach(function (t) { seats += t.seats; });
      model.forms.forEach(function (f) { byForm[f] = 0; });
      ctx.students.forEach(function (s) { byForm[s.form] = (byForm[s.form] || 0) + 1; });
      people = {
        students: ctx.students.length, faculty: ctx.adults.length, guests: guests, total: ctx.students.length + ctx.adults.length + guests,
        byForm: byForm, tablesSet: ctx.tables.length, seats: seats, season: model.season.label,
        notAttending: model.notAttending.length, locked: SMMoves.keptCount(model.locks),
        chorus: model.adults.filter(function (a) { return a.chorus; }).length
      };
      model.warnings.forEach(function (w) { problems.push(w); });
    } catch (e) {
      stopped = e && e.message ? e.message : String(e);
    }
    // Before the first Sort works out, the forms are the usual four (Students may be what stopped it).
    var s = settings(tabs, model, SMRead.FORM_ORDER);
    if (stopped !== null) {
      problems = s.ev.warnings.slice();
      problems.push(stopped);
    }
    return {
      event: s.event, choices: s.choices, rules: s.rules, tables: s.tables,
      people: people, problems: problems, last: lastResult(tabs)
    };
  }

  // Who is signed in, for the page's top bar: the email and two letters from it ("avery.testwood"
  // is AT). Google doesn't give the web app a name, only the email. Blank when Google doesn't say.
  function user(email) {
    var e = text(email), local = e.split('@')[0], words = local.split(/[._\-+]+/).filter(function (w) { return /[a-z]/i.test(w); });
    var initials = words.length > 1 ? words[0].charAt(0) + words[words.length - 1].charAt(0) : local.replace(/[^a-z]/ig, '').slice(0, 2);
    return { email: e, initials: initials.toUpperCase() };
  }

  // ---------- Writing: what a person picked, as cells to change ----------

  // Checks what the page sent. Returns a list of problems in plain words (empty when it is fine).
  function problemsWith(input) {
    var out = [], e = (input && input.event) || {};
    function whole(v, min, label) {
      if (typeof v !== 'number' || isNaN(v) || Math.floor(v) !== v || v < min) out.push(label + ' has to be a whole number of at least ' + min + '.');
    }
    if (!input || !input.event || !Array.isArray(input.rules) || !Array.isArray(input.tables)) return ['The dashboard sent nothing to save. Close it and open it again.'];
    if (text(e.name) === '') out.push('Give the dinner a name.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text(e.date)) || !SMRead.dateKey(text(e.date))) out.push('Pick the dinner\'s date.');
    if (e.sort !== 'Mixed' && e.sort !== 'Together') out.push('Pick how tables are built: mixed, or groups together.');
    if (e.sort === 'Together' && text(e.togetherBy) === '') out.push('Pick what to keep together.');
    whole(e.seats, 1, 'Seats per table');
    whole(e.adults, 0, 'Faculty per table');
    whole(e.waiters, 0, 'Waiters per table');
    whole(e.assistants, 0, 'Assistants per table');
    // Forms for waiters or assistants: null (every form) or a list of form names.
    function formList(list, who) {
      if (list === null || list === undefined) return true;
      if (Array.isArray(list) && list.every(function (f) { return typeof f === 'string'; })) return true;
      out.push('Pick the forms ' + who + ' come from again.');
      return false;
    }
    if (formList(e.waiterForms, 'waiters') && e.waiters > 0 && e.waiterForms && !e.waiterForms.length) out.push('Pick at least one form for waiters, or set waiters per table to 0.');
    if (formList(e.assistantForms, 'assistants') && e.assistants > 0 && e.assistantForms && !e.assistantForms.length) out.push('Pick at least one form for assistants, or set assistants per table to 0.');
    var seen = {};
    input.rules.forEach(function (r) {
      if (!r || !ruleDefault(r.id) || seen[r.id]) { out.push('The rules list has a rule the tool doesn\'t know, or one twice. Close the dashboard and open it again.'); return; }
      seen[r.id] = true;
      if (HAS_VALUE[r.id]) whole(r.value, 1, '"' + ruleDefault(r.id).text + '"');
    });
    if (!input.tables.some(function (t) { return t && t.inUse; })) out.push('Set at least one table for this dinner.');
    return out;
  }

  // The cells to change so the tabs say what the page says. Only cells whose meaning changes are
  // listed, so notes, extra rows and anything typed by hand stay as they are. Returns
  // { problems: [...] } and, when there are none, { tabs: { Event: { cells, append }, ... } }
  // where a cell is { row, col, value } (both counted from 1) and append is whole rows to add.
  function edits(tabs, input) {
    var problems = problemsWith(input);
    TABS.forEach(function (name) { if (!tabs[name] || !tabs[name].length) problems.push('There is no ' + name + ' tab. Run any Seated Meals menu item once to create it.'); });
    if (problems.length) return { problems: problems };

    var out = { Event: { cells: [], append: [] }, Rules: { cells: [], append: [] }, Tables: { cells: [], append: [] } };
    var ev = SMRead.readEvent(tabs['Event']), e = input.event;

    // Event: one row per setting, found by its key.
    var ec = SMRead.columnsOf('Event', tabs['Event'], null), rowOf = {};
    SMRead.dataRows(tabs['Event']).forEach(function (r) { var k = norm(r.cells[ec.idx.Key]); if (k && !rowOf[k]) rowOf[k] = r; });
    // A whole row to add, with each value under its header.
    function newRow(headers, byColumn, note) {
      var row = headers.map(function () { return ''; }), noteAt = headers.map(norm).indexOf('note');
      Object.keys(byColumn).forEach(function (i) { if (+i >= 0) row[+i] = byColumn[i]; });
      if (noteAt >= 0) row[noteAt] = note;
      return row;
    }
    // True when Event has a readable row for this setting. A value that was missing or unreadable
    // (so the default was used) is written again even if it matches what the page says.
    function rowHas(key) {
      return !!rowOf[norm(key)] && !ev.warnings.some(function (w) { return w.indexOf('Event "' + key + '"') === 0; });
    }
    function setEvent(key, value, same) {
      var r = rowOf[norm(key)], cells = {};
      if (!r) {
        cells[ec.idx.Key] = key; cells[ec.idx.Value] = value;
        out.Event.append.push(newRow(ec.headers, cells, eventNote(key)));
      } else if (!same) out.Event.cells.push({ row: r.row, col: ec.idx.Value + 1, value: value });
    }
    // Forms for waiters or assistants: null means every form, written as All. An empty list is
    // only allowed when none are picked per table, so it is written as All too.
    function formsText(list) { return !list || !list.length ? 'All' : list.join(', '); }
    function sameForms(now, list) {
      return (now ? now.slice().sort().join(',') : null) === (list && list.length ? list.map(norm).sort().join(',') : null);
    }
    setEvent('Event name', text(e.name), ev.name === text(e.name) && rowHas('Event name'));
    setEvent('Date', text(e.date), ev.date === text(e.date) && rowHas('Date'));
    setEvent('Sort', e.sort, ev.sort === e.sort && rowHas('Sort'));
    setEvent('Together by', text(e.togetherBy) || 'Advisory', norm(ev.togetherBy) === norm(text(e.togetherBy) || 'Advisory'));
    setEvent('Seats per table', e.seats, ev.seatsPerTable === e.seats && rowHas('Seats per table'));
    setEvent('Adults per table', e.adults, ev.adultsPerTable === e.adults && rowHas('Adults per table'));
    setEvent('Waiters per table', e.waiters, ev.waitersPerTable === e.waiters && rowHas('Waiters per table'));
    setEvent('Assistants per table', e.assistants, ev.assistantsPerTable === e.assistants && rowHas('Assistants per table'));
    setEvent('Waiter forms', formsText(e.waiterForms), sameForms(ev.waiterForms, e.waiterForms));
    setEvent('Assistant forms', formsText(e.assistantForms), sameForms(ev.assistantForms, e.assistantForms));
    setEvent("Faculty who didn't answer", e.seatNoAnswer ? 'Seat' : "Don't seat", (ev.facultyNoAnswer === 'Seat') === !!e.seatNoAnswer && rowHas("Faculty who didn't answer"));
    setEvent('Festival Chorus', e.seatChorus ? 'Seat' : "Don't seat", (ev.chorus === 'Seat') === !!e.seatChorus && rowHas('Festival Chorus'));
    setEvent('Faculty bringing family', e.familyOwnTable ? 'Own table' : 'Shared', ev.familyOwnTable === !!e.familyOwnTable && rowHas('Faculty bringing family'));

    // Rules: rank is the order on the page.
    var rc = SMRead.columnsOf('Rules', tabs['Rules'], ev), ruleRow = {}, now = {};
    SMRead.dataRows(tabs['Rules']).forEach(function (r) { var id = SMRead.ruleId(text(r.cells[rc.idx.Rule])); if (id && !ruleRow[id]) ruleRow[id] = r; });
    SMRead.readRules(tabs['Rules'], ev).forEach(function (r) { now[r.id] = r; });
    input.rules.forEach(function (r, i) {
      var row = ruleRow[r.id], def = ruleDefault(r.id), rank = i + 1, value = HAS_VALUE[r.id] ? r.value : def.value;
      if (!row) {
        var cells = {};
        cells[rc.idx.Rank] = rank; cells[rc.idx.Rule] = def.text; cells[rc.idx.On] = yesNo(r.on); cells[rc.idx.Value] = value;
        out.Rules.append.push(newRow(rc.headers, cells, def.note));
        return;
      }
      if (wholeNumber(text(row.cells[rc.idx.Rank])) !== rank) out.Rules.cells.push({ row: row.row, col: rc.idx.Rank + 1, value: rank });
      if (now[r.id].on !== !!r.on) out.Rules.cells.push({ row: row.row, col: rc.idx.On + 1, value: yesNo(r.on) });
      if (HAS_VALUE[r.id] && rc.idx.Value >= 0 && wholeNumber(text(row.cells[rc.idx.Value])) !== value) out.Rules.cells.push({ row: row.row, col: rc.idx.Value + 1, value: value });
    });

    // Tables: which are set for this dinner.
    var tc = SMRead.columnsOf('Tables', tabs['Tables'], ev), tableRow = {}, tableNow = {};
    SMRead.dataRows(tabs['Tables']).forEach(function (r) { var n = wholeNumber(text(r.cells[tc.idx.Table])); if (!isNaN(n) && !tableRow[n]) tableRow[n] = r; });
    SMRead.readTables(tabs['Tables'], ev).forEach(function (t) { tableNow[t.num] = t; });
    input.tables.forEach(function (t) {
      var row = tableRow[t.num];
      if (!row) return;
      if (tableNow[t.num].inUse !== !!t.inUse) out.Tables.cells.push({ row: row.row, col: tc.idx['In use'] + 1, value: yesNo(t.inUse) });
    });
    return { problems: [], tabs: out };
  }

  // How many cells and rows a set of edits changes, for the "Saved" line.
  function editCount(e) {
    var n = 0;
    TABS.forEach(function (name) { n += e.tabs[name].cells.length + e.tabs[name].append.length; });
    return n;
  }

  // ---------- Only what the person changed (Dec 10) ----------
  //
  // The page used to send every setting with every click, so a page opened before someone changed
  // a setting in the spreadsheet put the old value back. Now it sends only what the person changed
  // on the page, as { key: { was, now } }, plus the fingerprint of Event, Rules and Tables it was
  // drawn from (state.loaded). Keys are flat: event.<name>, rule.<id>.on, rule.<id>.value,
  // rules.order (the rule ids, most important first) and table.<number>. The page has its own copy
  // of flat() in app.js; tests/settings.test.cjs checks the two agree.

  var EVENT_KEYS = ['name', 'date', 'sort', 'togetherBy', 'seats', 'adults', 'waiters', 'assistants', 'waiterForms', 'assistantForms', 'seatNoAnswer', 'seatChorus', 'familyOwnTable'];

  // A short fingerprint of the Event, Rules and Tables tabs: any change to them changes it.
  function fingerprint(tabs) {
    var all = JSON.stringify([tabs['Event'] || null, tabs['Rules'] || null, tabs['Tables'] || null]), h = 5381;
    for (var i = 0; i < all.length; i++) h = ((h << 5) + h + all.charCodeAt(i)) | 0;
    return 'f' + (h >>> 0).toString(16) + '-' + all.length;
  }

  // The settings ({ event, rules, tables }, as state() has them) as flat keys.
  function flat(s) {
    var out = {};
    EVENT_KEYS.forEach(function (k) { out['event.' + k] = s.event[k] === undefined ? null : s.event[k]; });
    s.rules.forEach(function (r) { out['rule.' + r.id + '.on'] = !!r.on; out['rule.' + r.id + '.value'] = r.value === undefined ? null : r.value; });
    out['rules.order'] = s.rules.map(function (r) { return r.id; });
    s.tables.forEach(function (t) { out['table.' + t.num] = !!t.inUse; });
    return out;
  }
  // What changed between two settings: { key: { was, now } } (what the page sends).
  function changes(before, after) {
    var a = flat(before), b = flat(after), out = {};
    Object.keys(b).forEach(function (k) { if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = { was: a[k] === undefined ? null : a[k], now: b[k] }; });
    return out;
  }
  // One setting's value, made comparable: a list of forms is a set, and every form is the same as
  // All (null).
  function comparable(key, v, forms) {
    if (v === undefined) v = null;
    if (/Forms$/.test(key) && Array.isArray(v)) {
      var list = v.map(norm).sort();
      return forms.every(function (f) { return list.indexOf(norm(f)) >= 0; }) ? null : list;
    }
    return v;
  }
  function sameValue(key, a, b, forms) { return JSON.stringify(comparable(key, a, forms)) === JSON.stringify(comparable(key, b, forms)); }

  // Puts the page's changes on the settings as the tabs have them now. When the tabs changed since
  // the page was drawn (loaded is not today's fingerprint), a change whose "was" is not what the
  // tab says now is a conflict: someone changed that setting in the spreadsheet or another window.
  // (Unless the tab already says what the person wants: then there is nothing to fight over.)
  // Returns { problems, conflicts: [keys], settings } where settings is the whole set to save
  // (SMPanel.edits' input). Settings the page didn't change keep the tabs' values.
  function merge(tabs, sent, loaded) {
    var current = settings(tabs), forms = current.choices.forms, now = flat(current), conflicts = [], problems = [];
    var check = loaded !== fingerprint(tabs);
    if (!sent || typeof sent !== 'object' || Array.isArray(sent)) return { problems: ['The dashboard sent something the script couldn\'t read. Reload the page.'], conflicts: [] };
    Object.keys(sent).forEach(function (k) {
      var c = sent[k];
      if (!/^(event\.\w+|rule\.\w+\.(on|value)|rules\.order|table\.\d+)$/.test(k) || !c || typeof c !== 'object') {
        if (problems.length === 0) problems.push('The dashboard sent a setting the script doesn\'t know. Reload the page.');
        return;
      }
      // A key the tabs don't have (a table taken off the Tables tab, say) changed in the spreadsheet.
      if (!Object.prototype.hasOwnProperty.call(now, k)) { conflicts.push(k); return; }
      if (check && !sameValue(k, c.was, now[k], forms) && !sameValue(k, c.now, now[k], forms)) { conflicts.push(k); return; }
      now[k] = c.now === undefined ? null : c.now;
    });
    if (problems.length || conflicts.length) return { problems: problems, conflicts: conflicts };

    // Back to { event, rules, tables }. Forms that name every form are saved as All.
    var event = {};
    EVENT_KEYS.forEach(function (k) { event[k] = now['event.' + k]; });
    ['waiterForms', 'assistantForms'].forEach(function (k) { if (Array.isArray(event[k]) && comparable(k, event[k], forms) === null) event[k] = null; });
    var order = now['rules.order'], ids = current.rules.map(function (r) { return r.id; });
    if (!Array.isArray(order) || order.length !== ids.length || ids.some(function (id) { return order.indexOf(id) < 0; })) {
      return { problems: ['The rules list has a rule the tool doesn\'t know, or one twice. Close the dashboard and open it again.'], conflicts: [] };
    }
    var rules = order.map(function (id) { return { id: id, on: !!now['rule.' + id + '.on'], value: now['rule.' + id + '.value'] }; });
    var tables = current.tables.map(function (t) { return { num: t.num, inUse: !!now['table.' + t.num] }; });
    return { problems: [], conflicts: [], settings: { event: event, rules: rules, tables: tables } };
  }

  return { TABS: TABS, state: state, settings: settings, formsFrom: formsFrom, edits: edits, editCount: editCount, lastResult: lastResult, problemsWith: problemsWith, user: user,
    EVENT_KEYS: EVENT_KEYS, fingerprint: fingerprint, flat: flat, changes: changes, merge: merge };
}());
