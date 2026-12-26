// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Far-field check: how even the field looks from near to far, in numbers.
//
// What it is for. Putting numbers on how the field's brightness, colour and
// texture change with the distance from the camera, so that the ground, the
// blades and the far combs can be compared layer with layer and change with
// change. A step in "fine" from one band to the next is a seam where a layer
// of grass ends. Written for docs/research/far-field.md (proposal 0); the
// numbers under that document's "What was built: proposals 0, 1, 2 and 6"
// are from this tool.
//
// How it is run. By hand, after a build. No make target and no CI job runs
// it.
//
//   npm run build && node tools/far-field-check.mjs
//   options: --quality low,medium,high
//            --time 0.045,0.25,0.5 (the panel's "Time of day")
//            --size 1280x720             --dist dist (the build to serve)
//            --json file (every number, and "fine" and L in 2 m steps)
//            --frames dir (the frames as PNG files)   --no-run (stations only)
//            --hide blades,combs (the plain without those layers, to compare
//            a layer with what lies under it)
//            --heading 25,155 (degrees between the view and the sun's bearing)
//   CHROMIUM=/path/to/chromium uses that browser instead of Playwright's own.
//
// The idea. It serves the production build, loads the page in headless
// Chromium (software WebGL) once per quality, hides the horse, turns the film
// grain and the vignette off, and renders fixed camera stations at three
// heights, toward and away from the sun, at several times of day. The page's
// own loop has stopped by then: every frame is rendered on request, with the
// camera and the wind's clock set from here, and two runs give the same
// numbers to the last digit (docs/IMPROVEMENTS.md, "Far-field evidence set").
// Each frame is cut into bands of ground distance (the horizontal distance
// from the camera to the point where a pixel's ray meets the flat ground; a
// ray at or above the horizon has none, so the sky and the hills above the
// horizon are left out), and for each band it prints:
//   L       mean luminance (Rec. 709 weights on the 0-255 display values) and
//           the mean colour
//   sd      standard deviation of the luminance: everything, gradients
//           included
//   tint    standard deviation of the balance of red and green,
//           100 (R - G) / (R + G + B): colour apart from brightness, such as
//           stands and swales hundreds of metres across, which the three
//           measures below are too small to see
//   fine    mean difference between horizontally adjacent pixels: blade-scale
//           texture
//   mid     the same between adjacent 4x4 pixel blocks: clumps
//   coarse  the same between adjacent 16x16 pixel blocks: stands, patches,
//           gusts
//   still   mean change of a pixel between two frames 1/60 s apart, camera
//           fixed: the wind
//   run     the same with the camera moving forward at 12 m/s; far away a
//           forward move shifts the ground by less than a pixel, so what
//           "run" adds to "still" there is shimmer
//
// What it leaves out. It measures, it does not pass or fail: it holds no
// limit, and it stops with an error only when it cannot run. It does not
// time a frame. It does not look at the horse: the horse and its hair are
// hidden, and the camera stands 6 m from their place and looks away from it.

import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decodePng } from '../tests/baseline.mjs';

// The command line. opt() and flag() take what they find out of args, so
// whatever is left afterwards is an argument the tool does not know.
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
const flag = (k) => { const i = args.indexOf(k); if (i >= 0) args.splice(i, 1); return i >= 0; };
const QUALITIES = opt('--quality', 'low,medium,high').split(',');
const TIMES = opt('--time', '0.045,0.25,0.5').split(',').map(Number);
const [W, H] = opt('--size', '1280x720').split('x').map(Number);
const DIST = opt('--dist', 'dist'), JSON_OUT = opt('--json', ''), FRAMES = opt('--frames', '');
const RUN = !flag('--no-run');
const HIDE = opt('--hide', '').split(',').filter(Boolean);
const OFFS = opt('--heading', '25,155').split(',').map(Number);
for (const h of HIDE) if (h !== 'blades' && h !== 'combs') throw new Error(`--hide takes blades and combs, not ${h}`);
if (args.length) throw new Error(`unknown argument ${args[0]}`);

