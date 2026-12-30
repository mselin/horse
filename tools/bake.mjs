// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Bakes the horse for every quality in Node and writes
// public/bake/<sculpt key>-<format>.bin (src/horse/bakefile.js), which the page
// downloads instead of baking.
//
// How it is run. Before every build (npm run build), or alone (npm run bake):
//   node tools/bake.mjs           bake what is missing or out of date
//   node tools/bake.mjs --force   bake every quality again
// The files are not in the repository (.gitignore), so a fresh checkout bakes
// every quality.
//
// The idea. A file for the current sculpt is kept unless the bake's code
// changed since (a hash in node_modules/.cache); files for other sculpts are
// removed. The main thread works out which files are wanted and starts this
// file again as a worker thread for each quality it has to bake: about 20 s
// in all (docs/research/render-perf.md, P1). Each file is decoded again and
// compared with the bake before it is written, so a broken codec fails the
// build rather than the page.
//
// What it leaves out. It checks the codec and not the bake: a mesh that is
// wrong but survives the round trip passes. A quality that fails writes no
// file, the run exits with 1 and records no hash.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { bakeHorse } from '../src/horse/bake.js';
import { sculptKey, FIELDS } from '../src/horse/cache.js';
import { HORSE_NODES } from '../src/horse/anatomy.js';
import { CELL, bakeFile, encodeBake, decodeBake } from '../src/horse/bakefile.js';

// Where bake/ goes, and where the hash of the bake's code is kept from one
// run to the next.
const DIR = 'public';
const STAMP = 'node_modules/.cache/horse-bake.json';

// largest allowed difference between the decoded file and the bake
// (bakefile.js "Precision"): metres, radians for the unit vectors, else the
// field's own unit. Indices, skin indices and muscle groups must match.
const LIMIT = {
  positions: 4e-5,
  normals: 0.0015,
  tangent: 0.003,
  'tangent.w': 6e-4,
  skinIndex: 0,
  skinWeight: 3e-5,
  mats: 2e-4,
  ao: 2e-4,
  curv: 2e-3,
  vein: 1e-4,
  'muscle group': 0,
  'muscle mask': 3e-4,
  'muscle gradient': 0.03,
  cor: 2.5e-3,
  'sharp tilt': 5e-3,
  groove: 1e-4,
};

// The run. The main thread decides what to bake, bakes it in worker threads
// and reports; a worker thread (the else branch) bakes one quality.
if (isMainThread) {
  // everything is baked again on --force, or when the bake's code is not the
  // code of the last run that passed
  const code = codeHash();
  let stamp = null;
  try {
    stamp = JSON.parse(readFileSync(STAMP, 'utf8')).code;
  } catch {
    /* first run */
  }
  const force = process.argv.includes('--force') || stamp !== code;
  if (force && !process.argv.includes('--force')) console.log('bake: the bake code changed (or no record of it): baking every quality');
  mkdirSync(`${DIR}/bake`, { recursive: true });
  // The key of a mesh is made of each node's def (sculpt.const.js). A node without
  // one could change and keep the key, and a browser that holds the old mesh
  // under it would go on drawing that: the trunk did until 2026-12-26.
  const keyless = HORSE_NODES.filter((n) => !n.def).map((n) => n.name);
  if (keyless.length) {
    console.error(`bake: no def on ${keyless.join(', ')}: the key of the mesh would not follow a change to it (anatomy.js)`);
    process.exit(1);
  }
  // The files the page can ask for: one for each quality, named by the sculpt
  // key and the format. Any other file in the directory goes.
  const want = Object.entries(CELL).map(([q, cell]) => ({ q, cell, file: bakeFile(sculptKey(cell)) }));
  for (const f of readdirSync(`${DIR}/bake`))
    if (!want.some((w) => w.file === `bake/${f}`)) {
      rmSync(`${DIR}/bake/${f}`);
      console.log(`bake: removed stale ${f}`);
    }
  const todo = want.filter((w) => force || !existsSync(`${DIR}/${w.file}`));
  for (const w of want) if (!todo.includes(w)) console.log(`bake: ${w.q} ${w.file} is up to date`);
  // one worker per quality: the bakes are independent and single-threaded
  const results = await Promise.allSettled(
    todo.map(
      (w) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: w });
          worker.once('message', resolve);
          worker.once('error', reject);
          worker.once('exit', (n) => n && reject(new Error(`${w.q}: worker exited with ${n}`)));
        }),
    ),
  );
  // the report: why a quality failed, or its size, its time and the largest
  // error of each array
  let failed = false;
  for (const [i, r] of results.entries()) {
    if (r.status === 'rejected' || r.value.bad) {
      failed = true;
      console.error(`bake: ${todo[i].q} FAILED: ${r.status === 'rejected' ? r.reason?.stack || r.reason : r.value.bad.join('; ')}`);
      continue;
    }
    const s = r.value;
    console.log(
      `bake: ${s.q} ${s.file}: ${s.V} vertices, ${s.T} triangles, baked in ${(s.bakeMs / 1000).toFixed(1)} s, ` +
        `${(s.bytes / 2 ** 20).toFixed(2)} MiB (arrays ${(s.raw / 2 ** 20).toFixed(1)} MiB); largest errors ` +
        Object.entries(s.worst)
          .map(([f, e]) => `${f} ${e.toExponential(1)}`)
          .join(', '),
    );
  }
  if (failed) process.exit(1);
  // only a run in which every bake passed records the code's hash
  mkdirSync('node_modules/.cache', { recursive: true });
  writeFileSync(STAMP, JSON.stringify({ code }));
} else {
  // Bake, encode and gzip, then decode that again and compare. The file is
  // written only when every array is within its limit.
  const { q, cell, file } = workerData;
  const t = performance.now();
  const r = bakeHorse({ cell });
  const bakeMs = performance.now() - t;
  const gz = gzipSync(encodeBake(r), { level: 9 });
  const d = decodeBake(gunzipSync(gz));
  const worst = check(r, d);
  const raw = FIELDS.reduce((n, f) => n + r[f].byteLength, 0);
  const V = r.positions.length / 3, T = r.indices.length / 3;
  if (Array.isArray(worst)) parentPort.postMessage({ q, bad: worst });
  else {
    writeFileSync(`${DIR}/${file}`, gz);
    parentPort.postMessage({
      q,
      file,
      V,
      T,
      bakeMs,
      bytes: gz.length,
      raw,
      worst,
    });
  }
}

