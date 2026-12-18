// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Eyelashes, muzzle whiskers (vibrissae) and tactile hairs over the eyes.
// Thin line strands parented to the head bone, rooted on the actual skin.
// They are lit like hair (Kajiya-Kay, by the scene's lights and shadows) and
// drawn as 1-pixel lines whose alpha is the share of the pixel a hair of that
// width covers, so they thin out with distance instead of fading on a timer,
// taper toward the tip, and run from a dark root to a paler tip.

import * as THREE from 'three';
import { EAR, EYE, EYE_LID, HEAD, eyeFrame, eyePoint, headPt } from './rig.js';
import { JAW_GLSL, jawWeights } from './jaw.js';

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

// A curved hair: `segs` line segments, bending from d0 by `bend` per segment toward `toward`.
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

// MeshStandardMaterial on line segments: the scene's lights, shadows, tone
// mapping and colour space come with it; the direct light is replaced by a
// Kajiya-Kay strand term on the segment direction.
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
// a chin whisker turns with the jaw as a whole (head lines: position + the
// head's rest position is the rest-space point)
const STRAND_JAW = /* glsl */ `
if (aJaw.x > 0.0) transformed += jawMove(position + uHeadRest, aJaw);
`;
const STRAND_VERT = /* glsl */ `
vStrandT = normalize((modelViewMatrix * vec4(aTan, 0.0)).xyz);
// size of a pixel at this depth (perspective), and the share a hair covers
float pxSize = 2.0 * max(-mvPosition.z, 1e-3) / (projectionMatrix[1][1] * uViewH);
vCov = clamp(aHair.y * 1e-3 * mix(1.0, 0.4, aHair.x) / pxSize, 0.0, 1.0);
vShade = mix(0.7, 1.35, aHair.x) * aHair.z; // dark root, paler tip
vWhite = aWhite;
`;
const STRAND_FRAG_PARS = /* glsl */ `
uniform float uBlaze;
uniform vec3 uWhite;
varying vec3 vStrandT;
varying float vCov, vShade, vWhite;
`;
const STRAND_COLOR = /* glsl */ `
diffuseColor.rgb = mix(diffuseColor.rgb * vShade, uWhite * 0.9, vWhite * uBlaze);
diffuseColor.a *= vCov;
`;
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

export function addFacialHairs(horse, { color = '#1c130e' } = {}) {
  const head = horse.bones.head;
  const rest = head.userData.rest;
  const r = rng(99);
  const lash = bucket(), whisk = bucket();
  const u = [HEAD.u[0], HEAD.u[1], 0], v = [HEAD.v[0], HEAD.v[1], 0];
  const cu = horse.material.userData.uniforms;
  // uBlaze is the coat's own uniform object, so the blaze toggle reaches the whiskers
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
    for (let i = 0; i < 56; i++) {
      const t = 0.08 + 0.88 * (i / 55) + (r() - 0.5) * 0.008;
      const az = EYE_LID.az(t), el = EYE_LID.el(t, true);
      // rooted on the outer edge of the lid margin
      const root = eyePoint(F, az, el + 1 * DEG, R + 0.0036);
      // longest a little behind the middle, reaching out over the eye and
      // curving down
      const len = (0.006 + 0.015 * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.2)), 0.8)) * (0.75 + 0.5 * r());
      const d0 = addv(addv(sc(F.z, 0.9), sc(F.u, 0.3)), sc(F.x, F.side * Math.cos(Math.PI * t) * 0.35 + (r() - 0.5) * 0.15));
      hairLine(upperLash[si], root, d0, len, sc(F.u, -1), 0.28, 4, { n: dirAt(az, el), width: 0.16 + 0.08 * r(), shade: 0.85 + 0.3 * r() });
    }
    // short lower lashes
    for (let i = 0; i < 18; i++) {
      const t = 0.25 + 0.6 * (i / 17);
      const az = EYE_LID.az(t), el = EYE_LID.el(t, false);
      const root = eyePoint(F, az, el - 1 * DEG, R + 0.0026);
      hairLine(lash, root, addv(sc(F.z, 0.85), sc(F.u, -0.45)), 0.0035 + 0.003 * r(), sc(F.u, -1), 0.2, 2, { n: dirAt(az, el), width: 0.1 + 0.05 * r(), shade: 0.85 + 0.3 * r() });
    }
    // supraorbital tactile hairs above the lid
    for (let i = 0; i < 7; i++) {
      const t = 0.25 + 0.55 * r();
      const az = EYE_LID.az(t), el = EYE_LID.el(t, true) + 32 * DEG;
      const root = eyePoint(F, az, el, R + 0.0075);
      hairLine(whisk, root, addv(sc(dirAt(az, el), 0.8), sc(F.u, 0.6)), 0.03 + 0.015 * r(), [0, -1, 0], 0.08, 5, { n: dirAt(az, el), width: 0.25 + 0.1 * r(), shade: 0.85 + 0.3 * r() });
    }
  });

  // ---- muzzle whiskers: rooted on skin vertices of the lips, chin and nostrils ----
  const P = horse.geometry.attributes.restPos.array;
  const N = horse.geometry.attributes.normal.array;
  const AO = horse.geometry.attributes.aoCurv?.array;
  const J = HEAD.joint;
  // the blaze as the coat draws it (coat.js uBlazeA/B): whiskers rooted in it are white
  const bA = headPt(0.24, -0.072), bB = headPt(0.6, 0.02);
  const inBlaze = (p) => {
    const ab = sub(bB, bA), ap = sub(p, bA);
    const h = Math.min(1, Math.max(0, dot(ap, ab) / dot(ab, ab)));
    const d = Math.hypot(...sub(ap, sc(ab, h)));
    return 1 - THREE.MathUtils.smoothstep(d, 0.022, 0.032);
  };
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
  // Each line stands for a small lock, hence the width.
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
    // the view height in pixels, for the coverage (also right for render targets)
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
    // Skip the draws once the thickest hair covers under 3 % of a pixel.
    update(camera) {
      if (!camera.isPerspectiveCamera) return;
      const d = camera.position.distanceTo(head.getWorldPosition(hp));
      const px = (2 * d * Math.tan((camera.fov * DEG) / 2)) / camera.zoom / shared.uViewH.value;
      const vis = 0.38e-3 / px > 0.03;
      for (const l of lines) l.visible = vis;
    },
    setColor(c) {
      for (const m of mats) if (!m.userData.keepColor) m.color.set(c);
    },
  };
}
const _vp = new THREE.Vector4();
