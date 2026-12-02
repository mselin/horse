// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// One-off behaviours laid over the gaits: grazing, an alert stance, a head
// toss and a head shake, a buck and a leap in the canter, a kick with both
// hinds and a half-rear from a stand. Timings and shapes are from the
// "Play" footage in docs/VIDEO-REFERENCE.md.
//
// Each frame `update` fills `o`, a set of offsets Locomotion adds to the
// neck, head, trunk, tail and ears, and sets three things on each leg:
//   leg.air   0-1, how far the leg's IK target moves from the gait's target
//             to leg.airT (in the leg's parent bone frame: thorax or pelvis)
//   leg.airJ  the carpus / hock, fetlock and coffin angles it blends toward
//   leg.kick  a swing-phase kick latched at lift-off (buck, leap), cleared
//             at touchdown
// Trunk pitch is a rotation about a pivot (o.px, o.py, relative to the body
// bone): about the fore shoulders for a buck or kick, so the planted fores
// keep their pose, about the hips for a rear or leap.

import * as THREE from 'three';
import { FORE, HIND, SPINE } from './rig.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smootherstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const sbump = (w, peak) => (w <= 0 || w >= 1 ? 0 : w < peak ? smootherstep(w / peak) : smootherstep((1 - w) / (1 - peak)));
// rises over `rise` s from 0, ends at `end` s after falling for `fall` s
const envelope = (t, rise, end, fall) => smootherstep(t / rise) * smootherstep((end - t) / fall);
const TAU = Math.PI * 2;

const SHOULDER = [FORE.shoulder[0] - SPINE.body[0], FORE.shoulder[1] - SPINE.body[1]];
const HIP = [HIND.hip[0] - SPINE.body[0], HIND.hip[1] - SPINE.body[1]];
// how the neck bends when it reaches for the ground: mostly at its base, so
// it lowers as a fairly straight line (the gaits bend it further up)
export const NECK_REACH = [0.5, 0.22, 0.12, 0.08, 0.08];

export const ACTION_NAMES = ['graze', 'alert', 'toss', 'shake', 'buck', 'kick', 'rear', 'leap'];
// postures last a while and give way to any other action (they fade out
// over FALL seconds first); the rest run to the end
const POSTURES = new Set(['graze', 'alert']);
const FALL = { graze: 1.0, alert: 0.8 };
// actions that need the horse standing still (it halts first)
const FROM_STAND = new Set(['kick', 'rear']);
// actions that need the canter or gallop (they wait for a hind or fore to lift off)
const IN_STRIDE = new Set(['buck', 'leap']);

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
  // effort (0-1, both sides) that swells the muscles (muscles.js), on top of
  // the gait's: hindquarters, forehand, back and neck base
  mHind: 0,
  mFore: 0,
  mBack: 0,
  mNeck: 0,
};

export class Actions {
  constructor(loco) {
    this.loco = loco;
    this.cur = null;
    this.next = null; // asked for while a posture fades out
    this.o = { ...ZERO };
    this.count = Object.fromEntries(ACTION_NAMES.map((n) => [n, 0]));
    for (const leg of loco.legs) {
      leg.air = 0;
      leg.airT = new THREE.Vector3();
      leg.airJ = { bend: 0, fetlock: 0, coffin: 0 }; // bend: carpus (fore) or hock (hind)
      leg.kick = 0;
    }
  }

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

  update(dt, v) {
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
  // base, face near vertical, muzzle in the grass; the forehand sinks a
  // little as the trunk tips about the hips. The horse tears at the grass in
  // small jerks and sweeps its head slowly from side to side; it walks on
  // slowly between bites (Freeform) and stops grazing above a walk.
  graze(o, c, t, v) {
    if (v > 1.5 && !this.next) this.cancel();
    const e = envelope(t, 1.3, c.dur, FALL.graze);
    o.neck = -2.1 * e;
    o.neckReach = e;
    o.faceW = e;
    o.face = -0.42; // 80° below horizontal
    o.head = e * 0.05 * Math.max(0, Math.sin(t * 6.5)) ** 2;
    o.neckYaw = e * (0.25 * Math.sin(t * 0.7 + c.look * 4) + c.look * 0.3);
    o.pitch = -0.05 * e;
    [o.px, o.py] = HIP;
    o.ears = 0.25 * e;
    o.speedCap = 0.9;
    o.noCock = true;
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

  // Half-rear (seg08 9.0-9.8): up in about 0.35 s, held, down in 0.35 s;
  // the trunk turns about the hips, which sink a little, and the fores fold
  // and paw the air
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
}
