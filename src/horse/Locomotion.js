// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Procedural locomotion: from a speed and a steer to the pose of every bone,
// once a frame.
//
// What it is for. `Locomotion.update(dt)` moves the horse over the ground
// and poses its skeleton:
//
//  * Legs: footfall-driven stance/swing state machines. Hooves plant in world
//    space; stance length adapts to speed so a leg is never asked to reach
//    past its length; planar two-bone IK with a soft limit near full
//    extension; distal joints (carpus, hock, fetlock, coffin) follow C2-smooth
//    curves, and in stance the hind leg's hock opens together with the stifle
//    (the reciprocal apparatus) when a long stance needs the length; the swing
//    hoof reaches slightly past its landing spot and retracts before
//    touchdown.
//  * Leads: canter and gallop run on the inside lead of a turn, strike off
//    with the outside hind and make flying changes in the air.
//  * Body: loads on the legs drive a sprung trunk (bounce, pitch, roll, sway),
//    a forward surge within each stride, lumbar flexion and lateral bending;
//    at the canter the trunk rocks about a point over the loins.
//  * Neck, head and tail are cascades of springs, so motion travels along them
//    with natural lag and overshoot (follow-through), and they react to the
//    trunk's acceleration. The head is stabilised like a real horse's.
//
// It also keeps what the skin is drawn from: the muscles' activation, a skin
// twitch, the bounce of the soft tissue and the breath.
//
// How it is loaded. main.js makes the one `new Locomotion(horse)`: the horse
// gives its bones by name and the group that places it in the world. Each
// frame main.js sets `targetSpeed` (m/s) and `steer` (-1 to 1) and calls
// `update(dt)`. It reads `speed` and `yaw` (the horse's velocity, for the
// hair), `gaitName`, `lead`, `standing` and `action` for the HUD, and
// `muscle`, `twitch`, `jiggle`, `breath` and the jaw in `act.o` for the
// coat's uniforms.
// `perform(name)` asks for an action, `onFootfall(fn)` hangs the dust and
// the hoofbeat on each touchdown, and `flies` (0 to 1) is the fly pressure,
// which the caller may set. Eyes.js and Freeform.js are handed the object:
// the eyes read where the head looks, and Freeform reads the speed and asks
// for actions. preview.js holds one gait with `setGait` and runs it to a
// still frame. The tools motion-check, freeform-check and gait-timing in
// tools/ run it without a mesh, on the bones of buildSkeleton.
//
// The idea. One stride phase runs at the gait's frequency, and each leg has
// a cycle of its own (stance first) that chases the place the gait's
// footfall table gives it, catching up only in the air. A planted toe is
// fixed in the world. A swinging hoof follows a path planned in the root's
// frame, from where it lifted to where it will land. The legs in stance
// give loads, and the loads drive the trunk's springs. The back, the neck,
// the head and the tail are springs too, each after a target of its own,
// which gives the lag and the follow-through. The legs are solved last, in
// the frame of the thorax or the pelvis, once those are posed. Actions.js
// lays its offsets over all of this, and gaits.js holds the numbers of each
// gait.
//
// What it leaves out. It is kinematic: a load is a curve over the stance,
// not a force, and nothing here collides. The ground is flat, at y = 0. It
// reads no input: the caller sets the speed and the steer. It does not
// deform the skin or move a hair: coat.js and Hair.js do that. The motion
// itself has gaps, listed in docs/MOTION-NOTES.md ("Realism checklist"): no
// pivot about the forefeet in a turn on the spot, no sinking of the thorax
// between the shoulder blades, and a planted hoof that can slide a few
// centimetres at the end of stance at a full gallop.
//
// Axes, as in rig.js: +X forward, +Y up, +Z to the horse's right. Lengths
// are metres, angles radians, times seconds.
//
// The parts in order: the constants and small helpers, the posture numbers
// with `turnAbout`, `Spring` and `Leg`, then `Locomotion`: its state, the
// small methods, and `update`, which is the frame from top to bottom (its
// head lists the stages). After it come `solveLeg`, the tail, the flies, the
// head's looks, the ears and `setGait`. Below the class stand `setZ` and the
// two-bone solve. A reader who came for the motion can start at `update`.

import * as THREE from 'three';
import { GAITS, GAIT_ORDER, GAIT_UP, GAIT_DOWN, LEGS, blendGait } from './gaits.js';
import { FORE, HIND, SPINE } from './rig.js';
import { Actions, NECK_REACH } from './Actions.js';
import { muscleTargets } from './muscles.js';

const TAU = Math.PI * 2;
// mirror image of each leg: a left-lead canter is the right-lead pattern with
// the sides swapped
const MIRROR = { LF: 'RF', RF: 'LF', LH: 'RH', RH: 'LH' };
// turn rate (rad/s) above which the horse wants the inside lead, and how long
// (s) a turn against the current lead must last before a flying change
const LEAD_TURN = 0.08;
const LEAD_DELAY = 0.5;
// How far the hock may open beyond its standing angle (~156 deg) in stance:
// to ~172 deg, near the joint's limit
const HOCK_EXT_MAX = 16 * (Math.PI / 180);
// how the neck's bend is shared out along it, base first (sums to 1)
const NECK_W = [0.34, 0.24, 0.17, 0.13, 0.12];
// skin twitch centres (rest x, y): over the shoulder blade, the ribs, the flank
const TWITCH = [[0.42, 1.3], [0.08, 1.2], [-0.3, 1.18]];
// Small helpers. mod1 wraps a phase into 0..1. smootherstep is the ease the
// bumps below are made of: its slope and its curvature are zero at both
// ends, so a joint curve built from it starts and ends without a jolt.
const mod1 = (x) => ((x % 1) + 1) % 1;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smootherstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// C2 bump: 0 at w=0 and w=1 with zero slope, 1 at `peak`
const sbump = (w, peak) => (w <= 0 || w >= 1 ? 0 : w < peak ? smootherstep(w / peak) : smootherstep((1 - w) / (1 - peak)));
// bump that is zero outside [a, b] and peaks at `peak`
const sbumpIn = (w, a, peak, b) => (w <= a || w >= b ? 0 : w < peak ? smootherstep((w - a) / (peak - a)) : smootherstep((b - w) / (b - peak)));
// soft limit: identity below `soft`, approaches `hard` asymptotically
const softLimit = (x, soft, hard) => (x <= soft ? x : soft + (hard - soft) * (1 - Math.exp(-(x - soft) / (hard - soft))));
// soft limit at both ends of [lo, hi], each starting 0.15 inside its end
const softClamp = (x, lo, hi) => {
  const m = 0.15;
  if (x > hi - m) return softLimit(x, hi - m, hi);
  if (x < lo + m) return -softLimit(-x, -(lo + m), -lo);
  return x;
};
// The axis the leg joints hinge on, and scratch objects that the frame
// reuses in place of a new one per call.
const Z = new THREE.Vector3(0, 0, 1);
const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

// Posture with a change of speed (docs/research/motion.md P4). Speeding up,
// the hinds drive and the forehand rises: nose-up about the hips, neck low
// and long. Braking, the hinds step further under and the croup sinks:
// nose-up about the shoulders, head and neck up. Per m/s² of the stride-mean
// acceleration, which the speed controller limits to 4.5 m/s² from a stand,
// falling as 20 / v above about 4.4 m/s (power-limited), and 4.2 m/s² braking.
const POSTURE = {
  up: 0.012, // rad nose-up about the hips per m/s² speeding up (4.5 -> 3.1°)
  sit: 0.011, // rad nose-up about the shoulders per m/s² braking (4.2 -> 2.6°)
  under: 0.02, // m further forward the hinds land per m/s² braking
  neck: 0.035, // rad neck carriage per m/s² (down speeding up, up braking)
};
// The hip and the shoulder joint in the trunk's own frame (x, y from the body
// bone's rest position, m): the points the posture turns the trunk about.
const HIP_AT = [HIND.hip[0] - SPINE.body[0], HIND.hip[1] - SPINE.body[1]];
const SHOULDER_AT = [FORE.shoulder[0] - SPINE.body[0], FORE.shoulder[1] - SPINE.body[1]];

// Turn the trunk from pitch `from` to `to` about the point (px, py) of its own
// frame, so that point stays where it was.
function turnAbout(body, rollTot, from, to, px, py) {
  _e.set(rollTot, 0, from, 'XYZ');
  _v.set(px, py, 0).applyEuler(_e);
  body.position.add(_v);
  _e.set(rollTot, 0, to, 'XYZ');
  body.position.sub(_v.set(px, py, 0).applyEuler(_e));
}

