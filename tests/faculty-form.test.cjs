'use strict';
// The faculty form Mr. Gibbs sends: its questions, its answer choices and its skips. Covers the
// Festival Chorus question, the guest choices, faculty spouses, "Other", the new-faculty answers,
// names typed as "Last name, first initial", emails typed with a typo, and the rule that someone
// bringing family is the only faculty at their table. Every name is invented and every email ends
// in @example.org.
const test = require('node:test');
const assert = require('node:assert/strict');
const { core, student, formAnswer, workbook, FORM_HEADERS } = require('./helpers/fixtures.cjs');
const { SMRead, SMSeat, SMOutput } = core;

const SPOUSE = 'My faculty spouse will join me', ONE = '1 non-faculty family member', TWO = '2 non-faculty family member';
const NEW = 'I am new to Pomfret', MENTOR = 'Please pair me with a new member of the faculty', NEITHER = 'I prefer to sit with family or a veteran colleague';

const students = [];
for (let i = 0; i < 48; i++) students.push(student('Kid' + i, 'Testwood' + i, { yog: 2027 + (i % 4) }));

function tabsFor(faculty, o = {}) { return workbook(Object.assign({ students, faculty, facultyHeaders: FORM_HEADERS, tableCount: 6 }, o)); }
function read(faculty, o = {}) { return SMRead.readWorkbook(tabsFor(faculty, o)); }
function byName(model) { const by = {}; model.adults.forEach(a => { by[a.name] = a; }); return by; }
function needsFor(model, name) { return [...model.needs.filter(n => n.name === name).map(n => n.problem)]; }
function checkRow(result, rule) { return result.check.rows.find(r => r.rule === rule); }
// The faculty units at each table of a sort result, as lists of names.
function facultyAt(result) {
  const at = {};
  result.rows.filter(r => r.kind === 'Faculty').forEach(r => { (at[r.table] = at[r.table] || []).push(r.name); });
  return at;
}
const FAMILY_RULE = 'Faculty bringing family are the only faculty at their table';

// ---------- Finding the questions ----------

test('every question of the form is found by its header', () => {
  const c = SMRead.columnsOf('Faculty', [FORM_HEADERS], SMRead.readEvent(SMRead.setupDefaults()['Event']));
  assert.deepEqual({ ...c.idx }, { Timestamp: 0, Email: 1, Name: 2, Attend: 3, Chorus: 4, Guests: -1, 'Guest seats': 5, 'Other needs': 6, Colleagues: 7, New: 8 });
});

test('the guest question is found with the blank lines the form has in front of it', () => {
  const headers = FORM_HEADERS.slice();
  headers[5] = '\n\nHow many family guests will join you?';
  const by = byName(read([formAnswer('Alpha, A', { guests: TWO })], { facultyHeaders: headers }));
  assert.equal(by['Alpha, A'].guestSeats, 2);
});

test('a spreadsheet set up before the form changed still finds the new headers', () => {
  // Its Event tab still has the first draft's keywords in the "Column:" rows.
  const event = { 'Column: Faculty Name': 'Your name', 'Column: Faculty Attend': 'attend', 'Column: Faculty Guest seats': 'seats should we save' };
  const model = read([formAnswer('Alpha, A', { guests: ONE }), formAnswer('Beta, B', { attend: 'NO' })], { event }), by = byName(model);
  assert.equal(by['Alpha, A'].attending, true);
  assert.equal(by['Alpha, A'].guestSeats, 1);
  assert.equal(by['Beta, B'].attending, false);
});

// ---------- Participation and the Festival Chorus ----------

test('NO to seated meals is not seated; YES is', () => {
  const by = byName(read([formAnswer('Alpha, A'), formAnswer('Beta, B', { attend: 'NO', chorus: '', guests: '', colleagues: '', newText: '' })]));
  assert.equal(by['Alpha, A'].attending, true);
  assert.equal(by['Beta, B'].attending, false);
});

