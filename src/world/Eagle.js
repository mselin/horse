// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// An eagle that soars in circles over the plain.
//
// What it is for. The plain had no animal but the horse. Both places the scene
// may come to match have one large eagle over the grass, the wedge-tailed eagle
// or the golden eagle (docs/research/setting.md), so the first bird is an eagle
// and does not wait for the choice between them.
//
// How it is loaded. World makes one Eagle, puts its mesh into the scene and
// calls update() each frame with its own clock and the point the scene is
// centred on.
//
// The idea. A soaring eagle seen from the ground is a shape against the sky:
// long broad wings held in a shallow V, their tips splayed into fingers, a
// short head and a fan of a tail. So the bird is one flat mesh of 26 triangles
// in one dark colour, lit like everything else. It does not flap. It flies a
// level circle at a steady speed, and it banks as far as that turn asks: the
// lift has to carry the weight and turn the bird, so the tangent of the bank is
// speed² / (g × radius). The circle belongs to the backdrop, as the hills do:
// its centre keeps its place from the point the scene is centred on, and
// wanders slowly. Where the bird is depends on the time alone, so a frame can
// be repeated.
//
// What it leaves out. Wingbeats, a head that looks about, a stoop, a perch, a
// shadow on the ground and the haze: at this distance the haze takes little.
// The tail is a plain fan. A wedge-tailed eagle's diamond and a golden eagle's
// square wait for the place.

import * as THREE from 'three';

// The flight. The span lies between the 1.8 and 2.5 m that
// docs/research/setting.md gives for an eagle. The rest is by eye: a circle
// wide enough to read as soaring, low and near enough that the bird is some
// 16 pixels across on a screen 720 pixels high, and placed in the sky of the
// page as it loads. At 230 m it was 8 pixels there, a fleck.
const SPAN = 2.2; // m, wing tip to wing tip
const SPEED = 10; // m/s through the air
const TURN = 30; // m, the circle's radius: once round in 19 s
const BANK = Math.atan((SPEED * SPEED) / (9.81 * TURN)); // 19 degrees
const AWAY = 150; // m from the scene's centre to the circle's
const BEARING = 4.05; // rad from the +x axis toward +z, where the circle starts
const HEIGHT = 30; // m above the plain, in the middle of its slow rise and fall
// It starts on the near side of its circle. There it banks away from the
// viewer and shows its whole underside: on the far side it is seen edge-on.
const START = BEARING - Math.PI - 0.5; // rad round the circle
const BROWN = '#17110c'; // dark brown, both eagles' colour at a distance

export class Eagle {
  constructor() {
    this.mesh = new THREE.Mesh(eagleShape(), new THREE.MeshLambertMaterial({ color: BROWN, side: THREE.DoubleSide }));
  }

  // Puts the bird where it is at a time in seconds, round a circle that keeps
  // its place from focus. The bird's own axes are +x ahead, +y up and +z along
  // the right wing. It turns to the right, so the right wing points at the
  // circle's centre and is the one that drops.
  update(time, focus) {
    const a = START + (time * SPEED) / TURN;
    // the circle's centre swings 30 degrees either way in ten minutes, and the
    // bird rises and sinks 8 m in four
    const b = BEARING + 0.5 * Math.sin(time * 0.0105);
    const m = this.mesh;
    m.position.set(
      focus.x + AWAY * Math.cos(b) + TURN * Math.cos(a),
      HEIGHT + 8 * Math.sin(time * 0.026),
      focus.z + AWAY * Math.sin(b) + TURN * Math.sin(a)
    );
    // it holds the bank with small corrections, as a bird does in moving air
    m.rotation.set(BANK + 0.05 * Math.sin(time * 1.3) + 0.03 * Math.sin(time * 2.9), -a - Math.PI / 2, 0, 'YXZ');
  }
}

// The bird from above, as a flat sheet bent up toward the wing tips. Each wing
// is two panels and four fingers, the body a strip from the bill to the root
// of the tail, the tail a fan. The outline is by eye, in units of half the
// span, so that the proportions hold if SPAN changes.
function eagleShape() {
  const h = SPAN / 2;
  const tri = [];
  // The wing rises 7 degrees to the wrist at 0.5 and 20 degrees from there, so
  // the tips stand above the back: the shallow V of a soaring eagle.
  const lift = (z) => 0.12 * Math.min(z, 0.5) + 0.36 * Math.max(z - 0.5, 0);
  const put = (side, ...pts) => {
    for (const [x, z] of pts) tri.push(x * h, lift(z) * h, side * z * h);
  };
  for (const side of [1, -1]) {
    // arm: from the body to the wrist, where the leading edge stands furthest forward
    put(side, [0.15, 0.07], [0.22, 0.5], [-0.2, 0.5], [0.15, 0.07], [-0.2, 0.5], [-0.24, 0.07]);
    // hand: from the wrist to the roots of the fingers
    put(side, [0.22, 0.5], [0.13, 0.78], [-0.13, 0.74], [0.22, 0.5], [-0.13, 0.74], [-0.2, 0.5]);
    // four fingers, the leading one longest, each a sliver with a gap behind it
    for (let i = 0; i < 4; i++) {
      const x = 0.13 - i * 0.065;
      put(side, [x, 0.78 - i * 0.01], [x - 0.05, 1 - i * 0.07], [x - 0.045, 0.77 - i * 0.01]);
    }
    // head and body: half a strip from the bill, by the broad head, to the root of the tail
    put(side, [0.4, 0], [0.33, 0.05], [0.15, 0.07], [0.4, 0], [0.15, 0.07], [-0.24, 0.07], [0.4, 0], [-0.24, 0.07], [-0.3, 0]);
    // tail: half a fan
    put(side, [-0.24, 0.07], [-0.56, 0.15], [-0.58, 0], [-0.24, 0.07], [-0.58, 0], [-0.3, 0]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
  geo.computeVertexNormals();
  return geo;
}
