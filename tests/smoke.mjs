// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The browser smoke test: the built page, loaded in a real browser.
//
// What it is for. The other checks run the modules under Node. This one shows
// that the page as built starts in a browser, draws the horse and looks as it
// did. It fails on any page error, console error or Content-Security-Policy
// violation, on a missing policy, if the horse never appears, or if a frame
// differs too much from its baseline.
//
// How it is run. `npm run test:smoke` after a build, which is what `make smoke`
// and CI do. It serves the production build with `vite preview` and loads the
// page in headless Chromium with software WebGL. UPDATE_BASELINES=1 writes the
// baselines instead of comparing. The baselines are rendered on the CI
// machine, so a frame can differ on another one: README.md, "Checks and
// publishing", says how a change to the look brings new baselines with it.
//
// The idea. Four passes, each a visitor the page has to serve:
//   1. a browser without WebGL 2 gets the loader's message, not a blank page;
//   2. a computer runs a short canter and renders one frame, with the horse
//      mesh from the file the build baked (tools/bake.mjs);
//   3. a phone starts at low quality with the on-screen controls, and a tap on
//      "faster" takes over from the demo tour. It bakes the mesh in its worker
//      (?bakefile=0), then a reload loads it from the cache (IndexedDB);
//   4. a browser that reports the smallest limits, as Firefox does with
//      resist fingerprinting on, gets the whole scene, the horse's coat with
//      its markings included: every shader program the page builds fits in
//      the 8 rows of varyings such a browser allows.
// Each pass leaves a screenshot in smoke-screenshots/ (1-no-webgl2.png,
// 2-computer.png, 3-phone.png, 4-smallest-limits.png; a pass that throws
// leaves <name>-failed.png). CI keeps them as the run's "smoke-screenshots"
// artifact.
// The rendered frames of passes 2 and 3 (without the page's overlays) are
// compared with tests/baselines/*.png, shrunk by block averaging; a frame that
// differs too much fails the test and leaves <name>-candidate.png and
// <name>-diff.png next to the screenshots, and the candidate goes into the log
// as base64 (tools/baselines-from-log.mjs turns a CI log back into baselines).
//
// What it leaves out. It looks at one frame a pass, drawn by software WebGL,
// so it says nothing about how fast the page runs or how the horse moves. The
// motion is checked under Node, by tools/motion-check.mjs and
// tools/freeform-check.mjs. Pass 4 runs in Chromium, which links a program
// whatever limit the page was told, so it counts the rows instead of waiting
// for a refusal: tests/support/varying-rows.mjs counts as Firefox does, and
// docs/research/far-field.md, "The varying rows of each program", has the
// run in a real Firefox that the count was checked against. The frame of
// pass 4 is not compared with a baseline. The PNG reading and the comparing
// are in tests/baseline.mjs.
//
// How it is laid out. The settings first, then the four passes, then the
// helpers the passes call: freshPage, watch, checkFrame, shoot and
// smallestLimits.
import { chromium, devices } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { compare, decodePng, encodePng, shrink } from './baseline.mjs';
import { varyingRows } from './support/varying-rows.mjs';

