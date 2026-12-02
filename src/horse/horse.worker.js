// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Bakes the mesh, stores it in the cache and hands the arrays to the page
// without copying them on the page's thread.
import { bakeHorse } from './bake.js';
import { cacheWarm, cacheReady, cachePut, FIELDS } from './cache.js';

self.onmessage = async (e) => {
  const { cell, key } = e.data;
  if (key) cacheWarm(); // opens while the bake runs
  const result = bakeHorse({
    cell,
    onProgress: (p, label) => self.postMessage({ type: 'progress', p, label }),
  });
  let written = Promise.resolve(false);
  const ready = key ? await cacheReady(50) : false;
  if (ready) {
    written = (await cachePut(key, result)).written; // put() has copied the arrays
  } else if (ready === null) {
    // still opening: store copies later rather than hold the mesh back
    const copy = {};
    for (const f of FIELDS) copy[f] = result[f].slice();
    written = cachePut(key, copy).then((p) => p.written);
  }
  self.postMessage({ type: 'done', result }, FIELDS.map((f) => result[f].buffer));
  // closing before the write is on disk would abort it
  self.postMessage({ type: 'stored', ok: await written });
  self.close();
};
