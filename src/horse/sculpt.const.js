// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// What the page needs to know of the sculpt, worked out by the build.
//
// What it is for. The page draws a mesh that was baked from the sculpt
// (anatomy.js) and needs two things of the sculpt itself: a name for it, to
// ask for the mesh that was baked from this sculpt and no other, and the
// frame of a nostril, for the breathing flare. Importing anatomy.js for those
// put the whole sculpt and the field that evaluates it (sdf.js) in the page's
// script, to be loaded and run at every visit
// (docs/research/render-perf.md, P1).
//
// How it is loaded. cache.js takes SCULPT for the key of a mesh, and coat.js
// takes NOSTRIL. The build runs this module in Node and gives the page its
// exports as literals (vite.config.js, constModules), so nothing it imports
// reaches the page through it. The dev server, preview.html and the tools in
// tools/ run it as it stands.
//
// The idea. The name is a hash of everything the bake reads apart from the
// cell size: the same sculpt has the same name wherever it is worked out, and
// any change to it gives another.
//
// What it leaves out. The cell size is not in the name: cache.js adds it,
// since the page chooses it. An export here has to be a value that JSON
// carries whole, or the build stops.

import { HORSE_NODES, VEINS, WHORL } from './anatomy.js';
import { BONE_DEFS } from './rig.js';

// The sculpt's name: the bones, the anatomy nodes, the veins and the whorl,
// with a version number that stands for the bake's own code.
// Numbers are rounded to 9 digits: Math.pow and its kin can differ in the last
// bit between JavaScript engines (Node's and Chromium's do, in the eyelid
// radii), and the dev server's page works the name out in the browser to find
// a file that Node named.
export const SCULPT = hash(
  JSON.stringify(
    {
      v: 10, // bump whenever bake.js output changes
      bones: BONE_DEFS,
      nodes: HORSE_NODES.map((n) => [n.def, n.k, n.op, n.stage, n.mat, n.hair, n.wk, n.name]),
      veins: VEINS,
      whorl: WHORL,
    },
    (k, x) => (typeof x === 'number' ? +x.toPrecision(9) : x),
  ),
);

// The right nostril's frame, as the head's sculpt laid it out on the muzzle.
export { NOSTRIL } from './anatomy.js';

// FNV-1a 32 bit, twice: the second with another seed and multiplier. 16 hex
// digits at most.
function hash(text) {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}