// Second-order follower (mass-spring-damper), sub-stepped for stability.
// The trunk, the back, the neck, the head and the tail follow their targets
// through one, which is where the lag and the overshoot come from. step()
// takes the natural frequency in Hz, the damping ratio (1 is critical: no
// overshoot) and an extra acceleration, and advances in steps of at most
// 1/240 s.
class Spring {
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  step(target, dt, hz, zeta, force = 0) {
    const w = TAU * hz;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = w * w * (target - this.x) - 2 * zeta * w * this.v + force;
      this.v += a * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

// One leg: its bones and their rest geometry, how far it can reach, and its
// state in the stride. The geometry the solve uses is in the sagittal plane
// (x forward, y up): a roll at the top bone takes up the sideways offset.
// Actions.js adds `air`, `airT`, `airJ` and `kick`, for a leg that an action
// takes off the gait.
class Leg {
  constructor(name, bones) {
    this.name = name;
    this.side = name[0] === 'L' ? -1 : 1; // the sign of the leg's z
    this.fore = name[1] === 'F';
    this.key = this.fore ? 'F' : 'H'; // its key in a gait's fore/hind pairs
    const s = this.side === 1 ? 'R' : 'L';
    const names = this.fore
      ? ['scap_', 'humerus_', 'radius_', 'fcannon_', 'fpastern_', 'fhoof_']
      : ['femur_', 'tibia_', 'hcannon_', 'hpastern_', 'hhoof_'];
    this.bones = names.map((n) => bones[n + s]);
    this.parent = bones[this.fore ? 'thorax' : 'pelvis'];
    const pr = this.parent.userData.rest;
    // P: each bone's rest origin relative to the parent bone (the thorax or
    // the pelvis). v: from each origin to the next, in the sagittal plane.
    this.P = this.bones.map((b) => [b.userData.rest[0] - pr[0], b.userData.rest[1] - pr[1], b.userData.rest[2] - pr[2]]);
    this.v = [];
    for (let i = 0; i < this.P.length - 1; i++) this.v.push([this.P[i + 1][0] - this.P[i][0], this.P[i + 1][1] - this.P[i][1]]);
    const L = this.fore ? FORE : HIND;
    this.restToe = new THREE.Vector3(L.toe[0], 0, L.toe[2] * this.side); // root space
    this.toeToCoffin = [L.coffin[0] - L.toe[0], L.coffin[1] - L.toe[1]];
    this.restCoffinLocal = new THREE.Vector3(L.coffin[0] - pr[0], L.coffin[1] - pr[1], L.coffin[2] * this.side - pr[2]);

    // Reach model (root space): the pivot the leg swings about and the longest
    // distance pivot -> coffin it can span.
    const len = (a) => Math.hypot(a[0], a[1]);
    if (this.fore) {
      this.pivot = [L.shoulder[0], L.shoulder[1]];
      const comp = [L.coffin[0] - L.elbow[0], L.coffin[1] - L.elbow[1]];
      this.reach = len(this.v[1]) + len(comp);
      this.reachBonus = 0.13; // the scapula rotates, carrying the shoulder joint with it
    } else {
      this.pivot = [L.hip[0], L.hip[1]];
      // with the hock opened to its limit (see solveLeg): tibia and the
      // cannon-pastern line turned back about the hock by HOCK_EXT_MAX
      const c = Math.cos(-HOCK_EXT_MAX), sn = Math.sin(-HOCK_EXT_MAX);
      const tib = [L.hock[0] - L.stifle[0], L.hock[1] - L.stifle[1]];
      const dist = [L.coffin[0] - L.hock[0], L.coffin[1] - L.hock[1]];
      const comp = [tib[0] + dist[0] * c - dist[1] * sn, tib[1] + dist[0] * sn + dist[1] * c];
      this.reach = len(this.v[0]) + len(comp);
      this.reachBonus = 0.03; // the pelvis rocks (lumbosacral flexion), carrying the hip
    }
    this.restCoffinRel = L.coffin[0] - this.pivot[0];

    // State in the stride. `hold` is a planted hoof that stays planted: at a
    // stand, or at the end of a stance while stopping, when it is already in
    // its place. `s` and `w` are the progress through the stance and through
    // the swing (0-1). `load` is its share in carrying the horse, a sin^2
    // hump over the stance.
    this.stance = true;
    this.hold = false;
    this.toe = new THREE.Vector3(); // planted toe (world)
    this.liftCoffin = new THREE.Vector3();
    this.liftRel = new THREE.Vector3(); // lift-off coffin in the root (heading) frame
    this.landRel = new THREE.Vector3(); // planned landing coffin in the root frame
    this.liftPitch = 0;
    this.landToe = new THREE.Vector3();
    this.coffinTarget = new THREE.Vector3();
    this.hoofPitch = 0;
    this.s = 0;
    this.w = 0;
    this.load = 0;
    this.scap = new Spring(); // the scapula's swing with the fore's reach
    this.leadOff = 0; // stance shift for leading (+) or trailing (-) at canter and gallop
    this.retime = 0; // swing rate fixed for a flying change, until touchdown
    this.stomp = 0; // lift of a stomp at a fly (0-1, Locomotion.updateFlies)
    this.psi = 0; // this leg's own position in its stride cycle (0..1, stance first)
  }
}

// The horse in motion. The caller sets `targetSpeed` and `steer` and calls
// `update(dt)` once a frame.
export class Locomotion {
  // `horse` needs two things: `bones`, the skeleton's bones by name, and
  // `group`, the object that places the horse in the world.
  constructor(horse) {
    this.horse = horse;
    this.bones = horse.bones;
    this.root = horse.group; // world placement
    this.legs = LEGS.map((n) => new Leg(n, horse.bones));
    this.legByName = Object.fromEntries(this.legs.map((l) => [l.name, l]));

    // Speed and heading. The heading is a turn about +Y: 0 faces +X, and a
    // positive yaw turns left.
    this.speed = 0; // m/s commanded (smoothed)
    this.targetSpeed = 0; // m/s asked for
    this.steer = 0; // -1..1
    this.yaw = 0; // rad
    this.yawRate = 0; // rad/s
    this.lean = 0; // trunk roll into the current turn (rad), positive to the right
    this.speedGate = { F: 1, H: 1 }; // speed steps by fore and hind load (update)
    this.aLong = 0; // stride-mean fore-aft acceleration, m/s² (smoothed)
    this.sv = 0; // where the speed sits in the gait's range, 0-1 (update)
    // The stride: its phase (0-1) and frequency (strides a second), the
    // gait, and the blend (0-1) from the parameters the horse had when the
    // gait changed to the gait's own. `duty` is the duty factor in use, fore
    // and hind.
    this.phase = 0;
    this.freq = 1;
    this.gaitName = 'walk';
    this.prevGait = GAITS.walk;
    this.gaitBlend = 1;
    this.params = blendGait(GAITS.walk, GAITS.walk, 1);
    this.duty = { F: 0.6, H: 0.6 };
    this.standing = true;
    this.time = 0; // s, the sum of the steps
    this.listeners = []; // footfall callbacks (onFootfall)
    // lead at canter and gallop: 1 = right (the right legs lead), -1 = left
    this.lead = 1;
    this.leadTimer = 0; // s turned against the lead
    this.changeLead = false; // a flying change is wanted
    this.leadChanges = 0; // flying changes made
    this.strikeOff = false; // a symmetric gait changed to canter or gallop

    // sprung body & chains: one Spring for each value that follows a target.
    // Each gets its frequency and damping where it is stepped.
    this.s = {
      y: new Spring(),
      pitch: new Spring(),
      roll: new Spring(),
      sway: new Spring(),
      lean: new Spring(),
      lumbar: new Spring(),
      aLong: new Spring(),
      bend: new Spring(),
      // stride-locked girdle motion: yaw (lateral bending) and roll (axial
      // rotation) of the shoulder and pelvic girdles
      yawF: new Spring(),
      yawH: new Spring(),
      rollF: new Spring(),
      rollH: new Spring(),
      neck: [0, 1, 2, 3, 4].map(() => new Spring()),
      neckYaw: [0, 1, 2, 3, 4].map(() => new Spring()),
      head: new Spring(),
      tail: [0, 1, 2, 3, 4, 5].map(() => new Spring()),
      tailYaw: [0, 1, 2, 3, 4, 5].map(() => new Spring()),
    };
    // the trunk's vertical acceleration (m/s²), and the velocity of the
    // frame before, which it is taken from
    this.prevBodyVy = 0;
    this.bodyAy = 0;
    this.jiggle = new Spring(); // soft tissue (belly, flanks) bouncing after footfalls
    // muscle activation per group and side (muscles.js), then the load on each
    // leg in LEGS order (coat.js uMuscle and tension)
    this.muscle = new Float32Array(20);
    this.muscleTarget = new Float32Array(20);
    this.effort = new Float32Array(8); // an action's, per group (Actions.js)
    this.back = { bend: 0, ext: 0 }; // for the back's muscles (update)
    // where the head looks: the angles and their targets, the seconds to the
    // next look, and the seconds left of a turn to the flank
    this.headLook = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, timer: 2, fly: 0 };
    // the ears: angles and targets left and right, the seconds to their next
    // move, the seconds left of a flick at a fly and its side
    this.ears = { l: 0, r: 0, tl: 0, tr: 0, timer: 1, flick: 0, fs: 1 };
    this.breath = 0;
    this.breathPh = 0;
    // a tail swish: the seconds left, its length, its side, and the side of
    // one that waits for it to end
    this.swish = { t: 0, dur: 1, dir: 1, q: 0 };
    // idle: resting (cocked) hind leg after standing a while, changed now and
    // then; dozing after a while longer
    this.idleTime = 0;
    this.cock = 0;
    this.cockLeg = 'LH';
    this.shiftT = 60;
    this.doze = 0;
    // standing life (motion P6): fly pressure 0-1 (updateFlies), the skin
    // twitch (rest x, y, side × depth, time; coat.js uTwitch), a stomp
    this.flies = 0.25;
    this.twitch = new THREE.Vector4();
    this.tw = 0;
    this.twSide = 1;
    this.stompT = -1;
    this.stompLeg = 'LF';

    for (const leg of this.legs) leg.psi = mod1(-GAITS.walk.phase[leg.name]);
    this.resetFeet();
    // one-off behaviours (graze, buck, rear...) laid over the gait
    this.act = new Actions(this);
  }

  // start an action (Actions.js); returns its name, or null if it cannot run now
  perform(name, opts) {
    return this.act.perform(name, opts);
  }

  // the running action's name, or null: the page's HUD shows it
  get action() {
    return this.act.name;
  }

  // the leg whose footfall timing this leg follows: at canter and gallop on
  // the left lead, the mirror-image leg of the (right-lead) footfall table
  role(leg, g) {
    return this.lead < 0 && g.rockPeak !== undefined ? MIRROR[leg.name] : leg.name;
  }

  // fn(leg, toe, speed) is called at each touchdown, with the toe's place in
  // the world and the horse's speed (m/s), and when a stomp comes down (with
  // 2.5 for the speed): main.js makes the dust and the hoofbeat from it
  onFootfall(fn) {
    this.listeners.push(fn);
  }

  // Plant all four hooves at their rest places under the root, held: the
  // state a horse starts from.
  resetFeet() {
    this.root.updateMatrixWorld(true);
    for (const leg of this.legs) {
      leg.toe.copy(leg.restToe).applyMatrix4(this.root.matrixWorld);
      leg.stance = true;
      leg.hold = true;
      leg.coffinTarget.set(leg.toe.x + leg.toeToCoffin[0], leg.toeToCoffin[1], leg.toe.z);
    }
  }

  // ---- gait selection ------------------------------------------------------
  // Up a gait above GAIT_UP and down one below GAIT_DOWN, which lie apart so
  // a speed between them keeps the gait it has. A forced gait (setGait)
  // overrules the speed. A change keeps a copy of the parameters in use to
  // blend from, and starts the blend again.
  chooseGait(v) {
    const idx = GAIT_ORDER.indexOf(this.gaitName);
    let name = this.gaitName;
    if (idx < 3 && v > GAIT_UP[this.gaitName]) name = GAIT_ORDER[idx + 1];
    else if (idx > 0 && v < GAIT_DOWN[this.gaitName]) name = GAIT_ORDER[idx - 1];
    if (this.forcedGait) name = this.forcedGait;
    if (name !== this.gaitName) {
      this.prevGait = { ...this.params, duty: { ...this.params.duty }, dutyFast: { ...this.params.dutyFast }, phase: { ...this.params.phase }, swingH: { ...this.params.swingH }, stanceShift: { ...this.params.stanceShift } };
      // striking off into canter or gallop from a symmetric gait
      this.strikeOff = GAITS[name].rockPeak !== undefined && GAITS[this.gaitName].rockPeak === undefined;
      this.gaitName = name;
      this.gaitBlend = 0;
    }
  }

  // Longest horizontal stance excursion (each way) a leg can make, given the
  // trunk height. Fore legs gain a little from scapular rotation.
  legReach(leg, drop) {
    const h = leg.pivot[1] - drop - 0.055;
    const R = leg.reach * 0.985;
    return Math.sqrt(Math.max(0.01, R * R - h * h)) + leg.reachBonus;
  }

  // One frame. The stages run in the order one needs the other:
  //   the speed, the turn rate and the gait that goes with the speed;
  //   the lead and the stride's frequency;
  //   the stance the legs can span, which bounds the duty factors;
  //   standing or moving, and each leg's place in its cycle;
  //   the root's step over the ground;
  //   where each leg will land;
  //   stance or swing for each leg, the footfalls, and the loads;
  //   idle life and the running action's offsets;
  //   the trunk on its springs, the back, the muscles, the neck and head,
  //   the ears and the tail;
  //   the legs, last: each is solved in the frame of the thorax or the
  //   pelvis, which the stages before have posed.
  // The speed gate worked out from this frame's loads is used in the next.
  update(dt) {
    dt = Math.min(dt, 1 / 20);
    this.time += dt;
    const B = this.bones;
    const S = this.s;

    // ---- speed / heading ----
    // Speed changes come with the stride: the horse speeds up while its hinds
    // push (in their stance) and slows while its fores brake (in theirs). The
    // gate is that pair's load in the last frame over its mean across the
    // stride, so the mean rate is unchanged.
    // (an action can hold the horse to a slower speed, or halt it)
    // Speeding up is capped by grip from a stand and by power at speed: about
    // 4.5 m/s², falling as 20 / v above 4.4 m/s (1.5 m/s² near a full gallop).
    // (a grazing horse creeps on a step at a time: `creep` is a floor on the
    // speed that keeps the standing logic below, so only legs left behind
    // step)
    const creep = this.act.o.creep;
    const want = Math.max(Math.min(this.targetSpeed, this.act.o.speedCap), creep);
    const up = want > this.speed;
    const rate = up ? Math.min(4.5, 20 / Math.max(this.speed, 1)) : 4.2;
    const aMean = dt > 0 ? clamp(want - this.speed, -rate * dt, rate * dt) / dt : 0;
    const accel = rate * this.speedGate[up ? 'H' : 'F'];
    this.speed += clamp(want - this.speed, -accel * dt, accel * dt);
    // the posture follows the stride-mean rate, eased in and out (no overshoot)
    this.aLong = S.aLong.step(aMean, dt, 1.2, 1);
    const pUp = POSTURE.up * Math.max(this.aLong, 0);
    const pSit = POSTURE.sit * Math.max(-this.aLong, 0);
    if (this.speed < 0.02 && want === 0) this.speed = 0;
    const v = this.speed;
    const maxTurn = 1.3 / Math.max(1, v * 0.35);
    const targetYawRate = this.steer * maxTurn * clamp(v / 1.2, 0.35, 1);
    this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * 2.5);
    this.chooseGait(Math.max(v, 0.6));

    // ---- gait parameters ----
    // `g` is the gait's own table and `p` the numbers in use: after a change
    // of gait they blend over 0.8 s from those the horse had, so no
    // amplitude jumps. The footfall timing does not blend: see the legs'
    // cycles below.
    const g = GAITS[this.gaitName];
    this.gaitBlend = Math.min(1, this.gaitBlend + dt * 1.25);
    const p = blendGait(this.prevGait, g, smootherstep(this.gaitBlend), this.params);
    // ---- lead: on a turn, canter and gallop on the inside lead ----
    // (positive yaw rate turns left). The lead is picked as the horse strikes
    // off from a symmetric gait; at canter and gallop a turn against the lead
    // asks for a flying change, made in the next suspension (below).
    const asym = g.rockPeak !== undefined;
    const turnLead = Math.abs(this.yawRate) > LEAD_TURN ? (this.yawRate > 0 ? -1 : 1) : 0;
    if (!asym) {
      if (turnLead) this.lead = turnLead;
      this.leadTimer = 0;
      this.changeLead = false;
    } else if (turnLead && turnLead !== this.lead) {
      this.leadTimer += dt;
      if (this.leadTimer > LEAD_DELAY) this.changeLead = true;
    } else {
      this.leadTimer = 0;
      this.changeLead = false;
    }
    // Strike-off: the first beat of the canter is the outside hind (the
    // trailing hind of the new lead). Anchor the stride phase on that leg, so
    // it keeps its rhythm and the others re-time around it.
    if (this.strikeOff) {
      this.strikeOff = false;
      const trailing = this.legs.find((l) => this.role(l, g) === 'LH');
      this.phase = trailing.psi;
    }
    // stride frequency: the gait's curve at this speed, kept inside the
    // gait's speed range, and eased toward
    const fTarget = g.freq(clamp(Math.max(v, 0.9), g.speed[0], g.speed[1]));
    this.freq += (fTarget - this.freq) * Math.min(1, dt * 3);

    // stance length that the legs can actually span at this speed
    // the trunk settles lower once the horse is moving: the legs compress
    // under load, which is also what gives them the reach for a long stance
    const drop = p.bodyDrop * clamp(v / 2, 0, 1);
    // how far the posture raises a leg's top joint (the shoulders rise while
    // speeding up, the hips sink while braking), which changes its reach
    const postDrop = (leg) => drop - (leg.pivot[0] - HIP_AT[0]) * pUp - (leg.pivot[0] - SHOULDER_AT[0]) * pSit;
    // duty factor falls across the gait's speed range
    const sv = (this.sv = clamp((v - g.speed[0]) / (g.speed[1] - g.speed[0]), 0, 1));
    for (const key of ['F', 'H']) {
      const leg = key === 'F' ? this.legs[0] : this.legs[2];
      const X = this.legReach(leg, postDrop(leg));
      const maxStance = 2 * X * 0.9;
      const Dmax = v > 0.1 ? (maxStance * this.freq) / v : 1;
      const want = Math.min(p.duty[key] + (p.dutyFast[key] - p.duty[key]) * sv, Dmax);
      this.duty[key] += (want - this.duty[key]) * Math.min(1, dt * 4);
    }
    const duty = this.duty;
    // footfall table at this speed
    const ph = (this.ph ||= {});
    for (const k in g.phase) ph[k] = g.phase[k] + ((g.phaseFast ?? g.phase)[k] - g.phase[k]) * sv;

    // standing / stopping logic
    // The horse is at a stand only once every hoof is planted within 7 cm of
    // its rest place. Until then the stride runs on, and a leg that is out of
    // place takes one more step.
    const stopping = (want < 0.05 || (creep > 0 && want <= creep)) && v < 0.6;
    let anyFar = false;
    this.root.updateMatrixWorld(true);
    for (const leg of this.legs) {
      // an action can set a fore ahead of the other (the grazing stance)
      leg.standOff = leg.fore ? -leg.side * this.act.o.stagger : 0;
      const n = _v.copy(leg.restToe);
      n.x += leg.standOff;
      n.applyMatrix4(this.root.matrixWorld);
      leg.neutralDist = Math.hypot(n.x - leg.toe.x, n.z - leg.toe.z);
      if (!leg.stance || leg.neutralDist > 0.07) anyFar = true;
    }
    const moving = !stopping || anyFar;
    if (moving) {
      this.standing = false;
      this.phase = mod1(this.phase + this.freq * dt);
      // Each leg runs its own cycle. The footfall pattern of the current gait
      // sets where it should be; a leg only catches up (or waits) while it is
      // in the air, never while planted. Gait changes therefore happen within
      // about one stride, leg by leg, instead of cross-fading two patterns.
      // Flying change: swap the lead while all four hooves are off the
      // ground. Each leg (all in swing) is retimed to land exactly on the new
      // pattern: the old leading hind lands first, then the new leading pair.
      // The change waits for a suspension early enough that every leg can be
      // retimed within its limits.
      if (this.changeLead && asym && this.legs.every((l) => !l.stance)) {
        this.lead = -this.lead;
        const rates = this.legs.map((leg) => {
          let err = mod1(this.phase - ph[this.role(leg, g)]) - leg.psi;
          err -= Math.round(err);
          const rem = 1 - leg.psi;
          return rem - err > 0.02 ? rem / (rem - err) : Infinity;
        });
        if (rates.every((r) => r >= 0.4 && r <= 2.5)) {
          this.legs.forEach((leg, i) => (leg.retime = rates[i]));
          this.changeLead = false;
          this.leadTimer = 0;
          this.leadChanges++;
        } else this.lead = -this.lead;
      }
      for (const leg of this.legs) {
        const target = mod1(this.phase - ph[this.role(leg, g)]);
        let err = target - leg.psi;
        err -= Math.round(err);
        const inSwing = leg.psi >= this.duty[leg.key];
        let rate = inSwing ? clamp(1 + 2.5 * err, 0.55, 1.9) : 1;
        if (leg.retime) {
          if (inSwing) rate = leg.retime;
          else leg.retime = 0;
        }
        leg.psi = mod1(leg.psi + this.freq * rate * dt);
      }
    } else {
      this.standing = true;
      for (const leg of this.legs) if (leg.stance) leg.hold = true;
    }
    // mv fades the stride's motions in: 0 at a stand, 1 from 1 m/s up
    const mv = moving ? clamp(v / 1.0, 0, 1) : 0;
    this.mv = mv;

    // ---- root motion, with a small forward surge inside each stride ----
    // Moving the root moves the whole horse. The planted toes are kept in
    // the world's frame, so they stay where they are while it passes.
    const surge = 1 + p.surge * mv * Math.sin(TAU * p.surgeHarm * (this.phase - 0.15));
    this.yaw += this.yawRate * dt;
    this.root.rotation.y = this.yaw;
    const fwd = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.root.position.addScaledVector(fwd, v * surge * dt);
    this.root.updateMatrixWorld(true);

    // ---- landing plans (root frame): centre each stance where the leg can span it ----
    for (const leg of this.legs) {
      const X = this.legReach(leg, postDrop(leg));
      const travel = moving ? (v * duty[leg.key]) / this.freq : 0;
      // at canter and gallop the leading legs reach further forward and the
      // trailing legs further back (Back et al. 1997)
      leg.leadOff += ((leg.side === this.lead ? 1 : -1) * p.leadReach - leg.leadOff) * Math.min(1, dt * 3);
      // braking, the hinds land further under the trunk
      const under = leg.fore ? 0 : POSTURE.under * Math.max(-this.aLong, 0);
      const wantCentre = leg.restCoffinRel + leg.standOff + (stopping ? 0 : (p.stanceShift[leg.key] + leg.leadOff) * mv + under);
      const half = Math.min(travel / 2, X * 0.95);
      const centre = clamp(wantCentre, -X + half, X - half);
      leg.landRel.set(leg.pivot[0] + centre + half, leg.toeToCoffin[1], leg.restToe.z);
      leg.landToe.set(leg.landRel.x - leg.toeToCoffin[0], 0, leg.restToe.z).applyMatrix4(this.root.matrixWorld);
    }

    // ---- leg phases, footfalls and loads ----
    // A leg's place in its cycle becomes stance or swing here. A touchdown
    // plants the toe on the planned landing and calls the listeners. A
    // lift-off notes where the swing starts. The loads are what the trunk's
    // springs, the muscles and the speed gate read.
    const loads = { F: 0, H: 0, L: 0, R: 0, all: 0 };
    for (const leg of this.legs) {
      const D = duty[leg.key];
      const psi = leg.psi;
      const inStance = psi < D;
      if (inStance) {
        if (!leg.stance) {
          leg.stance = true;
          leg.toe.copy(leg.landToe);
          leg.toe.y = 0;
          leg.kick = 0;
          for (const fn of this.listeners) fn(leg, leg.toe, v);
        }
        leg.hold = false;
        leg.s = psi / D;
      } else {
        if (leg.stance) {
          leg.hold = stopping && leg.neutralDist < 0.07;
          if (!leg.hold) {
            leg.stance = false;
            leg.liftCoffin.copy(leg.coffinTarget);
            leg.liftRel.copy(leg.coffinTarget);
            this.root.worldToLocal(leg.liftRel);
            leg.liftPitch = leg.hoofPitch;
            this.act.liftOff(leg, this.role(leg, g));
          }
        }
        leg.w = (psi - D) / (1 - D);
      }
      // smooth (sin^2) load kernel: no kinks at touchdown or lift-off
      const ld = inStance && moving ? Math.sin(Math.PI * leg.s) ** 2 : 0;
      leg.load = ld;
      loads[leg.key] += ld;
      loads[leg.side < 0 ? 'L' : 'R'] += ld;
      loads.all += ld;
    }
    const meanF = duty.F, meanH = duty.H; // two legs x mean(sin^2)=0.5 x duty
    const meanAll = meanF + meanH;
    // (speed steps by load, for the next frame: full from a slow trot up,
    // none at a standstill or a walk start, and faded in over a gait change,
    // while the legs re-time and their loads say little about the stride)
    const gv = mv * clamp((v - 1) / 2, 0, 1) * this.gaitBlend;
    this.speedGate.F = 1 + (Math.min(loads.F / meanF, 8) - 1) * gv;
    this.speedGate.H = 1 + (Math.min(loads.H / meanH, 8) - 1) * gv;

    // ---- idle: cock a hind leg after a few seconds at rest ----
    if (this.standing) {
      if (this.idleTime === 0) {
        this.cockLeg = Math.random() < 0.5 ? 'LH' : 'RH';
        this.shiftT = 30 + Math.random() * 90;
      }
      this.idleTime += dt;
    } else this.idleTime = 0;
    // ---- actions: offsets for the trunk, neck, head, tail, ears and legs ----
    this.act.update(dt, v);
    const o = this.act.o;
    // the resting hind changes every 30-120 s: the weight comes back onto it
    // for a second, the hips level, then the other hind is rested
    if (this.cock > 0.9 || this.shiftT < 0) this.shiftT -= dt;
    if (this.shiftT < -1) {
      this.cockLeg = this.cockLeg === 'LH' ? 'RH' : 'LH';
      this.shiftT = 30 + Math.random() * 90;
    }
    const wantCock = this.idleTime > 3 && !o.noCock && this.shiftT > 0 ? 1 : 0;
    // dozing after 20 s at rest, less deeply with flies about
    const wantDoze = this.idleTime > 20 && !this.act.cur ? 1 - 0.7 * this.flies : 0;
    this.doze += (wantDoze - this.doze) * Math.min(1, dt * (wantDoze > this.doze ? 0.12 : 2));
    this.updateFlies(dt);
    this.cock += (wantCock - this.cock) * Math.min(1, dt * (wantCock ? 1.2 : 6));
    const cockSide = this.cockLeg === 'LH' ? -1 : 1;

    // ---- sprung trunk ----
    // Each motion of the trunk has a target, most of them from the loads on
    // the legs, and a spring that follows it, so the trunk lags and
    // overshoots like a sprung mass.
    const yT = -p.bob * 1.6 * (loads.all - meanAll) * mv - drop;
    // Asymmetric gaits (canter, gallop) rock: footage of cantering horses
    // (docs/VIDEO-REFERENCE.md) shows the forehand lowest as the trailing hind
    // lands and highest late in the leading fore's stance, as the hinds' push
    // behind the centre of mass tips the nose down and the leading fore vaults
    // the forehand up. That rocking is locked to the stride; symmetric gaits
    // keep the load-driven pitch.
    const locked = p.surgeHarm < 1.5 ? mv : 0;
    const rock = Math.cos(TAU * (this.phase - (g.rockPeak ?? 0.6)));
    const pitchAmp = p.pitch + (p.pitchFast - p.pitch) * sv;
    const pitchT = (1 - locked) * pitchAmp * (loads.H - meanH - (loads.F - meanF)) * mv + locked * pitchAmp * rock;
    const rollT = p.roll * (loads.R - loads.L) * mv;
    const swayT = 0.012 * (loads.R - loads.L) * mv * (p.surgeHarm > 1 ? 1 : 0.4);
    // lean into a turn at nearly the angle that balances the centripetal
    // force, tan θ = v·ω/g (horses lean about 1° less than that: Brocklehurst,
    // Weller & Pfau 2014)
    const leanT = -Math.atan((v * this.yawRate) / 9.81) * 0.95;
    const y = S.y.step(yT, dt, 3.2, 0.42);
    const pitch = S.pitch.step(pitchT, dt, 2.6, 0.5);
    const roll = S.roll.step(rollT, dt, 2.2, 0.5);
    const sway = S.sway.step(swayT, dt, 1.8, 0.6);
    const lean = (this.lean = S.lean.step(leanT, dt, 1.2, 0.8));
    this.dbg = { pitch, y };
    this.bodyAy = (S.y.v - this.prevBodyVy) / Math.max(dt, 1e-3);
    this.prevBodyVy = S.y.v;
    // breathing: free at rest and slow gaits, locked one breath per stride at
    // canter and gallop (the gut acts as a piston on the diaphragm)
    // breath: -1..1, positive while breathing in (drives the nostril flare)
    // (at rest about 12 breaths a minute, slower and deeper dozing)
    this.breathPh += dt * (1.26 - 0.3 * this.doze);
    this.breath = this.standing
      ? Math.sin(this.breathPh)
      : (1 - locked) * Math.sin(this.time * (4 + v * 0.3)) + locked * Math.sin(TAU * (this.phase - 0.25));
    const breathe = this.standing
      ? this.breath * 0.0025 * (1 + 0.4 * this.doze)
      : (1 - locked) * Math.sin(this.time * (4 + v * 0.3)) * 0.0015 + locked * Math.sin(TAU * (this.phase - 0.25)) * 0.003;
    this.jiggle.step(0, dt, 5.5, 0.22, -this.bodyAy * 0.35);
    const body = B.body;
    // rock about a point behind the trunk's centre (p.rockPivot metres back),
    // so the croup moves much less than the withers
    const pivotLift = p.rockPivot * Math.sin(pitch) * mv;
    // the whole horse leans over its hooves, so the trunk rolls about the
    // ground under it: it moves toward the inside of the turn and sinks a
    // little, and the legs tilt with it instead of splaying sideways
    const H = body.userData.restLocal.y + y;
    body.position.set(
      body.userData.restLocal.x,
      body.userData.restLocal.y + y + breathe + pivotLift - H * (1 - Math.cos(lean)) + o.drop,
      body.userData.restLocal.z + sway + H * Math.sin(lean),
    );
    // a change of speed tips the trunk nose-up: about the hips while the
    // hinds drive (the forehand rises), about the shoulders while braking
    // (the croup sinks); then an action's pitch turns the trunk about its own
    // pivot (shoulders or hips). Each pivot stays where it was.
    const pitchPost = pitch + pUp + pSit;
    const pitchTot = pitchPost + o.pitch;
    if (pUp) turnAbout(body, roll + lean, pitch, pitch + pUp, HIP_AT[0], HIP_AT[1]);
    if (pSit) turnAbout(body, roll + lean, pitch + pUp, pitchPost, SHOULDER_AT[0], SHOULDER_AT[1]);
    if (o.pitch) turnAbout(body, roll + lean, pitchPost, pitchTot, o.px, o.py);
    _e.set(roll + lean, 0, pitchTot, 'XYZ');
    body.quaternion.setFromEuler(_e);

    // ---- spine: the back moves with every step ----
    // Each girdle follows its own pair of legs (Faber et al. 2000, 2001: the
    // thoracolumbar spine bends sideways and rotates about its long axis once
    // a stride, flexes and extends twice a stride at walk and trot). wave() is
    // +1 at a leg's mid-stance and -1 half a stride later, so hindW is +1 at
    // the left hind's mid-stance and -1 at the right hind's (likewise foreW).
    // At walk and trot they are sinusoids; at canter and gallop the pair lands
    // close together and the lead flips them with the footfalls.
    const wave = (l) => Math.cos(TAU * (l.psi - duty[l.key] / 2));
    const [lf, rf, lh, rh] = this.legs; // LEGS order: LF, RF, LH, RH
    const hindW = 0.5 * (wave(lh) - wave(rh)) * mv;
    const foreW = 0.5 * (wave(lf) - wave(rf)) * mv;
    // yaw: each girdle turns to carry its swinging leg's side forward, so at
    // the trot the back bends concave toward the swinging diagonal's hind
    // (+Y turns the front of a bone to the left); roll: the side over the
    // swinging leg hangs free and drops (+X puts the right side down). Faber
    // et al. walk: axial rotation 4 deg at T6 rising to 13 deg at the pelvis.
    // Critically damped followers smooth gait changes at little lag.
    const yawH = S.yawH.step(p.spineYawH * hindW, dt, 7, 1);
    const yawF = S.yawF.step(p.spineYawF * foreW, dt, 7, 1);
    const rollH = S.rollH.step(p.spineRollH * hindW, dt, 7, 1);
    const rollF = S.rollF.step(p.spineRollF * foreW, dt, 7, 1);
    // flexion-extension: at walk and trot twice a stride, extended at each
    // hind's mid-stance and flexed between (Audigie et al. 1999: the back
    // extends through the first half of each diagonal stance and flexes
    // through the second); at canter and gallop once a stride, flexed as the
    // hinds come under. canterMix cross-fades the two over a trot-canter change.
    const canterMix = clamp(2 - p.surgeHarm, 0, 1);
    const flexSym = -Math.cos(2 * TAU * (lh.psi - duty.H / 2));
    const flexAsym = Math.cos(TAU * (this.phase - 0.02));
    const lumbT = p.lumbar * (canterMix * flexAsym + (1 - canterMix) * flexSym) * mv;
    const lumb = S.lumbar.step(lumbT, dt, 3.0 + 4 * (1 - canterMix), 0.6 + 0.3 * (1 - canterMix));
    // turns bend the back concave toward the inside: the thorax turns in and
    // the loins and croup turn the other way, so both ends come round
    const bend = S.bend.step(clamp(this.yawRate * 0.12, -0.12, 0.12), dt, 1.6, 0.7);
    _e.set(rollH * 0.4, yawH * 0.4 - bend * 0.5, lumb * 0.4, 'XYZ');
    B.lumbar.quaternion.setFromEuler(_e);
    _e.set(rollH * 0.6 + cockSide * 0.06 * this.cock, yawH * 0.6 - bend * 0.3, lumb * 0.6, 'XYZ');
    B.pelvis.quaternion.setFromEuler(_e);
    _e.set(rollF, yawF + bend * 0.4, -lumb * 0.25, 'XYZ');
    B.thorax.quaternion.setFromEuler(_e);

    // ---- muscles: each group swells while it works (coat.js) ----
    // back.bend is + when the back is concave to the right (croup and
    // withers both swung right), 1 at the gait's full stride-locked bend
    this.back.bend = (yawH - yawF - bend) / (p.spineYawH + p.spineYawF + 1e-3);
    this.back.ext = clamp(-lumb / (p.lumbar + 1e-3), 0, 1);
    muscleTargets(this.legs, duty, p.muscleGain * mv, this.back, this.muscleTarget);
    // an action's effort (a kick, a rear) works whole groups on both sides,
    // also at a stand where the gait's own drive is 0
    const ef = this.effort;
    ef[0] = o.mBack;
    ef[1] = ef[2] = o.mHind;
    ef[3] = 0.7 * o.mHind;
    ef[4] = ef[5] = o.mFore;
    ef[6] = o.mNeck;
    ef[7] = 0.7 * o.mFore;
    for (let i = 0; i < 16; i++) this.muscleTarget[i] = Math.max(this.muscleTarget[i], ef[i & 7]);
    // a leg's muscles tense while it carries the horse: its stance load, at a
    // stand a share of the weight (less on a cocked hind), none while lifted
    for (let i = 0; i < 4; i++) {
      const leg = this.legs[i], rest = 0.4 * (1 - mv) * (1 - (leg.name === this.cockLeg ? this.cock : 0));
      this.muscleTarget[16 + i] = Math.max(leg.load, rest) * Math.max(0, 1 - leg.air - leg.stomp);
    }
    const ease = Math.min(1, dt * 25);
    for (let i = 0; i < 20; i++) this.muscle[i] += (this.muscleTarget[i] - this.muscle[i]) * ease;

    // ---- neck & head: spring cascade (a wave runs down the neck) ----
    this.updateHeadLook(dt, v);
    // the neck swings down as the forehand rises (head lowest, relative to the
    // withers, late in the leading fore's stance), up as it falls
    const nodAmp = p.nod + (p.nodFast - p.nod) * sv;
    const nod = (1 - locked) * -nodAmp * (loads.F - meanF) * mv - locked * nodAmp * Math.cos(TAU * (this.phase - (g.nodPeak ?? 0.56)));
    // (lower and longer while speeding up, raised while braking)
    const carriage = p.neckCarriage * clamp(v / 6, 0, 1) - 0.04 * mv - POSTURE.neck * this.aLong;
    const inertia = -0.004 * this.bodyAy; // neck lags the trunk's vertical acceleration
    let target = carriage + nod + this.headLook.pitch * (1 - o.faceW) + inertia + o.neck - 0.15 * this.doze;
    let yawTarget = this.headLook.yaw * (1 - o.faceW) + clamp(this.yawRate * 0.35, -0.35, 0.35) * clamp(v / 3, 0, 1) + o.neckYaw;
    // a lowered neck (grazing) bends mostly at its base
    const nw = NECK_W.map((w, i) => w + (NECK_REACH[i] - w) * o.neckReach);
    // each segment's share of the neck's yaw (sums to 1), and the frequency
    // of its pitch spring (Hz), lower toward the head. A segment follows the
    // one before it: that is the cascade.
    const ny = [0.1, 0.2, 0.25, 0.25, 0.2];
    const hz = [3.4, 3.0, 2.7, 2.5, 2.3];
    // the neck base turns back against the thorax's stride yaw (a little more
    // than all of it, which also offsets the sideways shift from the thorax's
    // roll), so the head keeps its line while the withers swing under it:
    // head sway p2p at canter 28 mm instead of 84 without this
    const steady = [-0.6, -0.35, -0.15, 0, 0];
    let neckSum = 0;
    for (let i = 0; i < 5; i++) {
      target = S.neck[i].step(target, dt, hz[i], 0.42);
      yawTarget = S.neckYaw[i].step(yawTarget, dt, hz[i] * 0.7, 0.6);
      // (the neck base cancels part of an action's trunk pitch at once)
      const hold = i === 0 ? -o.pitch * o.neckHold : 0;
      neckSum += target * nw[i] + hold;
      _e.set(0, yawTarget * ny[i] + steady[i] * yawF, target * nw[i] + hold, 'YZX');
      B['neck' + i].quaternion.setFromEuler(_e);
    }
    // the head is stabilised: it counter-rotates most of the neck and trunk pitch
    const comp = 0.62 - 0.32 * clamp((v - 5) / 8, 0, 1);
    // The head cancels the neck's static lowering in full (only the stride's
    // nod is partly let through), and opens at speed: a galloping horse
    // stretches its neck long and low with the nose pushed out in front.
    const open = 0.3 * clamp((v - 6) / 8, 0, 1) + p.headOpen * mv;
    let headT = -(neckSum + pitchTot) * comp - carriage * (1 - comp) + nod * 0.25 + open;
    // an action can hold the face at an angle of its own (grazing, alert)
    headT += (o.face - neckSum - pitchTot - headT) * o.faceW + o.head;
    const head = S.head.step(headT, dt, 3.2, 0.55);
    _e.set(o.headRoll, yawTarget * 0.1, head, 'YZX');
    B.head.quaternion.setFromEuler(_e);

    this.updateEars(dt, v, o);
    this.updateTail(dt, v, p, pitchTot, o.tail);

    this.root.updateMatrixWorld(true);

    // ---- legs ----
    // Last, as the thorax and the pelvis are posed. Each leg gets a target
    // for its coffin joint in the world: in stance from the planted toe and
    // the hoof's pitch, in swing along the path from lift-off to the planned
    // landing. solveLeg then bends the leg to reach it.
    const yaw = this.yaw;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    for (const leg of this.legs) {
      const D = duty[leg.key];
      const Tst = D / this.freq;
      let hoofAbs = 0;
      let blendRel = 0; // 0 = hoof pitch held in world space, 1 = relative swing flexion
      if (leg.stance) {
        const cocked = leg.name === this.cockLeg ? this.cock : 0;
        // (a stomp lifts the hoof toe down and brings it down on the same spot)
        // (no breakover on a leg that will stay planted when its stance ends:
        // it would lift its heel and snap flat again; eased, as the
        // neutral distance can cross the limit during the stance)
        const keep = stopping && leg.neutralDist < 0.07 ? 0 : 1;
        leg.boKeep = (leg.boKeep ?? 1) + (keep - (leg.boKeep ?? 1)) * Math.min(1, dt * 10);
        const bo = leg.hold ? -0.6 * cocked - 0.4 * leg.stomp : -p.breakover * leg.boKeep * smootherstep((leg.s - 0.6) / 0.4);
        leg.hoofPitch = bo;
        const cx = leg.toeToCoffin[0] * Math.cos(bo) - leg.toeToCoffin[1] * Math.sin(bo);
        const cy = leg.toeToCoffin[0] * Math.sin(bo) + leg.toeToCoffin[1] * Math.cos(bo);
        leg.coffinTarget.set(leg.toe.x + cx * cosY, leg.toe.y + cy + 0.09 * leg.stomp, leg.toe.z - cx * sinY);
        hoofAbs = bo;
      } else {
        const w = leg.w;
        // swing planned in the root (heading) frame, from lift-off to the
        // planned landing: both ends lie within the leg's reach
        const e = smootherstep(w);
        _v.lerpVectors(leg.liftRel, leg.landRel, e);
        // Fore-aft: cubic Hermite whose end tangents carry part of the stance
        // velocity (the hoof moves back at -v relative to the body while
        // planted). The hoof follows through backward after lift-off, swings
        // forward, overshoots and retracts onto the landing spot, so it meets
        // the ground with little speed: swing-phase retraction.
        const Tsw = (1 - duty[leg.key]) / this.freq;
        const m = -v * Tsw * 0.55;
        const w2 = w * w, w3 = w2 * w;
        _v.x = (2 * w3 - 3 * w2 + 1) * leg.liftRel.x + (w3 - 2 * w2 + w) * m + (-2 * w3 + 3 * w2) * leg.landRel.x + (w3 - w2) * m;
        // Canter and gallop: the hind follows through behind first. Until
        // w = lag the hoof keeps moving back, starting at the stance speed
        // (so lift-off is smooth in world space) and easing to rest; then it
        // swings forward fast and retracts onto its landing spot.
        const lag = leg.fore ? 0 : p.hindLag * mv;
        if (lag > 0.005) {
          // how far back the raised hoof can still be reached from the hip
          const hy = leg.liftRel.y + p.swingH.H * sbump(lag, 0.46 + 0.2 * lag);
          const h = leg.pivot[1] - drop - hy;
          const R = leg.reach * 0.95;
          const back = leg.pivot[0] - Math.sqrt(Math.max(0.01, R * R - h * h)) - leg.reachBonus;
          const B = clamp((v * Tsw * lag) / 3, 0, Math.max(0, leg.liftRel.x - back));
          let x;
          if (w < lag) x = leg.liftRel.x - B * (1 - (1 - w / lag) ** 3);
          else {
            const t = (w - lag) / (1 - lag), t2 = t * t, t3 = t2 * t;
            x = (2 * t3 - 3 * t2 + 1) * (leg.liftRel.x - B) + (-2 * t3 + 3 * t2) * leg.landRel.x + (t3 - t2) * m * (1 - lag);
          }
          _v.x += (x - _v.x) * clamp(lag / 0.1, 0, 1);
        }
        // leaning into a turn, the outside hooves sit further below the trunk
        // (by the track half-width × sin θ): they swing that much higher, so
        // the folded leg clears the ground as it does on a straight line
        const outside = Math.max(0, -leg.restToe.z * Math.sin(this.lean));
        _v.y += (p.swingH[leg.key] * clamp(v / 1.2 + 0.4, 0.4, 1) + outside) * sbump(w, leg.fore ? 0.36 : 0.46 + 0.2 * lag);
        leg.coffinTarget.copy(_v).applyMatrix4(this.root.matrixWorld);
        // hoof pitch: from its lift-off angle to flat at touchdown, with the
        // relative swing flexion blended in through mid-swing
        hoofAbs = leg.liftPitch * (1 - smootherstep(w / 0.5)) + 0.05 * sbumpIn(w, 0.6, 0.85, 1);
        blendRel = smootherstep(w / 0.2) * (1 - smootherstep((w - 0.7) / 0.25));
        leg.hoofPitch = hoofAbs;
      }

      this.solveLeg(leg, p, hoofAbs, blendRel);
    }
  }

