'use strict';
// Faculty who wrote they're not coming (Dec 10). A faculty member who answers the form "YES" but
// writes "I will be on paternity leave" was seated anyway, with only a line in SM Needs you. Now
// they are left out by default, listed on People under "Not coming, from what they wrote" with
// their words, and "Seat them anyway" seats them for this meal only: through every Sort and
// Shuffle, but not at the next meal. An earlier answer that says they're not coming still counts
// when a later answer from the same person doesn't say so. Every name is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const { core } = require('./helpers/fixtures.cjs');
const { loadBundle } = require('./helpers/fake-spreadsheet.cjs');
const { sent } = require('./helpers/page.cjs');
const { SMRead } = core;

// The practice spreadsheet, opened from its link, with faculty answers added at the bottom of the
// Faculty tab: [timestamp, email, "Last, F", attending, chorus, guests, other, colleagues, new].
function book(answers) {
  const b = loadBundle();
  b.context.SM_makePracticeData();
  b.options.web = true;
  const f = b.sheet('Faculty');
  for (const a of answers) f.getRange(f.getLastRow() + 1, 1, 1, a.length).setValues([a]);
  return b;
}
function answer(name, o) {
  const [last, first] = name.split(', ');
  return [o.at || '11/03/2026 9:00:00', first.toLowerCase() + '.' + last.toLowerCase() + '@example.org', name, o.attending || 'YES', o.chorus || 'NO', '0', o.other || '', o.colleagues || '', ''];
}
const seated = (state, name) => state.seat.people.some(p => p.kind === 'Faculty' && p.name === name);
// What SM Needs you says about a person's being left out. (These invented people aren't on the
// practice Faculty list, so it also has a line saying so.)
const needs = (b, name) => b.sheet('SM Needs you').rows().filter(r => r[1] === name && /Left out/.test(r[3])).map(r => r[3]);
function sort(b, state, more) { const r = b.api('sort', sent(state, null, Object.assign({ note: 'test' }, more))); assert.equal(r.stopped, undefined); return r.state; }

test('these answers mean not coming, and these don\'t', () => {
  const away = [
    'I will be on paternity leave', 'on maternity leave that week', 'Parental leave', 'Sabbatical this year', 'N/A, I will be on my honeymoon', 'Traveling that week, sorry',
    'travelling with the team', 'On vacation', 'Out of town', 'I\'ll be out of the country', 'I will be away', 'I\'m going to be away that week',
    'I will miss this dinner', 'will miss Candlelight, sorry', 'I\'ll miss it', 'Sadly missing it this year', 'Will not be attending', 'can\'t make it'
  ];
  const coming = [
    'I\'d love to sit with anyone', 'Anyone', 'Festival chorus, eating early for rehearsal', 'Eating early for rehearsal', 'My parents from out of town',
    'We have out of town guests', 'My wife is traveling, so just me', 'My husband will be away', 'I will miss my old advisees, seat me near them', 'Coming!'
  ];
  for (const t of away) assert.equal(SMRead.awayNote(t), t, '"' + t + '" means not coming');
  for (const t of coming) assert.equal(SMRead.awayNote(t), '', '"' + t + '" does not mean not coming');
});

test('a faculty member on paternity leave is left out, listed with their words, and in SM Needs you', () => {
  const b = book([answer('Awayton, Quill', { colleagues: 'I will be on paternity leave' }), answer('Openfield, Sky', { colleagues: 'I\'d love to sit with anyone' })]);
  let state = b.api('load').state;
  assert.deepEqual(state.attendance.away.map(a => [a.name, a.note, a.seated, a.earlier]), [['Awayton, Quill', 'I will be on paternity leave', false, false]]);
  state = sort(b, state);
  assert.equal(seated(state, 'Awayton, Quill'), false, 'left out');
  assert.equal(seated(state, 'Openfield, Sky'), true, '"I\'d love to sit with anyone" is still seated');
  assert.deepEqual(needs(b, 'Awayton, Quill'), ['Left out: wrote "I will be on paternity leave". If that\'s wrong, seat them from People.']);
});

