'use strict';
// Checks that every text color in the dashboard's tokens is readable on each background it is
// used on: 4.5 to 1 or better (WCAG AA for normal text).
//
//   npm run contrast        (or: node scripts/contrast.cjs)
//
// The pairs come from the tokens block (:root) at the top of apps-script/dashboard/styles.css.
// A color that is used as text says so in its comment, with the backgrounds it sits on:
//
//   --muted: #625e56;   /* quieter text. text on --white --paper */
//
// so a new text color, or a new background for one, is checked as soon as the comment says so.
// npm test runs the same check (tests/look.test.cjs). Plain Node, nothing to install.
const fs = require('node:fs');
const path = require('node:path');

const STYLES = path.join(__dirname, '..', 'apps-script', 'dashboard', 'styles.css');
const LEAST = 4.5;

// The :root block's text, from its opening brace to the matching closing one.
function rootBlock(css) {
  const start = css.indexOf(':root {');
  if (start < 0) throw new Error('styles.css has no :root block');
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return { start, end: i + 1, text: css.slice(start, i + 1) };
  }
  throw new Error('The :root block never closes');
}

// Every token in :root: { '--ink': { value: '#373737', on: ['--white', '--paper'] }, ... }.
// on is the list after "text on" in the token's comment, or [] for a color that isn't text.
function tokens(css) {
  const out = {};
  const re = /^\s*(--[\w-]+)\s*:\s*([^;]+);[ \t]*(?:\/\*(.*?)\*\/)?/gm;
  let m;
  while ((m = re.exec(rootBlock(css).text))) {
    const on = m[3] && /text on ((?:\s*--[\w-]+)+)/.exec(m[3]);
    out[m[1]] = { value: m[2].trim(), on: on ? on[1].trim().split(/\s+/) : [] };
  }
  return out;
}

// A token's color as [r, g, b], following var(--other) until it reaches a #hex color.
function rgb(all, name, seen = []) {
  const t = all[name];
  if (!t) throw new Error(name + ' is not a token in :root');
  if (seen.includes(name)) throw new Error(name + ' refers to itself');
  const ref = /^var\((--[\w-]+)\)$/.exec(t.value);
  if (ref) return rgb(all, ref[1], seen.concat(name));
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t.value);
  if (!hex) throw new Error(name + ' is ' + t.value + ', not a #hex color');
  const h = hex[1].length === 3 ? hex[1].replace(/./g, c => c + c) : hex[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

// WCAG's relative luminance and contrast ratio.
function luminance([r, g, b]) {
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Every text and background pair, with its ratio: [{ text, on, ratio, ok }].
function pairs(css = fs.readFileSync(STYLES, 'utf8')) {
  const all = tokens(css), out = [];
  for (const [name, t] of Object.entries(all)) {
    for (const bg of t.on) {
      const r = ratio(rgb(all, name), rgb(all, bg));
      out.push({ text: name, on: bg, ratio: Math.round(r * 100) / 100, ok: r >= LEAST });
    }
  }
  return out;
}

if (require.main === module) {
  const list = pairs();
  for (const p of list) console.log((p.ok ? 'ok    ' : 'LOW   ') + p.text.padEnd(15) + ' on ' + p.on.padEnd(15) + p.ratio.toFixed(2) + ':1');
  const low = list.filter(p => !p.ok);
  console.log('\n' + list.length + ' pairs, ' + (low.length ? low.length + ' below ' + LEAST + ':1' : 'all at ' + LEAST + ':1 or better') + '.');
  if (low.length) process.exitCode = 1;
}
module.exports = { STYLES, LEAST, rootBlock, tokens, rgb, ratio, pairs };