test('Festival Chorus members are not seated, and the finish message says how many', () => {
  const model = read([formAnswer('Alpha, A', { chorus: 'YES' }), formAnswer('Beta, B', { chorus: 'YES' }), formAnswer('Gamma, G')]), by = byName(model);
  assert.equal(by['Alpha, A'].attending, false);
  assert.equal(by['Alpha, A'].chorus, true);
  assert.equal(by['Gamma, G'].attending, true);
  assert.ok(model.warnings.includes('Faculty: 2 in the Festival Chorus, so not seated. To seat them at another dinner, set "Festival Chorus" in Event to Seat.'));
  assert.deepEqual(needsFor(model, 'Alpha, A'), [], 'singing is not a problem to fix');
  const rows = SMSeat.sort(model).rows;
  assert.ok(!rows.some(r => r.name === 'Alpha, A' || r.name === 'Beta, B'));
  assert.match(SMOutput.sortMessage(model, SMSeat.sort(model)), /2 in the Festival Chorus, so not seated/);
});

test('a chorus member who asked for guest seats is flagged, since their family has no host at a table', () => {
  const model = read([formAnswer('Alpha, A', { chorus: 'YES', guests: TWO }), formAnswer('Gamma, G')]);
  assert.deepEqual(needsFor(model, 'Alpha, A'), ['Is in the Festival Chorus, so not seated, but asked for 2 guest seats. No seat is held for their family. Ask them what their family will do.']);
  assert.ok(!SMSeat.sort(model).rows.some(r => r.kind === 'Guest'));
});

test('an answer with no email at all is matched to the Faculty list by name the same way', () => {
  const list = [['Jonathan Brightwater', 'jon.brightwater@example.org', '']];
  const row = formAnswer('Brightwater, J'); row[1] = '';
  const model = read([row], { list });
  assert.equal(model.adults.length, 1);
  assert.equal(model.adults[0].answered, true);
  assert.deepEqual(needsFor(model, 'Jonathan Brightwater'), ['Faculty row 2 has no email. Matched to Jonathan Brightwater by name, so their list email is used.']);
});

test('with "Festival Chorus" set to Seat, chorus members are seated like everyone else', () => {
  const model = read([formAnswer('Alpha, A', { chorus: 'YES' }), formAnswer('Gamma, G')], { event: { 'Festival Chorus': 'Seat' } });
  assert.equal(byName(model)['Alpha, A'].attending, true);
  assert.ok(!model.warnings.some(w => /Festival Chorus/.test(w)));
  assert.ok(SMSeat.sort(model).rows.some(r => r.name === 'Alpha, A'));
});