  // Bend one leg so that its coffin joint reaches `leg.coffinTarget`, which
  // is first taken into the frame of the leg's parent bone. The distal
  // joints (carpus or hock, fetlock, coffin) follow curves over the stance
  // and the swing, and the fore's scapula swings with the reach. That leaves
  // a two-bone problem: the humerus or the femur, and one stiff piece from
  // the elbow or the stifle down to the coffin joint, shaped by the distal
  // angles. The hoof is last: `hoofAbs` is its pitch in the world, and
  // `blendRel` (0-1) blends that toward the swing's flexion at the coffin
  // joint.
  solveLeg(leg, p, hoofAbs, blendRel) {
    leg.parent.updateWorldMatrix(true, false);
    _m.copy(leg.parent.matrixWorld).invert();
    const T = _v.copy(leg.coffinTarget).applyMatrix4(_m);
    // an action (kick, buck, rear...) carries the hoof to a target of its own
    // in the parent bone's frame, with joint angles of its own
    const air = leg.air;
    const aj = leg.airJ;
    if (air > 0) {
      T.lerp(leg.airT, air);
      blendRel += (1 - blendRel) * air;
    }
    const e = leg.parent.matrixWorld.elements;
    const ax = new THREE.Vector3(e[0], e[1], e[2]).normalize();
    const parentPitch = Math.asin(clamp(ax.y, -1, 1));

    const st = leg.stance;
    const s = leg.s, w = leg.w;
    const P = leg.P, V = leg.v;
    const hold = leg.hold;

    // distal joint curves (C2-smooth through touchdown and lift-off)
    const cocked = leg.name === this.cockLeg ? this.cock : 0;
    let fetlock = st
      ? hold
        ? -0.55 * cocked - 0.5 * leg.stomp
        : (p.fetlockExt + (p.fetlockExtFast - p.fetlockExt) * this.sv) * Math.sin(Math.PI * s) ** 2
      : -p.fetlockFlex * sbump(w, 0.36);
    const roll = clamp(-Math.atan2(T.z - leg.restCoffinLocal.z, Math.max(0.3, P[0][1] - T.y)), -0.25, 0.25);
    let relCoffin = st ? 0 : -p.coffinFlex * sbump(w, 0.32);
    if (air > 0) {
      fetlock += (aj.fetlock - fetlock) * air;
      relCoffin += (aj.coffin - relCoffin) * air;
    }

    if (leg.fore) {
      let carpus = st ? -0.8 * leg.stomp : -p.carpusFlex * sbump(w, 0.42);
      if (air > 0) carpus += (aj.bend - carpus) * air;
      const dxN = T.x - leg.restCoffinLocal.x;
      const scap = leg.scap.step(clamp((p.scap * dxN) / 0.65, -0.4, 0.45), 1 / 60, 6, 0.9);
      const A0 = scap;
      const [v0, v1, v2, v3, v4] = V;
      const Sx = P[0][0] + v0[0] * Math.cos(A0) - v0[1] * Math.sin(A0);
      const Sy = P[0][1] + v0[0] * Math.sin(A0) + v0[1] * Math.cos(A0);
      const c1 = Math.cos(carpus), s1 = Math.sin(carpus);
      const c2 = Math.cos(carpus + fetlock), s2 = Math.sin(carpus + fetlock);
      const Ex = v2[0] + v3[0] * c1 - v3[1] * s1 + v4[0] * c2 - v4[1] * s2;
      const Ey = v2[1] + v3[0] * s1 + v3[1] * c1 + v4[0] * s2 + v4[1] * c2;
      const { a1, a2 } = twoBone(Sx, Sy, T.x, T.y, v1, [Ex, Ey], -1);
      setZ(leg.bones[0], A0, roll);
      setZ(leg.bones[1], a1 - A0);
      setZ(leg.bones[2], a2 - a1);
      setZ(leg.bones[3], carpus);
      setZ(leg.bones[4], fetlock);
      const abs = hoofAbs - parentPitch - (a2 + carpus + fetlock);
      setZ(leg.bones[5], softClamp(abs * (1 - blendRel) + relCoffin * blendRel, -1.7, 0.6));
    } else {
      let hock = st ? (hold ? 0.5 * leg.stomp : 0.14 * p.hockFlex * Math.sin(Math.PI * s) ** 2) : p.hockFlex * sbump(w, 0.46 + 0.25 * p.hindLag * this.mv);
      if (air > 0) hock += (aj.bend - hock) * air;
      const [v0, v1, v2, v3] = V;
      // stifle -> coffin for a hock angle (the fetlock as it is)
      const comp = (h) => {
        const c1 = Math.cos(h), s1 = Math.sin(h);
        const c2 = Math.cos(h + fetlock), s2 = Math.sin(h + fetlock);
        return [v1[0] + v2[0] * c1 - v2[1] * s1 + v3[0] * c2 - v3[1] * s2, v1[1] + v2[0] * s1 + v2[1] * c1 + v3[0] * s2 + v3[1] * c2];
      };
      if (st && !hold && !(air > 0)) {
        // Reciprocal apparatus: the stifle and hock open together. When the
        // planted hoof is beyond what the leg spans with its standing hock
        // angle (start and end of a long stance), open the hock just enough,
        // up to HOCK_EXT_MAX; the two-bone solve then opens the stifle.
        const L1 = Math.hypot(v0[0], v0[1]);
        const need = Math.hypot(T.x - P[0][0], T.y - P[0][1]) / 0.965 - L1;
        const lenAt = (h) => Math.hypot(...comp(h));
        if (lenAt(hock) < need) {
          let lo = 0, hi = HOCK_EXT_MAX;
          if (lenAt(hock - hi) <= need) lo = hi;
          else
            for (let it = 0; it < 10; it++) {
              const mid = (lo + hi) / 2;
              if (lenAt(hock - mid) < need) lo = mid;
              else hi = mid;
            }
          hock -= lo;
        }
      }
      const [Ex, Ey] = comp(hock);
      const { a1, a2 } = twoBone(P[0][0], P[0][1], T.x, T.y, v0, [Ex, Ey], 1);
      setZ(leg.bones[0], a1, roll);
      setZ(leg.bones[1], a2 - a1);
      setZ(leg.bones[2], hock);
      setZ(leg.bones[3], fetlock);
      const abs = hoofAbs - parentPitch - (a2 + hock + fetlock);
      setZ(leg.bones[4], softClamp(abs * (1 - blendRel) + relCoffin * blendRel, -1.7, 0.6));
    }
  }

