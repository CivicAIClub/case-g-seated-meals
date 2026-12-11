// Generated from core/seat.js by npm run bundle. Edit core/seat.js, then rebuild.
/*
 * Seated Meals: seating and checking.
 *
 * Sort, steps 1 to 8 of the spec: who's coming, locked seats, faculty, seats left for students,
 * the Mixed or Together deal, better seats by swapping, and waiters. Then the check that every
 * hard limit and rule holds, which Check again also uses on a hand-edited list. No Sheets calls.
 *
 * Ties are never broken by the alphabet or by chance: every person gets a fixed shuffle key, the
 * FNV-1a hash of the Seed and their ID (the same idea as case-f-project-pomfret's tie order). Same
 * input and same Seed, same seating.
 */
var SMSeat = (function () {
  'use strict';

  // FNV-1a, 32 bits: a fast, fixed hash. Used for the shuffle keys and the rotating start table.
  function fnv(s) {
    s = String(s);
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function byKey(a, b) { return a.key - b.key || cmp(a.id, b.id); }
  function sum(list, f) { var n = 0; list.forEach(function (x) { n += f(x); }); return n; }
  function plural(n, word, many) { return SMRead.plural(n, word, many); }
  function names(list) { return list.map(function (p) { return p.name; }).join(', '); }

  // ---------- Step 1: who's coming, and everything Sort and Check need to know ----------

  function prepare(model) {
    var ev = model.event, ctx = { model: model, ev: ev, needs: model.needs.slice(), notes: [] };

    ctx.tables = model.tables.filter(function (t) { return t.inUse; }).map(function (t) { return { num: t.num, row: t.row, seats: t.seats }; });
    if (!ctx.tables.length) throw new Error('No table is In use on the Tables tab. Set In use to Yes for the tables set for this dinner.');
    ctx.tableByNum = {};
    var start = fnv('start|' + ev.seed) % ctx.tables.length;
    ctx.tables.forEach(function (t, i) { t.index = i; t.rot = (i - start + ctx.tables.length) % ctx.tables.length; ctx.tableByNum[t.num] = t; });

    // Not attending: matched by email, or by name when the row has no email.
    var outById = {}, outByName = {}, used = {};
    model.notAttending.forEach(function (r) {
      if (r.email) outById[r.email.toLowerCase()] = r;
      else if (r.name) outByName[SMRead.nameKey(r.name)] = r;
    });
    function absent(p) {
      var r = outById[p.id] || outByName[SMRead.nameKey(p.name)] || outByName[SMRead.nameKey(p.legalFirst + ' ' + p.last)];
      if (r) used[r.row] = true;
      return !!r;
    }
    ctx.allStudentById = {}; ctx.allAdultById = {};
    model.students.forEach(function (s) { ctx.allStudentById[s.id] = s; });
    model.adults.forEach(function (a) { ctx.allAdultById[a.id] = a; });
    ctx.students = model.students.filter(function (s) { return !absent(s); });
    ctx.adults = model.adults.filter(function (a) { return a.attending && !absent(a); });
    model.notAttending.forEach(function (r) {
      if (!used[r.row]) ctx.needs.push({ section: 'Data problems', name: r.name, email: r.email, problem: 'Not attending row ' + r.row + ' matches nobody in Students or the faculty who are coming.' });
    });

    // History: the last event's tables, and who has waited.
    ctx.last = SMHistory.lastEvent(model.seatingHistory, ev.date);
    ctx.waiting = SMHistory.waiterSummary(model.waiterHistory, ev.date);

    // Each person's shuffle key and the facts the rules use.
    ctx.studentById = {}; ctx.adultById = {};
    var together = model.together;
    ctx.students.forEach(function (s) {
      s.kind = 'Student'; s.key = fnv(ev.seed + '|' + s.id);
      s.lastTable = ctx.last && ctx.last.tableById[s.id] !== undefined ? ctx.last.tableById[s.id] : null;
      s.waited = !!ctx.waiting.ever[s.id];
      var g = SMRead.norm(s.gender);
      s.genderKey = g === 'female' || g === 'f' ? 'Female' : g === 'male' || g === 'm' ? 'Male' : '';
      s.bd = s.boarding === 'Boarding' ? 'B' : s.boarding === 'Day' ? 'D' : '';
      s.group = together ? (SMRead.text(together.get(s)) || 'No ' + together.label) : '';
      s.role = ''; s.locked = false; s.why = '';
      ctx.studentById[s.id] = s;
    });
    ctx.adults.forEach(function (a) {
      a.kind = 'Faculty'; a.key = fnv(ev.seed + '|' + a.id);
      a.lastTable = ctx.last && ctx.last.tableById[a.id] !== undefined ? ctx.last.tableById[a.id] : null;
      ctx.adultById[a.id] = a;
    });

    // Units: a household (faculty who named each other) is one unit; guests travel with their host.
    var parent = {};
    function find(id) { while (parent[id] !== id) { parent[id] = parent[parent[id]]; id = parent[id]; } return id; }
    ctx.adults.forEach(function (a) { parent[a.id] = a.id; });
    ctx.adults.forEach(function (a) { a.householdIds.forEach(function (h) { if (parent[h] !== undefined) parent[find(h)] = find(a.id); }); });
    var unitByRoot = {};
    ctx.units = []; ctx.unitOf = {}; ctx.unitById = {};
    ctx.adults.slice().sort(byKey).forEach(function (a) {
      var root = find(a.id), u = unitByRoot[root];
      if (!u) { u = unitByRoot[root] = { id: 'unit:' + a.id, key: a.key, members: [], guests: [], wants: {}, asked: {}, sameName: {}, table: null, locked: false, why: '' }; ctx.units.push(u); ctx.unitById[u.id] = u; }
      u.members.push(a);
      ctx.unitOf[a.id] = u;
    });
    ctx.units.forEach(function (u) {
      u.members.forEach(function (m) {
        m.guestNames.forEach(function (n) { u.guests.push({ name: n, host: m, named: true }); });
        for (var k = m.guestNames.length; k < m.guestSeats; k++) u.guests.push({ name: 'Guest of ' + m.name, host: m, named: false });
      });
      u.seats = u.members.length + u.guests.length;
      // A household sits together on purpose, so it counts once for the repeat-tablemate rule:
      // only its first member carries the household's last table into pair counting.
      u.members.forEach(function (m, i) { m.pairsAs = u.members.length > 1 ? i === 0 : undefined; });
      // Bringing family (guests, or a faculty spouse in the same household). With "Faculty
      // bringing family" set to Own table, they are the only faculty at their table, so they are
      // not paired with a mentor, a new colleague or anyone who asked for them.
      u.family = ctx.ev.familyOwnTable && (u.guests.length > 0 || u.members.length > 1);
      u.isNew = !u.family && u.members.some(function (m) { return m.isNew; });
      u.isMentor = !u.family && !u.isNew && u.members.some(function (m) { return m.isMentor; });
      u.name = names(u.members);
    });
    // Colleague requests link units both ways.
    ctx.adults.forEach(function (a) {
      a.colleagueIds.forEach(function (id) {
        var u = ctx.unitOf[a.id], v = ctx.unitOf[id];
        if (!v || u === v || u.family || v.family) return;
        u.wants[v.id] = true; v.wants[u.id] = true;
        u.asked[v.id] = true; v.asked[u.id] = true;
      });
    });
    pairSameLastNames(ctx);
    ctx.totalMembers = ctx.adults.length;

    // Rules: which are in force for this event, in rank order.
    ctx.rules = model.rules.map(function (r) {
      var out = { id: r.id, text: r.text, rank: r.position, value: r.value, on: r.on, status: 'active', reason: '' };
      function notChecked(why) { out.status = 'notChecked'; out.reason = why; }
      if (!r.on) { out.status = 'off'; out.reason = r.missing ? 'Not on the Rules tab, so off.' : 'Rule is off.'; }
      else if ((r.id === 'forms' || r.id === 'perForm') && ev.sort !== 'Mixed') notChecked('Only used by the Mixed sort.');
      else if (r.id === 'neighbors' && ev.sort !== 'Together') notChecked('Only used by the Together sort.');
      else if ((r.id === 'tablemates' || r.id === 'sameStudents' || r.id === 'sameFaculty') && !ctx.last) notChecked('No earlier event in Seating history yet.');
      else if (r.id === 'waited' && !ctx.waiting.any) notChecked('No waiting in Waiter history yet.');
      else if (r.id === 'gender' && !model.has.Gender) notChecked('Not checked: no Gender column.');
      else if (r.id === 'boarding' && !model.has['Boarding or day']) notChecked('Not checked: no BoardingDay column.');
      return out;
    });
    ctx.active = ctx.rules.filter(function (r) { return r.status === 'active' && r.id !== 'neighbors'; });
    ctx.isActive = {};
    ctx.rules.forEach(function (r) { if (r.status === 'active') ctx.isActive[r.id] = true; });

    // Locked seats: each row resolved to an attending person and a table in use.
    ctx.locks = [];
    var lockedIds = {};
    model.locks.forEach(function (L) {
      var problem = '', p = null, num = SMRead.wholeNumber(L.table);
      if (L.email) p = ctx.studentById[L.email.toLowerCase()] || ctx.adultById[L.email.toLowerCase()] || null;
      else if (L.name) {
        var m = SMRead.matchName(L.name, ctx.students.concat(ctx.adults));
        p = m.match;
        if (m.ambiguous.length) problem = '"' + L.name + '" matches more than one person (' + names(m.ambiguous) + '). Add the email.';
      }
      if (!p && !problem) problem = (L.email || L.name || 'This row') + ' is not someone who is coming.';
      else if (!ctx.tableByNum[num]) problem = 'Table "' + L.table + '" is not in use.';
      else if (lockedIds[p.id]) problem = (p.name) + ' is locked twice; the first row was used.';
      if (problem) { ctx.needs.push({ section: 'Lock problems', name: L.name || (p && p.name) || '', email: L.email, problem: 'Locked seats row ' + L.row + ': ' + problem + ' This row was skipped.' }); return; }
      lockedIds[p.id] = true;
      ctx.locks.push({ row: L.row, person: p, table: num, why: L.why });
    });
    return ctx;
  }

  // Faculty who are both coming and share a last name, but didn't name each other, are asked to
  // sit together the way a colleague request works: together when a table has room, not a hard
  // limit. Mr. Gibbs always seats same-surname faculty together.
  function pairSameLastNames(ctx) {
    var byLast = {}, order = [];
    ctx.adults.forEach(function (a) {
      var k = SMRead.nameKey(a.last);
      if (!k) return;
      if (!byLast[k]) { byLast[k] = []; order.push(k); }
      byLast[k].push(a);
    });
    order.forEach(function (k) {
      var list = byLast[k];
      for (var i = 0; i < list.length; i++) {
        for (var j = i + 1; j < list.length; j++) {
          var u = ctx.unitOf[list[i].id], v = ctx.unitOf[list[j].id];
          if (u === v || u.family || v.family) continue;
          u.wants[v.id] = true; v.wants[u.id] = true;
          u.sameName[v.id] = true; v.sameName[u.id] = true;
        }
      }
    });
  }

  // ---------- The board: who sits where, with running counts for the rules ----------

  // Keeps per-table counts in memory and updates them on every add and remove, so a swap is cheap
  // to try and undo instead of recounting the room.
  function Board(ctx) {
    var self = this;
    this.ctx = ctx; this.t = {}; this.at = {};
    ctx.tables.forEach(function (tb) {
      self.t[tb.num] = { num: tb.num, seats: tb.seats, used: 0, adults: 0, students: 0, form: {}, last: {}, pairs: 0, waited: 0, female: 0, male: 0, B: 0, D: 0, same: 0, sameAdults: 0, units: 0, familyUnits: 0 };
    });
  }
  // Adds (sign 1) or removes (sign -1) one student or faculty member at a table.
  Board.prototype.person = function (p, num, sign) {
    var t = this.t[num];
    t.used += sign;
    if (p.kind === 'Student') {
      t.students += sign;
      t.form[p.form] = (t.form[p.form] || 0) + sign;
      if (p.waited) t.waited += sign;
      if (p.genderKey === 'Female') t.female += sign; else if (p.genderKey === 'Male') t.male += sign;
      if (p.bd) t[p.bd] += sign;
      if (p.lastTable === num) t.same += sign;
    } else {
      t.adults += sign;
      if (p.lastTable === num) t.sameAdults += sign;
    }
    // Pairs of people who also shared a table last time: adding someone pairs them with everyone
    // here who had their old table.
    if (p.lastTable !== null && p.lastTable !== undefined && p.pairsAs !== false) {
      if (sign > 0) { t.pairs += t.last[p.lastTable] || 0; t.last[p.lastTable] = (t.last[p.lastTable] || 0) + 1; }
      else { t.last[p.lastTable]--; t.pairs -= t.last[p.lastTable]; }
    }
    if (sign > 0) this.at[p.id] = num; else delete this.at[p.id];
  };
  Board.prototype.addUnit = function (u, num) {
    var self = this;
    u.members.forEach(function (m) { self.person(m, num, 1); });
    this.t[num].used += u.guests.length;
    this.t[num].units++;
    if (u.family) this.t[num].familyUnits++;
    u.table = num;
  };
  Board.prototype.removeUnit = function (u) {
    var self = this, num = u.table;
    u.members.forEach(function (m) { self.person(m, num, -1); });
    this.t[num].used -= u.guests.length;
    this.t[num].units--;
    if (u.family) this.t[num].familyUnits--;
    u.table = null;
  };
  // The tables in a list where seating this unit keeps the family rule: a unit bringing family
  // needs a table with no faculty yet, and anyone else needs a table with no family unit.
  Board.prototype.familyFree = function (u, list) {
    var self = this;
    return list.filter(function (tb) { var t = self.t[tb.num]; return u.family ? t.units === 0 : t.familyUnits === 0; });
  };
  Board.prototype.room = function (num) { var t = this.t[num]; return t.seats - t.used; };

  function distinctForms(t) { var d = 0; for (var f in t.form) if (t.form[f] > 0) d++; return d; }
  // How many times one table breaks each rule in force, in rank order. Rule 5 (neighbors) is
  // about whole groups, so it is checked separately.
  function scoreTable(t, active) {
    var out = [];
    for (var i = 0; i < active.length; i++) {
      var r = active[i], n = 0;
      if (r.id === 'forms') n = t.students > 0 ? Math.max(0, r.value - distinctForms(t)) : 0;
      else if (r.id === 'perForm') { for (var f in t.form) if (t.form[f] > r.value) n += t.form[f] - r.value; }
      else if (r.id === 'tablemates') n = t.pairs;
      else if (r.id === 'waited') n = t.students > 0 && t.waited === 0 ? 1 : 0;
      else if (r.id === 'gender') n = (t.female === 1 ? 1 : 0) + (t.male === 1 ? 1 : 0);
      else if (r.id === 'boarding') n = t.B + t.D >= 2 && (t.B === 0 || t.D === 0) ? 1 : 0;
      else if (r.id === 'sameStudents') n = t.same;
      else if (r.id === 'sameFaculty') n = t.sameAdults;
      out.push(n);
    }
    return out;
  }
  function add(a, b) { return a.map(function (x, i) { return x + b[i]; }); }
  function allZero(a) { for (var i = 0; i < a.length; i++) if (a[i]) return false; return true; }
  // The rank position of the first rule that got better, or -1 if the change is not better by
  // rank (the highest-ranked rule decides; only a tie goes on to the next).
  function improvedAt(before, after) {
    for (var i = 0; i < before.length; i++) {
      if (after[i] < before[i]) return i;
      if (after[i] > before[i]) return -1;
    }
    return -1;
  }

  // ---------- Step 2: locked seats ----------

  function placeLocks(ctx, board) {
    ctx.lockTargets = {};
    ctx.locks.forEach(function (L) {
      var p = L.person, why = 'Locked: ' + (L.why || 'in Locked seats'), problem = '';
      if (p.kind === 'Student') {
        if (board.room(L.table) < 1) problem = 'table ' + L.table + ' is already full';
        else { board.person(p, L.table, 1); p.locked = true; p.why = why; }
      } else {
        var u = ctx.unitOf[p.id];
        if (u.table !== null && u.table !== L.table) problem = 'their household is already locked to table ' + u.table;
        else if (u.table === null && board.room(L.table) < u.seats) problem = 'table ' + L.table + ' has no room for ' + plural(u.seats, 'seat');
        else if (u.table === null) { board.addUnit(u, L.table); u.locked = true; u.why = why; }
      }
      if (problem) ctx.needs.push({ section: 'Lock problems', name: p.name, email: p.email, problem: 'Locked seats row ' + L.row + ': ' + problem + ', so this lock was skipped.' });
      else ctx.lockTargets[p.id] = L.table;
    });
  }

  // ---------- Step 3: faculty ----------

  function couldNotSeat(ctx, p, why) {
    ctx.needs.push({ section: 'Could not seat', name: p.name, email: p.email || '', problem: why });
    (ctx.couldNot = ctx.couldNot || {})[p.id] = true;
  }

  // Spreads adult units so each table gets close to Adults per table, filling tables evenly:
  // faculty bringing family first (each at a table of their own), then other households, then new
  // faculty each with a mentor, then colleagues who asked for each other, then everyone else in
  // shuffle order.
  function seatAdults(ctx, board, units) {
    var T = ctx.tables.length, cap = Math.max(ctx.ev.adultsPerTable, Math.ceil(ctx.totalMembers / T));
    var remaining = sum(units.filter(function (u) { return u.table === null; }), function (u) { return u.members.length; });
    // In the Together sort, ctx.quota says how many fillers (faculty who come alone) each table
    // gets. Each one seated uses up one there.
    var quota = ctx.quota;
    function place(u, num, why) { board.addUnit(u, num); if (quota) quota[num] -= u.seats; remaining -= u.members.length; if (!u.why) u.why = why; }
    function emptyTables() { return ctx.tables.filter(function (tb) { return board.t[tb.num].adults === 0; }).length; }
    // Tables this unit may go to: room for all its seats, under the adult cap if possible, and an
    // empty table when the adults left are only just enough to give every table one.
    function candidates(u, extraSeats) {
      var list = ctx.tables.filter(function (tb) { return board.room(tb.num) >= u.seats + (extraSeats || 0); });
      // The family rule comes first; it gives way only when no table is left that keeps it.
      var own = board.familyFree(u, list);
      if (own.length) list = own;
      // Then the plan's tables only, unless none is left.
      var planned = quota ? list.filter(function (tb) { return quota[tb.num] >= u.seats; }) : list;
      if (planned.length) list = planned;
      var underCap = list.filter(function (tb) { return board.t[tb.num].adults + u.members.length <= cap; });
      if (underCap.length) list = underCap;
      var empty = emptyTables();
      if (empty > 0 && remaining - u.members.length < empty) {
        var e = list.filter(function (tb) { return board.t[tb.num].adults === 0; });
        if (e.length) list = e;
      }
      return list;
    }
    function friendsAt(u, num) { var n = 0; for (var id in u.wants) if (ctx.unitById[id].table === num) n++; return n; }
    function best(u, list) {
      var sameRule = ctx.isActive.sameFaculty;
      function key(tb) {
        var t = board.t[tb.num];
        return [-friendsAt(u, tb.num), sameRule && u.members.some(function (m) { return m.lastTable === tb.num; }) ? 1 : 0, t.adults, t.used, tb.rot];
      }
      var bestTb = null, bestKey = null;
      list.forEach(function (tb) {
        var k = key(tb);
        if (!bestKey || improvedAt(bestKey, k) >= 0) { bestTb = tb; bestKey = k; }
      });
      return bestTb;
    }
    function seat(u, why, list) {
      list = list || candidates(u);
      if (!list.length) { couldNotSeat(ctx, u.members[0], 'No table had ' + plural(u.seats, 'free seat') + ' for ' + u.name + (u.guests.length ? ' and their guests' : '') + '.'); return false; }
      place(u, best(u, list).num, why);
      return true;
    }
    function mentorAt(num) { return ctx.units.some(function (u) { return u.isMentor && u.table === num; }); }
    var pending = units.filter(function (u) { return u.table === null; }).sort(byKey);

    pending.filter(function (u) { return u.family; }).forEach(function (u) { seat(u, 'Bringing family, so the only faculty at this table'); });
    // The faculty left share the tables with no family at them, so the cap is worked out again.
    var familyTables = ctx.tables.filter(function (tb) { return board.t[tb.num].familyUnits > 0; }).length;
    if (familyTables && familyTables < T) cap = Math.max(ctx.ev.adultsPerTable, Math.ceil(remaining / (T - familyTables)));
    pending.filter(function (u) { return u.table === null && u.members.length > 1; }).forEach(function (u) { seat(u, 'Household'); });
    pending.filter(function (u) { return u.isNew; }).forEach(function (u) {
      if (u.table === null) {
        var withMentor = candidates(u).filter(function (tb) { return mentorAt(tb.num); });
        // A mentor's table over the adult cap still beats no mentor.
        if (!withMentor.length) withMentor = board.familyFree(u, ctx.tables.filter(function (tb) { return mentorAt(tb.num) && board.room(tb.num) >= u.seats; }));
        if (!seat(u, 'New faculty, seated with a mentor', withMentor.length ? withMentor : null)) return;
      }
      if (mentorAt(u.table)) return;
      var mentor = pending.filter(function (m) { return m.isMentor && m.table === null && board.room(u.table) >= m.seats; })[0];
      if (mentor) place(mentor, u.table, 'Mentor for ' + u.name);
      else ctx.notes.push('New faculty member ' + u.name + ' has no mentor at table ' + u.table + ': no mentor had a free seat there.');
    });
    pending.filter(function (u) { return u.table === null && Object.keys(u.wants).length; }).forEach(function (u) { seat(u, 'Spread across tables'); });
    pending.filter(function (u) { return u.table === null; }).forEach(function (u) { seat(u, 'Spread across tables'); });

    // A table left without an adult takes one from a table with two or more, when someone can move.
    // Someone sitting with a colleague they asked for (or share a last name with) moves last.
    ctx.tables.forEach(function (tb) {
      if (board.t[tb.num].adults > 0) return;
      var donor = units.filter(function (u) {
        return u.table !== null && !u.locked && !u.isNew && !u.isMentor && !u.family && board.t[u.table].adults - u.members.length >= 1 && board.room(tb.num) >= u.seats;
      }).sort(function (a, b) { return friendsAt(a, a.table) - friendsAt(b, b.table) || byKey(a, b); })[0];
      if (donor) { board.removeUnit(donor); board.addUnit(donor, tb.num); }
    });
    // Why lines for colleagues who ended up together.
    units.forEach(function (u) {
      if (u.table === null || u.why !== 'Spread across tables') return;
      var here = Object.keys(u.wants).map(function (id) { return ctx.unitById[id]; }).filter(function (v) { return v.table === u.table; });
      var asked = here.filter(function (v) { return u.asked[v.id]; }), same = here.filter(function (v) { return !u.asked[v.id] && u.sameName[v.id]; });
      if (asked.length) u.why = 'Asked to sit with ' + asked.map(function (v) { return v.name; }).join(', ');
      else if (same.length) u.why = 'Same last name as ' + same.map(function (v) { return v.name; }).join(', ');
    });
  }

  // ---------- Step 4: seats left for students ----------

  // How many more students each table takes, so every table's total is as even as possible: one
  // student at a time to the least full table, ties to the most seats left, then the rotation.
  function quotas(ctx, board, count) {
    var q = {}, left = count;
    ctx.tables.forEach(function (tb) { q[tb.num] = 0; });
    while (left > 0) {
      var bestTb = null, bestTotal = 0, bestRoom = 0;
      for (var i = 0; i < ctx.tables.length; i++) {
        var tb = ctx.tables[i], t = board.t[tb.num], total = t.used + q[tb.num], room = t.seats - total;
        if (room <= 0) continue;
        if (!bestTb || total < bestTotal || (total === bestTotal && (room > bestRoom || (room === bestRoom && tb.rot < bestTb.rot)))) { bestTb = tb; bestTotal = total; bestRoom = room; }
      }
      if (!bestTb) break;
      q[bestTb.num]++; left--;
    }
    return q;
  }

  // ---------- Step 5: the Mixed sort ----------

  // Deals each form in form order, students within a form in shuffle order, each to the table with
  // the fewest students of that form, ties to the table with the most seats left, then the rotation.
  function dealMixed(ctx, board, students) {
    var pending = students.filter(function (s) { return board.at[s.id] === undefined; });
    var q = quotas(ctx, board, pending.length);
    pending.sort(function (a, b) { return a.formIndex - b.formIndex || byKey(a, b); }).forEach(function (s) {
      var bestTb = null, bestN = 0;
      ctx.tables.forEach(function (tb) {
        if (q[tb.num] <= 0) return;
        var n = board.t[tb.num].form[s.form] || 0;
        if (!bestTb || n < bestN || (n === bestN && (q[tb.num] > q[bestTb.num] || (q[tb.num] === q[bestTb.num] && tb.rot < bestTb.rot)))) { bestTb = tb; bestN = n; }
      });
      if (!bestTb) { couldNotSeat(ctx, s, 'No table had a free seat. Add a table or seats in the Tables tab.'); return; }
      board.person(s, bestTb.num, 1); q[bestTb.num]--; s.why = 'Dealt by form';
    });
  }

  // ---------- Step 6: the Together sort ----------

  // Tables in room order, grouped by row. Neighbors are consecutive numbers in the same row.
  function runs(ctx, k) {
    var out = [], list = ctx.tables;
    for (var i = 0; i + k <= list.length; i++) {
      var ok = true;
      for (var j = 1; j < k && ok; j++) ok = list[i + j].row === list[i].row && list[i + j].num === list[i + j - 1].num + 1;
      if (ok) out.push(list.slice(i, i + k));
    }
    return out;
  }
  function neighborsInOneRow(nums, ctx) {
    var sorted = nums.slice().sort(function (a, b) { return a - b; });
    for (var i = 1; i < sorted.length; i++) {
      var a = ctx.tableByNum[sorted[i - 1]], b = ctx.tableByNum[sorted[i]];
      if (!a || !b || a.row !== b.row || b.num !== a.num + 1) return false;
    }
    return true;
  }

  // Groups students by the Together by column. Faculty whose Faculty list group matches sit with
  // that group. Faculty with no group are spread over the tables first, as in the Mixed sort.
  // Then the groups are poured into the tables in room order so that every table ends within one
  // person of the others (see pour). A group bigger than a table flows over neighboring tables in
  // one row; smaller groups sit whole. If that can't all hold, tables may differ by two people so
  // more groups stay whole, and SM Check says which group was split and why.
  function seatTogether(ctx, board, students, units) {
    var byLabel = {}, groups = [], label = ctx.model.together.label;
    students.filter(function (s) { return board.at[s.id] === undefined; }).sort(byKey).forEach(function (s) {
      var g = byLabel[SMRead.norm(s.group)];
      if (!g) { g = byLabel[SMRead.norm(s.group)] = { label: s.group, students: [], units: [], key: fnv(ctx.ev.seed + '|group|' + s.group) }; groups.push(g); }
      g.students.push(s);
    });
    // Faculty bringing family are seated first, while there are still tables with no faculty at
    // them. Their group (g.home) then sits at their table when it fits.
    var early = units.filter(function (u) { return u.table === null && u.family; });
    if (early.length) seatAdults(ctx, board, early);
    units.forEach(function (u) {
      for (var i = 0; i < u.members.length; i++) {
        var g = u.members[i].group && byLabel[SMRead.norm(u.members[i].group)];
        if (!g) continue;
        if (u.table === null) g.units.push(u);
        else if (u.family && !g.home) g.home = ctx.tableByNum[u.table];
        return;
      }
    });
    // A group whose advisor is at a family table sits there with them. Any other faculty of that
    // group can't join that table (the family rule), so they are seated like faculty with no group.
    groups.forEach(function (g) {
      if (g.home) g.units = [];
      g.units.forEach(function (u) { u.inGroup = true; });
      g.size = g.students.length + sum(g.units, function (u) { return u.seats; });
    });

    // Faculty with no group. Those who come alone (not a mentor or new) are "fillers": the plan
    // gives each table the number of them it needs, to have a faculty member and to even out the
    // tables, and seatAdults then picks which of them sits where. The others (households, mentors,
    // new faculty) are seated first. New faculty need a mentor at their table: when there are more
    // of them than mentors with no group, the rest wait for a seat the plan keeps next to a mentor
    // who sits with a group.
    var free = units.filter(function (u) { return u.table === null && !u.inGroup; });
    var fillers = free.filter(function (u) { return u.seats === 1 && !u.isNew && !u.isMentor; });
    var freeMentors = free.filter(function (u) { return u.isMentor; }).length;
    var groupMentors = groups.some(function (g) { return g.units.some(function (u) { return u.isMentor; }); });
    var waiting = groupMentors ? free.filter(function (u) { return u.isNew; }).sort(byKey).slice(freeMentors) : [];
    seatAdults(ctx, board, free.filter(function (u) { return waiting.indexOf(u) < 0 && fillers.indexOf(u) < 0; }));

    var plan = bestPour(ctx, board, groups, fillers.length, waiting.length);
    ctx.quota = applyPour(ctx, board, plan, label);
    seatAdults(ctx, board, fillers);
    ctx.quota = null;
    // New faculty who waited, and anyone the plan couldn't seat with their group.
    seatAdults(ctx, board, units.filter(function (u) { return u.table === null; }));
    balanceTogether(ctx, board, units);
    explainPour(ctx, plan, label);
  }

  // Tries fill levels from tightest to loosest: every table within one person of the others
  // ([even, even + 1], where even is everyone ÷ tables, rounded down), then within two
  // ([even, even + 2], then [even - 1, even + 1]). It stops at the first level where pour has no
  // problems; otherwise it takes the level with the fewest, the tighter one on a tie.
  function bestPour(ctx, board, groups, fillers, waiting) {
    var total = sum(ctx.tables, function (tb) { return board.t[tb.num].used; }) + sum(groups, function (g) { return g.size; }) + fillers + waiting;
    var even = Math.floor(total / ctx.tables.length), levels = [[even, even + 1], [even, even + 2], [even - 1, even + 1]], best = null, first = null;
    for (var i = 0; i < levels.length; i++) {
      var plan = pour(ctx, board, groups, Math.max(0, levels[i][0]), levels[i][1], fillers, waiting);
      if (!first) first = plan;
      if (!best || plan.problems.length < best.problems.length) best = plan;
      if (!best.problems.length) break;
    }
    best.tighter = first;
    return best;
  }

  // Works out, without seating anyone yet, how many people of each group sit at which table, and
  // how many fillers (faculty who come alone, see seatTogether) each table gets, so that every
  // table ends with between lo and hi people (never more than its Seats).
  //
  // It walks the tables in room order and fills each one to lo, like pouring water. "extra" is how
  // many people may still go over lo, once every table has lo. A table goes over lo only when that
  // fits a group exactly, or when the tables after it couldn't take the extra people otherwise.
  // At each table, in this order:
  //   0. a table with no faculty takes a group with faculty if one fits, else a filler;
  //   1. the group being poured (one too big for a table) carries on;
  //   2. one group that fills the table exactly, else two that do together, else one group and
  //      fillers for the last seat or two;
  //   3. the largest group that fits, when a group too big for a table is still to come (it fills
  //      the rest);
  //   4. fillers, when no group fits;
  //   5. otherwise a group starts pouring: the largest that still ends in this row of neighboring
  //      tables, else the smallest.
  // A group's faculty never go to a family table (the family rule), and go to its tables with no
  // faculty first. A seat is kept next to each mentor with a group for a new faculty member who
  // waited (see seatTogether). Fillers left at the end go where there is still room.
  function pour(ctx, board, groups, lo, hi, fillers, waiting) {
    var used = {}, adult = {}, family = {}, start = {}, quota = {};
    ctx.tables.forEach(function (tb) {
      var t = board.t[tb.num];
      used[tb.num] = start[tb.num] = t.used; adult[tb.num] = t.adults > 0; family[tb.num] = t.familyUnits > 0; quota[tb.num] = 0;
    });
    function loOf(tb) { return Math.min(lo, tb.seats); }
    function hiOf(tb) { return Math.min(hi, tb.seats); }
    // Neighbors are tables in the same row with consecutive numbers: "stretch" numbers each such
    // stretch of tables in room order.
    var stretch = {}, s = 0;
    ctx.tables.forEach(function (tb, i) {
      var prev = ctx.tables[i - 1];
      if (prev && (prev.row !== tb.row || tb.num !== prev.num + 1)) s++;
      stretch[tb.num] = s;
    });
    var total = sum(ctx.tables, function (tb) { return used[tb.num]; }) + sum(groups, function (g) { return g.size; }) + fillers + waiting;
    var extra = total - sum(ctx.tables, function (tb) { return Math.max(loOf(tb), used[tb.num]); });
    // A group that fits some table's Seats with the people there before the groups (and a seat for
    // faculty if it brings none) should stay whole; splitting it is a problem.
    function couldBeWhole(g) {
      return ctx.tables.some(function (tb) {
        return start[tb.num] + g.size + (!adult[tb.num] && !g.units.length ? 1 : 0) <= tb.seats && !(g.units.length && family[tb.num]);
      });
    }
    var pending = groups.slice().sort(function (a, b) { return b.size - a.size || a.key - b.key; });
    var parts = [], open = null, problems = [];
    groups.forEach(function (g) { g.part = null; });
    function partOf(g) {
      if (!g.part) { g.part = { g: g, pieces: [], how: 'whole' }; parts.push(g.part); }
      return g.part;
    }
    function seats(tb, n) {
      extra -= Math.max(0, used[tb.num] + n - loOf(tb)) - Math.max(0, used[tb.num] - loOf(tb));
      used[tb.num] += n;
    }
    // Fillers never go to a family table (the family rule).
    function fill(tb, n) { n = Math.min(n, fillers); if (n <= 0 || family[tb.num]) return; seats(tb, n); quota[tb.num] += n; fillers -= n; adult[tb.num] = true; }
    function put(g, tb, n) {
      var part = partOf(g), last = part.pieces[part.pieces.length - 1], piece = { num: tb.num, count: n, units: [] };
      if (last && stretch[last.num] !== stretch[tb.num]) part.crossed = true;
      part.pieces.push(piece);
      seats(tb, n);
      // Faculty with the group: all of them when the whole group sits here, else one to this
      // table if it has none and they fit. Never at a family table.
      if (!family[tb.num]) {
        var mine = g.units.filter(function (x) { return !x.planned; });
        if (n < g.size) mine = adult[tb.num] ? [] : mine.filter(function (x) { return x.seats <= n; }).slice(0, 1);
        mine.forEach(function (x) { x.planned = true; piece.units.push(x); adult[tb.num] = true; });
      }
      // A seat next to a mentor for a new faculty member who waited.
      if (waiting > 0 && piece.units.some(function (x) { return x.isMentor; }) && used[tb.num] < hiOf(tb)) { seats(tb, 1); waiting--; }
      pending = pending.filter(function (x) { return x !== g; });
    }
    // A group fits a table if it has room, keeping a seat for a filler when the table has no
    // faculty and the group brings none.
    function fitsHere(g, tb, room) {
      var forFaculty = !adult[tb.num] && !family[tb.num] && !g.units.length && fillers > 0 ? 1 : 0;
      return g.size + forFaculty <= room && !(g.units.length && family[tb.num]);
    }
    // Fillers that must stay for tables still to come with no faculty and no group bringing any.
    function spareFillers(i) {
      var bare = ctx.tables.slice(i + 1).filter(function (x) { return !adult[x.num] && !family[x.num]; }).length;
      var bringing = pending.filter(function (g) { return g.units.length; }).length;
      return Math.max(0, fillers - Math.max(0, bare - bringing));
    }

    ctx.tables.forEach(function (tb, i) {
      var later = ctx.tables.slice(i + 1);
      for (var guard = 0; guard < 100; guard++) {
        var overLater = sum(later, function (x) { return Math.max(0, hiOf(x) - Math.max(loOf(x), used[x.num])); });
        var toLo = Math.max(0, loOf(tb) - used[tb.num]);
        var room = Math.min(hiOf(tb) - used[tb.num], toLo + Math.max(0, extra));
        var need = Math.min(room, toLo + Math.max(0, extra - overLater));
        if (room <= 0) return;
        // 0. Faculty for a table with none.
        if (!adult[tb.num] && !family[tb.num] && !(open && open.g.units.some(function (u) { return !u.planned; })) &&
            !pending.some(function (g) { return g.units.length && fitsHere(g, tb, room); }) && fillers > 0) { fill(tb, 1); continue; }
        // 1. The group being poured carries on. It takes up to room when it couldn't otherwise end
        //    in this stretch of neighbors.
        if (open) {
          var stretchLo = sum(later.filter(function (x) { return stretch[x.num] === stretch[tb.num]; }), function (x) { return Math.max(0, loOf(x) - used[x.num]); });
          var n = open.left <= room ? open.left : open.left > need + stretchLo ? room : need;
          if (n <= 0) return;
          open.left -= n; put(open.g, tb, n);
          if (!open.left) open = null;
          continue;
        }
        if (need <= 0) return;
        if (!pending.length) { fill(tb, Math.min(need, fillers)); return; }
        var wantFaculty = !adult[tb.num] && !family[tb.num], usable = family[tb.num] ? 0 : spareFillers(i);
        function prefer(list) {
          function has(x, f) { return (x.length ? x : [x]).some(f); }
          return list.filter(function (x) { return has(x, function (g) { return g.home === tb; }); })[0] ||
            (wantFaculty && list.filter(function (x) { return has(x, function (g) { return g.units.length; }); })[0]) || list[0];
        }
        // 2. One group that fills the table exactly, else two, else one and a filler or two.
        var pick = prefer(pending.filter(function (g) { return fitsHere(g, tb, room) && g.size >= need; }));
        if (!pick) {
          var pairs = [];
          for (var a = 0; a < pending.length && pairs.length < 50; a++) {
            for (var b = a + 1; b < pending.length; b++) {
              var x = pending[a], y = pending[b], both = x.size + y.size;
              if (both >= need && both <= room && fitsHere(x, tb, room) && fitsHere(y, tb, room)) pairs.push([x, y]);
            }
          }
          var pair = prefer(pairs);
          if (pair) { put(pair[0], tb, pair[0].size); put(pair[1], tb, pair[1].size); continue; }
          var topped = prefer(pending.filter(function (g) { return fitsHere(g, tb, room) && g.size + Math.min(usable, 2) >= need; }));
          if (topped) { put(topped, tb, topped.size); fill(tb, need - topped.size); continue; }
        }
        // 3. The largest group that fits, when a bigger group will fill the rest.
        if (!pick && pending.some(function (g) { return !fitsHere(g, tb, hiOf(tb) - start[tb.num]); })) {
          pick = prefer(pending.filter(function (g) { return fitsHere(g, tb, room); }));
        }
        if (pick) { put(pick, tb, pick.size); continue; }
        // 4. Fillers when no group fits.
        if (usable >= need && !pending.some(function (g) { return fitsHere(g, tb, room); })) { fill(tb, need); return; }
        // 5. Start pouring a group: the largest that ends in this stretch, else the smallest.
        var inStretch = room + sum(later.filter(function (x) { return stretch[x.num] === stretch[tb.num]; }), function (x) { return Math.max(0, hiOf(x) - used[x.num]); });
        var g = pending.filter(function (x) { return x.size <= inStretch; })[0] || pending[pending.length - 1];
        partOf(g).how = 'poured';
        open = { g: g, left: g.size };
      }
    });
    // Anyone left (the tables had no room within the level) goes wherever Seats allow.
    if (open) { open.g.leftOver = open.left; pending.unshift(open.g); }
    pending.forEach(function (g) {
      var left = g.leftOver !== undefined ? g.leftOver : g.size;
      delete g.leftOver;
      partOf(g).how = 'seats';
      ctx.tables.forEach(function (tb) { var n = Math.min(left, tb.seats - used[tb.num]); if (n > 0) { put(g, tb, n); left -= n; } });
    });
    ctx.tables.forEach(function (tb) { if (fillers > 0) fill(tb, Math.min(fillers, hiOf(tb) - used[tb.num])); });
    // The group's faculty not yet given a table go to any of its tables with room for them, and a
    // mentor's table keeps a seat for a new faculty member who waited.
    parts.forEach(function (part) {
      part.g.units.forEach(function (u) {
        if (!u.planned) {
          var p = part.pieces.filter(function (x) { return !family[x.num] && x.count - sum(x.units, function (v) { return v.seats; }) >= u.seats; })[0];
          if (p) p.units.push(u);
        }
        u.planned = false;
      });
      var split = part.pieces.length > 1;
      if (part.how === 'seats') problems.push(part);
      else if (split && part.crossed) { part.how = 'rows'; problems.push(part); }
      else if (split && couldBeWhole(part.g)) { part.how = 'split'; problems.push(part); }
    });
    return { lo: lo, hi: hi, parts: parts, problems: problems, quota: quota };
  }

  // Seats each group where the plan says: its faculty at their tables, then its students, in
  // shuffle order, into the seats left at each of the group's tables. Returns how many fillers
  // each table gets, for seatAdults.
  function applyPour(ctx, board, plan, label) {
    plan.parts.forEach(function (part) {
      delete part.g.part;
      var g = part.g, why = label + ': ' + g.label, i = 0;
      part.pieces.forEach(function (p) {
        p.units.forEach(function (u) { if (u.table === null) { board.addUnit(u, p.num); u.why = why; } });
        var room = p.count - sum(p.units, function (u) { return u.seats; });
        for (var k = 0; k < room && i < g.students.length; k++, i++) { board.person(g.students[i], p.num, 1); g.students[i].why = why; }
      });
      for (; i < g.students.length; i++) {
        var tb = ctx.tables.filter(function (x) { return board.room(x.num) > 0; })[0];
        if (!tb) { couldNotSeat(ctx, g.students[i], 'No table had a free seat. Add a table or seats in the Tables tab.'); continue; }
        board.person(g.students[i], tb.num, 1); g.students[i].why = why;
      }
    });
    return plan.quota;
  }

  // After the Together sort: a table with students but no faculty takes a faculty member who sits
  // alone (no guests or household, not locked, not with a mentor or new colleague, not with their
  // group) from a table with two or more faculty. Then, while one table has two or more people more
  // than another, someone moves from the fuller to the emptier: such a faculty member (one not
  // sitting with a colleague they asked for first), or a student whose group already sits at both
  // tables (so no group is split any further).
  function balanceTogether(ctx, board, units) {
    function friendsAt(u) { var n = 0; for (var id in u.wants) if (ctx.unitById[id].table === u.table) n++; return n; }
    function movable(u) {
      return u.table !== null && !u.locked && !u.family && !u.isNew && !u.isMentor && !u.inGroup && u.seats === 1 && board.t[u.table].adults >= 2;
    }
    function byFriends(a, b) { return friendsAt(a) - friendsAt(b) || byKey(a, b); }
    function move(u, num) { board.removeUnit(u); board.addUnit(u, num); u.why = 'Spread across tables'; }
    ctx.tables.forEach(function (tb) {
      var t = board.t[tb.num];
      if (t.adults > 0 || t.students === 0 || t.used >= t.seats || t.familyUnits > 0) return;
      var donor = units.filter(movable).sort(function (a, b) { return friendsAt(a) - friendsAt(b) || board.t[b.table].used - board.t[a.table].used || byKey(a, b); })[0];
      if (donor) move(donor, tb.num);
    });
    var students = ctx.students.filter(function (x) { return !x.locked && board.at[x.id] !== undefined; }).sort(byKey);
    for (var round = 0; round < ctx.tables.length * 4; round++) {
      var order = ctx.tables.slice().sort(function (a, b) { return board.t[b.num].used - board.t[a.num].used || a.index - b.index; });
      var moved = false;
      for (var i = 0; i < order.length && !moved; i++) {
        for (var j = order.length - 1; j > i && !moved; j--) {
          var from = board.t[order[i].num], to = board.t[order[j].num];
          if (from.used - to.used < 2) break;
          if (to.used >= to.seats) continue;
          var u = to.familyUnits === 0 && units.filter(function (x) { return movable(x) && x.table === from.num; }).sort(byFriends)[0];
          if (u) { move(u, to.num); moved = true; break; }
          var there = {};
          students.forEach(function (x) { if (board.at[x.id] === to.num) there[x.group] = true; });
          var st = students.filter(function (x) { return board.at[x.id] === from.num && there[x.group]; })[0];
          if (st) { board.person(st, from.num, -1); board.person(st, to.num, 1); moved = true; }
        }
      }
      if (!moved) return;
    }
  }

  // What SM Check says about the plan: each group split when it could have sat at one table, or
  // split across rows, and why tables differ by two people when they do.
  function explainPour(ctx, plan, label) {
    function and(nums) { return nums.length > 1 ? nums.slice(0, -1).join(', ') + ' and ' + nums[nums.length - 1] : String(nums[0]); }
    function tablesOf(part) { return part.pieces.map(function (p) { return p.num; }).filter(function (n, i, all) { return all.indexOf(n) === i; }).sort(function (a, b) { return a - b; }); }
    plan.problems.forEach(function (part) {
      var name = label + ' "' + part.g.label + '"', nums = and(tablesOf(part));
      if (part.how === 'split') ctx.notes.push(name + ' (' + plural(part.g.size, 'person', 'people') + ') is split over tables ' + nums + ': keeping it at one table would leave the tables more than ' + plural(plan.hi - plan.lo, 'person', 'people') + ' apart.');
      else if (part.how === 'rows') ctx.notes.push(name + ' could not fit at neighboring tables in one row, so it is split across rows (tables ' + nums + ').');
      else ctx.notes.push(name + ' is at tables ' + nums + ': there were not enough seats to keep every table within two people of the others.');
    });
    var kept = plan.tighter === plan ? [] : plan.tighter.problems.filter(function (p) { return !plan.problems.some(function (q) { return q.g === p.g; }); });
    if (kept.length) {
      var names = kept.map(function (p) { return label + ' "' + p.g.label + '"'; });
      ctx.evenReason = 'Some tables have two more people than others so that ' + and(names) + (kept.length === 1 ? ' can sit at one table' : ' can each sit at one table') +
        ' (or in one row); keeping every table within one person would split ' + (kept.length === 1 ? 'it.' : 'them.');
    }
  }

  // ---------- Step 7: better seats ----------

  // Tries swapping two students at different tables, and moving a student to a table with a free
  // seat, keeping a change only if the rule results get better by rank. Goes through students in
  // shuffle order and stops when a round changes nothing (at most 100 rounds). Locked students
  // never move. In the Together sort, students only swap within their own group.
  function improve(ctx, board, students) {
    var active = ctx.active;
    if (!active.length) return;
    var movable = students.filter(function (s) { return !s.locked && board.at[s.id] !== undefined; }).sort(byKey);
    var together = ctx.ev.sort === 'Together';
    function score(num) { return scoreTable(board.t[num], active); }
    function sameFacts(a, b) { return a.form === b.form && a.genderKey === b.genderKey && a.bd === b.bd && a.waited === b.waited && a.lastTable === b.lastTable; }
    function swap(s, t) {
      var a = board.at[s.id], b = board.at[t.id];
      board.person(s, a, -1); board.person(t, b, -1); board.person(s, b, 1); board.person(t, a, 1);
    }
    function move(s, to) { var a = board.at[s.id]; board.person(s, a, -1); board.person(s, to, 1); }
    for (var round = 0; round < 100; round++) {
      var changed = false;
      for (var i = 0; i < movable.length; i++) {
        var s = movable[i], a = board.at[s.id], sa = score(a);
        if (allZero(sa)) continue;
        var done = false;
        for (var j = 0; j < movable.length && !done; j++) {
          var t = movable[j], b = board.at[t.id];
          if (b === a || sameFacts(s, t) || (together && s.group !== t.group)) continue;
          var before = add(sa, score(b));
          swap(s, t);
          var at = improvedAt(before, add(score(a), score(b)));
          if (at >= 0) { done = true; s.why = t.why = 'Swapped to meet rule ' + active[at].rank; }
          else swap(s, t);
        }
        if (!done && !together) {
          for (var k = 0; k < ctx.tables.length && !done; k++) {
            var to = ctx.tables[k].num;
            if (to === a || board.room(to) < 1 || board.t[a].used - board.t[to].used < 1) continue;
            var before2 = add(sa, score(to));
            move(s, to);
            var at2 = improvedAt(before2, add(score(a), score(to)));
            if (at2 >= 0) { done = true; s.why = 'Swapped to meet rule ' + active[at2].rank; }
            else move(s, a);
          }
        }
        if (done) changed = true;
      }
      if (!changed) break;
    }
  }

  // ---------- Step 8: waiters ----------

  function formAllowed(s, list) {
    return !list || list.indexOf(SMRead.norm(s.form)) >= 0 || list.indexOf(SMRead.norm(s.formRaw)) >= 0;
  }
  // Who waits first: the student who has waited the fewest times this school year, then one who
  // didn't wait at the last event, then shuffle order. Sort uses it, and so does taking a waiter
  // off the seating (nextInRole).
  function fairOrder(ctx) {
    var count = ctx.waiting.countById, last = ctx.waiting.lastIds;
    return function (a, b) { return (count[a.id] || 0) - (count[b.id] || 0) || (last[a.id] ? 1 : 0) - (last[b.id] ? 1 : 0) || byKey(a, b); };
  }
  // The student among `students` (prepared, coming) who would wait next in `role` ('Waiter' or
  // 'Assistant'): in a form that waits in that role, with no role yet, first by fairOrder. Null
  // when nobody can.
  function nextInRole(ctx, students, role) {
    var forms = role === 'Waiter' ? ctx.ev.waiterForms : ctx.ev.assistantForms;
    return students.filter(function (s) { return formAllowed(s, forms); }).sort(fairOrder(ctx))[0] || null;
  }
  // At each table, picks the waiters, then the assistants, in fairOrder.
  function pickWaiters(ctx, board, students) {
    var byTable = {};
    students.forEach(function (s) {
      s.role = '';
      var num = board.at[s.id];
      if (num !== undefined) (byTable[num] = byTable[num] || []).push(s);
    });
    var fairer = fairOrder(ctx);
    ctx.tables.forEach(function (tb) {
      var list = byTable[tb.num] || [];
      list.filter(function (s) { return formAllowed(s, ctx.ev.waiterForms); }).sort(fairer).slice(0, ctx.ev.waitersPerTable).forEach(function (s) { s.role = 'Waiter'; });
      list.filter(function (s) { return !s.role && formAllowed(s, ctx.ev.assistantForms); }).sort(fairer).slice(0, ctx.ev.assistantsPerTable).forEach(function (s) { s.role = 'Assistant'; });
    });
  }

  // ---------- The working list ----------

  // A guest's name in SM Seating: the name their host gave, or "Guest of <host>".
  function guestName(g) { return g.named ? g.name : 'Guest of ' + g.host.name; }
  // A host's guests as SM Seating has them (rows: guest rows with the host's email) against the
  // guests their answer says are coming (expected: the unit's guests of that host). Rows match
  // guests by name, and only the count decides: missing is the guests coming with no row (named
  // ones first), extra the rows past the count (rows no guest's name matches, from the bottom).
  function splitGuests(expected, rows) {
    var left = rows.slice(), unmatched = [];
    expected.forEach(function (g) {
      var k = SMRead.nameKey(guestName(g)), at = -1;
      for (var i = 0; i < left.length && at < 0; i++) if (SMRead.nameKey(left[i].name) === k) at = i;
      if (at >= 0) left.splice(at, 1); else unmatched.push(g);
    });
    var over = rows.length - expected.length, under = expected.length - rows.length;
    var extra = over > 0 ? left.slice(left.length - over) : [];
    return { missing: under > 0 ? unmatched.slice(0, under) : [], extra: extra };
  }

  function whyFor(u, m) {
    if (u.locked) return u.why;
    if (u.members.length > 1) return 'Household with ' + names(u.members.filter(function (x) { return x !== m; })) + (u.family ? ', the only faculty at this table' : '');
    return u.why || 'Spread across tables';
  }
  // One row per person (and per guest seat), as SM Seating shows it.
  function seatingRows(ctx, board) {
    var rows = [];
    ctx.units.forEach(function (u) {
      if (u.table === null) return;
      u.members.forEach(function (m) { rows.push({ table: u.table, tableText: String(u.table), name: m.name, kind: 'Faculty', form: '', role: '', email: m.email, locked: u.locked, why: whyFor(u, m), person: m }); });
      u.guests.forEach(function (g) { rows.push({ table: u.table, tableText: String(u.table), name: guestName(g), kind: 'Guest', form: '', role: '', email: g.host.email, locked: u.locked, why: 'Guest of ' + g.host.name, host: g.host }); });
    });
    ctx.students.forEach(function (s) {
      var num = board.at[s.id];
      if (num === undefined) return;
      rows.push({ table: num, tableText: String(num), name: s.name, kind: 'Student', form: s.form, role: s.role, email: s.email, locked: s.locked, why: s.why, person: s });
    });
    return rows;
  }

  // ---------- Sort ----------

  function sort(model) {
    var ctx = prepare(model), board = new Board(ctx);
    placeLocks(ctx, board);
    if (ctx.ev.sort === 'Together') seatTogether(ctx, board, ctx.students, ctx.units);
    else { seatAdults(ctx, board, ctx.units); dealMixed(ctx, board, ctx.students); }
    improve(ctx, board, ctx.students);
    pickWaiters(ctx, board, ctx.students);
    var rows = seatingRows(ctx, board);
    return finish(ctx, rows, true);
  }

  // ---------- Check (used by Sort and by Check again) ----------

  // Finds the person behind each SM Seating row: students and faculty by email (a student with no
  // email by name), guests by their host's email.
  function identify(ctx, rows) {
    var noEmail = ctx.students.filter(function (s) { return !s.email; });
    rows.forEach(function (r) {
      if (r.person || r.host) return;
      var kind = SMRead.norm(r.kind), email = SMRead.norm(r.email);
      if (kind === 'guest') r.host = ctx.adultById[email] || null;
      else if (kind === 'faculty') r.person = ctx.adultById[email] || null;
      else if (email) r.person = ctx.studentById[email] || null;
      else r.person = noEmail.filter(function (s) { return SMRead.nameKey(s.name) === SMRead.nameKey(r.name); })[0] || null;
    });
  }
  function where(r) { return r.row ? 'Row ' + r.row + ': ' : ''; }

  // Checks a seating against every hard limit and rule. Returns SM Check rows, counts and the
  // SM Needs you rows it adds.
  function check(ctx, rows, includeNotes) {
    identify(ctx, rows);
    var out = [], needs = [], board = new Board(ctx), seatsOf = {}, bad = { seat: [], inUse: [], over: [], adult: [], household: [], locks: [], roles: [] };
    // Coming with no seat, and seated but not coming (an answer that came after the Sort, say): one
    // SM Needs you row per person, with what to do on Seating (Dec 11). Someone Sort couldn't seat
    // is already under Could not seat, with why.
    var couldNot = ctx.couldNot || {};
    function waitingNeed(name, email) { needs.push({ section: 'Coming, no seat', name: name, email: email || '', problem: 'Coming, but has no seat. Seat them on Seating.' }); }
    function extraNeed(r) { needs.push({ section: 'Seated, not coming', name: r.name, email: r.email || '', problem: 'Seated at table ' + r.tableText + ', but not coming. Take them off on Seating.' }); }
    rows.forEach(function (r) {
      var tb = ctx.tableByNum[r.table];
      if (!tb) bad.inUse.push(where(r) + r.name + ' is at table "' + r.tableText + '", which is not in use.');
      var kind = SMRead.norm(r.kind);
      if (kind === 'guest') {
        if (!r.host) { bad.household.push(where(r) + 'guest "' + r.name + '" has no faculty host who is coming with the email "' + r.email + '".'); extraNeed(r); }
        if (tb) board.t[tb.num].used++;
        return;
      }
      var p = r.person;
      if (!p) {
        var known = SMRead.norm(r.email) && (ctx.allStudentById[SMRead.norm(r.email)] || ctx.allAdultById[SMRead.norm(r.email)]);
        bad.seat.push(where(r) + r.name + (known ? ' is not attending.' : ' is not anyone in Students or the faculty who are coming.'));
        extraNeed(r);
        if (tb) board.t[tb.num].used++;
        return;
      }
      (seatsOf[p.id] = seatsOf[p.id] || []).push(r);
      if (seatsOf[p.id].length > 1) { if (tb) board.t[tb.num].used++; return; }
      if (tb) board.person(p, tb.num, 1);
      var role = SMRead.norm(r.role);
      if (role && !(p.kind === 'Student' && (role === 'waiter' || role === 'assistant'))) bad.roles.push(where(r) + r.name + ': role "' + r.role + '" (roles are Waiter or Assistant, for students only).');
    });
    Object.keys(seatsOf).forEach(function (id) {
      var list = seatsOf[id];
      if (list.length > 1) bad.seat.push(list[0].name + ' is seated ' + list.length + ' times (' + list.map(function (r) { return r.row ? 'row ' + r.row : 'table ' + r.tableText; }).join(', ') + ').');
    });
    ctx.students.concat(ctx.adults).forEach(function (p) {
      if (seatsOf[p.id]) return;
      bad.seat.push(p.name + ' is coming but has no seat.');
      var u = ctx.unitOf[p.id];
      if (!couldNot[p.id] && !(u && u.members.some(function (m) { return couldNot[m.id]; }))) waitingNeed(p.name, p.email);
    });

    var adultsComing = ctx.adults.length;
    ctx.tables.forEach(function (tb) {
      var t = board.t[tb.num];
      if (t.used > t.seats) bad.over.push('Table ' + tb.num + ': ' + plural(t.used, 'person', 'people') + ' for ' + plural(t.seats, 'seat') + '.');
      if (t.used > 0 && t.adults === 0) bad.adult.push('Table ' + tb.num);
    });
    // Households and guests sit with their faculty member.
    ctx.units.forEach(function (u) {
      var tables = {};
      u.members.forEach(function (m) { if (seatsOf[m.id]) tables[seatsOf[m.id][0].table] = true; });
      if (Object.keys(tables).length > 1) bad.household.push('Household ' + u.name + ' is split across tables ' + Object.keys(tables).join(', ') + '.');
      u.members.forEach(function (m) {
        var mine = rows.filter(function (r) { return r.host === m; }), home = seatsOf[m.id] ? seatsOf[m.id][0].table : null;
        var expected = m.guestSeats;
        if (mine.length !== expected) bad.household.push(m.name + ' has ' + plural(expected, 'guest seat') + ' but ' + plural(mine.length, 'guest row') + ' in the list.');
        var split = splitGuests(u.guests.filter(function (g) { return g.host === m; }), mine);
        if (!u.members.some(function (x) { return couldNot[x.id]; })) split.missing.forEach(function (g) { waitingNeed(guestName(g), m.email); });
        split.extra.forEach(extraNeed);
        mine.forEach(function (r) { if (home !== null && r.table !== home) bad.household.push(where(r) + r.name + ' is at table ' + r.tableText + ', not with ' + m.name + ' at table ' + home + '.'); });
      });
    });
    // Faculty bringing family are the only faculty at their table.
    var familyIssues = [];
    if (ctx.ev.familyOwnTable) {
      ctx.tables.forEach(function (tb) {
        var here = ctx.units.filter(function (u) { return u.members.some(function (m) { return seatsOf[m.id] && seatsOf[m.id][0].table === tb.num; }); });
        var family = here.filter(function (u) { return u.family; });
        if (!family.length || here.length < 2) return;
        familyIssues.push('Table ' + tb.num + ': ' + family.map(function (u) { return u.name; }).join('; ') + ' (bringing family) with ' +
          (here.length > family.length ? here.filter(function (u) { return !u.family; }).map(function (u) { return u.name; }).join(', ') : 'each other'));
      });
    }
    Object.keys(ctx.lockTargets || {}).forEach(function (id) {
      var p = ctx.studentById[id] || ctx.adultById[id], at = seatsOf[id] ? seatsOf[id][0].table : null;
      if (at !== ctx.lockTargets[id]) bad.locks.push(p.name + ' is locked to table ' + ctx.lockTargets[id] + ' but sits at ' + (at === null ? 'no table' : 'table ' + at) + '.');
    });

    function row(rule, result, details) { out.push({ rule: rule, result: result, details: details }); }
    function hard(rule, list, okText) { row(rule, list.length ? 'Fail' : 'Pass', list.length ? list.join(' ') : okText); }
    hard('Everyone coming has exactly one seat', bad.seat, plural(ctx.students.length, 'student') + ' and ' + ctx.adults.length + ' faculty, each seated once.');
    hard('Everyone sits at a table in use', bad.inUse, 'All rows are at tables marked In use.');
    hard('No table holds more people than its Seats', bad.over, 'Every table is within its Seats.');
    if (adultsComing >= ctx.tables.length) hard('Every table has at least one adult', bad.adult.map(function (t) { return t + ' has no faculty.'; }), 'Every table has faculty.');
    else row('Every table has at least one adult', bad.adult.length ? 'Warning' : 'Pass', bad.adult.length ? 'Only ' + adultsComing + ' faculty for ' + plural(ctx.tables.length, 'table') + '. No faculty at: ' + bad.adult.join(', ') + '.' : 'Every table has faculty.');
    hard('Households and guests sit with their faculty member', bad.household, 'Every household and guest is at their faculty member\'s table.');
    if (ctx.ev.familyOwnTable) {
      var familyUnits = ctx.units.filter(function (u) { return u.family; }).length;
      row('Faculty bringing family are the only faculty at their table', familyIssues.length ? 'Warning' : 'Pass', familyIssues.length
        ? familyIssues.join('; ') + '.' + (familyUnits > ctx.tables.length ? ' There are ' + familyUnits + ' of them for ' + plural(ctx.tables.length, 'table') + '.' : '') + ' To let them share on purpose, set "Faculty bringing family" in Event to Shared.'
        : familyUnits ? plural(familyUnits, 'household') + ' bringing family, each the only faculty at their table.' : 'Nobody is bringing family.');
    }
    hard('Locked seats are honored', bad.locks, Object.keys(ctx.lockTargets || {}).length ? 'Every locked seat is honored.' : 'No locked seats.');
    hard('Roles are Waiter or Assistant, for students only', bad.roles, 'Every role is a student\'s Waiter or Assistant.');
    bad.adult.forEach(function (t) { needs.push({ section: 'Tables without an adult', name: t, email: '', problem: 'No faculty at this table. Move a faculty member here in SM Seating, or add one to Locked seats and Sort again.' }); });

    var totals = ctx.tables.map(function (tb) { return board.t[tb.num].used; }), most = Math.max.apply(null, totals), least = Math.min.apply(null, totals);
    row('Tables evenly filled (within one person)', most - least > 1 ? 'Warning' : 'Pass', most - least > 1 ? 'Most: ' + plural(most, 'person', 'people') + '; least: ' + least + '. ' + (most - least === 2 && ctx.evenReason ? ctx.evenReason : ctx.ev.sort === 'Together' ? 'The Together sort keeps groups whole first.' : 'Locks, seats or hand edits make it uneven.') : 'Every table has ' + (most > least ? least + ' or ' + plural(most, 'person', 'people') : plural(least, 'person', 'people')) + '.');

    // The rules, in rank order.
    var rulesNotMet = 0, byTable = {};
    rows.forEach(function (r) { if (r.person && ctx.tableByNum[r.table]) (byTable[r.table] = byTable[r.table] || []).push(r.person); });
    ctx.rules.forEach(function (rule) {
      var title = 'Rule ' + rule.rank + ': ' + rule.text + (rule.id === 'forms' || rule.id === 'perForm' ? ' (' + rule.value + ')' : '');
      if (rule.status !== 'active') { row(title, 'Not checked', rule.reason); return; }
      var issues = ruleIssues(ctx, board, rule, byTable, rows);
      if (issues.length) rulesNotMet++;
      row(title, issues.length ? 'Warning' : 'Pass', issues.length ? issues.join('; ') + '.' : rule.id === 'neighbors' ? 'Every split group sits at neighboring tables in one row.' : 'Met at every table.');
    });

    // Waiters: per form at this event and this year, and tables without one.
    var forms = ctx.model.forms, thisEvent = {}, year = {}, students = {}, waitedYear = {};
    rows.forEach(function (r) {
      if (!r.person || r.person.kind !== 'Student' || seatsOf[r.person.id][0] !== r) return;
      var f = r.person.form, role = SMRead.roleOf(r.role);
      students[f] = (students[f] || 0) + 1;
      thisEvent[f] = thisEvent[f] || { w: 0, a: 0 };
      if (role === 'Waiter') thisEvent[f].w++;
      if (role === 'Assistant') thisEvent[f].a++;
      var times = (ctx.waiting.countById[r.person.id] || 0) + (role ? 1 : 0);
      year[f] = (year[f] || 0) + times;
      if (times) waitedYear[f] = (waitedYear[f] || 0) + 1;
    });
    var most2 = 0;
    rows.forEach(function (r) { if (r.person && r.person.kind === 'Student') most2 = Math.max(most2, (ctx.waiting.countById[r.person.id] || 0) + (SMRead.roleOf(r.role) ? 1 : 0)); });
    row('Waiters at this event, by form', 'Pass', forms.filter(function (f) { return students[f]; }).map(function (f) { return f + ': ' + plural(thisEvent[f].w, 'waiter') + ', ' + plural(thisEvent[f].a, 'assistant'); }).join('; ') + '.');
    row('Waiting this school year, by form (this event included)', 'Pass', forms.filter(function (f) { return students[f]; }).map(function (f) { return f + ': ' + plural(year[f] || 0, 'time') + ', ' + (waitedYear[f] || 0) + ' of ' + plural(students[f], 'student'); }).join('; ') +
      '. Most times one student has waited since ' + ctx.waiting.since + ': ' + most2 + '.');
    var noWaiter = [];
    ctx.tables.forEach(function (tb) {
      var here = rows.filter(function (r) { return r.table === tb.num && r.person && r.person.kind === 'Student'; });
      if (!here.length) return;
      var w = here.filter(function (r) { return SMRead.roleOf(r.role) === 'Waiter'; }).length, a = here.filter(function (r) { return SMRead.roleOf(r.role) === 'Assistant'; }).length;
      if (w < ctx.ev.waitersPerTable || a < ctx.ev.assistantsPerTable) noWaiter.push('Table ' + tb.num + ': ' + plural(w, 'waiter') + ', ' + plural(a, 'assistant') + (includeNotes ? ' (not enough students from the Waiter or Assistant forms)' : ''));
    });
    row('Every table has its waiter and assistant', noWaiter.length ? 'Warning' : 'Pass', noWaiter.length ? noWaiter.join('; ') + '.' : 'Every table has ' + plural(ctx.ev.waitersPerTable, 'waiter') + ' and ' + plural(ctx.ev.assistantsPerTable, 'assistant') + '.');
    if (includeNotes) ctx.notes.forEach(function (n) { row('Sort couldn\'t do this', 'Warning', n); });

    var failures = out.filter(function (r) { return r.result === 'Fail'; }).length, warnings = out.filter(function (r) { return r.result === 'Warning'; }).length;
    return { rows: out, needs: needs, failures: failures, warnings: warnings, rulesNotMet: rulesNotMet };
  }

  // The exact tables and people where one rule is not met.
  function ruleIssues(ctx, board, rule, byTable, rows) {
    var out = [], v = rule.value;
    if (rule.id === 'neighbors') {
      var tablesOf = {};
      rows.forEach(function (r) { if (r.person && r.person.kind === 'Student' && ctx.tableByNum[r.table]) { var g = r.person.group; (tablesOf[g] = tablesOf[g] || {})[r.table] = true; } });
      Object.keys(tablesOf).sort().forEach(function (g) {
        var nums = Object.keys(tablesOf[g]).map(Number);
        if (nums.length > 1 && !neighborsInOneRow(nums, ctx)) out.push(g + ' at tables ' + nums.sort(function (a, b) { return a - b; }).join(', '));
      });
      return out;
    }
    ctx.tables.forEach(function (tb) {
      var t = board.t[tb.num], people = byTable[tb.num] || [];
      if (rule.id === 'forms') { var d = distinctForms(t); if (t.students > 0 && d < v) out.push('Table ' + tb.num + ': ' + plural(d, 'form')); }
      else if (rule.id === 'perForm') Object.keys(t.form).forEach(function (f) { if (t.form[f] > v) out.push('Table ' + tb.num + ': ' + t.form[f] + ' ' + f + (t.form[f] === 1 ? ' student' : ' students')); });
      else if (rule.id === 'tablemates') {
        var byLast = {};
        people.forEach(function (p) { if (p.lastTable !== null && p.lastTable !== undefined && p.pairsAs !== false) (byLast[p.lastTable] = byLast[p.lastTable] || []).push(p); });
        Object.keys(byLast).forEach(function (L) { if (byLast[L].length > 1) out.push('Table ' + tb.num + ': ' + names(byLast[L]) + ' (together at table ' + L + ' at ' + ctx.last.event + ')'); });
      }
      else if (rule.id === 'waited') { if (t.students > 0 && t.waited === 0) out.push('Table ' + tb.num + ': nobody has waited before'); }
      else if (rule.id === 'gender') { if (t.female === 1) out.push('Table ' + tb.num + ': one Female student'); if (t.male === 1) out.push('Table ' + tb.num + ': one Male student'); }
      else if (rule.id === 'boarding') { if (t.B + t.D >= 2 && (t.B === 0 || t.D === 0)) out.push('Table ' + tb.num + ': only ' + (t.B ? 'boarding' : 'day') + ' students'); }
      else if (rule.id === 'sameStudents' || rule.id === 'sameFaculty') {
        var kind = rule.id === 'sameStudents' ? 'Student' : 'Faculty';
        people.forEach(function (p) { if (p.kind === kind && p.lastTable === tb.num) out.push(p.name + ' (table ' + tb.num + ' again)'); });
      }
    });
    return out;
  }

  function finish(ctx, rows, fromSort) {
    var chk = check(ctx, rows, fromSort);
    return { ctx: ctx, rows: rows, check: chk, needs: ctx.needs.concat(chk.needs), fromSort: fromSort };
  }

  // Check again: reads the hand-edited SM Seating as the truth and checks it. Never moves anyone.
  function checkAgain(model, seating) {
    var ctx = prepare(model);
    ctx.lockTargets = {};
    ctx.locks.forEach(function (L) { ctx.lockTargets[L.person.id] = L.table; });
    var rows = seating.map(function (r) {
      return { row: r.row, table: r.table, tableText: r.tableText, name: r.name, kind: r.kind, form: r.form, role: SMRead.roleOf(r.role) || r.role, email: r.email, locked: r.locked, why: r.why };
    });
    return finish(ctx, rows, false);
  }

  return { fnv: fnv, prepare: prepare, Board: Board, scoreTable: scoreTable, improvedAt: improvedAt, sort: sort, check: check, checkAgain: checkAgain, neighborsInOneRow: neighborsInOneRow,
    nextInRole: nextInRole, guestName: guestName, splitGuests: splitGuests };
}());
