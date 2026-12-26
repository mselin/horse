// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Grass popping check: counts the blades and combs that come or go from one
// frame to the next while the camera moves.
//
// What it is for. Putting a number on grass that appears or vanishes in view.
// Along moving-camera paths it counts blades and combs whose drawn share
// changes by more than 20 % between two frames while their base stays in
// view (a "pop"), weighted by their size on a 1920×1080 screen, and names
// the test that switched. It also counts "missed" blades: ones the shader
// would draw that no placed chunk covers (they would come in as a pop when a
// chunk is placed). Written for docs/research/grass-popping.md, which has
// the results.
//
// How it is run. By hand. No make target and no CI job runs it.
//
//   node tools/grass-pop-check.mjs        as World.js: each blade and comb
//                                         grows in or sinks over 3 m
//                                         (FADE_FN)
//   node tools/grass-pop-check.mjs hard   every test switched in one frame,
//                                         for comparison
//   options: --fps 30 (default 60)
//            --only gallop (shots whose name contains it)
//            --band 2 (the shader's fade band in metres, default 3 as uFade;
//            the chunk counts stay those of World.js)
//            --quality low|high (default medium)
//
// The idea. Nothing is drawn. For every frame of a path it runs the real
// chunk placement of src/world/World.js (placeGrass) on a stand-in for the
// World, and a CPU copy of the blade and comb visibility tests in its
// shaders (buildGrass, buildFarGrass), on the patch of blades and the combs
// that the page makes from the same random numbers. Each blade and comb gets
// a drawn share from 0 to 1 for the frame, which is compared with its share
// in the frame before. There are five camera paths of 3 s each.
//
// What it leaves out. It is a model of the visibility logic, not a render.
// It leaves out the horse, which hides some blades, the wind's lean, the
// shadow and the lighting. It counts screen pixels and does not judge what
// is hidden behind other blades. It prints counts and does not pass or fail.
// The shader copy has to be kept in step with World.js by hand.

import * as THREE from 'three';
import { World } from '../src/world/World.js';

// The command line. opt() takes an option and its value out of args, so the
// word "hard" is first in what is left wherever it stood.
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
const FPS = +opt('--fps', 60), ONLY = opt('--only', ''), QUALITY = opt('--quality', 'medium');
const B = +opt('--band', 3), HARD = args[0] === 'hard';