  // Tail: a cascade of springs (pitch and yaw) so it trails and whips; it is
  // carried higher with speed, bounces with the trunk and swishes at rest.
  updateTail(dt, v, p, bodyPitch, raise = 0) {
    const S = this.s;
    const sw = this.swish;
    let swishT = 0;
    if (sw.t > 0) {
      sw.t -= dt;
      const u = 1 - sw.t / sw.dur;
      swishT = sw.dir * 0.55 * Math.sin(Math.PI * u) * Math.sin(TAU * u * 0.9);
      // a fly that landed meanwhile gets the next swish: bouts
      if (sw.t <= 0 && sw.q) {
        this.swishAt(sw.q);
        sw.q = 0;
      }
    }
    const lift = -p.tailLift * clamp(v / 8, 0, 1);
    let tgt = lift - bodyPitch * 0.8 + raise;
    const walkSway = p.surgeHarm > 1.5 ? 0.1 * clamp(v / 1.2, 0, 1) * (1 - clamp((v - 2) / 3, 0, 1)) : 0;
    let ytgt = swishT - this.yawRate * 0.25 * clamp(v / 4, 0, 1) + walkSway * Math.sin(TAU * this.phase);
    const force = 0.06 * this.bodyAy; // trunk bounce kicks the tail
    for (let i = 0; i < 6; i++) {
      const hz = 3.0 - i * 0.3;
      const k = i === 0 ? 0.6 : 0.12;
      tgt = S.tail[i].step(tgt, dt, hz, 0.35, i === 0 ? force : 0);
      ytgt = S.tailYaw[i].step(ytgt, dt, hz * 0.8, 0.4);
      _e.set(0, ytgt * (i === 0 ? 0.35 : 0.13), tgt * k, 'XYZ');
      this.bones['tail' + i].quaternion.setFromEuler(_e);
    }
  }

