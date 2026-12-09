/*
 * New meal: name, date, and which settings to start from (a past meal's, or the usual defaults),
 * with "Same tables as" for lunch rotations. Opened from the meal switcher as a dialog.
 *
 * Owned by task 3. Until then it says what it will do.
 */
(function () {
  'use strict';

  SM.view('newMeal', {
    label: 'New meal',
    open: function () {
      SM.dialog({
        title: 'New meal',
        body: '<p>Starting a new meal from here comes next. For now, change this meal\'s name and date in Set up, under More settings.</p>',
        confirm: 'OK', cancel: false
      });
    }
  });
}());
