// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Measures what a frame of the built page costs and holds it to a budget.
//
// What it is for. Every addition to the scene costs something each frame:
// draw calls, triangles, script time. This counts them on the built page, the
// same way every time, so that a change which makes the page heavier shows as
// a number before it is merged, and one that goes over the budget fails.
//
// How it is run. After `npm run build`, from the repository's root:
//
//   node tools/perf-check.mjs                      (the build in dist/; exits 1 over a limit)
//   node tools/perf-check.mjs dist --against old   (the same, beside the build in old/)
//   node tools/perf-check.mjs --json perf.json     (also writes every number to a file)
//
//   CHROMIUM=/path/to/chromium uses that browser instead of Playwright's own.
//
// It prints a line for each quality level and scene, and with --against a
// second table of this build over the other. A build takes about a minute.
//
// The idea. The page has a hook that steps and draws one frame at a time
// (?capture and window.__captureStep, src/main.js), after a stretch that it
// steps without drawing (?sim). With them a run is the same frames every
// time: the horse standing, and the horse at a gallop, the camera in its
// usual place. The check reads three things.
//  * The renderer's own counts: draw calls and triangles over all the passes
//    of the frame, and how many strands of hair and blades of grass were
//    drawn. These are the same on every machine and in every run, to within
//    a strand of hair, and the limits on them are the budget's firm part.
//  * The script's time: what the page's own code spends in the frame, taken
//    round its four large parts (the horse's motion, the hair, the world, and
//    handing the frame to the renderer). A machine's speed is in it, so it is
//    held as a multiple of a fixed piece of arithmetic timed in the same
//    page before every frame (calibrate, below), which a slow machine or a
//    busy one slows by about as much. Both are the middle one of the frames'
//    values, so that a frame the machine was busy in does not count. The
//    limit is loose all the same: it is there for a loop that doubles the
//    script's work.
//  * The frame's whole time, drawn in software. No graphics card is at hand
//    here or in CI, so this is not a frame time anyone will see. It moves with
//    the cost of the shaders and with the pixels they fill, which nothing
//    else here measures, but also with the machine and its load. It is
//    printed, and compared only between two builds in one run (--against),
//    where the two take turns scene by scene, so that both meet the same
//    machine.
//
// Drawing in software is what takes the time: a frame of two million
// triangles takes one to two seconds here and over five in CI
// (docs/research/render-perf.md, section 7). So only the first few frames of
// a scene are drawn, for the third number. For the frames after them the
// check turns the context's draw calls into calls that do nothing. The page's
// script does all of its work in such a frame, the renderer's included: it
// culls, sorts, sets its uniforms and counts what it would have drawn. Only
// the drawing itself, which is not the script's work, is left out, and the
// first two numbers are taken there.
//
// What it leaves out. A graphics card: its frame times come from the page's
// own overlay (the F key) on a real device, and docs/research/render-perf.md
// keeps what was measured that way. One camera and two scenes stand for the
// whole page. Loading time is not measured.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

// The run: the builds, the frames and the page's size. The size is the smoke
// test's, 640 x 360.
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : null);
const AGAINST = option('--against');
const JSON_FILE = option('--json');
const DIST = args[0] ?? 'dist';
const PORT = 4176;
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const QUALITIES = ['low', 'medium', 'high'];
// A scene is a gait (0 stands, 4 gallops) and the seconds the page steps
// without drawing before the first frame, while the hair settles. Then come
// WARM frames that are not counted, which is when the last shaders compile,
// DRAWN frames that are drawn and timed whole, and DRY frames whose draw
// calls do nothing, for the counts and the script's time. A frame is 1/60 s
// of the page's time.
const SCENES = [
  { name: 'stand', gait: 0, sim: 0.5 },
  { name: 'gallop', gait: 4, sim: 2 },
];
const WARM = 1, DRAWN = 3, DRY = 24;
// What a WebGL2 context draws with. three.js calls them on the context each
// time, so replacing them there reaches every pass.
const DRAW_CALLS = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements'];