  // Standing life (motion P6): flies land at 69 × flies a minute, and each is
  // answered the way horses under fly pressure answer them: about 37 tail
  // swishes, 28 skin twitches, 2.3 stomps and 1.6 turns of the head to the
  // flank a minute at full pressure (docs/research/motion.md P6), with an ear
  // flicked back on that side; and a swish now and then without flies.
  updateFlies(dt) {
    const free = this.standing && !this.act.cur;
    const side = Math.random() < 0.5 ? -1 : 1;
    if (this.standing && Math.random() < (dt * 1.5) / 60) this.swishAt(side);
    if (this.standing && Math.random() < (dt * 69 * this.flies) / 60) {
      const r = Math.random();
      if (r < 0.54) this.swishAt(side);
      else if (r < 0.946) {
        if (this.tw <= 0) {
          const [x, y] = TWITCH[Math.floor(Math.random() * 3)];
          this.twitch.set(x + (Math.random() - 0.5) * 0.1, y + (Math.random() - 0.5) * 0.1, 0, 0);
          this.tw = 0.35;
          this.twSide = side;
        }
      } else if (r < 0.979) {
        // mostly a fore; a hind is the resting one (it is free to lift)
        if (free && this.stompT < 0) {
          this.stompLeg = Math.random() < 0.7 ? (side < 0 ? 'LF' : 'RF') : this.cockLeg;
          this.stompT = 0;
        }
      } else if (free) {
        const h = this.headLook;
        h.fly = h.timer = 1.4;
        h.tYaw = -2.1 * side;
        h.tPitch = -0.3;
        this.doze *= 0.3;
      }
      if (Math.random() < 0.6) {
        this.ears.flick = 0.2;
        this.ears.fs = side;
      }
    }
    // the twitch: a ripple out from its centre for 0.35 s
    this.twitch.z = this.tw > 0 ? this.twSide * 0.0015 * Math.sin(Math.PI * (1 - this.tw / 0.35)) : 0;
    if (this.tw > 0) {
      this.tw -= dt;
      this.twitch.w += dt;
    }
    // the stomp: up in 0.28 s, held 0.1 s, down hard in 0.08 s (at once
    // if the horse moves off)
    let t = this.stompT;
    if (t >= 0) {
      if (!this.standing && t < 0.38) t = 0.38;
      t += dt;
      const leg = this.legByName[this.stompLeg];
      leg.stomp = t < 0.28 ? smootherstep(t / 0.28) : t < 0.38 ? 1 : t < 0.46 ? 1 - ((t - 0.38) / 0.08) ** 2 : 0;
      if (t >= 0.46) {
        t = -1;
        for (const fn of this.listeners) fn(leg, leg.toe, 2.5);
      }
      this.stompT = t;
    }
  }

