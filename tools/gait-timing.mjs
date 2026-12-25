// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Footfall timing of the procedural gaits, measured the way the reference
// footage was (docs/VIDEO-REFERENCE.md).
//
// What it is for. It prints, for a gait at a speed: each leg's touchdown and
// lift-off as a fraction of the stride from the trailing hind's touchdown,
// duty factors and the fraction of the stride with all four hooves off the
// ground; for the asymmetric gaits also where in the stride the trunk
// pitches forehand-up most and where the head is lowest relative to the
// withers; for walk and trot, how far the hind hoof lands ahead of the print
// the fore on the same side just left (tracking up), and the withers'
// vertical travel. The numbers stand beside the footage's in
// docs/VIDEO-REFERENCE.md and docs/MOTION-NOTES.md ("Against footage").
//
// How it is run.
//   node tools/gait-timing.mjs [gait speed]...
// `npm run gait-timing` runs it with no arguments, which gives the eight
// runs in `runs` below. With arguments, each pair is a gait's name and a
// speed in m/s.
//
// The idea. Each run has a skeleton and a Locomotion of its own, held in the
// gait at the speed. It steps 4 s to settle, then 6 s in steps of 1/240 s,
// and notes every step: which hooves changed between stance and swing, the
// trunk's pitch, the nose's height over the withers. The stride's period is
// the mean time between touchdowns of the left hind, which is the trailing
// hind on the right lead that a new Locomotion starts on. Every step then
// has a phase in the stride, and the measures are means by phase.
//
// What it leaves out. It only prints: it holds no limit, fails nothing, and
// no check runs it. It goes straight, on one lead. It reads the skeleton, so
// it says nothing of the skin, the mane or the tail.

import * as THREE from 'three';
import { buildSkeleton } from '../src/horse/Horse.js';
import { Locomotion } from '../src/horse/Locomotion.js';

// The runs: pairs from the command line, or a walk, a trot, three canters
// and three gallops. [gait, speed m/s]
const runs = process.argv.length > 2
  ? process.argv.slice(2).reduce((a, x, i, all) => (i % 2 ? a : [...a, [all[i], +all[i + 1]]]), [])
  : [['walk', 1.6], ['trot', 3.8], ['canter', 4.6], ['canter', 5.6], ['canter', 7.5], ['gallop', 10], ['gallop', 13.5], ['gallop', 16]];