// The budget. `calls` and `triangles` are the most a frame may have in either
// scene, about a tenth over what docs/research/render-perf.md records for the
// day the limit was set (section 7, "The performance check"). `script` is the
// most the script's time may be, in calibration units: twice the 0.16 that
// was recorded there.
// A limit moves only with a measurement in that document, in the commit that
// moves it.
const LIMITS = {
  low: { calls: 92, triangles: 1_110_000, script: 0.32 },
  medium: { calls: 104, triangles: 1_900_000, script: 0.32 },
  high: { calls: 117, triangles: 2_550_000, script: 0.32 },
};
// With --against: how much slower than the other build a scene may be drawn
// before the run says so. It is a remark, not a failure: two runs of one
// build differ by more than this now and then, and a change may cost time
// on purpose. A remark in most scenes is worth a second run.
const SLOWER = 1.15;

// In the page: one scene, frame by frame. It times the page's four large
// parts by wrapping them, steps the frames, and returns the greatest counts,
// the times in milliseconds (means over the dry frames for the parts, the
// middle one for the script as a whole and for the drawn frame) and the
// calibration.
function measure([warm, drawn, dry, drawCalls]) {
  const app = window.__app;
  const spent = { motion: 0, hair: 0, world: 0, draw: 0 };
  const wrap = (part, owner, method) => {
    const inner = owner[method].bind(owner);
    owner[method] = (...a) => {
      const t0 = performance.now();
      const result = inner(...a);
      spent[part] += performance.now() - t0;
      return result;
    };
  };
  wrap('motion', app.loco, 'update');
  wrap('hair', app.hair, 'update');
  wrap('world', app.world, 'update');
  wrap('draw', app.composer, 'render');

  // The switch for the dry frames: while `drawing` is false a draw call
  // returns at once. No other state of the context is touched, so the
  // renderer cannot tell.
  const gl = app.renderer.getContext();
  let drawing = true;
  for (const name of drawCalls) {
    const draw = gl[name].bind(gl);
    gl[name] = (...a) => {
      if (drawing) draw(...a);
    };
  }

  // The calibration: a fixed piece of arithmetic and its time in
  // milliseconds. It runs before every frame, and the script's time is given
  // as a multiple of it.
  const cell = new Float64Array(2048);
  const calibrate = () => {
    const t0 = performance.now();
    for (let pass = 0; pass < 400; pass++) for (let i = 0; i < cell.length; i++) cell[i] = Math.sqrt(cell[i] * 0.5 + i) + Math.sin(pass + i);
    return performance.now() - t0;
  };
  const middle = (values) => values.sort((a, b) => a - b)[values.length >> 1];

  const info = app.renderer.info;
  const wholes = [], scripts = [], units = [];
  const sum = { motion: 0, hair: 0, world: 0, draw: 0 };
  const most = { calls: 0, triangles: 0, strands: 0, blades: 0 };
  const count = () => {
    most.calls = Math.max(most.calls, info.render.calls);
    most.triangles = Math.max(most.triangles, info.render.triangles);
    most.strands = Math.max(most.strands, app.hair.strandsDrawn);
    most.blades = Math.max(most.blades, app.world.grassDrawn);
  };
  for (let f = -warm; f < drawn + dry; f++) {
    drawing = f < drawn;
    const unit = calibrate();
    for (const part in spent) spent[part] = 0;
    const t0 = performance.now();
    window.__captureStep(1 / 60);
    if (f >= 0) count();
    if (f >= 0 && drawing) wholes.push(performance.now() - t0);
    if (drawing) continue;
    units.push(unit);
    for (const part in spent) sum[part] += spent[part];
    scripts.push(spent.motion + spent.hair + spent.world + spent.draw);
  }
  for (const part in sum) sum[part] /= dry;
  const script = middle(scripts), unit = middle(units);
  return { ...most, ...sum, frame: middle(wholes), script, unit, units: script / unit, programs: info.programs.length, textures: info.memory.textures, geometries: info.memory.geometries };
}

// A build's server: where it answers, and how to stop it.
async function serve(dist, port) {
  const base = `http://127.0.0.1:${port}/`;
  // start vite directly (not via npx) so killing it really stops the server
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--outDir', dist], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (let tries = 60; !(await fetch(base).then((r) => r.ok, () => false)); tries--) {
    if (!tries) {
      server.kill();
      throw new Error(`no page at ${base}: is there a build in ${dist}?`);
    }
    await sleep(500);
  }
  return { dist, base, stop: () => server.kill() };
}

