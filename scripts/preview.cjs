'use strict';
// npm run preview: the dashboard on this computer, with practice data, and no Google account.
//
// A small web server (plain Node http, nothing to install) on localhost. It builds the paste file,
// loads it into the fake spreadsheet (tests/helpers/fake-spreadsheet.cjs) the way the web app runs
// (no active spreadsheet, the ID in Script Properties), and serves the page that doGet makes. A
// stand-in for google.script.run, added only here, sends each SM_api call to this server, which
// runs SM_api in that fake spreadsheet. So the page talks to exactly the code that gets pasted.
//
// The stand-in lives only in scripts/. tests/bundle.test.cjs checks it never reaches the paste
// file. Every person in the practice data is made up.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { build, outputs, page } = require('./build-apps-script.cjs');
const { loadBundle } = require('../tests/helpers/fake-spreadsheet.cjs');

const STAND_IN_MARK = 'Preview stand-in for google.script.run';
const PASTE = 'paste-into-apps-script/SeatedMeals.gs';
const KIT_FILE = path.join(__dirname, 'preview-kit.js');
const STATES = {
  empty: 'practice data and one past dinner, not sorted yet',
  sorted: 'after a Sort',
  problems: 'after hand moves that break two checks',
  late: 'after a Sort, then late answers: two people to seat, one to take off',
  blank: 'a new spreadsheet with no student list'
};

// ---------- Practice spreadsheets, one per state ----------

let sessions = new Map(), bundleText = '';

// Rebuilds the paste file when a source changed, and starts every state over when it did, so a
// reload in the browser shows the newest code.
function freshBundle() {
  const text = outputs()[PASTE];
  if (text !== bundleText) {
    build();
    bundleText = text;
    sessions = new Map();
  }
}

// A fake spreadsheet in one of the ready-made states, set up through the menu the way a person
// would, then switched to run as the web app.
function makeSession(state, as, url) {
  const b = loadBundle({}, { url });
  if (state !== 'blank') {
    b.context.SM_makePracticeData();
    addAwayAnswers(b);
    b.ui.answers.push({ text: 'Practice dinner B' }, { text: '2026-11-10' });
    b.context.SM_addPastEvent();
  } else {
    b.context.SM_getDashboardLink();
  }
  if (state === 'sorted' || state === 'problems' || state === 'late') {
    b.ui.answers.push({ text: 'Practice run in the preview' });
    b.context.SM_sort();
  }
  if (state === 'problems') {
    // By hand: table 3's faculty move to table 4. Table 3 has no adult, and table 4 has more
    // people than seats. Then Check again, as a person would.
    for (const row of b.sheet('SM Seating').data.slice(2)) if (row && row[0] === 3 && row[2] === 'Faculty') row[0] = 4;
    b.context.SM_checkAgain();
  }
  b.options.web = true;
  if (state === 'late') addLateAnswers(b);
  if (as) b.setUser(as);
  return b;
}
// Answers that come in after the Sort (Dec 11), so Seating says who to seat and who to take off:
// a faculty member who hadn't answered answers Yes, a new student is added to Students, and a
// seated junior goes on Not coming for this meal.
function addLateAnswers(b) {
  const email = b.context.SMPractice.make().planted.facultyNoAnswer[0];
  const words = b.sheet('Faculty list').rows().find(r => r[1] === email)[0].split(' ');
  const f = b.sheet('Faculty');
  f.getRange(f.getLastRow() + 1, 1, 1, 9).setValues([['12/09/2026 8:30:00', email, words.slice(1).join(' ') + ', ' + words[0].charAt(0), 'YES', 'NO', 'No Guests', '', 'No preference',
    'I prefer to sit with family or a veteran colleague']]);
  const s = b.sheet('Students'), row = s.rows().find((r, i) => i > 0 && r[3] && r[6] === 'Fall').slice();
  row[0] = 'Lark'; row[1] = 'Lark'; row[2] = 'Lateson'; row[3] = 'lark.lateson@example.org';
  s.getRange(s.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  const seated = b.sheet('SM Seating').rows().slice(2).find(r => r[2] === 'Student' && r[3] === 'Junior' && !r[4] && r[5]);
  b.context.SM_api('addNotComing', JSON.stringify({ ids: [String(seated[5]).toLowerCase()], why: 'Sick', every: false }));
}
// Two practice faculty who wrote they won't be there, so People shows "Not coming, from what
// they wrote": one in their only answer, one in an earlier answer that a later one doesn't repeat.
function addAwayAnswers(b) {
  const f = b.sheet('Faculty'), rows = f.rows(), h = rows[0];
  const col = re => h.findIndex(c => re.test(c)) + 1;
  const email = col(/^Email/), colleagues = col(/colleagues/i), other = col(/^OTHER/), time = col(/^Timestamp/);
  const rowOf = address => rows.findIndex(r => r[email - 1] === address) + 1;
  f.getRange(rowOf('reese.fillhaven@example.org'), colleagues).setValue('N/A, I will be on my honeymoon');
  const d = rowOf('darby.standstead@example.org'), later = rows[d - 1].slice();
  f.getRange(d, other).setValue('Traveling that week, sorry');
  later[time - 1] = '11/06/2026 9:15:00';
  f.getRange(rows.length + 1, 1, 1, later.length).setValues([later]);
}
function session(key, query, url) {
  if (query.fresh || !sessions.has(key)) sessions.set(key, makeSession(query.state in STATES ? query.state : 'empty', query.as || '', url));
  return sessions.get(key);
}

// ---------- The stand-in for google.script.run ----------

function standIn(key, query) {
  const fail = query.fail === 'accounts' ? 'accounts' : '';
  const delay = Math.max(0, Math.min(5000, Number(query.delay) || 150));
  return '<script>\n/* ' + STAND_IN_MARK + '. Only npm run preview adds this; it is never in the paste file. */\n(function () {\n' +
    '  var SESSION = ' + JSON.stringify(key) + ', FAIL = ' + JSON.stringify(fail) + ', DELAY = ' + delay + ';\n' +
    '  function runner(ok, bad) {\n' +
    '    return {\n' +
    '      withSuccessHandler: function (fn) { return runner(fn, bad); },\n' +
    '      withFailureHandler: function (fn) { return runner(ok, fn); },\n' +
    '      SM_api: function (action, json) {\n' +
    '        if (FAIL === "accounts") { setTimeout(function () { if (bad) bad(new Error("ScriptError: We\'re sorry, a server error occurred while reading from storage. Error code PERMISSION_DENIED.")); }, DELAY); return; }\n' +
    '        fetch("/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ session: SESSION, action: action, json: json }) })\n' +
    '          .then(function (res) { return res.json(); })\n' +
    '          .then(function (out) { setTimeout(function () { if (out.error) { if (bad) bad(new Error(out.error)); } else if (ok) ok(out.json); }, DELAY); })\n' +
    '          .catch(function (e) { if (bad) bad(e); });\n' +
    '      }\n' +
    '    };\n' +
    '  }\n' +
    '  window.google = { script: { run: runner(null, null) } };\n' +
    '}());\n</script>';
}

function attr(v) { return String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); }

