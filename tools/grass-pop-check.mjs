// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Grass popping check: a CPU copy of the blade and comb visibility tests in
// src/world/World.js (buildGrass, buildFarGrass, update), run along moving-camera
// paths. It counts blades and combs whose drawn size changes by more than 20 %
// between two frames while their base stays in view (a "pop"), weighted by their
// size on a 1920×1080 screen, and names the test that switched. Written for
// docs/research/grass-popping.md; it copies the shader's logic, so it has to be
// kept in step with World.js by hand.
//
//   node tools/grass-pop-check.mjs                 the shader as it is: each blade and comb
//                                                  grows in or sinks over 3 m (FADE_FN)
//   node tools/grass-pop-check.mjs hard            the tests as they were before the fade
//                                                  (hard on/off), for comparison
//   options: --fps 30 (default 60), --only gallop (shots whose name contains it),
//            --band 2 (fade band in metres, default 3 as the shader's uFade)

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
const FPS = +opt('--fps', 60), ONLY = opt('--only', '');
const B = +opt('--band', 3), MODE = args[0] === 'hard' ? 'hard' : 'fade';

// ---- the shader's helpers (World.js), in float32 where the hash depends on it ----
const f32 = Math.fround, fract = (x) => x - Math.floor(x);
const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const sstep = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
// inverse of smoothstep(0, 1, x): the x at which the smoothstep reaches y
const isst = (y) => 0.5 - Math.sin(Math.asin(1 - 2 * clamp01(y)) / 3);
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

// ---- instances as buildGrass and buildFarGrass make them, `medium` preset ----
const W = 1920, H = 1080;
const COUNT = 76000, nearShare = 0.45, R = 22, RI = 9, EDGE = R * 1.45, INNER = Math.floor(COUNT * nearShare);
const off = new Float32Array(COUNT * 4), meta = new Float32Array(COUNT * 4);
{
  const r = mulberry(11); let i = 0;
  while (i < COUNT) {
    const inner = i < INNER, tile = inner ? RI : R;
    const cx = (r() * 2 - 1) * tile, cz = (r() * 2 - 1) * tile, flower = r() < 0.02;
    const n = flower ? 1 + Math.floor(r() * 3) : inner ? 4 + Math.floor(r() * 9) : 2 + Math.floor(r() * 5);
    const spread = flower ? 0.06 : inner ? 0.05 + r() * 0.15 : 0.15 + r() * 0.3;
    const hClump = flower ? 0.55 + r() * 0.3 : 0.6 + r() * 0.7;
    const cr = flower ? Math.floor(r() * 3) / 3 + 0.01 : r(), seeding = r() < 0.45 ? 0.22 : 0.03;
    for (let k = 0; k < n && i < COUNT && i < INNER === inner; k++, i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread, la = a + (r() - 0.5) * 0.9;
      const lean = 0.06 + (0.2 + 0.45 * r()) * (d / spread), kind = flower ? 2 : r() < seeding ? 1 : 0;
      off[i * 4] = cx + Math.cos(a) * d; off[i * 4 + 1] = cz + Math.sin(a) * d;
      off[i * 4 + 2] = la - Math.PI / 2 + (r() - 0.5) * 0.6;
      off[i * 4 + 3] = hClump * (0.75 + r() * 0.5) * (kind === 1 ? 1.45 : 1) * (inner ? -1 : 1);
      meta[i * 4] = Math.cos(la) * lean * (kind ? 0.35 : 1); meta[i * 4 + 1] = Math.sin(la) * lean * (kind ? 0.35 : 1);
      meta[i * 4 + 2] = kind + r() * 0.98; meta[i * 4 + 3] = cr;
    }
  }
}
const CC = Math.round(COUNT * 0.15), RC = 36, REACH = 58, coff = new Float32Array(CC * 4);
{ const r = mulberry(23); for (let i = 0; i < CC; i++) { coff[i * 4] = (r() * 2 - 1) * RC; coff[i * 4 + 1] = (r() * 2 - 1) * RC; coff[i * 4 + 2] = r(); coff[i * 4 + 3] = 0.6 + r() * 0.7; } }

