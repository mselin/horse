// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The lower jaw, as a deformation of the head's skin.
//
// What it is for. The rig has no jaw bone: the coat shader turns the skin
// below the mouth line about the temporomandibular joint (TMJ), in rest space
// before skinning, the way the nostrils flare (coat.js). The chin whiskers
// follow by the weight of their roots (FacialHairs.js). Actions.js drives it:
// o.jaw opens the jaw, o.jawSide swings it sideways (chewing is rotary).
//
// How it is loaded. coat.js and FacialHairs.js put JAW_GLSL into their vertex
// shaders and move each vertex by its jawMove. Both read the same uniform uJaw
// (open, side, part; rad), which main.js sets each frame from the action's
// o.jaw, o.jawSide and o.jawPart; preview.js can hold it with
// ?jaw=open,side,part. FacialHairs.js also calls jawWeights here, once for
// each whisker, and stores the weights of the root with the hair.
//
// The idea. Head frame (rig.js): a from the poll toward the muzzle, b ventral,
// z lateral. A point's place in that frame gives it two weights: turn, how
// much of the jaw's turn it follows, and lag, how much of the lips' parting it
// gives up. The lips stay together while the horse chews: the upper lip near
// the mouth line turns with the lower jaw and stretches over SEAL above it.
// At a bite they part (o.jawPart) in front of the corner of the mouth only,
// so the corner never tears open. The sculpt's mouth slit (anatomy.js) runs
// right across the mouth; where the lips part, the lower lip's inner face
// stays up near the midline, or one could see through it. The weights and the
// move stand here twice, in JavaScript and in GLSL, written from the same
// constants.
//
// What it leaves out. The turn is the small-angle one: a point moves at right
// angles to its arm from the TMJ, by the arm times the angle. The widest
// opening Actions.js asks for is 0.05 rad (BITE_OPEN). The normals are not
// turned (coat.js). Why a shader jaw and not a jaw bone, and the chewing
// rates, are in docs/research/motion.md, "P7. Grazing posture and chewing".

import { HEAD } from './rig.js';

// The landmarks, in the head frame (a, b; metres).
// TMJ: behind the eye, about level with its lower rim
const TMJ = [0.085, 0.04];
// corner of the mouth: where the slit ends (measured on the baked mesh)
const CORNER = [0.456, 0.1114];
// the mouth line (anatomy.js `mouth`): b = 0.106 - 0.1 (a - 0.51)
const LINE = [0.106, 0.51, -0.1];
// the back edge of the mandible (ramus): skin behind it stays. A line
// through p with the unit normal n pointing forward; the skin starts to
// follow over w (m) to either side of it
const RAMUS = { p: [0.07, 0.04], n: [0.9594, -0.2822], w: 0.0125 };

// the upper lip follows the lower one over this height above the line (m)
const SEAL = 0.025;
// the slit's faces lie within this distance of the line (m)
const GAP = 0.004;

// GLSL's smoothstep, so that jawWeights here reads like its twin in JAW_GLSL
const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// the weights of a rest-space point: [turn, lag]. turn: how much of the
// jaw's turn it follows, 0-1 (the upper lip near the line too); lag: how much
// of the parting it gives up (the upper lip, the lower lip's inner face at
// the midline), forward of the corner only
export function jawWeights(x, y, z) {
  const qx = x - HEAD.joint[0];
  const qy = y - HEAD.joint[1];
  const a = qx * HEAD.u[0] + qy * HEAD.u[1];
  const b = qx * HEAD.v[0] + qy * HEAD.v[1];
  const bl = lineB(a);
  // turn rises from 0 to 1 across the band lo..hi in b. In front of the
  // corner the band lies above the line, from GAP + SEAL to GAP: the slit's
  // upper face turns with the jaw and the upper lip stretches. Behind the
  // corner (by c, m) the band widens to both sides of the line, to at most
  // 45 mm above and 40 mm below it: there is no slit there, and the skin of
  // the cheek takes up the turn.
  const c = Math.max(0, CORNER[0] - a);
  const lo = Math.max(bl - 0.045, bl - GAP - SEAL - 0.1 * c);
  const hi = Math.min(bl + 0.04, bl - GAP + 0.45 * c);
  // nothing moves behind the ramus (s: distance in front of its edge), nor
  // further than 0.21 to 0.26 m ventral of the face line
  const s = (a - RAMUS.p[0]) * RAMUS.n[0] + (b - RAMUS.p[1]) * RAMUS.n[1];
  const cut = smoothstep(-RAMUS.w, RAMUS.w, s) * (1 - smoothstep(0.21, 0.26, b));
  const turn = smoothstep(lo, hi, b) * cut;
  // lip is 1 on the lower lip, which keeps its whole turn when the lips part.
  // It falls to 0 above the line, and on the slit's lower face at the midline
  // (|z| under 12 to 32 mm, less than 6 to 14 mm below the line). The parting
  // starts 5 mm in front of the corner and is whole 50 mm in front of it.
  const lip = smoothstep(bl - 0.0015, bl + 0.0015, b) * cut * (1 - (1 - smoothstep(0.012, 0.032, Math.abs(z))) * (1 - smoothstep(0.006, 0.014, b - bl)));
  const lag = Math.max(0, turn - lip) * smoothstep(CORNER[0] + 0.005, CORNER[0] + 0.05, a);
  return [turn, lag];
}

