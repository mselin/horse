// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Gets the horse mesh off the page's thread: downloads and decodes the file
// the build baked (bakefile.js) or, when there is none for this sculpt, bakes
// it and stores it in the cache. Either way the arrays are handed to the page
// without copying them. The bake and the cache are loaded only when needed, so
// a visit that gets the file does not download them.
import { fetchBake } from './bakefile.js';

// the arrays move to the page rather than being copied
const hand = (result, source) => self.postMessage({ type: 'done', result, source }, Object.values(result).filter(ArrayBuffer.isView).map((a) => a.buffer));

self.onmessage = async (e) => {
  const { cell, key, file } = e.data;
  const onProgress = (p, label) => self.postMessage({ type: 'progress', p, label });
  if (file) {
    try {
      hand(await fetchBake(file, onProgress), 'file'); // not cached: the browser caches the file
      self.close();
      return;
    } catch (err) {
      // no file for this sculpt (a local change not baked yet), or unreadable
      self.postMessage({ type: 'nofile', reason: String(err?.message || err) });
    }
  }
  const [{ bakeHorse }, { cacheWarm, cacheReady, cachePut, FIELDS }] = await Promise.all([import('./bake.js'), import('./cache.js')]);
  if (key) cacheWarm(); // opens while the bake runs
  const result = bakeHorse({ cell, onProgress });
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
  hand(result, 'bake');
  // closing before the write is on disk would abort it
  self.postMessage({ type: 'stored', ok: await written });
  self.close();
};
