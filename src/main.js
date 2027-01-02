// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The page's entry module. It starts the page, joins its parts and draws the
// frames.
//
// What it is for. Every other module in src/ makes one thing: the horse's
// mesh, its coat, its stride, the grass. This module decides what the page does
// with them. It reads the URL's parameters, builds the renderer and the scene,
// loads the horse, sets up the camera, the keys, the on-screen buttons and the
// panel, and then draws frame after frame.
//
// How it is run. index.html loads it as the page's module script, after a
// classic boot script that provides window.__problem, the loader's message box.
// It exports nothing and runs once from top to bottom. It waits on the way for
// the horse's mesh and for the shaders to compile. Its last line calls frame(),
// which asks the browser for the next one.
//
// The idea. `state` holds everything a visitor can set. The URL's parameters
// give it its first values; the keys, the buttons and the panel change it; and
// frame() reads it. A frame runs one way: input, the stride (Locomotion), the
// eyes and the hair, the coat's condition, the camera, the world, and then the
// picture through the post-processing passes.
//
// How it is laid out. The parts stand in the order in which the page starts
// up, each under a ruled heading: the renderer and its passes, loading, the
// camera, input, the panel, the coat's condition, the main loop. A function
// stands in the part it belongs to, beside the constants it works with.
//
// What it leaves out. Nothing about the horse, its motion or the scenery is
// decided here: this module calls the modules that decide it. The test and the
// tools that need the whole page do not import it. They load the page and use
// what it leaves on window (__ready, __stillDone, __app, __captureStep) and the
// parameters that make a frame repeatable: ?sim, ?freeze, ?still and ?capture.
//
// The order in which to read the other modules, all under src/:
//
//   1. support.js             what the browser can do, checked before anything
//                             touches WebGL
//   2. horse/Horse.js         gets the mesh and builds the horse as an object
//      horse/horse.worker.js  the worker that downloads the baked mesh or
//                             bakes it
//      horse/bakefile.js      the format of the baked file
//      horse/cache.js         the cache of baked meshes in IndexedDB
//      horse/sculpt.const.js  the sculpt's name and the nostril's frame, which
//                             the build works out
//   3. horse/bake.js          the bake, from the sculpt to a skinned mesh
//      horse/rig.js           the skeleton
//      horse/anatomy.js       the sculpt, a list of anatomical primitives
//      horse/sdf.js           the signed-distance primitives it is made of
//      horse/mesher.js        the surface of the sculpt as triangles
//      horse/stitch.js        the finer head mesh joined to the body's
//      horse/muscles.js       the muscle groups that contract in the stride
//   4. horse/coat.js          the coat's shader
//      horse/cor.js           skinning about centres of rotation
//      horse/jaw.js           the lower jaw
//      horse/Eyes.js          the eyes
//      horse/Hair.js          mane, forelock and tail
//      horse/FacialHairs.js   eyelashes and whiskers
//   5. horse/gaits.js         the gaits as tables of timings
//      horse/Locomotion.js    the stride that plays them
//      horse/Actions.js       one-off behaviours laid over the gaits
//      horse/Freeform.js      the horse left to itself
//   6. world/World.js         sky, sun, ground, grass, hills and dust
//      world/Eagle.js         the eagle that soars over the plain
//      world/Bison.js         the herd of bison far off on it
//      world/Birds.js         the meadowlark and the magpies near the horse
//      world/Hare.js          the hare that sits in the grass and bolts
//   7. audio.js               the hoofbeats
//      adaptive.js            the render resolution, following the frame rate
//      stats.js               the performance overlay
//      touch.js               the on-screen buttons
//
// preview.js is the entry module of a second page, preview.html, a
// development page for looking at the sculpt. The build leaves it out.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import GUI from 'lil-gui';

import { loadHorseMesh, Horse } from './horse/Horse.js';
import { CELL } from './horse/bakefile.js';
import { Locomotion } from './horse/Locomotion.js';
import { GAIT_SPEEDS } from './horse/gaits.js';
import { Freeform } from './horse/Freeform.js';
import { Hair } from './horse/Hair.js';
import { COATS, MANE_COLORS, setCoat } from './horse/coat.js';
import { World } from './world/World.js';
import { addFacialHairs } from './horse/FacialHairs.js';
import { Hoofbeats } from './audio.js';
import { AdaptiveRes } from './adaptive.js';
import { PerfStats } from './stats.js';
import { detectSupport, defaultQuality, describeMissing, SUPPORTED_BROWSERS } from './support.js';
import { TouchControls } from './touch.js';

// The page is steered by its URL: every ?name below is read from here.
const params = new URLSearchParams(location.search);
// the loader's message box, from the boot script in index.html
const problem = (title, items, opts) => window.__problem?.(title, items, opts);
const halt = () => new Promise(() => {}); // awaited to stop the page where it is

