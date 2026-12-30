// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Headless motion check: drives the locomotion on the real skeleton through
// every gait, transitions, turns and a halt, then a minute standing among
// flies, and measures what makes motion look smooth or broken.
//
// What it is for. It fails when the motion breaks in a way a number shows:
// a hoof far from its target, a planted hoof that slides, a jolt of the
// trunk, a bone matrix that is not finite, a horse that does not settle
// after the halt, a canter on a left turn that is not on the left lead, or
// a minute among flies with one of the four reactions missing. It exits
// non-zero on any of them.
//
// How it is run.
//   node tools/motion-check.mjs            report + thresholds
//   node tools/motion-check.mjs --json     machine-readable report
// `make check-fast` runs it. `npm run test:motion` runs it and then the two
// freeform runs: that is what CI and `make test` run.
//
// The idea. It builds the bones (buildSkeleton) and a Locomotion on them,
// with no mesh, no renderer and no browser, and steps it at 60 frames a
// second through `plan`, a list of speeds and steers. After every frame it
// reads the bones' world matrices and keeps the worst of each measure, the
// hooves' by gait. At the end it compares the worst of the whole run with
// LIMITS. Math.random is seeded, so runs repeat.
//
// What it leaves out. It asks for no action and does not leave the horse to
// itself: tools/freeform-check.mjs does. It does not compare the gaits with
// footage: tools/gait-timing.mjs prints the numbers for that. It runs one
// sequence from one seed, so a maximum is one frame of that run.
//
// The parts in order: the seeded random source, the limits, the horse and
// the plan, the run with its measurements, the report, the verdict.

import * as THREE from 'three';

