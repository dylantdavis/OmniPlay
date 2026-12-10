#!/usr/bin/env node
/* ==========================================================================
   OmniPlay — tools/check-contrast.mjs
   Checks every colour theme against WCAG 2.2 AA, straight from main.css.

   Run it from the project folder:   node tools/check-contrast.mjs
   It exits with code 1 if anything fails, so it can also run in CI.

   How it works (plain words):
     1. Read main.css and find every block whose selector is
        [data-theme="NAME"][data-mode="light|dark"]. Each block is one of the
        12 combinations (6 themes × 2 modes).
     2. Collect the custom properties (--night, --ink, …) in each block. A value
        may point at another token with var(--x), so those are looked up too.
     3. Work out the contrast ratio for each pair of colours that sit on top of
        each other in the real UI, and compare it with the AA minimum.
   ========================================================================== */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const cssPath = join(here, '..', 'main.css');

// Every block must set all of these itself. The Settings previews put a block
// on a small element inside the page, so a token a block forgot would quietly
// be inherited from whatever theme the page is using.
const REQUIRED_TOKENS = [
  '--night', '--surface', '--raised', '--line', '--ink', '--muted',
  '--accent', '--progress', '--done', '--danger', '--slate',
  '--mint', '--forest', '--paper', '--shadow', '--border-w', '--focus-w',
];

/* ---------- 1. Find the theme blocks ---------- */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function findBlocks(css) {
  const blocks = [];
  // A selector list, then { declarations }. Theme blocks hold no nested braces.
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = rule.exec(css))) {
    const selector = match[1];
    const pairs = [...selector.matchAll(/\[data-theme="([a-z]+)"\]\[data-mode="(light|dark)"\]/g)];
    if (!pairs.length) continue;
    const tokens = {};
    for (const decl of match[2].split(';')) {
      const m = decl.match(/^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/);
      if (m) tokens[m[1]] = m[2];
    }
    for (const [, theme, mode] of pairs) blocks.push({ theme, mode, tokens });
  }
  return blocks;
}

/* ---------- 2. Resolve tokens to colours ---------- */
function resolve(tokens, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`${name} refers to itself`);
  seen.add(name);
  const raw = tokens[name];
  if (raw === undefined) return undefined;
  const ref = raw.match(/^var\((--[\w-]+)\)$/);
  return ref ? resolve(tokens, ref[1], seen) : raw;
}

function parseHex(value) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value).trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/* ---------- 3. WCAG contrast ---------- */
// Relative luminance, exactly as the WCAG definition gives it.
function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/* ---------- The pairs that actually meet in the UI ---------- */
// [group, foreground token, background token, minimum, what it is]
const BACKGROUNDS = ['--night', '--surface', '--raised'];
const CHECKS = [
  ...BACKGROUNDS.flatMap((bg) => [
    ['Text', '--ink', bg, 4.5, `body text on ${bg}`],
    ['Text', '--muted', bg, 4.5, `secondary text on ${bg}`],
  ]),
  ['Accent button', '--night', '--accent', 4.5, 'label on an accent button'],
  ['Borders', '--slate', '--night', 3, 'control border on the page'],
  ['Borders', '--slate', '--surface', 3, 'control border on a panel'],
  ['Focus ring', '--mint', '--night', 3, 'focus ring on the page'],
  ['Focus ring', '--mint', '--surface', 3, 'focus ring on a panel'],
  // Not in the brief, but these are also real text or indicators in the UI.
  ['Other', '--accent', '--surface', 4.5, 'accent text (toast action, starred game)'],
  ['Other', '--danger', '--surface', 4.5, 'error text on a panel'],
  ['Other', '--danger', '--night', 4.5, 'error text on the page'],
  ['Other', '--done', '--surface', 4.5, '"Completed" stamp text'],
  ['Other', '--progress', '--surface', 3, '"In progress" badge border'],
  ['Other', '--paper', '--forest', 4.5, '"Ongoing" badge / forest avatar'],
  ['Other', '--night', '--slate', 4.5, 'slate avatar initials'],
  ['Other', '--night', '--danger', 4.5, 'coral avatar initials'],
  ['Other', '--night', '--ink', 4.5, 'ink avatar initials'],
];
// The amber avatar uses dark text in both modes: --night when dark, --ink when light.
const MODE_CHECKS = {
  dark: [
    ['Other', '--night', '--progress', 4.5, 'amber avatar initials'],
    // Cover tiles fade between these, behind big bold initials (3:1 for large text).
    ['Other', '--ink', '--forest', 3, 'cover-tile initials on --forest'],
    ['Other', '--ink', '--slate', 3, 'cover-tile initials on --slate'],
  ],
  light: [['Other', '--ink', '--progress', 4.5, 'amber avatar initials']],
};
// High Contrast flattens the cover tiles to --raised, so the tile checks don't apply.
const SKIP_FOR = { contrast: new Set(['cover-tile initials on --forest', 'cover-tile initials on --slate']) };

