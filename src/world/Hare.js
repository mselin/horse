// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// A hare that sits in the grass near the horse and bolts when it comes close.
//
// What it is for. The scene is built to match the South Unit of Theodore
// Roosevelt National Park, whose hare is the white-tailed jackrabbit
// (docs/research/setting.md): long black-tipped ears, a grey-brown summer
// coat and a tail that is white all over. It is the one animal on the ground
// near the horse.
//
// How it is loaded. World makes one Hare with a seeded random function, puts
// its mesh into the scene and calls update() each frame with the frame's time,
// the horse's place and the camera.
//
// The idea. At the distance a hare keeps, it is a few dozen pixels: a rounded
// body, long ears and how it moves. So the hare is fourteen balls, each
// squeezed into an ellipsoid: rump, trunk, chest, head, muzzle, two ears, two
// forelegs, two thighs, two hind feet and a tail. They hang on six joints that
// all turn about the axis from flank to flank, which makes a pose a handful of
// angles in one plane and no skinning. update() works out the angles and
// shape() writes the balls' points where the pose puts them.
// What the hare does is what a hare does by day: it sits up and watches, lopes
// a few bounds to another spot now and then, presses itself flat with its ears
// laid back when the horse comes near, and bolts in a zigzag when it comes too
// near. It minds the camera as it minds the horse, so that it is never seen
// from close by, where its balls would show. Left far behind, another hare is
// sitting somewhere near the horse, out of the camera's view when there is
// such a spot.
//
// What it leaves out. Fur, eyes, feeding, a second hare, the white winter
// coat and a shadow: the sun's shadow map is 8 m around the horse, and the
// hare mostly stays further off. It does not look for short grass to sit in,
// so in a tall stand only its head and ears show.

import * as THREE from 'three';

// What it does when. The distances and speeds are by eye. docs/research/
// setting.md gives a hare 60 cm of length and says it lies in the grass by day
// and bounds off zigzagging; nothing here was measured from a hare. It sits
// tight until the horse is nearly on it, as a hare does, and that lets the
// page open on it 3.5 m from the horse.
const FLAT = 3.2; // m from the horse or the camera: nearer than this it lies flat
const BOLT = 2; // m: nearer than this it runs
const LOST = 60; // m: further than this, a hare is sitting somewhere nearer
const DASH = 13; // m/s when it bolts
const LOPE = 3; // m/s from one spot to another
const BOUND = 1.1; // m covered in one bound at a lope
const DASH_BOUND = 2.4; // m in one bound of a dash

// The balls. Each is [joint, centre x, y, side z, radius x, y, z, colour]: the
// centre from its joint in metres, +x ahead and +y up, and z from the midline
// to both sides where the part is a pair. The outline is by eye, to a hare
// 0.55 m from nose to tail (the research gives the jackrabbit 56 to 65 cm)
// whose ears' tips are 0.54 m up when it sits upright.
const RUMP = 0, TRUNK = 1, HEAD = 2, EAR = 3, FORE = 4, THIGH = 5, FOOT = 6;
const FUR = 0, TIP = 1, SCUT = 2;
const BALLS = [
  [RUMP, -0.02, 0.01, 0, 0.12, 0.105, 0.085, FUR],
  [RUMP, -0.14, 0.03, 0, 0.035, 0.03, 0.03, SCUT],
  [TRUNK, 0.12, 0.005, 0, 0.14, 0.085, 0.075, FUR],
  [TRUNK, 0.22, 0.01, 0, 0.075, 0.08, 0.065, FUR],
  [HEAD, 0.035, 0.015, 0, 0.062, 0.05, 0.045, FUR],
  [HEAD, 0.09, -0.005, 0, 0.038, 0.032, 0.03, FUR],
  [EAR, 0, 0.07, 0.024, 0.014, 0.075, 0.024, TIP],
  [FORE, 0, -0.085, 0.04, 0.021, 0.095, 0.021, FUR],
  [THIGH, 0.035, -0.03, 0.062, 0.09, 0.07, 0.036, FUR],
  [FOOT, 0.065, 0, 0.068, 0.075, 0.016, 0.02, FUR],
];
// One ball: 10 segments round and 7 from pole to pole, 120 triangles.
const BALL = new THREE.SphereGeometry(1, 10, 7);
// Grey-brown above and pale below, black at the ears' tips and a white tail:
// the colours are by eye.
const TAWNY = [0.19, 0.14, 0.09], PALE = [0.5, 0.42, 0.3], BLACK = [0.03, 0.025, 0.02], WHITE = [0.8, 0.78, 0.72];

