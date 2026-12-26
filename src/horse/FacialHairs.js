// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Eyelashes, muzzle whiskers (vibrissae), tactile hairs over the eyes and the
// pale hair in the ears: thin line strands rooted on the actual skin.
//
// What it is for. The few hairs of the head that stand off the skin, each
// drawn as its own line: 56 upper and 18 lower lashes an eye, 7 tactile hairs
// above each eye, up to 110 whiskers on the lips, chin and nostrils, and up
// to 90 hairs in each ear. They are lit like hair (Kajiya-Kay, by the scene's
// lights and shadows) and drawn as 1-pixel lines whose alpha is the share of
// the pixel a hair of that width covers, so they thin out with distance,
// taper toward the tip, and run from a dark root to a paler tip.
//
// How it is loaded. main.js and preview.js call addFacialHairs(horse) once the
// horse is made, and call update(camera) on what it returns every frame.
// preview.js leaves the hairs out with ?nohair. The function reads the
// horse's bones, its geometry (rest positions, normals, baked occlusion, bone
// weights), the coat's uniforms and, when the horse has them, the eyes.
//
// The idea. A hair is a short chain of line segments that starts along one
// direction and bends a little toward another at every segment (hairLine).
// Roots and directions are worked out in the rest pose, in world space and
// metres. Lashes follow the lid margins of rig.js. Whiskers and ear hair take
// their roots from skin vertices drawn at random and kept a least distance
// apart. The hairs are gathered into buckets, one per draw, and each bucket
// becomes a LineSegments under the bone, or the lid pivot, that carries it
// (make). The material is three's standard one with the direct light swapped
// for a strand term (strandMaterial and the shader text below it). A chin
// whisker also carries the jaw weights of its root, so it turns with the
// lower jaw (jaw.js).
//
// What it leaves out. The hairs do not sway or bend: each is rigid on its
// parent. They cast no shadow and write no depth. There is no distance fade:
// a hair thins with its coverage, and update stops the draws once the
// thickest covers under 3 % of a pixel. docs/research/look.md, "5. Facial
// hairs as lit, tapered, coverage-faded strands", has the root widths and
// the reasoning.

import * as THREE from 'three';
import { EAR, EYE, EYE_LID, HEAD, eyeFrame, eyePoint, headPt } from './rig.js';
import { JAW_GLSL, jawWeights } from './jaw.js';