// ---- camera and the tile centres (World.update) ----
function camera(P, T, fovDeg) {
  const fx = T[0] - P[0], fy = T[1] - P[1], fz = T[2] - P[2], fl = Math.hypot(fx, fy, fz);
  const f = [fx / fl, fy / fl, fz / fl];
  const rl = Math.hypot(f[2], f[0]), r = [-f[2] / rl, 0, f[0] / rl];
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const ty = Math.tan((fovDeg * Math.PI) / 360);
  let hx = f[0], hz = f[2]; const hl = Math.hypot(hx, hz);
  const k = hl > 1e-4 ? (0.75 * sstep(0.1, 0.5, hl)) / hl : 0; hx *= k; hz *= k;
  return { P, f, r, u, P00: H / (W * ty), P11: 1 / ty, pxm: H / (2 * ty),
    cO: [P[0] + hx * R, P[2] + hz * R], cI: [P[0] + hx * RI, P[2] + hz * RI], cC: [P[0] + hx * RC, P[2] + hz * RC] };
}
function view(c, x, y, z) {
  const dx = x - c.P[0], dy = y - c.P[1], dz = z - c.P[2];
  return [dx * c.r[0] + dy * c.r[1] + dz * c.r[2], dx * c.u[0] + dy * c.u[1] + dz * c.u[2], dx * c.f[0] + dy * c.f[1] + dz * c.f[2]];
}
const inView = (c, v) => v[2] > 0.05 && Math.abs(v[0]) * c.P00 < v[2] && Math.abs(v[1]) * c.P11 < v[2];
const wrapPos = (x, z, cx, cz, half) => [fract((x - cx + half) / (2 * half)) * 2 * half - half, fract((z - cz + half) / (2 * half)) * 2 * half - half];

// ---- one blade: s = how much of it is drawn (0..1), its size in px, and which test decided ----
function blade(c, i, o) {
  const inner = off[i * 4 + 3] < 0, tileR = inner ? RI : R, tc = inner ? c.cI : c.cO;
  const [rx, rz] = wrapPos(off[i * 4], off[i * 4 + 1], tc[0], tc[1], tileR);
  const wx = tc[0] + rx, wz = tc[1] + rz;
  const vb = view(c, wx, 0.5, wz), vw = vb[2];
  o.early = vw < -1 || Math.abs(vb[0]) * c.P00 > vw + c.P00 || Math.abs(vb[1]) * c.P11 > vw + c.P11;
  o.base = inView(c, view(c, wx, 0.25, wz));
  const dcam = Math.hypot(wx - c.P[0], wz - c.P[2]), cheb = Math.max(Math.abs(rx), Math.abs(rz));
  const er = EDGE * (0.97 - 0.22 * wNoise(wx * 0.09, wz * 0.09));
  const edge = inner ? 1 : 1 - sstep(er - 0.25 * EDGE, er, dcam);
  const kind = Math.floor(meta[i * 4 + 2]), rb = fract(meta[i * 4 + 2]);
  const hsh = wHash(off[i * 4] * 1.37, off[i * 4 + 1] * 1.37), cr = fract(meta[i * 4 + 3] * 61.7);
  const t = {};
  if (MODE === 'hard') {
    // before the fade: hash below the thinning, or clump random above the edge -> gone
    t['inner thinning'] = inner && hsh < sstep(RI * 0.7, RI * 1.5, dcam) ? 0 : 1;
    t['tile wrap'] = hsh < sstep(0.86, 0.98, cheb / tileR) ? 0 : 1;
    t['far thinning'] = hsh < sstep(9, 24, dcam) * 0.55 ? 0 : 1;
    t['ragged edge'] = cr > edge ? 0 : 1;
  } else {
    // as the shader (FADE_FN): the distance at which the hard test would drop this blade,
    // from the inverse of its smoothstep, never sooner than half a band past the start of
    // the ramp; the blade fades linearly over B metres centred there. The wrap fade stays
    // inside the hard test's band.
    const fadeTo = (d) => clamp01((d - dcam) / B + 0.5);
    t['inner thinning'] = inner ? fadeTo(RI * 0.7 + Math.max(RI * 0.8 * isst(hsh), B / 2)) : 1;
    t['far thinning'] = hsh < 0.55 ? fadeTo(9 + Math.max(15 * isst(hsh / 0.55), B / 2)) : 1;
    t['tile wrap'] = clamp01(((0.92 + 0.06 * isst(hsh)) * tileR - cheb) / (0.06 * tileR));
    t['ragged edge'] = inner ? 1 : fadeTo(er - 0.25 * EDGE + Math.max(0.25 * EDGE * isst(1 - cr), B / 2));
  }
  o.t = t;
  const flowerGone = kind > 1.5 && wNoise(wx * 0.15, wz * 0.15) < 0.55; // fixed to the ground
  // skipped early, or at the camera behind the near plane
  o.s = flowerGone || o.early || vw < 0.05 ? 0 : Math.min(...Object.values(t));
  // size on screen: height × max(width, 1 px), as the shader builds it
  const dens = sstep(0.15, 0.5, wFbm3(wx * 0.08, wz * 0.08));
  let h = 0.45 * Math.abs(off[i * 4 + 3]) * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wx * 0.35, wz * 0.35));
  if (kind > 1.5) h = 0.42 * Math.abs(off[i * 4 + 3]) * (0.8 + 0.4 * dens);
  if (dens < 0.02 && kind < 1.5 && rb < 0.6) h = 0;
  h *= 0.6 + 0.4 * edge;
  const w = 0.024 * (0.75 + 0.5 * rb) * 0.6 * (1 + sstep(6, 22, dcam) * 1.2) * (1.6 - 0.6 * edge);
  const d = Math.max(vw, 0.3);
  o.px = ((h * c.pxm) / d) * Math.max((w * c.pxm) / d, 1);
}

