// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// One-off behaviours laid over the gaits.
//
// What it is for. Grazing, an alert stance, a head toss and a head shake, a
// buck and a leap in the canter, a kick with both hinds and a half-rear from
// a stand. Timings and shapes are from the "Play" footage in
// docs/VIDEO-REFERENCE.md. The kick from a stand is not in the footage: its
// hinds take the buck's kicking pose and its timing is by eye
// (docs/MOTION-NOTES.md, "Play and behaviour").
//
// How it is loaded. Locomotion.js is the only importer. Its constructor
// makes the horse's one `Actions`, its `perform` passes a request on, and
// its `update` calls `liftOff` as a leg leaves the ground and `update` once
// a frame, before it poses the trunk, the neck and the legs. Locomotion.js
// also imports NECK_REACH. main.js and preview.js read the jaw from `o`.
//
// The idea. An action is an overlay, and one runs at a time. With no action
// the offsets are zero and the gait is as it was, but for a jaw that chews
// on after a graze. Each frame `update` fills `o`, a set of offsets
// Locomotion adds to the neck, head, trunk, tail and ears (and the jaw,
// which main.js hands to the coat shader), and sets three things on each
// leg:
//   leg.air   0-1, how far the leg's IK target moves from the gait's target
//             to leg.airT (in the leg's parent bone frame: thorax or pelvis)
//   leg.airJ  the carpus / hock, fetlock and coffin angles it blends toward
//   leg.kick  a swing-phase kick latched at lift-off (buck, leap), cleared
//             at touchdown
// Trunk pitch is a rotation about a pivot (o.px, o.py, relative to the body
// bone): about the fore shoulders for a buck or kick, so the planted fores
// keep their pose, about the hips for a rear or leap. `o` also carries what
// an action asks of the gait: a cap on the speed, no resting hind leg, the
// graze's creep and stagger, and the effort that swells the muscles.
//
// Each action is a method of the class with the action's name. It gets the
// time since the action began and writes a pose that an envelope fades in
// and out. Postures (graze, alert) last a while and give way to the next
// request. The rest run to the end. A kick and a rear wait for a square
// stand first, a buck and a leap for a lift-off in the canter or gallop.
//
// What it leaves out. It turns no bone: Locomotion applies the offsets and
// solves the legs. Two actions never blend. There is no licking, no chewing
// away from grazing, and no lying down, rolling or sparring
// (docs/MOTION-NOTES.md, "Play and behaviour").
//
// The parts in order: the easing helpers and the grazing constants, the two
// pivots, the names of the actions and what each kind waits for, the zero
// offsets, then the class: asking for an action and starting it, the frame,
// the postures, the head, the two in the canter, the two from a stand, and
// the jaw.

import * as THREE from 'three';
import { FORE, HIND, SPINE } from './rig.js';

// Easing. smootherstep goes from 0 to 1 with no speed and no acceleration
// at either end, so a pose it blends in starts and stops without a jerk.
// sbump is a bump over w from 0 to 1 that is highest at `peak`.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smootherstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const sbump = (w, peak) => (w <= 0 || w >= 1 ? 0 : w < peak ? smootherstep(w / peak) : smootherstep((1 - w) / (1 - peak)));
// rises over `rise` s from 0, ends at `end` s after falling for `fall` s
const envelope = (t, rise, end, fall) => smootherstep(t / rise) * smootherstep((end - t) / fall);
const TAU = Math.PI * 2;
// grazing: how far a fore stands ahead of its rest spot (m: the fores stand
// about 30 cm apart fore and aft), and the jaw's swing (rad: the chin drops
// about 1 cm chewing and 2.5 cm biting, and swings about 1.2 cm sideways;
// the lips part about 1 cm at a bite and stay together chewing). The 1.2 cm
// is a published mean, seen as a search summary: docs/research/motion.md,
// "P7. Grazing posture and chewing".
const STAGGER = 0.15;
const CHEW_OPEN = 0.02;
const CHEW_SIDE = 0.025;
const BITE_OPEN = 0.05;
const BITE_PART = 0.025;
// The pivots of an action's trunk pitch, forward and up from the body bone (m).
const SHOULDER = [FORE.shoulder[0] - SPINE.body[0], FORE.shoulder[1] - SPINE.body[1]];
const HIP = [HIND.hip[0] - SPINE.body[0], HIND.hip[1] - SPINE.body[1]];
// how the neck bends when it reaches for the ground: mostly at its base, so
// it lowers as a fairly straight line (the gaits bend it further up)
export const NECK_REACH = [0.5, 0.22, 0.12, 0.08, 0.08];