test('a "Festival Chorus" setting that is neither choice falls back to Don\'t seat and says so', () => {
  const model = read([formAnswer('Alpha, A', { chorus: 'YES' })], { event: { 'Festival Chorus': 'maybe' } });
  assert.equal(byName(model)['Alpha, A'].attending, false);
  assert.ok(model.warnings.some(w => /^Event "Festival Chorus": "maybe" is not Seat or Don't seat, so the default "Don't seat" was used\.$/.test(w)));
});

// ---------- How many family guests ----------

test('each guest choice holds the seats it says, with nothing for a person to fix', () => {
  const model = read([formAnswer('Alpha, A'), formAnswer('Beta, B', { guests: ONE }), formAnswer('Gamma, G', { guests: TWO })]), by = byName(model);
  assert.equal(by['Alpha, A'].guestSeats, 0);
  assert.equal(by['Beta, B'].guestSeats, 1);
  assert.equal(by['Gamma, G'].guestSeats, 2);
  assert.deepEqual([...model.needs.filter(n => n.section === 'Data problems')], []);
  const out = SMOutput.allTabs(model, SMSeat.sort(model), true);
  assert.equal(out['SM By table'].rows.filter(r => r[0] === 'Guest of Gamma, G').length, 2, 'the form doesn\'t ask who, so guests are listed by their host');
  assert.equal(out['SM Faculty'].rows.find(r => r[0] === 'Beta, B')[2], '1 more guest seat');
});

test('"Other" holds no seat and puts their own words in SM Needs you', () => {
  const model = read([formAnswer('Alpha, A', { guests: 'Other', other: 'My parents are visiting, 4 of us' })]), a = model.adults[0];
  assert.equal(a.guestSeats, 0);
  assert.deepEqual(needsFor(model, 'Alpha, A'), ['Chose "Other" for guests and wrote: "My parents are visiting, 4 of us". No guest seat was held. ' +
    'To hold seats, change the guest answer in their Faculty row to a number (for example 3) and Sort again.']);
});

test('a number typed over the guest answer holds that many seats', () => {
  const model = read([formAnswer('Alpha, A', { guests: '3', other: 'My parents are visiting, 4 of us' })]);
  assert.equal(model.adults[0].guestSeats, 3);
  assert.deepEqual(needsFor(model, 'Alpha, A'), []);
});

test('a guest answer that is none of the choices is read as blank and reported', () => {
  const model = read([formAnswer('Alpha, A', { guests: 'a few' })]);
  assert.equal(model.adults[0].guestSeats, 0);
  assert.deepEqual(needsFor(model, 'Alpha, A'), ['Guest seats answer "a few" is not a number, so it was read as blank.']);
});

// ---------- Faculty spouses ----------

test('"My faculty spouse will join me" makes a household with the colleague who shares the last name', () => {
  for (const second of [SPOUSE, 'No Guests']) {
    const model = read([formAnswer('Smithson, J', { email: 'jane.smithson@example.org', guests: SPOUSE }),
      formAnswer('Smithson, P', { email: 'pat.smithson@example.org', guests: second }), formAnswer('Gamma, G')]), by = byName(model);
    assert.deepEqual([...by['Smithson, J'].householdIds], ['pat.smithson@example.org'], second);
    assert.deepEqual([...by['Smithson, P'].householdIds], ['jane.smithson@example.org'], second + ' (both ways)');
    assert.equal(by['Smithson, J'].guestSeats, 0, 'a faculty spouse is not a guest seat');
    assert.deepEqual([...model.needs.filter(n => n.section === 'Data problems')], [], second);
    const at = facultyAt(SMSeat.sort(model));
    assert.ok(Object.values(at).some(names => names.length === 2 && names.includes('Smithson, J') && names.includes('Smithson, P')));
  }
});

test('a faculty spouse on the Faculty list who skipped the form is seated with their partner', () => {
  const list = [['Jane Smithson', 'jane.smithson@example.org', ''], ['Pat Smithson', 'pat.smithson@example.org', '']];
  const model = read([formAnswer('Smithson, J', { email: 'jane.smithson@example.org', guests: SPOUSE })], { list }), by = byName(model);
  assert.equal(by['Pat Smithson'].attending, true);
  assert.deepEqual(needsFor(model, 'Pat Smithson'), ['Named by Jane Smithson as joining them, so seated together, but didn\'t answer the form.']);
});

test('a faculty spouse who answered NO, or who sings in the Festival Chorus, is not seated, and SM Needs you says why', () => {
  const no = read([formAnswer('Smithson, J', { guests: SPOUSE }), formAnswer('Smithson, P', { attend: 'NO' })]);
  assert.deepEqual(needsFor(no, 'Smithson, J'), ['Smithson, J named Smithson, P as joining, but Smithson, P answered No, so Smithson, P is not seated.']);
  const sings = read([formAnswer('Smithson, J', { guests: SPOUSE }), formAnswer('Smithson, P', { chorus: 'YES' })]);
  assert.deepEqual(needsFor(sings, 'Smithson, J'), ['Smithson, J named Smithson, P as joining, but Smithson, P is in the Festival Chorus, so Smithson, P is not seated.']);
  assert.deepEqual([...byName(sings)['Smithson, J'].householdIds], []);
});

test('when nobody shares the last name, the spouse can\'t be found and a person is asked', () => {
  const model = read([formAnswer('Smithson, J', { guests: SPOUSE }), formAnswer('Rivera, L')]);
  assert.deepEqual([...byName(model)['Smithson, J'].householdIds], []);
  assert.deepEqual(needsFor(model, 'Smithson, J'), ['Said a faculty spouse is joining, but nobody else on the faculty has the last name Smithson, ' +
    'so the form can\'t tell who. To seat them together, add both to Locked seats at the same table.']);
});

test('with three who share a last name, the two who both said spouse are paired; otherwise a person is asked', () => {
  const paired = read([formAnswer('Smithson, J', { guests: SPOUSE }), formAnswer('Smithson, P', { guests: SPOUSE }), formAnswer('Smithson, T')]), by = byName(paired);
  assert.deepEqual([...by['Smithson, J'].householdIds], ['smithson.p@example.org']);
  assert.deepEqual([...by['Smithson, T'].householdIds], []);
  const unclear = read([formAnswer('Smithson, J', { guests: SPOUSE }), formAnswer('Smithson, P'), formAnswer('Smithson, T')]);
  assert.deepEqual([...byName(unclear)['Smithson, J'].householdIds], []);
  assert.match(needsFor(unclear, 'Smithson, J')[0], /^Said a faculty spouse is joining, but more than one other faculty member has the last name Smithson \(Smithson, P, Smithson, T\), so the form can't tell who\./);
});

test('a faculty couple who sat together last time is not a repeat-tablemate warning', () => {
  const history = [['Sundial 2026', '2026-09-09', 'smithson.j@example.org', 'Smithson, J', 38], ['Sundial 2026', '2026-09-09', 'smithson.p@example.org', 'Smithson, P', 38]];
  const faculty = [formAnswer('Smithson, J', { guests: SPOUSE, colleagues: '', newText: '' }), formAnswer('Smithson, P', { guests: SPOUSE, colleagues: '', newText: '' })];
  for (const n of ['Alpha, A', 'Beta, B', 'Gamma, G', 'Delta, D']) faculty.push(formAnswer(n));
  const result = SMSeat.sort(read(faculty, { seatingHistory: history }));
  assert.ok(Object.values(facultyAt(result)).some(names => names.includes('Smithson, J') && names.includes('Smithson, P')), 'still seated together');
  assert.equal(checkRow(result, 'Rule 3: Nobody sits with a tablemate from the last event').result, 'Pass');
  // Someone else from their old table at the same table again is still caught.
  history.push(['Sundial 2026', '2026-09-09', 'alpha.a@example.org', 'Alpha, A', 38]);
  const model = read(faculty, { seatingHistory: history, locks: [['alpha.a@example.org', '', 1, ''], ['smithson.j@example.org', '', 1, '']] });
  const row = checkRow(SMSeat.sort(model), 'Rule 3: Nobody sits with a tablemate from the last event');
  assert.equal(row.result, 'Warning');
  assert.match(row.details, /^Table 1: (Alpha, A, Smithson, J|Smithson, J, Alpha, A) \(together at table 38 at Sundial 2026\)\.?/);
});

// ---------- New faculty ----------

test('the three new-faculty answers are read: new, glad to be paired, or neither', () => {
  const by = byName(read([formAnswer('Alpha, A', { newText: NEW }), formAnswer('Beta, B', { newText: MENTOR }), formAnswer('Gamma, G', { newText: NEITHER }), formAnswer('Delta, D', { newText: '' })]));
  assert.deepEqual([by['Alpha, A'].isNew, by['Alpha, A'].isMentor], [true, false]);
  assert.deepEqual([by['Beta, B'].isNew, by['Beta, B'].isMentor], [false, true]);
  assert.deepEqual([by['Gamma, G'].isNew, by['Gamma, G'].isMentor], [false, false]);
  assert.deepEqual([by['Delta, D'].isNew, by['Delta, D'].isMentor], [false, false]);
});

test('a new faculty member is seated with someone who asked to be paired with one', () => {
  const faculty = [formAnswer('Alpha, A', { newText: NEW }), formAnswer('Beta, B', { newText: MENTOR })];
  for (const n of ['Gamma, G', 'Delta, D', 'Epsilon, E', 'Zeta, Z', 'Eta, H', 'Theta, T']) faculty.push(formAnswer(n));
  const at = facultyAt(SMSeat.sort(read(faculty)));
  assert.ok(Object.values(at).some(names => names.includes('Alpha, A') && names.includes('Beta, B')));
});

// ---------- Colleagues (a required question, so people with nobody in mind still type something) ----------

test('answers that mean nobody ask for nobody and need no one', () => {
  ['None', 'none', 'N/A', 'No preference', 'no pref', 'Anyone', 'Anyone is fine', 'No one in particular', 'x', '-', 'Happy to sit with anyone'].forEach((typed, i) => {
    const model = read([formAnswer('Alpha' + i + ', A', { colleagues: typed })]), a = model.adults[0];
    assert.deepEqual([...a.colleagueIds], [], typed);
    assert.deepEqual(needsFor(model, a.name), [], typed);
  });
});

test('colleague answers that say "anyone" in a sentence ask for nobody', () => {
  ['Happy to be with anyone!', 'happy to sit with most faculty', 'I don\u2019t really have a preference', 'No strong preference', 'Everyone is great', 'I don\'t mind'].forEach((typed, i) => {
    const model = read([formAnswer('Alpha' + i + ', A', { colleagues: typed }), formAnswer('Anyone, B')]), a = model.adults[0];
    assert.deepEqual([...a.colleagueIds], [], typed);
    assert.deepEqual(needsFor(model, a.name), [], typed);
  });
});

test('names split by periods are read one by one, but a title or an initial keeps its name', () => {
  const by = byName(read([formAnswer('Theta, I', { colleagues: 'Jo Iota. Kay Kappa.Lu Lambda' }), formAnswer('Iota, J'), formAnswer('Kappa, K'), formAnswer('Lambda, L')]));
  assert.deepEqual([...by['Theta, I'].colleagueIds], ['iota.j@example.org', 'kappa.k@example.org', 'lambda.l@example.org']);
  const titled = read([formAnswer('Theta, I', { colleagues: 'Dr. Iota, K. Kappa' }), formAnswer('Iota, J'), formAnswer('Kappa, K')]);
  assert.deepEqual([...byName(titled)['Theta, I'].colleagueIds], ['iota.j@example.org', 'kappa.k@example.org']);
  assert.deepEqual(needsFor(titled, 'Theta, I'), []);
});

test('someone who writes that they won\'t be at the dinner is left out, and SM Needs you says so in their words', () => {
  const answers = [formAnswer('Alpha, A', { colleagues: 'will not be attending dinner.' }), formAnswer('Beta, B', { colleagues: 'I will be on paternity leave this week' }),
    formAnswer('Gamma, G', { guests: 'Other', other: 'I will not be on campus', colleagues: '', newText: '' }), formAnswer('Delta, D', { guests: 'Other', other: 'One faculty spouse, one child', colleagues: '', newText: '' }),
    formAnswer('Epsilon, E', { colleagues: 'I\'d love to sit with anyone' })];
  const model = read(answers), by = byName(model);
  assert.deepEqual(needsFor(model, 'Alpha, A'), ['Left out: wrote "will not be attending dinner". If that\'s wrong, seat them from People.']);
  assert.deepEqual(needsFor(model, 'Beta, B'), ['Left out: wrote "I will be on paternity leave this week". If that\'s wrong, seat them from People.']);
  assert.deepEqual(needsFor(model, 'Gamma, G'), ['Left out: wrote "I will not be on campus". If that\'s wrong, seat them from People.']);
  assert.match(needsFor(model, 'Delta, D')[0], /No guest seat was held\./);
  assert.deepEqual(['Alpha, A', 'Beta, B', 'Gamma, G', 'Delta, D', 'Epsilon, E'].map(n => by[n].attending), [false, false, false, true, true], 'only the three who wrote it are left out');
  assert.equal(by['Beta, B'].away, 'I will be on paternity leave this week');
  assert.deepEqual([...by['Epsilon, E'].colleagueIds], [], '"anyone" asks for nobody, and is still seated');

  // "Seat them anyway" (kept with the meal) seats them, with no line in SM Needs you.
  const anyway = SMRead.readWorkbook(tabsFor(answers), { seatAnyway: [by['Beta, B'].id.toUpperCase()] }), beta = byName(anyway)['Beta, B'];
  assert.equal(beta.attending, true);
  assert.equal(beta.seatedAnyway, true);
  assert.deepEqual(needsFor(anyway, 'Beta, B'), []);
  assert.equal(byName(anyway)['Alpha, A'].attending, false, 'only the one chosen');
});

test('colleagues can be named by last name alone, by full name, or last name first', () => {
  const list = [['Ida Theta', 'ida.theta@example.org', ''], ['Jo Iota', 'jo.iota@example.org', ''], ['Kay Kappa', 'kay.kappa@example.org', ''], ['Lu Lambda', 'lu.lambda@example.org', '']];
  const model = read([formAnswer('Theta, I', { email: 'ida.theta@example.org', colleagues: 'Iota, Kay Kappa and Lambda L' }),
    formAnswer('Iota, J', { email: 'jo.iota@example.org' }), formAnswer('Kappa, K', { email: 'kay.kappa@example.org' }), formAnswer('Lambda, L', { email: 'lu.lambda@example.org' })], { list });
  assert.deepEqual([...byName(model)['Ida Theta'].colleagueIds], ['jo.iota@example.org', 'kay.kappa@example.org', 'lu.lambda@example.org']);
  assert.deepEqual(needsFor(model, 'Ida Theta'), []);
});

test('with a Faculty list, a colleague can be named by first name alone', () => {
  const list = [['Ida Theta', 'ida.theta@example.org', ''], ['Jo Iota', 'jo.iota@example.org', ''], ['Kay Kappa', 'kay.kappa@example.org', '']];
  const model = read([formAnswer('Theta, I', { email: 'ida.theta@example.org', colleagues: 'Jo, kay' }),
    formAnswer('Iota, J', { email: 'jo.iota@example.org' }), formAnswer('Kappa, K', { email: 'kay.kappa@example.org' })], { list });
  assert.deepEqual([...byName(model)['Ida Theta'].colleagueIds], ['jo.iota@example.org', 'kay.kappa@example.org']);
  assert.deepEqual(needsFor(model, 'Ida Theta'), []);
});

test('a first name two faculty share is not guessed, and a last name wins over a first name', () => {
  const list = [['Ida Theta', 'ida.theta@example.org', ''], ['Jo Iota', 'jo.iota@example.org', ''], ['Jo Kappa', 'jo.kappa@example.org', ''], ['Lu Jo', 'lu.jo@example.org', ''], ['Avery Lambda', 'avery.lambda@example.org', '']];
  const answers = [formAnswer('Theta, I', { email: 'ida.theta@example.org', colleagues: 'Avery' }), formAnswer('Iota, J', { email: 'jo.iota@example.org' }),
    formAnswer('Kappa, J', { email: 'jo.kappa@example.org' }), formAnswer('Jo, L', { email: 'lu.jo@example.org' }), formAnswer('Lambda, A', { email: 'avery.lambda@example.org', colleagues: 'Jo' })];
  const by = byName(read(answers, { list }));
  assert.deepEqual([...by['Ida Theta'].colleagueIds], ['avery.lambda@example.org']);
  assert.deepEqual([...by['Avery Lambda'].colleagueIds], ['lu.jo@example.org'], '"Jo" is Lu Jo\'s last name, so that step wins');
  const two = read([formAnswer('Theta, I', { email: 'ida.theta@example.org', colleagues: 'Jo' }), formAnswer('Iota, J', { email: 'jo.iota@example.org' }), formAnswer('Kappa, J', { email: 'jo.kappa@example.org' })],
    { list: list.slice(0, 3) });
  assert.deepEqual(needsFor(two, 'Ida Theta'), ['Colleague "Jo" matches more than one faculty member: Jo Iota, Jo Kappa.']);
});

test('without a Faculty list, a first name alone matches nobody, and SM Needs you says what would fix it', () => {
  const model = read([formAnswer('Theta, I', { colleagues: 'Jo' }), formAnswer('Iota, J')]);
  assert.deepEqual([...byName(model)['Theta, I'].colleagueIds], [], 'an initial is not a first name');
  assert.match(needsFor(model, 'Theta, I')[0], /^Colleague "Jo" doesn't match anyone on the faculty\..* A colleague named by first name only is matched once Faculty list has full names\.$/);
});

test('a last name two faculty share is not guessed: SM Needs you lists both', () => {
  const model = read([formAnswer('Theta, I', { colleagues: 'Smithson' }), formAnswer('Smithson, J'), formAnswer('Smithson, P')]);
  assert.deepEqual([...byName(model)['Theta, I'].colleagueIds], []);
  assert.deepEqual(needsFor(model, 'Theta, I'), ['Colleague "Smithson" matches more than one faculty member: Smithson, J, Smithson, P.']);
});

// ---------- Names and emails ----------

test('with a Faculty list, full names are shown instead of "Last name, first initial"', () => {
  const list = [['Jonathan Brightwater', 'jon.brightwater@example.org', ''], ['Ida Theta', 'ida.theta@example.org', '']];
  const model = read([formAnswer('Brightwater, J', { email: 'jon.brightwater@example.org' }), formAnswer('Theta, I', { email: 'ida.theta@example.org' })], { list });
  const out = SMOutput.allTabs(model, SMSeat.sort(model), true), names = out['SM Faculty'].rows.slice(1).map(r => r[0]);
  assert.deepEqual([...names], ['Jonathan Brightwater', 'Ida Theta']);
});

test('without a Faculty list, the typed name is shown and sorted by its last name', () => {
  const by = byName(read([formAnswer('Brightwater, J')]));
  assert.equal(by['Brightwater, J'].last, 'Brightwater');
  assert.equal(by['Brightwater, J'].shownFirst, 'J');
});

test('an email typed with a typo is matched to the Faculty list by last name and first initial', () => {
  const list = [['Jonathan Brightwater', 'jon.brightwater@example.org', 'Birch'], ['Ida Theta', 'ida.theta@example.org', '']];
  const model = read([formAnswer('Brightwater, J', { email: 'jon.brigthwater@example.org', guests: ONE }), formAnswer('Theta, I', { email: 'ida.theta@example.org' })], { list });
  assert.equal(model.adults.length, 2, 'the mistyped email adds nobody');
  const jon = byName(model)['Jonathan Brightwater'];
  assert.equal(jon.email, 'jon.brightwater@example.org', 'the list email is kept, so history follows them');
  assert.equal(jon.answered, true);
  assert.equal(jon.guestSeats, 1);
  assert.deepEqual(needsFor(model, 'Jonathan Brightwater'), ['Faculty row 2 has the email "jon.brigthwater@example.org", which is not on Faculty list. Matched to Jonathan Brightwater by name, so their list email is used.']);
});

test('a mistyped email whose name fits two people on the list is seated as typed, and a person is asked', () => {
  const list = [['Jane Smithson', 'jane.smithson@example.org', ''], ['John Smithson', 'john.smithson@example.org', '']];
  const model = read([formAnswer('Smithson, J', { email: 'j.smithsn@example.org' })], { list, event: { "Faculty who didn't answer": 'Seat' } });
  assert.equal(model.adults.length, 3);
  assert.deepEqual(needsFor(model, 'Smithson, J'), ['Answered the faculty form with an email that is not on Faculty list, and the name matches more than one person there (Jane Smithson, John Smithson). ' +
    'Seated as typed. If they are one of these, fix the email in their Faculty row.']);
});

test('someone not on the Faculty list at all is still seated and reported', () => {
  const list = [['Ida Theta', 'ida.theta@example.org', '']];
  const model = read([formAnswer('Newcomer, N', { email: 'nell.newcomer@example.org' }), formAnswer('Theta, I', { email: 'ida.theta@example.org' })], { list });
  assert.equal(byName(model)['Newcomer, N'].attending, true);
  assert.deepEqual(needsFor(model, 'Newcomer, N'), ['Answered the faculty form but is not on Faculty list. Seated anyway.']);
});

test('answering once with a mistyped email and once with the right one uses the later answer', () => {
  const list = [['Jonathan Brightwater', 'jon.brightwater@example.org', '']];
  const model = read([formAnswer('Brightwater, J', { email: 'jon.brigthwater@example.org', guests: TWO, time: '11/05/2026 9:00:00' }),
    formAnswer('Brightwater, J', { email: 'jon.brightwater@example.org', guests: ONE, time: '11/06/2026 9:00:00' })], { list });
  assert.equal(model.adults.length, 1);
  assert.equal(model.adults[0].guestSeats, 1);
  assert.deepEqual(needsFor(model, 'Jonathan Brightwater'), ['Answered the faculty form twice (rows 2 and 3), once with the email "jon.brigthwater@example.org", which is not on Faculty list. Used the later answer, row 3.']);
});

// ---------- Faculty bringing family are the only faculty at their table ----------

function familyFaculty() {
  const faculty = [formAnswer('Smithson, J', { guests: SPOUSE, colleagues: '', newText: '' }), formAnswer('Smithson, P', { guests: SPOUSE, colleagues: '', newText: '' }),
    formAnswer('Rivera, L', { guests: TWO, colleagues: '', newText: '' })];
  for (const n of ['Alpha, A', 'Beta, B', 'Gamma, G', 'Delta, D', 'Epsilon, E', 'Zeta, Z', 'Eta, H', 'Theta, T']) faculty.push(formAnswer(n));
  return faculty;
}

// Forty students in six advisories, so the Together sort has groups to keep whole.
const advisories = [];
for (let i = 0; i < 40; i++) advisories.push(student('Kid' + i, 'Testwood' + i, { yog: 2027 + (i % 4), advisory: ['Birch', 'Cedar', 'Maple', 'Willow', 'Heron', 'Lantern'][i % 6] }));

test('a couple and a faculty member with guests each get a table with no other faculty', () => {
  for (const sort of ['Mixed', 'Together']) {
    const model = read(familyFaculty(), { students: advisories, event: { Sort: sort } }), result = SMSeat.sort(model), at = facultyAt(result);
    const couple = Object.values(at).find(names => names.includes('Smithson, J'));
    assert.deepEqual(couple.slice().sort(), ['Smithson, J', 'Smithson, P'], sort);
    assert.deepEqual(Object.values(at).find(names => names.includes('Rivera, L')), ['Rivera, L'], sort);
    assert.deepEqual({ ...checkRow(result, FAMILY_RULE) }, { rule: FAMILY_RULE, result: 'Pass', details: '2 households bringing family, each the only faculty at their table.' });
    assert.equal(Object.keys(at).length, 6, sort + ': every table still has faculty');
    assert.equal(result.check.failures, 0, sort);
    const why = result.rows.find(r => r.name === 'Rivera, L').why;
    if (sort === 'Mixed') assert.equal(why, 'Bringing family, so the only faculty at this table');
  }
});

test('a colleague who asked for someone bringing family is seated elsewhere', () => {
  const faculty = familyFaculty();
  faculty.push(formAnswer('Iota, J', { colleagues: 'Rivera' }));
  const at = facultyAt(SMSeat.sort(read(faculty)));
  assert.deepEqual(Object.values(at).find(names => names.includes('Rivera, L')), ['Rivera, L']);
});

test('with "Faculty bringing family" set to Shared, the rule is off and SM Check has no row for it', () => {
  const model = read(familyFaculty(), { students: students.slice(0, 16), event: { 'Faculty bringing family': 'Shared' }, tableCount: 3 }), result = SMSeat.sort(model);
  assert.equal(checkRow(result, FAMILY_RULE), undefined);
  assert.equal(result.check.failures, 0);
  const at = facultyAt(result);
  assert.ok(Object.values(at).every(names => names.length >= 3), 'eleven faculty share three tables');
});

test('when there are more families than tables the rule gives way, and SM Check says where', () => {
  const faculty = [];
  for (const n of ['Alpha, A', 'Beta, B', 'Gamma, G', 'Delta, D']) faculty.push(formAnswer(n, { guests: ONE, colleagues: '', newText: '' }));
  const few = students.slice(0, 16);
  const result = SMSeat.sort(read(faculty, { students: few, tableCount: 3 })), row = checkRow(result, FAMILY_RULE);
  assert.equal(result.rows.filter(r => r.kind === 'Faculty').length, 4, 'everyone is still seated');
  assert.equal(row.result, 'Warning');
  assert.match(row.details, /^Table \d+: .+ \(bringing family\) with each other\. There are 4 of them for 3 tables\. To let them share on purpose, set "Faculty bringing family" in Event to Shared\.$/);
  assert.equal(result.check.failures, 0, 'a warning, not a failure');
});

test('Check again flags a colleague moved by hand to a family\'s table', () => {
  const model = read(familyFaculty()), result = SMSeat.sort(model);
  const family = result.rows.find(r => r.name === 'Rivera, L').table;
  const seating = result.rows.map((r, i) => ({ row: i + 3, table: r.table, tableText: r.tableText, name: r.name, kind: r.kind, form: r.form, role: r.role, email: r.email, locked: r.locked, why: r.why }));
  assert.equal(checkRow(SMSeat.checkAgain(model, seating), FAMILY_RULE).result, 'Pass');
  const moved = seating.find(r => r.name === 'Alpha, A');
  moved.table = family; moved.tableText = String(family);
  const row = checkRow(SMSeat.checkAgain(model, seating), FAMILY_RULE);
  assert.equal(row.result, 'Warning');
  assert.match(row.details, new RegExp('^Table ' + family + ': Rivera, L \\(bringing family\\) with Alpha, A\\.'));
});

test('a locked seat can put a colleague at a family\'s table; the lock wins and SM Check warns', () => {
  const model = read(familyFaculty(), { locks: [['rivera.l@example.org', '', 2, 'Hosting'], ['alpha.a@example.org', '', 2, 'Asked by the office']] }), result = SMSeat.sort(model);
  assert.deepEqual(facultyAt(result)[2].slice().sort(), ['Alpha, A', 'Rivera, L']);
  assert.equal(checkRow(result, 'Locked seats are honored').result, 'Pass');
  assert.equal(checkRow(result, FAMILY_RULE).result, 'Warning');
});
