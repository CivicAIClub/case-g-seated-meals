// Generated from core/attendance.js by npm run bundle. Edit core/attendance.js, then rebuild.
/*
 * Seated Meals: who is coming to one meal.
 *
 * The People screen's logic, with no Sheets calls:
 *   - matchList() matches a typed or pasted list of names (Dr. Burns's chorus list, say) to the
 *     students and faculty, with the same name rules as Add a past event: an email, the preferred
 *     name, the legal name, either order ("Testwood, Avery"), and last name with a first initial.
 *     Each line comes back matched, not found, or matching more than one person (with the choices).
 *   - rowsFor() turns people into rows for Not attending or Locked seats, under that tab's own
 *     headers, adding a Meal header when the tab doesn't have one yet.
 *   - summary() is what the People screen shows: who's coming by form and kind, who is set aside
 *     and why, the Not coming list for this meal, the faculty who wrote they won't be at this
 *     meal (left out unless someone seats them anyway), and the faculty answers.
 * Main.gs reads the tabs, calls these, and does the writing.
 */
var SMAttendance = (function () {
  'use strict';

  var text = SMRead.text, norm = SMRead.norm;

  // ---------- Everyone a name can match ----------

  // Students and faculty as plain records, the shape matchName expects. Plain copies, so matchName
  // can keep its name keys on them without touching the model.
  function directory(model) {
    var out = [];
    model.students.forEach(function (s) {
      out.push({ kind: 'Student', id: s.id, email: s.email, name: s.name, form: s.form, shownFirst: s.shownFirst, legalFirst: s.legalFirst, last: s.last });
    });
    model.adults.forEach(function (a) {
      out.push({ kind: 'Faculty', id: a.id, email: a.email, name: a.name, form: '', shownFirst: a.shownFirst, legalFirst: a.legalFirst, last: a.last, otherNames: a.otherNames || [] });
    });
    return out;
  }
  // What the page needs to suggest names as someone types: id, name, and form or Faculty.
  function choices(model) {
    return directory(model).map(function (p) { return { id: p.id, name: p.name, what: p.kind === 'Faculty' ? 'Faculty' : p.form }; })
      .sort(function (a, b) { return SMRead.sortText(a.name.toLowerCase(), b.name.toLowerCase()); });
  }

  // ---------- Matching a pasted list ----------

  // One pasted line as a name (or an email). Cells pasted from a spreadsheet are joined with a
  // space; a bullet or number at the start and a class year at the end ("Avery Testwood '27") go.
  function cleanLine(line) {
    var cells = String(line).split('\t').map(text).filter(function (c) { return c !== ''; });
    var email = cells.filter(function (c) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c); })[0];
    if (email) return { email: email, name: cells.filter(function (c) { return c !== email; }).join(' ') };
    var s = cells.join(' ').replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').replace(/\s*['‘’]\d{2}\s*$/, '');
    return { email: '', name: text(s) };
  }
  // The lines of a pasted list. One name per line; a line with commas but no tabs is one name when
  // it has exactly one comma ("Testwood, Avery"), and a list of names otherwise.
  function lines(pasted) {
    var out = [];
    String(pasted || '').split(/\r?\n/).forEach(function (line) {
      if (text(line) === '') return;
      var commas = (line.match(/,/g) || []).length;
      if (line.indexOf('\t') < 0 && commas > 1) line.split(',').forEach(function (part) { if (text(part) !== '') out.push(part); });
      else out.push(line);
    });
    return out;
  }
  function brief(p) { return { id: p.id, name: p.name, what: p.kind === 'Faculty' ? 'Faculty' : p.form, email: p.email }; }

  // Matches every line of a pasted list. Returns { matched, notFound, ambiguous }:
  //   matched:   [{ typed, person }]           one person, by email or by name
  //   notFound:  [{ typed, closest: [people] }] nobody; up to three nearest names to pick from
  //   ambiguous: [{ typed, choices: [people] }] more than one person; the person picks
  // A person named twice is matched once. People are { id, name, what, email }.
  function matchList(pasted, model) {
    var people = directory(model), byEmail = {}, seen = {};
    var out = { matched: [], notFound: [], ambiguous: [] };
    people.forEach(function (p) { if (p.email && !byEmail[p.email.toLowerCase()]) byEmail[p.email.toLowerCase()] = p; });
    lines(pasted).forEach(function (line) {
      var c = cleanLine(line), typed = text(line).replace(/\t+/g, ' ');
      if (!c.email && !c.name) return;
      var hit = c.email ? byEmail[c.email.toLowerCase()] || null : null, m = null;
      if (!hit && c.name) {
        // Students first, then faculty, the way Add a past event matches.
        m = SMRead.matchName(c.name, people.filter(function (p) { return p.kind === 'Student'; }));
        if (!m.match && !m.ambiguous.length) {
          var f = SMRead.matchName(c.name, people.filter(function (p) { return p.kind === 'Faculty'; }));
          if (f.match || f.ambiguous.length) m = f;
        }
        hit = m.match;
      }
      if (hit) {
        if (seen[hit.id]) return;
        seen[hit.id] = true;
        out.matched.push({ typed: typed, person: brief(hit) });
      } else if (m && m.ambiguous.length) {
        out.ambiguous.push({ typed: typed, choices: m.ambiguous.map(brief) });
      } else {
        out.notFound.push({ typed: typed, closest: c.name ? SMRead.closestNames(c.name, people).map(brief) : [] });
      }
    });
    return out;
  }

  // ---------- Rows for Not attending and Locked seats ----------

  // Rows to add under a tab's headers. items are { Email, Name, Why, Meal, Table }, by header
  // name. Returns { addMeal: true when the tab needs a Meal header added first, header: the
  // headers to write under, rows: [[...]] }. A tab with no headers at all gets the usual ones.
  function rowsFor(tab, values, items) {
    var defaults = SMRead.setupDefaults()[tab][0];
    var headers = values && values.length ? values[0].map(text) : defaults.slice();
    if (!headers.some(function (h) { return h !== ''; })) headers = defaults.slice();
    while (headers.length && headers[headers.length - 1] === '') headers.pop();
    var at = function (name) { return headers.map(norm).indexOf(norm(name)); };
    var addMeal = at('Meal') < 0 && items.some(function (it) { return text(it.Meal) !== ''; });
    if (addMeal) headers.push('Meal');
    var rows = items.map(function (it) {
      var row = headers.map(function () { return ''; });
      Object.keys(it).forEach(function (k) { var i = at(k); if (i >= 0) row[i] = it[k] === undefined || it[k] === null ? '' : it[k]; });
      return row;
    });
    return { addMeal: addMeal, header: headers, rows: rows };
  }

  // A row of Not attending for a person this meal (meal is the meal's name) or every meal ('').
  function notComingItem(person, why, meal) {
    return { Email: person.email || '', Name: person.name, Why: typeof why === 'string' || typeof why === 'number' ? text(why) : '', Meal: text(meal) };
  }

  // ---------- The People screen ----------

  // Not attending rows for this meal, each with the person it matched (or nobody).
  function notComing(values, model) {
    var people = directory(model), byEmail = {}, byName = {};
    people.forEach(function (p) {
      if (p.email) byEmail[p.email.toLowerCase()] = p;
      byName[SMRead.nameKey(p.name)] = byName[SMRead.nameKey(p.name)] || p;
      byName[SMRead.nameKey(p.legalFirst + ' ' + p.last)] = byName[SMRead.nameKey(p.legalFirst + ' ' + p.last)] || p;
    });
    return SMRead.readNotAttending(values, model.event).filter(function (r) { return SMRead.forMeal(r, model.event.name); }).map(function (r) {
      var p = r.email ? byEmail[r.email.toLowerCase()] : byName[SMRead.nameKey(r.name)];
      return { row: r.row, email: r.email, name: p ? p.name : r.name || r.email, what: p ? (p.kind === 'Faculty' ? 'Faculty' : p.form) : '',
        why: r.why, every: text(r.meal) === '', found: !!p, id: p ? p.id : '' };
    });
  }
  // A short date from a form timestamp, for "newest answer".
  function dayOf(ms) {
    if (isNaN(ms)) return '';
    var d = new Date(ms);
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
  }
  // What a faculty item in SM Needs you can be fixed with on the page: 'notComing' (the person
  // says they won't be there), or 'faculty' (open the Faculty tab).
  function fixFor(problem) {
    if (/add them to Not attending/i.test(problem)) return 'notComing';
    return 'faculty';
  }

  // Everything the People screen shows. ctx is SMSeat.prepare(model) (who is coming after Not
  // attending and the Festival Chorus), and values is the Not attending tab.
  function summary(model, ctx, values) {
    var ev = model.event, forms = model.forms, byForm = {}, coming = {};
    forms.forEach(function (f) { byForm[f] = 0; });
    ctx.students.forEach(function (s) { byForm[s.form] = (byForm[s.form] || 0) + 1; coming[s.id] = true; });
    ctx.adults.forEach(function (a) { coming[a.id] = true; });
    var guests = 0, families = [];
    ctx.units.forEach(function (u) {
      guests += u.guests.length;
      if (u.guests.length || u.members.length > 1) {
        families.push({ name: u.members.map(function (m) { return m.name; }).join(' and '), guests: u.guests.length, spouse: u.members.length > 1 });
      }
    });
    families.sort(function (a, b) { return SMRead.sortText(a.name, b.name); });

    var list = notComing(values, model);
    var otherSeasons = model.needs.filter(function (n) { return /^Has no .* row in Students/.test(n.problem); }).length;
    var chorus = model.adults.filter(function (a) { return a.chorus && a.answered && !/^n/.test(norm(a.answer.attend)); }).length;
    var answered = model.adults.filter(function (a) { return a.answered; });
    var newest = NaN;
    answered.forEach(function (a) { if (!isNaN(a.answer.time) && !(a.answer.time <= newest)) newest = a.answer.time; });
    var noAnswer = model.hasFacultyList ? model.adults.filter(function (a) { return a.onList && !a.answered; }).map(function (a) { return { id: a.id, name: a.name, seated: !!coming[a.id] }; }) : null;
    if (noAnswer) noAnswer.sort(function (a, b) { return SMRead.sortText(a.name, b.name); });

    // Faculty items from SM Needs you, worked out now so they follow the tabs: anything about a
    // faculty member (or a Faculty list row) that a person has to look at.
    var adultIds = {};
    model.adults.forEach(function (a) { adultIds[a.id] = a; });
    // Faculty who wrote they won't be here have a list of their own (away, below), so their
    // "Left out" rows aren't repeated here.
    var items = ctx.needs.filter(function (n) {
      if (/^Left out: wrote/.test(n.problem)) return false;
      return n.section === 'Data problems' && ((n.email && adultIds[n.email.toLowerCase()]) || /^(Faculty list row|Answered the faculty form|Colleague|Guest|Named|On Faculty list|Said|Question)/.test(n.problem));
    }).map(function (n) {
      var a = n.email ? adultIds[n.email.toLowerCase()] : null;
      var fix = fixFor(n.problem);
      return { name: n.name, id: a ? a.id : '', problem: n.problem, fix: fix === 'notComing' && !(a && coming[a.id]) ? 'faculty' : fix };
    });

    // Faculty who answered Yes for the year but wrote that they won't be at this meal (SMRead's
    // awayNote), in their latest answer or an earlier one (earlier: the date of that answer, or
    // true when it has none): left out unless someone chose "Seat them anyway" for this meal.
    var away = model.adults.filter(function (a) { return a.away; }).map(function (a) {
      return { id: a.id, name: a.name, note: a.away, seated: !!a.seatedAnyway, earlier: a.awayFrom ? a.awayFrom.date || true : false };
    }).sort(function (a, b) { return SMRead.sortText(a.name, b.name); });

    return {
      coming: { students: ctx.students.length, faculty: ctx.adults.length, guests: guests, byForm: byForm, forms: forms },
      setAside: { otherSeasons: otherSeasons, season: model.season.label, notComing: list.filter(function (r) { return r.found; }).length, chorus: ev.chorus === 'Seat' ? 0 : chorus, chorusSeated: ev.chorus === 'Seat' ? chorus : 0,
        away: away.filter(function (a) { return !a.seated; }).length },
      notComing: list,
      away: away,
      faculty: { answered: answered.length, newest: dayOf(newest), hasList: model.hasFacultyList, noAnswer: noAnswer, seatNoAnswer: ev.facultyNoAnswer === 'Seat', families: families, items: items },
      meal: ev.name
    };
  }

  // ---------- Waiters ----------

  // Waiters and assistants at this meal by form, and the year so far: how many of the students
  // coming have waited 0, 1, or 2 or more times this school year, counting this meal. seat is
  // SMMoves.people() (everyone in SM Seating).
  function waiters(model, seat) {
    var ev = model.event, byForm = {}, here = {}, any = false;
    model.forms.forEach(function (f) { byForm[f] = { waiters: 0, assistants: 0 }; });
    seat.forEach(function (p) {
      if (!p.role || norm(p.kind) === 'faculty' || norm(p.kind) === 'guest') return;
      var f = byForm[p.form] || (byForm[p.form] = { waiters: 0, assistants: 0 });
      if (p.role === 'Waiter') f.waiters++; else f.assistants++;
      if (p.key) here[p.key] = true;
      any = true;
    });
    var summary = SMHistory.waiterSummary(model.waiterHistory, ev.date), year = { none: 0, once: 0, more: 0 };
    seat.forEach(function (p) {
      if (norm(p.kind) === 'faculty' || norm(p.kind) === 'guest' || !p.key) return;
      var n = (summary.countById[p.key] || 0) + (here[p.key] ? 1 : 0);
      if (n === 0) year.none++; else if (n === 1) year.once++; else year.more++;
    });
    return { byForm: byForm, any: any, year: year, since: summary.since };
  }

  return { waiters: waiters, directory: directory, choices: choices, lines: lines, cleanLine: cleanLine, matchList: matchList, rowsFor: rowsFor, notComingItem: notComingItem, notComing: notComing, summary: summary };
}());