// Every action by name. `perform` takes no other name, and each name is a
// method of the class below.
export const ACTION_NAMES = ['graze', 'alert', 'toss', 'shake', 'buck', 'kick', 'rear', 'leap'];
// postures last a while and give way to any other action (they fade out
// over FALL seconds first); the rest run to the end
const POSTURES = new Set(['graze', 'alert']);
const FALL = { graze: 1.0, alert: 0.8 };
// actions that need the horse standing still (it halts first)
const FROM_STAND = new Set(['kick', 'rear']);
// actions that need the canter or gallop (they wait for a hind or fore to lift off)
const IN_STRIDE = new Set(['buck', 'leap']);

// Every offset an action can write, at rest. Each frame starts from a copy,
// so an action writes only what it changes.
const ZERO = {
  neck: 0, // added to the neck target (rad, + raises the head)
  neckReach: 0, // 0-1 blend of the neck's bend weights to NECK_REACH
  neckYaw: 0,
  faceW: 0, // 0-1: how far the face is held at `face` instead of the gait's head carriage
  face: 0, // face angle relative to its rest angle (rad, + nose up)
  head: 0, // added to the head (rad, + nose up)
  headRoll: 0,
  pitch: 0, // trunk pitch (rad, + nose up) about (px, py)
  neckHold: 0, // 0-1: how much of that pitch the neck base cancels at once
  px: 0,
  py: 0,
  drop: 0, // trunk height (m)
  tail: 0, // added to the tail target (- raises it)
  ears: 0, // added to both ears (+ back)
  earsFwd: 0, // 0-1: ears pricked forward
  speedCap: Infinity, // the horse slows to this while the action runs
  noCock: false, // no resting hind leg
  creep: 0, // a floor on the speed that keeps the standing logic (m/s): only legs left behind step
  stagger: 0, // the left fore stands this far ahead of its rest spot, the right fore as far behind (m)
  jaw: 0, // lower jaw opening (rad), sideways swing (rad, + toward the left) and lips parted (rad), for the coat shader
  jawSide: 0,
  jawPart: 0,
  // effort (0-1, both sides) that swells the muscles (muscles.js), on top of
  // the gait's: hindquarters, forehand, back and neck base
  mHind: 0,
  mFore: 0,
  mBack: 0,
  mNeck: 0,
};

// The action that runs, the one asked for while a posture fades out, and the
// offsets of this frame.
export class Actions {
  constructor(loco) {
    this.loco = loco;
    this.cur = null;
    this.next = null; // asked for while a posture fades out
    this.o = { ...ZERO };
    this.count = Object.fromEntries(ACTION_NAMES.map((n) => [n, 0]));
    // the jaw's chewing cycle runs on after a graze ends, until the mouthful is down
    this.jaw = { u: 0, on: false, bite: false, run: 0, chewLeft: 0, side: 1, sideLeft: 12, twist: 1 };
    this.bites = 0; // counts, for a probe from outside: no check reads them
    this.chews = 0;
    this.steps = 0;
    for (const leg of loco.legs) {
      leg.air = 0;
      leg.airT = new THREE.Vector3();
      leg.airJ = { bend: 0, fetlock: 0, coffin: 0 }; // bend: carpus (fore) or hock (hind)
      leg.kick = 0;
    }
  }

  // the running action's name, or null: Locomotion's `action`
  get name() {
    return this.cur ? this.cur.name : null;
  }

  // Ask for an action. Returns the action that will run, or null if the horse
  // is busy with a one-off or cannot do it at this speed. A buck asked for
  // below the canter becomes a kick, a leap a rear. A posture in progress
  // fades out first.
  perform(name, opts = {}) {
    const L = this.loco;
    if (!ACTION_NAMES.includes(name)) return null;
    if (this.cur && !POSTURES.has(this.cur.name)) return null;
    const asym = L.gaitName === 'canter' || L.gaitName === 'gallop';
    if (IN_STRIDE.has(name) && !asym) {
      if (L.speed > 1.5) return null;
      name = name === 'buck' ? 'kick' : 'rear';
    }
    if (name === 'graze' && L.speed > 1.5) return null;
    if (this.cur) {
      this.cancel();
      this.next = { name, opts };
      return name;
    }
    this.start(name, opts);
    return name;
  }

