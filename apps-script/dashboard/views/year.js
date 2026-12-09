/*
 * The year: every meal with its date, status and lists link, waiter fairness by form, and where
 * the data comes from. Opened from the meal switcher; it has no step tab.
 *
 * Owned by task 3. Until then it shows its empty state.
 */
(function () {
  'use strict';
  var ui = SM.ui;

  SM.view('year', {
    label: 'The year',
    render: function () {
      return '<div class="view-head"><div><h1 id="view-title">The year</h1><p>Every seated meal this school year.</p></div></div>' +
        '<div class="card">' + ui.empty({ art: 'calendar', title: 'No meals saved to the year yet', body: 'After a meal, save it to the year from Share. Its seats and waiters then count toward fairness at the next meal.' }) + '</div>';
    }
  });
}());
