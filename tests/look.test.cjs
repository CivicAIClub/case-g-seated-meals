'use strict';
// The dashboard's look: Pomfret's colors from one place, square corners, no shadows, the serif
// only at 20 px or more, and every text color readable on its background. These read the page's
// source files; the page itself is looked at in the preview (npm run preview, /kit).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pageFiles } = require('../scripts/build-apps-script.cjs');
const { STYLES, LEAST, rootBlock, tokens, pairs } = require('../scripts/contrast.cjs');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(STYLES, 'utf8');
const block = rootBlock(css);
// The page's files, with styles.css's :root block left out (colors belong there and only there).
const SOURCES = pageFiles().map(rel => {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  return [rel, rel.endsWith('styles.css') ? text.slice(0, block.start) + text.slice(block.end) : text];
});
// styles.css's rules after :root, as [selector, body], comments taken out.
const RULES = [...css.slice(block.end).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]);

function findAll(re) {
  const found = [];
  for (const [rel, text] of SOURCES) text.split('\n').forEach((line, i) => { if (re.test(line)) found.push(rel + ':' + (i + 1) + ': ' + line.trim().slice(0, 100)); });
  return found;
}

test('every text color is readable on each background it is used on', () => {
  const list = pairs(css);
  assert.ok(list.length >= 10, 'the tokens name their text and background pairs');
  for (const name of ['--ink', '--black', '--muted', '--crimson', '--white', '--look-ink']) assert.ok(list.some(p => p.text === name), name + ' is checked');
  assert.deepEqual(list.filter(p => !p.ok).map(p => p.text + ' on ' + p.on + ' is ' + p.ratio + ':1'), [], 'all at ' + LEAST + ':1 or better');
});

test('Pomfret\'s colors are the tokens, and no color is written anywhere else', () => {
  const t = tokens(css);
  assert.equal(t['--crimson'].value, '#aa182c');
  assert.equal(t['--crimson-dark'].value, '#881323');
  assert.equal(t['--paper'].value, '#f3f2ee');
  assert.equal(t['--ink'].value, '#373737');
  assert.deepEqual(findAll(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i), [], 'colors live in the :root block of styles.css');
});

test('corners are square, with no shadows and no gradients', () => {
  // The round tables, the round table in the legend, and the radio dot (round so it never reads as
  // a checkbox).
  const round = ['.tbl', '.room-legend i', '.radio', '.radio:checked::after'];
  const bad = [];
  for (const [selector, body] of RULES) {
    const m = /border-radius\s*:\s*([^;]+)/.exec(body);
    if (!m) continue;
    const v = m[1].trim(), px = /^(\d+(?:\.\d+)?)px$/.exec(v);
    const ok = v === '0' || v === 'var(--corner)' || (px && Number(px[1]) <= 2) || (v === '50%' && selector.split(',').every(s => round.includes(s.trim())));
    if (!ok) bad.push(selector + ' { border-radius: ' + v + ' }');
  }
  assert.deepEqual(bad, []);
  assert.match(block.text, /--corner:\s*0;/);
  assert.deepEqual(findAll(/border-radius\s*:(?!\s*(?:0\b|var\(--corner\)|[0-2]px|50%))/).filter(line => !line.startsWith('apps-script/dashboard/styles.css')), [], 'no corner in a style attribute either');
  assert.deepEqual(findAll(/box-shadow|text-shadow|filter\s*:\s*drop-shadow/), [], 'no shadows: the focus ring is an outline');
  assert.deepEqual(findAll(/gradient\(/), [], 'no gradients');
});

test('the serif is only for big words: 20 px or more', () => {
  const display = Object.entries(tokens(css)).filter(([name]) => /^--display-/.test(name));
  assert.ok(display.length >= 3);
  for (const [name, t] of display) assert.ok(parseFloat(t.value) >= 20, name + ' is ' + t.value);
  const small = [];
  for (const [selector, body] of RULES) {
    if (!/font-family\s*:\s*var\(--serif\)/.test(body)) continue;
    const size = /font-size\s*:\s*([^;]+)/.exec(body);
    const v = size ? size[1].trim() : '(none)';
    const ok = /^var\(--display-\d+\)$/.test(v) || (/^\d+px$/.test(v) && parseInt(v, 10) >= 20) || (/^\d+pt$/.test(v) && parseInt(v, 10) >= 15);
    if (!ok) small.push(selector + ' uses the serif at ' + v);
  }
  assert.deepEqual(small, []);
  assert.match(block.text, /--serif:\s*"Didot", "Bodoni 72", "Bodoni MT", Georgia, serif;/);
  assert.match(block.text, /--sans:\s*"Avenir Next", Avenir, "Segoe UI", Helvetica, Arial, sans-serif;/);
});

test('no decorative drawings: only the menu arrow, close and the drag handle', () => {
  const app = fs.readFileSync(path.join(root, 'apps-script/dashboard/app.js'), 'utf8');
  const icons = /var ICONS = \{([\s\S]*?)\n  \};/.exec(app)[1];
  assert.deepEqual([...icons.matchAll(/^\s+(\w+):/gm)].map(m => m[1]), ['chevron', 'close', 'grip']);
  assert.deepEqual(findAll(/initials/), [], 'the top bar shows the email, not round initials');
});
