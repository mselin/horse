// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Bundle size budget for the built site (run after `npm run build`): fails if
// the JavaScript or CSS in dist/assets grows past the budget, measured gzipped,
// as a browser downloads it. Phones pay for every kilobyte, so raise a budget
// on purpose, in the same pull request that needs it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// bytes, gzip; at the end of 2026 about 227.6 kB of JavaScript (main chunk
// and bake worker) and 4.5 kB of CSS, 3 kB of it lil-gui's stylesheet (loaded
// as a file rather than injected, so the Content-Security-Policy can keep
// style-src to 'self')
const BUDGET = { js: 240_000, css: 6_000 };
const dir = 'dist/assets';

if (!existsSync(dir)) {
  console.error(`${dir} is missing: run \`npm run build\` first.`);
  process.exit(1);
}
const total = { js: 0, css: 0 };
for (const f of readdirSync(dir).sort()) {
  const kind = f.endsWith('.js') ? 'js' : f.endsWith('.css') ? 'css' : null;
  if (!kind) continue;
  const gz = gzipSync(readFileSync(`${dir}/${f}`)).length;
  total[kind] += gz;
  console.log(`${f}: ${(gz / 1000).toFixed(1)} kB gzip`);
}
if (total.js === 0) {
  console.error(`No JavaScript in ${dir}: the build looks broken.`);
  process.exit(1);
}
let over = false;
for (const k of Object.keys(BUDGET)) {
  const ok = total[k] <= BUDGET[k];
  over ||= !ok;
  console.log(`${k}: ${(total[k] / 1000).toFixed(1)} kB of ${(BUDGET[k] / 1000).toFixed(1)} kB ${ok ? 'ok' : 'OVER BUDGET'}`);
}
if (over) {
  console.error('Over the size budget: shrink the change, or raise BUDGET in tools/size-check.mjs on purpose.');
  process.exit(1);
}
