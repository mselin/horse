// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Headless freeform check: leaves the horse to itself (src/horse/Freeform.js)
// on the real skeleton for some simulated minutes with a seeded random source,
// and fails on NaN, a hoof far from its target, or a mood or action that never
// came up. With an interval it runs with gaits at random every lo–hi seconds
// and fails if a gait never came up or a change came far outside the interval.
//
//   node tools/freeform-check.mjs [minutes=20] [seed=1] [lo-hi]
//
// Kicks, rears and sprints come up a few times in ten minutes, so a shorter
// run may miss one by chance; every seed tried saw them all in twenty.

import * as THREE from 'three';
import { buildSkeleton } from '../src/horse/Horse.js';
import { Locomotion } from '../src/horse/Locomotion.js';
import { Freeform } from '../src/horse/Freeform.js';
import { GAIT_SPEEDS } from '../src/horse/gaits.js';

const minutes = +(process.argv[2] ?? 20);
let seed = +(process.argv[3] ?? 1) >>> 0;
// mulberry32
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// Actions.js draws its own small variations (alert length, buck twist) from
// Math.random: seed those too, so a run repeats exactly
Math.random = rand;
const MOODS = ['graze', 'rest', 'wander', 'trot', 'laps', 'sprint', 'kick', 'rear'];
const ACTS = ['graze', 'kick', 'rear', 'buck', 'leap', 'toss', 'shake', 'alert'];
const IK_MAX = 0.3; // m, as in motion-check
const GAITS = ['stand', 'walk', 'trot', 'canter', 'gallop'];
// a change waits for a running action (a buck, a kick, grazing fading out)
const LATE = 10; // s
const every = process.argv[4] ? process.argv[4].split('-').map(Number) : null;
if (every) (every[1] ??= every[0]), every.sort((a, b) => a - b);

const { bones, byName } = buildSkeleton();
const group = new THREE.Group();
group.add(bones[0]);
const loco = new Locomotion({ bones: byName, group });
const free = new Freeform(loco, rand);
if (every) free.setGaitEvery(every);
const gaitTime = {};
const dt = 1 / 60;
const v = new THREE.Vector3();
let nan = 0, ikMax = 0, ikAt = '', frames = 0;
const time = {};
const t0 = performance.now();
for (let i = 0; i < (minutes * 60) / dt; i++, frames++) {
  const { gait, steer } = free.update(dt);
  loco.targetSpeed = GAIT_SPEEDS[gait];
  loco.steer += (steer - loco.steer) * Math.min(1, dt * 5); // as main.js eases the keys
  loco.update(dt);
  group.updateMatrixWorld(true);
  time[free.name] = (time[free.name] ?? 0) + dt;
  gaitTime[GAITS[free.gait]] = (gaitTime[GAITS[free.gait]] ?? 0) + dt;
  for (const leg of loco.legs) {
    leg.bones[leg.bones.length - 1].getWorldPosition(v);
    const err = v.distanceTo(leg.coffinTarget);
    // a leg in the air for an action has its own target, not the gait's
    if (!(leg.air > 0) && err > ikMax) (ikMax = err), (ikAt = `${(i * dt).toFixed(1)} s ${free.name} ${loco.action ?? ''} ${leg.name}`);
  }
  for (const b of bones) for (const e of b.matrixWorld.elements) if (!Number.isFinite(e)) nan++;
  if (nan) break;
}
const secs = ((performance.now() - t0) / 1000).toFixed(1);
// gaits at random need every gait; the moods' own mix needs every mood and action
const missing = every
  ? GAITS.filter((k) => !gaitTime[k])
  : [...MOODS.filter((k) => !free.moods[k]), ...ACTS.filter((k) => !free.acts[k]).map((k) => k + ' (action)')];
const list = (o) => Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ');
console.log(`freeform ${minutes} min (seed ${process.argv[3] ?? 1}${every ? `, gaits at random every ${every.join('–')} s` : ''}): ${frames} frames in ${secs} s`);
console.log('  moods ', list(free.moods));
console.log('  acts  ', list(free.acts));
console.log('  time  ', Object.entries(time).map(([k, s]) => `${k} ${(s / 60).toFixed(1)} min`).join(', '));
console.log('  gaits ', Object.entries(gaitTime).map(([k, s]) => `${k} ${(s / 60).toFixed(1)} min`).join(', '));
const ch = free.changes;
const early = every ? ch.filter((s) => s < every[0] - 0.5) : [];
const late = every ? ch.filter((s) => s > every[1] + LATE) : [];
if (every) {
  const mean = ch.reduce((a, b) => a + b, 0) / ch.length;
  console.log(`  changes ${ch.length}, ${Math.min(...ch).toFixed(1)}–${Math.max(...ch).toFixed(1)} s apart (mean ${mean.toFixed(1)})`);
}
console.log(`  ik max ${(ikMax * 100).toFixed(1)} cm (${ikAt}); NaN ${nan}; energy ${free.energy.toFixed(2)}`);
const fail = [];
if (nan) fail.push('NaN in the skeleton');
if (ikMax > IK_MAX) fail.push(`ik max ${ikMax.toFixed(2)} m > ${IK_MAX}`);
if (early.length || late.length) fail.push(`gait changes outside ${every[0]}–${every[1]} s: ${[...early, ...late].map((s) => s.toFixed(1)).join(', ')}`);
if (minutes >= 20 && missing.length) fail.push(`never seen: ${missing.join(', ')}`);
if (fail.length) {
  console.log('freeform check FAILED: ' + fail.join('; '));
  process.exit(1);
}
console.log('freeform check passed');