// The seeded random source. The seed is one whose minute among flies has a
// stomp and a turn to the flank. Imports are hoisted, so the two modules
// below have loaded when this line runs: the draws that matter are those of
// the Locomotion made further down.
let seed = 3;
Math.random = () => {
  // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
import { buildSkeleton } from '../src/horse/Horse.js';
import { Locomotion } from '../src/horse/Locomotion.js';

// The limits. docs/MOTION-NOTES.md, "Measurements", has what the sequence
// measures: each limit stands above it.
const LIMITS = {
  ikErrMean: 0.02, // m: hoof vs its target, averaged
  ikErrMax: 0.3, // m
  stanceSlipMax: 0.06, // m per frame a planted hoof may move
  trunkAccelMax: 60, // m/s^2 vertical acceleration of the trunk
};

// The horse: the bones alone, under a group that is its place in the world.
// Locomotion asks no more of a horse than these two.
const { bones, byName } = buildSkeleton();
const group = new THREE.Group();
group.add(bones[0]);
const loco = new Locomotion({ bones: byName, group });
const dt = 1 / 60; // s: one frame
// The plan: a stand, then walk, trot, canter and gallop, a canter turning
// left, a trot turning right, a walk, a halt, and a minute among flies.
// [speed m/s, steer, seconds, fly pressure]; the last stand is the 'flies' row
const plan = [[0, 0, 1, 0.25], [1.6, 0, 4], [3.8, 0, 4], [6.8, 0, 4], [13.5, 0, 5], [6.8, 0.6, 4], [3.8, -0.6, 3], [1.6, 0, 3], [0, 0, 6], [0, 0, 60, 1]];
// What the run keeps: per gait the frames, the sum and the worst of the
// hooves' distance from their targets and the worst slip, and for the whole
// run the non-finite entries and the trunk's worst acceleration.
const v = new THREE.Vector3();
const prevHoof = loco.legs.map(() => new THREE.Vector3());
const prevStance = loco.legs.map(() => false); // no comparison on the first frame
const stats = {};
const stat = (g) => (stats[g] ??= { frames: 0, ikSum: 0, ikMax: 0, slipMax: 0 });
let nan = 0, trunkAccelMax = 0, prevVy = 0, prevY = 0, frame = 0;
let leadOnLeftTurn = null;
// standing life among flies: events a minute (onsets), the highest stomp
const ev = { swish: 0, twitch: 0, stomp: 0, flank: 0 };
let prevSw = 0, prevTw = 0, prevStomp = -1, prevFly = 0, stompLift = 0;
// The run. A row sets the speed, the steer and, where it has one, the fly
// pressure. Then the horse is stepped for the row's seconds and measured
// after every frame.
for (const [speed, steer, secs, flies] of plan) {
  loco.targetSpeed = speed;
  loco.steer = steer;
  if (flies !== undefined) loco.flies = flies;
  for (let i = 0; i < secs / dt; i++, frame++) {
    loco.update(dt);
    group.updateMatrixWorld(true);
    const st = stat(loco.standing ? (loco.flies === 1 ? 'flies' : 'stand') : loco.gaitName);
    // a reaction counts once, in the frame its timer starts
    if (loco.flies === 1) {
      ev.swish += loco.swish.t > prevSw ? 1 : 0;
      ev.twitch += loco.tw > prevTw ? 1 : 0;
      ev.stomp += loco.stompT >= 0 && prevStomp < 0 ? 1 : 0;
      ev.flank += loco.headLook.fly > prevFly ? 1 : 0;
      for (const leg of loco.legs) stompLift = Math.max(stompLift, leg.stomp);
    }
    prevSw = loco.swish.t;
    prevTw = loco.tw;
    prevStomp = loco.stompT;
    prevFly = loco.headLook.fly;
    st.frames++;
    // The hooves: how far the coffin joint is from the target the leg was
    // solved for, and how far a hoof that was planted a frame ago and still
    // is has moved over the ground.
    loco.legs.forEach((leg, k) => {
      leg.bones[leg.bones.length - 1].getWorldPosition(v);
      const err = v.distanceTo(leg.coffinTarget);
      st.ikSum += err;
      st.ikMax = Math.max(st.ikMax, err);
      if (leg.stance && prevStance[k]) st.slipMax = Math.max(st.slipMax, Math.hypot(v.x - prevHoof[k].x, v.z - prevHoof[k].z));
      prevHoof[k].copy(v);
      prevStance[k] = leg.stance;
    });
    // a NaN or an infinity anywhere in the pose ends up in a world matrix
    for (const b of bones) for (const e of b.matrixWorld.elements) if (!Number.isFinite(e)) nan++;
    // the trunk's vertical acceleration, from the body bone's height in three
    // frames: the first frames have no earlier height to take it from
    const y = byName.body.position.y;
    const vy = (y - prevY) / dt;
    if (frame > 2) trunkAccelMax = Math.max(trunkAccelMax, Math.abs(vy - prevVy) / dt);
    prevY = y;
    prevVy = vy;
  }
  // cantering on a left turn: the horse should have changed to the left lead
  if (speed > 5 && speed < 9 && steer > 0) leadOnLeftTurn = loco.lead;
}
// The report: the gaits one by one, then the whole run. A mean is over the
// four hooves, so its sum is divided by four times the frames.
const all = Object.values(stats).reduce((a, s) => ({ frames: a.frames + s.frames, ikSum: a.ikSum + s.ikSum, ikMax: Math.max(a.ikMax, s.ikMax), slipMax: Math.max(a.slipMax, s.slipMax) }), { frames: 0, ikSum: 0, ikMax: 0, slipMax: 0 });
const report = {
  perGait: Object.fromEntries(Object.entries(stats).map(([g, s]) => [g, { ikErrMean: +(s.ikSum / (s.frames * 4)).toFixed(4), ikErrMax: +s.ikMax.toFixed(3), stanceSlipMax: +s.slipMax.toFixed(3) }])),
  ikErrMean: +(all.ikSum / (all.frames * 4)).toFixed(4),
  ikErrMax: +all.ikMax.toFixed(3),
  stanceSlipMax: +all.slipMax.toFixed(3),
  trunkAccelMax: +trunkAccelMax.toFixed(1),
  nonFinite: nan,
  settledAfterHalt: loco.standing,
  leadOnLeftTurn: leadOnLeftTurn < 0 ? 'left' : 'right',
  leadChanges: loco.leadChanges,
  fliesPerMinute: ev,
  stompLift: +stompLift.toFixed(2),
};
// The verdict. Each failure is a line that says what went wrong, and one is
// enough for exit code 1.
const failures = [];
for (const [k, lim] of Object.entries(LIMITS)) if (report[k] > lim) failures.push(`${k} = ${report[k]} exceeds ${lim}`);
if (nan) failures.push(`${nan} non-finite bone matrix entries`);
if (!report.settledAfterHalt) failures.push('the horse did not settle after the halt');
if (report.leadOnLeftTurn !== 'left') failures.push('cantering on a left turn, the horse is not on the left lead');
if (!ev.swish || !ev.twitch || !ev.stomp || !ev.flank) failures.push(`a minute among flies missed a reaction: ${JSON.stringify(ev)}`);
if (ev.stomp && stompLift < 0.99) failures.push(`a stomp lifted the hoof only ${report.stompLift} of the way`);
const json = process.argv.includes('--json');
if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log('gait      ik mean   ik max   stance slip');
  for (const [g, s] of Object.entries(report.perGait)) console.log(`${g.padEnd(8)} ${(s.ikErrMean * 100).toFixed(2).padStart(6)} cm ${(s.ikErrMax * 100).toFixed(1).padStart(6)} cm ${(s.stanceSlipMax * 100).toFixed(1).padStart(8)} cm`);
  console.log(`trunk vertical acceleration max ${report.trunkAccelMax} m/s², settled after halt: ${report.settledAfterHalt}`);
  console.log(`lead on a left turn at canter: ${report.leadOnLeftTurn}, flying changes: ${report.leadChanges}`);
  console.log(`a minute among flies: ${ev.swish} swishes, ${ev.twitch} skin twitches, ${ev.stomp} stomps, ${ev.flank} turns to the flank`);
}
if (failures.length) {
  console.error('motion check failed:\n  ' + failures.join('\n  '));
  process.exit(1);
}
// not after the JSON, which has to parse: the exit code says the same
if (!json) console.log('motion check passed');
