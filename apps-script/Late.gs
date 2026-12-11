// Generated from core/late.js by npm run bundle. Edit core/late.js, then rebuild.
/*
 * Seated Meals: someone answered late, or can't come after all (Dec 11).
 *
 * After a Sort, answers keep coming: a faculty member answers the form, a student is added to
 * Students, someone goes on Not coming. Sort again would move everyone, so these seat one person,
 * or take one off, and nobody else moves. With no Sheets calls:
 *   - behind() compares who is coming (SMSeat.prepare's answer) with SM Seating: who is coming
 *     but has no seat, and who is seated but isn't coming. The page and SM Needs you show both.
 *   - seat() seats people who are coming and have no seat, at a table the tool picks or at the
 *     table Mr. Gibbs picks. Their rows go at the bottom of SM Seating, so every row already there
 *     stays exactly as it was, at the same row number.
 *   - takeOff() takes people off SM Seating (a faculty member with their guests). When a waiter or
 *     assistant comes off, the student at that table whom Sort's fairness picks takes over.
 * Main.gs reads the tabs, calls these, writes SM Seating (and Not attending) and checks again.
 *
 * This file loads before moves.js (see scripts/build-apps-script.cjs), so it uses SMMoves only
 * inside its functions.
 */
var SMLate = (function () {
  'use strict';

  var text = SMRead.text, norm = SMRead.norm, plural = SMRead.plural;
  var LATE = 'Seated late';

  function cell(row, i) { return i === undefined || i < 0 ? '' : text(row[i]); }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  // "Avery Testwood", "Avery Testwood and Sage Testwood", "A, B and C".
  function and(list) { return list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list.join(''); }
  // The first five of a list, then "and 3 more".
  function firstFive(list) { return list.length > 5 ? list.slice(0, 5).join(', ') + ' and ' + (list.length - 5) + ' more' : and(list); }
  // True when key a comes before key b: the first place they differ decides.
  function less(a, b) {
    for (var i = 0; i < a.length; i++) { if (a[i] < b[i]) return true; if (a[i] > b[i]) return false; }
    return false;
  }
  function sum(list) { var n = 0; list.forEach(function (x) { n += x.people; }); return n; }
  // map[key] when map has its own key, else null. An id from the page can be any text, and
  // "constructor" or "toString" would otherwise find the object's built-in functions.
  function own(map, key) { return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null; }

  // ---------- Who is behind ----------

  // SM Seating's rows, each with the person it is when they are coming (the way SMSeat.check
  // finds them: faculty and students by email, a student with no email by name, guests by their
  // host's email). Returns { L (SMMoves.layout), rows: [{ i (place in values), key, name, kind,
  // form, role, email, tableText, table, person, host }] }.
  function read(ctx, values) {
    var L = SMMoves.layout(values), idx = L.idx, rows = [];
    var noEmail = ctx.students.filter(function (s) { return !s.email; });
    for (var i = L.headerRow + 1; i < values.length; i++) {
      var row = values[i], name = cell(row, idx.Name);
      if (!name) continue;
      var kind = norm(cell(row, idx.Kind)), email = norm(cell(row, idx.Email)), tableText = cell(row, idx.Table);
      var r = { i: i, key: SMMoves.keyOf(row, idx), name: name, kind: kind === 'guest' ? 'Guest' : kind === 'faculty' ? 'Faculty' : 'Student', form: cell(row, idx.Form),
        role: SMRead.roleOf(cell(row, idx.Role)), email: email, tableText: tableText, table: SMRead.wholeNumber(tableText), person: null, host: null };
      if (r.kind === 'Guest') r.host = own(ctx.adultById, email);
      else if (r.kind === 'Faculty') r.person = own(ctx.adultById, email);
      else if (email) r.person = own(ctx.studentById, email);
      else r.person = noEmail.filter(function (s) { return SMRead.nameKey(s.name) === SMRead.nameKey(name); })[0] || null;
      rows.push(r);
    }
    return { L: L, rows: rows };
  }

  // How a group of guests is named: "Guest of Avery Testwood", "Jordan Testwood", or "2 guests of
  // Avery Testwood".
  function guestsName(names, hosts) {
    return names.length === 1 ? names[0] : plural(names.length, 'guest') + ' of ' + and(hosts);
  }
  function withGuests(name, n) { return n ? name + ' (with ' + plural(n, 'guest') + ')' : name; }
  function unique(list) { return list.filter(function (x, i) { return list.indexOf(x) === i; }); }

  // Who is coming but has no seat (waiting), and who is seated but isn't coming (extra). ctx is
  // SMSeat.prepare(model); values is SM Seating. A faculty member waits with their household and
  // guests as one item, since they sit together; a seated faculty member whose guest count went
  // up has their new guests waiting, and one whose count went down has guests extra. Returns
  // { L, rows, waiting: [items], extra: [items] }. A waiting item is { id, ids (every id that
  // picks it), kind, name, names, what, people, table (the table it has to go to, or null),
  // members, guests, unit, student, lock, key }; an extra item { key, kind, name, names, what,
  // people, table, rows }.
  function behind(ctx, values) {
    // Keyed by emails typed into SM Seating, which can be any text: maps with no built-in keys, so
    // an Email of "constructor" is just an email nobody has.
    var s = read(ctx, values), seatedAt = Object.create(null), guestRows = Object.create(null), used = Object.create(null), notComing = [], waiting = [], extra = [];
    s.rows.forEach(function (r) {
      if (r.kind === 'Guest') { (guestRows[r.email] = guestRows[r.email] || []).push(r); return; }
      if (r.person) { if (!seatedAt[r.person.id]) seatedAt[r.person.id] = r; return; }
      notComing.push(r);
    });
    function lockOf(people) {
      return ctx.locks.filter(function (L) { return people.indexOf(L.person) >= 0; })[0] || null;
    }

    // Faculty who are coming, a household at a time, with their guests.
    ctx.units.forEach(function (u) {
      var missing = u.members.filter(function (m) { return !seatedAt[m.id]; }), lost = [], over = [], table = null;
      u.members.forEach(function (m) { if (table === null && seatedAt[m.id]) table = seatedAt[m.id].table; });
      u.members.forEach(function (m) {
        var mine = (m.email && guestRows[norm(m.email)]) || [];
        if (m.email) used[norm(m.email)] = true;
        if (table === null && mine.length) table = mine[0].table;
        var split = SMSeat.splitGuests(u.guests.filter(function (g) { return g.host === m; }), mine);
        lost = lost.concat(split.missing);
        over = over.concat(split.extra);
      });
      if (missing.length || lost.length) {
        var guestNames = lost.map(SMSeat.guestName), hosts = unique(lost.map(function (g) { return g.host.name; }));
        var it = { kind: missing.length ? 'Faculty' : 'Guest', members: missing, guests: lost, unit: u, key: u.key, people: missing.length + lost.length, table: table,
          names: missing.map(function (m) { return m.name; }).concat(guestNames), what: missing.length ? 'Faculty' : 'Guest' };
        it.id = missing.length ? missing[0].id : 'guests:' + lost[0].host.id;
        it.ids = missing.map(function (m) { return m.id; }).concat(lost.map(function (g) { return 'guests:' + g.host.id; }));
        it.name = missing.length ? withGuests(and(missing.map(function (m) { return m.name; })), lost.length) : guestsName(guestNames, hosts);
        it.lock = lockOf(missing);
        if (it.table === null && it.lock) it.table = it.lock.table;
        waiting.push(it);
      }
      if (over.length) {
        var host = u.members.filter(function (m) { return norm(m.email) === over[0].email; })[0];
        extra.push({ key: 'guests:' + over[0].email, kind: 'Guest', rows: over, people: over.length, table: over[0].tableText, what: 'Guest',
          names: over.map(function (r) { return r.name; }), name: guestsName(over.map(function (r) { return r.name; }), [host ? host.name : over[0].name]) });
      }
    });
    // Students who are coming.
    ctx.students.forEach(function (st) {
      if (seatedAt[st.id]) return;
      var it = { id: st.id, ids: [st.id], kind: 'Student', name: st.name, names: [st.name], what: st.form, members: [], guests: [], student: st, key: st.key, people: 1, table: null };
      it.lock = lockOf([st]);
      if (it.lock) it.table = it.lock.table;
      waiting.push(it);
    });
    // Seated, but not coming: each with their guests, when their guests are seated too.
    notComing.forEach(function (r) {
      var rows = [r], mine = r.kind === 'Faculty' && r.email && !used[r.email] ? guestRows[r.email] || [] : [];
      if (mine.length) { used[r.email] = true; rows = rows.concat(mine); }
      extra.push({ key: r.key, kind: r.kind, rows: rows, people: rows.length, table: r.tableText, what: r.kind === 'Faculty' ? 'Faculty' : r.form || 'Student',
        names: rows.map(function (x) { return x.name; }), name: withGuests(r.name, mine.length) });
    });
    // Guests whose host isn't coming and isn't seated.
    Object.keys(guestRows).forEach(function (email) {
      if (used[email]) return;
      var rows = guestRows[email], host = own(ctx.allAdultById, email);
      extra.push({ key: 'guests:' + email, kind: 'Guest', rows: rows, people: rows.length, table: rows[0].tableText, what: 'Guest',
        names: rows.map(function (x) { return x.name; }), name: guestsName(rows.map(function (x) { return x.name; }), [host ? host.name : email || 'no host']) });
    });
    return { L: s.L, rows: s.rows, waiting: waiting, extra: extra };
  }

  // What the page needs (state.behind): each list's people and items, by name.
  function forPage(b) {
    function byName(x, y) { return cmp(x.name.toLowerCase(), y.name.toLowerCase()); }
    return {
      waiting: { people: sum(b.waiting), items: b.waiting.map(function (it) { return { id: it.id, name: it.name, names: it.names, what: it.what, people: it.people, table: it.table }; }).sort(byName) },
      extra: { people: sum(b.extra), items: b.extra.map(function (it) { return { key: it.key, name: it.name, names: it.names, what: it.what, people: it.people, table: it.table }; }).sort(byName) }
    };
  }

  // ---------- Seating people who are waiting ----------

  // The room as SM Seating has it now, on SMSeat's Board, so the rules can be scored. Everyone
  // seated takes a seat, coming or not.
  function roomNow(ctx, b) {
    var board = new SMSeat.Board(ctx), seen = {};
    b.rows.forEach(function (r) {
      var t = board.t[r.table];
      if (!t) return;
      if (r.person && !seen[r.person.id]) { seen[r.person.id] = true; board.person(r.person, r.table, 1); }
      else t.used++;
    });
    // Each household of faculty counts once at its table, for the family rule.
    ctx.units.forEach(function (u) {
      var at = null;
      u.members.forEach(function (m) { if (at === null && board.at[m.id] !== undefined) at = board.at[m.id]; });
      if (at !== null) { board.t[at].units++; if (u.family) board.t[at].familyUnits++; }
    });
    return board;
  }
  function add(board, it, num) {
    var t = board.t[num], before = it.unit && it.unit.members.some(function (m) { return board.at[m.id] !== undefined; });
    it.members.forEach(function (m) { board.person(m, num, 1); });
    if (it.student) board.person(it.student, num, 1);
    t.used += it.guests.length;
    if (it.unit && !before && it.members.length) { t.units++; if (it.unit.family) t.familyUnits++; }
  }

  // Why someone has to sit at one table.
  function fixedWhy(it) {
    if (it.lock) return it.name + ' is kept at table ' + it.table + ' in Locked seats.';
    if (it.kind === 'Guest') return 'Guests sit with their host, at table ' + it.table + '.';
    return it.name + ' sits with their household, at table ' + it.table + '.';
  }
  function full(board, num) { var t = board.t[num]; return 'Table ' + num + ' has ' + plural(t.used, 'person', 'people') + ' for ' + plural(t.seats, 'seat') + '.'; }

  // Tables where people of these groups (the Together by value) already sit.
  function groupTables(ctx, board, groups, list) {
    var want = {}, at = {};
    groups.forEach(function (g) { if (text(g)) want[norm(g)] = true; });
    ctx.students.forEach(function (s) { if (want[norm(s.group)] && board.at[s.id] !== undefined) at[board.at[s.id]] = true; });
    return list.filter(function (tb) { return at[tb.num]; });
  }

  // Faculty: the family rule first (as Sort: it gives way when no table keeps it), their group's
  // tables in the Together sort, then a table with a colleague they asked for (or who shares their
  // last name), then the fewest faculty, then not their table number from last time (when that
  // rule is on), then the fewest people, then the room's turn order for this Seed.
  function bestForFaculty(ctx, board, it, list) {
    var u = it.unit, own = board.familyFree(u, list);
    if (own.length) list = own;
    if (ctx.ev.sort === 'Together') {
      var g = groupTables(ctx, board, it.members.map(function (m) { return m.group; }), list);
      if (g.length) list = g;
    }
    function friendsAt(num, ids) {
      return Object.keys(ids).map(function (id) { return ctx.unitById[id]; }).filter(function (v) {
        return v.members.some(function (m) { return board.at[m.id] === num; });
      });
    }
    var best = null, bestKey = null, sameRule = ctx.isActive.sameFaculty;
    list.forEach(function (tb) {
      var t = board.t[tb.num];
      var k = [-friendsAt(tb.num, u.asked).length, -friendsAt(tb.num, u.wants).length, t.adults,
        sameRule && it.members.some(function (m) { return m.lastTable === tb.num; }) ? 1 : 0, t.used, tb.rot];
      if (!bestKey || less(k, bestKey)) { best = tb; bestKey = k; }
    });
    var asked = friendsAt(best.num, u.asked), same = friendsAt(best.num, u.wants);
    var why = asked.length ? 'asked to sit with ' + and(asked.map(function (v) { return v.name; }))
      : same.length ? 'same last name as ' + and(same.map(function (v) { return v.name; })) : 'the table with the fewest faculty';
    return { table: best.num, why: LATE + ': ' + why };
  }

  // A student: their group's tables in the Together sort, then the table where adding them keeps
  // the rules in force best (the highest-ranked rule decides, as in Sort), then the emptiest table,
  // then the most free seats, then the room's turn order for this Seed.
  function bestForStudent(ctx, board, st, list) {
    if (ctx.ev.sort === 'Together') {
      var g = groupTables(ctx, board, [st.group], list);
      if (g.length) list = g;
    }
    var best = null, bestKey = null;
    list.forEach(function (tb) {
      var t = board.t[tb.num], before = SMSeat.scoreTable(t, ctx.active);
      board.person(st, tb.num, 1);
      var after = SMSeat.scoreTable(t, ctx.active);
      board.person(st, tb.num, -1);
      var k = after.map(function (x, i) { return x - before[i]; }).concat([t.used, t.used - t.seats, tb.rot]);
      if (!bestKey || less(k, bestKey)) { best = tb; bestKey = k; }
    });
    return { table: best.num, why: LATE + ': the best table for the rules' };
  }

  // Where one waiting item goes, when the tool picks: { table, why } or { problem }.
  function toolPick(ctx, board, it) {
    var need = it.people;
    if (it.table !== null) {
      if (!ctx.tableByNum[it.table]) return { problem: fixedWhy(it).replace(/\.$/, '') + ', which isn\'t set for this meal.' };
      if (board.room(it.table) < need) return { problem: fixedWhy(it) + ' ' + full(board, it.table) };
      return { table: it.table, why: it.lock ? 'Locked: ' + (it.lock.why || 'in Locked seats') : LATE + ': with their household' };
    }
    var list = ctx.tables.filter(function (tb) { return board.room(tb.num) >= need; });
    if (!list.length) {
      var free = 0;
      ctx.tables.forEach(function (tb) { free += Math.max(0, board.room(tb.num)); });
      return { problem: 'no table set has ' + plural(need, 'free seat') + (need > 1 ? ' together' : '') + '. The ' + plural(ctx.tables.length, 'table') + ' set ' +
        (ctx.tables.length === 1 ? 'has ' : 'have ') + plural(free, 'free seat') + (ctx.tables.length === 1 ? '.' : ' in all.'), noRoom: true };
    }
    return it.kind === 'Student' ? bestForStudent(ctx, board, it.student, list) : bestForFaculty(ctx, board, it, list);
  }
  // Where one waiting item goes, when Mr. Gibbs picks the table: there, even past its seats,
  // unless they have to sit at another table.
  function handPick(ctx, it, num) {
    if (!ctx.tableByNum[num]) return { problem: 'table ' + num + ' isn\'t set for this meal.' };
    if (it.table !== null && it.table !== num) return { problem: fixedWhy(it) + ' Pick table ' + it.table + ' for them instead.' };
    return { table: num, why: it.lock ? 'Locked: ' + (it.lock.why || 'in Locked seats') : LATE + ': picked by hand' };
  }

  // The SM Seating rows for one item at a table, under SM Seating's own headers: each faculty
  // member followed by their guests, as Sort writes them.
  function rowsFor(L, width, it, num, why) {
    var idx = L.idx, locked = it.lock ? 'Yes' : '';
    function row(o) {
      var r = [];
      for (var i = 0; i < width; i++) r.push('');
      [['Table', num], ['Name', o.name], ['Kind', o.kind], ['Form', o.form || ''], ['Role', ''], ['Email', o.email || ''], ['Locked', locked], ['Why', o.why]].forEach(function (c) {
        if (idx[c[0]] !== undefined && idx[c[0]] >= 0) r[idx[c[0]]] = c[1];
      });
      return r;
    }
    function guestRow(g) { return row({ name: SMSeat.guestName(g), kind: 'Guest', email: g.host.email, why: 'Guest of ' + g.host.name }); }
    if (it.student) return [row({ name: it.student.name, kind: 'Student', form: it.student.form, email: it.student.email, why: why })];
    var out = [], left = it.guests.slice();
    it.members.forEach(function (m) {
      out.push(row({ name: m.name, kind: 'Faculty', email: m.email, why: it.members.length > 1 && why.indexOf(LATE) === 0 && !/by hand/.test(why) ? LATE + ': with their household' : why }));
      left.filter(function (g) { return g.host === m; }).forEach(function (g) { out.push(guestRow(g)); });
      left = left.filter(function (g) { return g.host !== m; });
    });
    left.forEach(function (g) { out.push(guestRow(g)); });
    return out;
  }

  // Order for seating several at once: those with a table already theirs, then faculty bringing
  // family, then other faculty, then students; larger groups first; students form by form (as
  // Sort deals them); then shuffle order. Same input, same answer.
  function rank(it) { return it.table !== null ? 0 : it.kind === 'Student' ? 3 : it.unit && it.unit.family ? 1 : 2; }
  function placeOrder(a, b) {
    return rank(a) - rank(b) || b.people - a.people || (a.student && b.student ? a.student.formIndex - b.student.formIndex : 0) || a.key - b.key || cmp(a.id, b.id);
  }

  // Seats people who are coming and have no seat. ids picks them (an item's id, or the id of
  // anyone in it). o.table is the table Mr. Gibbs picked (Add someone, one item), otherwise the
  // tool picks. Nobody already in SM Seating changes: the new rows go at the bottom, in table
  // order. Returns { values, placed: [{ name, people, table, count, seats, over }], notPlaced:
  // [{ name, problem, noRoom }], already: [ids that have a seat, or aren't coming] }.
  function seat(ctx, values, ids, o) {
    o = o || {};
    var b = behind(ctx, values), byId = {}, picked = [], already = [];
    b.waiting.forEach(function (it) { it.ids.forEach(function (id) { byId[id] = it; }); });
    ids.forEach(function (id) {
      var it = Object.prototype.hasOwnProperty.call(byId, id) ? byId[id] : null;
      if (!it) { if (already.indexOf(id) < 0) already.push(id); }
      else if (picked.indexOf(it) < 0) picked.push(it);
    });
    var out = { values: values, placed: [], notPlaced: [], already: already };
    if (!picked.length) return out;
    var board = roomNow(ctx, b), blocks = [], width = 0;
    values.forEach(function (r) { width = Math.max(width, r.length); });
    picked.sort(placeOrder).forEach(function (it) {
      var spot = o.table !== undefined && o.table !== null ? handPick(ctx, it, o.table) : toolPick(ctx, board, it);
      if (spot.problem) { out.notPlaced.push({ name: it.name, people: it.people, problem: spot.problem, noRoom: !!spot.noRoom }); return; }
      add(board, it, spot.table);
      blocks.push({ table: spot.table, n: blocks.length, rows: rowsFor(b.L, width, it, spot.table, spot.why) });
      var t = board.t[spot.table];
      out.placed.push({ name: it.name, people: it.people, table: spot.table, count: t.used, seats: t.seats, over: t.used > t.seats });
    });
    if (!blocks.length) return out;
    blocks.sort(function (x, y) { return x.table - y.table || x.n - y.n; });
    var copy = values.map(function (r) { return r.slice(); });
    blocks.forEach(function (bl) { bl.rows.forEach(function (r) { copy.push(r); }); });
    out.values = copy;
    return out;
  }

  // What seat() did, in plain words. ctx names the people an id stood for.
  function seatMessage(ctx, r) {
    var parts = [];
    if (r.placed.length) {
      parts.push('Seated ' + firstFive(r.placed.map(function (p) { return p.name + ' at table ' + p.table; })) + '.');
      r.placed.forEach(function (p) { if (p.over) parts.push('Table ' + p.table + ' now has ' + plural(p.count, 'person', 'people') + ' for ' + plural(p.seats, 'seat') + '.'); });
    }
    r.notPlaced.forEach(function (p) { parts.push('No seat for ' + p.name + ': ' + p.problem); });
    if (r.notPlaced.some(function (p) { return p.noRoom; })) parts.push('Set another table in Set up, or pick a table by hand: click a table, then Add someone (it can go past its seats).');
    if (r.already.length && !r.placed.length) {
      var seated = r.already.map(function (id) { return own(ctx.studentById, id) || own(ctx.adultById, id); }).filter(Boolean).map(function (p) { return p.name; });
      var other = r.already.length - seated.length;
      if (seated.length) parts.push(firstFive(seated) + (seated.length === 1 ? ' already has a seat.' : ' already have seats.'));
      if (other) parts.push(other === 1 ? 'The person picked has a seat already, or isn\'t coming. Reload the page.' : other + ' of the people picked have seats already, or aren\'t coming. Reload the page.');
    }
    if (!r.placed.length) parts.push('Nothing changed.');
    return parts.join(' ');
  }

  // ---------- Taking people off ----------

  // Takes people off SM Seating, each with their guests. keys are SM Seating keys (SMMoves.keyOf),
  // or an extra item's key ("guests:<email>" for guests past their host's count, or whose host
  // isn't coming). Without o.notComing only people who aren't coming come off. With it (Not coming
  // in a table's panel) anyone does, and those still coming are listed in addTo, for Main.gs to
  // add to Not coming for this meal. A waiter or assistant who comes off is replaced by the
  // student at the same table who has no role and is next by Sort's fairness rule; nobody else
  // changes. Returns { values, removed: [{ name, table, people }], addTo: [people], roles:
  // [{ table, role, name }], noRole: [{ table, role }], noFaculty: [tables], coming: [names],
  // gone: [names or keys not in SM Seating] }.
  function takeOff(ctx, values, keys, o) {
    o = o || {};
    var b = behind(ctx, values), idx = b.L.idx, drop = {}, done = [];
    var out = { values: values, removed: [], addTo: [], roles: [], noRole: [], noFaculty: [], coming: [], gone: [] };
    function take(name, rows) {
      rows.forEach(function (r) { drop[r.i] = true; });
      out.removed.push({ name: name, table: rows[0].tableText, people: rows.length });
    }
    keys.forEach(function (key) {
      if (done.indexOf(key) >= 0) return;
      done.push(key);
      var ex = b.extra.filter(function (it) { return it.key === key; })[0];
      if (ex) { take(ex.name, ex.rows); return; }
      var mine = key ? b.rows.filter(function (r) { return r.key === key && r.kind !== 'Guest'; }) : [];
      if (!mine.length) {
        var p = own(ctx.allStudentById, key) || own(ctx.allAdultById, key);
        out.gone.push(p ? p.name : '');
        return;
      }
      var r = mine[0];
      if (!o.notComing) { out.coming.push(r.name); return; }
      var guests = r.kind === 'Faculty' && r.email ? b.rows.filter(function (x) { return x.kind === 'Guest' && x.email === r.email; }) : [];
      take(withGuests(r.name, guests.length), mine.concat(guests));
      if (r.person) out.addTo.push(r.person);
    });
    if (!out.removed.length) return out;

    var copy = values.map(function (row) { return row.slice(); }), left = b.rows.filter(function (r) { return !drop[r.i]; });
    // Who waits instead, at each table that lost a waiter or assistant.
    b.rows.forEach(function (r) {
      // r.person is null for a student who isn't coming any more (Take them off): they are
      // replaced the same as one taken off from a table's panel.
      if (!drop[r.i] || r.kind !== 'Student' || !r.role) return;
      var here = left.filter(function (x) { return x.tableText === r.tableText && x.kind === 'Student' && x.person && !x.role; });
      var next = SMSeat.nextInRole(ctx, here.map(function (x) { return x.person; }), r.role);
      if (!next) { out.noRole.push({ table: r.tableText, role: r.role }); return; }
      var at = here.filter(function (x) { return x.person === next; })[0];
      at.role = r.role;
      copy[at.i][idx.Role] = r.role;
      out.roles.push({ table: r.tableText, role: r.role, name: next.name });
    });
    // Tables left with no faculty: the check says so; nobody is moved to fix it.
    var had = {}, has = {};
    b.rows.forEach(function (r) { if (r.kind === 'Faculty') { if (drop[r.i]) had[r.tableText] = true; else has[r.tableText] = true; } });
    out.noFaculty = Object.keys(had).filter(function (t) { return !has[t]; });
    out.values = copy.filter(function (row, i) { return !drop[i]; });
    return out;
  }

  // What takeOff() did, in plain words. mealName is the meal in progress.
  function takeOffMessage(r, mealName) {
    var parts = [];
    if (r.removed.length) {
      parts.push('Took ' + firstFive(r.removed.map(function (x) { return x.name + ' off table ' + x.table; })) + '.');
      if (r.addTo.length) parts.push((r.removed.length === 1 && r.addTo.length === 1 ? 'They\'re' : plural(r.addTo.length, 'person is', 'people are')) + ' on Not coming for ' + mealName + ' now.');
      r.roles.forEach(function (x) { parts.push(x.name + ' is now table ' + x.table + '\'s ' + x.role.toLowerCase() + '.'); });
      r.noRole.forEach(function (x) { parts.push('Table ' + x.table + ' has no ' + x.role.toLowerCase() + ' now: nobody left there is in a form that ' + (x.role === 'Waiter' ? 'waits' : 'assists') + '.'); });
      r.noFaculty.forEach(function (t) { parts.push('Table ' + t + ' has no faculty now.'); });
    }
    if (r.coming.length) parts.push(and(r.coming) + (r.coming.length === 1 ? ' is' : ' are') + ' coming, so they stay.');
    if (r.gone.length) {
      var named = r.gone.filter(Boolean);
      parts.push(named.length ? and(named) + (named.length === 1 ? ' isn\'t seated any more.' : ' aren\'t seated any more.') : 'That person isn\'t seated any more.');
    }
    if (!r.removed.length) parts.push('Nothing changed.');
    return parts.join(' ');
  }

  return { LATE: LATE, behind: behind, forPage: forPage, seat: seat, seatMessage: seatMessage, takeOff: takeOff, takeOffMessage: takeOffMessage };
}());
