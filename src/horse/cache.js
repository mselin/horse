// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// IndexedDB cache for baked meshes.
//
// What it is for. A mesh baked in this browser is stored here, keyed by a
// hash of the sculpt definition, so the multi-second bake only runs when the
// anatomy actually changes. It keeps the KEEP most recently used meshes (one
// per quality), so switching quality and back does not bake again.
//
// How it is loaded. The bake worker writes it (horse.worker.js: cacheWarm,
// cacheReady, cachePut); the page reads it (Horse.js: cacheWarm, cacheGet,
// cacheLikely, cacheHint). sculptKey also names the file the build bakes
// (bakefile.js), so Horse.js, preview.js and tools/bake.mjs call it, and
// tools/bake.mjs takes FIELDS as the list of a mesh's arrays.
//
// The idea. Two object stores share the key: one holds the meshes, the other
// when each was last loaded or stored, which decides what is dropped. Opening
// IndexedDB can take seconds, so each thread opens it once, early, and a list
// of the stored keys in localStorage says at once whether a lookup is worth
// waiting for (docs/research/render-perf.md, P3).
//
// What it leaves out. Nothing here reports a failure: with no IndexedDB, a
// database blocked by another tab or a failed write, a lookup finds nothing
// and the caller bakes. A mesh that came from the build's file is not stored:
// the browser's HTTP cache has the file.

import { HORSE_NODES, VEINS, WHORL } from './anatomy.js';
import { BONE_DEFS } from './rig.js';

const DB = 'horse-bake-cache';
const STORE = 'meshes';
const USED = 'used'; // key → when it was last loaded or stored
const KEEP = 3; // meshes kept: one per quality (bakefile.js CELL)
const HINT = 'horse-bake-keys'; // localStorage: the keys the page has seen stored
// the arrays of a baked mesh, as bakeHorse (bake.js) names them
export const FIELDS = ['positions', 'normals', 'indices', 'skinIndex', 'skinWeight', 'tangent', 'mats', 'aoCurv', 'vein', 'muscle', 'cor', 'sharp'];

// The key of a mesh: a hash of everything the bake reads, which is the cell
// size, the bones, the anatomy nodes, the veins and the whorl, with a version
// number that stands for the bake's own code.
// Numbers are rounded to 9 digits: Math.pow and its kin can differ in the last
// bit between JavaScript engines (Node's and Chromium's do, in the eyelid
// radii), and the build bakes the file in Node for the page to find by this
// key.
export function sculptKey(cell) {
  const json = JSON.stringify(
    {
      cell,
      v: 10, // bump whenever bake.js output changes
      bones: BONE_DEFS,
      nodes: HORSE_NODES.map((n) => [n.def, n.k, n.op, n.stage, n.mat, n.hair, n.wk, n.name]),
      veins: VEINS,
      whorl: WHORL,
    },
    (k, x) => (typeof x === 'number' ? +x.toPrecision(9) : x),
  );
  // FNV-1a 32 bit, twice: the second with another seed and multiplier
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}

// One connection per thread, opened on first use (open, at the end).
let dbP = null;

// Starts opening the database, so the lookup does not wait for it later.
export function cacheWarm() {
  open().catch(() => {});
}

// The stored mesh, or null when there is none, it lacks a field or the
// database cannot be read. A hit also notes the time, so the mesh counts as
// recently used.
export async function cacheGet(key) {
  try {
    const db = await open();
    const hit = await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(key);
      r.onsuccess = () => resolve(r.result && FIELDS.every((f) => r.result[f]) ? r.result : null);
      r.onerror = () => resolve(null);
    });
    if (hit) db.transaction(USED, 'readwrite').objectStore(USED).put(Date.now(), key);
    return hit;
  } catch {
    return null;
  }
}

// Whether the database is open within `ms`: true, false if it cannot be
// opened, null if it is still opening.
export function cacheReady(ms) {
  return Promise.race([
    open().then(() => true, () => false),
    new Promise((r) => setTimeout(() => r(null), ms)),
  ]);
}

// Stores a mesh and drops all but the KEEP most recently used. Resolves once
// IndexedDB has copied the arrays (put() copies them before it returns), so the
// caller may then transfer them, to { written }, which settles when the write
// is on disk (true) or has failed (false).
export async function cachePut(key, data) {
  let db;
  try {
    db = await open();
  } catch {
    return { written: Promise.resolve(false) };
  }
  const tx = db.transaction([STORE, USED], 'readwrite');
  const meshes = tx.objectStore(STORE), used = tx.objectStore(USED);
  const rec = {};
  for (const f of FIELDS) rec[f] = data[f];
  meshes.put(rec, key);
  used.put(Date.now(), key);
  const keysReq = meshes.getAllKeys();
  const usedReq = used.openCursor();
  const when = new Map();
  usedReq.onsuccess = () => {
    const c = usedReq.result;
    if (c) {
      when.set(c.key, c.value);
      c.continue();
      return;
    }
    // meshes stored before USED existed count as the oldest
    const keys = keysReq.result.slice().sort((a, b) => (when.get(b) ?? 0) - (when.get(a) ?? 0));
    for (const k of keys.slice(KEEP)) {
      meshes.delete(k);
      used.delete(k);
    }
  };
  const written = new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = tx.onabort = () => resolve(false);
  });
  return { written };
}

// Whether this browser has probably stored the mesh already: localStorage
// answers at once, while opening IndexedDB can take seconds. Only a hint.
export function cacheLikely(key) {
  try {
    return JSON.parse(localStorage.getItem(HINT) || '[]').includes(key);
  } catch {
    return false;
  }
}

// Records the hint: whether the mesh under `key` is stored, newest first and
// at most KEEP keys, as the database itself keeps.
export function cacheHint(key, stored) {
  try {
    const keys = JSON.parse(localStorage.getItem(HINT) || '[]').filter((k) => k !== key);
    if (stored) keys.unshift(key);
    localStorage.setItem(HINT, JSON.stringify(keys.slice(0, KEEP)));
  } catch {
    /* only a hint */
  }
}

// Opens the database once and gives every caller the same promise. Version 2
// is the layout with the USED store beside the meshes; an upgrade adds
// whichever store is missing and keeps what is stored. The promise rejects
// where there is no IndexedDB or another tab blocks the upgrade.
function open() {
  dbP ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(USED)) db.createObjectStore(USED);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // let a newer page upgrade it
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('cache blocked by another tab')); // bake instead of waiting
  });
  return dbP;
}