// One page: a build at a quality level in a scene, and its numbers.
async function page(browser, { dist, base }, quality, scene) {
  const tab = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  tab.on('pageerror', (e) => console.error(`${dist}, ${quality}, ${scene.name}: pageerror: ${e.message}`));
  await tab.goto(`${base}?capture&quality=${quality}&sim=${scene.sim}&gait=${scene.gait}&flies=0`);
  await tab.waitForFunction(() => window.__ready === true, null, { timeout: 300000, polling: 500 });
  const numbers = await tab.evaluate(measure, [WARM, DRAWN, DRY, DRAW_CALLS]);
  await tab.close();
  return numbers;
}

// The tables. A row of the first is a quality level and a scene; `units` is
// the script's time over the calibration. The second line of a quality level
// has what its last scene holds.
const pad = (v, w) => String(v).padStart(w);
const ms = (v, w = 7) => v.toFixed(2).padStart(w);
function table(dist, numbers) {
  console.log(`\n${dist}`);
  console.log('quality scene    calls triangles strands  blades | script ms (motion  hair  world   draw)  units | frame ms');
  for (const quality of QUALITIES) {
    let s;
    for (const { name } of SCENES) {
      s = numbers[quality][name];
      console.log(
        `${quality.padEnd(7)} ${name.padEnd(7)}${pad(s.calls, 6)}${pad(s.triangles, 10)}${pad(s.strands, 8)}${pad(s.blades, 8)} |${ms(s.script, 10)} ` +
          `(${ms(s.motion)}${ms(s.hair, 6)}${ms(s.world)}${ms(s.draw)})${ms(s.units)} |${ms(s.frame, 9)}`,
      );
    }
    console.log(`${quality.padEnd(7)} programs ${s.programs}, textures ${s.textures}, geometries ${s.geometries}, calibration ${s.unit.toFixed(2)} ms`);
  }
}

// What is over the budget: a line for each limit passed.
function over(numbers) {
  const lines = [];
  for (const quality of QUALITIES) {
    const limit = LIMITS[quality];
    const worst = (key) => Math.max(...SCENES.map(({ name }) => numbers[quality][name][key]));
    const got = { calls: worst('calls'), triangles: worst('triangles'), script: +worst('units').toFixed(2) };
    for (const key in limit) if (got[key] > limit[key]) lines.push(`${quality}: ${key} ${got[key]} is over the limit of ${limit[key]}`);
  }
  return lines;
}

// The run: the builds' servers, then every quality level and scene, the
// builds taking turns, and the tables.
const servers = [];
const found = {};
let browser;
try {
  for (const dist of AGAINST ? [DIST, AGAINST] : [DIST]) servers.push(await serve(dist, PORT + servers.length));
  browser = await chromium.launch({ args: ARGS, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  for (const quality of QUALITIES) {
    for (const scene of SCENES) {
      for (const server of servers) ((found[server.dist] ??= {})[quality] ??= {})[scene.name] = await page(browser, server, quality, scene);
    }
  }
} finally {
  if (browser) await browser.close();
  for (const server of servers) server.stop();
}
const mine = found[DIST];
table(DIST, mine);
if (AGAINST) {
  const other = found[AGAINST];
  table(AGAINST, other);
  console.log(`\n${DIST} over ${AGAINST}`);
  console.log('quality scene    calls triangles  script   frame');
  for (const quality of QUALITIES) {
    for (const { name } of SCENES) {
      const a = mine[quality][name], b = other[quality][name];
      const script = a.units / b.units, frame = a.frame / b.frame;
      const remark = frame > SLOWER || script > SLOWER ? '  slower' : '';
      console.log(`${quality.padEnd(7)} ${name.padEnd(7)}${ms(a.calls / b.calls, 6)}${ms(a.triangles / b.triangles, 10)}${ms(script, 8)}${ms(frame, 8)}${remark}`);
    }
  }
}
if (JSON_FILE) writeFileSync(JSON_FILE, JSON.stringify(found, null, 1));
const problems = over(mine);
for (const line of problems) console.error(`FAIL  ${line}`);
console.log(problems.length ? `\nperformance check failed: ${problems.length} over the budget` : '\nperformance check passed');
process.exit(problems.length ? 1 : 0);
