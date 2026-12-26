// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The four gaits as tables of numbers: walk, trot, canter and gallop.
//
// What it is for. Footfall timing (touchdown phase of each limb as a
// fraction of the stride), duty factors and stride frequencies follow the
// equine locomotion literature summarised in docs/RESOURCES.md:
//   walk   – 4-beat lateral sequence LH, LF, RH, RF; duty ~0.6; 0.8–1.1 strides/s
//   trot   – 2-beat diagonal (LH+RF, RH+LF), small hind-first advanced placement;
//            duty ~0.35–0.45; 1.5–2.0 strides/s; aerial phase
//   canter – 3-beat (right lead: LH, then RH+LF, then RF) + suspension
//            (footfall offsets, duty ~0.46 and a short suspension ~0.15 at a
//            working canter measured frame by frame from documentary footage
//            of brumbies, see docs/VIDEO-REFERENCE.md)
//   gallop – 4-beat transverse (right lead: LH, RH, LF, RF) + one aerial phase;
//            hind duty ~0.2–0.3; ~2.1–2.4 strides/s; stride 6–7 m at race pace
// The other values of a gait say how far each joint folds and how the trunk,
// the neck and the tail move with the stride.
//
// How it is loaded. Locomotion.js imports the tables, the gait order, the
// thresholds and blendGait: it is the only reader of a gait's values on the
// page. main.js and tools/freeform-check.mjs import GAIT_SPEEDS. preview.js
// imports GAITS and writes into it: `preview.html?gait=canter&gp=nod:0.3`
// overrides a number of that gait for tuning.
//
// The idea. A gait is data. Locomotion.js runs the same code for all four
// gaits and reads what differs between them from these tables, so a change
// of gait is a blend of two tables (blendGait) while each leg retimes
// itself. A value that changes across a gait's speed range has a second key
// ending in `Fast`: the plain key holds at the slow end of `speed` and the
// `Fast` key at the fast end. Duty factors fall with speed in this way, from
// `duty` to `dutyFast`. The canter and the gallop are written for the right
// lead, and only they have `rockPeak` and `nodPeak`: Locomotion.js takes a
// gait with a `rockPeak` as one that has a lead, and swaps the sides for the
// left lead.
//
// What it leaves out. Nothing here moves a bone: what a value does is in
// Locomotion.js. The left lead has no table of its own. The gallop's
// footfall times are not from footage: at 11 frames a stride the contacts
// cannot be read (docs/VIDEO-REFERENCE.md, "Not yet measured").
//
// Units. Angles in radians, lengths in metres, speeds in m/s, phases and
// duty factors in fractions of a stride. "Flex" amplitudes are for the
// swing phase; "ext" for the stance phase (fetlock hyper-extension under
// load).
//
// The parts in order: the leg names, the four tables, the gait order with
// the speeds and thresholds that go with it, then blendGait and the lists
// of keys it blends.

// The legs by name, in the order Locomotion.js builds and indexes them: left
// fore, right fore, left hind, right hind.
export const LEGS = ['LF', 'RF', 'LH', 'RH'];