// The run's settings and its state: the server, the browser profile, the
// folder of screenshots and the list of what went wrong.
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}/`;
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// start vite directly (not via npx) so killing it really stops the server
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'inherit', 'inherit'] });
// passes 2 and 3 share a browser profile; the file the computer loads is not
// stored, so the phone still bakes, and its reload finds that bake stored
const profile = mkdtempSync(join(tmpdir(), 'horse-smoke-'));
const SHOTS = 'smoke-screenshots';
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS);
const errors = [];
let browser, ctx;
let open = null; // the running pass's page and name, for a screenshot if it throws

// The limits of the comparison. A frame fails when more than `share` of its
// cells differ by more than `level` (of 255) in a channel, for either limit,
// or when the mean difference is above MAX_MEAN. Two measurements to read them
// against. Between local runs (film grain, an ear flick, grass in the wind)
// 0.3 % of the computer frame's cells differ by more than 8 and 0.1 % by more
// than 24, with a mean of 0.5; the phone frame about none. A chestnut coat 12
// levels lighter moves 7.6 % of the computer frame's cells by more than 8
// (mean 1.2).
const BASELINES = 'tests/baselines';
const LIMITS = [
  { level: 8, share: 0.02 }, // a shift of colour or light over a larger area
  { level: 24, share: 0.005 }, // a change of shape in a small one
];
const MAX_MEAN = 2;
const UPDATE = process.env.UPDATE_BASELINES === '1';
// the HUD, the panel and the touch controls are hidden for the frame: their
// text depends on the machine's fonts
const OVERLAYS = '#hud, .lil-root, #touch';
// The rows of varyings Firefox reports with resist fingerprinting on, as
// measured in Firefox 162 (docs/research/far-field.md).
const SMALLEST_VARYING_ROWS = 8;

// The run. Everything that goes wrong is collected in `errors`, so one run
// reports all of it, and the server and the profile are cleared away whatever
// happens.
try {
  // wait for the server to answer, for up to half a minute
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) break;
    } catch {}
    await sleep(500);
  }

  // 1. no WebGL 2: the loader says why instead of hanging
  const bare = await freshPage('no WebGL 2', '1-no-webgl2');
  await bare.addInitScript(() => delete window.WebGL2RenderingContext);
  await bare.goto(BASE);
  await bare.waitForSelector('#problem:not([hidden])', { timeout: 30000 });
  const message = await bare.evaluate(() => document.getElementById('problem').innerText);
  console.log('smoke, no WebGL 2:', JSON.stringify(message.split('\n').filter(Boolean).slice(0, 2)));
  if (!/WebGL 2/.test(message)) errors.push(`no WebGL 2: the message does not say why: ${message}`);
  await shoot(bare, open.name);
  open = null;
  await browser.close();
  browser = null;

  // 2. computer: a short canter, one frame
  ctx = await chromium.launchPersistentContext(profile, { args: ARGS, viewport: { width: 640, height: 360 } });
  const page = await ctx.newPage();
  await watch(page, 'computer');
  open = { page, name: '2-computer' };
  await page.goto(`${BASE}?quality=low&sim=1.5&gait=3&cam=cinematic&shot=0&freeze&still&sweat=0.6&dirt=0.5`);
  await page.waitForFunction(() => window.__stillDone === true, null, { timeout: 240000 });
  const info = await page.evaluate(() => {
    const { horse, loco } = window.__app;
    let nan = 0;
    for (const b of horse.skeleton.bones) for (const e of b.matrixWorld.elements) if (!Number.isFinite(e)) nan++;
    return { verts: horse.geometry.attributes.position.count, mesh: window.__app.meshSource, gait: loco.gaitName, speed: loco.speed, nan };
  });
  // the panel's Gait dropdown must show the gait the page runs (?gait=3);
  // lil-gui refreshes listened controllers on its own animation frame
  const gaitShown = () =>
    page.evaluate(() => {
      const c = [...document.querySelectorAll('.lil-controller')].find((e) => e.querySelector('.lil-name')?.textContent === 'Gait');
      return c ? c.querySelector('select').selectedOptions[0]?.textContent ?? '(nothing)' : 'no Gait dropdown';
    });
  let shown = await gaitShown();
  for (let i = 0; i < 20 && shown !== 'Canter'; i++) shown = (await sleep(100), await gaitShown());
  const touchShown = await page.isVisible('#touch');
  // the built page carries its policy (vite.config.js, cspMeta)
  const policy = await page.evaluate(() => ({
    csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? '',
    referrer: document.querySelector('meta[name="referrer"]')?.content ?? '',
  }));
  if (!/^default-src 'none'; script-src 'self' 'sha256-/.test(policy.csp)) errors.push(`computer: no or unexpected Content-Security-Policy: "${policy.csp}"`);
  if (policy.referrer !== 'strict-origin-when-cross-origin') errors.push(`computer: referrer policy "${policy.referrer}"`);
  console.log('smoke, computer:', JSON.stringify({ ...info, dropdown: shown, touchControls: touchShown }));
  if (info.verts < 20000) errors.push(`mesh too small: ${info.verts} vertices`);
  if (info.mesh !== 'file') errors.push(`computer: the mesh came from ${info.mesh}, expected the baked file`);
  if (info.nan) errors.push(`${info.nan} non-finite bone matrix entries`);
  if (info.gait !== 'canter') errors.push(`expected canter, got ${info.gait}`);
  if (shown !== 'Canter') errors.push(`Gait dropdown shows ${shown}, expected Canter`);
  if (touchShown) errors.push('computer: the on-screen touch controls are shown');
  await checkFrame(page, open.name, 4);
  await shoot(page, open.name); // after the checks: the HUD names the canter
  open = null;
  await ctx.close();
  ctx = null;

  // 3. phone: low quality picked by itself, on-screen controls, a tap rides.
  // One frame only (?still): software WebGL takes over a second a frame at
  // this size, and every step of a tap would wait for one.
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  ctx = await chromium.launchPersistentContext(profile, { args: ARGS, ...pixel });
  const phone = await ctx.newPage();
  await watch(phone, 'phone');
  open = { page: phone, name: '3-phone' };
  await phone.goto(`${BASE}?still&bakefile=0`);
  await phone.waitForFunction(() => window.__stillDone === true, null, { timeout: 240000 });
  const before = await phone.evaluate(() => ({
    quality: window.__app.quality,
    mesh: window.__app.meshSource,
    demo: window.__app.state.demo,
    targetSpeed: window.__app.loco.targetSpeed,
  }));
  const controls = await phone.isVisible('#touch [data-hold="1"]');
  await checkFrame(phone, open.name, 8);
  await phone.tap('#touch [data-act="faster"]');
  const after = await phone.evaluate(() => {
    const { state, loco } = window.__app;
    const shows = (sel) => getComputedStyle(document.querySelector(sel)).display !== 'none';
    return { demo: state.demo, targetSpeed: loco.targetSpeed, keysHint: shows('#hud .keys'), touchHint: shows('#hud .touchkeys') };
  });
  console.log('smoke, phone:', JSON.stringify({ ...before, controls, after }));
  await shoot(phone, open.name); // after the tap: the HUD shows the touch hints
  open = null;
  if (before.quality !== 'low') errors.push(`phone: expected quality low, got ${before.quality}`);
  if (before.mesh !== 'bake') errors.push(`phone: the mesh came from ${before.mesh}, expected a bake (?bakefile=0)`);
  if (!before.demo) errors.push('phone: the demo tour was not running');
  if (!controls) errors.push('phone: the on-screen controls are not shown');
  if (after.demo || !(after.targetSpeed > before.targetSpeed))
    errors.push(`phone: after a tap on faster, demo ${after.demo} and target speed ${before.targetSpeed} → ${after.targetSpeed}; expected the demo off and a faster gait`);
  if (after.keysHint || !after.touchHint) errors.push('phone: the HUD shows the keyboard hints, not the touch hints');
  // the bake was stored: a reload takes it from the cache
  open = { page: phone, name: '3-phone-reload' };
  await phone.reload();
  await phone.waitForFunction(() => window.__stillDone === true, null, { timeout: 240000 });
  const again = await phone.evaluate(() => window.__app.meshSource);
  console.log('smoke, phone reload:', JSON.stringify({ mesh: again }));
  if (again !== 'cache') errors.push(`phone: after a reload the mesh came from ${again}, expected the cache`);
  open = null;
  await ctx.close();
  ctx = null;

  // 4. the smallest limits: the page raises no notice, and no program needs
  // more rows of varyings than the limit. The coat's program has to be among
  // those counted: vVein is a varying that only it has (src/horse/coat.js).
  const small = await freshPage('smallest limits', '4-smallest-limits');
  await small.addInitScript(smallestLimits, SMALLEST_VARYING_ROWS);
  await small.goto(`${BASE}?quality=low&nodemo&still`);
  await small.waitForFunction(() => window.__stillDone === true, null, { timeout: 240000 });
  const built = await small.evaluate(() => {
    const { renderer, scene, camera, support } = window.__app;
    renderer.compile(scene, camera); // also the programs this one frame did not need
    return { spoofed: support.spoofedLimits, notice: !document.getElementById('problem').hidden, programs: window.__programs };
  });
  const counted = built.programs.map((p) => varyingRows(p.vertex, p.fragment));
  const most = Math.max(0, ...counted.map((c) => c.rows));
  console.log('smoke, smallest limits:', JSON.stringify({ spoofed: built.spoofed, notice: built.notice, programs: counted.length, mostRows: most }));
  if (!built.spoofed) errors.push('smallest limits: the page did not see the limit it was told');
  if (built.notice) errors.push('smallest limits: the page raised a notice');
  if (!counted.length) errors.push('smallest limits: no shader program was seen');
  if (!counted.some((c) => c.varyings.some((v) => v.name === 'vVein'))) errors.push("smallest limits: the coat's program was not among those counted");
  for (const { rows, varyings } of counted) {
    if (rows <= SMALLEST_VARYING_ROWS) continue;
    const list = varyings.map((v) => `${v.type} ${v.name}`).join(', ');
    errors.push(`smallest limits: a program needs ${rows} rows of varyings, the limit is ${SMALLEST_VARYING_ROWS}: ${list}`);
  }
  await shoot(small, open.name);
  open = null;
} catch (e) {
  errors.push(String(e));
  if (open) await shoot(open.page, `${open.name}-failed`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (ctx) await ctx.close().catch(() => {});
  server.kill();
  rmSync(profile, { recursive: true, force: true });
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('smoke test passed');

// A pass that keeps nothing between loads gets a browser of its own, with
// one watched page that the run can photograph if the pass throws.
async function freshPage(pass, name) {
  browser = await chromium.launch({ args: ARGS });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await watch(page, pass);
  open = { page, name };
  return page;
}

// Collects what goes wrong in a page while a pass runs: an uncaught error, a
// console error or a policy violation fails the test even when the pass's own
// checks hold.
async function watch(page, pass) {
  page.on('pageerror', (e) => errors.push(`${pass}: pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${pass}: console.error: ${m.text()}`);
  });
  // report every policy violation by name, not only through the browser's
  // own console message
  await page.exposeFunction('__cspViolation', (v) => errors.push(`${pass}: CSP violation: ${v}`));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__cspViolation(`${e.effectiveDirective} blocked ${e.blockedURI || '(inline)'} at ${e.sourceFile}:${e.lineNumber}`),
    ),
  );
}

// Compares the frame the page shows with its baseline, or writes the baseline
// when UPDATE_BASELINES=1. `block` is the side of the blocks the frame is
// averaged over before it is compared.
async function checkFrame(page, name, block) {
  const show = (v) => page.evaluate(([sel, v]) => document.querySelectorAll(sel).forEach((e) => (e.style.visibility = v)), [OVERLAYS, v]);
  await show('hidden');
  let png;
  try {
    png = await page.screenshot({ animations: 'disabled', timeout: 60000 });
  } finally {
    await show('');
  }
  const frame = shrink(decodePng(png), block);
  const file = join(BASELINES, `${name}.png`);
  if (UPDATE) {
    mkdirSync(BASELINES, { recursive: true });
    writeFileSync(file, encodePng(frame));
    console.log(`smoke, baseline ${name}: written to ${file} (${frame.width}×${frame.height})`);
    return;
  }
  const levels = LIMITS.map((l) => l.level);
  const r = existsSync(file) ? compare(decodePng(readFileSync(file)), frame, levels) : { size: `no baseline ${file}` };
  const stats =
    r.size ??
    [
      `mean ${r.mean.toFixed(2)} (limit ${MAX_MEAN})`,
      ...LIMITS.map((l, j) => `${(r.over[j] * 100).toFixed(2)} % of cells over ${l.level} (limit ${l.share * 100} %)`),
      `max ${r.max}`,
    ].join(', ');
  const fails = r.size || r.mean > MAX_MEAN || LIMITS.some((l, j) => r.over[j] > l.share);
  console.log(`smoke, baseline ${name}: ${fails ? 'DIFFERS' : 'matches'}: ${stats}`);
  if (!fails) return;
  errors.push(`${name}: the frame does not match its baseline: ${stats}; see smoke-screenshots/${name}-candidate.png and -diff.png`);
  const candidate = encodePng(frame);
  writeFileSync(join(SHOTS, `${name}-candidate.png`), candidate);
  if (r.diff) writeFileSync(join(SHOTS, `${name}-diff.png`), encodePng(r.diff));
  // the run's artifact holds the same file; the log is for readers without it
  const b64 = candidate.toString('base64');
  const lines = b64.match(/.{1,4000}/g);
  lines.forEach((l, i) => console.log(`baseline-candidate ${name} ${i + 1}/${lines.length} ${l}`));
}

// A screenshot is for people to look at: one that fails is reported, not a
// failed test. CSS transitions are run to their end, so the loader's fade-out
// is over and the frame is the same every run.
async function shoot(page, name) {
  try {
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled', timeout: 60000 });
  } catch (e) {
    console.log(`smoke: no screenshot ${name}: ${e.message.split('\n')[0]}`);
  }
}

// Makes a page's browser one that reports the smallest limits. It runs in the
// page before the page's own modules: it answers the question for the number
// of varying vectors with `rows`, and it keeps the two sources of every
// program the page links in window.__programs. three.js deletes a shader once
// its program is linked, so the sources are noted as they go by.
function smallestLimits(rows) {
  const gl = WebGL2RenderingContext.prototype;
  const { getParameter, shaderSource, attachShader, linkProgram } = gl;
  const sources = new WeakMap(); // shader → its source
  const pairs = new WeakMap(); // program → { vertex, fragment }
  window.__programs = [];
  gl.getParameter = function (name) {
    return name === this.MAX_VARYING_VECTORS ? rows : getParameter.call(this, name);
  };
  gl.shaderSource = function (shader, source) {
    sources.set(shader, source);
    shaderSource.call(this, shader, source);
  };
  gl.attachShader = function (program, shader) {
    const stage = this.getShaderParameter(shader, this.SHADER_TYPE) === this.VERTEX_SHADER ? 'vertex' : 'fragment';
    pairs.set(program, { ...pairs.get(program), [stage]: sources.get(shader) });
    attachShader.call(this, program, shader);
  };
  gl.linkProgram = function (program) {
    window.__programs.push(pairs.get(program));
    linkProgram.call(this, program);
  };
}