// bake.js, bakefile.js and everything they import: sculptKey covers the sculpt
// but not the code, so a change here bakes every quality again
function codeHash() {
  const seen = new Set(), h = createHash('sha256');
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const text = readFileSync(url, 'utf8');
    h.update(text);
    for (const [, rel] of text.matchAll(/from '(\.[^']+)'/g)) visit(new URL(rel, url));
  };
  visit(new URL('../src/horse/bake.js', import.meta.url));
  visit(new URL('../src/horse/bakefile.js', import.meta.url));
  return h.digest('hex');
}

// Compares the bake r with the decoded file d. Returns the list of what is
// wrong, or, when nothing is, the largest difference found for each entry of
// LIMIT. The worker tells the two apart: the list is an array.
function check(r, d) {
  const bad = [];
  const n = (a) => a.length;
  for (const f of FIELDS) if (n(r[f]) !== n(d[f])) bad.push(`${f}: length ${n(d[f])}, baked ${n(r[f])}`);
  if (bad.length) return bad;
  for (let i = 0; i < r.indices.length; i++) if (r.indices[i] !== d.indices[i]) return [`indices differ at ${i}`];
  const V = r.positions.length / 3;
  const worst = {};
  const note = (f, e) => (worst[f] = Math.max(worst[f] ?? 0, e));
  for (let v = 0; v < V; v++) {
    for (let k = 0; k < 3; k++) note('positions', Math.abs(r.positions[v * 3 + k] - d.positions[v * 3 + k]));
    // unit vectors: the length of the difference, about the angle in radians
    note('normals', Math.hypot(...[0, 1, 2].map((k) => r.normals[v * 3 + k] - d.normals[v * 3 + k])));
    note('tangent', Math.hypot(...[0, 1, 2].map((k) => r.tangent[v * 4 + k] - d.tangent[v * 4 + k])));
    note('tangent.w', Math.abs(r.tangent[v * 4 + 3] - d.tangent[v * 4 + 3]));
    for (let k = 0; k < 4; k++) {
      note('skinIndex', Math.abs(r.skinIndex[v * 4 + k] - d.skinIndex[v * 4 + k]));
      note('skinWeight', Math.abs(r.skinWeight[v * 4 + k] - d.skinWeight[v * 4 + k]));
      note('mats', Math.abs(r.mats[v * 4 + k] - d.mats[v * 4 + k]));
      // the shader ignores the vein point where the radius is 0
      if (k < 3 && r.vein[v * 4 + 3] === 0 && d.vein[v * 4 + 3] === 0) continue;
      note('vein', Math.abs(r.vein[v * 4 + k] - d.vein[v * 4 + k]));
    }
    note('ao', Math.abs(r.aoCurv[v * 2] - d.aoCurv[v * 2]));
    note('curv', Math.abs(r.aoCurv[v * 2 + 1] - d.aoCurv[v * 2 + 1]));
    note('muscle group', Math.abs(Math.floor(r.muscle[v * 4]) - Math.floor(d.muscle[v * 4])));
    note('muscle mask', Math.abs(r.muscle[v * 4] - d.muscle[v * 4]));
    for (let k = 1; k < 4; k++) note('muscle gradient', Math.abs(r.muscle[v * 4 + k] - d.muscle[v * 4 + k]));
    for (let k = 0; k < 3; k++) note('cor', Math.abs(r.cor[v * 3 + k] - d.cor[v * 3 + k]));
    for (let k = 0; k < 2; k++) note('sharp tilt', Math.abs(r.sharp[v * 3 + k] - d.sharp[v * 3 + k]));
    note('groove', Math.abs(r.sharp[v * 3 + 2] - d.sharp[v * 3 + 2]));
  }
  for (const [f, e] of Object.entries(worst)) if (!(e <= LIMIT[f])) bad.push(`${f}: off by ${e.toExponential(2)}, limit ${LIMIT[f]}`);
  return bad.length ? bad : worst;
}