// The page for one request: the same HTML doGet (or the menu's box) makes, plus the stand-in.
function pageFor(query, url) {
  const key = [query.state in STATES ? query.state : 'empty', query.as || ''].join('|');
  const b = session(key, query, url);
  let html;
  if (query.mode === 'open' || query.mode === 'link') html = b.context.smPage_({ where: 'dialog', mode: query.mode, url }).getContent();
  else if (query.where === 'dialog') html = b.context.smPage_({ where: 'dialog', mode: 'app' }).getContent();
  else html = b.context.doGet({ parameter: query }).getContent();
  if (query.view) html = html.replace('<body ', '<body data-view="' + attr(query.view) + '" ');
  return html.replace('<head>', '<head>\n' + standIn(key, query));
}

// The component kit: the page's own styles and app.js, with every component laid out.
function kitPage(query, url) {
  const key = 'sorted|';
  session(key, { state: 'sorted' }, url);
  return page()
    .replace('<head>', '<head>\n' + standIn(key, query))
    .replace('<body data-where="web">', '<body data-where="web" data-mode="kit">')
    .replace('</body>', '<script>\n' + fs.readFileSync(KIT_FILE, 'utf8') + '\n</script>\n</body>');
}

// ---------- The server ----------

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 5e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function start(port, quiet) {
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const query = Object.fromEntries(u.searchParams);
    const url = 'http://localhost:' + server.address().port + '/';
    try {
      if (req.method === 'POST' && u.pathname === '/api') {
        const body = JSON.parse(await readBody(req) || '{}');
        const b = sessions.get(body.session);
        if (!b) return send(res, 200, 'application/json', JSON.stringify({ error: 'The preview restarted. Reload the page.' }));
        const t = Date.now(), json = b.context.SM_api(String(body.action), body.json === undefined ? '' : String(body.json));
        if (!quiet) console.log('SM_api ' + body.action + ' (' + (Date.now() - t) + ' ms)');
        return send(res, 200, 'application/json', JSON.stringify({ json }));
      }
      if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Only GET and POST /api.');
      if (u.pathname === '/favicon.ico') return send(res, 204, 'text/plain', '');
      freshBundle();
      if (u.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', pageFor(query, url));
      if (u.pathname === '/kit') return send(res, 200, 'text/html; charset=utf-8', kitPage(query, url));
      return send(res, 404, 'text/plain', 'Not here. Try / or /kit.');
    } catch (e) {
      if (!quiet) console.error(e);
      return send(res, 500, 'text/plain', 'The preview hit a problem: ' + (e && e.stack || e));
    }
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;
  start(port).then(server => {
    const base = 'http://localhost:' + server.address().port;
    console.log('Seated Meals preview on ' + base + ' (practice data only; Ctrl+C stops it)\n');
    for (const [name, what] of Object.entries(STATES)) console.log('  ' + (base + '/?state=' + name).padEnd(48) + what);
    console.log('  ' + (base + '/kit').padEnd(48) + 'every component');
    console.log('  ' + (base + '/?as=stranger@example.org').padEnd(48) + 'someone who can\'t open the spreadsheet');
    console.log('  ' + (base + '/?fail=accounts').padEnd(48) + 'Google\'s more-than-one-account error');
    console.log('  ' + (base + '/?where=dialog').padEnd(48) + 'the page inside the spreadsheet');
    console.log('  ' + (base + '/?mode=open').padEnd(48) + 'the box Open dashboard shows (also mode=link)');
    console.log('\nAdd &view=people (or seating, share, year) to open a screen, &fresh=1 to start a state over,');
    console.log('&delay=1500 to slow every answer down. Edits show on reload: the page rebuilds itself.');
  });
}
module.exports = { start, STAND_IN_MARK, STATES };