  // Sets an action going: how long it lasts (s) and the small variations
  // drawn once for the run, such as which way a toss twists and where an
  // alert horse looks. A kick and a rear start not `ready`, a buck and a leap
  // start `armed`: `act` holds them back until the horse stands or lifts off.
  start(name, opts) {
    const dur = {
      graze: opts.dur ?? 6 + Math.random() * 6,
      alert: opts.dur ?? 2 + Math.random() * 2,
      toss: 0.42,
      shake: 0.9,
      buck: 0.65,
      leap: 0.6,
      kick: 0.75,
      rear: 1.1 + (opts.hold ?? 0),
    }[name];
    this.cur = {
      name,
      t: 0,
      dur,
      wait: 0, // time spent waiting for a stand or a lift-off
      armed: IN_STRIDE.has(name), // waiting for the lift-off that starts it
      ready: !FROM_STAND.has(name),
      amp: opts.amp ?? 1,
      twist: (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * 0.2),
      look: (Math.random() - 0.5) * 0.7,
    };
    this.count[name]++;
  }

  // end a posture (it fades out); one-offs run to the end
  cancel() {
    const c = this.cur;
    this.next = null;
    if (c && POSTURES.has(c.name)) c.dur = Math.min(c.dur, c.t + FALL[c.name]);
  }

  // a leg has just left the ground (Locomotion); `role` is its place in the
  // right-lead footfall table
  liftOff(leg, role) {
    const c = this.cur;
    if (!c || (c.name !== 'buck' && c.name !== 'leap')) return;
    const first = c.name === 'buck' ? 'LH' : 'LF';
    const second = c.name === 'buck' ? 'RH' : 'RF';
    if (c.armed && role === first) {
      c.armed = false;
      c.t = 0;
      leg.kick = c.amp;
      c.first = leg;
      c.pre = smootherstep(c.wait / 0.25); // how far the head is already down
      c.second = false;
    } else if (!c.armed && !c.second && role === second) {
      c.second = true;
      c.t2 = c.t;
      leg.kick = c.amp * (c.name === 'buck' ? 0.7 : 0.9);
    }
  }

  // One frame, for Locomotion: the action's pose, then the jaw, which has a
  // clock of its own. v is the horse's speed (m/s).
  update(dt, v) {
    this.act(dt, v);
    this.chew(dt);
  }

  // true while a graze step is under way (no bites then)
  get stepping() {
    return !!(this.cur && this.cur.stepping);
  }

  // Clears the offsets, then takes the action one stage on: waiting for a
  // stand, waiting for a lift-off, or its pose at time t. A wait that is not
  // met in time drops the action, so a request cannot hang. When the time is
  // up the action ends and one that was asked for behind a posture starts.
  act(dt, v) {
    const L = this.loco;
    const o = Object.assign(this.o, ZERO);
    for (const leg of L.legs) leg.air = 0;
    const c = this.cur;
    if (!c) return;

    if (!c.ready) {
      // halt, then wait for a square stand with no resting leg
      o.speedCap = 0;
      o.noCock = true;
      c.wait += dt;
      if (L.standing && L.cock < 0.1) c.ready = true;
      else if (c.wait > 5) this.cur = null;
      return;
    }
    if (c.armed) {
      // the head starts down during the last stride before a buck
      c.wait += dt;
      if (c.name === 'buck') o.neck = -0.3 * c.amp * smootherstep(c.wait / 0.25);
      if (c.wait > 1.2 || !(L.gaitName === 'canter' || L.gaitName === 'gallop')) this.cur = null;
      return;
    }
    c.t += dt;
    const t = c.t;
    if (t >= c.dur) {
      this.cur = null;
      for (const leg of L.legs) leg.kick = 0;
      const n = this.next;
      this.next = null;
      if (n) this.perform(n.name, n.opts);
      return;
    }
    this[c.name](o, c, t, v);
  }

