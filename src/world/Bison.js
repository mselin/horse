// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// A herd of bison grazing far off on the plain.
//
// What it is for. The scene is built to match the South Unit of Theodore
// Roosevelt National Park, where the horses share the grass with a herd of
// bison (docs/research/setting.md). Nothing says that place from afar as a
// line of dark, humped backs in the grass does.
//
// How it is loaded. World makes one Bison with a seeded random function, puts
// its mesh into the scene and calls update() each frame with the point the
// scene is centred on.
//
// The idea. At 120 m a bison is fifteen pixels high on a screen of 720: a dark
// hump, a lighter rump, a low head and the hint of legs. So each animal is
// five balls squeezed into ellipsoids, and the whole herd is one mesh with a
// colour at each vertex, lit and hazed like everything else. The herd belongs
// to the backdrop, as the buttes and the eagle do: it keeps its place from the
// point the scene is centred on, so the horse never reaches it and its balls
// are never seen from close by.
//
// What it leaves out. Any movement: no walking, no lifting of a head, no
// swishing tail. Horns, beards, shadows and dust. A herd that stays where it
// is on the ground while the horse gallops past.

import * as THREE from 'three';

// The herd. A bull stands some 1.8 m at the hump and is 3 m long; a cow is a
// sixth smaller and a calf of the year under half (general figures, not the
// park's). The park holds 200 to 400 bison (docs/research/setting.md); eleven
// of them graze here. Where they stand is by eye: far enough to be shapes,
// near enough to be seen, and left of the horse in the page as it loads.
const HEAD_COUNT = 11;
const AWAY = 120; // m from the scene's centre to the herd's
const BEARING = 3.75; // rad from the +x axis toward +z
const SPREAD = [34, 12]; // m, half the herd's length and half its depth

// One bull, its nose toward +x, in metres: [centre x, y, radius x, y, z,
// colour]. A grazing animal's head hangs GRAZE lower. The fore is the dark
// brown of the cape, the rump the lighter brown of the short coat behind it.
const DARK = [0.035, 0.026, 0.02], BROWN = [0.07, 0.046, 0.03], CALF = [0.26, 0.15, 0.07];
const BALLS = [
  [-0.55, 0.98, 0.95, 0.46, 0.4, BROWN], // barrel and rump
  [0.5, 1.2, 0.62, 0.62, 0.45, DARK], // shoulders and hump
  [1.22, 0.85, 0.36, 0.4, 0.27, DARK], // head
  [0.5, 0.4, 0.14, 0.45, 0.3, DARK], // forelegs, the pair as one
  [-1.0, 0.4, 0.13, 0.45, 0.28, BROWN], // hind legs
];
const HEAD = 2;
const GRAZE = 0.45; // m
const BALL = new THREE.SphereGeometry(1, 8, 5); // 64 triangles a ball

export class Bison {
  constructor(random) {
    const n = BALL.attributes.position.count, per = BALLS.length * n;
    const pos = new Float32Array(HEAD_COUNT * per * 3), nor = new Float32Array(pos.length), col = new Float32Array(pos.length);
    const index = [];
    for (let i = 0; i < HEAD_COUNT; i++) {
      // every fourth is a calf and stands by the animal before it; of the
      // others one in three is a bull
      const calf = i % 4 === 3, size = calf ? 0.45 : random() < 0.33 ? 1 : 0.84;
      const at = calf ? [this.last[0] + 2, this.last[1] + 1.5] : [(2 * random() - 1) * SPREAD[0], (2 * random() - 1) * SPREAD[1]];
      this.last = at;
      // most graze the same way, into the wind
      const turn = 0.4 + (random() - 0.5) * 1.6, grazing = random() < 0.7;
      const c = Math.cos(turn) * size, s = Math.sin(turn) * size;
      BALLS.forEach(([bx, by, rx, ry, rz, colour], b) => {
        const y0 = b === HEAD && grazing ? by - GRAZE : by;
        const o = (i * BALLS.length + b) * n;
        for (let v = 0; v < n; v++) {
          const ux = BALL.attributes.position.getX(v), uy = BALL.attributes.position.getY(v), uz = BALL.attributes.position.getZ(v);
          const x = bx + ux * rx, z = uz * rz, k = (o + v) * 3;
          pos.set([at[0] + x * c - z * s, (y0 + uy * ry) * size, at[1] + x * s + z * c], k);
          // an ellipsoid's normal: the ball's, divided by the radii
          const nx = ux / rx, nz = uz / rz;
          nor.set([nx * c - nz * s, (uy / ry) * size, nx * s + nz * c], k);
          col.set(calf ? CALF : colour, k);
        }
        for (const v of BALL.index.array) index.push(o + v);
      });
    }
    const geo = new THREE.BufferGeometry();
    for (const [name, values] of Object.entries({ position: pos, normal: nor, color: col })) geo.setAttribute(name, new THREE.BufferAttribute(values, 3));
    geo.setIndex(index);
    geo.normalizeNormals();
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.mesh.rotation.y = -BEARING - Math.PI / 2;
  }

  // Keeps the herd in its place from the point the scene is centred on.
  update(focus) {
    this.mesh.position.set(focus.x + AWAY * Math.cos(BEARING), 0, focus.z + AWAY * Math.sin(BEARING));
  }
}
