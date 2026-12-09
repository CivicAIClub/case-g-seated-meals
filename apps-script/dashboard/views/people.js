/*
 * People: who's coming, who is set aside and why, Not coming to this meal (type a name or paste a
 * list), and the faculty answers.
 *
 * Owned by task 2. Until then it shows who's coming, in numbers, and its empty state.
 */
(function () {
  'use strict';
  var ui = SM.ui;

  SM.view('people', {
    label: 'People', step: 2,
    render: function (state) {
      var p = state.people;
      var head = '<div class="view-head"><div><h1 id="view-title">People</h1><p>Who\'s coming to this meal, and who isn\'t.</p></div>' +
        (p ? SM.stats([[p.students, 'students'], [p.faculty, 'faculty'], p.guests ? [p.guests, p.guests === 1 ? 'guest' : 'guests'] : null]) : '') + '</div>';
      if (!p) {
        return head + '<div class="card">' + ui.empty({ art: 'people', title: 'No students yet', body: 'Add the student list to the spreadsheet as a tab named Students, and the faculty answers as a tab named Faculty. Then reload this page.' }) + '</div>';
      }
      return head + '<div class="card">' + ui.empty({ art: 'people', title: 'Lists of people come next', body: 'Not coming to this meal, pasted lists and the faculty answers will be here. For now they are in the spreadsheet.' }) + '</div>';
    }
  });
}());