  // ---- postures --------------------------------------------------------------
  // Grazing (seg14, seg03): neck 45-50° below horizontal, bent mostly at its
  // base, face near vertical, muzzle in the grass; the forehand sinks as the
  // trunk tips about the hips, which brings the lips down to the sward. The
  // horse sweeps its head slowly from side to side and bites about 40 times a
  // minute: the muzzle pushes into the grass, the jaw closes and the head
  // jerks up and back to tear (chew); docs/research/motion.md P7. One fore
  // stands ahead of the other; every 4-10 s the trailing fore steps past it
  // and the hinds follow (`grazeStep`). It stops grazing above a walk.
  graze(o, c, t, v) {
    if (v > 1.5 && !this.next) this.cancel();
    const e = envelope(t, 1.3, c.dur, FALL.graze);
    c.e = e;
    o.neck = -2.15 * e;
    o.neckReach = e;
    o.faceW = e;
    o.face = -0.42; // 80° below horizontal
    o.neckYaw = e * (0.25 * Math.sin(t * 0.7 + c.look * 4) + c.look * 0.3);
    // (the lowered neck swung to the side lifts the muzzle: the neck goes a
    // little lower to keep it in the grass)
    o.neck -= 1.5 * e * o.neckYaw * o.neckYaw;
    o.pitch = -0.08 * e;
    [o.px, o.py] = HIP;
    o.ears = 0.25 * e;
    o.speedCap = 0.9;
    o.noCock = true;
    this.grazeStep(o, c, t, v);
  }

