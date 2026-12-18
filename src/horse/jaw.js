// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The lower jaw. The rig has no jaw bone: the coat shader turns the skin
// below the mouth line about the temporomandibular joint (TMJ), in rest space
// before skinning, the way the nostrils flare (coat.js). The chin whiskers
// follow by the weight of their roots (FacialHairs.js). Actions.js drives it:
// o.jaw opens the jaw, o.jawSide swings it sideways (chewing is rotary).
//
// Head frame (rig.js): a from the poll toward the muzzle, b ventral, z
// lateral. In front of the corner of the mouth the lips are separate surfaces
// (the sculpt's mouth slit, anatomy.js, a 5 mm gap in the mesh), so a narrow
// band along the mouth line parts them; behind the corner the band widens and
// the cheek shears smoothly down to the joint. The lower lip's inner face
// holds near the midline: the slit runs right across the mouth, and without
// that one could see through it.

import { HEAD } from './rig.js';

// TMJ: behind the eye, about level with its lower rim
const TMJ = [0.085, 0.04];
// corner of the mouth: where the slit ends (measured on the baked mesh)
const CORNER = [0.456, 0.1114];
// the mouth line (anatomy.js `mouth`): b = 0.106 - 0.1 (a - 0.51)
const LINE = [0.106, 0.51, -0.1];
// the back edge of the mandible (ramus): skin behind it stays
const RAMUS = { p: [0.07, 0.04], n: [0.9594, -0.2822], w: 0.0125 };

const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function lineB(a) {
  return a < CORNER[0]
    ? TMJ[1] + ((CORNER[1] - TMJ[1]) * (a - TMJ[0])) / (CORNER[0] - TMJ[0])
    : LINE[0] + LINE[2] * (a - LINE[1]);
}

// how far the rest-space point (x, y, z) moves with the lower jaw, 0-1
export function jawWeight(x, y, z) {
  const qx = x - HEAD.joint[0];
  const qy = y - HEAD.joint[1];
  const a = qx * HEAD.u[0] + qy * HEAD.u[1];
  const b = qx * HEAD.v[0] + qy * HEAD.v[1];
  const bl = lineB(a);
  const hw = Math.min(0.04, 0.0015 + Math.max(0, CORNER[0] - a) * 0.25);
  let w = smoothstep(bl - hw, bl + hw, b);
  const s = (a - RAMUS.p[0]) * RAMUS.n[0] + (b - RAMUS.p[1]) * RAMUS.n[1];
  w *= smoothstep(-RAMUS.w, RAMUS.w, s) * (1 - smoothstep(0.21, 0.26, b));
  if (a > CORNER[0] - 0.01) w *= 1 - (1 - smoothstep(0.012, 0.032, Math.abs(z))) * (1 - smoothstep(0.006, 0.014, b - bl));
  return w;
}

// rest-space displacement of a point fully on the jaw: open (rad) turns the
// chin down about the TMJ, side (rad) swings it toward +z
export function jawMove(x, y, z, open, side) {
  const qx = x - HEAD.joint[0];
  const qy = y - HEAD.joint[1];
  const a = qx * HEAD.u[0] + qy * HEAD.u[1] - TMJ[0];
  const b = qx * HEAD.v[0] + qy * HEAD.v[1] - TMJ[1];
  const da = -open * b - side * z;
  const db = open * a;
  return [da * HEAD.u[0] + db * HEAD.v[0], da * HEAD.u[1] + db * HEAD.v[1], side * a];
}

const f = (x) => x.toFixed(5);

// GLSL: needs uniform vec2 uJaw (open, side) and vec3 uHeadJ, uHeadU, uHeadV
export const JAW_GLSL = /* glsl */ `
vec3 jawMove(vec3 p) {
  vec3 q = p - uHeadJ;
  float a = dot(q, uHeadU) - ${f(TMJ[0])}, b = dot(q, uHeadV) - ${f(TMJ[1])};
  return (-uJaw.x * b - uJaw.y * p.z) * uHeadU + uJaw.x * a * uHeadV + vec3(0.0, 0.0, uJaw.y * a);
}
float jawWeight(vec3 p) {
  vec3 q = p - uHeadJ;
  float a = dot(q, uHeadU), b = dot(q, uHeadV);
  float bl = a < ${f(CORNER[0])}
    ? ${f(TMJ[1])} + ${f((CORNER[1] - TMJ[1]) / (CORNER[0] - TMJ[0]))} * (a - ${f(TMJ[0])})
    : ${f(LINE[0])} + ${f(LINE[2])} * (a - ${f(LINE[1])});
  float hw = min(0.04, 0.0015 + max(0.0, ${f(CORNER[0])} - a) * 0.25);
  float w = smoothstep(bl - hw, bl + hw, b);
  float s = (a - ${f(RAMUS.p[0])}) * ${f(RAMUS.n[0])} + (b - ${f(RAMUS.p[1])}) * ${f(RAMUS.n[1])};
  w *= smoothstep(${f(-RAMUS.w)}, ${f(RAMUS.w)}, s) * (1.0 - smoothstep(0.21, 0.26, b));
  if (a > ${f(CORNER[0] - 0.01)}) w *= 1.0 - (1.0 - smoothstep(0.012, 0.032, abs(p.z))) * (1.0 - smoothstep(0.006, 0.014, b - bl));
  return w;
}
`;