// One table a gait. What Locomotion.js does with each key:
//   speed         the gait's speed range, [slow end, fast end]
//   freq          strides a second at a speed
//   duty          share of the stride a hoof is down: fore (F), hind (H)
//   phase         touchdown of each leg, counted from the left hind's: at
//                 the canter and the gallop that is the trailing hind
//   swingH        how high the hoof lifts in swing
//   carpusFlex, fetlockFlex, hockFlex, coffinFlex
//                 how far the joint folds in swing
//   fetlockExt    how far the fetlock sinks at mid-stance
//   breakover     how far the heel has risen about the toe at lift-off
//   scap          how far the shoulder blade swings with the hoof's reach
//   bob, roll     trunk bounce and roll for the load on the legs
//   pitch         trunk pitch: for the load at walk and trot, the size of
//                 the stride's rocking at canter and gallop
//   nod, neckCarriage
//                 the neck's swing in the stride, and how much lower (-) or
//                 higher it is carried at speed
//   lumbar        flexion and extension of the loins
//   bodyDrop      how far the trunk settles once the horse moves
//   tailLift      how much higher the tail is carried at speed
//   surge, surgeHarm
//                 the share by which the forward speed swells and ebbs, and
//                 how many times a stride: twice at walk and trot, once at
//                 canter and gallop
//   stanceShift   how far forward (+) of the standing hoof a stance is
//                 centred
// The rest have their comment in the first table that gives them a value
// other than zero.
export const GAITS = {
  walk: {
    speed: [0.6, 2.1],
    freq: (v) => 0.72 + 0.12 * v, // ~0.94 Hz at 1.8 m/s (the brumbies in the footage, smaller, walk at 1.0)
    duty: { F: 0.6, H: 0.6 },
    dutyFast: { F: 0.6, H: 0.6 },
    phase: { LH: 0.0, LF: 0.25, RH: 0.5, RF: 0.75 },
    swingH: { F: 0.1, H: 0.085 },
    carpusFlex: 0.85,
    fetlockFlex: 0.55,
    fetlockExt: 0.12,
    hockFlex: 0.55,
    coffinFlex: 0.35,
    breakover: 0.35,
    scap: 0.22,
    bob: 0.022,
    pitch: 0.012,
    roll: 0.02,
    // tuned by eye, here and at the trot: the references give no amplitude
    // (docs/MOTION-NOTES.md, "Head and neck")
    nod: 0.05,
    neckCarriage: 0.0,
    lumbar: 0.035,
    // stride-locked girdle yaw and roll (rad, per unit of hindW/foreW in
    // Locomotion): Faber et al. 2000 walk, lateral bending up to 5.6 deg,
    // axial rotation 4 deg at T6 rising to 13 deg at the pelvis (ranges).
    // The sign of each says which way the girdle turns and which side
    // drops: the signs are reasoned, not sourced (docs/MOTION-NOTES.md,
    // "Trunk and back").
    spineYawF: 0.05,
    spineYawH: 0.05,
    spineRollF: 0.06,
    spineRollH: 0.12,
    // muscle bulge at full activation, relative to uBulge (muscles.js)
    muscleGain: 0.4,
    bodyDrop: 0.035,
    tailLift: 0.0,
    surge: 0.03,
    surgeHarm: 2,
    hindLag: 0,
    rockPivot: 0,
    headOpen: 0,
    leadReach: 0,
    stanceShift: { F: -0.08, H: 0.26 },
  },
  trot: {
    speed: [2.6, 5.2],
    freq: (v) => 1.3 + 0.07 * v, // ~1.55 Hz at 3.8 m/s
    duty: { F: 0.45, H: 0.44 },
    dutyFast: { F: 0.38, H: 0.37 },
    phase: { LH: 0.0, RF: 0.015, RH: 0.5, LF: 0.515 },
    swingH: { F: 0.22, H: 0.17 },
    carpusFlex: 1.2,
    fetlockFlex: 0.85,
    fetlockExt: 0.3,
    hockFlex: 0.85,
    coffinFlex: 0.5,
    breakover: 0.5,
    scap: 0.26,
    bob: 0.018,
    pitch: 0.01,
    roll: 0.012,
    nod: 0.02,
    neckCarriage: 0.05,
    lumbar: 0.024,
    // Faber et al. 2001 trot: lateral bending 1.9-3.6 deg, axial rotation
    // 4.6-5.8 deg, flexion-extension 2.8-4.9 deg (ranges)
    spineYawF: 0.025,
    spineYawH: 0.03,
    spineRollF: 0.03,
    spineRollH: 0.045,
    muscleGain: 0.7,
    bodyDrop: 0.06,
    tailLift: 0.25,
    surge: 0.025,
    surgeHarm: 2,
    hindLag: 0,
    rockPivot: 0,
    headOpen: 0,
    leadReach: 0,
    stanceShift: { F: -0.06, H: 0.2 },
  },
  canter: {
    speed: [4.2, 8.5],
    freq: (v) => 1.55 + 0.035 * v, // ~1.75 Hz at a working canter
    duty: { F: 0.46, H: 0.45 },
    dutyFast: { F: 0.34, H: 0.35 },
    phase: { LH: 0.0, RH: 0.13, LF: 0.17, RF: 0.38 },
    swingH: { F: 0.26, H: 0.22 },
    carpusFlex: 1.55,
    fetlockFlex: 1.15,
    fetlockExt: 0.5,
    hockFlex: 0.95,
    coffinFlex: 0.55,
    breakover: 0.55,
    scap: 0.3,
    bob: 0.035,
    pitch: 0.12,
    roll: 0.02,
    nod: 0.4,
    neckCarriage: -0.5,
    lumbar: 0.09,
    // the hinds land close together at canter and gallop, so their
    // difference is small and these gains are larger: Faber et al. 2001
    // canter, lateral bending 5.2 deg and axial rotation 7.8 deg (ranges)
    spineYawF: 0.07,
    spineYawH: 0.11,
    spineRollF: 0.06,
    spineRollH: 0.18,
    muscleGain: 1.0,
    bodyDrop: 0.07,
    tailLift: 0.58,
    surge: 0.05,
    surgeHarm: 1,
    // stride phases (from the trailing hind's touchdown) where the rocking
    // pitch and the neck swing are aimed; the springs add ~0.1 of lag, so the
    // forehand peaks at ~0.7 and the head is lowest against the neck at
    // ~0.7, as measured. The neck swings down as the forehand rises, so the
    // head stays steadier in space than the withers.
    rockPeak: 0.6,
    nodPeak: 0.52,
    // The trunk rocks about a point 0.34 m behind its centre, over the loins:
    // in the footage the croup moves about a third as much as the withers, in
    // opposite phase. Pitch ±7-8 deg, near the published canter range.
    rockPivot: 0.34,
    // Share of the hind swing spent following through behind after lift-off:
    // the footage shows the hinds still extended behind the buttock half way
    // through their swing, then folding forward fast.
    hindLag: 0.38,
    // the neck is carried low and the face opens (nose out), as at liberty
    // in the footage
    headOpen: 0.25,
    // the leading fore and hind land this much further forward, the trailing
    // pair further back (Back et al. 1997: more protraction in the leading
    // limbs, more retraction in the trailing ones)
    leadReach: 0.05,
    stanceShift: { F: 0.07, H: 0.1 },
  },
  gallop: {
    speed: [9.0, 17.0],
    freq: (v) => 1.85 + 0.03 * v, // ~2.25 Hz at 13 m/s
    duty: { F: 0.3, H: 0.3 },
    dutyFast: { F: 0.23, H: 0.24 },
    phase: { LH: 0.0, RH: 0.12, LF: 0.33, RF: 0.46 },
    // The footfalls spread as the stance shortens, so the suspension stays
    // about 0.12 s long (Witte et al. 2006, from a search summary) instead of
    // growing with speed, and each stance still begins as the one before it
    // ends: the footfall table runs from `phase` to this one by `sv`.
    phaseFast: { LH: 0.0, RH: 0.16, LF: 0.335, RF: 0.52 },
    swingH: { F: 0.32, H: 0.18 },
    carpusFlex: 1.75,
    fetlockFlex: 1.4,
    // In stance the fetlock sinks until the pastern is nearly flat: a dorsal
    // fetlock angle of about 97-106 deg at the gallop (Butcher & Ashley-Ross
    // 2002), deeper the faster. From the rest pastern, 59 deg from horizontal,
    // these give 111 deg at 10 m/s and 101 deg at 16 m/s, the fore pastern
    // 23 and 9 deg from horizontal at mid-stance.
    fetlockExt: 0.65,
    fetlockExtFast: 0.9,
    hockFlex: 1.0,
    coffinFlex: 0.6,
    breakover: 0.6,
    scap: 0.36,
    bob: 0.05,
    // The trunk rocks more the faster the gallop: ±6-7 deg at 10 m/s to
    // ±9-10 deg at 16 m/s (Wilson/Witte, from a search summary), so the pitch
    // runs from `pitch` at the slow end of the speed range to `pitchFast`.
    pitch: 0.095,
    pitchFast: 0.165,
    roll: 0.015,
    nod: 0.5,
    nodFast: 0.7,
    neckCarriage: -0.62,
    lumbar: 0.13,
    spineYawF: 0.06,
    spineYawH: 0.08,
    spineRollF: 0.05,
    spineRollH: 0.12,
    muscleGain: 1.2,
    bodyDrop: 0.12,
    tailLift: 0.6,
    surge: 0.045,
    surgeHarm: 1,
    // measured from a side-on gallop (real time, 2.27 strides/s): forehand
    // highest and head lowest at ~0.8 of the stride. The neck swings down as
    // the forehand rises, about as far as at the canter: the head then swings
    // against the withers by 13% of body length, as in the footage. (At nod
    // 0.2 the trunk's pitch lifted the head as far as the neck lowered it,
    // and the head swung only 4%.) The pitch grows with speed, and so must
    // the neck's swing (`nodFast`), or the head swings less the faster the
    // gallop: ±19-20 cm against the base of the neck across the range.
    rockPeak: 0.58,
    nodPeak: 0.6,
    rockPivot: 0,
    hindLag: 0.3,
    headOpen: 0,
    leadReach: 0.04,
    stanceShift: { F: 0.1, H: 0.18 },
  },
};