// Where the build is served, and the switches that make Chromium draw WebGL
// in software.
const PORT = 4175, BASE = `http://127.0.0.1:${PORT}/`;
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const FOV = 38; // the orbit camera's (src/main.js)
// Camera stations: height (m) and pitch (°). "eye" is a person standing;
// "rise" is the widest orbit at 12 m (it reaches from 14 m to about 340 m);
// "top" looks down from 25 m onto 18-87 m, across every quality's blade and
// comb ends.
const STATIONS = [
  { name: 'eye', h: 1.6, pitch: -6 },
  { name: 'rise', h: 12, pitch: -21 },
  { name: 'top', h: 25, pitch: -35 },
];
// degrees between the view and the sun's bearing: backlit grass and the
// haze's glow, or front-lit grass near the shadow-hiding hotspot
const HEADINGS = OFFS.map((off) => ({ name: off === 25 ? 'toward the sun' : off === 155 ? 'away from the sun' : `${off}° from the sun`, off }));
const AHEAD = 6; // the camera stands this far from the (hidden) horse, looking away from it
const EDGES = [3, 8, 16, 24, 32, 45, 60, 90, 180, 400, 1400]; // band edges, m
const STEP = 2, PROFILE_TO = 120; // the profile in the JSON file: 2 m steps out to 120 m
const SPEED = 12, RUN_FRAMES = 6, STILL_FRAMES = 4, T0 = 20; // the run: m/s, frames; the wind's clock at the first frame

// the band of a ground distance: its place in EDGES (-1: sky, or nearer or
// further than the bands)
const bandOf = (d) => { if (!(d >= EDGES[0]) || d >= EDGES.at(-1)) return -1; let b = 0; while (d >= EDGES[b + 1]) b++; return b; };

// a number for a column of the table, w characters wide; a dash where a band
// has none
const num = (v, w, digits = 1) => (v == null ? '-' : v.toFixed(digits)).padStart(w);

// The main run: serve the build, then for each quality a page, for each time
// of day a sun, and for each heading and station a frame, its numbers and
// its table. A sequence of frames follows where the run is measured.
//
// start vite directly (not via npx) so killing it really stops the server
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--outDir', DIST], { stdio: ['ignore', 'ignore', 'inherit'] });
const results = [];
let browser;
try {
  // the server needs a moment to come up: ask twice a second, for half a
  // minute
  for (let i = 0; ; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch {}
    if (i === 60) throw new Error(`no page at ${BASE}: run "npm run build" first`);
    await sleep(500);
  }
  if (FRAMES) mkdirSync(FRAMES, { recursive: true });
  browser = await chromium.launch({ args: ARGS, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  // a station's ground distances hold for every quality and time of day
  const dists = STATIONS.map(distances);
  for (const quality of QUALITIES) {
    // The page: a second's pre-roll with the horse standing (?sim=1&gait=0),
    // which then moves no more (?freeze), no flies, and one frame of the
    // page's own before its loop ends (?still).
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.error(`${quality}: pageerror: ${e.message}`));
    await page.goto(`${BASE}?quality=${quality}&sim=1&gait=0&freeze&still&flies=0`);
    await page.waitForFunction(() => window.__stillDone === true, null, { timeout: 600000 });
    // the page's own loop has stopped (?still); from here every frame is
    // rendered on request. Set up in the page: grain and vignette off, the
    // horse and what --hide names out of sight, and two functions on
    // window.__far, one for the time of day and one for a frame.
    const info = await page.evaluate((hide) => {
      const a = window.__app, grade = a.composer.passes.find((p) => p.uniforms && p.uniforms.uGrain);
      grade.uniforms.uGrain.value = 0;
      grade.uniforms.uVignette.value = 0;
      a.horse.group.visible = false;
      a.hair.group.visible = false;
      if (hide.includes('blades')) a.world.grass.visible = false;
      if (hide.includes('combs')) a.world.farGrass.visible = false;
      const at = a.horse.group.position.clone();
      window.__far = {
        time(t) {
          a.state.timeOfDay = t;
          a.world.setTimeOfDay(t);
          a.applyExposure();
          return a.world.sunDir.toArray();
        },
        // the camera `ahead` metres from the horse along `bearing` (radians
        // from +z toward +x), looking that way
        shot(ahead, bearing, h, pitch, time) {
          const dx = Math.sin(bearing), dz = Math.cos(bearing), c = a.camera;
          c.position.set(at.x + dx * ahead, h, at.z + dz * ahead);
          c.rotation.set(pitch, Math.atan2(-dx, -dz), 0, 'YXZ');
          c.fov = 38;
          c.updateProjectionMatrix();
          c.updateMatrixWorld();
          a.world.time = time;
          a.world.update(0, at, at, c);
          a.composer.render();
          return a.renderer.domElement.toDataURL('image/png');
        },
      };
      return { reach: a.world.grassField.REACH, w: a.renderer.domElement.width, h: a.renderer.domElement.height };
    }, HIDE);
    if (info.w !== W || info.h !== H) throw new Error(`the canvas is ${info.w}x${info.h}, not ${W}x${H}`);
    // GRASS_END in src/world/World.js puts the blades' ragged end at 0.82 to
    // 0.97 of their reach
    const ends = `blades end at ${(0.82 * info.reach).toFixed(0)}-${(0.97 * info.reach).toFixed(0)} m`;
    // one frame from a station, decoded; with a file name it is kept as well
    const shot = async (st, bearing, ahead, time, file) => {
      const url = await page.evaluate(([ahead, bearing, h, pitch, time]) => window.__far.shot(ahead, bearing, h, pitch, time), [ahead, bearing, st.h, (st.pitch * Math.PI) / 180, time]);
      const png = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
      if (FRAMES && file) writeFileSync(join(FRAMES, `${file}.png`), png);
      return decodePng(png);
    };
    for (const [ti, time] of TIMES.entries()) {
      const sun = await page.evaluate((t) => window.__far.time(t), time);
      // the sun's bearing (radians from +z toward +x) and its height, °
      const sunBearing = Math.atan2(sun[0], sun[2]), elev = (Math.asin(sun[1]) * 180) / Math.PI;
      for (const [hi, heading] of HEADINGS.entries())
        for (const [si, st] of STATIONS.entries()) {
          const bearing = sunBearing + (heading.off * Math.PI) / 180;
          const m = measure(await shot(st, bearing, AHEAD, T0, `${quality}-${time}-${st.name}-${heading.off}`), dists[si]);
          // the frame-to-frame change: at the first time of day, away from
          // the sun, not from the top
          let still = null, run = null;
          if (RUN && ti === 0 && hi === 1 && st.name !== 'top') {
            // both start from the frame just measured; b moves the camera
            // forward by SPEED / 60 m a frame
            const a = [m.Y], b = [m.Y];
            for (let k = 1; k < STILL_FRAMES; k++) a.push(luminance(await shot(st, bearing, AHEAD, T0 + k / 60)));
            for (let k = 1; k < RUN_FRAMES; k++) b.push(luminance(await shot(st, bearing, AHEAD + (k * SPEED) / 60, T0 + k / 60)));
            still = change(a, dists[si]);
            run = change(b, dists[si]);
          }
          table(`${quality} (${ends}), time ${time} (sun ${elev.toFixed(0)}° up), ${st.name} (${st.h} m up, ${-st.pitch}° down), ${heading.name}`, m.bands, still, run);
          results.push({ quality, reach: info.reach, time, sunElevation: elev, station: st.name, heading: heading.off, bands: m.bands.map((b, i) => ({ ...b, still: still?.[i] ?? null, run: run?.[i] ?? null })), profile: m.profile });
        }
    }
    await page.close();
  }
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ size: [W, H], fov: FOV, stations: STATIONS, headings: HEADINGS, edges: EDGES, results }, null, 1));
} finally {
  await browser?.close();
  server.kill();
}

