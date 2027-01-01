// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The small birds of the plain: a western meadowlark and two magpies.
//
// What it is for. The scene is built to match the South Unit of Theodore
// Roosevelt National Park, whose grass has a meadowlark on every tall stalk
// and magpies about its herds (docs/research/setting.md). The eagle is far
// overhead and the bison far off; these are the animals near the horse.
//
// How it is loaded. World makes one Birds with a seeded random function, puts
// its mesh into the scene and calls update() each frame with the point the
// scene is centred on, the horse's place and the camera.
//
// The idea. A small bird at ten metres is twenty pixels long, and what tells
// one kind from another is its pattern: the meadowlark's yellow breast with a
// black band across it, the magpie's black and white and its long tail. So a
// bird is two ellipsoids, body and head, with flat wings and a flat tail, and
// a colour at each vertex. All three birds are one mesh, whose points are
// written each frame from where each bird is and how it holds itself. A bird
// does one thing: it flies from where it sits to another spot near the horse,
// in a low arc, and sits there a while. The meadowlark sits on top of a dry
// stalk that comes with it, turned toward the viewer as a bird that watches
// is, so that its breast shows. The magpies come down into the grass. Each
// takes off when the horse comes too near, and one the horse has left behind
// comes flying in from 60 m off.
//
// What it leaves out. Song, bills, legs, eyes and feet. Wingbeats are one
// hinge at the shoulder. The birds do not mind each other, the camera or the
// eagle, and cast no shadow.

import * as THREE from 'three';

// The two kinds. Lengths are in metres, and the sizes are general figures for
// the birds, not the park's: a magpie is 47 cm long, half of it tail, and
// 58 cm across the wings; a western meadowlark 22 cm and 38 cm. How they fly
// is by eye: speed in m/s, the height of a flight's arc, wingbeats a second,
// how far from the scene's centre they land, how many seconds they sit, how
// high (a magpie in the grass, the lark on its stalk), how upright in radians,
// and how near the horse may come.
// coat and hood give the colour of a point of the body and the head, from its
// place on a ball of radius one: x toward the bill, y up.
const BLACK = [0.02, 0.02, 0.025], WHITE = [0.75, 0.75, 0.72], BROWN = [0.2, 0.14, 0.08], YELLOW = [0.8, 0.58, 0.04];
const MAGPIE = {
  body: [0.11, 0.055, 0.05], head: [0.12, 0.035, 0.035], tail: 0.25, span: 0.58,
  coat: (x, y) => (y < -0.1 && x < 0.35 ? WHITE : BLACK), hood: () => BLACK, wing: [BLACK, WHITE],
  speed: 9, arc: 4, beat: 5, range: [30, 70], rest: [5, 15], perch: 0.12, sit: 0.25, shy: 12,
};
const LARK = {
  body: [0.075, 0.045, 0.042], head: [0.075, 0.035, 0.028], tail: 0.06, span: 0.38,
  // brown above, yellow below, and the black band across the breast
  coat: (x, y) => (y > 0.15 ? BROWN : x > 0.3 && x < 0.65 ? BLACK : YELLOW), hood: (x, y) => (y < 0 ? YELLOW : BROWN), wing: [BROWN, BROWN],
  speed: 7, arc: 1.2, beat: 10, range: [8, 16], rest: [15, 40], perch: 1.3, sit: 0.8, shy: 5, stalk: true,
};
const LOST = 110; // m from the scene's centre: a bird further off comes in anew
const FOLD = -1.35; // rad: a sitting bird's wings hang along its sides
const BALL = new THREE.SphereGeometry(1, 6, 4).toNonIndexed(); // 36 triangles
const RIGID = 0, WING = 1, STALK = 2;