// Slowest to fastest. Automatic gait selection in Locomotion.js steps one
// place along this list when the speed crosses a threshold.
export const GAIT_ORDER = ['walk', 'trot', 'canter', 'gallop'];

// The speeds (m/s) the controls (and the demo tour and freeform) ask for:
// standing, walk, trot, canter, gallop. 5.0 m/s is a working canter
// (docs/VIDEO-REFERENCE.md, "What changed in the animation").
export const GAIT_SPEEDS = [0, 1.8, 3.8, 5.0, 13.5];

// Speed thresholds (m/s) for automatic gait selection, with hysteresis: a
// gait gives way to the next faster one above its GAIT_UP and to the next
// slower one below its GAIT_DOWN. Walk and trot change either side of
// 2.1 m/s, a Froude number of 0.35 for the rig's 1.27 m hip (Griffin et al.
// 2004, from a search summary: docs/research/motion.md, "Current state, with
// evidence"). The thresholds either side of the canter go with its speed
// range (docs/VIDEO-REFERENCE.md, "What changed in the animation").
export const GAIT_UP = { walk: 2.3, trot: 4.8, canter: 9.0 };
export const GAIT_DOWN = { trot: 1.9, canter: 4.3, gallop: 8.0 };

// Parameters that change across a gait's speed range: from the key's value at
// the slow end to this one at the fast end. A gait without one keeps its value.
const FAST_KEYS = { pitchFast: 'pitch', nodFast: 'nod', fetlockExtFast: 'fetlockExt' };