// Builds the hairs of one horse and adds them under its bones. color is the
// colour of the dark hairs. Returns update(camera), to call every frame, and
// setColor(c).
export function addFacialHairs(horse, { color = '#1c130e' } = {}) {
  const head = horse.bones.head;
  const rest = head.userData.rest;
  const r = rng(99);
  const lash = bucket(), whisk = bucket();
  // the head frame's axes in the rest pose (rig.js HEAD): a runs along u from
  // the poll to the muzzle, b along v from the face line toward the jaw
  const u = [HEAD.u[0], HEAD.u[1], 0], v = [HEAD.v[0], HEAD.v[1], 0];
  const cu = horse.material.userData.uniforms;
  // The uniforms every strand material reads. uBlaze, uWhite, uJaw and the
  // head frame are the coat's own uniform objects, so the blaze toggle and
  // the jaw reach the whiskers. uViewH is the height of the view in pixels,
  // set at each draw (make).
  const shared = {
    uViewH: { value: 1080 },
    uBlaze: cu.uBlaze,
    uWhite: cu.uWhite,
    uJaw: cu.uJaw,
    uHeadJ: cu.uHeadJ,
    uHeadU: cu.uHeadU,
    uHeadV: cu.uHeadV,
    uHeadRest: { value: new THREE.Vector3(rest[0], rest[1], rest[2]) },
  };

  // ---- eyelashes on the lid margins (EYE_LID, as sculpted in anatomy.js) ----
  // Upper lashes ride the blinking lid when there is one (horse.eyes).
  const upperLash = [bucket(), bucket()];
  const R = EYE.radius;
  [1, -1].forEach((side, si) => {
    const F = eyeFrame(side);
    const dirAt = (az, el) => {
      // outward normal of the eye sphere at (az, el)
      const p = eyePoint(F, az, el, 1);
      return sub(p, F.c);
    };
    // 56 upper lashes, from t = 0.08 to 0.96 along the lid (0 is the inner
    // corner): 6 to 21 mm long before a random factor of 0.75 to 1.25, and
    // 0.16 to 0.24 mm wide at the root
    for (let i = 0; i < 56; i++) {
      const t = 0.08 + 0.88 * (i / 55) + (r() - 0.5) * 0.008;
      const az = EYE_LID.az(t), el = EYE_LID.el(t, true);
      // rooted on the outer edge of the lid margin, 3.6 mm off the eyeball
      const root = eyePoint(F, az, el + 1 * DEG, R + 0.0036);
      // longest a little behind the middle, reaching out over the eye and
      // curving down
      const len = (0.006 + 0.015 * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.2)), 0.8)) * (0.75 + 0.5 * r());
      const d0 = addv(addv(sc(F.z, 0.9), sc(F.u, 0.3)), sc(F.x, F.side * Math.cos(Math.PI * t) * 0.35 + (r() - 0.5) * 0.15));
      hairLine(upperLash[si], root, d0, len, sc(F.u, -1), 0.28, 4, { n: dirAt(az, el), width: 0.16 + 0.08 * r(), shade: 0.85 + 0.3 * r() });
    }
    // 18 short lower lashes: 3.5 to 6.5 mm long, 0.1 to 0.15 mm wide
    for (let i = 0; i < 18; i++) {
      const t = 0.25 + 0.6 * (i / 17);
      const az = EYE_LID.az(t), el = EYE_LID.el(t, false);
      const root = eyePoint(F, az, el - 1 * DEG, R + 0.0026);
      hairLine(lash, root, addv(sc(F.z, 0.85), sc(F.u, -0.45)), 0.0035 + 0.003 * r(), sc(F.u, -1), 0.2, 2, { n: dirAt(az, el), width: 0.1 + 0.05 * r(), shade: 0.85 + 0.3 * r() });
    }
    // 7 supraorbital tactile hairs, rooted 32 degrees above the lid margin:
    // 30 to 45 mm long, 0.25 to 0.35 mm wide
    for (let i = 0; i < 7; i++) {
      const t = 0.25 + 0.55 * r();
      const az = EYE_LID.az(t), el = EYE_LID.el(t, true) + 32 * DEG;
      const root = eyePoint(F, az, el, R + 0.0075);
      hairLine(whisk, root, addv(sc(dirAt(az, el), 0.8), sc(F.u, 0.6)), 0.03 + 0.015 * r(), [0, -1, 0], 0.08, 5, { n: dirAt(az, el), width: 0.25 + 0.1 * r(), shade: 0.85 + 0.3 * r() });
    }
  });

  // ---- muzzle whiskers ----
  // Rooted on skin vertices of the lips, chin and nostrils. P, N and AO are
  // the mesh in the rest pose: positions, normals and the baked ambient
  // occlusion (1 in the open, less in a hollow).
  const P = horse.geometry.attributes.restPos.array;
  const N = horse.geometry.attributes.normal.array;
  const AO = horse.geometry.attributes.aoCurv?.array;
  const J = HEAD.joint;
  // the blaze as the coat draws it (coat.js uBlazeA/B, without the noise on
  // its edge): whiskers rooted in it are white
  const bA = headPt(0.24, -0.072), bB = headPt(0.6, 0.02);
  const inBlaze = (p) => {
    const ab = sub(bB, bA), ap = sub(p, bA);
    const h = Math.min(1, Math.max(0, dot(ap, ab) / dot(ab, ab)));
    const d = Math.hypot(...sub(ap, sc(ab, h)));
    return 1 - THREE.MathUtils.smoothstep(d, 0.022, 0.032);
  };
  // candidates: the vertices of the muzzle in the head frame (a from 0.44 to
  // 0.575 m, b from 0 to 0.165 m), over 12 mm off the midline
  const cands = [];
  for (let i = 0; i < P.length / 3; i++) {
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const d = sub(p, J);
    const a = dot(d, u), b = dot(d, v);
    if (!(a > 0.44 && a < 0.575 && b > 0.0 && b < 0.165 && Math.abs(p[2]) > 0.012)) continue;
    if (Math.abs(b - 0.106 + 0.1 * (a - 0.51)) < 0.008) continue; // the mouth line
    if (AO && AO[i * 2] < 0.7) continue; // inside the nostrils and the mouth
    cands.push(i);
  }
  // Up to 110 whiskers on candidates drawn at random, at least 7 mm apart:
  // 22 to 57 mm long, most of them short, and 0.26 to 0.38 mm wide. Each
  // stands off along the skin normal, leans toward the muzzle and the chin,
  // and bends downward.
  const roots = [];
  for (let k = 0; k < 4000 && roots.length < 110; k++) {
    const i = cands[Math.floor(r() * cands.length)];
    if (i === undefined) break;
    const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    if (roots.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.007)) continue;
    roots.push(p);
    const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    const d0 = addv(addv(sc(n, 0.75), sc(u, 0.35)), sc(v, 0.25));
    hairLine(whisk, p, d0, 0.022 + 0.035 * r() * r(), [0, -1, 0], 0.12, 5, { n, width: 0.26 + 0.12 * r(), shade: 0.85 + 0.3 * r(), white: inBlaze(p), jaw: jawWeights(...p) });
  }

  // ---- ear hair: pale tufts filling the hollow of each ear ----
  // Each line stands for a small lock, hence the width. Roots: vertices that
  // the ear bone carries with a weight of 0.85 or more, facing forward and
  // lying in the hollow (occlusion 0.86 or less). Up to 90 an ear, at least
  // 3 mm apart, 7 to 18 mm long and 0.2 to 0.35 mm wide, pointing along the
  // ear and bending forward.
  const earHair = { R: bucket(), L: bucket() };
  {
    const SI = horse.geometry.attributes.skinIndex.array;
    const SW = horse.geometry.attributes.skinWeight.array;
    const bonesList = horse.skeleton.bones;
    for (const sd of ['R', 'L']) {
      const z = sd === 'R' ? 1 : -1;
      const bi = bonesList.findIndex((b) => b.name === 'ear_' + sd);
      const fwd = nrm([1, -0.2, 0.3 * z]);
      const edir = nrm([EAR.dir[0], EAR.dir[1], EAR.dir[2] * z]);
      const ec = [];
      for (let i = 0; i < P.length / 3; i++) {
        if (SI[i * 4] !== bi || SW[i * 4] < 0.85) continue;
        const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
        if (dot(n, fwd) < 0.35 || (AO && AO[i * 2] > 0.86)) continue;
        ec.push(i);
      }
      const er = rng(sd === 'R' ? 31 : 32);
      const roots = [];
      for (let k = 0; k < 4000 && roots.length < 90; k++) {
        const i = ec[Math.floor(er() * ec.length)];
        if (i === undefined) break;
        const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        if (roots.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.003)) continue;
        roots.push(p);
        const n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
        const d0 = addv(addv(sc(n, 0.3), sc(edir, 0.9)), [(er() - 0.5) * 0.25, (er() - 0.5) * 0.1, (er() - 0.5) * 0.25]);
        hairLine(earHair[sd], p, d0, 0.007 + 0.011 * er(), sc(fwd, 1), 0.1, 3, { n, width: 0.2 + 0.15 * er(), shade: 0.85 + 0.3 * er() });
      }
    }
  }

  const mats = [], lines = [];
  // One bucket becomes one LineSegments under its parent.
  // positions: world rest -> the parent's frame; directions: rotated only
  const make = (parent, b, mat, toPos = (p) => p, toDir = (d) => d) => {
    const pos = new Float32Array(b.pos.length), tan = new Float32Array(b.tan.length), nr = new Float32Array(b.nrm.length);
    for (let i = 0; i < b.pos.length; i += 3) {
      pos.set(toPos(b.pos.slice(i, i + 3)), i);
      tan.set(toDir(b.tan.slice(i, i + 3)), i);
      nr.set(toDir(b.nrm.slice(i, i + 3)), i);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
    g.setAttribute('aTan', new THREE.BufferAttribute(tan, 3));
    g.setAttribute('aHair', new THREE.BufferAttribute(new Float32Array(b.hair), 3));
    g.setAttribute('aWhite', new THREE.BufferAttribute(new Float32Array(b.white), 1));
    g.setAttribute('aJaw', new THREE.BufferAttribute(new Float32Array(b.jaw), 2));
    if (!mats.includes(mat)) mats.push(mat);
    const l = new THREE.LineSegments(g, mat);
    l.frustumCulled = false;
    l.receiveShadow = true;
    // the view height in pixels, for the coverage (also right for render
    // targets)
    l.onBeforeRender = (renderer) => (shared.uViewH.value = renderer.getCurrentViewport(_vp).w || 1080);
    parent.add(l);
    lines.push(l);
    return l;
  };
  const offset = (o) => (p) => sub(p, o);
  const dark = strandMaterial(color, shared);
  // pale, not tinted with the coat: ear hair is light on most horses
  const pale = strandMaterial('#b9a48c', shared);
  pale.userData.keepColor = true;
  for (const sd of ['R', 'L']) {
    const bone = horse.bones['ear_' + sd];
    make(bone, earHair[sd], pale, offset(bone.userData.rest));
  }
  make(head, lash, dark, offset(rest));
  make(head, whisk, dark, offset(rest));
  // upper lashes: on the lid pivots when the eyes have blinking lids
  [0, 1].forEach((si) => {
    if (!horse.eyes) return make(head, upperLash[si], dark, offset(rest));
    const c = horse.eyes.sides[si].F.c;
    make(horse.eyes.sides[si].lashPivot, upperLash[si], dark, (p) => horse.eyes.toFrame(si, p), (d) => horse.eyes.toFrame(si, addv(c, d)));
  });
  const hp = new THREE.Vector3();
  return {
    // Skip the draws once the thickest hair covers under 3 % of a pixel: px
    // is the size of a pixel at the head's distance (m), and 0.38 mm the
    // widest root of a whisker.
    update(camera) {
      if (!camera.isPerspectiveCamera) return;
      const d = camera.position.distanceTo(head.getWorldPosition(hp));
      const px = (2 * d * Math.tan((camera.fov * DEG) / 2)) / camera.zoom / shared.uViewH.value;
      const vis = 0.38e-3 / px > 0.03;
      for (const l of lines) l.visible = vis;
    },
    // recolours the dark hairs; the ear hair keeps its pale colour
    setColor(c) {
      for (const m of mats) if (!m.userData.keepColor) m.color.set(c);
    },
  };
}

