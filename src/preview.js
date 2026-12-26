// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Debug page: bakes the horse and renders it from fixed views.
//
// What it is for. Looking at the sculpt, the coat and a gait's pose without
// the world around them: the horse alone on a plain floor, under one fixed
// light, from a camera position that has a name. It is also what a capture
// script drives: it leaves functions on window that render a named view or
// step the animation and hand back the frame.
//
// How it is run. It is the entry module of preview.html, a second page beside
// index.html. The development server serves it (`npm run dev`), and the build
// does not take it in (vite.config.js). The URL sets it up:
//
//   ?view=        one of the names in `views` below (side where none is given)
//   ?cell=0.009   the mesh's cell size in m
//   ?bakefile     load the file the build baked instead of baking here
//   ?coat=        the coat colour, chestnut where none is given
//   ?wire ?skel   draw the mesh as wireframe; show the skeleton
//   ?nohair       leave out the mane, the forelock, the tail and the facial
//                 hairs
//   ?lbs          plain linear blend skinning, for comparison
//   ?blaze= ?flare= ?jaw= ?bulge= ?blink=   hold a value of the coat's or the
//                 eyes'; each is described where it is read
//   ?gait=canter  run that gait: with ?speed= in m/s, ?t= seconds of it before
//                 the first frame (3 where none is given), and
//                 ?gp=nod:0.3,nodPeak:0.5 to override the gait's numbers
//
// README.md describes the options too, at the end of "Checks and
// publishing".
//
// The idea. The module is one run from top to bottom: a small studio (a
// renderer, a room's light, a sun with a shadow, a floor), a camera on the
// chosen view, the bake, the horse with whatever the URL holds, and then a
// loop that only redraws. Nothing moves by itself: the pose is the one the
// set-up left, and with ?gait the animation advances only when a script calls
// window.__step(dt). So the script decides when time passes, and can set a
// frame beside one of the footage (docs/VIDEO-REFERENCE.md).
//
// What it leaves out. Everything of the page that is not the horse: the
// world, the grass, the post-processing, the panel, the keys, the sound. It
// does not use the mesh cache: every load bakes the mesh, or with ?bakefile
// downloads it. No script in this repository calls the functions it leaves
// on window.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bakeInWorker, Horse } from './horse/Horse.js';
import { bakeFile } from './horse/bakefile.js';
import { sculptKey } from './horse/cache.js';
import { Locomotion } from './horse/Locomotion.js';
import { GAITS } from './horse/gaits.js';
import { Hair } from './horse/Hair.js';
import { MANE_COLORS } from './horse/coat.js';
import { addFacialHairs } from './horse/FacialHairs.js';

// What the URL asks for and the bake needs to know before it starts.
const params = new URLSearchParams(location.search);
const view = params.get('view') || 'side';
const cell = parseFloat(params.get('cell') || '0.009');
const wire = params.has('wire');
// ?bakefile: load the file the build baked (bakefile.js) instead of baking here
const file = params.has('bakefile') ? new URL(bakeFile(sculptKey(cell)), document.baseURI).href : null;

// The studio. A pixel ratio of 1 makes a frame as many pixels as the window
// measures, on any screen. preserveDrawingBuffer keeps a drawn frame in the
// canvas, so that it can be read back afterwards.
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// Grey all round: a flat background, and three.js's room as the environment
// that lights the horse from every side.
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9aa3ad');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.6;