// The shader's helpers (World.js) in JavaScript, so that the tests below read
// as the shader's lines do: GLSL's fract, clamp and smoothstep, and FADE_FN.
// f32 rounds to float32 where the hash depends on it. With "hard", fadeAt
// and ramp are steps.
const f32 = Math.fround, fract = (x) => x - Math.floor(x);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const sstep = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
// inverse of smoothstep(0, 1, x): the x at which the smoothstep reaches y
const isst = (y) => 0.5 - Math.sin(Math.asin(1 - 2 * clamp01(y)) / 3);
// FADE_FN: the share left at camera distance dcam of something that goes at
// distance d
const fadeAt = (d, dcam) => (HARD ? (dcam < d ? 1 : 0) : clamp01((d - dcam) / B + 0.5));
// a fade in some other measure, centred on 0 (> 0 kept)
const ramp = (x, band) => (HARD ? (x > 0 ? 1 : 0) : clamp01(x / band + 0.5));
// wHash, wNoise and wFbm3 of GROUND_FN in World.js, on two numbers in place
// of a vec2, and the random generator of World.js (mulberry), so that the
// patch and the combs are the page's own.
function wHash(x, y) {
  let px = fract(f32(x * 123.34)), py = fract(f32(y * 456.21));
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d; py += d;
  return fract(f32(px * py));
}
function wNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = wHash(ix, iy), b = wHash(ix + 1, iy), c = wHash(ix, iy + 1), d = wHash(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function wFbm3(x, y) { let s = 0, a = 0.5; for (let i = 0; i < 3; i++) { s += a * wNoise(x, y); x *= 2.07; y *= 2.07; a *= 0.5; } return s * 1.107; }
function mulberry(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The patch as buildGrass makes it, for a 1920×1080 screen. A quality is the
// blades per square metre out to D0 and the scale of their reach in metres,
// as in QUALITY in src/main.js. D0, CS, SPLIT and FADE are buildGrass's own,
// in metres. The block draws from the generator in buildGrass's order and
// shuffles as it does, so blade i here is blade i of the page's patch.
const W = 1920, H = 1080;
const [N0, REACH] = { low: [70, 32], medium: [100, 45], high: [120, 55] }[QUALITY];
const D0 = 8, CS = 4, SPLIT = 16, FADE = 3, hf = FADE / 2;
const P = Math.round(N0 * CS * CS);
const blades = [];
{
  const r = mulberry(11);
  while (blades.length < P) {
    const cx = r() * CS, cz = r() * CS, flower = r() < 0.02;
    const n = flower ? 1 + Math.floor(r() * 3) : 4 + Math.floor(r() * 9);
    const spread = flower ? 0.06 : 0.05 + r() * 0.15;
    const hClump = flower ? 0.55 + r() * 0.3 : 0.6 + r() * 0.7;
    const cr = flower ? Math.floor(r() * 3) / 3 + 0.01 : r(), seeding = r() < 0.45 ? 0.22 : 0.03;
    for (let k = 0; k < n && blades.length < P; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread, la = a + (r() - 0.5) * 0.9;
      const lean = 0.06 + (0.2 + 0.45 * r()) * (d / spread), kind = flower ? 2 : r() < seeding ? 1 : 0;
      blades.push([
        (((cx + Math.cos(a) * d) % CS) + CS) % CS, (((cz + Math.sin(a) * d) % CS) + CS) % CS,
        la - Math.PI / 2 + (r() - 0.5) * 0.6, hClump * (0.75 + r() * 0.5) * (kind === 1 ? 1.45 : 1),
        Math.cos(la) * lean * (kind ? 0.35 : 1), Math.sin(la) * lean * (kind ? 0.35 : 1), kind + r() * 0.98, cr,
      ]);
    }
  }
  for (let i = P - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [blades[i], blades[j]] = [blades[j], blades[i]]; }
}
const P8 = Math.min(P, Math.ceil((P * D0) / (SPLIT - FADE / 2)) + 1);

// The combs as buildFarGrass makes them: the scale of their reach and the
// half-size of their tile (m), their number (2.2 per square metre) and, for
// each, x, z, a random number and a height scale.
const CREACH = 1.6 * REACH, RC = Math.round(0.6 * CREACH), CC = Math.round(2.2 * 4 * RC * RC);
const coff = new Float32Array(CC * 4);
{ const r = mulberry(23); for (let i = 0; i < CC; i++) { coff[i * 4] = (r() * 2 - 1) * RC; coff[i * 4 + 1] = (r() * 2 - 1) * RC; coff[i * 4 + 2] = r(); coff[i * 4 + 3] = 0.6 + r() * 0.7; } }

// World.placeGrass is run on a stand-in for the World: the fields it reads,
// and pools of plain objects in place of meshes. The camera's field of view
// is set for each frame (placed).
const field = {
  grassField: { CS, SPLIT, P, P8, D0, REACH, FADE, pool4: [], pool8: [] },
  grassFrustum: new THREE.Frustum(), grassBox: new THREE.Box3(), grassMat4: new THREE.Matrix4(), grassDrawn: 0,
  grassChunk: () => ({ position: new THREE.Vector3(), geometry: { instanceCount: 0 }, visible: false }),
};
const cam3 = new THREE.PerspectiveCamera(38, W / H, 0.05, 5000);

// Whether a point in the camera's axes (view) lies past the near plane and
// inside the frame of the camera c.
const inView = (c, v) => v[2] > 0.05 && Math.abs(v[0]) * c.P00 < v[2] && Math.abs(v[1]) * c.P11 < v[2];

// The camera paths, 3 s each; the horse runs along +x. Each gives, t seconds
// in, the camera's position and the point it looks at (m) and its vertical
// field of view (°).
const SHOTS = {
  'chase, trot 4 m/s': (t) => [[4 * t - 6, 2, 0.5], [4 * t, 1.2, 0], 38],
  'side, canter 7 m/s': (t) => [[7 * t + 0.6, 0.9, 4.2], [7 * t + 0.2, 1.1, 0], 32],
  'chase, gallop 13 m/s': (t) => [[13 * t - 6, 2, -1.8], [13 * t, 1.2, 0], 34],
  'orbit 30°/s': (t) => { const a = (30 * t * Math.PI) / 180; return [[12 * Math.cos(a), 3, 12 * Math.sin(a)], [0, 1, 0], 38]; },
  'camera rising 2→8 m': (t) => [[-14, 2 + 2 * t, 3], [0, 1, 0], 38],
};
// N + 1 frames a shot. per() turns a shot's total into a rate per second.
const SECS = 3, N = SECS * FPS, per = (x) => Math.round(x / SECS);
console.log(`grass pop check: ${HARD ? 'every test hard on/off' : `fade over ${B} m${B === 3 ? ' (as World.js)' : ''}`}, ${FPS} fps, ${QUALITY} (${N0} blades/m² to ${D0} m, reach ${REACH} m, ${CC} combs), ${W}×${H}`);
console.log('a pop: a blade or comb whose drawn share changes by more than 20 % in one frame, base in view');
console.log('missed: blades in view the shader would draw that no placed chunk covers\n');
console.log('shot                    pops/s  popped px/s   comb pops/s  comb px/s   missed/s   chunks  placed   in view  cover px    popped px/s by cause');
// The main run: each shot frame by frame. count() compares a blade or comb
// with itself in the frame before: more than 0.2 of difference in the drawn
// share is a pop, weighted by the larger of its two sizes on screen and put
// down to the test whose value changed most. The line printed for a shot has
// the pops, their pixels and the missed blades per second, then the chunks,
// the blades placed, the blades drawn in view and the pixels they cover as
// means over the frames, then the popped pixels per second by cause.
for (const [name, path] of Object.entries(SHOTS)) {
  if (ONLY && !name.includes(ONLY)) continue;
  const st = { pops: 0, px: 0, cpops: 0, cpx: 0, missed: 0, chunks: 0, placed: 0, drawn: 0, cover: 0, cause: {} };
  let prev = null;
  const count = (a, b, isComb) => {
    if (!a || !b || Math.abs(b.s - a.s) <= 0.2) return;
    const px = Math.max(a.px, b.px);
    if (isComb) { st.cpops++; st.cpx += px; } else { st.pops++; st.px += px; }
    const why = Object.keys(b.t).reduce((m, key) => (Math.abs(b.t[key] - a.t[key]) > Math.abs(b.t[m] - a.t[m]) ? key : m));
    const key = (isComb ? 'comb ' : '') + why;
    st.cause[key] = (st.cause[key] || 0) + px;
  };
  for (let k = 0; k <= N; k++) {
    const cur = frame(...path(k / FPS));
    st.missed += cur.st.missed; st.drawn += cur.st.drawn; st.cover += cur.st.cover;
    st.chunks += cur.placed.chunks; st.placed += cur.placed.drawn;
    if (prev) {
      for (const [key, b] of cur.out) count(prev.out.get(key), b, false);
      for (let i = 0; i < CC; i++) count(prev.combs[i], cur.combs[i], true);
    }
    prev = cur;
  }
  const avg = (x) => String(Math.round(x / (N + 1)));
  const causes = Object.entries(st.cause).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${per(v)}`).join(', ') || '-';
  console.log(`${name.padEnd(22)} ${String(per(st.pops)).padStart(7)} ${String(per(st.px)).padStart(12)} ${String(per(st.cpops)).padStart(13)} ${String(per(st.cpx)).padStart(10)} ${String(per(st.missed)).padStart(10)} ${avg(st.chunks).padStart(8)} ${avg(st.placed).padStart(7)} ${avg(st.drawn).padStart(9)} ${avg(st.cover).padStart(10)}    ${causes}`);
}

// One frame: every blade that could be drawn in it, from every chunk near
// enough, and every comb. A chunk's blades are tested up to the rank that a
// chunk 2 m nearer would draw, against the count n that placeGrass gave the
// chunk (0 where it placed none), so a blade the shader would draw and no
// chunk covers is counted as missed. sm is the chunk's turn or mirror, one of
// eight by its place on the grid, as the shader picks it.
function frame(P0, T, fov) {
  const c = camera(P0, T, fov), pl = placed(P0, T, fov), out = new Map();
  const st = { missed: 0, drawn: 0, cover: 0 };
  // 2 m more than the chunk counts allow, so the check does not lean on them
  const far = 0.97 * REACH + hf + 2;
  const dist = (x, z) => Math.hypot(Math.max(x - c.P[0], 0, c.P[0] - x - CS), Math.max(z - c.P[2], 0, c.P[2] - z - CS));
  for (let i = Math.floor((c.P[0] - far) / CS); i * CS < c.P[0] + far; i++) {
    for (let k = Math.floor((c.P[2] - far) / CS); k * CS < c.P[2] + far; k++) {
      const cx = i * CS, cz = k * CS, d = dist(cx, cz);
      if (d > far) continue;
      const sym = Math.floor(wHash(f32(i * 0.173 + 0.31), f32(k * 0.173 + 0.31)) * 8);
      const sm = { swap: sym >= 4, sx: sym % 2 < 0.5 ? 1 : -1, sz: Math.floor(sym * 0.5) % 2 < 0.5 ? 1 : -1 };
      const n = pl.m.get(`${cx},${cz}`) || 0;
      const top = d - hf - 2 > D0 ? Math.min(P, Math.ceil((P * D0) / (d - hf - 2))) : P;
      for (let iid = 0; iid < top; iid++) {
        const o = blade(c, cx, cz, sm, iid, n);
        if (!o) continue;
        out.set(`${i},${k},${iid}`, o);
        if (o.missed) st.missed++;
        if (o.s > 0) { st.drawn++; st.cover += o.s * o.px; }
      }
    }
  }
  const combs = new Array(CC);
  for (let i = 0; i < CC; i++) combs[i] = comb(c, i);
  return { out, combs, st, placed: pl };
}

// The camera of a frame, from its position P0, the point T it looks at and
// its vertical field of view: its axes (f forward, r right, u up), the two
// projection scales the view tests use (P00, P11), pxm, the pixels that a
// metre spans at a distance of 1 m, and cC, the centre of the combs' tile,
// which World.update leads ahead of the camera.
function camera(P0, T, fovDeg) {
  const fx = T[0] - P0[0], fy = T[1] - P0[1], fz = T[2] - P0[2], fl = Math.hypot(fx, fy, fz);
  const f = [fx / fl, fy / fl, fz / fl];
  const rl = Math.hypot(f[2], f[0]), r = [-f[2] / rl, 0, f[0] / rl];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  let hx = f[0], hz = f[2]; const hl = Math.hypot(hx, hz);
  const k = hl > 1e-4 ? (0.75 * sstep(0.1, 0.5, hl)) / hl : 0; hx *= k; hz *= k;
  return { P: P0, f, r, u, P00: H / (W * ty), P11: 1 / ty, pxm: H / (2 * ty), cC: [P0[0] + hx * RC, P0[2] + hz * RC] };
}

// What the page would place for this camera: World.placeGrass, run on the
// stand-in. m is the blade count each 4 m chunk draws this frame, keyed by
// its corner; a cell of 2 × 2 chunks gives each of its four a quarter of its
// count.
function placed(P0, T, fov) {
  cam3.fov = fov; cam3.updateProjectionMatrix();
  cam3.position.set(...P0); cam3.lookAt(...T);
  World.prototype.placeGrass.call(field, cam3);
  const m = new Map(), G = field.grassField;
  let chunks = 0;
  for (const c of G.pool4) if (c.visible) { m.set(`${c.position.x},${c.position.z}`, c.geometry.instanceCount); chunks++; }
  for (const c of G.pool8) if (c.visible) {
    chunks++;
    for (let q = 0; q < 4; q++) m.set(`${c.position.x + (q & 1) * CS},${c.position.z + (q >> 1) * CS}`, c.geometry.instanceCount / 4);
  }
  return { m, chunks, drawn: field.grassDrawn };
}

// One blade of the chunk at (cx, cz), rank iid, as the shader builds it; n
// is the count the chunk draws. t holds the share each test leaves, by name,
// so that a pop can be put down to the test that switched. s is the share
// drawn and px the blade's size on screen.
function blade(c, cx, cz, sm, iid, n) {
  const b = blades[iid];
  const lx = b[0] - 0.5 * CS, lz = b[1] - 0.5 * CS;
  const wx = cx + 0.5 * CS + (sm.swap ? sm.sx * lz : sm.sx * lx), wz = cz + 0.5 * CS + (sm.swap ? sm.sz * lx : sm.sz * lz);
  const base = inView(c, view(c, wx, 0.25, wz));
  if (!base) return null; // a pop is only counted while the base is in view
  const vb = view(c, wx, 0.5, wz), vw = vb[2];
  const early = vw < -1 || Math.abs(vb[0]) * c.P00 > vw + c.P00 || Math.abs(vb[1]) * c.P11 > vw + c.P11;
  const dcam = Math.hypot(wx - c.P[0], wz - c.P[2]);
  const er = REACH * (0.97 - 0.15 * wNoise(wx * 0.09, wz * 0.09)), eb = 0.15 * REACH;
  const edge = 1 - sstep(er - eb, er, dcam);
  const kind = Math.floor(b[6]), rb = fract(b[6]);
  const t = {
    'rank thinning': fadeAt((D0 * P) / (iid + 0.5), dcam),
    'ragged end': fadeAt(er - eb + Math.max(eb * isst(1 - fract(b[7] * 61.7)), hf), dcam),
    'view test': early || vw < 0.05 ? 0 : 1,
    'not placed': iid < n ? 1 : 0,
  };
  const shader = kind > 1.5 && wNoise(wx * 0.15, wz * 0.15) < 0.55 ? 0 : Math.min(t['rank thinning'], t['ragged end'], t['view test']);
  // size on screen: height × max(width, 1 px), as the shader builds it
  const dens = sstep(0.15, 0.5, wFbm3(wx * 0.08, wz * 0.08));
  let h = 0.45 * b[3] * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wx * 0.35, wz * 0.35));
  if (kind > 1.5) h = 0.42 * b[3] * (0.8 + 0.4 * dens);
  if (dens < 0.02 && kind < 1.5 && rb < 0.6) h = 0;
  h *= 0.6 + 0.4 * edge;
  const w = 0.024 * (0.75 + 0.5 * rb) * 0.6 * (1 + sstep(6, 22, dcam) * 1.2) * (1.6 - 0.6 * edge);
  const d = Math.max(vw, 0.3);
  return { s: iid < n ? shader : 0, missed: shader > 0 && iid >= n, t, px: ((h * c.pxm) / d) * Math.max((w * c.pxm) / d, 1) };
}

// One comb clump of the far grass, with the four tests of buildFarGrass's
// vertex shader by name. Its width on screen is taken as 1.4 times its
// height (the shader's is 1 to 1.8 times).
function comb(c, i) {
  const rel = (v, cc) => fract((v - cc + RC) / (2 * RC)) * 2 * RC - RC;
  const rx = rel(coff[i * 4], c.cC[0]), rz = rel(coff[i * 4 + 1], c.cC[1]);
  const wx = c.cC[0] + rx, wz = c.cC[1] + rz;
  if (!inView(c, view(c, wx, 0.2, wz))) return null;
  const dcam = Math.hypot(wx - c.P[0], wz - c.P[2]);
  const cheb = Math.max(Math.abs(rx), Math.abs(rz)), rnd = coff[i * 4 + 2], rr = fract(rnd * 61.7);
  const er = REACH * (0.97 - 0.15 * wNoise(wx * 0.09, wz * 0.09)), eb = 0.15 * REACH;
  const eo = CREACH * (0.96 - 0.22 * wNoise(wx * 0.05 + 3.7, wz * 0.05 + 3.7)), ob = 0.2 * CREACH;
  const dens = sstep(0.15, 0.5, wFbm3(wx * 0.08, wz * 0.08));
  const outer = (1 - sstep(eo - ob, eo, dcam)) * (1 - sstep(0.88, 0.98, cheb / RC));
  const wrap = (0.93 + 0.05 * isst(rr)) * RC - cheb;
  const t = {
    'take-over': ramp(dcam - (er - eb + Math.max(eb * isst(rr), hf)), B),
    'outer end': fadeAt(eo - ob + Math.min(ob * isst(1 - rr), ob - hf), dcam),
    // the shader starts this fade at its edge, where ramp() would centre it there
    'tile wrap': HARD ? ramp(wrap, 1) : clamp01(wrap / (0.05 * RC)),
    'steep view': ramp(0.12 + 0.13 * isst(1 - rr) - c.P[1] / Math.max(dcam, 0.5), 0.03),
  };
  const s = fract(rnd * 29.7) <= 0.2 + 0.8 * dens ? Math.min(...Object.values(t)) : 0;
  const h = 0.45 * coff[i * 4 + 3] * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wx * 0.35, wz * 0.35)) * (0.3 + 0.7 * outer);
  const d = Math.max(view(c, wx, 0, wz)[2], 0.3);
  return { s, t, px: ((h * c.pxm) / d) * ((h * 1.4 * c.pxm) / d) };
}

// A world point in the camera's axes: right, up, forward (m).
function view(c, x, y, z) {
  const dx = x - c.P[0], dy = y - c.P[1], dz = z - c.P[2];
  return [dx * c.r[0] + dy * c.r[1] + dz * c.r[2], dx * c.u[0] + dy * c.u[1] + dz * c.u[2], dx * c.f[0] + dy * c.f[1] + dz * c.f[2]];
}