// Degrees to radians, and vector helpers on [x, y, z] arrays: the hairs are
// worked out in plain arrays, and only make() turns them into typed arrays
// for three.
const DEG = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sc = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// A seeded random number generator (mulberry32): the same seed gives the same
// hairs on every load.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One draw's worth of hairs: per vertex the position, the segment direction,
// the skin normal at the root (lights the whole hair), (t along the hair,
// root width in mm, shade), whether the root lies in the blaze and how far it
// moves with the lower jaw.
const bucket = () => ({ pos: [], tan: [], nrm: [], hair: [], white: [], jaw: [] });

// A curved hair, added to bucket b: `segs` line segments of total length len
// (m) from root, starting along d0 and bending by `bend` per segment toward
// `toward`. n is the skin normal at the root, width the root width in mm.
function hairLine(b, root, d0, len, toward, bend, segs, { n, width, shade = 1, white = 0, jaw = [0, 0] }) {
  let p = root, d = nrm(d0);
  const nn = nrm(n);
  for (let i = 0; i < segs; i++) {
    const q = addv(p, sc(d, len / segs));
    b.pos.push(...p, ...q);
    b.tan.push(...d, ...d);
    b.nrm.push(...nn, ...nn);
    b.hair.push(i / segs, width, shade, (i + 1) / segs, width, shade);
    b.white.push(white, white);
    b.jaw.push(...jaw, ...jaw);
    p = q;
    d = nrm(addv(d, sc(toward, bend)));
  }
}

