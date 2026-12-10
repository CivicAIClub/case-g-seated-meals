'use strict';
// A small stand-in for Google Sheets and the Apps Script services the program uses, adapted from
// case-f-project-pomfret's helper. It keeps only what Main.gs uses. Like Sheets, setValues turns
// typed text into numbers and dates, and a leading apostrophe keeps text as text (the apostrophe
// itself is not stored). Like Sheets, a new tab has 1,000 rows and 26 columns, and a range past
// them throws until rows or columns are inserted.
//
// It can hold more than one spreadsheet (a pretend Drive), so openById and create work, and it can
// run the script the way the web app does: no active spreadsheet, no getUi, and the signed-in
// person's own access. See loadBundle at the bottom.
//
// Each spreadsheet keeps a log of reads and writes (book.io): one entry per getValues (a read)
// and per setValues, deleteRows or clear (a write), with the tab's name. Reading a big tab is the
// slow part in Apps Script, so tests/reads.test.cjs uses the log to check each action reads a tab
// at most once unless it wrote to it in between.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..', '..');

// What Sheets does to a value typed into a cell.
function asSheets(v) {
  if (typeof v !== 'string') return v;
  if (v.charAt(0) === "'") return v.slice(1);
  if (/^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    // A date that can't be (2026-02-30) stays text, as in Sheets.
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3])) return d;
  }
  return v;
}
function column(letters) { return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0); }