// rest-space displacement of a point with weights w: open (rad) turns the
// chin down about the TMJ, side (rad) swings it toward +z, part (rad, at most
// open) is how far the lips part
export function jawMove(x, y, z, open, side, part, w) {
  const qx = x - HEAD.joint[0];
  const qy = y - HEAD.joint[1];
  const a = qx * HEAD.u[0] + qy * HEAD.u[1] - TMJ[0];
  const b = qx * HEAD.v[0] + qy * HEAD.v[1] - TMJ[1];
  // (a, b, z) is the arm from the TMJ. o is the point's own opening and sd its
  // own swing (rad); each moves it at right angles to the arm
  const o = w[0] * open - w[1] * part;
  const sd = w[0] * side;
  const da = -o * b - sd * z;
  const db = o * a;
  return [da * HEAD.u[0] + db * HEAD.v[0], da * HEAD.u[1] + db * HEAD.v[1], sd * a];
}

// The mouth line's b at a. In front of the corner of the mouth it is the line
// of the sculpt's slit. Behind the corner there is no slit: the line runs
// straight on to the TMJ, and the skin hinges along it.
function lineB(a) {
  return a < CORNER[0]
    ? TMJ[1] + ((CORNER[1] - TMJ[1]) * (a - TMJ[0])) / (CORNER[0] - TMJ[0])
    : LINE[0] + LINE[2] * (a - LINE[1]);
}

// a constant as a GLSL float literal: five decimals, so it always has a point
const f = (x) => x.toFixed(5);

// jawWeights and jawMove again for a vertex shader, with the constants above
// written in as literals. The shader that takes it declares uniform vec3 uJaw
// (open, side, part; rad) and vec3 uHeadJ, uHeadU, uHeadV (the head frame:
// rig.js HEAD.joint, u and v).
export const JAW_GLSL = /* glsl */ `
vec2 jawWeights(vec3 p) {
  vec3 q = p - uHeadJ;
  float a = dot(q, uHeadU), b = dot(q, uHeadV);
  float bl = a < ${f(CORNER[0])}
    ? ${f(TMJ[1])} + ${f((CORNER[1] - TMJ[1]) / (CORNER[0] - TMJ[0]))} * (a - ${f(TMJ[0])})
    : ${f(LINE[0])} + ${f(LINE[2])} * (a - ${f(LINE[1])});
  float c = max(0.0, ${f(CORNER[0])} - a);
  float lo = max(bl - 0.045, bl - ${f(GAP + SEAL)} - 0.1 * c);
  float hi = min(bl + 0.04, bl - ${f(GAP)} + 0.45 * c);
  float s = (a - ${f(RAMUS.p[0])}) * ${f(RAMUS.n[0])} + (b - ${f(RAMUS.p[1])}) * ${f(RAMUS.n[1])};
  float cut = smoothstep(${f(-RAMUS.w)}, ${f(RAMUS.w)}, s) * (1.0 - smoothstep(0.21, 0.26, b));
  float turn = smoothstep(lo, hi, b) * cut;
  float lip = smoothstep(bl - 0.0015, bl + 0.0015, b) * cut * (1.0 - (1.0 - smoothstep(0.012, 0.032, abs(p.z))) * (1.0 - smoothstep(0.006, 0.014, b - bl)));
  return vec2(turn, max(0.0, turn - lip) * smoothstep(${f(CORNER[0] + 0.005)}, ${f(CORNER[0] + 0.05)}, a));
}
vec3 jawMove(vec3 p, vec2 w) {
  vec3 q = p - uHeadJ;
  float a = dot(q, uHeadU) - ${f(TMJ[0])}, b = dot(q, uHeadV) - ${f(TMJ[1])};
  float o = w.x * uJaw.x - w.y * uJaw.z, s = w.x * uJaw.y;
  return (-o * b - s * p.z) * uHeadU + o * a * uHeadV + vec3(0.0, 0.0, s * a);
}
`;