// One sun, above the horse and on the camera's side of it in the side view.
// Its shadow camera takes in 4 m by 3 m around the origin, where the horse
// stands.
const sun = new THREE.DirectionalLight('#fff3e0', 2.6);
sun.position.set(2, 4, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2.5, bottom: -0.5, near: 0.1, far: 12 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(new THREE.HemisphereLight('#cfe0ff', '#6b5a48', 0.5));

// The floor, 20 m square, there to catch the shadow.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: '#7d725f', roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// The camera: a vertical field of view of 30°, and the mouse can orbit it. A
// view is the camera's position and the point it looks at, in m. The horse
// stands at the origin and faces +x, so `side` shows its right side and
// `left` its left.
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 100);
const controls = new OrbitControls(camera, renderer.domElement);
const views = {
  side: [[0.15, 1.05, 6.2], [0.15, 1.0, 0]],
  left: [[0.15, 1.05, -6.2], [0.15, 1.0, 0]],
  front: [[6.0, 1.2, 0.0], [0, 1.0, 0]],
  back: [[-6.0, 1.3, 0.0], [0, 1.0, 0]],
  top: [[0.15, 7.5, 0.01], [0.15, 1.0, 0]],
  q34: [[3.6, 1.7, 4.2], [0.15, 1.0, 0]],
  rq34: [[-3.8, 1.8, 3.8], [-0.1, 1.0, 0]],
  head: [[2.05, 1.95, 1.05], [1.2, 1.78, 0.0]],
  headside: [[1.2, 1.8, 1.45], [1.2, 1.78, 0.0]],
  headfront: [[2.7, 1.9, 0.0], [1.25, 1.76, 0.0]],
  eye: [[1.45, 1.92, 0.55], [1.2, 1.9, 0.08]],
  eyeclose: [[1.3, 1.83, 0.36], [1.187, 1.847, 0.074]],
  muzzle: [[1.62, 1.6, 0.42], [1.3, 1.52, 0.0]],
  muzzleside: [[1.3, 1.55, 0.62], [1.29, 1.53, 0.0]],
  muzzlefront: [[1.85, 1.5, 0.0], [1.31, 1.53, 0.0]],
  ear: [[1.45, 2.15, 0.35], [1.12, 2.1, 0.06]],
  legs: [[0.6, 0.5, 2.6], [0.0, 0.45, 0]],
  hindlegs: [[-0.45, 0.6, 1.35], [-0.75, 0.45, 0.1]],
  hindhoof: [[-0.55, 0.32, 0.85], [-0.8, 0.22, 0.12]],
  hoof: [[1.2, 0.25, 0.9], [0.55, 0.1, 0.13]],
};
const [cp, ct] = views[view] || views.side;
camera.position.set(...cp);
controls.target.set(...ct);
controls.update();

// A line of text in the corner: the bake's progress, then the vertex count
// and where the mesh came from.
const status = document.createElement('div');
status.style.cssText = 'position:fixed;left:8px;top:8px;font:12px monospace;color:#000';
document.body.appendChild(status);

// The horse. The module waits here for the mesh; everything below has it.
const baked = await bakeInWorker(cell, (p, l) => (status.textContent = `${l} ${(p * 100) | 0}%`), { file });
status.textContent = `verts ${baked.positions.length / 3} (${baked.source})`;
const horse = new Horse(baked, { coat: params.get('coat') || 'chestnut' });
if (wire) horse.material.wireframe = true;
scene.add(horse.group);
if (params.has('skel')) {
  const helper = new THREE.SkeletonHelper(horse.mesh);
  scene.add(helper);
}
window.__horse = horse; // for a script, and for the browser's console
// ?blaze=0 hides the blaze (shown by default)
if (params.has('blaze')) horse.material.userData.uniforms.uBlaze.value = parseFloat(params.get('blaze'));
// ?flare=0..1 holds the nostrils flared
if (params.has('flare')) horse.material.userData.uniforms.uFlare.value = parseFloat(params.get('flare'));
// ?jaw=open,side,part holds the lower jaw and parts the lips (rad; jaw.js)
if (params.has('jaw')) {
  const [open = 0, side = 0, part = 0] = params.get('jaw').split(',').map(parseFloat);
  horse.material.userData.uniforms.uJaw.value.set(open, side, part);
}
// ?bulge=metres sets the muscle swelling at full activation (0: off)
if (params.has('bulge')) horse.material.userData.uniforms.uBulge.value = parseFloat(params.get('bulge'));
// ?lbs skins the body linearly (no centres of rotation), for comparison
if (params.has('lbs')) horse.setLbs(true);
// ?blink=0..1 holds the upper lids part-closed (0 open, 1 closed): a blink of
// that depth is set to the moment the lids have closed (0.085 s in, Eyes.js),
// the next one is put off for good, and nothing on this page updates the eyes
// after that.
if (params.has('blink')) {
  const b = parseFloat(params.get('blink'));
  horse.eyes.update(0, { headLook: { yaw: 0, tYaw: 0 }, standing: false });
  horse.eyes.blink.next = 1e9;
  horse.eyes.blink.t = 0.085;
  horse.eyes.blink.amp = b;
  horse.eyes.update(0.001, { headLook: { yaw: 0, tYaw: 0 }, standing: false });
}
// Mane, forelock, tail and facial hairs. sunDir is the way the light travels:
// Hair.js hands it to the material that draws the hair into the shadow map.
const hair = params.has('nohair') ? null : new Hair(horse, { color: MANE_COLORS[params.get('coat') || 'chestnut'] });
if (hair) scene.add(hair.group);
const facial = params.has('nohair') ? null : addFacialHairs(horse);
const sunDir = new THREE.Vector3().copy(sun.position).normalize().negate();
// ?gait: the horse is run for ?t seconds in steps of 1/60 s, so that the
// first frame shows it in its stride with the hair streaming, and then held.
let loco = null;
if (params.has('gait')) {
  // ?gp=nod:0.3,nodPeak:0.5 overrides the gait's numeric parameters (tuning)
  for (const kv of (params.get('gp') || '').split(',').filter(Boolean)) {
    const [k, val] = kv.split(':');
    GAITS[params.get('gait')][k] = parseFloat(val);
  }
  loco = new Locomotion(horse);
  loco.setGait(params.get('gait'));
  if (params.has('speed')) loco.targetSpeed = parseFloat(params.get('speed'));
  loco.speed = loco.targetSpeed;
  const T = parseFloat(params.get('t') || '3');
  const vel = new THREE.Vector3();
  for (let t = 0; t < T; t += 1 / 60) {
    loco.update(1 / 60);
    vel.set(Math.cos(loco.yaw), 0, -Math.sin(loco.yaw)).multiplyScalar(loco.speed);
    horse.group.updateMatrixWorld(true);
    if (hair) hair.update(1 / 60, vel, sunDir);
  }
  // keep the camera framing relative to the horse: the run has carried it
  // away from the origin, and the camera, the floor and the sun go with it
  const off = horse.group.position.clone();
  camera.position.add(off);
  controls.target.add(off);
  ground.position.x = off.x;
  ground.position.z = off.z;
  sun.position.add(off);
  sun.target.position.copy(off);
  scene.add(sun.target);
  window.__loco = loco;
  // window.__step(dt): advance the animation, keep the camera framing, render,
  // and return the frame (for gait captures compared against footage)
  const last = horse.group.position.clone();
  window.__step = (dt) => {
    loco.update(dt);
    horse.material.userData.uniforms.uMuscle.value.set(loco.muscle);
    horse.material.userData.uniforms.uTwitch.value.copy(loco.twitch);
    if (!params.has('jaw')) horse.material.userData.uniforms.uJaw.value.set(loco.act.o.jaw, loco.act.o.jawSide, loco.act.o.jawPart);
    horse.group.updateMatrixWorld(true);
    vel.set(Math.cos(loco.yaw), 0, -Math.sin(loco.yaw)).multiplyScalar(loco.speed);
    if (hair) hair.update(dt, vel, sunDir);
    const d = horse.group.position.clone().sub(last);
    last.copy(horse.group.position);
    camera.position.add(d);
    controls.target.add(d);
    ground.position.x += d.x;
    ground.position.z += d.z;
    sun.position.add(d);
    sun.target.position.add(d);
    controls.update();
    renderer.render(scene, camera);
    return {
      img: renderer.domElement.toDataURL('image/png'),
      phase: loco.phase,
      stance: Object.fromEntries(loco.legs.map((l) => [l.name, l.stance])),
    };
  };
}

