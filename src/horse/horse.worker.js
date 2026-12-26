// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Gets the horse mesh off the page's thread.
//
// What it is for. It downloads and decodes the file the build baked
// (bakefile.js) or, when there is none for this sculpt, bakes the mesh and
// stores it in the cache. Either way the arrays are handed to the page
// without copying them.
//
// How it is run. This is the worker's entry module. bakeInWorker (Horse.js)
// starts one worker for one mesh and posts it one message,
// { cell, key, file }: the cell size to bake at, the cache key to store a
// bake under (null: do not store it) and the URL of the baked file (null: do
// not download one). The worker answers with four types of message:
// 'progress' ({ p, label }) while it works, 'nofile' ({ reason }) when the
// file could not be used, 'done' ({ result, source }) with the mesh and where
// it came from ('file' or 'bake') and, after a bake, 'stored' ({ ok }): whether
// the cache has it. Then it closes itself.
//
// The idea. The bake and the cache are loaded only when needed, so a visit
// that gets the file does not download them. A baked mesh goes to the page as
// soon as it is ready, and the write to the cache finishes after that
// (docs/research/render-perf.md, P1 and P3).
//
// What it leaves out. It never reads the cache: the page looks the mesh up
// itself (Horse.js, loadHorseMesh). A mesh from the file is not stored in the
// cache. It catches no error from the bake: that reaches the page as the
// worker's error event.
import { fetchBake } from './bakefile.js';

// The mesh is megabytes of typed arrays. Their buffers go in the message's
// transfer list, so they move to the page rather than being copied.
const hand = (result, source) => self.postMessage({ type: 'done', result, source }, Object.values(result).filter(ArrayBuffer.isView).map((a) => a.buffer));

// The one message a worker gets. The parts in order: try the baked file, and
// if that fails load the bake, bake, hand the mesh over and see the write to
// the cache through.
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
  // The cache gets 50 ms more to finish opening once the bake is done, so a
  // slow database does not hold the mesh back.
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