// ---- one comb clump (far grass) ----
function comb(c, i, o) {
  const [rx, rz] = wrapPos(coff[i * 4], coff[i * 4 + 1], c.cC[0], c.cC[1], RC);
  const wx = c.cC[0] + rx, wz = c.cC[1] + rz, dcam = Math.hypot(wx - c.P[0], wz - c.P[2]);
  const cheb = Math.max(Math.abs(rx), Math.abs(rz)), rnd = coff[i * 4 + 2], rr = fract(rnd * 61.7);
  const er = EDGE * (0.97 - 0.22 * wNoise(wx * 0.09, wz * 0.09));
  const eo = REACH * (0.96 - 0.22 * wNoise(wx * 0.05 + 3.7, wz * 0.05 + 3.7));
  const ratio = c.P[1] / Math.max(dcam, 0.5);
  const dens = sstep(0.15, 0.5, wFbm3(wx * 0.08, wz * 0.08));
  const outer = (1 - sstep(eo - 12, eo, dcam)) * (1 - sstep(0.88, 0.98, cheb / RC));
  const t = {};
  if (MODE === 'hard') {
    const take = sstep(er - 0.25 * EDGE, er, dcam), steep = 1 - sstep(0.12, 0.25, ratio);
    const keep = rr <= take * outer * steep * (0.2 + 0.8 * dens) ? 1 : 0;
    // name the test that is closest to its switch
    t['take-over'] = rr <= take ? 1 : 0; t['steep view'] = rr <= steep ? 1 : 0; t['outer end'] = keep;
    o.s = keep;
  } else {
    // as the shader: per-comb distances as for the blades; the steep test fades in its own
    // ratio, by 0.03; the patch density is fixed to the ground and stays a hard test on a
    // second random
    t['take-over'] = clamp01((dcam - (er - 0.25 * EDGE + Math.max(0.25 * EDGE * isst(rr), B / 2))) / B + 0.5);
    t['outer end'] = Math.min(clamp01((eo - 12 + Math.min(12 * isst(1 - rr), 12 - B / 2) - dcam) / B + 0.5),
      clamp01(((0.93 + 0.05 * isst(rr)) * RC - cheb) / (0.05 * RC)));
    t['steep view'] = clamp01((0.12 + 0.13 * isst(1 - rr) - ratio) / 0.03 + 0.5);
    o.s = fract(rnd * 29.7) <= 0.2 + 0.8 * dens ? Math.min(...Object.values(t)) : 0;
  }
  o.t = t;
  o.base = inView(c, view(c, wx, 0.2, wz));
  const h = 0.45 * coff[i * 4 + 3] * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wx * 0.35, wz * 0.35)) * (0.3 + 0.7 * outer);
  const d = Math.max(view(c, wx, 0, wz)[2], 0.3);
  o.px = ((h * c.pxm) / d) * ((h * 1.4 * c.pxm) / d);
}

