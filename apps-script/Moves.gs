// Generated from core/moves.js by npm run bundle. Edit core/moves.js, then rebuild.
/*
 * Seated Meals: changes made by hand on the Seating screen.
 *
 * With no Sheets calls:
 *   - move() moves one person to another table in SM Seating (a faculty member's guests go with
 *     them) and marks them "Moved by hand", so Sort again can say how many were moved.
 *   - keep() marks a person as kept in place in SM Seating and gives the Locked seats row that
 *     keeps them at their table for this meal's next Sort. letGo() finds the rows to remove.
 *   - people() lists everyone in SM Seating for the page (find a person, a table's people).
 * Main.gs reads SM Seating and Locked seats, calls these, writes, and then checks again.
 */
var SMMoves = (function () {
  'use strict';

  var text = SMRead.text, norm = SMRead.norm;
  var MOVED = 'Moved by hand';
  var KEPT = 'Kept in place';

  // Where SM Seating's headers are, and the column of each, counted from 0.
  function layout(values) {
    if (!values || !values.length) throw new Error('There is no seating yet. Sort first.');
    var headerRow = -1;
    for (var i = 0; i < Math.min(values.length, 5) && headerRow < 0; i++) {
      var h = values[i].map(norm);
      if (h.indexOf('table') >= 0 && h.indexOf('name') >= 0) headerRow = i;
    }
    if (headerRow < 0) throw new Error('SM Seating has no header row with Table and Name. Sort again to rebuild it.');
    return { headerRow: headerRow, idx: SMRead.columnsOf('SM Seating', values, null, headerRow).idx };
  }
  function cell(row, i) { return i === undefined || i < 0 ? '' : text(row[i]); }

  // A person's key on the page: their email, or their name when there is none. Guests have their
  // host's email, so they are never picked by it.
  function keyOf(row, idx) {
    var email = cell(row, idx.Email);
    return norm(cell(row, idx.Kind)) === 'guest' ? '' : email ? email.toLowerCase() : 'name:' + SMRead.nameKey(cell(row, idx.Name));
  }
  function isGuest(row, idx) { return norm(cell(row, idx.Kind)) === 'guest'; }

  // Everyone in SM Seating, for the page: { key, name, kind, form, role, table, locked, moved, why },
  // and for a guest, host: their host's key (so the page can say a faculty member's guests come
  // off with them).
  function people(values) {
    if (!values || !values.length) return [];
    var L = layout(values), idx = L.idx, out = [];
    values.slice(L.headerRow + 1).forEach(function (row) {
      var name = cell(row, idx.Name);
      if (!name) return;
      var why = cell(row, idx.Why);
      var p = { key: keyOf(row, idx), name: name, kind: cell(row, idx.Kind) || 'Student', form: cell(row, idx.Form), role: SMRead.roleOf(cell(row, idx.Role)),
        table: cell(row, idx.Table), locked: /^y/i.test(cell(row, idx.Locked)), moved: why.indexOf(MOVED) === 0, why: why };
      if (isGuest(row, idx)) p.host = cell(row, idx.Email).toLowerCase();
      out.push(p);
    });
    return out;
  }

  // The data rows of one person (and, for faculty, their guests), counted from 0 in values.
  function rowsOf(values, L, key) {
    var idx = L.idx, at = [], email = '';
    for (var i = L.headerRow + 1; i < values.length; i++) {
      if (keyOf(values[i], idx) === key && key !== '') { at.push(i); email = cell(values[i], idx.Email).toLowerCase(); }
    }
    if (at.length && email && norm(cell(values[at[0]], idx.Kind)) === 'faculty') {
      for (var j = L.headerRow + 1; j < values.length; j++) if (isGuest(values[j], idx) && cell(values[j], idx.Email).toLowerCase() === email) at.push(j);
    }
    return at;
  }

  // SM Seating's data rows in table order. Within a table adults and guests keep their order, and
  // students go by name, so a moved person lands where Sort would have put them.
  function ordered(values, L) {
    var idx = L.idx, head = values.slice(0, L.headerRow + 1);
    var rows = values.slice(L.headerRow + 1).map(function (row, i) { return { row: row, i: i }; });
    function num(r) { var n = SMRead.wholeNumber(cell(r.row, idx.Table)); return isNaN(n) ? Infinity : n; }
    function student(r) { var k = norm(cell(r.row, idx.Kind)); return k !== 'faculty' && k !== 'guest' ? 1 : 0; }
    rows.sort(function (a, b) {
      return num(a) - num(b) || SMRead.sortText(cell(a.row, idx.Table), cell(b.row, idx.Table)) || student(a) - student(b) ||
        (student(a) ? SMRead.sortText(cell(a.row, idx.Name).toLowerCase(), cell(b.row, idx.Name).toLowerCase()) : 0) || a.i - b.i;
    });
    return head.concat(rows.map(function (r) { return r.row; }));
  }

  // How many people sit at each table in values.
  function counts(values, L) {
    var c = {};
    values.slice(L.headerRow + 1).forEach(function (row) { var t = cell(row, L.idx.Table); if (cell(row, L.idx.Name)) c[t] = (c[t] || 0) + 1; });
    return c;
  }

  // Moves a person to table `to` (a table set for this meal: tables are [{ num, inUse, seats }]).
  // o.why, when given, is what their Why becomes (an Undo puts the old one back); otherwise it
  // becomes "Moved by hand from table N". Returns { values, names, from, to, count, seats, over }.
  // Throws, with what to do, when the move can't be made.
  function move(values, key, to, tables, o) {
    o = o || {};
    var L = layout(values), idx = L.idx, at = rowsOf(values, L, key);
    if (!at.length) throw new Error('That person isn\'t in the seating any more. Reload the page.');
    var table = tables.filter(function (t) { return t.num === Number(to); })[0];
    if (!table || !table.inUse) throw new Error('Table ' + to + ' isn\'t set for this meal. Pick a table that is, or set it in Set up first.');
    var from = cell(values[at[0]], idx.Table);
    if (String(from) === String(table.num) && o.why === undefined) throw new Error(cell(values[at[0]], idx.Name) + ' already sits at table ' + table.num + '.');
    if (/^y/i.test(cell(values[at[0]], idx.Locked))) throw new Error(cell(values[at[0]], idx.Name) + ' is kept in place at table ' + from + '. Let them go first, then move them.');
    var copy = values.map(function (row) { return row.slice(); }), names = [];
    at.forEach(function (i) {
      copy[i][idx.Table] = table.num;
      if (idx.Why >= 0) copy[i][idx.Why] = o.why !== undefined ? o.why : isGuest(copy[i], idx) ? copy[i][idx.Why] : MOVED + ' from table ' + from;
      names.push(cell(copy[i], idx.Name));
    });
    var out = ordered(copy, L), n = counts(out, L)[String(table.num)] || 0;
    return { values: out, names: names, from: from, to: table.num, count: n, seats: table.seats, over: n > table.seats };
  }

  // Marks a person kept in place in SM Seating, and returns the Locked seats row that keeps them
  // there at this meal's next Sort: { values, item: { Email, Name, Table, Why, Meal }, name, table }.
  function keep(values, key, mealName) {
    var L = layout(values), idx = L.idx, at = rowsOf(values, L, key).filter(function (i) { return !isGuest(values[i], idx); });
    if (!at.length) throw new Error('That person isn\'t in the seating any more. Reload the page.');
    var row = values[at[0]], table = SMRead.wholeNumber(cell(row, idx.Table));
    if (isNaN(table)) throw new Error(cell(row, idx.Name) + ' has no table number, so they can\'t be kept in place.');
    // Kept already (a second click, or another window): nothing to add.
    if (idx.Locked >= 0 && /^y/i.test(cell(row, idx.Locked))) return { already: true, name: cell(row, idx.Name), table: table };
    var copy = values.map(function (r) { return r.slice(); });
    if (idx.Locked >= 0) copy[at[0]][idx.Locked] = 'Yes';
    // A person moved by hand keeps that note, so Sort again can still count them as moved.
    if (idx.Why >= 0 && cell(row, idx.Why).indexOf(MOVED) !== 0) copy[at[0]][idx.Why] = KEPT;
    return { values: copy, item: { Email: cell(row, idx.Email), Name: cell(row, idx.Name), Table: table, Why: KEPT + ' on the dashboard', Meal: text(mealName) }, name: cell(row, idx.Name), table: table };
  }

  // Lets a kept person go: the Locked seats rows (numbers, from 1) that hold them for this meal,
  // and SM Seating without their Locked mark. Returns { values, rows, name }.
  function letGo(values, key, lockValues, ev) {
    var L = layout(values), idx = L.idx, at = rowsOf(values, L, key).filter(function (i) { return !isGuest(values[i], idx); });
    if (!at.length) throw new Error('That person isn\'t in the seating any more. Reload the page.');
    var row = values[at[0]], email = cell(row, idx.Email).toLowerCase(), name = SMRead.nameKey(cell(row, idx.Name));
    var rows = SMRead.readLocks(lockValues, ev).filter(function (r) {
      return SMRead.forMeal(r, ev.name) && (email ? r.email.toLowerCase() === email : SMRead.nameKey(r.name) === name);
    }).map(function (r) { return r.row; });
    var copy = values.map(function (r) { return r.slice(); });
    if (idx.Locked >= 0) copy[at[0]][idx.Locked] = '';
    if (idx.Why >= 0 && cell(copy[at[0]], idx.Why) === KEPT) copy[at[0]][idx.Why] = '';
    return { values: copy, rows: rows, name: cell(row, idx.Name) };
  }

  // What Sort again would undo: how many people were moved by hand, and how many are kept in place
  // for this meal (Locked seats rows for it). Sort keeps the kept ones and redoes the rest.
  function handCounts(values, model) {
    var moved = 0;
    if (values && values.length) people(values).forEach(function (p) { if (p.moved) moved++; });
    return { moved: moved, kept: keptCount(model.locks) };
  }
  // Locked seats rows for this meal. A "Same tables as" meal's own locks (in memory) don't count.
  function keptCount(locks) { return locks.filter(function (L) { return !L.sameTables; }).length; }

  return { MOVED: MOVED, KEPT: KEPT, layout: layout, keyOf: keyOf, rowsOf: rowsOf, people: people, move: move, keep: keep, letGo: letGo, handCounts: handCounts, keptCount: keptCount };
}());
