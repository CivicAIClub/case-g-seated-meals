// Generated from core/meals.js by npm run bundle. Edit core/meals.js, then rebuild.
/*
 * Seated Meals: the meals of the year.
 *
 * The main spreadsheet keeps one program-owned tab, SM Meals, with one row per seated meal: its
 * name and date, its status (Planning, Lists made, Saved), whether it is the meal in progress
 * (the one in the Event tab), its lists file, when it was saved to the year, "Same tables as"
 * for lunch rotations, a snapshot of its settings (Event, Rules and Tables, as JSON), and the
 * faculty to seat at this meal even though they wrote they won't be there ("Seat anyway", by
 * email, from the People screen). A new meal starts with nobody in Seat anyway.
 *
 * This file has no Sheets calls. It reads SM Meals' values into meal objects and turns them back
 * into rows, takes and restores the settings snapshot, tells whether the seating changed since
 * the lists were made, and builds what the year view shows. Main.gs reads and writes the tab.
 */
var SMMeals = (function () {
  'use strict';

  var text = SMRead.text, norm = SMRead.norm;
  var TAB = 'SM Meals';
  var HEADERS = ['Meal', 'Date', 'Status', 'In progress', 'Lists file ID', 'Lists link', 'Lists made', 'Lists made by', 'Seating when lists made', 'Saved to year', 'Same tables as', 'Settings', 'Seat anyway'];
  var PLANNING = 'Planning', LISTS = 'Lists made', SAVED = 'Saved';
  var STATUSES = [PLANNING, LISTS, SAVED];
  // Rules that can't hold when everyone keeps last meal's table, so a "Same tables as" meal turns
  // them off for its own Sort and Check again (the Rules tab is not changed).
  var SAME_TABLE_RULES = ['tablemates', 'sameStudents', 'sameFaculty'];

  function two(n) { return (n < 10 ? '0' : '') + n; }
  // A time cell as "2026-12-09 14:05". Sheets can hand a typed time back as a Date.
  function timeText(v) {
    if (Object.prototype.toString.call(v) !== '[object Date]' || isNaN(v.getTime())) return text(v);
    return v.getFullYear() + '-' + two(v.getMonth() + 1) + '-' + two(v.getDate()) + ' ' + two(v.getHours()) + ':' + two(v.getMinutes());
  }
  function id(name, date) { return norm(name) + '|' + date; }
  function sameMeal(m, name, date) { return norm(m.name) === norm(name) && m.date === date; }
  // "Lunch rotation 1 · 2027-01-05", the way "Same tables as" is written in SM Meals.
  function label(name, date) { return text(name) + ' · ' + date; }
  function parseLabel(v) {
    var m = text(v).match(/^(.*\S)\s*·\s*(\d{4}-\d{2}-\d{2})$/);
    return m ? { name: m[1], date: m[2] } : null;
  }

  // ---------- SM Meals: rows to meals and back ----------

  // The meals in SM Meals, in the tab's order. Columns are found by their header, so a column
  // moved by hand still reads. Rows without a name are skipped.
  function read(values) {
    if (!values || values.length < 2) return [];
    var head = values[0].map(norm), at = {};
    HEADERS.forEach(function (h) { at[h] = head.indexOf(norm(h)); });
    function get(row, h) { return at[h] >= 0 ? row[at[h]] : ''; }
    var out = [];
    values.slice(1).forEach(function (row, i) {
      var name = text(get(row, 'Meal'));
      if (!name) return;
      var status = text(get(row, 'Status')), settings = null;
      try { settings = text(get(row, 'Settings')) ? JSON.parse(text(get(row, 'Settings'))) : null; } catch (e) { settings = null; }
      out.push({
        row: i + 2, name: name, date: SMRead.dateKey(get(row, 'Date')) || text(get(row, 'Date')),
        status: STATUSES.indexOf(status) >= 0 ? status : PLANNING, now: /^y/i.test(text(get(row, 'In progress'))),
        listsId: text(get(row, 'Lists file ID')), listsUrl: text(get(row, 'Lists link')), listsMade: timeText(get(row, 'Lists made')), listsBy: text(get(row, 'Lists made by')),
        seatingKey: text(get(row, 'Seating when lists made')), saved: timeText(get(row, 'Saved to year')),
        sameTables: parseLabel(get(row, 'Same tables as')), settings: settings,
        seatAnyway: text(get(row, 'Seat anyway')).split(/\s*,\s*/).filter(function (x) { return x !== ''; })
      });
    });
    return out;
  }

  // SM Meals' rows (with the header) for a list of meals, oldest date first.
  function rows(meals) {
    var list = meals.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return [HEADERS].concat(list.map(function (m) {
      return [m.name, m.date, m.status, m.now ? 'Yes' : '', m.listsId || '', m.listsUrl || '', m.listsMade || '', m.listsBy || '', m.seatingKey || '', m.saved || '',
        m.sameTables ? label(m.sameTables.name, m.sameTables.date) : '', m.settings ? JSON.stringify(m.settings) : '', (m.seatAnyway || []).join(', ')];
    }));
  }

  // The meal in progress: the row marked In progress (its name and date follow the Event tab, so
  // renaming the meal in Set up keeps its lists file), else the row for Event's name and date
  // that isn't saved yet, else a new Planning meal. Always a copy.
  function current(meals, ev) {
    var found = meals.filter(function (m) { return m.now; })[0] || meals.filter(function (m) { return sameMeal(m, ev.name, ev.date) && m.status !== SAVED; })[0] ||
      meals.filter(function (m) { return sameMeal(m, ev.name, ev.date); })[0];
    var m = found ? JSON.parse(JSON.stringify(found)) : { row: 0, name: ev.name, date: ev.date, status: PLANNING, listsId: '', listsUrl: '', listsMade: '', listsBy: '', seatingKey: '', saved: '', sameTables: null, settings: null, seatAnyway: [] };
    m.seatAnyway = m.seatAnyway || [];
    m.isNew = !found;
    m.was = found ? { name: found.name, date: found.date, row: found.row } : null;
    m.name = ev.name;
    m.date = ev.date;
    m.now = true;
    return m;
  }

  // The list with meal put in: it replaces the row it came from (or the row with its name and
  // date), and it is the only one In progress when it is.
  function put(meals, meal) {
    var out = [], placed = false;
    meals.forEach(function (m) {
      var isIt = meal.was ? m.row === meal.was.row : sameMeal(m, meal.name, meal.date);
      if (isIt && !placed) { out.push(meal); placed = true; return; }
      if (sameMeal(m, meal.name, meal.date)) return;   // never two rows for one meal
      var copy = JSON.parse(JSON.stringify(m));
      if (meal.now) copy.now = false;
      out.push(copy);
    });
    if (!placed) out.push(meal);
    return out;
  }

  // ---------- The settings snapshot ----------

  // What a meal's settings are, from the dashboard's state (SMPanel.state): the same shape the
  // page saves, so SMPanel.edits can put it back into Event, Rules and Tables. Forms for waiters
  // and assistants are null when every form can.
  function snapshot(state) {
    var e = state.event, all = state.choices.forms;
    function forms(list) { return !list || list.length === all.length ? null : list.slice(); }
    return {
      event: { name: e.name, date: e.date, sort: e.sort, togetherBy: e.togetherBy, seats: e.seats, adults: e.adults, waiters: e.waiters, assistants: e.assistants,
        waiterForms: forms(e.waiterForms), assistantForms: forms(e.assistantForms), seatNoAnswer: !!e.seatNoAnswer, seatChorus: !!e.seatChorus, familyOwnTable: !!e.familyOwnTable },
      rules: state.rules.map(function (r) { return { id: r.id, on: !!r.on, value: r.value }; }),
      tables: state.tables.map(function (t) { return { num: t.num, inUse: !!t.inUse }; })
    };
  }
  // A snapshot made ready for a new meal: its name and date, and only tables that exist now.
  // Festival Chorus faculty eat early only at Candlelight, so any other meal seats them, even
  // when it starts from Candlelight's settings (where they aren't seated).
  function restore(snap, name, date, tables) {
    var s = JSON.parse(JSON.stringify(snap));
    s.event.name = text(name);
    s.event.date = text(date);
    if (!isCandlelight(s.event.name)) s.event.seatChorus = true;
    if (tables) {
      var was = {};
      s.tables.forEach(function (t) { was[t.num] = t.inUse; });
      s.tables = tables.map(function (t) { return { num: t.num, inUse: was[t.num] === undefined ? !!t.inUse : was[t.num] }; });
    }
    return s;
  }
  function isCandlelight(name) { return /candle\s*light/i.test(String(name || '')); }
  // One line about a snapshot, for the year view: "Mixed forms · 46 tables · 10 seats".
  function describe(snap) {
    if (!snap || !snap.event) return '';
    var e = snap.event, set = (snap.tables || []).filter(function (t) { return t.inUse; }).length;
    return (e.sort === 'Together' ? 'Groups together by ' + String(e.togetherBy || '').toLowerCase() : 'Mixed forms') + ' · ' + SMRead.plural(set, 'table') + ' · ' + SMRead.plural(e.seats, 'seat') + ' at each';
  }

  // ---------- Did the seating change after the lists were made? ----------

  // A short fingerprint of SM Seating: who sits at which table, in which role. Hand moves, Sort
  // again and Shuffle all change it; the order of the rows doesn't.
  function fingerprint(seatingValues) {
    if (!seatingValues || !seatingValues.length) return '';
    var seating;
    try { seating = SMRead.readSeating(seatingValues); } catch (e) { return ''; }
    var lines = seating.map(function (r) { return [r.tableText, norm(r.email) || norm(r.name), norm(r.kind), SMRead.roleOf(r.role)].join('|'); }).sort();
    var h = 5381, all = lines.join('\n');
    for (var i = 0; i < all.length; i++) h = ((h << 5) + h + all.charCodeAt(i)) | 0;
    return 's' + (h >>> 0).toString(16) + '-' + lines.length;
  }

  // ---------- What the page shows ----------

  // The meals in history (Seating history and Waiter history) as { id: { name, date } }.
  function historyMeals(model) {
    var out = {};
    (model ? model.seatingHistory.concat(model.waiterHistory) : []).forEach(function (r) {
      if (!r.event || !r.date) return;
      var k = id(r.event, r.date);
      if (!out[k]) out[k] = { name: r.event, date: r.date };
    });
    return out;
  }

  // For the page: this meal (state.meal) and every meal for the switcher (state.meals).
  // inHistory is { id: true } for meals with rows in the history tabs, so a meal saved from the
  // menu (Save this event to history) also shows as saved. seatingKey is SM Seating's fingerprint
  // now; today is "2026-12-09".
  function view(meals, ev, o) {
    o = o || {};
    var inHistory = o.inHistory || {}, cur = current(meals, ev);
    var saved = cur.status === SAVED || !!inHistory[id(cur.name, cur.date)];
    var meal = {
      id: id(cur.name, cur.date), name: cur.name, date: cur.date, status: saved ? SAVED : cur.status, saved: saved, savedAt: cur.saved,
      listsMade: !!cur.listsId, listsUrl: cur.listsUrl, listsName: cur.listsId ? fileName(cur.name, cur.date) : '', listsAt: cur.listsMade, listsBy: cur.listsBy,
      stale: !!(cur.listsId && o.seatingKey && cur.seatingKey && o.seatingKey !== cur.seatingKey),
      sorted: !!o.seatingKey, early: !!(o.today && ev.date && o.today < ev.date), today: o.today || '',
      sameTables: cur.sameTables,
      // The rules Sort turns off for a same-tables meal, so Set up can say so.
      rulesOff: cur.sameTables ? SAME_TABLE_RULES.slice() : []
    };
    var list = meals.filter(function (m) { return !(m.now || sameMeal(m, cur.name, cur.date)); }).map(function (m) {
      return { id: id(m.name, m.date), name: m.name, date: m.date, status: m.status === SAVED || inHistory[id(m.name, m.date)] ? SAVED : m.status, listsUrl: m.listsUrl, hasSettings: !!m.settings };
    });
    Object.keys(inHistory).forEach(function (k) {
      var h = inHistory[k];
      if (h === true || k === meal.id || list.some(function (m) { return m.id === k; })) return;
      list.push({ id: k, name: h.name, date: h.date, status: SAVED, listsUrl: '', hasSettings: false });
    });
    list.push({ id: meal.id, name: meal.name, date: meal.date, status: meal.status, listsUrl: meal.listsUrl, current: true, hasSettings: true });
    list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    return { meal: meal, meals: list };
  }

  // The lists file's name: "Candlelight 2026 Seating". The year is added unless the name has one.
  function fileName(name, date) {
    var n = text(name) || 'Seated meal';
    return (/\b(19|20)\d{2}\b/.test(n) ? n : n + ' ' + String(date || '').slice(0, 4)).trim() + ' Seating';
  }

  // ---------- New meal ----------

  // What's wrong with a New meal request, in plain words. input: { name, date, from, sameTables }
  // where from and sameTables are meal ids from the page ('' for the usual defaults or none).
  function newMealProblems(input, meals, ev, inHistory) {
    var out = [], name = typeof input.name === 'string' ? text(input.name) : '', date = typeof input.date === 'string' ? text(input.date) : '';
    inHistory = inHistory || {};
    if (!name) out.push('Give the new meal a name.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !SMRead.dateKey(date)) out.push('Pick the new meal\'s date.');
    if (name && date && (inHistory[id(name, date)] || meals.some(function (m) { return sameMeal(m, name, date) && m.status === SAVED; }))) {
      out.push(name + ' on ' + date + ' is already saved to the year. Pick another name or date.');
    }
    if (name && date && sameMeal(ev, name, date)) out.push(name + ' on ' + date + ' is the meal in progress. Give the new meal its own name or date.');
    if (input.from && input.from !== id(ev.name, ev.date) && !meals.some(function (m) { return id(m.name, m.date) === input.from && m.settings; })) {
      out.push('The meal to copy settings from has no saved settings. Pick another, or the usual settings.');
    }
    if (input.sameTables && !inHistory[input.sameTables]) out.push('"Same tables as" needs a meal saved to the year. Save it first, or pick another.');
    return out;
  }
  // Finds a meal by the page's id, in SM Meals or in history. Returns { name, date } or null.
  function byId(key, meals, inHistory) {
    var m = meals.filter(function (x) { return id(x.name, x.date) === key; })[0];
    if (m) return m;
    var h = (inHistory || {})[key];
    return h && h !== true ? { name: h.name, date: h.date } : null;
  }

  // ---------- Same tables as an earlier meal ----------

  // Keeps everyone at their table from an earlier meal, for lunch rotations: each person who
  // sat at that meal and is coming now gets a lock to that table, in memory only (Locked seats
  // is not changed), and the rules against repeat tables are turned off for this meal. Waiters
  // are picked again by Sort as usual. A row in Locked seats still wins. Returns how many locks.
  // These locks say sameTables: true, so "kept in place" counts only the Locked seats rows.
  function applySameTables(model, from) {
    var past = model.seatingHistory.filter(function (r) { return norm(r.event) === norm(from.name) && r.date === from.date && !isNaN(r.table); });
    if (!past.length) return 0;
    var coming = {}, away = {}, locked = {};
    model.students.forEach(function (s) { coming[s.id] = true; });
    model.adults.forEach(function (a) { if (a.attending) coming[a.id] = true; });
    model.notAttending.forEach(function (n) { if (n.email) away[n.email.toLowerCase()] = true; });
    model.locks.forEach(function (L) { if (L.email) locked[L.email.toLowerCase()] = true; });
    var where = 'same tables as ' + from.name, added = 0;
    past.forEach(function (r) {
      if (!r.id || !coming[r.id] || away[r.id] || locked[r.id]) return;
      locked[r.id] = true;
      model.locks.push({ row: '(' + where + ')', email: r.email, name: r.name, table: String(r.table), why: 'Same table as ' + from.name, sameTables: true });
      added++;
    });
    model.rules.forEach(function (r) { if (SAME_TABLE_RULES.indexOf(r.id) >= 0) r.on = false; });
    model.sameTablesAs = from;
    return added;
  }

  // ---------- The year view ----------

  // Everything The year shows: the meals (from view()), waiter fairness by form this school
  // year, and where the data comes from. model is SMRead.readWorkbook, or null when Students
  // can't be read yet.
  function year(meals, ev, model, o) {
    var v = view(meals, ev, o), out = { meals: v.meals, waiters: null, sources: null };
    var settings = {};
    meals.forEach(function (m) { settings[id(m.name, m.date)] = m; });
    out.meals.forEach(function (m) {
      var row = settings[m.id];
      m.about = row && row.settings ? describe(row.settings) : '';
      // A lunch rotation keeps everyone's table, so how its tables are built doesn't apply.
      if (m.about && row.sameTables) m.about = 'Same tables as ' + row.sameTables.name + ' · ' + m.about.split(' · ').slice(1).join(' · ');
      m.savedAt = row ? row.saved : '';
      m.listsAt = row ? row.listsMade : '';
      m.listsBy = row ? row.listsBy : '';
      m.sameTables = row && row.sameTables ? row.sameTables : null;
    });
    if (!model) return out;

    // Waiting so far this school year (August 1 on), both roles, by form.
    var since = SMHistory.schoolYearStart(ev.date), count = {}, events = {};
    model.waiterHistory.forEach(function (r) {
      if (!r.id || !r.date || r.date < since || !SMRead.roleOf(r.role)) return;
      count[r.id] = (count[r.id] || 0) + 1;
      events[id(r.event, r.date)] = true;
    });
    var byForm = model.forms.map(function (f) {
      var list = model.students.filter(function (s) { return s.form === f; }), row = { form: f, students: list.length, never: 0, once: 0, more: 0 };
      list.forEach(function (s) { var n = count[s.id] || 0; if (!n) row.never++; else if (n === 1) row.once++; else row.more++; });
      return row;
    }).filter(function (r) { return r.students; });
    out.waiters = { since: since, meals: Object.keys(events).length, byForm: byForm };

    // Where the data comes from.
    var answered = model.adults.filter(function (a) { return a.answered; }), newest = NaN;
    answered.forEach(function (a) { if (!isNaN(a.answer.time) && !(a.answer.time <= newest)) newest = a.answer.time; });
    var newestDay = '';
    if (!isNaN(newest)) { var d = new Date(newest); newestDay = d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
    var inHistory = historyMeals(model);
    out.sources = {
      students: { tab: 'Students', count: model.students.length, season: model.season.label, setAside: model.season.setAside || 0 },
      faculty: { tab: 'Faculty', count: answered.length, newest: newestDay },
      facultyList: { tab: 'Faculty list', count: model.adults.filter(function (a) { return a.onList; }).length, has: !!model.hasFacultyList },
      history: { tab: 'Seating history', meals: Object.keys(inHistory).length }
    };
    return out;
  }

  return {
    TAB: TAB, HEADERS: HEADERS, PLANNING: PLANNING, LISTS: LISTS, SAVED: SAVED, SAME_TABLE_RULES: SAME_TABLE_RULES,
    id: id, read: read, rows: rows, current: current, put: put, snapshot: snapshot, restore: restore, isCandlelight: isCandlelight, describe: describe, fingerprint: fingerprint,
    historyMeals: historyMeals, view: view, fileName: fileName, newMealProblems: newMealProblems, byId: byId, applySameTables: applySameTables, year: year
  };
}());
