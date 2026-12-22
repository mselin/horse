// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Bundle size budget for the built site (run after `npm run build`): fails if
// the JavaScript or CSS in dist/assets grows past the budget, measured gzipped,
// as a browser downloads it, or the largest baked mesh file in dist/bake does.
// Phones pay for every kilobyte, so raise a budget on purpose, in the same
// pull request that needs it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// bytes, gzip; at the end of 2026 about 252.1 kB of JavaScript: the main
// chunk and the mesh worker (about 233.9 kB, what a visit that gets the baked
// mesh file downloads; grazing's jaw shader and bite, chew and step cycle
// added 1.9 kB, the GPU-limit fallbacks and shader guards 1.3 kB, the hoofbeat volume and adaptive resolution 0.9 kB) and the bake, which the worker loads only when there is no
// file (about 17 kB); and 4.5 kB of CSS, 3 kB of it lil-gui's stylesheet
// (loaded as a file rather than injected, so the Content-Security-Policy can
// keep style-src to 'self')
const BUDGET = { js: 254_000, css: 6_000 };
const dir = 'dist/assets';
// the baked mesh files (tools/bake.mjs; already gzipped): a visit downloads one,
// so the largest counts. About 3.0 MiB for high quality, 1.4 MiB for low.
const BAKE_BUDGET = 3_600_000;
const bakeDir = 'dist/bake';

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
// a build always bakes (npm run build), so no files means a broken build
const bins = existsSync(bakeDir) ? readdirSync(bakeDir).filter((f) => f.endsWith('.bin')) : [];
if (bins.length === 0) {
  console.error(`No baked mesh files in ${bakeDir}: run \`npm run build\`, which bakes them first.`);
  process.exit(1);
}
let largest = 0;
for (const f of bins.sort()) {
  const n = statSync(`${bakeDir}/${f}`).size;
  largest = Math.max(largest, n);
  console.log(`bake/${f}: ${(n / 2 ** 20).toFixed(2)} MiB`);
}
{
  const ok = largest <= BAKE_BUDGET;
  over ||= !ok;
  console.log(`largest baked mesh: ${(largest / 2 ** 20).toFixed(2)} MiB of ${(BAKE_BUDGET / 2 ** 20).toFixed(2)} MiB ${ok ? 'ok' : 'OVER BUDGET'}`);
}
for (const k of Object.keys(BUDGET)) {
  const ok = total[k] <= BUDGET[k];
  over ||= !ok;
  console.log(`${k}: ${(total[k] / 1000).toFixed(1)} kB of ${(BUDGET[k] / 1000).toFixed(1)} kB ${ok ? 'ok' : 'OVER BUDGET'}`);
}
if (over) {
  console.error('Over the size budget: shrink the change, or raise BUDGET or BAKE_BUDGET in tools/size-check.mjs on purpose.');
  process.exit(1);
}