  // Start a tail swish to a side. One asked for while another runs waits
  // and follows it, which makes bouts. Under more flies a swish is shorter:
  // 1.1 s with none, 0.75 s at full pressure.
  swishAt(side) {
    const sw = this.swish;
    if (sw.t > 0) sw.q = side;
    else {
      sw.t = sw.dur = 1.1 - 0.35 * this.flies;
      sw.dir = side;
    }
  }

  // The head looks about: every few seconds a new direction, wide at a stand
  // (narrower dozing) and slight on the move. updateFlies sets a turn to the
  // flank through the same targets. Eyes.js reads `headLook` too.
  updateHeadLook(dt, v) {
    const h = this.headLook;
    h.timer -= dt;
    h.fly -= dt;
    if (h.timer <= 0) {
      const idle = v < 0.5;
      h.tYaw = idle ? (Math.random() - 0.5) * 0.9 * (1 - 0.6 * this.doze) : (Math.random() - 0.5) * 0.12;
      h.tPitch = idle ? (Math.random() - 0.6) * 0.25 : (Math.random() - 0.5) * 0.05;
      h.timer = idle ? 2 + Math.random() * 4 : 1.5 + Math.random() * 2;
      // the ears often go forward with a new look
      if (idle && Math.random() < 0.4 * (1 - this.doze)) {
        this.ears.tl = this.ears.tr = -0.25;
        this.ears.timer = 1.5;
      }
    }
    // (a turn to the flank, at a fly, is quick)
    const k = Math.min(1, dt * (h.fly > 0 ? 4 : 1.2));
    h.yaw += (h.tYaw - h.yaw) * k;
    h.pitch += (h.tPitch - h.pitch) * k;
  }

