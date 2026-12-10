'use strict';
// Screenshots of the preview, for docs/screens/ and for checking a screen by eye.
//
//   node scripts/screens.cjs [--size 1440x900] [--full] name=path [name=path ...]
//
// Each shot is a name and a preview path, like "1-setup-empty=/?state=empty&view=setup". After the
// path, steps separated by | run before the picture: click:<css selector>, press:<key>,
// type:<selector>=<text>, wait:<milliseconds>. Pictures go to docs/screens/<name>.png. Console
// errors on any page are printed, and make the script fail.
//
// It needs a headless browser. It uses Playwright when the computer already has it (the club's
// cloud setup does); it is not a dependency of this repo, and npm test never runs this script.
const path = require('node:path');
const fs = require('node:fs');
const { start } = require('./preview.cjs');

function parseArgs(argv) {
  const o = { size: [1440, 900], full: false, shots: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--size') { const m = String(argv[++i]).match(/^(\d+)x(\d+)$/); if (!m) throw new Error('--size looks like 1440x900'); o.size = [Number(m[1]), Number(m[2])]; }
    else if (a === '--full') o.full = true;
    else { const at = a.indexOf('='); if (at < 1) throw new Error('Each shot is name=path, not ' + a); o.shots.push({ name: a.slice(0, at), path: a.slice(at + 1) }); }
  }
  return o;
}

async function run() {
  const o = parseArgs(process.argv.slice(2));
  if (!o.shots.length) { console.log('Usage: node scripts/screens.cjs [--size 1440x900] [--full] name=path [name=path ...]'); return; }
  let playwright;
  try { playwright = require('playwright'); } catch (e) { console.error('No headless browser here: this needs Playwright already installed on the computer.'); process.exitCode = 1; return; }
  const outDir = path.join(__dirname, '..', 'docs', 'screens');
  fs.mkdirSync(outDir, { recursive: true });
  const server = await start(0, true), base = 'http://localhost:' + server.address().port;
  const browser = await playwright.chromium.launch();
  const errors = [];
  try {
    for (const shot of o.shots) {
      const [where, ...steps] = shot.path.split('|');
      const page = await browser.newPage({ viewport: { width: o.size[0], height: o.size[1] }, deviceScaleFactor: 2 });
      page.on('console', m => { if (m.type() === 'error') errors.push(shot.name + ': ' + m.text()); });
      page.on('pageerror', e => errors.push(shot.name + ': ' + e.message));
      await page.goto(base + where);
      await page.waitForSelector('#view:not([aria-busy]), .center-page', { timeout: 15000 });
      await page.waitForTimeout(400);
      for (const step of steps) {
        const at = step.indexOf(':'), kind = step.slice(0, at), arg = step.slice(at + 1);
        if (kind === 'click') await page.click(arg);
        else if (kind === 'press') await page.keyboard.press(arg);
        else if (kind === 'type') { const eq = arg.indexOf('='); await page.fill(arg.slice(0, eq), arg.slice(eq + 1)); }
        else if (kind === 'wait') await page.waitForTimeout(Number(arg));
        else throw new Error('Unknown step ' + step);
        await page.waitForTimeout(250);
      }
      const file = path.join(outDir, shot.name + '.png');
      await page.screenshot({ path: file, fullPage: o.full });
      console.log('Saved docs/screens/' + shot.name + '.png');
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (errors.length) { console.error('Console errors:\n' + errors.join('\n')); process.exitCode = 1; }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