export class Birds {
  constructor(random) {
    this.random = random;
    this.clock = 0;
    // The page opens on the lark on its stalk 12 m from the camera, right of
    // the horse, one magpie crossing behind it and one in the grass.
    this.birds = [
      bird(LARK, [0.95, 1.345, -5.9], [0.95, 1.345, -5.9], 1, 25),
      bird(MAGPIE, [-47.6, 2, -18.9], [-2.1, 0.175, -49.7], 0.3, 0),
      bird(MAGPIE, [-9.7, 0.175, -30.7], [-9.7, 0.175, -30.7], 1, 6),
    ];
    const count = this.birds.reduce((sum, b) => sum + b.shape.part.length, 0);
    const geo = new THREE.BufferGeometry();
    this.points = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    geo.setAttribute('position', this.points);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.birds.flatMap((b) => b.shape.col)), 3));
    // flat shading: the shader takes each triangle's normal from its own
    // points, so none has to be worked out here every frame
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }));
    // its points are written in the world's own frame, wherever the birds are
    this.mesh.frustumCulled = false;
  }

  // One frame: each bird goes on with what it is doing, and the mesh takes its
  // new points. dt in seconds.
  update(dt, focus, horse, camera) {
    this.clock += dt;
    let at = 0;
    for (const b of this.birds) {
      this.move(b, dt, focus, horse, camera);
      at = pose(b, this.points, at);
    }
    this.points.needsUpdate = true;
  }

  // What one bird does in a frame. A sitting bird waits, and takes off when
  // its wait is over or the horse is near. A flying one follows its arc, beats
  // its wings and sits down at the end.
  move(b, dt, focus, horse, camera) {
    const k = b.kind, p = b.pos;
    if (Math.hypot(p.x - focus.x, p.z - focus.z) > LOST) {
      const a = this.random() * 2 * Math.PI;
      p.set(focus.x + 60 * Math.cos(a), 3, focus.z + 60 * Math.sin(a));
      this.launch(b, focus);
    }
    if (b.u < 1) return this.fly(b, dt);
    b.wait -= dt;
    if (b.wait < 0 || Math.hypot(p.x - horse.x, p.z - horse.z) < k.shy) this.launch(b, focus);
    else if (k.stalk) b.heading = Math.atan2(camera.position.z - p.z, camera.position.x - p.x) + 0.5;
  }

  // Sends a bird from where it is to a spot within its kind's range of the
  // scene's centre.
  launch(b, focus) {
    const k = b.kind, a = this.random() * 2 * Math.PI, r = k.range[0] + (k.range[1] - k.range[0]) * this.random();
    b.from.copy(b.pos);
    b.to.set(focus.x + r * Math.cos(a), k.perch + k.body[1], focus.z + r * Math.sin(a));
    b.u = 0;
  }

  // A frame of a flight: along the line to the spot, over an arc, nose along
  // the path. The lark beats in bursts and glides between them. At the end the
  // bird sits for a while, upright, its wings folded.
  fly(b, dt) {
    const k = b.kind, dist = Math.max(1, b.from.distanceTo(b.to));
    b.u = Math.min(1, b.u + (k.speed * dt) / dist);
    b.pos.lerpVectors(b.from, b.to, b.u);
    b.pos.y += k.arc * Math.sin(Math.PI * b.u);
    b.heading = Math.atan2(b.to.z - b.from.z, b.to.x - b.from.x);
    b.pitch = Math.atan((k.arc * Math.PI * Math.cos(Math.PI * b.u)) / dist);
    const gliding = k.stalk && Math.sin(this.clock * 5) < -0.2;
    b.wing = gliding ? 0.1 : 0.9 * Math.sin(this.clock * 2 * Math.PI * k.beat);
    if (b.u < 1) return;
    b.wait = k.rest[0] + (k.rest[1] - k.rest[0]) * this.random();
    b.pitch = k.sit;
    b.wing = FOLD;
  }
}

// A bird of a kind, on its way from one point to another: u is how far along
// it is, 1 when it sits, and wait the seconds it will still sit.
function bird(kind, from, to, u, wait) {
  const b = { kind, shape: birdShape(kind), from: new THREE.Vector3(...from), to: new THREE.Vector3(...to), pos: new THREE.Vector3(), u, wait };
  b.pos.lerpVectors(b.from, b.to, u);
  return Object.assign(b, { heading: 2.4, pitch: kind.sit, wing: FOLD });
}

