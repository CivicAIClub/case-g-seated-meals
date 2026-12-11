'use strict';
// A whole year in the preview, the way Mr. Gibbs would use it, saving a picture at each step to
// docs/screens/. These are the pictures in docs/how-to.md and the pull request.
//
//   node scripts/walkthrough.cjs
//
// 1. Candlelight: mixed forms, Festival Chorus faculty not seated, a pasted Not coming list,
//    juniors and sophomores wait, two hand moves, make the lists, save to the year.
// 2. A winter advisory dinner: groups kept together by advisory.
// 3. A lunch with the same tables as the dinner before it.
// Then the year, the phone view and the page for someone without access, and (Dec 11) Seating
// after late answers: who to seat and who to take off, and Add someone at a table.
//
// Everything runs on practice data (made-up people). Like scripts/screens.cjs, it needs Playwright
// already installed on the computer (the club's cloud setup has it); npm test never runs this.
// Any console error on the page makes it fail.
const path = require('node:path');
const fs = require('node:fs');
const { start } = require('./preview.cjs');

const OUT = path.join(__dirname, '..', 'docs', 'screens');
const LAPTOP = { width: 1440, height: 900 };

async function run() {
  let playwright;
  try { playwright = require('playwright'); } catch (e) { console.error('No headless browser here: this needs Playwright already installed on the computer.'); process.exitCode = 1; return; }
  fs.mkdirSync(OUT, { recursive: true });
  const server = await start(0, true), base = 'http://localhost:' + server.address().port;
  const browser = await playwright.chromium.launch();
  const errors = [];
  try {
    const page = await openPage(browser, errors, base + '/?state=empty&fresh=1', LAPTOP);
    const step = helpers(page);
    await candlelight(step, page);
    await advisoryDinner(step, page);
    await sameTablesLunch(step, page);
    await page.close();

    // The phone view: a read-only summary of the meal in progress.
    const phone = await openPage(browser, errors, base + '/?state=sorted&fresh=1&view=share', LAPTOP);
    await phone.click('[data-action="makeLists"]');
    await helpers(phone).settle();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.evaluate(() => { document.getElementById('toasts').innerHTML = ''; });
    await phone.mouse.move(0, 0);   // off the page, so no button shows its hover color
    await phone.waitForTimeout(300);
    await phone.screenshot({ path: path.join(OUT, '16-phone.png'), fullPage: true });
    console.log('Saved docs/screens/16-phone.png');
    await phone.close();

    // Someone whose account can't open the spreadsheet.
    const stranger = await openPage(browser, errors, base + '/?as=stranger@example.org&fresh=1', LAPTOP);
    await stranger.screenshot({ path: path.join(OUT, '17-no-access.png') });
    console.log('Saved docs/screens/17-no-access.png');
    await stranger.close();

    // Answers that came in after the Sort (Dec 11): the notices above the room, then Add someone
    // in a table's panel.
    const late = await openPage(browser, errors, base + '/?state=late&fresh=1&view=seating', LAPTOP);
    const lateStep = helpers(late);
    await lateStep.shot('18-seating-late-answers');
    await lateStep.click('.room [data-table="3"]');
    await late.waitForSelector('#panel.is-open');
    await lateStep.click('#panel [data-action="addSomeone"]');
    await late.waitForSelector('#add-person-options:not([hidden])');
    await lateStep.shot('19-add-someone');
    await late.close();
  } finally {
    await browser.close();
    server.close();
  }
  if (errors.length) { console.error('Console errors:\n' + errors.join('\n')); process.exitCode = 1; }
}