test('Seat them anyway seats them through Sort again and Shuffle, and Leave them out undoes it', () => {
  const b = book([answer('Awayton, Quill', { colleagues: 'I will be on paternity leave' })]);
  let state = sort(b, b.api('load').state);
  const id = state.attendance.away[0].id;
  let r = b.api('seatAnyway', { id, seat: true });
  assert.equal(r.message, 'Awayton, Quill will be seated at Candlelight. Sort again to update the seating.');
  assert.equal(r.state.attendance.away[0].seated, true);
  state = sort(b, r.state, { replace: true });
  assert.equal(seated(state, 'Awayton, Quill'), true, 'seated after Sort again');
  assert.deepEqual(needs(b, 'Awayton, Quill'), [], 'nothing left to fix');
  r = b.api('shuffle', sent(state, null, { note: 'test', replace: true }));
  assert.equal(seated(r.state, 'Awayton, Quill'), true, 'and after Shuffle');
  r = b.api('seatAnyway', { id, seat: false });
  assert.equal(r.message, 'Awayton, Quill is left out of Candlelight again. Sort again to update the seating.');
  state = sort(b, r.state, { replace: true });
  assert.equal(seated(state, 'Awayton, Quill'), false);
});

test('the next meal leaves them out again', () => {
  const b = book([answer('Awayton, Quill', { colleagues: 'I will be on paternity leave' })]);
  let state = b.api('load').state;
  b.api('seatAnyway', { id: state.attendance.away[0].id, seat: true });
  state = sort(b, b.api('load').state);
  assert.equal(seated(state, 'Awayton, Quill'), true);
  const r = b.api('newMeal', { name: 'Winter dinner', date: '2027-01-20', from: '', sameTables: '', dropCurrent: true });
  assert.equal(r.stopped, undefined);
  assert.equal(r.state.attendance.away[0].seated, false, 'Seat them anyway was for Candlelight only');
  state = sort(b, r.state);
  assert.equal(seated(state, 'Awayton, Quill'), false);
});

test('honeymoon and travel answers are left out; the chorus\'s early dinner and guests from out of town are not', () => {
  const b = book([
    answer('Honeyfield, Avery', { colleagues: 'N/A, I will be on my honeymoon' }),
    answer('Tripworth, Blake', { other: 'Traveling that week, sorry' }),
    answer('Choralton, Casey', { chorus: 'YES', colleagues: 'Eating early for rehearsal' }),
    answer('Guestly, Drew', { other: 'We have out of town guests', colleagues: 'Anyone' }),
    answer('Partnerson, Ellis', { colleagues: 'My wife is traveling, so just me' })
  ]);
  const state = sort(b, b.api('load').state);
  assert.deepEqual(state.attendance.away.map(a => a.name).sort(), ['Honeyfield, Avery', 'Tripworth, Blake']);
  assert.equal(seated(state, 'Honeyfield, Avery'), false);
  assert.equal(seated(state, 'Tripworth, Blake'), false);
  assert.equal(seated(state, 'Guestly, Drew'), true);
  assert.equal(seated(state, 'Partnerson, Ellis'), true);
  assert.deepEqual(needs(b, 'Choralton, Casey'), [], 'the chorus singer is not "left out": the chorus setting decides');
});

test('an earlier answer that says not coming wins over a later one that doesn\'t, with its date', () => {
  const b = book([
    answer('Twiceford, Jules', { at: '11/01/2026 9:00:00', other: 'I will be away that week' }),
    answer('Twiceford, Jules', { at: '11/05/2026 9:00:00', colleagues: 'Anyone' })
  ]);
  let state = b.api('load').state;
  const away = state.attendance.away.find(a => a.name === 'Twiceford, Jules');
  assert.deepEqual([away.note, away.earlier, away.seated], ['I will be away that week', '2026-11-01', false]);
  state = sort(b, state);
  assert.equal(seated(state, 'Twiceford, Jules'), false, 'left out by default');
  const row = b.sheet('Faculty').rows().findIndex(r => r[2] === 'Twiceford, Jules' && /away/.test(r[6])) + 1;
  assert.deepEqual(needs(b, 'Twiceford, Jules'), ['Left out: wrote "I will be away that week" in an earlier answer (row ' + row + ', 2026-11-01). If that\'s wrong, seat them from People.']);
  // Seat them anyway still works.
  b.api('seatAnyway', { id: away.id, seat: true });
  state = sort(b, b.api('load').state, { replace: true });
  assert.equal(seated(state, 'Twiceford, Jules'), true);
});

test('Seat them anyway refuses someone who isn\'t on the list, and junk', () => {
  const b = book([answer('Awayton, Quill', { colleagues: 'I will be on paternity leave' })]);
  b.api('load');
  for (const input of [{ id: 'nobody@example.org', seat: true }, { id: '', seat: true }, { id: 42 }, {}, { id: ['x'], seat: 'yes' }]) {
    const r = b.api('seatAnyway', input);
    assert.ok(r.stopped || (r.problems && r.problems.length), JSON.stringify(input) + ' is refused');
    assert.doesNotMatch(JSON.stringify(r), /TypeError|undefined|NaN/);
  }
});