// The points of one kind of bird in its own frame, +x toward the bill, +y up
// and +z along the right wing: loc, three numbers a point; part, what the
// point belongs to; col, its colour. A wing is two panels hinged at the
// shoulder, the tail a flat sheet with a fin, so that it shows from the side
// too, and the stalk two crossed strips one unit high.
function birdShape(k) {
  const [rx, ry, rz] = k.body, s = { loc: [], part: [], col: [] };
  const put = (part, colour, ...pts) => {
    for (const p of pts) {
      s.loc.push(...p);
      s.part.push(part);
      s.col.push(...colour);
    }
  };
  const quad = (part, colour, a, b, c, d) => put(part, colour, a, b, c, a, c, d);
  const u = BALL.attributes.position;
  for (let i = 0; i < u.count; i++) {
    put(RIGID, k.coat(u.getX(i), u.getY(i)), [u.getX(i) * rx, u.getY(i) * ry, u.getZ(i) * rz]);
    const h = k.head;
    put(RIGID, k.hood(u.getX(i), u.getY(i)), [h[0] + u.getX(i) * h[2], h[1] + u.getY(i) * h[2], u.getZ(i) * h[2]]);
  }
  const y = 0.4 * ry, back = -0.8 * rx, end = back - k.tail;
  for (const side of [1, -1]) {
    const z0 = side * shoulder(k), zm = side * 0.28 * k.span, zt = (side * k.span) / 2;
    quad(WING, k.wing[0], [0.5 * rx, y, z0], [0.35 * rx, y, zm], [-0.6 * rx, y, zm], [-0.6 * rx, y, z0]);
    quad(WING, k.wing[1], [0.35 * rx, y, zm], [0, y, zt], [-0.45 * rx, y, zt], [-0.6 * rx, y, zm]);
  }
  quad(RIGID, k.wing[0], [back, 0, 0.4 * rz], [end, 0, 0.7 * rz], [end, 0, -0.7 * rz], [back, 0, -0.4 * rz]);
  quad(RIGID, k.wing[0], [back, 0.25 * ry, 0], [end, 0.1 * ry, 0], [end, -0.1 * ry, 0], [back, -0.25 * ry, 0]);
  if (k.stalk) {
    quad(STALK, BROWN, [-0.008, 0, 0], [0.008, 0, 0], [0.008, 1, 0], [-0.008, 1, 0]);
    quad(STALK, BROWN, [0, 0, -0.008], [0, 0, 0.008], [0, 1, 0.008], [0, 1, -0.008]);
  }
  return s;
}

// How far from the body's middle line a wing is hinged.
function shoulder(k) {
  return 0.6 * k.body[2];
}

// Writes one bird's points into out from index at, and returns the index
// after them. The body turns by the bird's heading and pitch. A wing point
// swings about its shoulder by the wing's angle, and a folded wing is drawn in
// to a third of its length. The stalk stands from the ground to under a sitting
// bird, and is a point on the ground under a flying one.
function pose(b, out, at) {
  const { loc, part } = b.shape, p = b.pos, sitting = b.u >= 1;
  const ch = Math.cos(b.heading), sh = Math.sin(b.heading), cp = Math.cos(b.pitch), sp = Math.sin(b.pitch);
  const reach = sitting ? 0.3 : 1, z0 = shoulder(b.kind);
  for (let i = 0; i < part.length; i++, at++) {
    let x = loc[3 * i], y = loc[3 * i + 1], z = loc[3 * i + 2];
    if (part[i] === STALK) {
      out.setXYZ(at, p.x + x, sitting ? y * (p.y - b.kind.body[1]) : 0, p.z + z);
      continue;
    }
    if (part[i] === WING) {
      const along = (Math.abs(z) - z0) * reach;
      y += along * Math.sin(b.wing);
      z = Math.sign(z) * (z0 + along * Math.cos(b.wing));
    }
    // forward (ch cp, sp, sh cp), up (-ch sp, cp, -sh sp), right (-sh, 0, ch)
    out.setXYZ(at, p.x + x * ch * cp - y * ch * sp - z * sh, p.y + x * sp + y * cp, p.z + x * sh * cp - y * sh * sp + z * ch);
  }
  return at;
}