export class Hare {
  // random: a function that gives the next number between 0 and 1.
  constructor(random) {
    this.random = random;
    // every pair is two balls
    this.balls = BALLS.flatMap((b) => (b[3] ? [b, b.map((v, i) => (i === 3 ? -v : v))] : [b]));
    const n = this.balls.length * BALL.attributes.position.count;
    const geo = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const index = [];
    this.balls.forEach((ball, k) => {
      for (const i of BALL.index.array) index.push(i + k * BALL.attributes.position.count);
      this.paint(geo.attributes.color, k, ball[7]);
    });
    geo.setIndex(index);
    // the points move with the pose, so the sphere that culls it is given: the hare fits in it in every pose
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.25, 0), 0.6);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.frustum = new THREE.Frustum();
    this.view = new THREE.Matrix4();
    this.spot = new THREE.Vector3();
    // It starts 3.5 m from where the horse does, sitting up at the edge of
    // the tall grass beyond it, right of the horse in the page as it loads: a
    // spot found by trying. Two others, 7 m off in the tall grass, hid all of
    // it or all but its ears. The pose: up, 1 sitting up
    // and 0 level; ears, 1 raised and 0 laid back; go, 1 bounding and 0 still;
    // phase, turns of the bound.
    this.mesh.position.set(1.3, 0, -3.3);
    this.heading = 2.45;
    this.up = this.ears = 1;
    this.go = this.phase = this.run = this.clock = 0;
    this.speed = LOPE;
    this.wait = 14;
    this.shape();
  }

  // The colours of ball k, which never change: by how far up the ball a point is.
  paint(color, k, kind) {
    const y = BALL.attributes.position;
    for (let i = 0; i < y.count; i++) {
      const h = y.getY(i);
      const top = THREE.MathUtils.smoothstep(h, -0.8, -0.1);
      let c = TAWNY.map((v, j) => PALE[j] + (v - PALE[j]) * top);
      if (kind === TIP && h > 0.4) c = BLACK;
      if (kind === SCUT) c = WHITE;
      color.setXYZ(k * y.count + i, ...c);
    }
  }

  // One frame: what the hare does about whichever is nearer, the horse or the
  // camera, then where it is and how it holds itself. dt in seconds, horse the
  // horse's place. It minds the camera so that it is never seen from close by,
  // where its fourteen balls would show.
  update(dt, horse, camera) {
    const p = this.mesh.position, c = camera.position;
    const dh = Math.hypot(p.x - horse.x, p.z - horse.z), dc = Math.hypot(p.x - c.x, p.z - c.z);
    const from = dh < dc ? horse : c, d = Math.min(dh, dc), away = Math.atan2(p.z - from.z, p.x - from.x);
    this.clock += dt;
    if (dh > LOST) this.settle(horse, camera);
    else if (d < BOLT) this.bolt(away);
    else if (this.run <= 0 && d > FLAT && (this.wait -= dt) < 0) {
      // a lope to another spot: any way when nothing is within 15 m, and
      // otherwise not toward what it is watching
      this.heading = away + (this.random() - 0.5) * (d > 15 ? 2 * Math.PI : 3.8);
      this.run = 4 + 4 * this.random();
      this.speed = LOPE;
      this.wait = 8 + 12 * this.random();
    }
    if (this.run > 0) this.bound(dt);
    // the pose follows what it is doing, over a fifth of a second
    const k = Math.min(1, dt * 5), moving = this.run > 0, near = d < FLAT;
    this.go = ease(this.go, moving ? 1 : 0, k);
    this.up = ease(this.up, moving || near ? 0 : 1, k);
    this.ears = ease(this.ears, near || this.speed === DASH ? 0 : 1, k);
    this.mesh.rotation.y = -this.heading;
    // a hare that holds still keeps the points it has
    const pose = this.go + 3 * this.up + 7 * this.ears + this.phase;
    if (pose !== this.posed) this.shape();
    this.posed = pose;
  }

  // It runs from what came too near, a little to one side so as to leave its
  // path, and for at least 30 m more while that stays near.
  bolt(away) {
    if (this.run <= 0 || this.speed < DASH) this.heading = away + (this.random() < 0.5 ? -0.5 : 0.5);
    this.run = Math.max(this.run, 30);
    this.speed = DASH;
  }

  // One frame of a run. A bolting hare swerves: its heading swings a quarter
  // turn either way every three seconds. When the run is over it lopes again.
  bound(dt) {
    const p = this.mesh.position, dash = this.speed === DASH, step = this.speed * dt;
    if (dash) this.heading += 1.6 * Math.cos(this.clock * 2.1) * dt;
    p.x += Math.cos(this.heading) * step;
    p.z += Math.sin(this.heading) * step;
    this.phase += step / (dash ? DASH_BOUND : BOUND);
    this.run -= step;
    if (this.run <= 0) this.speed = LOPE;
  }

  // A hare is sitting 14 to 26 m from the horse: of eight spots, the first one
  // that the camera does not see, or else the last.
  settle(horse, camera) {
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
    for (let i = 0; i < 8; i++) {
      const b = this.random() * 2 * Math.PI, r = 14 + 12 * this.random();
      this.spot.set(horse.x + r * Math.cos(b), 0.2, horse.z + r * Math.sin(b));
      if (!this.frustum.containsPoint(this.spot)) break;
    }
    this.mesh.position.set(this.spot.x, 0, this.spot.z);
    this.heading = this.random() * 2 * Math.PI;
    this.run = this.go = 0;
    this.up = this.ears = 1;
  }

  // Writes every ball's points and normals for the pose. A joint is an angle
  // and a point in the plane of the hare's length and height; a ball's points
  // are turned by its joint's angle and set off from its point.
  shape() {
    const { up, ears, go } = this, s = Math.sin(this.phase * 2 * Math.PI), c = Math.cos(this.phase * 2 * Math.PI);
    // Sitting up, the rump is on the ground and the trunk stands 66 degrees
    // from level, which lifts the head and ears over grass 0.45 m high. Lying
    // flat, the forelegs lie out ahead. In a bound the back flexes, the
    // forelegs reach while the hind legs drive, and the hare leaves the ground
    // after the drive.
    const joints = [];
    const joint = (parent, x, y, turn) => {
      const a = parent ? parent.a + turn : turn, ca = parent ? Math.cos(parent.a) : 1, sa = parent ? Math.sin(parent.a) : 0;
      return { a, x: (parent ? parent.x : 0) + ca * x - sa * y, y: (parent ? parent.y : 0) + sa * x + ca * y };
    };
    const still = (1 - up) * (1 - go);
    joints[RUMP] = joint(null, -0.12, 0.1 + go * (0.03 + 0.06 * Math.max(0, s - 0.6 * c)), go * 0.12 * c);
    joints[TRUNK] = joint(joints[RUMP], 0.03, 0.01, 1.15 * up + go * 0.2 * s);
    joints[HEAD] = joint(joints[TRUNK], 0.27, 0.05, 0.15 - 1.1 * up - go * 0.2 * s);
    joints[EAR] = joint(joints[HEAD], -0.012, 0.03, 1.62 - 1.5 * ears);
    joints[FORE] = joint(joints[TRUNK], 0.21, -0.03, 1.35 * still - 0.85 * up - go * (0.25 + 0.8 * c));
    joints[THIGH] = joint(joints[RUMP], 0.02, -0.02 + 0.03 * still, go * (0.1 - 0.8 * s));
    joints[FOOT] = joint(joints[THIGH], -0.03, -0.085, go * (0.3 + 0.9 * s));
    const pos = this.mesh.geometry.attributes.position, nor = this.mesh.geometry.attributes.normal, unit = BALL.attributes.position;
    this.balls.forEach(([j, cx, cy, cz, rx, ry, rz], k) => {
      const { a, x, y } = joints[j], ca = Math.cos(a), sa = Math.sin(a);
      for (let i = 0; i < unit.count; i++) {
        const ux = unit.getX(i), uy = unit.getY(i), uz = unit.getZ(i);
        const px = cx + ux * rx, py = cy + uy * ry, nx = ux / rx, ny = uy / ry, nz = uz / rz, nl = Math.hypot(nx, ny, nz);
        pos.setXYZ(k * unit.count + i, x + ca * px - sa * py, y + sa * px + ca * py, cz + uz * rz);
        nor.setXYZ(k * unit.count + i, (ca * nx - sa * ny) / nl, (sa * nx + ca * ny) / nl, nz / nl);
      }
    });
    pos.needsUpdate = nor.needsUpdate = true;
  }
}

// A pose value on its way to where it is going: a share k of the way each
// frame, and there once it is within a five-hundredth.
function ease(value, target, k) {
  return Math.abs(target - value) < 0.002 ? target : value + (target - value) * k;
}