const GROUPS = ['Text', 'Accent button', 'Borders', 'Focus ring', 'Other'];

function checkBlock(block) {
  const failures = [];
  const worst = {};
  const list = [...CHECKS, ...(MODE_CHECKS[block.mode] || [])]
    .filter(([, , , , label]) => !(SKIP_FOR[block.theme] && SKIP_FOR[block.theme].has(label)));

  for (const token of REQUIRED_TOKENS) {
    if (block.tokens[token] === undefined) failures.push(`missing ${token}`);
  }
  for (const [group, fg, bg, min, label] of list) {
    const a = parseHex(resolve(block.tokens, fg));
    const b = parseHex(resolve(block.tokens, bg));
    if (!a || !b) { failures.push(`${label}: ${fg} or ${bg} is not a hex colour`); continue; }
    const r = ratio(a, b);
    const margin = r / min; // compare groups fairly when their minimums differ
    if (!worst[group] || margin < worst[group].margin) worst[group] = { r, min, margin };
    if (r < min) failures.push(`${label}: ${fg} on ${bg} is ${r.toFixed(2)}:1, needs ${min}:1`);
  }
  // High Contrast also promises thicker borders and focus rings.
  if (block.theme === 'contrast') {
    const px = (t) => parseFloat(resolve(block.tokens, t));
    if (!(px('--border-w') >= 2)) failures.push('--border-w must be at least 2px');
    if (!(px('--focus-w') >= 4)) failures.push('--focus-w must be at least 4px');
  }
  return { worst, failures };
}

/* ---------- Run and print ---------- */
let css;
try {
  css = stripComments(readFileSync(cssPath, 'utf8'));
} catch (err) {
  console.error(`Couldn't read ${cssPath}: ${err.message}`);
  process.exit(2);
}

const blocks = findBlocks(css);
if (!blocks.length) {
  console.error('No [data-theme][data-mode] blocks found in main.css.');
  process.exit(2);
}

const pad = (s, n) => String(s).padEnd(n);
const cell = (w) => (w ? `${w.r >= w.min ? 'PASS' : 'FAIL'} ${w.r.toFixed(2)}` : '—');
const widths = [18, 14, 15, 13, 12, 12];
console.log('Lowest contrast ratio in each group (AA: text 4.5:1, borders and focus 3:1)\n');
console.log(['Theme / mode', ...GROUPS].map((s, i) => pad(s, widths[i])).join(' '));
console.log(widths.map((w) => '-'.repeat(w)).join(' '));

let failed = 0;
const details = [];
for (const block of blocks) {
  const { worst, failures } = checkBlock(block);
  const name = `${block.theme} ${block.mode}`;
  const status = failures.length ? 'FAIL' : 'pass';
  console.log([`${name}`, ...GROUPS.map((g) => cell(worst[g]))].map((s, i) => pad(s, widths[i])).join(' ') + `  ${status}`);
  if (failures.length) {
    failed += 1;
    details.push(`\n${name}:\n  - ${failures.join('\n  - ')}`);
  }
}

console.log(`\n${blocks.length} combinations checked, ${failed} failing.`);
if (details.length) {
  console.log(details.join('\n'));
  process.exitCode = 1;
}