class Range {
  constructor(sheet, row, col, rows = 1, cols = 1) { Object.assign(this, { sheet, row, col, rows, cols }); }
  getValues() {
    this.sheet.note('read');
    return Array.from({ length: this.rows }, (_, i) => Array.from({ length: this.cols }, (_, j) => {
      const r = this.sheet.data[this.row + i - 1];
      const v = r ? r[this.col + j - 1] : undefined;
      return v === undefined ? '' : v;
    }));
  }
  setValues(values) {
    if (values.length !== this.rows || values.some(r => r.length !== this.cols)) throw new Error('setValues: the data does not match the range size');
    this.sheet.writes++;
    this.sheet.note('write');
    values.forEach((row, i) => row.forEach((v, j) => {
      const r = this.row + i - 1;
      if (!this.sheet.data[r]) this.sheet.data[r] = [];
      this.sheet.data[r][this.col + j - 1] = asSheets(v);
      this.sheet.raw.set((r + 1) + ',' + (this.col + j), v);
    }));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  each(fn) { for (let i = 0; i < this.rows; i++) for (let j = 0; j < this.cols; j++) fn((this.row + i) + ',' + (this.col + j)); }
  setFontWeight(w) { this.each(key => { if (w === 'bold') this.sheet.bold.add(key); else this.sheet.bold.delete(key); }); return this; }
  // Formatting the lists file uses. Each is kept by A1-style key so a test can look.
  setBackground(color) { this.each(key => this.sheet.format.set(key + ':background', color)); return this; }
  setFontColor(color) { this.each(key => this.sheet.format.set(key + ':color', color)); return this; }
  setFontSize(size) { this.each(key => this.sheet.format.set(key + ':size', size)); return this; }
  setHorizontalAlignment(a) { this.each(key => this.sheet.format.set(key + ':align', a)); return this; }
  setWrap(on) { this.each(key => this.sheet.format.set(key + ':wrap', on)); return this; }
  setNumberFormat(f) { this.each(key => this.sheet.format.set(key + ':number', f)); return this; }
  // A banding, like Sheets' Banding: its colors can be set (each setter returns the banding).
  applyRowBanding() {
    const b = { range: this, colors: {}, remove: () => { this.sheet.bandings = this.sheet.bandings.filter(x => x !== b); } };
    for (const part of ['Header', 'First', 'Second', 'Footer']) b['set' + part + 'RowColor'] = color => { b.colors[part.toLowerCase()] = color; return b; };
    this.sheet.bandings.push(b);
    return b;
  }
  getBandings() { return this.sheet.bandings.slice(); }
}
class RangeList {
  constructor(ranges) { this.ranges = ranges; }
  setFontWeight(w) { this.ranges.forEach(r => r.setFontWeight(w)); return this; }
}
let nextSheetId = 1000;
class Sheet {
  constructor(name, data = []) {
    Object.assign(this, { name, data: data.map(r => r.slice()), bold: new Set(), raw: new Map(), format: new Map(), bandings: [], widths: {}, frozen: 0, writes: 0, id: nextSheetId++, io: null });
    this.maxRows = Math.max(1000, this.data.length);
    this.maxCols = Math.max(26, ...this.data.map(r => (r || []).length));
  }
  // Adds a read or a write to the spreadsheet's log, when the tab belongs to one.
  note(op) { if (this.io) this.io.push({ op, tab: this.name }); }
  getName() { return this.name; }
  setName(name) { this.name = name; return this; }
  getSheetId() { return this.id; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsAfter(after, n) {
    if (after < this.data.length) this.data.splice(after, 0, ...Array.from({ length: n }, () => []));
    this.maxRows += n;
    return this;
  }
  insertColumnsAfter(after, n) {
    this.data.forEach(r => { if (r && r.length > after) r.splice(after, 0, ...Array(n).fill(undefined)); });
    this.maxCols += n;
    return this;
  }
  deleteRows(start, n) {
    this.checkRange(start, 1, n, 1);
    this.data.splice(start - 1, n);
    this.maxRows -= n;
    this.writes++;
    this.note('write');
    return this;
  }
  deleteRow(row) { return this.deleteRows(row, 1); }
  // Real Sheets refuses a range outside the tab's rows and columns.
  checkRange(row, col, rows, cols) {
    if (row < 1 || col < 1) throw new Error('The starting row or column of the range is too small.');
    if (row + rows - 1 > this.maxRows || col + cols - 1 > this.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
  }
  getLastRow() {
    for (let i = this.data.length; i > 0; i--) if ((this.data[i - 1] || []).some(v => v !== '' && v !== undefined)) return i;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.data.map(r => (r || []).length)); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  getRange(row, col, rows = 1, cols = 1) { this.checkRange(row, col, rows, cols); return new Range(this, row, col, rows, cols); }
  getRangeList(a1s) {
    return new RangeList(a1s.map(a1 => {
      const [, c1, r1, c2, r2] = a1.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
      const row = Number(r1), col = column(c1), rows = Number(r2 || r1) - row + 1, cols = column(c2 || c1) - col + 1;
      this.checkRange(row, col, rows, cols);
      return new Range(this, row, col, rows, cols);
    }));
  }
  clearContents() { this.data = []; this.raw.clear(); this.note('write'); return this; }
  clearFormats() { this.bold.clear(); this.format.clear(); return this; }
  clear() { this.clearContents(); this.clearFormats(); this.bandings = []; return this; }
  setFrozenRows(n) { this.frozen = n; }
  getFrozenRows() { return this.frozen; }
  setColumnWidth(col, w) { this.widths[col] = w; return this; }
  setColumnWidths(start, n, w) { for (let c = start; c < start + n; c++) this.widths[c] = w; return this; }
  autoResizeColumns(start, n) { for (let c = start; c < start + n; c++) this.widths[c] = 'auto'; return this; }
  getColumnWidth(col) { return this.widths[col] || 100; }
  isBold(row, col = 1) { return this.bold.has(row + ',' + col); }
  // The values as the tests read them: trailing empty rows dropped.
  rows() { return this.getDataRange().getValues().slice(0, this.getLastRow()); }
}

// One spreadsheet: its tabs, its name, and who can open it. editors is a list of emails.
function spreadsheetFor(sheets, o = {}) {
  const io = [];
  for (const s of sheets.values()) s.io = io;
  const book = {
    id: o.id || 'practice-book-1', name: o.name || 'Seated Meals practice', editors: o.editors || [], owner: o.owner || '', io,
    getId() { return book.id; },
    getName() { return book.name; },
    rename(name) { book.name = name; return book; },
    getUrl() { return 'https://sheets.example.org/d/' + book.id + '/edit'; },
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => {
      if (sheets.has(name)) throw new Error('A sheet named "' + name + '" already exists');
      const s = new Sheet(name); s.io = io; sheets.set(name, s); return s;
    },
    deleteSheet(s) {
      if (sheets.size === 1) throw new Error('A spreadsheet must have at least one sheet.');
      for (const [k, v] of sheets) if (v === s) sheets.delete(k);
    },
    getSheets: () => [...sheets.values()],
    setActiveSheet(s) { book.active = s.getName(); return s; },
    getEditors: () => book.editors.map(e => ({ getEmail: () => e })),
    sheets
  };
  return book;
}
// A fake SpreadsheetApp.getUi(). Answers are queued by the test: 'OK', 'CANCEL', 'YES', 'NO' for
// alerts with buttons, and { button, text } for prompts. Every message shown is kept in ui.shown.
function fakeUi() {
  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO', CLOSE: 'CLOSE' };
  const ui = {
    Button, ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
    answers: [], shown: [], menus: [],
    alert(title, message, buttons) {
      if (message === undefined) { message = title; title = ''; }
      ui.shown.push({ kind: 'alert', title, message, buttons });
      if (!buttons || buttons === 'OK') return Button.OK;
      if (!ui.answers.length) throw new Error('The test gave no answer for: ' + title + ' ' + message);
      return ui.answers.shift();
    },
    prompt(title, message, buttons) {
      ui.shown.push({ kind: 'prompt', title, message, buttons });
      if (!ui.answers.length) throw new Error('The test gave no answer for the prompt: ' + title);
      const a = ui.answers.shift();
      return { getSelectedButton: () => a.button || Button.OK, getResponseText: () => a.text || '' };
    },
    // Pages shown in a box: kept so a test can see that one opened, and with what page.
    showModelessDialog(page, title) { ui.shown.push({ kind: 'dialog', title, page }); },
    showModalDialog(page, title) { ui.shown.push({ kind: 'modal', title, page }); },
    createMenu(name) {
      const menu = { name, items: [], addItem(label, fn) { menu.items.push([label, fn]); return menu; }, addSeparator() { return menu; }, addToUi() { ui.menus.push(menu); } };
      return menu;
    },
    lastMessage() { const a = ui.shown.filter(s => s.kind === 'alert'); return a.length ? a[a.length - 1].message : ''; }
  };
  return ui;
}
// A page made by HtmlService: what it holds and what was set on it.
function htmlOutput(html) {
  const page = {
    html, title: '', width: 0, height: 0, meta: {},
    setTitle(t) { page.title = t; return page; },
    setWidth(w) { page.width = w; return page; },
    setHeight(h) { page.height = h; return page; },
    addMetaTag(name, content) { page.meta[name] = content; return page; },
    setXFrameOptionsMode(m) { page.frameMode = m; return page; },
    append(more) { page.html += more; return page; },
    getContent() { return page.html; }
  };
  return page;
}

// Loads the generated paste file into a sandbox with the fake services, the way Apps Script runs
// it: one global scope. start is the main spreadsheet's tabs ({ name: rows }). Options:
//   web: true      run as the web app does: no active spreadsheet, and getUi() throws
//   user           the signed-in person's email (default tester@example.org)
//   editors        who can open the main spreadsheet (default: that person)
//   url            the web app's link, as ScriptApp.getService().getUrl() gives it ('' when not set up)
//   properties     Script Properties to start with, like { SM_SPREADSHEET_ID: 'practice-book-1' }
// Returns the main spreadsheet and its sheets, the pretend Drive (every spreadsheet by ID), the fake
// UI, the Script Properties, the lock, and the sandbox (its globals are the menu handlers and helpers).
// options is o itself: setting b.options.web = true later switches to running as the web app.
function loadBundle(start = {}, o = {}) {
  const sheets = new Map(Object.entries(start).map(([name, rows]) => [name, new Sheet(name, rows)]));
  const who = { email: o.user === undefined ? 'tester@example.org' : o.user };
  const spreadsheet = spreadsheetFor(sheets, { editors: o.editors || [who.email], owner: who.email });
  const drive = new Map([[spreadsheet.getId(), spreadsheet]]);
  const ui = fakeUi(), properties = new Map(Object.entries(o.properties || {}));
  const lock = { held: false, heldByOther: false, taken: 0 };
  let created = 0;
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => (o.web ? null : spreadsheet),
    getUi: () => { if (o.web) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); return ui; },
    openById(id) {
      const book = drive.get(String(id));
      if (!book) throw new Error('Unexpected error while getting the method or property openById on object SpreadsheetApp.');
      if (book.editors.indexOf(who.email) < 0) throw new Error('You do not have permission to access the requested document.');
      return book;
    },
    create(name) {
      const book = spreadsheetFor(new Map([['Sheet1', new Sheet('Sheet1')]]), { id: 'created-book-' + (++created), name, editors: [who.email], owner: who.email });
      drive.set(book.getId(), book);
      return book;
    }
  };
  const context = vm.createContext({
    SpreadsheetApp,
    HtmlService: { createHtmlOutput: htmlOutput, XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' } },
    Session: { getScriptTimeZone: () => 'America/New_York', getActiveUser: () => ({ getEmail: () => who.email }), getEffectiveUser: () => ({ getEmail: () => who.email }) },
    Utilities: { formatDate: () => '2026-12-01 09:00' },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => (properties.has(k) ? properties.get(k) : null),
        setProperty(k, v) { properties.set(k, String(v)); return this; },
        deleteProperty(k) { properties.delete(k); return this; },
        getProperties: () => Object.fromEntries(properties)
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() { if (lock.heldByOther) return false; lock.held = true; lock.taken++; return true; },
        waitLock() { if (lock.heldByOther) throw new Error('Lock timeout: another process was holding the lock for too long.'); lock.held = true; lock.taken++; },
        releaseLock() { lock.held = false; },
        hasLock() { return lock.held; }
      })
    },
    ScriptApp: { getService: () => ({ getUrl: () => (o.url || null), isEnabled: () => !!o.url }) }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'paste-into-apps-script', 'SeatedMeals.gs'), 'utf8'), context);
  // The page's call, the way google.script.run makes it: the action and its input as text.
  const api = (action, input) => JSON.parse(context.SM_api(action, input === undefined ? undefined : JSON.stringify(input)));
  return {
    sheets, spreadsheet, drive, ui, context, properties, lock, api, options: o,
    sheet: name => sheets.get(name),
    setUser(email) { who.email = email; },
    user: () => who.email
  };
}
module.exports = { Sheet, Range, asSheets, spreadsheetFor, fakeUi, loadBundle };