  // The ears move on their own: new angles every 0.6 to 3.1 s (longer
  // dozing), the right often with the left. Above 8 m/s they lie back. A fly
  // and an action come on top, as noted below.
  updateEars(dt, v, o) {
    const e = this.ears;
    e.timer -= dt;
    if (e.timer <= 0) {
      e.tl = (Math.random() - 0.4) * 0.9;
      e.tr = Math.random() < 0.6 ? e.tl + (Math.random() - 0.5) * 0.3 : (Math.random() - 0.4) * 0.9;
      e.timer = (0.6 + Math.random() * 2.5) * (1 + 2 * this.doze);
    }
    const pinned = clamp((v - 8) / 6, 0, 1) * 0.5 + 0.15 * this.doze;
    // a fly flicks the ear on its side back for 0.2 s; dozing, both move
    // less, turn back a little and droop sideways
    const still = 1 - 0.7 * this.doze;
    const fl = (e.flick -= dt) > 0 ? 0.9 : 0;
    const k = Math.min(1, dt * (fl ? 14 : 7));
    // actions prick the ears forward (alert) or lay them back (buck, kick)
    const tl = e.tl * still + pinned + (-0.3 - e.tl * still - pinned) * o.earsFwd + o.ears + (e.fs < 0 ? fl : 0);
    const tr = e.tr * still + pinned + (-0.3 - e.tr * still - pinned) * o.earsFwd + o.ears + (e.fs > 0 ? fl : 0);
    e.l += (tl - e.l) * k;
    e.r += (tr - e.r) * k;
    // positive = ear turns its opening outward/back and tips back
    const droop = 0.55 * this.doze;
    _e.set(droop, -e.r * 1.0, e.r * 0.45, 'YXZ');
    this.bones.ear_R.quaternion.setFromEuler(_e);
    _e.set(-droop, e.l * 1.0, e.l * 0.45, 'YXZ');
    this.bones.ear_L.quaternion.setFromEuler(_e);
  }

