// Generated from core/lists.js by npm run bundle. Edit core/lists.js, then rebuild.
/*
 * Seated Meals: the lists file.
 *
 * "Make the lists" puts the four shared lists into a Google Sheet of their own, named like
 * "Candlelight 2026 Seating", so the main spreadsheet (with student data and faculty answers)
 * never has to be shared. This file builds that file's tabs from the shared tabs' rows in
 * core/output.js: the same rows and columns, with the tab names people see and the look for
 * printing (the header in Pomfret crimson, bold section rows and table numbers, light paper
 * banding, frozen header, column widths). It also builds the By
 * table list as blocks for the page's Print button. Main.gs's writeListsFile_ writes the file.
 */
var SMLists = (function () {
  'use strict';

  // Each lists tab, and the SM tab in the main spreadsheet it is a copy of.
  var FROM = [['By first name', 'SM By first name'], ['By form', 'SM By form'], ['By table', 'SM By table'], ['Faculty', 'SM Faculty']];
  var TAB_NAMES = FROM.map(function (f) { return f[0]; });
  // Column widths in pixels, wide enough for names and short enough to print on one page across.
  var WIDTHS = {
    'By first name': [140, 160, 110, 70, 110],
    'By form': [110, 160, 140, 70, 110],
    'By table': [280, 110, 110],
    'Faculty': [240, 70, 360]
  };

  // The lists file's look, in the dashboard's colors (apps-script/dashboard/styles.css): a frozen
  // header row in Pomfret crimson with white bold words, then light paper banding.
  var LOOK = { header: '#aa182c', headerText: '#ffffff', firstRow: '#ffffff', secondRow: '#f3f2ee' };

  // The only columns each lists tab may have: the shared tabs' headers.
  function headers(tab) {
    var i = TAB_NAMES.indexOf(tab);
    return i < 0 ? null : SMOutput.SHARED_HEADERS[FROM[i][1]];
  }

  // The column with table numbers in a lists tab (1 is column A), or 0 when it has none. By table
  // has none: its "Table 12" rows are bold already.
  function tableColumn(tab) {
    var h = headers(tab);
    return h ? h.indexOf('Table') + 1 : 0;
  }

  // The four tabs for the lists file, from SMOutput.allTabs: { 'By first name': { rows, bold,
  // freeze, widths }, ... }.
  function tabs(out) {
    var lists = {};
    FROM.forEach(function (f) {
      var tab = out[f[1]];
      if (!tab) throw new Error('The ' + f[1] + ' rows are missing, so the lists can\'t be made. Sort again, then make the lists.');
      lists[f[0]] = { rows: tab.rows, bold: (tab.bold || [1]).slice(), freeze: 1, widths: WIDTHS[f[0]].slice() };
    });
    return lists;
  }

  // What's wrong with a set of lists tabs, in plain words (empty when they are fine): a tab that
  // isn't one of the four, a missing one, or a header that isn't the shared tab's.
  function problems(lists) {
    var out = [];
    Object.keys(lists || {}).forEach(function (name) { if (TAB_NAMES.indexOf(name) < 0) out.push('The lists file only has the four shared lists, not "' + name + '".'); });
    TAB_NAMES.forEach(function (name) {
      var tab = lists && lists[name];
      if (!tab) { out.push('The ' + name + ' list is missing.'); return; }
      var want = headers(name), got = (tab.rows[0] || []).map(SMRead.text);
      if (got.join('|') !== want.join('|')) out.push('The ' + name + ' list has the columns ' + got.join(', ') + ' instead of ' + want.join(', ') + '.');
      if (tab.rows.some(function (r) { return r.length > want.length; })) out.push('The ' + name + ' list has more columns than ' + want.join(', ') + '.');
    });
    return out;
  }

  // SM By table (from SMOutput.byTableTab) as blocks for printing: [{ table: 'Table 1', people:
  // [[name, form, role]] }]. Each bold row after the header starts a table.
  function printBlocks(byTable) {
    var blocks = [], at = null, starts = {};
    (byTable.bold || []).forEach(function (n) { if (n > 1) starts[n] = true; });
    byTable.rows.forEach(function (r, i) {
      if (i === 0) return;
      var first = SMRead.text(r[0]);
      if (starts[i + 1]) { at = { table: first, people: [] }; blocks.push(at); return; }
      if (at && first) at.people.push([first, SMRead.text(r[1]), SMRead.text(r[2])]);
    });
    return blocks;
  }

  return { TAB_NAMES: TAB_NAMES, FROM: FROM, WIDTHS: WIDTHS, LOOK: LOOK, headers: headers, tableColumn: tableColumn, tabs: tabs, problems: problems, printBlocks: printBlocks };
}());