// The material of one colour of hairs. MeshStandardMaterial on line segments:
// the scene's lights, shadows, tone mapping and colour space come with it;
// the direct light is replaced by a Kajiya-Kay strand term on the segment
// direction. The lines are transparent and write no depth, because their
// alpha is a coverage. `shared` is the uniforms of addFacialHairs. Each
// STRAND_ text below goes in after the chunk of three's shader named here.
function strandMaterial(color, shared) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, envMapIntensity: 0.5, transparent: true, depthWrite: false });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + STRAND_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + STRAND_JAW)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + STRAND_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + STRAND_FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + STRAND_COLOR)
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + STRAND_LIGHT);
  };
  m.customProgramCacheKey = () => 'horse-strand-v2';
  return m;
}

// Vertex declarations (after <common>): the inputs of a bucket (the segment
// direction, aHair, the blaze flag, the jaw weights), the view height, the
// jaw's uniforms with jaw.js's GLSL, and what goes on to the fragment stage:
// the tangent in view space, the coverage, the shade and the blaze flag.
const STRAND_VERT_PARS = /* glsl */ `
attribute vec3 aTan;
attribute vec3 aHair; // t along the hair, root width (mm), shade
attribute float aWhite;
attribute vec2 aJaw; // the root's jaw weights (jaw.js)
uniform float uViewH;
uniform vec3 uJaw;
uniform vec3 uHeadJ, uHeadU, uHeadV, uHeadRest;
varying vec3 vStrandT;
varying float vCov, vShade, vWhite;
${JAW_GLSL}
`;
// After <begin_vertex>: a chin whisker turns with the jaw as a whole, since
// every vertex of it carries the weights of its root (head lines: position +
// the head's rest position is the rest-space point). Only whiskers have a
// weight above 0.
const STRAND_JAW = /* glsl */ `
if (aJaw.x > 0.0) transformed += jawMove(position + uHeadRest, aJaw);
`;
// After <project_vertex>, where the view-space position is known. The tangent
// goes to view space for the lighting. The coverage is the hair's width over
// the size of a pixel at this depth: the root width (mm, hence the 1e-3)
// narrows to 40 % at the tip, and a pixel at depth z is 2 z / (cot(fov / 2) x
// view height) metres, projectionMatrix[1][1] being that cotangent. The shade
// runs from 0.7 of the hair's own at the root to 1.35 at the tip.
const STRAND_VERT = /* glsl */ `
vStrandT = normalize((modelViewMatrix * vec4(aTan, 0.0)).xyz);
// size of a pixel at this depth (perspective), and the share a hair covers
float pxSize = 2.0 * max(-mvPosition.z, 1e-3) / (projectionMatrix[1][1] * uViewH);
vCov = clamp(aHair.y * 1e-3 * mix(1.0, 0.4, aHair.x) / pxSize, 0.0, 1.0);
vShade = mix(0.7, 1.35, aHair.x) * aHair.z; // dark root, paler tip
vWhite = aWhite;
`;
// Fragment declarations (after <common>): the coat's blaze switch and its
// white, and what the vertex stage sends.
const STRAND_FRAG_PARS = /* glsl */ `
uniform float uBlaze;
uniform vec3 uWhite;
varying vec3 vStrandT;
varying float vCov, vShade, vWhite;
`;
// After <color_fragment>: the colour is the material's times the shade, or
// the coat's hair white (uWhite x 0.9, as in coat.js) for a hair rooted in the
// blaze while the blaze is on. The alpha is the coverage.
const STRAND_COLOR = /* glsl */ `
diffuseColor.rgb = mix(diffuseColor.rgb * vShade, uWhite * 0.9, vWhite * uBlaze);
diffuseColor.a *= vCov;
`;
// After <lights_physical_pars_fragment>: Kajiya-Kay in place of three's
// direct light term (RE_Direct). T is the segment direction. The diffuse part
// goes with the sine of the angle between T and the light, at 0.8 of Lambert;
// the highlight is 0.06 x (1 - (T.H)^2)^40 with H the half vector. The normal
// is the skin's at the root, so the whole hair goes dark with the skin under
// it: the light fades out between N.L = 0.35 and -0.25. The indirect light
// stays three's.
const STRAND_LIGHT = /* glsl */ `
void RE_Direct_Strand(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  vec3 T = normalize(vStrandT), L = directLight.direction;
  float TL = dot(T, L);
  // the skin shades hairs lit from behind it
  vec3 irr = directLight.color * smoothstep(-0.25, 0.35, dot(geometryNormal, L));
  vec3 H = normalize(L + geometryViewDir);
  float TH = dot(T, H);
  reflectedLight.directDiffuse += irr * 0.8 * sqrt(max(0.0, 1.0 - TL * TL)) * BRDF_Lambert(material.diffuseContribution);
  reflectedLight.directSpecular += irr * 0.06 * pow(max(0.0, 1.0 - TH * TH), 40.0);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Strand
`;

// scratch for renderer.getCurrentViewport in the lines' onBeforeRender
const _vp = new THREE.Vector4();