// The ground distance (m) of every pixel of a station's frame: how far from
// the camera, measured along the ground, the pixel's ray meets the flat
// ground. It follows from the station's height and pitch and the camera's
// field of view alone, so it is worked out once for a station and serves
// every frame taken there. A ray at or above the horizon gets Infinity.
function distances(st) {
  const p = (st.pitch * Math.PI) / 180, th = Math.tan((FOV * Math.PI) / 360), asp = W / H;
  const d = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const yn = 1 - ((y + 0.5) / H) * 2;
    const dy = Math.sin(p) + yn * th * Math.cos(p), dz = Math.cos(p) - yn * th * Math.sin(p);
    for (let x = 0; x < W; x++) {
      const dx = (((x + 0.5) / W) * 2 - 1) * th * asp;
      d[y * W + x] = dy < -1e-5 ? (st.h * Math.hypot(dx, dz)) / -dy : Infinity;
    }
  }
  return d;
}

// One frame's numbers. A single pass over the pixels adds up, per band, the
// luminance and its square, the colour, the tint and its square, and the
// difference to the pixel on the right where that pixel is ground too. The
// same pass fills the profile, in steps of STEP metres out to PROFILE_TO.
// The means and the standard deviations come from the sums afterwards. The 1
// in the tint's divisor keeps a black pixel from dividing by nought. The
// luminance is handed back as well, as the first frame of a sequence.
function measure(img, dist) {
  const Y = luminance(img), c = img.data;
  const acc = EDGES.slice(1).map(() => ({ n: 0, y: 0, yy: 0, r: 0, g: 0, b: 0, t: 0, tt: 0, f: 0, fn: 0 }));
  const prof = Array.from({ length: Math.ceil(PROFILE_TO / STEP) }, () => ({ n: 0, y: 0, f: 0, fn: 0 }));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, d = dist[i], b = bandOf(d);
      const df = x + 1 < W && Number.isFinite(dist[i + 1]) ? Math.abs(Y[i + 1] - Y[i]) : -1;
      if (d < PROFILE_TO) {
        const p = prof[Math.floor(d / STEP)];
        p.n++; p.y += Y[i];
        if (df >= 0) { p.f += df; p.fn++; }
      }
      if (b < 0) continue;
      const a = acc[b];
      const t = (100 * (c[i * 3] - c[i * 3 + 1])) / (c[i * 3] + c[i * 3 + 1] + c[i * 3 + 2] + 1);
      a.n++; a.y += Y[i]; a.yy += Y[i] * Y[i]; a.r += c[i * 3]; a.g += c[i * 3 + 1]; a.b += c[i * 3 + 2]; a.t += t; a.tt += t * t;
      if (df >= 0) { a.f += df; a.fn++; }
    }
  const bands = acc.map((a, b) => ({
    from: EDGES[b], to: EDGES[b + 1], share: a.n / (W * H),
    L: a.n ? a.y / a.n : null, rgb: a.n ? [a.r / a.n, a.g / a.n, a.b / a.n] : null,
    sd: a.n ? Math.sqrt(Math.max(a.yy / a.n - (a.y / a.n) ** 2, 0)) : null,
    tint: a.n ? Math.sqrt(Math.max(a.tt / a.n - (a.t / a.n) ** 2, 0)) : null, fine: a.fn ? a.f / a.fn : null,
  }));
  blockContrast(Y, dist, 4, bands, 'mid');
  blockContrast(Y, dist, 16, bands, 'coarse');
  const profile = prof.map((p, i) => ({ from: i * STEP, L: p.n ? p.y / p.n : null, fine: p.fn ? p.f / p.fn : null }));
  return { bands, profile, Y };
}