async function candlelight(step, page) {
  // Set up: juniors and sophomores wait (seniors and freshmen are taken off both lists).
  for (const list of ['waiterForms', 'assistantForms']) {
    for (const form of ['Senior', 'Freshman']) await step.click(`label.chip:has(input[data-change="${list}"][value="${form}"])`);
  }
  await step.settle();
  await step.shot('01-candlelight-setup', { full: true });

  // People: paste the list of students who aren't coming, pick the one name it wasn't sure of.
  await step.click('#step-people');
  await step.settle();
  await step.click('[data-action="pasteOpen"]');
  await step.type('#paste-text', 'Cricket Demobrook\nDemoford, Scout\nDraftdale, B\nPip Examplestone\nZephyr Nobodyhere');
  await step.type('#paste-why', 'Orchestra eats early');
  await step.click('[data-action="pasteMatch"]');
  await page.waitForSelector('.paste-result');
  await step.shot('02-paste-not-coming');
  await step.click('#amb-0-0');
  await step.click('[data-action="pasteAdd"]');
  await step.settle();
  await step.shot('03-people', { full: true });

  // Seating: sort, then move two students from table 3 by hand.
  await step.click('#step-seating');
  await step.settle();
  await step.shot('04-seating-before');
  await step.click('[data-action="sort"]');
  await step.settle();
  await step.shot('05-seating-sorted', { full: true });
  await step.click('.room [data-table="3"]');
  await page.waitForSelector('#panel.is-open');
  const students = await page.$$eval('#panel .person-row', rows => rows
    .filter(r => !r.querySelector('.badge.is-info') && /Senior|Junior|Sophomore|Freshman/.test(r.textContent))
    .map(r => r.querySelector('select').getAttribute('data-key')));
  await page.selectOption(`#panel select[data-key="${students[0]}"]`, '4');
  await step.settle();
  await page.selectOption(`#panel select[data-key="${students[1]}"]`, '5');
  await step.settle();
  await step.shot('06-table-after-moves');
  await page.keyboard.press('Escape');

  // Share: make the lists, then save the meal to the year.
  await step.click('#step-share');
  await step.settle();
  await step.click('[data-action="makeLists"]');
  await step.settle();
  await step.shot('07-share-lists-made');
  await step.click('[data-action="saveToYear"]');
  await page.waitForSelector('dialog[open]');
  await step.shot('08-save-to-year');
  await step.click('#dialog-confirm');
  await step.settle();
}

async function advisoryDinner(step, page) {
  await step.click('#view [data-action="go"][data-view="newMeal"]');
  await page.waitForSelector('dialog[open]');
  await page.fill('#nm-name', 'Winter advisory dinner');
  await page.fill('#nm-date', '2027-01-20');
  await page.locator('#nm-date').blur();   // so the picture doesn't show the browser's highlight in the date
  await step.shot('09-new-meal');
  await step.click('#dialog-confirm');
  await step.settle();
  await step.click('label.choice:has(input[value="Together"])');
  await step.settle();
  await step.shot('10-advisory-setup');
  await step.click('#step-seating');
  await step.settle();
  await step.click('[data-action="sort"]');
  await step.settle();
  await step.shot('11-advisory-sorted', { full: true });
  await step.click('#step-share');
  await step.settle();
  await step.click('[data-action="makeLists"]');
  await step.settle();
  await step.click('[data-action="saveToYear"]');
  await page.waitForSelector('dialog[open]');
  await step.click('#dialog-confirm');
  await step.settle();
}

async function sameTablesLunch(step, page) {
  await step.click('#view [data-action="go"][data-view="newMeal"]');
  await page.waitForSelector('dialog[open]');
  await page.fill('#nm-name', 'Sit-down lunch');
  await page.fill('#nm-date', '2027-01-25');
  await page.locator('#nm-date').blur();
  const choices = await page.$$eval('#nm-same option', options => options.map(o => [o.value, o.textContent]));
  await page.selectOption('#nm-same', choices.find(c => /Winter advisory/.test(c[1]))[0]);
  await step.shot('12-new-lunch-same-tables');
  await step.click('#dialog-confirm');
  await step.settle();
  await step.shot('13-lunch-setup');
  await step.click('#step-seating');
  await step.settle();
  await step.click('[data-action="sort"]');
  await step.settle();
  await step.shot('14-lunch-sorted', { full: true });
  await step.click('#meal-switcher');
  await step.click('#meal-menu [data-view="year"]');
  await page.waitForSelector('.data-table');
  await step.settle();
  await step.shot('15-the-year', { full: true });
}

async function openPage(browser, errors, url, size) {
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: 2 });
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#view:not([aria-busy]), .center-page', { timeout: 15000 });
  await page.waitForTimeout(400);
  return page;
}

// Small steps shared by the three meals.
function helpers(page) {
  return {
    async click(selector) { await page.click(selector); await page.waitForTimeout(150); },
    async type(selector, text) { await page.fill(selector, text); await page.dispatchEvent(selector, 'input'); },
    // Wait until the page has its answer and nothing is waiting to be saved.
    async settle() {
      await page.waitForFunction(() => window.SM && SM.state && !SM.busy && !SM.unsaved() && SM.saving !== 'saving', null, { timeout: 20000 });
      await page.waitForTimeout(300);
    },
    async shot(name, o = {}) {
      // Clear the last message box so it doesn't cover the screen (or float mid-page in a
      // whole-page picture).
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250);   // let a button's hover color fade before the picture
      await page.evaluate(full => { if (full) window.scrollTo(0, 0); document.getElementById('toasts').innerHTML = ''; }, !!o.full);
      await page.screenshot({ path: path.join(OUT, name + '.png'), fullPage: !!o.full });
      console.log('Saved docs/screens/' + name + '.png');
    }
  };
}

run().catch(e => { console.error(e); process.exitCode = 1; });