// Check what the browser can do before anything touches WebGL: without WebGL 2
// or module workers the loader says why instead of leaving a blank page.
const support = detectSupport();
if (support.missing.length) {
  problem("This browser can't show the horse.", describeMissing(support), { note: `${SUPPORTED_BROWSERS} This one is ${support.browser}.` });
  await halt();
}
// mesh cell size (m), hair density, grass (blades per m² near the camera and the
// scale of their reach in m; the far combs reach 1.6 times as far), shadow map, max
// pixel ratio. About 42k / 76k / 104k blades are drawn in a wide view.
const QUALITY = {
  low: { cell: CELL.low, hair: 0.5, grassDensity: 70, grassReach: 32, shadow: 2048, dpr: 1 },
  medium: { cell: CELL.medium, hair: 0.8, grassDensity: 100, grassReach: 45, shadow: 4096, dpr: 1.5 },
  high: { cell: CELL.high, hair: 1, grassDensity: 120, grassReach: 55, shadow: 4096, dpr: 2 },
};
// ?quality wins; otherwise phones, tablets and small-memory devices start low
const autoQuality = !QUALITY[params.get('quality')];
const quality = autoQuality ? defaultQuality(support) : params.get('quality');
const Q = QUALITY[quality];
const cell = Q.cell;

// Start on the horse mesh at once: the cache lookup, or the worker that
// downloads the baked file (or bakes, ?bakefile=0), runs while the renderer,
// the world and their shaders are set up below.
const loadFill = document.getElementById('loadFill');
const loadStage = document.getElementById('loadStage');
const meshP = loadHorseMesh(
  cell,
  (p, label) => {
    loadFill.style.width = `${Math.round(p * 100)}%`;
    loadStage.textContent = `${label}…`;
  },
  { useFile: params.get('bakefile') !== '0' },
);
meshP.catch(() => {}); // a failure is shown where it is awaited (Loading)

// ---------------------------------------------------------------------------
// Renderer & post-processing
//
// The scene is drawn into a multisampled target, and three passes turn that
// into the picture: the bloom, the grade and three's output pass.
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('sim') });
// The drawing buffer stays within the GPU's limits: past them the frame
// buffers cannot be made and every frame is black (Firefox with resist
// fingerprinting reports 2048, smaller than a wide window at a pixel ratio of 2).
const fitDpr = () => Math.min(devicePixelRatio, Q.dpr, (support.maxDraw || 4096) / Math.max(innerWidth, innerHeight, 1));
let baseDpr = fitDpr();
let resScale = 1; // adaptive resolution's share of it (src/adaptive.js)
renderer.setPixelRatio(baseDpr);
renderer.setSize(innerWidth, innerHeight);
// A shader that does not build leaves its object undrawn (the coat or the grass
// gone): say so once the page is up, and why where the browser hides the limits.
// Every program is kept within those hidden limits (tests/smoke.mjs counts), so
// with them the notice means that one has outgrown them.
const shaderFails = [];
renderer.debug.onShaderError = (gl, program, vs, fs) => {
  const log = [program, vs, fs].map((o, i) => ((i ? gl.getShaderInfoLog(o) : gl.getProgramInfoLog(o)) || '').trim()).filter(Boolean);
  console.error(`Shader did not build:\n${log.join('\n')}`);
  if (shaderFails.push(log[0] || 'no log') === 1 && window.__ready) shaderProblem();
};
function shaderProblem() {
  problem(
    'Parts of the scene cannot be drawn here.',
    support.spoofedLimits
      ? [
          'The browser reports the smallest graphics limits WebGL allows instead of the real ones, and a shader does not fit in them.',
          'Firefox does this when resist fingerprinting is on, and so do LibreWolf, Mullvad Browser and Tor Browser.',
        ]
      : ['Some shaders did not build on this graphics card or driver.', shaderFails[0].slice(0, 160)],
    {
      note: support.spoofedLimits ? 'Let this site use the real limits (turn resist fingerprinting off for it), or try another browser.' : `${support.browser}. ${SUPPORTED_BROWSERS}`,
      actions: [{ label: 'Reload', href: location.href }],
      dismiss: 'Show it anyway',
    },
  );
}
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
// phones drop the GPU context when memory runs short or the tab sleeps long
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  problem('The graphics were reset.', ['The device dropped the 3D context, usually when memory runs short or the page has been in the background.'], {
    actions: [{ label: 'Reload', href: location.href }],
  });
});

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.05, 5000);
camera.position.set(4.5, 1.6, 5.5);

const world = new World(renderer, scene, { grassDensity: Q.grassDensity, grassReach: Q.grassReach, shadowSize: Math.min(Q.shadow, support.maxTexture) });

// half float keeps highlights for the bloom and grade; without float render
// targets, 8 bits still draws everything
const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: support.floatTarget ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.06, 0.4, 4.0);
// Only the light above the threshold blooms, and at most BLOOM_CAP of it. The stock
// high-pass lets a pixel through whole once it crosses the threshold, so the sky
// round a low sun (10 to 200 times the grass) veiled the horse in white.
bloom.highPassUniforms.bloomCap = { value: 1 };
// A NaN or infinite pixel (a driver's or a shader's slip) would be blurred over
// the frame by the bloom and turn it black in the tone mapping: both passes
// drop it.
const SAFE = /* glsl */ `vec3 safe(vec3 c) { return any(isnan(c)) || any(isinf(c)) ? vec3(0.0) : min(c, vec3(6e4)); }`;
bloom.materialHighPassFilter.fragmentShader = /* glsl */ `
  uniform sampler2D tDiffuse; uniform float luminosityThreshold, bloomCap; varying vec2 vUv;
  ${SAFE}
  void main() {
    vec3 c = safe(texture2D(tDiffuse, vUv).rgb);
    float v = luminance(c);
    float over = min(max(v - luminosityThreshold, 0.0), bloomCap);
    gl_FragColor = vec4(c * (over / max(v, 1e-4)), 1.0);
  }`;