// A frame's luminance per pixel: Rec. 709 weights on the 0-255 display
// values. decodePng gives three bytes a pixel.
function luminance(img) {
  const Y = new Float32Array(W * H), c = img.data;
  for (let i = 0; i < W * H; i++) Y[i] = 0.2126 * c[i * 3] + 0.7152 * c[i * 3 + 1] + 0.0722 * c[i * 3 + 2];
  return Y;
}

// "mid" and "coarse": the mean difference between horizontally adjacent
// blocks of s x s pixels, per band (a block's band is that of its centre;
// blocks touching the sky are left out). It writes the result into each
// band of out under key.
function blockContrast(Y, dist, s, out, key) {
  const bw = Math.floor(W / s), bh = Math.floor(H / s), m = new Float32Array(bw * bh), band = new Int8Array(bw * bh);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      let sum = 0;
      for (let y = by * s; y < by * s + s; y++) for (let x = bx * s; x < bx * s + s; x++) sum += Y[y * W + x];
      m[by * bw + bx] = sum / (s * s);
      const top = dist[by * s * W + bx * s + (s >> 1)];
      band[by * bw + bx] = Number.isFinite(top) ? bandOf(dist[(by * s + (s >> 1)) * W + bx * s + (s >> 1)]) : -1;
    }
  const sum = out.map(() => 0), n = out.map(() => 0);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx + 1 < bw; bx++) {
      const b = band[by * bw + bx];
      if (b < 0 || band[by * bw + bx + 1] < 0) continue;
      sum[b] += Math.abs(m[by * bw + bx + 1] - m[by * bw + bx]);
      n[b]++;
    }
  out.forEach((o, b) => (o[key] = n[b] ? sum[b] / n[b] : null));
}

// "still" and "run": the mean change of a pixel from one frame to the next,
// per band. frames holds the luminance of the frames of one sequence.
function change(frames, dist) {
  const sum = EDGES.slice(1).map(() => 0), n = EDGES.slice(1).map(() => 0);
  for (let k = 1; k < frames.length; k++)
    for (let i = 0; i < W * H; i++) {
      const b = bandOf(dist[i]);
      if (b < 0) continue;
      sum[b] += Math.abs(frames[k][i] - frames[k - 1][i]);
      n[b]++;
    }
  return sum.map((s, b) => (n[b] ? s / n[b] : null));
}

// One station's table: a row for each band. still and run are null for a
// station without sequences, and their columns are then left off.
function table(title, bands, still, run) {
  console.log(`\n${title}`);
  console.log(`  band, m     frame   L   colour         sd  tint   fine   mid  coarse${still ? '  still   run' : ''}`);
  bands.forEach((b, i) => {
    if (b.share < 0.002) return; // a sliver of the frame
    const rgb = b.rgb.map((v) => Math.round(v).toString().padStart(3)).join(' ');
    console.log(
      `  ${`${b.from}-${b.to}`.padEnd(9)} ${num(b.share * 100, 5)} % ${num(b.L, 4, 0)}  ${rgb}  ${num(b.sd, 5)} ${num(b.tint, 5, 2)} ${num(b.fine, 6, 2)} ${num(b.mid, 5, 2)} ${num(b.coarse, 6, 2)}` +
        (still ? ` ${num(still[i], 6, 2)} ${num(run[i], 5, 2)}` : ''),
    );
  });
}