// The plain numbers, which blendGait blends one by one. `speed`, `freq`,
// `phaseFast`, `rockPeak` and `nodPeak` are not blended: Locomotion.js reads
// them from the gait it is changing to.
const NUMERIC_KEYS = [
  'carpusFlex', 'fetlockFlex', 'fetlockExt', 'hockFlex', 'coffinFlex', 'breakover', 'scap',
  'bob', 'pitch', 'roll', 'nod', 'neckCarriage', 'lumbar', 'bodyDrop', 'tailLift', 'surge', 'surgeHarm',
  'hindLag', 'rockPivot', 'headOpen', 'leadReach', 'spineYawF', 'spineYawH', 'spineRollF', 'spineRollH',
  'muscleGain',
];

// Blend two gait parameter sets (phases blend along the shortest circular path).
// A change of gait must not jump: Locomotion.js blends from the set it had
// (`a`) to the new gait's table (`b`) as `t` runs from 0 to 1. The result
// is written into `out` and returned, so the caller can keep one object.
export function blendGait(a, b, t, out = {}) {
  for (const k of NUMERIC_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  for (const [k, slow] of Object.entries(FAST_KEYS)) out[k] = lerp(a[k] ?? a[slow], b[k] ?? b[slow], t);
  out.duty = { F: lerp(a.duty.F, b.duty.F, t), H: lerp(a.duty.H, b.duty.H, t) };
  out.dutyFast = { F: lerp(a.dutyFast.F, b.dutyFast.F, t), H: lerp(a.dutyFast.H, b.dutyFast.H, t) };
  out.swingH = { F: lerp(a.swingH.F, b.swingH.F, t), H: lerp(a.swingH.H, b.swingH.H, t) };
  out.stanceShift = { F: lerp(a.stanceShift.F, b.stanceShift.F, t), H: lerp(a.stanceShift.H, b.stanceShift.H, t) };
  out.phase = {};
  for (const l of LEGS) {
    let d = b.phase[l] - a.phase[l];
    d -= Math.round(d);
    out.phase[l] = (((a.phase[l] + d * t) % 1) + 1) % 1;
  }
  return out;
}

// Stands below its only user: blendGait runs after the module has loaded.
const lerp = (a, b, t) => a + (b - a) * t;