  // Hold the horse in one gait whatever its speed, and ask for the middle of
  // that gait's speed range: preview.js and tools/gait-timing.mjs use it.
  // Without a name the gait follows the speed again.
  setGait(name) {
    this.forcedGait = name;
    if (name) {
      const [a, b] = GAITS[name].speed;
      this.targetSpeed = (a + b) / 2;
    }
  }
}

// Set a joint of a leg: a turn about Z, and for the leg's top bone a roll
// about X as well, which carries the hoof out to the side.
function setZ(bone, angle, roll = 0) {
  if (roll) {
    _e.set(roll, 0, angle, 'XYZ');
    bone.quaternion.setFromEuler(_e);
  } else bone.quaternion.setFromAxisAngle(Z, angle);
}

// Planar two-bone IK. Bone 1 rest vector v1 starts at (sx,sy); bone 2's rest
// vector (composite) is e2. bend = -1 puts the middle joint behind the line
// (elbow), +1 in front (stifle). Near full extension the reach is softened so
// the limb eases straight instead of snapping. Returns absolute rotations.
function twoBone(sx, sy, tx, ty, v1, e2, bend) {
  const L1 = Math.hypot(v1[0], v1[1]);
  const L2 = Math.hypot(e2[0], e2[1]);
  const dx = tx - sx, dy = ty - sy;
  const d = Math.hypot(dx, dy);
  const dmin = Math.abs(L1 - L2) + 1e-4, dmax = L1 + L2 - 1e-4;
  const dc = Math.max(dmin, softLimit(d, dmax * 0.965, dmax));
  const phi = Math.atan2(dy, dx);
  const cosA = clamp((L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc), -1, 1);
  const alpha = Math.acos(cosA);
  const b1 = phi + bend * alpha;
  const a1 = b1 - Math.atan2(v1[1], v1[0]);
  const mx = sx + L1 * Math.cos(b1), my = sy + L1 * Math.sin(b1);
  const ex = sx + dx * (dc / Math.max(d, 1e-6)), ey = sy + dy * (dc / Math.max(d, 1e-6));
  const b2 = Math.atan2(ey - my, ex - mx);
  const a2 = b2 - Math.atan2(e2[1], e2[0]);
  return { a1, a2 };
}
