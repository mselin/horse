// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Checks the adaptive resolution (src/adaptive.js) against simulated devices:
// each frame's time is the larger of the main thread's work, the graphics
// card's work (in proportion to the pixel count, so the square of the scale)
// and the screen's or the browser's cap, with a little jitter.
//
// node tools/adaptive-check.mjs   (exits 1 when a device ends up wrong)
import { AdaptiveRes } from '../src/adaptive.js';

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// gpu, cpu: ms of work at full resolution; hz: the screen; cap: a frame rate cap
function run({ gpu, cpu = 4, hz = 60, cap = 0, secs = 60, gpuAt, gapAt = -1 }) {
  const res = new AdaptiveRes(() => {});
  const log = [];
  for (let t = 0; t < secs; ) {
    const g = (gpuAt ? gpuAt(t) : gpu) * res.scale ** 2;
    let ms = Math.max(g, cpu, 1000 / hz, cap ? 1000 / cap : 0) * (0.95 + 0.1 * rand());
    if (gapAt >= 0 && t >= gapAt && t - gapAt < 0.1) ms = 30_000; // the tab was hidden for 30 s
    t += ms / 1000;
    const before = res.scale;
    res.update(ms / 1000);
    if (res.scale !== before) log.push(`${t.toFixed(1)}s ${res.scale}`);
  }
  return { scale: res.scale, stopped: res.stopped, log };
}

const cases = [
  ['fast device stays at full resolution', { gpu: 8 }, (r) => r.scale === 1 && !r.log.length],
  ['card-limited at 30 fps steps down to 45+ fps', { gpu: 33 }, (r) => r.scale <= 0.8 && r.scale >= 0.6 && 33 * r.scale ** 2 <= 1000 / 45],
  ['very slow card stops at the 60 % floor', { gpu: 120 }, (r) => r.scale === 0.6],
  ['about a frame a second (software rendering) reaches the floor too', { gpu: 1000, secs: 150 }, (r) => r.scale === 0.6],
  ['a hidden tab (a 30 s frame) changes nothing', { gpu: 8, gapAt: 20 }, (r) => r.scale === 1 && !r.log.length],
  ['30 fps cap (power saving): tries once, back to full, stops', { gpu: 6, cap: 30 }, (r) => r.scale === 1 && r.stopped && r.log.length === 2],
  ['main-thread-limited: back to full and stops', { gpu: 10, cpu: 28 }, (r) => r.scale === 1 && r.stopped],
  ['120 Hz screen, light card: full resolution', { gpu: 7, hz: 120 }, (r) => r.scale === 1 && !r.log.length],
  ['load drops after 30 s: steps back up to full', { gpuAt: (t) => (t < 30 ? 30 : 8), secs: 90 }, (r) => r.scale === 1],
  ['load rises after 30 s: steps down then', { gpuAt: (t) => (t < 30 ? 8 : 33), secs: 90 }, (r) => r.scale <= 0.8],
  [
    'load swings every 8 s: holds still after two undone steps up',
    { gpuAt: (t) => (Math.floor(t / 8) % 2 ? 14 : 26), secs: 200 },
    (r) => r.stopped && r.log.length <= 8,
  ],
];

let bad = 0;
for (const [name, dev, ok] of cases) {
  const r = run(dev);
  const pass = ok(r);
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}: scale ${r.scale}${r.stopped ? ' (stopped)' : ''} · ${r.log.join(', ') || 'no change'}`);
}
// switched off in the panel after stepping down: back to full resolution at once
{
  let applied = 0;
  const res = new AdaptiveRes((x) => (applied = x));
  for (let t = 0; t < 20; t += 0.05 * res.scale ** 2) res.update(0.05 * res.scale ** 2);
  const was = res.scale;
  res.setOn(false);
  res.update(0.05);
  const pass = was < 1 && applied === 1 && res.scale === 1;
  if (!pass) bad++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} switched off at ${was}: back to ${applied}`);
}
process.exit(bad ? 1 : 0);