bloom.materialHighPassFilter.needsUpdate = true;
composer.addPass(bloom);
// The grade gives the picture its look: it warms the colours, lifts the darkest
// shadows a little, darkens the corners and adds film grain. The lift and the
// grain are divided by uKey, so they stay the same on screen at any exposure.
// It writes alpha 1, because the grass writes its coverage into alpha and the
// canvas would let the page show through.
const grade = new ShaderPass({
  // uKey: exposure relative to the default, so the shadow lift stays the same on screen
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.32 }, uGrain: { value: 0.025 }, uKey: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uKey; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    ${SAFE}
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      c.rgb = safe(c.rgb);
      // warm, slightly lifted shadows (western film look)
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)) * uKey;
      c.rgb = mix(c.rgb, c.rgb * vec3(1.05, 1.0, 0.92), 0.6);
      c.rgb += vec3(0.010, 0.006, 0.0) / uKey * (1.0 - smoothstep(0.0, 0.3, l));
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - uVignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      c.rgb += (h(vUv * 1000.0 + uTime) - 0.5) * uGrain * (0.4 + l) / uKey; // same grain on screen at any exposure
      // alpha 1: the grass writes its coverage there, and the canvas would let the page show through
      gl_FragColor = vec4(c.rgb, 1.0);
    }`,
});
composer.addPass(grade);
composer.addPass(new OutputPass());

// Exposure follows the light (World's incident-light meter, 1 at the default low
// sun), times the Exposure slider in stops. The bloom threshold and cap are set on
// screen brightness, so they move with the exposure.
const LOOK = { exposure: 0.62, bloomThreshold: 2.48, bloomCap: 2 };
function applyExposure() {
  const e = LOOK.exposure * world.meter * 2 ** state.ev;
  renderer.toneMappingExposure = e;
  bloom.threshold = LOOK.bloomThreshold / e;
  bloom.highPassUniforms.bloomCap.value = LOOK.bloomCap / e;
  grade.uniforms.uKey.value = e / LOOK.exposure;
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  baseDpr = fitDpr();
  renderer.setPixelRatio(baseDpr * resScale);
  composer.setPixelRatio(renderer.getPixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

// Compiles the scene's shaders ahead of the first frame, off the page thread
// where the browser has KHR_parallel_shader_compile. The scene is drawn into the
// composer's target, and the target picks the variant (no tone mapping, linear
// output), so it is bound while compiling. Shadow-pass shaders still compile
// on the first frame.
function compileScene() {
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(composer.readBuffer);
  const done = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(prev);
  return done;
}

// ---------------------------------------------------------------------------
// Loading
//
// The page waits here for the mesh. Then come `state` and what can only be
// made with the mesh: the horse, its motion and its hair, and after them the
// sound, the resolution control and the overlay.
// ---------------------------------------------------------------------------
compileScene(); // the world's shaders, while the mesh loads
let baked;
try {
  baked = await meshP;
} catch (err) {
  const low = new URLSearchParams(params);
  low.set('quality', 'low');
  problem('Something went wrong while building the horse.', [err?.message || 'The background worker that builds it stopped.'], {
    actions: [{ label: 'Reload', href: location.href }, ...(quality !== 'low' ? [{ label: 'Try low detail', href: `?${low}` }] : [])],
  });
  await halt();
}
loadStage.textContent = 'Grooming mane and tail…';
await new Promise((r) => setTimeout(r, 30));

// ?gaitevery=10-30 (s), ?gaitevery=20, or bare for the whole 5–60 s range
const GAIT_EVERY = (() => {
  const n = (params.get('gaitevery') || '5-60').split('-').map((x) => Math.min(60, Math.max(5, Math.round(+x) || 5)));
  return [Math.min(n[0], n[1] ?? n[0]), Math.max(n[0], n[1] ?? n[0])];
})();
const state = {
  coat: params.get('coat') || 'chestnut',
  mane: MANE_COLORS[params.get('coat') || 'chestnut'],
  star: true,
  blaze: true,
  sockLF: false,
  sockRF: false,
  sockLH: true,
  sockRH: false,
  timeOfDay: 0.045,
  ev: 0, // exposure compensation in stops, on top of the meter
  camera: params.get('cam') || 'orbit',
  demo: !params.has('nodemo') && !params.has('free') && !params.has('gaitevery'),
  free: params.has('free') || params.has('gaitevery'), // freeform: the horse does as it pleases (Freeform.js)
  // freeform's gaits at random every gaitMin–gaitMax s (?gaitevery=lo-hi, or one number)
  gaitRandom: params.has('gaitevery'),
  gaitMin: GAIT_EVERY[0],
  gaitMax: GAIT_EVERY[1],
  sound: false,
  skeleton: false,
  hair: true,
  quality,
  dirt: +(params.get('dirt') ?? 0.12),
  sweat: +(params.get('sweat') ?? 0),
  autoCondition: !params.has('dirt') && !params.has('sweat'),
  hairDetail: 1,
  veins: 0.5,
  // slow motion: simulated time runs this many times slower than real time
  slowmo: Math.min(16, Math.max(1, +(params.get('slow') ?? 1) || 1)),
  stats: params.has('stats'),
  // adaptive resolution (src/adaptive.js); off for the fixed frames the tests compare
  adaptive: !['still', 'capture', 'sim', 'freeze'].some((p) => params.has(p)) && params.get('adaptive') !== '0',
};
applyExposure();
const SLOWMO_STEPS = [1, 2, 4, 8, 16];

const horse = new Horse(baked, { coat: state.coat });
if (params.has('lbs')) horse.setLbs(true); // ?lbs: linear blend skinning, for comparison
scene.add(horse.group);
const loco = new Locomotion(horse);
// fly pressure 0-1 (?flies=): how often flies land on the standing horse
if (params.has('flies')) loco.flies = Math.min(1, Math.max(0, +params.get('flies') || 0));
const free = new Freeform(loco);
const setGaitEvery = () => free.setGaitEvery(state.gaitRandom ? [state.gaitMin, state.gaitMax] : null);
setGaitEvery();
const hair = new Hair(horse, { color: state.mane, density: Q.hair });
hair.lodOn = !params.has('nohairlod'); // ?nohairlod draws every strand at any distance
const facial = addFacialHairs(horse);
scene.add(hair.group);
const skeletonHelper = new THREE.SkeletonHelper(horse.mesh);
skeletonHelper.visible = false;
scene.add(skeletonHelper);
const audio = new Hoofbeats();
const adaptive = new AdaptiveRes((s) => {
  resScale = s;
  renderer.setPixelRatio(baseDpr * s);
  composer.setPixelRatio(renderer.getPixelRatio());
});
adaptive.on = state.adaptive;
let simDt = 0;
const perf = new PerfStats(renderer, {
  getScene: () => ({
    quality: (autoQuality ? `${quality} (auto)` : quality) + (adaptive.scale < 1 ? ` · ${Math.round(adaptive.scale * 100)} % res` : ''),
    browser: `${support.browser}${touch.shown ? ' · touch' : ''}${support.spoofedLimits ? ' · smallest limits' : ''}`,
    vertices: horse.geometry.attributes.position.count,
    strands: state.hair ? hair.strandsDrawn || hair.strandCount : 0, // drawn, after the level of detail
    strandsAll: hair.strandCount,
    grass: world.grassDrawn, // blades in the chunks drawn this frame
    sim: `${state.slowmo > 1 ? `${+state.slowmo.toFixed(1)}× slow · ` : ''}step ${(simDt * 1000).toFixed(2)} ms`,
  }),
});
perf.setVisible(state.stats);

// each hoofbeat is panned to the hoof's side of the screen
const hoofNdc = new THREE.Vector3();
loco.onFootfall((leg, pos, speed) => {
  world.emitDust(pos, speed);
  audio.play(speed, leg.fore, Math.max(-1, Math.min(1, hoofNdc.copy(pos).project(camera).x)) * 0.6);
});

function applyMarkings() {
  const u = horse.material.userData.uniforms;
  u.uStar.value.w = state.star ? 0.034 : 0.0;
  u.uBlaze.value = state.blaze ? 1 : 0;
  u.uSocks.value.set(state.sockLF ? 0.27 : 0, state.sockRF ? 0.27 : 0, state.sockLH ? 0.3 : 0, state.sockRH ? 0.3 : 0);
}
applyMarkings();

// ---------------------------------------------------------------------------
// Camera rig
//
// Three cameras: the orbit the visitor drags, a cinematic one that cuts between
// SHOTS, and a side view, which is the first of those shots held. All three
// follow `focus`, a point that moves with the horse's body.
// ---------------------------------------------------------------------------
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.3;
controls.maxDistance = 30;
controls.maxPolarAngle = Math.PI * 0.495;
controls.target.set(0, 1.2, 0);
const focus = new THREE.Vector3(0, 1.2, 0);
const lastFocus = focus.clone();
const cine = { shot: +(params.get('shot') ?? 0), t: 0, off: new THREE.Vector3(), look: new THREE.Vector3(), yaw: 0, cut: true };
const SHOTS = [
  { dur: 7, off: [0.6, 0.9, 4.2], look: [0.2, 1.1, 0], fov: 32 }, // low side tracking
  { dur: 6, off: [5.5, 1.3, 2.2], look: [0.3, 1.2, 0], fov: 30 }, // leading 3/4 front
  { dur: 6, off: [-6.0, 2.0, -1.8], look: [0.0, 1.2, 0], fov: 34 }, // chase
  { dur: 5, off: [1.9, 1.75, 1.2], look: [1.0, 1.65, 0], fov: 28 }, // head close-up
  { dur: 7, off: [2.0, 0.45, -3.4], look: [0, 0.6, 0], fov: 36 }, // legs, low
];
// Close-ups (not in the automatic cycle; ?shot=5..9)
const CLOSE = [
  { off: [1.5, 1.95, 0.5], look: [1.2, 1.87, 0.07], fov: 24 }, // eye
  { off: [1.15, 1.35, 1.05], look: [0.42, 1.18, 0.12], fov: 26 }, // shoulder & barrel
  { off: [1.05, 0.45, 0.85], look: [0.45, 0.32, 0.1], fov: 26 }, // fore legs & hooves
  { off: [-1.6, 1.15, 0.55], look: [-0.85, 1.0, 0.0], fov: 26 }, // hindquarters from behind
  { off: [1.75, 1.55, 0.9], look: [1.28, 1.55, 0.05], fov: 24 }, // muzzle
];
// The shots are framed for a landscape screen. On a portrait one (a phone held
// upright) the camera stands further back from what it looks at, so the view
// across the screen is as wide as on a square screen and the horse still fits.
// Moving back rather than widening the lens keeps the telephoto look, and the
// low sun stays out of the chase shot.
const ORBIT_FOV = 38;
function shotReach() {
  return camera.aspect >= 1 ? 1 : Math.min(2.5, 1 / camera.aspect);
}
function easeFov(fov, dt) {
  if (Math.abs(fov - camera.fov) < 0.01) return;
  camera.fov += (fov - camera.fov) * Math.min(1, dt * 2);
  camera.updateProjectionMatrix();
}
function updateCamera(dt) {
  const body = horse.bones.body.getWorldPosition(new THREE.Vector3());
  const target = body.clone();
  target.y = 1.15;
  // follow exactly in the ground plane, smooth only the vertical bob
  focus.x = target.x;
  focus.z = target.z;
  focus.y += (target.y - focus.y) * Math.min(1, dt * 4);
  if (state.camera === 'orbit') {
    const delta = focus.clone().sub(lastFocus);
    camera.position.add(delta);
    controls.target.copy(focus);
    controls.enabled = true;
    controls.update();
    easeFov(ORBIT_FOV, dt); // back from a cinematic shot's lens
  } else {
    controls.enabled = false;
    // camera offsets live in the horse's frame; smooth the offset and the
    // heading separately so the horse never runs out of shot
    let dy = loco.yaw - cine.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    let shot;
    if (state.camera === 'side') shot = SHOTS[0];
    else {
      cine.t += dt;
      if (!params.has('shot') && cine.t > SHOTS[cine.shot].dur) {
        cine.t = 0;
        cine.shot = (cine.shot + 1) % SHOTS.length;
        cine.cut = true;
      }
      shot = cine.shot >= SHOTS.length ? { ...CLOSE[cine.shot - SHOTS.length], dur: 6 } : SHOTS[cine.shot];
    }
    const drift = Math.sin(cine.t * 0.3) * 0.4;
    const lk = new THREE.Vector3(...shot.look);
    const off = new THREE.Vector3(shot.off[0] + drift, shot.off[1], shot.off[2]).sub(lk).multiplyScalar(shotReach()).add(lk);
    if (cine.cut) {
      cine.off.copy(off);
      cine.look.copy(lk);
      cine.yaw = loco.yaw;
      cine.cut = false;
    }
    cine.yaw += dy * Math.min(1, dt * 1.5);
    cine.off.lerp(off, Math.min(1, dt * 1.5));
    cine.look.lerp(lk, Math.min(1, dt * 3));
    const up = new THREE.Vector3(0, 1, 0);
    const base = new THREE.Vector3(focus.x, 0, focus.z);
    camera.position.copy(cine.off).applyAxisAngle(up, cine.yaw).add(base);
    const lookW = cine.look.clone().applyAxisAngle(up, cine.yaw).add(base);
    camera.position.y = Math.max(0.25, camera.position.y);
    camera.lookAt(lookW);
    easeFov(shot.fov, dt);
    controls.target.copy(lookW);
  }
  lastFocus.copy(focus);
}

// ---------------------------------------------------------------------------
// Input
//
// The keys, the on-screen buttons and the panel end in the same few functions,
// so each thing the visitor can do is written once.
// ---------------------------------------------------------------------------
const GAIT_LABEL = ['Standing', 'Walk', 'Trot', 'Canter', 'Gallop'];
let gaitIndex = 0;
const gaitShown = { gait: GAIT_LABEL[0] }; // what the panel's Gait dropdown shows
const keys = new Set();
function setGaitIndex(i) {
  gaitIndex = Math.max(0, Math.min(4, i));
  gaitShown.gait = GAIT_LABEL[gaitIndex];
  loco.forcedGait = null;
  loco.targetSpeed = GAIT_SPEEDS[gaitIndex];
}
// Everything the keys and the on-screen buttons can do. The ones that ride the
// horse take over from the demo tour and from freeform.
let uiHidden = false;
function takeReins() {
  if (state.demo || state.free) {
    state.demo = state.free = false;
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  }
}
function setFree(on) {
  state.free = on;
  if (on) {
    state.demo = false;
    free.reset();
  }
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
}
// Asking for an action (Actions.js): a request the horse cannot take yet (a
// one-off still running, a graze above a walk, a buck before the canter) is
// kept for a few seconds and tried again; asking to graze also halts a ridden
// horse, and asking again while it grazes lifts its head.
const ACT_WAIT = 4;
const asked = { name: null, t: 0 };
function act(name) {
  if (name === 'graze' && loco.action === 'graze') return loco.act.cancel();
  if (name === 'graze' && !state.demo && !state.free) setGaitIndex(0);
  if (!loco.perform(name)) Object.assign(asked, { name, t: ACT_WAIT });
  else asked.name = null;
}
function retryAct(dt) {
  if (!asked.name) return;
  asked.t -= dt;
  if (loco.perform(asked.name) || asked.t < 0) asked.name = null;
}
// the touch screen's one action button: whatever suits the moment
function trick() {
  const asym = loco.gaitName === 'canter' || loco.gaitName === 'gallop';
  if (asym && loco.speed > 3) return act(Math.random() < 0.75 ? 'buck' : 'leap');
  if (loco.speed > 1.5) return act(Math.random() < 0.6 ? 'toss' : 'shake');
  const r = Math.random();
  act(r < 0.35 ? 'graze' : r < 0.55 ? 'kick' : r < 0.7 ? 'rear' : r < 0.85 ? 'shake' : 'toss');
}
const ACTIONS = {
  faster: () => (takeReins(), setGaitIndex(gaitIndex + 1)),
  slower: () => (takeReins(), setGaitIndex(gaitIndex - 1)),
  halt: () => (takeReins(), setGaitIndex(0)),
  free: () => setFree(!state.free),
  graze: () => act('graze'),
  buck: () => act('buck'),
  kick: () => act('kick'),
  rear: () => act('rear'),
  leap: () => act('leap'),
  toss: () => act('toss'),
  trick,
  camera: () => {
    const modes = ['orbit', 'cinematic', 'side'];
    state.camera = modes[(modes.indexOf(state.camera) + 1) % modes.length];
    cine.cut = true;
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  slowmo: () => {
    // cycle 1×, 2×, 4×, 8×, 16× slow motion
    const i = SLOWMO_STEPS.findIndex((s) => s > state.slowmo + 1e-6);
    state.slowmo = i < 0 ? 1 : SLOWMO_STEPS[i];
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  stats: () => {
    state.stats = !state.stats;
    perf.setVisible(state.stats);
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  hide: () => {
    uiHidden = !uiHidden;
    document.getElementById('hud').classList.toggle('hidden', uiHidden);
    gui.show(!uiHidden);
    touch.setHidden(uiHidden);
  },
  fullscreen: () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  },
};
const KEY_ACTIONS = {
  KeyW: 'faster',
  ArrowUp: 'faster',
  KeyS: 'slower',
  ArrowDown: 'slower',
  Space: 'halt',
  KeyC: 'camera',
  KeyM: 'slowmo',
  KeyF: 'stats',
  KeyH: 'hide',
  KeyE: 'free',
  KeyG: 'graze',
  KeyB: 'buck',
  KeyK: 'kick',
  KeyR: 'rear',
  KeyL: 'leap',
  KeyT: 'toss',
};
addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('.lil-gui')) return;
  // Space or Enter on a focused on-screen button presses that button
  if (e.target.closest && e.target.closest('#touch') && (e.code === 'Space' || e.code === 'Enter')) return;
  keys.add(e.code);
  if (e.repeat && KEY_ACTIONS[e.code] && !/^(faster|slower)$/.test(KEY_ACTIONS[e.code])) return;
  if (/^Digit[1-5]$/.test(e.code)) (takeReins(), setGaitIndex(+e.code.slice(5) - 1));
  else if (KEY_ACTIONS[e.code]) ACTIONS[KEY_ACTIONS[e.code]]();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear()); // a key let go in another window

// On-screen controls: shown on touch screens (?touch=1 forces them, ?touch=0
// turns them off), and as soon as a finger touches a screen that has a mouse too
const touch = new TouchControls(document.getElementById('touch'), (name) => ACTIONS[name]());
if (params.get('touch') !== '0') {
  if (support.touch || params.get('touch') === '1') touch.show();
  else addEventListener('pointerdown', (e) => e.pointerType === 'touch' && touch.show());
}
// iOS Safari ignores user-scalable=no: stop pinches on the buttons and panel
// from zooming the page (the canvas handles its own pinch)
if (support.touch) addEventListener('gesturestart', (e) => e.preventDefault());

// Demo: cycle through the gaits on a gentle curving route
const demo = { t: 0, seq: [[1, 4], [2, 6], [3, 7], [4, 8], [3, 4], [2, 4], [1, 4], [0, 4]], i: 0 };
function updateDemo(dt) {
  demo.t += dt;
  if (demo.t > demo.seq[demo.i][1]) {
    demo.t = 0;
    demo.i = (demo.i + 1) % demo.seq.length;
  }
  setGaitIndex(demo.seq[demo.i][0]);
  loco.steer = demo.seq[demo.i][0] === 0 ? 0 : Math.sin(performance.now() * 0.00012) * 0.35;
}

// ---------------------------------------------------------------------------
// GUI
//
// The panel shows `state` and changes it. A control that has more to do than
// store a value has an onChange.
// ---------------------------------------------------------------------------
// lil-gui's stylesheet comes from src/style.css (see the Content-Security-Policy)
const gui = new GUI({ title: 'Horse', injectStyles: false });
const fMove = gui.addFolder('Movement');
fMove
  .add(state, 'demo')
  .name('Demo tour')
  .onChange((v) => v && setFree(false));
fMove
  .add(state, 'free')
  .name('Freeform (E)')
  .onChange((v) => setFree(v));
// freeform's gaits at random; ticking it turns freeform on
fMove
  .add(state, 'gaitRandom')
  .name('Random gaits')
  .onChange((v) => {
    if (v && !state.free) setFree(true);
    setGaitEvery();
    gaitMin.show(v);
    gaitMax.show(v);
  });
// the shortest and longest time in a gait; each keeps the other on its side
const gaitMin = fMove
  .add(state, 'gaitMin', 5, 60, 1)
  .name('Every, at least (s)')
  .onChange(() => {
    if (state.gaitMax < state.gaitMin) (state.gaitMax = state.gaitMin), gaitMax.updateDisplay();
    setGaitEvery();
  })
  .show(state.gaitRandom);
const gaitMax = fMove
  .add(state, 'gaitMax', 5, 60, 1)
  .name('Every, at most (s)')
  .onChange(() => {
    if (state.gaitMin > state.gaitMax) (state.gaitMin = state.gaitMax), gaitMin.updateDisplay();
    setGaitEvery();
  })
  .show(state.gaitRandom);
// listen(): keys, the demo tour and ?gait= change the gait too
fMove
  .add(gaitShown, 'gait', GAIT_LABEL)
  .name('Gait')
  .listen()
  .onChange((v) => {
    state.demo = state.free = false;
    setGaitIndex(GAIT_LABEL.indexOf(v));
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  });
fMove.add(state, 'camera', ['orbit', 'cinematic', 'side']).name('Camera').onChange(() => (cine.cut = true));
fMove.add(state, 'slowmo', 1, 16, 0.5).name('Slow motion ×');
fMove.add(loco, 'flies', 0, 1, 0.05).name('Flies');
fMove.add(state, 'sound').name('Hoofbeats').onChange((v) => audio.enable(v));
fMove.add(audio, 'volume', 0, 100, 5).name('Volume %').onChange((v) => audio.setVolume(v));
const fAct = fMove.addFolder('Actions');
for (const [name, key, label] of [
  ['graze', 'G', 'Graze'],
  ['buck', 'B', 'Buck (canter)'],
  ['leap', 'L', 'Leap (canter)'],
  ['kick', 'K', 'Kick out'],
  ['rear', 'R', 'Rear'],
  ['toss', 'T', 'Toss the head'],
])
  fAct.add({ [name]: () => act(name) }, name).name(`${label} (${key})`);
fAct.close();
gui.add(state, 'stats').name('Performance stats (F)').onChange((v) => perf.setVisible(v));
const fCoat = gui.addFolder('Coat & markings');
fCoat
  .add(state, 'coat', Object.keys(COATS))
  .name('Coat colour')
  .onChange((v) => {
    setCoat(horse.material, v);
    horse.setCoatColors(v);
    state.mane = MANE_COLORS[v];
    hair.setColor(state.mane);
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  });
fCoat.addColor(state, 'mane').name('Mane & tail').onChange((v) => hair.setColor(v));
for (const [k, n] of [['star', 'Star'], ['blaze', 'Blaze'], ['sockLF', 'Sock near fore'], ['sockRF', 'Sock off fore'], ['sockLH', 'Sock near hind'], ['sockRH', 'Sock off hind']])
  fCoat.add(state, k).name(n).onChange(applyMarkings);
const fCond = gui.addFolder('Condition');
fCond.add(state, 'autoCondition').name('Auto (sweat & dust)');
fCond.add(state, 'dirt', 0, 1, 0.01).name('Dust & dirt').listen();
fCond.add(state, 'sweat', 0, 1, 0.01).name('Sweat').listen();
fCond.add(state, 'veins', 0, 1, 0.01).name('Veins');
fCond.add(state, 'hairDetail', 0, 1, 0.01).name('Coat hair detail');
const fLook = gui.addFolder('Light & render');
fLook
  .add(state, 'timeOfDay', 0.04, 0.96, 0.01)
  .name('Time of day')
  .onFinishChange((v) => {
    world.setTimeOfDay(v);
    applyExposure();
  });
fLook.add(state, 'ev', -2, 2, 0.1).name('Exposure (stops)').onChange(applyExposure);
fLook.add(state, 'hair').name('Mane & tail').onChange((v) => (hair.group.visible = v));
fLook.add(state, 'adaptive').name('Adaptive resolution').onChange((v) => adaptive.setOn(v));
fLook.add(state, 'skeleton').name('Show skeleton').onChange((v) => (skeletonHelper.visible = v));
fLook
  .add(state, 'quality', Object.keys(QUALITY))
  .name('Mesh detail (reload)')
  .onChange((v) => {
    params.set('quality', v);
    location.search = params.toString();
  });
if (support.touch || innerWidth < 700 || innerHeight < 500) gui.close(); // phones, tablets: keep the view clear

// ---------------------------------------------------------------------------
// Condition: dust builds with distance travelled; sweat builds with sustained
// canter/gallop and dries at rest; veins stand out with exertion.
// ---------------------------------------------------------------------------
function updateCondition(dt) {
  const v = loco.speed;
  if (state.autoCondition) {
    state.dirt = Math.min(0.85, state.dirt + v * dt * 0.0007);
    if (v > 5) state.sweat = Math.min(1, state.sweat + dt * ((v - 5) / 9) / 35);
    else state.sweat = Math.max(0, state.sweat - dt / (v < 0.5 ? 70 : 110));
  }
  const u = horse.material.userData.uniforms;
  u.uDirt.value = state.dirt;
  u.uSweat.value = state.sweat;
  u.uVeins.value = Math.min(1, state.veins + 0.6 * state.sweat);
  u.uDetail.value = state.hairDetail;
  u.uJiggle.value.set(0, loco.jiggle.x, 0);
  u.uMuscle.value.set(loco.muscle);
  u.uTwitch.value.copy(loco.twitch);
  // nostrils flare on each breath in: a little at rest, fully at the gallop
  // and while blowing after work
  const effort = Math.min(1, 0.12 + 0.55 * state.sweat + 0.8 * Math.max(0, Math.min(1, (v - 4) / 9)));
  const inhale = THREE.MathUtils.smoothstep(loco.breath, -0.2, 1);
  u.uFlare.value = effort * inhale;
  // the lower jaw (grazing bites and chewing, Actions.js)
  u.uJaw.value.set(loco.act.o.jaw, loco.act.o.jawSide, loco.act.o.jawPart);
}

// ---------------------------------------------------------------------------
// Main loop
//
// What is left to do before the first frame, the pre-roll and the frame-by-frame
// capture that the tests and the review videos use, and then frame() itself.
// ---------------------------------------------------------------------------
const hud = document.getElementById('hud');
const hudGait = document.getElementById('hudGait');
const hudSpeed = document.getElementById('hudSpeed');
const clock = new THREE.Timer();
const vel = new THREE.Vector3();

// the horse's and hair's shaders compile while the hair settles
const compiled = compileScene();
// settle hair before the first frame
horse.group.updateMatrixWorld(true);
for (let i = 0; i < 90; i++) hair.update(1 / 60, vel, world.sunDir.clone().negate());

// Deterministic pre-roll (used for automated screenshots): ?sim=<seconds>&gait=<0..4>
if (params.has('sim')) {
  state.demo = state.free = false;
  setGaitIndex(+(params.get('gait') ?? 4));
  loco.speed = loco.targetSpeed;
  const T = +params.get('sim');
  for (let t = 0; t < T; t += 1 / 60) {
    loco.update(1 / 60);
    horse.group.updateMatrixWorld(true);
    vel.set(Math.cos(loco.yaw), 0, -Math.sin(loco.yaw)).multiplyScalar(loco.speed);
    hair.update(1 / 60, vel, world.sunDir.clone().negate());
    updateCondition(1 / 60);
    updateCamera(1 / 60);
    horse.occluders(world.occUniforms.uOccS.value, world.occUniforms.uOccL.value, world.grassHead);
    world.update(1 / 60, focus, horse.group.position, camera);
  }
  if (params.has('freeze')) loco.update = () => {};
}
// Frame capture for review videos: ?capture&sim=..&gait=.. then call
// window.__captureStep(dt) repeatedly; each call advances and renders one frame.
if (params.has('capture')) {
  state.demo = state.free = false;
  const fixed = { t: 0 };
  clock.getDelta = () => fixed.dt ?? 1 / 30;
  window.__captureStep = (dt = 1 / 30, gaitIndex) => {
    if (gaitIndex !== undefined) setGaitIndex(gaitIndex);
    fixed.dt = dt;
    clock.update = () => {};
    frame();
    return renderer.domElement.toDataURL('image/jpeg', 0.88);
  };
}
await compiled;
document.getElementById('loader').classList.add('done');
hud.classList.remove('hidden');
window.__ready = true;
if (shaderFails.length) shaderProblem();
// meshSource: where the horse mesh came from, 'file', 'cache' or 'bake'
window.__app = { horse, loco, free, act, hair, world, camera, state, renderer, scene, composer, support, touch, quality, applyExposure, LOOK };
window.__app.meshSource = baked.source;

const hudSlow = document.getElementById('hudSlow');
const hudAct = document.getElementById('hudAct');

function frame() {
  clock.update();
  perf.begin();
  // everything simulated runs on slowed time; the film grain keeps real time
  const rawDt = clock.getDelta();
  adaptive.update(rawDt);
  const realDt = Math.min(rawDt, 1 / 20);
  const dt = realDt / state.slowmo;
  simDt = dt;
  audio.slow = state.slowmo;
  let steer = touch.steer();
  if (keys.has('KeyA') || keys.has('ArrowLeft')) steer += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) steer -= 1;
  steer = Math.max(-1, Math.min(1, steer));
  if (steer) takeReins(); // steering takes the reins from the tour and from freeform
  if (state.demo) updateDemo(dt);
  else if (state.free) {
    const f = free.update(dt);
    if (f.gait !== gaitIndex) setGaitIndex(f.gait);
    steer = f.steer;
  }
  if (!state.demo) loco.steer += (steer - loco.steer) * Math.min(1, dt * 5);
  retryAct(dt);

  loco.update(dt);
  horse.eyes.update(dt, loco);
  horse.group.updateMatrixWorld(true);
  vel.set(Math.cos(loco.yaw), 0, -Math.sin(loco.yaw)).multiplyScalar(loco.speed);
  if (state.hair) hair.update(dt, vel, world.sunDir.clone().negate(), camera, renderer.domElement.height);
  updateCondition(dt);
  facial.update(camera);
  updateCamera(dt);
  horse.occluders(world.occUniforms.uOccS.value, world.occUniforms.uOccL.value, world.grassHead);
  world.update(dt, focus, horse.group.position, camera);
  grade.uniforms.uTime.value = clock.getElapsed();

  const leadText = loco.gaitName === 'canter' || loco.gaitName === 'gallop' ? ` · ${loco.lead > 0 ? 'right' : 'left'} lead` : '';
  hudGait.textContent = loco.standing ? 'Standing' : loco.gaitName + leadText;
  // freeform · laps · buck; a request still waiting has an ellipsis
  const mood = state.free ? free.name : '';
  const doing = loco.action ?? (asked.name ? `${asked.name}…` : '');
  hudAct.textContent = [mood && `freeform · ${mood}`, doing !== mood && doing].filter(Boolean).join(' · ');
  hudSpeed.textContent = `${(loco.speed * 3.6).toFixed(0)} km/h`;
  hudSlow.textContent = state.slowmo > 1 ? `Slow motion ${+state.slowmo.toFixed(1)}×` : '';
  if (touch.shown) touch.update(state);

  composer.render();
  perf.end(realDt);
  if (params.has('capture')) return; // frames are driven by window.__captureStep
  if (params.has('still')) {
    window.__stillDone = true;
    return;
  }
  requestAnimationFrame(frame);
}
frame();
