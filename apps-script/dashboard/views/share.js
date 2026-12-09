/*
 * Share: make the lists file (and update it), print the By table list, save this meal to the
 * year, and start the next meal.
 *
 * Owned by task 3. Until then it shows its empty state.
 */
(function () {
  'use strict';
  var ui = SM.ui;

  SM.view('share', {
    label: 'Share', step: 4,
    render: function (state) {
      var head = '<div class="view-head"><div><h1 id="view-title">Share</h1><p>The lists you send to the school, in their own file.</p></div></div>';
      if (!state.last) {
        return head + '<div class="card">' + ui.empty({ art: 'sheet', title: 'Nothing to share yet', body: 'Sort first. Then you can make the lists here, in a separate file that is safe to share.',
          actions: ui.button('Go to Seating', { kind: 'primary', action: 'go', attrs: { 'data-view': 'seating' } }) }) + '</div>';
      }
      return head + '<div class="card">' + ui.empty({ art: 'sheet', title: 'Making the lists comes next', body: 'The lists file will be made here. For now the four shared tabs are in the spreadsheet.' }) + '</div>';
    }
  });
}());