for (const [gait, speed] of runs) {
  const { byName } = buildSkeleton();
  const loco = new Locomotion({ bones: byName, group: new THREE.Group() });
  loco.setGait(gait);
  loco.targetSpeed = speed;
  loco.speed = speed;
  const dt = 1 / 240; // s: one step
  for (let t = 0; t < 4; t += dt) loco.update(dt); // settle
  // What a step leaves behind: `ev` each leg's touchdowns and lift-offs,
  // `landings` where the left pair's toes came down (world x), `rows` the
  // pitch and the head's height, `wy` the withers' height, `air` the steps
  // with no hoof on the ground.
  const names = loco.legs.map((l) => l.name);
  const ev = Object.fromEntries(names.map((n) => [n, []]));
  let prev = loco.legs.map((l) => l.stance);
  let air = 0, total = 0;
  const rows = [];
  const landings = { LF: [], LH: [] };
  const wy = [];
  const wpos = new THREE.Vector3();
  const nose = new THREE.Vector3(), withers = new THREE.Vector3();
  const T = 6; // s measured
  for (let i = 0; i < T / dt; i++) {
    loco.update(dt);
    const st = loco.legs.map((l) => l.stance);
    st.forEach((s, k) => {
      if (s && !prev[k]) {
        ev[names[k]].push(['on', i]);
        if (landings[names[k]]) landings[names[k]].push([i, loco.legs[k].toe.x]);
      }
      if (!s && prev[k]) ev[names[k]].push(['off', i]);
    });
    if (!st.some(Boolean)) air++;
    byName.head.updateWorldMatrix(true, false); // parents first: the neck moved this step
    // the nose is a point in the head bone's space, and the withers are taken
    // as the base of the neck, the origin of its first bone
    nose.set(0.3, -0.45, 0).applyMatrix4(byName.head.matrixWorld);
    byName.neck0.getWorldPosition(withers);
    rows.push([i, loco.dbg.pitch, nose.y - withers.y]);
    wy.push(withers.y);
    total++;
    prev = st;
  }
  // The stride: its period P in steps, from the left hind's first and last
  // touchdown, and `rel`, a step's phase in it (0 at that touchdown). A
  // footfall's phase is averaged round the circle, so that 0.98 and 0.02
  // average to 0 and not to 0.5.
  const on = ev.LH.filter((e) => e[0] === 'on').map((e) => e[1]);
  const P = (on[on.length - 1] - on[0]) / (on.length - 1);
  const rel = (i) => ((((i - on[0]) / P) % 1) + 1) % 1;
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const circ = (a) => { const s = mean(a.map((x) => Math.sin(2 * Math.PI * x))), c = mean(a.map((x) => Math.cos(2 * Math.PI * x))); return ((Math.atan2(s, c) / (2 * Math.PI)) + 1) % 1; };
  const parts = names.map((n) => {
    const ons = ev[n].filter((e) => e[0] === 'on').map((e) => rel(e[1]));
    const offs = ev[n].filter((e) => e[0] === 'off').map((e) => rel(e[1]));
    const a = circ(ons), b = circ(offs);
    return `${n} ${a.toFixed(2)}–${b.toFixed(2)} (duty ${(((b - a) % 1) + 1) % 1 > 0 ? ((((b - a) % 1) + 1) % 1).toFixed(2) : '?'})`;
  });
  // phase of the largest forehand-up pitch and of the lowest head (20 bins
  // of the stride: the phase printed is the centre of a bin, the ± half the
  // range between the bins' means)
  const bins = Array.from({ length: 20 }, () => [0, 0, 0]);
  for (const [i, p, h] of rows) {
    const b = bins[Math.min(19, Math.floor(rel(i) * 20))];
    b[0] += p; b[1] += h; b[2]++;
  }
  const pk = (k, sign) => bins.reduce((best, b, j) => (sign * b[k] / b[2] > sign * bins[best][k] / bins[best][2] ? j : best), 0) / 20 + 0.025;
  const amp = (k) => { const v = bins.map((b) => b[k] / b[2]); return (Math.max(...v) - Math.min(...v)) / 2; };
  const rock = `pitch up at ${pk(0, 1).toFixed(2)} (±${(amp(0) * 57.3).toFixed(1)}°), head low at ${pk(1, -1).toFixed(2)} (±${(amp(1) * 100).toFixed(1)} cm)`;
  let extra = rock;
  // Tracking up, for the symmetric gaits: each landing of the left hind
  // against the last landing of the left fore before it, along the way the
  // horse faces, as the mean of the last three. The withers' travel is over
  // the last two strides.
  if (gait === 'walk' || gait === 'trot') {
    const d = [];
    for (const [ih, xh] of landings.LH) {
      const f = landings.LF.filter(([i]) => i < ih).pop();
      if (f) d.push(xh - f[1]);
    }
    const track = (d.slice(-3).reduce((a, x) => a + x, 0) / Math.min(3, d.length)) * 100 * Math.sign(Math.cos(loco.yaw));
    const last = wy.slice(-Math.round(2 * P));
    extra = `hind lands ${track >= 0 ? '+' : ''}${track.toFixed(1)} cm past the fore print, withers travel ${((Math.max(...last) - Math.min(...last)) * 100).toFixed(1)} cm`;
  }
  console.log(`${gait.padEnd(6)} ${speed.toFixed(1).padStart(4)} m/s  ${(1 / (P * dt)).toFixed(2)} Hz  ${parts.join('  ')}  airborne ${(air / total).toFixed(2)}  ${extra}`);
}