// ---- camera paths, 3 s each; the horse runs along +x ----
const SHOTS = {
  'chase, trot 4 m/s': (t) => [[4 * t - 6, 2, 0.5], [4 * t, 1.2, 0], 38],
  'side, canter 7 m/s': (t) => [[7 * t + 0.6, 0.9, 4.2], [7 * t + 0.2, 1.1, 0], 32],
  'chase, gallop 13 m/s': (t) => [[13 * t - 6, 2, -1.8], [13 * t, 1.2, 0], 34],
  'orbit 30°/s': (t) => { const a = (30 * t * Math.PI) / 180; return [[12 * Math.cos(a), 3, 12 * Math.sin(a)], [0, 1, 0], 38]; },
  'camera rising 2→8 m': (t) => [[-14, 2 + 2 * t, 3], [0, 1, 0], 38],
};
const SECS = 3, N = SECS * FPS, per = (x) => Math.round(x / SECS);
console.log(`grass pop check: ${MODE === 'hard' ? 'hard on/off (as before the fade)' : `fade over ${B} m${B === 3 ? ' (as World.js)' : ''}`}, ${FPS} fps, medium (76k blades, ${CC} combs), ${W}×${H}`);
console.log('a pop: a blade or comb whose drawn share changes by more than 20 % in one frame, base in view\n');
console.log('shot                    pops/s  popped px/s   comb pops/s  comb px/s   blades drawn  cover px    popped px/s by cause');
for (const [name, path] of Object.entries(SHOTS)) {
  if (ONLY && !name.includes(ONLY)) continue;
  const st = { pops: 0, px: 0, cpops: 0, cpx: 0, drawn: 0, cover: 0, cause: {} };
  let prevB = null, prevC = null;
  for (let k = 0; k <= N; k++) {
    const [P, T, fov] = path(k / FPS), c = camera(P, T, fov);
    const curB = new Array(COUNT), curC = new Array(CC);
    for (let i = 0; i < COUNT; i++) { const o = {}; blade(c, i, o); curB[i] = o; if (o.s > 0) { st.drawn++; st.cover += o.s * o.px; } }
    for (let i = 0; i < CC; i++) { const o = {}; comb(c, i, o); curC[i] = o; }
    if (prevB) {
      for (const [prev, cur, isComb] of [[prevB, curB, false], [prevC, curC, true]]) {
        for (let i = 0; i < cur.length; i++) {
          const a = prev[i], b = cur[i];
          if (!(a.base && b.base) || Math.abs(b.s - a.s) <= 0.2) continue;
          const px = Math.max(a.px, b.px);
          if (isComb) { st.cpops++; st.cpx += px; } else { st.pops++; st.px += px; }
          const why = Object.keys(b.t).reduce((m, key) => (Math.abs(b.t[key] - a.t[key]) > Math.abs(b.t[m] - a.t[m]) ? key : m));
          const key = (isComb ? 'comb ' : '') + why;
          st.cause[key] = (st.cause[key] || 0) + px;
        }
      }
    }
    prevB = curB; prevC = curC;
  }
  const causes = Object.entries(st.cause).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${per(v)}`).join(', ') || '-';
  console.log(`${name.padEnd(22)} ${String(per(st.pops)).padStart(7)} ${String(per(st.px)).padStart(12)} ${String(per(st.cpops)).padStart(13)} ${String(per(st.cpx)).padStart(10)} ${String(Math.round(st.drawn / (N + 1))).padStart(14)} ${String(Math.round(st.cover / (N + 1))).padStart(10)}    ${causes}`);
}