  // A step while grazing. The trunk creeps forward; the planted fore's rest
  // spot moves back along it as fast as the trunk goes on, so that fore stays
  // put while the trailing fore steps past it to the mirrored spot. The hinds
  // step once they are left behind (Locomotion's standing logic).
  grazeStep(o, c, t, v) {
    const L = this.loco;
    if (c.sigma === undefined) {
      c.sigma = 0;
      c.nextStep = 0.4; // the first step sets the fores apart
      c.dir = Math.random() < 0.5 ? -1 : 1;
    }
    if (!c.stepping && t >= c.nextStep && t < c.dur - FALL.graze && v < 0.5) {
      c.stepping = true;
      c.stepT = t;
      c.from = L.root.position.clone();
      c.sigma0 = c.sigma;
      if (c.sigma) c.dir = -Math.sign(c.sigma);
      this.steps++;
    }
    if (c.stepping) {
      const dx = L.root.position.x - c.from.x;
      const dz = L.root.position.z - c.from.z;
      const d = Math.max(0, dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw));
      c.sigma = c.sigma0 + c.dir * d;
      if (c.dir * c.sigma >= STAGGER || t - c.stepT > 3 || t >= c.dur - FALL.graze) {
        c.sigma = clamp(c.sigma, -STAGGER, STAGGER);
        c.stepping = false;
        c.nextStep = t + 3 + Math.random() * 5;
      } else o.creep = 0.25;
    }
    o.stagger = c.sigma;
  }

  // Alert (seg10): neck 65-70° up, face about 45° below horizontal, ears
  // pricked, looking off to one side
  alert(o, c, t) {
    const e = envelope(t, 0.35, c.dur, FALL.alert);
    o.neck = 0.42 * e;
    o.faceW = 0.8 * e;
    o.face = 0.19;
    o.neckYaw = c.look * e;
    o.earsFwd = e;
    o.noCock = true;
  }

  // ---- head --------------------------------------------------------------
  // Head toss (seg09 1.67-2.07): up in about 0.1 s, held 0.17 s, down in
  // 0.13 s, with a twist to one side
  toss(o, c, t) {
    const e = envelope(t, 0.1, c.dur, 0.14);
    o.neck = 0.6 * e;
    o.head = 0.7 * e;
    o.neckYaw = c.twist * e;
    o.ears = 0.3 * e;
  }

  // Head shake: the head rolls back and forth about 3.5 times a second
  shake(o, c, t) {
    const e = Math.sin((Math.PI * t) / c.dur) ** 2;
    const s = Math.sin(TAU * 3.5 * t);
    o.headRoll = 0.5 * e * s;
    o.neckYaw = 0.15 * e * Math.sin(TAU * 3.5 * t + 1);
    o.neck = -0.2 * e;
    o.ears = 0.4 * e * Math.abs(s);
  }

  // ---- in the canter -----------------------------------------------------
  // Buck (seg05 4.10-4.60): the head drops, the fores prop, the hinds kick
  // out back and up while both are off the ground (about 0.3 s) and the croup
  // rises 20-25° above the withers about the planted fores; the tail flags.
  // It starts as the trailing hind lifts off; the croup rises once the other
  // hind is off too (about the planted leading fore, in mid-stance), peaks
  // 0.1 s later and is down again before either hind lands. The first hind
  // kicks out with its cannon near horizontal, the second hangs flexed.
  buck(o, c, t) {
    const L = this.loco;
    const e = envelope(t, 0.12, c.dur, 0.25);
    for (const leg of L.legs) {
      if (leg.fore || leg.stance || !leg.kick) continue;
      leg.air = Math.min(1, leg.kick) * sbump(leg.w, 0.4);
      leg.airT.copy(leg.restCoffinLocal);
      if (leg === c.first) {
        leg.airT.x -= 0.75;
        leg.airT.y += 0.25;
        Object.assign(leg.airJ, { bend: -0.1, fetlock: 0.3, coffin: 0.3 });
      } else {
        leg.airT.x -= 0.3;
        leg.airT.y += 0.3;
        Object.assign(leg.airJ, { bend: 0.7, fetlock: -0.5, coffin: -0.3 });
      }
    }
    const pe = c.second ? envelope(t - c.t2, 0.1, 0.3, 0.18) : 0;
    o.pitch = -0.42 * c.amp * pe;
    [o.px, o.py] = SHOULDER;
    // the neck holds against the tipping trunk: poll near withers height
    o.neckHold = 1;
    const down = Math.max(c.pre, smootherstep(t / 0.15)) * smootherstep((c.dur - t) / 0.25);
    o.neck = -0.25 * c.amp * down;
    o.tail = -0.9 * e;
    o.ears = 0.5 * e;
    // the hinds drive the kick, the fores prop
    o.mHind = pe;
    o.mFore = 0.8 * pe;
    o.mBack = 0.6 * pe;
  }

  // Leap (seg09 0.30-0.60, seg08 9.8-10.8): the fores fold high as they
  // leave the ground and the forehand rises about the hips
  leap(o, c, t) {
    const L = this.loco;
    const e = envelope(t, 0.12, c.dur, 0.25);
    let both = 1;
    for (const leg of L.legs) {
      if (!leg.fore) continue;
      const b = leg.stance || !leg.kick ? 0 : sbump(leg.w, 0.4);
      both *= b;
      if (!b) continue;
      leg.air = leg.kick * b;
      leg.airT.copy(leg.restCoffinLocal);
      leg.airT.x += 0.15;
      leg.airT.y += 0.4;
      Object.assign(leg.airJ, { bend: -1.5, fetlock: -0.5, coffin: -0.4 });
    }
    o.pitch = 0.55 * c.amp * both;
    [o.px, o.py] = HIP;
    o.neck = 0.25 * e;
    o.tail = -0.4 * e;
    // the hinds push off, the neck base lifts the folded fores
    o.mHind = e;
    o.mBack = 0.5 * e;
    o.mNeck = 0.6 * both;
  }

  // ---- from a stand --------------------------------------------------------
  // Kick with both hinds: head down and weight onto the fores (0.15 s), hinds
  // out back and up (0.15 s), held 0.1 s, back down (0.3 s). The legs leave
  // the ground before the croup rises and land after it has come down.
  kick(o, c, t) {
    const L = this.loco;
    const pe = envelope(t, 0.15, c.dur, 0.25);
    let k = 0;
    for (const leg of L.legs) {
      if (leg.fore) continue;
      const tl = t - (leg.side > 0 ? 0.03 : 0);
      const ke = smootherstep((tl - 0.12) / 0.18) * smootherstep((0.7 - tl) / 0.3);
      k = Math.max(k, ke);
      leg.air = smootherstep(Math.min(1, ke * 2.5));
      leg.airT.copy(leg.restCoffinLocal);
      leg.airT.x -= 0.75;
      leg.airT.y += 0.5;
      Object.assign(leg.airJ, { bend: -0.1, fetlock: 0.3, coffin: 0.3 });
    }
    o.pitch = -0.3 * c.amp * k;
    [o.px, o.py] = SHOULDER;
    o.neck = -0.45 * pe;
    o.tail = -0.7 * k;
    o.ears = 0.7 * pe;
    o.speedCap = 0;
    o.noCock = true;
    // the hindquarters bunch as the hinds strike out; the fores carry the horse
    o.mHind = k;
    o.mFore = 0.8 * pe;
    o.mBack = 0.6 * k;
  }

  // Half-rear (seg08 9.0-9.8): up over 0.35 s, held, down over 0.35 s, eased
  // at both ends (the footage has a rise of about 0.2 s, a hold of 0.3 s and
  // a descent of 0.25 s); the trunk turns about the hips, which sink a
  // little, and the fores fold and paw the air
  rear(o, c, t) {
    const L = this.loco;
    const e = envelope(t, 0.35, c.dur, 0.35);
    const air = smootherstep(Math.min(1, e * 2.5));
    for (const leg of L.legs) {
      if (!leg.fore) continue;
      const paw = Math.sin(TAU * 2 * t + (leg.side > 0 ? 0 : Math.PI));
      leg.air = air;
      leg.airT.copy(leg.restCoffinLocal);
      leg.airT.x += 0.2 + 0.06 * paw * e;
      leg.airT.y += 0.38 + 0.08 * paw * e;
      Object.assign(leg.airJ, { bend: -1.6, fetlock: -0.6, coffin: -0.5 });
    }
    o.pitch = 0.55 * c.amp * e;
    [o.px, o.py] = HIP;
    o.drop = -0.06 * e;
    o.neck = 0.3 * e;
    o.ears = 0.3 * e;
    o.speedCap = 0;
    o.noCock = true;
    // the hinds and the back lift and hold the forehand
    o.mHind = e;
    o.mBack = e;
    o.mNeck = 0.6 * e;
  }

  // ---- the jaw -------------------------------------------------------------
  // Runs every frame after the action. A cycle is a bite or a chew; grazing,
  // about half the cycles are bites (84 jaw movements and about 40 bites a
  // minute on pasture), none while the horse steps; after a graze it chews
  // on for a few seconds, a little slower. Chewing is rotary: the jaw opens
  // toward the balancing side and grinds back across toward the chewing side
  // as it closes (lateral swing about 1 cm at the lips); the chewing side
  // changes every 10-20 cycles. A bite opens wider, the muzzle pushes into the
  // grass, the jaw snaps shut and the head jerks up and back with a twist.
  chew(dt) {
    const j = this.jaw;
    const o = this.o;
    const c = this.cur;
    const e = c && c.name === 'graze' ? c.e ?? 0 : 0;
    // the jaw starts with a bite once the muzzle is down in the grass
    if (e > 0.85) j.chewLeft = 4 + Math.random() * 4;
    else j.chewLeft -= dt;
    if (!j.on) {
      if (j.chewLeft <= 0) return;
      j.on = true;
      j.u = 0;
      this.newCycle(e, c, true);
    }
    j.u += dt * (e > 0.5 ? 1.4 : 1.15);
    if (j.u >= 1) {
      j.u -= 1;
      if (j.chewLeft <= 0) {
        j.on = false;
        return;
      }
      this.newCycle(e, c);
    }
    const u = j.u;
    if (j.bite) {
      // open over the first 40 %, snap shut, then tear
      const open = u < 0.4 ? smootherstep(u / 0.4) : smootherstep((0.5 - u) / 0.1);
      o.jaw = BITE_OPEN * open;
      o.jawPart = BITE_PART * open;
      o.jawSide = 0;
      const reach = sbump(u / 0.5, 0.8); // down into the grass, deepest as the teeth close
      const tear = sbump((u - 0.45) / 0.45, 0.3); // a quick jerk up and back
      o.neck += e * (0.08 * tear - 0.12 * reach);
      o.head += e * (0.07 * tear - 0.03 * reach);
      o.headRoll += e * 0.06 * tear * j.twist;
      o.neckYaw += e * 0.03 * tear * j.twist;
    } else {
      const s = Math.sin(TAU * u);
      o.jaw = CHEW_OPEN * (0.5 - 0.5 * Math.cos(TAU * u)) ** 1.5;
      o.jawSide = -CHEW_SIDE * s * j.side;
    }
  }

  // Says what the next jaw cycle is, a bite or a chew, and counts it. The
  // chewing side changes here too.
  newCycle(e, c, first = false) {
    const j = this.jaw;
    // bite, chew once or twice, bite again (never more than two chews
    // between bites while the muzzle is down): about 60 % of the cycles
    j.bite = e > 0.85 && !c.stepping && (first || j.run >= 2 || Math.random() < 0.55);
    if (j.bite) {
      j.run = 0;
      this.bites++;
      j.twist = Math.random() < 0.5 ? -1 : 1;
    } else {
      j.run++;
      this.chews++;
    }
    if (--j.sideLeft <= 0) {
      j.side = -j.side;
      j.sideLeft = 10 + Math.floor(Math.random() * 11);
    }
  }
}