// The page's own loop: it redraws, so that the mouse can orbit, and advances
// nothing.
function frame() {
  controls.update();
  if (loco) horse.material.userData.uniforms.uMuscle.value.set(loco.muscle);
  if (facial) facial.update(camera);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
// A standing horse's hair is given 120 steps of 1/60 s (2 s) to settle.
if (hair && !params.has('gait')) {
  horse.group.updateMatrixWorld(true);
  for (let i = 0; i < 120; i++) hair.update(1 / 60, new THREE.Vector3(), sunDir);
}
// window.__preview.shot(view, variant): render one of `views` (or a
// [position, target] pair) and return it as a PNG data URL, so a capture
// script can take many views from one bake. Variants: 'flip' reverses the
// hair direction (tangent attribute), 'back' moves the sun behind the horse,
// facing the camera. Both are undone before it returns.
window.__preview = {
  shot(name, variant = '') {
    const [p, t] = Array.isArray(name) ? name : views[name] || views.side;
    camera.position.set(...p);
    controls.target.set(...t);
    controls.update();
    const tan = horse.geometry.attributes.tangent;
    const sunPos = sun.position.clone();
    if (variant === 'flip') {
      for (let i = 0; i < tan.count; i++) tan.setXYZ(i, -tan.getX(i), -tan.getY(i), -tan.getZ(i));
      tan.needsUpdate = true;
    }
    if (variant === 'back') {
      const d = controls.target.clone().sub(camera.position).setY(0).normalize();
      sun.position.copy(controls.target).addScaledVector(d, 4).setY(3);
    }
    if (facial) facial.update(camera);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    if (variant === 'flip') {
      for (let i = 0; i < tan.count; i++) tan.setXYZ(i, -tan.getX(i), -tan.getY(i), -tan.getZ(i));
      tan.needsUpdate = true;
    }
    sun.position.copy(sunPos);
    return url;
  },
};
window.__ready = true; // tells a script that the page can be driven
