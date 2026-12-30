// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Mane, forelock and tail: simulated guide strands + thousands of GPU-expanded
// render strands.
//
// What it is for. The class Hair grows the mane along the crest of the neck,
// the forelock between the ears and the tail on the dock, moves them with the
// horse and the wind, and draws them: 20,200 strands at full density, of
// which the level of detail draws fewer when a strand is under 0.6 of a pixel
// wide.
//
// How it is loaded. src/main.js and src/preview.js import Hair, make one for
// the horse (new Hair(horse, { color, density })) and add its group to the
// scene. They call update once a frame with the time step, the horse's
// velocity and the direction the sunlight travels. Both also step it before
// the first frame (main.js 90 times), so that the first frame does not show
// the hair in its rest shape. main.js also passes the camera and the height
// of the drawing in pixels, which turn on the pixel coverage and the level
// of detail, and scales the strand counts with its quality presets (density
// 0.5, 0.8 or 1). ?nohairlod on the main page draws every strand at any
// distance. preview.js passes no camera and leaves the hair out with
// ?nohair.
//
// The idea.
//
//  * Guides: Verlet chains whose roots are CPU-skinned to the exact skin
//    vertices they grow from. Each point is pulled toward its rest shape
//    (stiff at the root, free at the tip), feels gravity, wind and air drag
//    from the horse's own motion, and collides with spheres bound to bones.
//    There are up to 41 guides of 12 points on the mane, 9 of 10 on the
//    forelock and 46 of 20 on the tail (GuideGroup).
//  * Render strands: each strand interpolates two neighbouring guides with a
//    random root offset, clumps toward its tip and has a little wave. The
//    vertex shader expands every strand into a camera-facing ribbon from a
//    float texture of the guides (buildStrands, HAIR_VERT_PARS,
//    HAIR_VERT_MAIN).
//  * Shading: the material is a MeshPhysicalMaterial, so shadows, fog and the
//    light of the environment work as for the rest of the scene. Its direct
//    light is replaced by hair lobes in the manner of Kajiya and Kay with
//    Marschner's shifts: a white highlight toward the root, a tinted one
//    toward the tip, and light through backlit strands (Hair.patch).
//  * Its own shadow: the sun reaches a strand through the hair before it.
//    How much hair that is has two parts, the strand's depth in its own lock
//    as seen from the sun (hairPoint) and, in the tail, the depth of its
//    guides in the bundle (GuideGroup.bundleDepth). So a tail has a lit side
//    and a dark side, and a lock a lit edge.
//  * Thin strands: a strand under a pixel wide is drawn one pixel wide with
//    its alpha lowered to match, and alpha to coverage turns that into the
//    share of the pixel covered. Under 0.6 of a pixel, fewer and wider
//    strands are drawn with the same coverage. The shadow map gets 35 % of
//    all the strands, widened (Hair.lod, lodRange).
//
// What it leaves out. Only the guides are simulated, and they collide with
// spheres on the bones and with the ground, not with the skin itself or with
// each other. The hair's shadow on itself is worked out, not drawn: a
// strand loses the sun by the depth of its lock and, in the tail, of the
// bundle before it, taken as simple shapes, so a lock that swings in front
// of another does not shade it beyond what the shadow map shows
// (docs/research/look.md, item 6, whose second step would). There is no
// colour along a strand beyond the 8 % lighter tip, and there are no flyaway
// hairs (item 11). The figures for the level of detail are in
// docs/research/render-perf.md, P2.

import * as THREE from 'three';
import { HEAD, SPINE } from './rig.js';

// Scratch vector and quaternion, reused by the solver for every point.
const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

// A seeded random number generator (mulberry32): the same seed gives the same
// roots and the same strands on every load.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Guide group: a set of Verlet chains sharing a point count.
// ---------------------------------------------------------------------------
// The mane, the forelock and the tail are a group each, with its own
// stiffness, damping, drag and colliders. Only these chains are simulated, so
// a step costs the same however many strands are drawn. Positions are in
// metres in world space: three numbers a point, chain after chain.
class GuideGroup {
  // points: the points in a chain. stiffRoot and stiffTip: the share of the
  // way back to its rest shape that the first constraint pass of a step
  // moves a point, at the root and at the tip. Between them it falls with
  // the power 2.2 of the distance from the tip. damping: the share of its
  // velocity a point keeps over a step. drag: the share of its velocity
  // against the air that it gives up in a step. These three are per step of
  // 1/60 s. restDir(root, t): the direction of the rest shape at t, from 0
  // at the root to 1 at the tip. A chain's length is its root's len, in
  // metres, divided evenly over its segments.
  constructor(horse, roots, { points, stiffRoot, stiffTip, damping, drag, restDir }) {
    this.horse = horse;
    this.N = points;
    this.G = roots.length;
    this.roots = roots; // { v: vertexIndex, pos: Vector3 (rest), nrm: Vector3, bone: index, len }
    this.damping = damping;
    this.drag = drag;
    this.stiff = new Float32Array(points);
    for (let i = 0; i < points; i++) {
      const t = i / (points - 1);
      this.stiff[i] = stiffTip + (stiffRoot - stiffTip) * Math.pow(1 - t, 2.2);
    }
    this.pos = new Float32Array(this.G * points * 3);
    this.prev = new Float32Array(this.G * points * 3);
    this.rest = new Float32Array(this.G * points * 3); // rest offsets from root (rest pose)
    this.seg = new Float32Array(this.G);
    for (let g = 0; g < this.G; g++) {
      const r = roots[g];
      const L = r.len;
      this.seg[g] = L / (points - 1);
      let p = r.pos.clone();
      for (let i = 0; i < points; i++) {
        const o = (g * points + i) * 3;
        this.rest[o] = p.x - r.pos.x;
        this.rest[o + 1] = p.y - r.pos.y;
        this.rest[o + 2] = p.z - r.pos.z;
        const d = restDir(r, i / (points - 1));
        p = p.clone().addScaledVector(d, this.seg[g]);
      }
    }
    this.colliders = [];
    this.rootWorld = new Float32Array(this.G * 3);
    this.initialised = false;
  }

  // the roots ride on the skin, skinned like their vertex (cor.js)
  skinRoots() {
    const geo = this.horse.geometry, a = geo.attributes;
    const si = a.skinIndex.array, sw = a.skinWeight.array, cor = a.cor.array;
    const rot = this.horse.boneRot.update();
    for (let g = 0; g < this.G; g++) {
      const r = this.roots[g];
      rot.skinPoint(r.pos, r.v, si, sw, cor, tmpV);
      tmpV.toArray(this.rootWorld, g * 3);
    }
  }

  // Every chain in its rest shape, turned with its root's bone, and at rest:
  // where the first step starts from.
  reset() {
    this.skinRoots();
    const bones = this.horse.skeleton.bones;
    for (let g = 0; g < this.G; g++) {
      bones[this.roots[g].bone].getWorldQuaternion(tmpQ);
      for (let i = 0; i < this.N; i++) {
        const o = (g * this.N + i) * 3;
        tmpV.set(this.rest[o], this.rest[o + 1], this.rest[o + 2]).applyQuaternion(tmpQ);
        this.pos[o] = this.prev[o] = this.rootWorld[g * 3] + tmpV.x;
        this.pos[o + 1] = this.prev[o + 1] = this.rootWorld[g * 3 + 1] + tmpV.y;
        this.pos[o + 2] = this.prev[o + 2] = this.rootWorld[g * 3 + 2] + tmpV.z;
      }
    }
    this.initialised = true;
  }

  // The spheres follow their bones.
  updateColliders() {
    for (const c of this.colliders) {
      c.world.copy(c.local).applyMatrix4(c.bone.matrixWorld);
    }
  }

  // One step of dt seconds. wind is the velocity of the air against the horse
  // in m/s, and time is the clock of the gusts in seconds. A point's velocity
  // is its position less its previous one (Verlet). Drag, flutter and gravity
  // move it, then three passes pull it toward the rest shape, restore the
  // length of its segment and push it out of the colliders.
  step(dt, wind, time = 0) {
    if (!this.initialised) this.reset();
    this.skinRoots();
    this.updateColliders();
    const N = this.N, P = this.pos, Q = this.prev, R = this.rest;
    const bones = this.horse.skeleton.bones;
    // per-step constants are tuned for 60 steps a second; scale them so the
    // hair behaves the same at any step size (slow motion, low frame rates)
    const rate = dt * 60;
    const damp = Math.pow(this.damping, rate), drag = this.drag;
    // gravity, 9.81 m/s2, as the distance it adds in one step
    const gy = -9.81 * dt * dt;
    const cols = this.colliders;
    const wl = Math.hypot(wind.x, wind.y, wind.z);
    // flutter direction: across the relative wind, mostly vertical
    const fx = -wind.z / (wl || 1), fz = wind.x / (wl || 1);
    for (let g = 0; g < this.G; g++) {
      const rx = this.rootWorld[g * 3], ry = this.rootWorld[g * 3 + 1], rz = this.rootWorld[g * 3 + 2];
      bones[this.roots[g].bone].getWorldQuaternion(tmpQ);
      const seg = this.seg[g];
      // a gust for each chain, 0.65 to 1.35 of the wind, out of step with the
      // next chain's
      const gust = 1 + 0.35 * Math.sin(time * 1.7 + g * 1.3) * Math.sin(time * 0.6 + g * 0.37);
      const base = g * N * 3;
      // root pinned
      P[base] = Q[base] = rx;
      P[base + 1] = Q[base + 1] = ry;
      P[base + 2] = Q[base + 2] = rz;
      for (let i = 1; i < N; i++) {
        const o = base + i * 3;
        const vx = P[o] - Q[o], vy = P[o + 1] - Q[o + 1], vz = P[o + 2] - Q[o + 2];
        Q[o] = P[o];
        Q[o + 1] = P[o + 1];
        Q[o + 2] = P[o + 2];
        // air drag toward the wind velocity
        const ax = (wind.x * gust * dt - vx) * drag, ay = (wind.y * gust * dt - vy) * drag, az = (wind.z * gust * dt - vz) * drag;
        // air-driven flutter, growing toward the tip and with air speed
        const fl = 0.45 * wl * (i / N) * Math.sin(time * 11 + g * 2.1 + i * 0.8) * dt * dt;
        P[o] += vx * damp + ax * dt * 60 + fx * fl * 0.5;
        P[o + 1] += vy * damp + ay * dt * 60 + gy + fl;
        P[o + 2] += vz * damp + az * dt * 60 + fz * fl * 0.5;
      }
      // constraints, three passes: rest shape, segment length, colliders
      for (let it = 0; it < 3; it++) {
        for (let i = 1; i < N; i++) {
          const o = base + i * 3;
          // shape matching toward the rest pose carried by the root bone
          tmpV.set(R[o], R[o + 1], R[o + 2]).applyQuaternion(tmpQ);
          // the first pass pulls toward the rest shape with the full
          // stiffness, the other two with 0.35 of it
          const k = 1 - Math.pow(1 - this.stiff[i] * (it === 0 ? 1 : 0.35), rate);
          P[o] += (rx + tmpV.x - P[o]) * k;
          P[o + 1] += (ry + tmpV.y - P[o + 1]) * k;
          P[o + 2] += (rz + tmpV.z - P[o + 2]) * k;
          // segment length (parent is treated as heavier near the root)
          const p = o - 3;
          let dx = P[o] - P[p], dy = P[o + 1] - P[p + 1], dz = P[o + 2] - P[p + 2];
          const d = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = (d - seg) / d;
          if (i === 1) {
            P[o] -= dx * diff;
            P[o + 1] -= dy * diff;
            P[o + 2] -= dz * diff;
          } else {
            P[o] -= dx * diff * 0.75;
            P[o + 1] -= dy * diff * 0.75;
            P[o + 2] -= dz * diff * 0.75;
            P[p] += dx * diff * 0.25;
            P[p + 1] += dy * diff * 0.25;
            P[p + 2] += dz * diff * 0.25;
          }
          // collisions: out of each sphere with 6 mm to spare, and never
          // lower than 1 cm above the ground (y = 0)
          for (let c = 0; c < cols.length; c++) {
            const C = cols[c];
            dx = P[o] - C.world.x;
            dy = P[o + 1] - C.world.y;
            dz = P[o + 2] - C.world.z;
            const dd = dx * dx + dy * dy + dz * dz;
            const rr = C.r + 0.006;
            if (dd < rr * rr) {
              const l = Math.sqrt(dd) || 1e-6;
              const push = (rr - l) / l;
              P[o] += dx * push;
              P[o + 1] += dy * push;
              P[o + 2] += dz * push;
            }
          }
          if (P[o + 1] < 0.01) P[o + 1] = 0.01;
        }
      }
    }
  }

  // How much of the bundle the sunlight has come through when it reaches
  // each point, in metres of its densest hair, into this.deep: what the far
  // side of a tail loses to the near side. light is the direction the
  // sunlight travels.
  // The bundle is taken for a tube that thins out from its centre line as a
  // bell curve. Its axis runs from the mean root to the mean tip. SLICES
  // stations along it each have a centre, the mean of the points about them,
  // and the variance of those points across the axis. A point's depth is the
  // bell's density summed along the ray from it toward the sun, which has a
  // closed form but for the error function, and tanh stands in for that. The
  // slant of the light to the axis makes the way longer, 1 / 0.35 at most;
  // under that slant the light runs along the tube, the side toward the sun
  // stops meaning anything and fades out of the sum. A tube and not the
  // guides themselves, and a bell and not a disc with an edge: nothing in it
  // jumps as the tail swings, so the shading does not flicker, and it costs
  // two passes over the points.
  bundleDepth(light) {
    const N = this.N, G = this.G, P = this.pos, n3 = G * N * 3;
    const st = (this.stations ??= new Float64Array(SLICES * 5)); // per station: centre x, y, z, weight, variance
    const deep = (this.deep ??= new Float32Array(G * N));
    // the axis: r is the mean root, a the unit vector to the mean tip, len
    // the distance between them
    let rx = 0, ry = 0, rz = 0, ax = 0, ay = 0, az = 0;
    for (let o = 0; o < n3; o += N * 3) {
      const e = o + (N - 1) * 3;
      rx += P[o] / G;
      ry += P[o + 1] / G;
      rz += P[o + 2] / G;
      ax += (P[e] - P[o]) / G;
      ay += (P[e + 1] - P[o + 1]) / G;
      az += (P[e + 2] - P[o + 2]) / G;
    }
    const len = Math.max(Math.hypot(ax, ay, az), 1e-6);
    ax /= len;
    ay /= len;
    az /= len;
    // a point's place among the stations, from its distance t along the axis
    const place = (t) => Math.min(Math.max(t / len, 0), 1) * (SLICES - 1.001);
    // The stations: each point adds to the two it lies between. Until the
    // loop after this one, a station's fifth number is the sum of the
    // squared distances from the axis.
    st.fill(0);
    for (let o = 0; o < n3; o += 3) {
      const dx = P[o] - rx, dy = P[o + 1] - ry, dz = P[o + 2] - rz;
      const t = dx * ax + dy * ay + dz * az;
      const s = place(t), k = Math.floor(s) * 5, w = s - Math.floor(s);
      const q = dx * dx + dy * dy + dz * dz - t * t;
      st[k] += dx * (1 - w);
      st[k + 1] += dy * (1 - w);
      st[k + 2] += dz * (1 - w);
      st[k + 3] += 1 - w;
      st[k + 4] += q * (1 - w);
      st[k + 5] += dx * w;
      st[k + 6] += dy * w;
      st[k + 7] += dz * w;
      st[k + 8] += w;
      st[k + 9] += q * w;
    }
    // Means, and the variance in one direction across the axis: half the
    // mean squared distance from the centre.
    for (let k = 0; k < SLICES * 5; k += 5) {
      const W = Math.max(st[k + 3], 1e-9); // a station no point is near stays at zero, and no point reads it
      const cx = (st[k] /= W), cy = (st[k + 1] /= W), cz = (st[k + 2] /= W);
      const ct = cx * ax + cy * ay + cz * az;
      st[k + 4] = Math.max(1e-6, st[k + 4] / W - (cx * cx + cy * cy + cz * cz - ct * ct)) / 2;
    }
    // slant: how much longer the light's way through the tube is than the
    // way straight across it. u: toward the sun, across the axis, a unit
    // vector until the slant is at its most and shorter beyond.
    const la = light.x * ax + light.y * ay + light.z * az;
    let ux = la * ax - light.x, uy = la * ay - light.y, uz = la * az - light.z;
    const slant = 1 / Math.max(Math.hypot(ux, uy, uz), 0.35);
    ux *= slant;
    uy *= slant;
    uz *= slant;
    for (let o = 0, i = 0; o < n3; o += 3, i++) {
      const dx = P[o] - rx, dy = P[o + 1] - ry, dz = P[o + 2] - rz;
      const s = place(dx * ax + dy * ay + dz * az), k = Math.floor(s) * 5, w = s - Math.floor(s);
      // from the centre line, across the axis
      let ex = dx - st[k] - (st[k + 5] - st[k]) * w;
      let ey = dy - st[k + 1] - (st[k + 6] - st[k + 1]) * w;
      let ez = dz - st[k + 2] - (st[k + 7] - st[k + 2]) * w;
      const et = ex * ax + ey * ay + ez * az;
      ex -= et * ax;
      ey -= et * ay;
      ez -= et * az;
      const toSun = ex * ux + ey * uy + ez * uz;
      const v = st[k + 4] + (st[k + 9] - st[k + 4]) * w, sd = Math.sqrt(v);
      // The bell off the ray's line, times its sum along the ray: sd x
      // sqrt(pi / 2) x erfc(toSun / (sd x sqrt 2)), with erf(x) as
      // tanh(1.2 x).
      const off = Math.max(0, ex * ex + ey * ey + ez * ez - toSun * toSun);
      deep[i] = Math.exp(-off / (2 * v)) * sd * 1.2533 * (1 - Math.tanh((0.85 * toSun) / sd)) * slant;
    }
  }

  // A sphere of radius r (m) on a bone. Its centre is given in the rest pose
  // and kept as an offset from the bone's rest position.
  addCollider(bone, worldRestPos, r) {
    const rest = bone.userData.rest;
    this.colliders.push({ bone, local: new THREE.Vector3(worldRestPos[0] - rest[0], worldRestPos[1] - rest[1], worldRestPos[2] - rest[2]), world: new THREE.Vector3(), r });
  }
}

// Light lost inside the hair (docs/research/look.md, proposal 6). The sun
// reaches a strand through the hair that lies before it, and loses
// exp(-density x metres) on the way. BUNDLE_DENSITY is for the way through
// the tail as a whole (GuideGroup.bundleDepth) and LOCK_DENSITY for the way
// through the strand's own lock, both in 1/m and both set by eye. With
// them the centre line of a standing tail keeps a quarter of the sun where
// the tail is widest and its far side a twentieth to a tenth, and the far
// side of a lock of the mane keeps a half (measured in the page; the figures
// are in docs/research/look.md, proposal 6).
const BUNDLE_DENSITY = 12;
const LOCK_DENSITY = 28;
// The stations along a bundle at which its centre and radius are taken.
const SLICES = 8;

// Declarations for the vertex shader of both materials, placed after three's
// <common> chunk. uGuides is the texture Hair.update writes: uN texels wide
// and two rows a guide, the points' positions and a side vector at each. gp
// reads a position at a fractional point number, gs the side vector of the
// nearest point. hairPoint works out the strand's point at t (0 at the root,
// 1 at the tip): the blend of its two guides, the tangent T as the
// difference half a point either way, and the frame S, B across T in which
// the strand's own offset is laid. The offset shrinks toward the tip to the
// share in aOffset.z, which gathers the strands into locks, and the wave of
// amplitude uWave (m) grows in over the first 0.3 of the length. deep is the
// optical depth of the hair between the point and the sun: what its guides
// carry for the bundle (the fourth number of a guide's point, from
// Hair.update), and LOCK_DENSITY times the way through its own lock, a
// cylinder of the strands' spread about the blended guide. uExpandDir is the
// direction the sunlight travels, in the colour pass as in the shadow pass.
const HAIR_VERT_PARS = /* glsl */ `
uniform sampler2D uGuides;
uniform float uN;
uniform float uWave;
uniform vec3 uExpandDir;
uniform float uUseDir;
uniform float uPixelK;   // pixels per metre at 1 m distance (0 = off)
uniform float uSpread;
uniform vec3 uLod;
attribute vec4 aStrand;
attribute vec4 aOffset;
attribute vec4 aParam;
varying float vHairT;
varying float vHairCol;
varying float vHairAcross;
varying float vHairCover;
varying vec2 vHairLock;
vec4 gp(int g, float f) {
  float n = uN - 1.0;
  f = clamp(f, 0.0, n - 0.0001);
  float i0 = floor(f);
  float fr = f - i0;
  vec4 a = texelFetch(uGuides, ivec2(int(i0), g * 2), 0);
  vec4 b = texelFetch(uGuides, ivec2(int(i0) + 1, g * 2), 0);
  return mix(a, b, fr);
}
vec3 gs(int g, float f) {
  float n = uN - 1.0;
  f = clamp(f, 0.0, n);
  return texelFetch(uGuides, ivec2(int(f + 0.5), g * 2 + 1), 0).xyz;
}
void hairPoint(float t, out vec3 P, out vec3 T, out vec3 S, out float deep) {
  int gA = int(aStrand.x + 0.5), gB = int(aStrand.y + 0.5);
  float f = t * aStrand.w * (uN - 1.0);
  vec4 mid = mix(gp(gA, f), gp(gB, f), aStrand.z);
  vec3 ta = (gp(gA, f + 0.5) - gp(gA, f - 0.5)).xyz;
  vec3 tb = (gp(gB, f + 0.5) - gp(gB, f - 0.5)).xyz;
  T = normalize(mix(ta, tb, aStrand.z) + 1e-6);
  S = normalize(mix(gs(gA, f), gs(gB, f), aStrand.z));
  vec3 B = normalize(cross(T, S));
  S = cross(B, T);
  float spread = mix(1.0, aOffset.z, smoothstep(0.0, 1.0, t));
  float wv = uWave * sin(t * 9.0 + aOffset.w) * smoothstep(0.0, 0.3, t);
  vec3 off = S * (aOffset.x * spread + wv) + B * (aOffset.y * spread + wv * 0.6);
  P = mid.xyz + off;
  deep = mid.w + ${LOCK_DENSITY.toFixed(1)} * max(0.0, uSpread * spread + dot(off, uExpandDir));
}
`;

// The ribbon: what the vertex shader of both materials runs to place one
// vertex, hP. It reads t and the side back out of aParam.x, takes the
// strand's point, and turns the ribbon across the line to the eye, which is
// the camera, or the sun when uUseDir is set for the shadow pass. The width
// tapers to 0.18 of the root's at the tip. Then come the level of detail and
// the pixel coverage, each under its label inside, and the varyings for the
// fragment shader: t, brightness, side, coverage and, in vHairLock, how far
// out in its lock the strand lies (0 at the centre, 1 at the rim) and the
// share of the sun that the hair before it lets through.
const HAIR_VERT_MAIN = /* glsl */ `
  float hT = abs(aParam.x) - 1.0;
  float hSide = aParam.x < 0.0 ? -1.0 : 1.0;
  vec3 hP, hT3, hS;
  float hDeep;
  hairPoint(hT, hP, hT3, hS, hDeep);
  vec3 toEye = uUseDir > 0.5 ? -uExpandDir : normalize(cameraPosition - hP);
  vec3 across = normalize(cross(hT3, toEye) + 1e-6);
  float width = aParam.w * mix(1.0, 0.18, pow(hT, 1.4));
  // Level of detail (Hair.lod): only the first strands are drawn, those near
  // the end of the range fading out, and each one drawn is widened to stand
  // for the ones left out. uLod = (end of the fade, its length in strands,
  // width factor).
  float lod = clamp((uLod.x - aParam.y) / uLod.y, 0.0, 1.0) * uLod.z;
  // Pixel coverage: a strand thinner than a pixel is drawn one pixel wide and
  // made proportionally transparent (alpha-to-coverage turns that into
  // sub-pixel coverage) instead of flickering in and out.
  vHairCover = 1.0;
  if (uPixelK > 0.0 && uUseDir < 0.5) {
    float minW = 1.0 * length(cameraPosition - hP) / uPixelK;
    if (width < minW) {
      // each drawn strand stands for several real hairs behind it, so its
      // coverage is boosted; the core of a lock stays opaque at a distance
      vHairCover = clamp(2.4 * width / minW + 0.12, 0.0, 1.0);
      width = minW;
    }
    // The LOD widens a strand and keeps its coverage: overlapping strands of
    // one alpha share one alpha-to-coverage mask, so raising the alpha would
    // read as denser hair. A strand fading out narrows to a pixel, then fades.
    float w = width * lod;
    vHairCover *= min(1.0, w / minW);
    width = max(w, minW);
  } else {
    width *= lod;
  }
  hP += across * hSide * width * 0.5;
  vHairT = hT;
  vHairCol = aParam.z;
  vHairAcross = hSide;
  vHairLock = vec2(clamp(length(aOffset.xy) / max(uSpread, 1e-4), 0.0, 1.0), exp(-hDeep));
`;

// Level of detail: the strands are in random order, so the first k of them
// are an even sample of the whole. The last FADE of those drawn fade out, so a
// changing k never pops a strand in or out. LOD_MIN is the smallest share the
// colour pass draws and SHADOW_SHARE the share drawn into the shadow map.
// FADE_MIN is in strands. NO_LOD is the uLod that draws every strand at its
// own width. What these values save in strands and triangles is measured in
// docs/research/render-perf.md, P2.
const LOD_PX = 0.6; // all strands while one is at least this many pixels wide
const LOD_MIN = 0.25;
const SHADOW_SHARE = 0.35;
const FADE = 0.04; // of the strands, at least FADE_MIN
const FADE_MIN = 24;
const NO_LOD = new THREE.Vector3(1e9, 1, 1);

// The hair of one horse: three guide groups, a mesh of strands for each, and
// one update a frame.
export class Hair {
  // color: the colour of the hair. density: scales the strand counts.
  constructor(horse, { color = '#120d0b', density = 1 } = {}) {
    this.horse = horse;
    this.group = new THREE.Group();
    this.group.name = 'Hair';
    // wind: the air over the ground, in m/s. pixelK: pixels per metre at 1 m
    // from the camera, 0 until update is given one. tipLight: how much
    // lighter the tips are than the rest of a strand.
    this.wind = new THREE.Vector3(0.6, 0, 0.3);
    this.time = 0;
    this.pixelK = { value: 0 };
    this.tipLight = { value: 0.08 };

    const roots = this.findRoots();
    // The three groups, with their numbers side by side: the points of a
    // chain, and what GuideGroup's constructor says of the other four.
    const num = {
      mane: { points: 12, stiffRoot: 0.34, stiffTip: 0.004, damping: 0.96, drag: 0.05 },
      forelock: { points: 10, stiffRoot: 0.22, stiffTip: 0.01, damping: 0.96, drag: 0.05 },
      tail: { points: 20, stiffRoot: 0.3, stiffTip: 0.002, damping: 0.98, drag: 0.035 },
    };
    // A restDir blends from the direction in which the hair leaves the skin
    // to the direction in which it hangs, by a power of t under 1, so the
    // turn comes early. Axes: x forward, y up, z to the off (right) side.
    // --- mane ---
    this.mane = new GuideGroup(horse, roots.mane, {
      ...num.mane,
      restDir: (r, t) => {
        // lies over to the off (right) side and falls down the neck
        const d0 = new THREE.Vector3().copy(r.nrm).multiplyScalar(0.35).add(new THREE.Vector3(-0.2, 0.0, 1.0)).normalize();
        const d1 = new THREE.Vector3(-0.18, -1, 0.22).normalize();
        return d0.lerp(d1, Math.pow(t, 0.55)).normalize();
      },
    });
    // --- forelock ---
    const u = new THREE.Vector3(HEAD.u[0], HEAD.u[1], 0);
    this.forelock = new GuideGroup(horse, roots.forelock, {
      ...num.forelock,
      restDir: (r, t) => {
        // up over the poll, then lying down the forehead
        // (it lies on the face: aimed slightly into it, so the colliders hold
        // it on the skin instead of letting it stand off)
        const d0 = r.nrm.clone().multiplyScalar(0.55).add(u.clone().multiplyScalar(0.8)).normalize();
        const d1 = u.clone().multiplyScalar(0.9).add(new THREE.Vector3(HEAD.v[0], HEAD.v[1], 0).multiplyScalar(0.12)).add(new THREE.Vector3(0, 0, r.pos.z * 2.5)).normalize();
        return d0.lerp(d1, Math.pow(t, 0.4)).normalize();
      },
    });
    // --- tail ---
    this.tail = new GuideGroup(horse, roots.tail, {
      ...num.tail,
      restDir: (r, t) => {
        // along the dock and a little off the skin, then straight down
        const d0 = r.dock.clone().multiplyScalar(0.8).add(r.nrm.clone().multiplyScalar(0.3)).normalize();
        const d1 = new THREE.Vector3(-0.03, -1, 0).normalize();
        return d0.lerp(d1, Math.pow(t, 0.35)).normalize();
      },
    });
    this.addColliders();
    this.groups = [this.mane, this.forelock, this.tail];

    // --- render strands ---
    // One mesh a group. Its material is a clone with uniforms of its own: the
    // texture of its guides (N texels wide, two rows a guide), its wave and
    // spread, and the weights of the three hair lobes. The depth material
    // shares them, except that it turns the ribbons to the sun (uUseDir) and
    // has a level of detail of its own. Nothing is culled against the view:
    // the strands get their positions in the vertex shader.
    this.material = this.createMaterial(color);
    this.meshes = [];
    this.strandCount = 0;
    this.strandsDrawn = 0; // in the colour pass, after the last update with a camera
    this.lodOn = true;
    const makeMesh = (g, opts) => {
      this.strandCount += opts.count;
      const geo = buildStrands(g, opts);
      const tex = new THREE.DataTexture(new Float32Array(g.N * g.G * 2 * 4), g.N, g.G * 2, THREE.RGBAFormat, THREE.FloatType);
      tex.needsUpdate = true;
      const mat = this.material.clone();
      mat.userData.uniforms = {
        uGuides: { value: tex },
        uN: { value: g.N },
        uWave: { value: opts.wave },
        uExpandDir: { value: new THREE.Vector3(0, -1, 0) },
        uUseDir: { value: 0 },
        uPixelK: this.pixelK,
        uSpread: { value: opts.spread },
        uLod: { value: NO_LOD.clone() },
        uTipLight: this.tipLight,
        uHairR: { value: 0.085 },
        uHairTRT: { value: 0.12 },
        uHairTT: { value: 0.22 },
      };
      this.patch(mat, false);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.userData.uniforms = { ...mat.userData.uniforms, uUseDir: { value: 1 }, uLod: { value: NO_LOD.clone() } };
      this.patch(depth, true);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.customDepthMaterial = depth;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.group = g;
      mesh.userData.tex = tex;
      mesh.userData.count = opts.count;
      mesh.userData.width = opts.width;
      // The shadow pass draws a fixed share of the strands, wider: the shadow
      // map's texels are the same size wherever the camera is.
      const perStrand = (g.N - 1) * 6;
      const shadowLod = lodRange(opts.count, SHADOW_SHARE);
      let drawn = 0;
      mesh.onBeforeShadow = () => {
        drawn = geo.drawRange.count;
        depth.userData.uniforms.uLod.value.copy(this.lodOn ? shadowLod.uniform : NO_LOD);
        geo.drawRange.count = this.lodOn ? shadowLod.strands * perStrand : Infinity;
      };
      mesh.onAfterShadow = () => {
        geo.drawRange.count = drawn;
      };
      this.group.add(mesh);
      this.meshes.push(mesh);
    };
    // A strand's second guide: along the crest the one before or after its
    // first, on the dock one of the three roots nearest to it. count is the
    // number of strands at density 1; width, spread and wave are in metres.
    const seqNeighbour = (G) => (g, r) => Math.min(G - 1, Math.max(0, g + (r() < 0.5 ? -1 : 1)));
    makeMesh(this.mane, { count: Math.round(8500 * density), width: 0.003, seed: 1, neighbours: seqNeighbour(this.mane.G), spread: 0.012, clumpTip: 0.25, wave: 0.004, lenJitter: 0.3, colorJitter: 0.35 });
    makeMesh(this.forelock, { count: Math.round(700 * density), width: 0.002, seed: 2, neighbours: seqNeighbour(this.forelock.G), spread: 0.012, clumpTip: 0.3, wave: 0.003, lenJitter: 0.35, colorJitter: 0.35 });
    const tailNb = this.tailNeighbours();
    makeMesh(this.tail, { count: Math.round(11000 * density), width: 0.0034, seed: 3, neighbours: (g, r) => tailNb[g][Math.floor(r() * tailNb[g].length)], spread: 0.02, clumpTip: 0.22, wave: 0.006, lenJitter: 0.35, colorJitter: 0.3 });
  }

  // The colour of all three, with a sheen a quarter of the way to white.
  setColor(hex) {
    for (const m of this.meshes) {
      m.material.color.set(hex);
      m.material.sheenColor.set(hex).lerp(new THREE.Color('#ffffff'), 0.25);
    }
  }

  // Picks the skin vertices the guides grow from, in the rest pose (restPos,
  // metres). A root is its vertex, its rest position and normal, the bone
  // with the largest weight on it, and len, the length of its chain in
  // metres. A tail root also has the direction of the dock where it grows.
  findRoots() {
    const geo = this.horse.geometry;
    const P = geo.attributes.restPos.array, Nn = geo.attributes.normal.array;
    const si = geo.attributes.skinIndex.array, sw = geo.attributes.skinWeight.array;
    const V = P.length / 3;
    const domBone = (v) => si[v * 4];
    const mk = (v, extra = {}) => ({
      v,
      pos: new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]),
      nrm: new THREE.Vector3(Nn[v * 3], Nn[v * 3 + 1], Nn[v * 3 + 2]),
      bone: domBone(v),
      ...extra,
    });

    // ---- mane: along the crest from just behind the poll to the withers ----
    // A line from A to Bp in the side view, which runs up the neck to the
    // poll, is cut into 44 bins. The root of a bin is the vertex near the
    // midline that stands highest off that line: the top of the crest.
    const A = new THREE.Vector2(0.36, 1.6), Bp = new THREE.Vector2(1.04, 2.02);
    const ax = Bp.clone().sub(A);
    const axLen = ax.length();
    ax.normalize();
    const nrm2 = new THREE.Vector2(-ax.y, ax.x);
    const bins = 44;
    const best = new Array(bins).fill(-1), bestD = new Array(bins).fill(-1e9);
    for (let v = 0; v < V; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      if (Math.abs(z - 0.006) > 0.012 || y < 1.45) continue;
      const t = ((x - A.x) * ax.x + (y - A.y) * ax.y) / axLen;
      if (t < 0 || t >= 1) continue;
      const b = Math.floor(t * bins);
      const d = (x - A.x) * nrm2.x + (y - A.y) * nrm2.y;
      if (d > bestD[b]) {
        bestD[b] = d;
        best[b] = v;
      }
    }
    const mane = [];
    for (let b = 0; b < bins; b++) {
      if (best[b] < 0) continue;
      const t = b / bins;
      if (t > 0.93) continue; // bridle path behind the ears
      // 0.24 m at either end, 0.36 m in the middle of the neck, and each
      // guide up to 3.5 cm longer or shorter
      const len = 0.24 + 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.035 * Math.sin(b * 2.7);
      mane.push(mk(best[b], { len }));
    }

    // ---- forelock: between the ears ----
    // Candidates face upward and lie within 5 cm of fc: a point 2 cm along
    // the face from the poll joint and 6.8 cm off the face line, on the side
    // away from the jaw.
    const fl = [];
    const fc = new THREE.Vector3(...[HEAD.joint[0] + 0.02 * HEAD.u[0] - 0.068 * HEAD.v[0], HEAD.joint[1] + 0.02 * HEAD.u[1] - 0.068 * HEAD.v[1], 0]);
    const cands = [];
    for (let v = 0; v < V; v++) {
      const dx = P[v * 3] - fc.x, dy = P[v * 3 + 1] - fc.y, dz = P[v * 3 + 2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.05 && Math.abs(dz) < 0.04 && Nn[v * 3 + 1] > 0.2) cands.push([d, v]);
    }
    // spread roots across the poll between the ears: up to 9, none within
    // 6 mm of another in both height and width, 16 to 22 cm long
    const rr = rng(5);
    for (let i = 0; i < 9 && cands.length; i++) {
      const [, v] = cands[Math.floor(rr() * cands.length)];
      if (fl.some((f) => Math.abs(f.pos.z - P[v * 3 + 2]) < 0.006 && Math.abs(f.pos.y - P[v * 3 + 1]) < 0.006)) continue;
      fl.push(mk(v, { len: 0.16 + 0.06 * rr() }));
    }

    // ---- tail: around the top and sides of the dock ----
    // Candidates lie behind x = -0.93 m and have their largest weight, 0.45
    // or more, on a tail bone. Up to 46 are taken at random, 2.5 cm apart or
    // more. A root lower on the dock carries shorter hair: 1.02 m at its top
    // down to 0.70 m at its tip, plus up to 8 cm.
    const tailBones = new Set(['tail0', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5'].map((n) => this.horse.skeleton.bones.findIndex((b) => b.name === n)));
    const dockPts = [SPINE.tail0, SPINE.tail1, SPINE.tail2, SPINE.tail3, SPINE.tail4, SPINE.tail5, SPINE.tailTip];
    const tailCands = [];
    for (let v = 0; v < V; v++) {
      if (!tailBones.has(si[v * 4]) || sw[v * 4] < 0.45) continue;
      const x = P[v * 3], y = P[v * 3 + 1];
      if (x > -0.93) continue;
      tailCands.push(v);
    }
    const tail = [];
    const rand = rng(7);
    const want = 46;
    for (let i = 0; i < want * 6 && tail.length < want; i++) {
      const v = tailCands[Math.floor(rand() * tailCands.length)];
      const p = new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      // dock direction at this height
      let k = 0;
      while (k < dockPts.length - 2 && p.y < dockPts[k + 1][1]) k++;
      const dock = new THREE.Vector3(dockPts[k + 1][0] - dockPts[k][0], dockPts[k + 1][1] - dockPts[k][1], 0).normalize();
      const n = new THREE.Vector3(Nn[v * 3], Nn[v * 3 + 1], Nn[v * 3 + 2]);
      if (n.x > 0.4) continue; // not from the underside facing the buttocks
      if (tail.some((t) => t.pos.distanceTo(p) < 0.025)) continue;
      const along = (dockPts[0][1] - p.y) / (dockPts[0][1] - dockPts[6][1]);
      const len = 1.02 - along * 0.32 + rand() * 0.08;
      tail.push(mk(v, { len, dock }));
    }
    return { mane, forelock: fl, tail };
  }

  // For each tail root, the three other roots nearest to it: a tail strand
  // runs between its first guide and one of these.
  tailNeighbours() {
    const r = this.tail.roots;
    return r.map((a, i) => {
      const d = r.map((b, j) => [a.pos.distanceTo(b.pos), j]).filter(([, j]) => j !== i);
      d.sort((x, y) => x[0] - y[0]);
      return d.slice(0, 3).map(([, j]) => j);
    });
  }

  // Spheres that stand in for the body: the neck and the front of the trunk
  // for the mane, the top of the head for the forelock, the hindquarters and
  // the hind legs for the tail. Centres and radii are in metres in the rest
  // pose.
  addColliders() {
    const B = this.horse.bones;
    // neck: the cross-section is a tall oval, so stack spheres from the neck
    // axis up toward the crest, each sized to the local half-width. A row of
    // st: the share of the way along the axis from base to top, a height in
    // metres (the three centres stand at 0, 0.35 and 0.62 of it off the
    // axis, plus 1 cm), the half-width in metres that gives the radius (the
    // top sphere has 0.82 of it, and each has 4 mm more), and the bone the
    // spheres ride on.
    const base = [0.56, 1.36], top = [1.0, 1.9];
    const d = [top[0] - base[0], top[1] - base[1]];
    const L = Math.hypot(d[0], d[1]);
    d[0] /= L;
    d[1] /= L;
    const n = [-d[1], d[0]];
    const st = [
      [0.05, 0.29, 0.175, 'neck0'],
      [0.22, 0.235, 0.148, 'neck1'],
      [0.4, 0.195, 0.126, 'neck2'],
      [0.58, 0.165, 0.11, 'neck3'],
      [0.76, 0.142, 0.097, 'neck4'],
      [0.92, 0.128, 0.088, 'neck4'],
    ];
    for (const [s, ht, hw, b] of st) {
      for (const f of [0.0, 0.35, 0.62]) {
        const off = f * ht + 0.01;
        const c = [base[0] + d[0] * s * L + n[0] * off, base[1] + d[1] * s * L + n[1] * off, 0];
        this.mane.addCollider(B[b], c, hw * (f === 0.62 ? 0.82 : 1.0) + 0.004);
      }
    }
    this.mane.addCollider(B.thorax, [0.4, 1.42, 0], 0.21);
    this.mane.addCollider(B.thorax, [0.5, 1.33, 0.0], 0.2);
    // forehead and face: spheres whose tops sit ~3 mm above the skin along the
    // midline (top-of-head profile measured from the sculpt: a, skin b)
    const FR = 0.09;
    for (const [a, top] of [[0.05, -0.072], [0.12, -0.061], [0.2, -0.059], [0.28, -0.045], [0.36, -0.03]]) {
      const b = top - 0.003 + FR;
      this.forelock.addCollider(B.head, [HEAD.joint[0] + a * HEAD.u[0] + b * HEAD.v[0], HEAD.joint[1] + a * HEAD.u[1] + b * HEAD.v[1], 0], FR);
    }
    // tail: buttocks, thighs, hocks
    const tc = [
      ['pelvis', [-0.84, 1.3, 0.1], 0.14],
      ['pelvis', [-0.84, 1.3, -0.1], 0.14],
      ['femur_R', [-0.82, 1.05, 0.1], 0.12],
      ['femur_L', [-0.82, 1.05, -0.1], 0.12],
      ['tibia_R', [-0.76, 0.8, 0.13], 0.08],
      ['tibia_L', [-0.76, 0.8, -0.13], 0.08],
      ['hcannon_R', [-0.79, 0.6, 0.12], 0.055],
      ['hcannon_L', [-0.79, 0.6, -0.12], 0.055],
    ];
    for (const [b, p, r] of tc) this.tail.addCollider(B[b], p, r);
  }

  // A MeshPhysicalMaterial, so that the strands take shadows, fog and the
  // light of the environment like the rest of the scene. The anisotropy lies
  // across the fibre and shapes the reflection of the environment. With the
  // tangent attribute it also makes three.js hand the fibre's direction to
  // the fragment shader as vTangent, which RE_Direct_Hair reads.
  // alphaToCoverage turns a strand's alpha into the share of a pixel's
  // samples that it covers.
  createMaterial(color) {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(color),
      roughness: 0.46,
      metalness: 0,
      anisotropy: 0.85,
      anisotropyRotation: Math.PI / 2,
      sheen: 0.25,
      sheenRoughness: 0.55,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25),
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      transparent: false,
      specularIntensity: 0.55,
    });
  }

  // Writes the hair into three's shaders when a material is compiled. Both
  // materials get the declarations and the ribbon. The colour material also
  // gets the ribbon's normal and tangent, the hair's direct light and the
  // colour along the strand.
  patch(mat, isDepth) {
    const u = mat.userData.uniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + HAIR_VERT_PARS);
      if (!isDepth) {
        // The direct light of a strand, in place of three's RE_Direct.
        // Diffuse: 0.45 of the sine of the angle between fibre and light
        // (Kajiya and Kay) and 0.55 of a Lambert term wrapped 0.45 round the
        // ribbon's normal. Specular: two lobes about the fibre, their axes
        // tilted along the normal by 0.08 one way and 0.12 the other. R is
        // white with exponent 160, TRT has exponent 30 and the hair's colour,
        // and both go out as the wrapped term falls from 0.35 to 0. TT is
        // the light from behind a strand: the fifth power of the cosine
        // between the light and the line of sight, in the hair's colour.
        // uHairR, uHairTRT and uHairTT weigh the three lobes. All of it is
        // the sun's light less what the hair before the strand took
        // (vHairLock.y): the light of the sky is left as it is.
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_pars_fragment>',
          `#include <lights_physical_pars_fragment>
          // Hair: Kajiya-Kay style lobes after Marschner et al. – a white
          // primary highlight (R) shifted toward the root, a broader secondary
          // highlight tinted by the hair (TRT) shifted toward the tip, and light
          // transmitted through backlit strands (TT). Shadows arrive through
          // directLight.color as for any other material.
          uniform float uHairR, uHairTRT, uHairTT;
          void RE_Direct_Hair(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal,
                              const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal,
                              const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
            vec3 T = normalize(vTangent);
            vec3 L = directLight.direction;
            vec3 V = geometryViewDir;
            vec3 N = geometryNormal;
            float TL = dot(T, L);
            float sinTL = sqrt(max(0.0, 1.0 - TL * TL));
            float wrapNL = clamp((dot(N, L) + 0.45) / 1.45, 0.0, 1.0);
            vec3 sun = directLight.color * vHairLock.y;
            reflectedLight.directDiffuse += sun * mix(sinTL, wrapNL, 0.55) * BRDF_Lambert(material.diffuseColor);
            vec3 H = normalize(L + V);
            vec3 T1 = normalize(T - N * 0.08);
            vec3 T2 = normalize(T + N * 0.12);
            float h1 = dot(T1, H), h2 = dot(T2, H);
            float r = pow(sqrt(max(0.0, 1.0 - h1 * h1)), 160.0);
            float trt = pow(sqrt(max(0.0, 1.0 - h2 * h2)), 30.0);
            float lit = smoothstep(0.0, 0.35, wrapNL);
            vec3 spec = (uHairR * r * vec3(1.0) + uHairTRT * trt * material.diffuseColor * 3.0) * lit;
            spec += uHairTT * pow(clamp(dot(-V, L), 0.0, 1.0), 5.0) * material.diffuseColor * 2.5;
            reflectedLight.directSpecular += sun * spec;
          }
          #undef RE_Direct
          #define RE_Direct RE_Direct_Hair`
        );
        // The ribbon goes in place of three's normal chunk. The normal is
        // the direction to the eye with its part along the fibre taken off,
        // leaned 0.6 toward the edge the vertex is on. The tangent is the
        // fibre's direction, and the position chunk becomes the vertex hP.
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <beginnormal_vertex>',
            `${HAIR_VERT_MAIN}
            vec3 objectNormal = normalize(toEye - hT3 * dot(toEye, hT3));
            objectNormal = normalize(objectNormal + across * hSide * 0.6);
            #ifdef USE_TANGENT
            vec3 objectTangent = hT3;
            #endif`
          )
          .replace('#include <begin_vertex>', 'vec3 transformed = hP;');
        // The fragment shader takes the varyings, then colours the strand:
        // its own brightness, 0.45 at the root rising to full by 0.3 of the
        // length, 0.7 at the centre of a lock to 1.05 at its rim, and
        // lighter from 0.55 of the length on, by uTipLight at the tip.
        // Alpha: the last 0.15 of the length fades out, the ribbon's edges
        // keep 0.4, and the pixel coverage multiplies both.
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
            varying float vHairT;
            varying float vHairCol;
            varying float vHairAcross;
            varying float vHairCover;
            varying vec2 vHairLock;
            uniform float uTipLight;`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            // deep in the lock and near the roots the hair is shadowed by its neighbours
            diffuseColor.rgb *= vHairCol * mix(0.45, 1.0, smoothstep(0.0, 0.3, vHairT)) * mix(0.7, 1.05, vHairLock.x);
            // sun-bleached tips
            diffuseColor.rgb *= 1.0 + uTipLight * smoothstep(0.55, 1.0, vHairT);
            diffuseColor.a = (1.0 - smoothstep(0.85, 1.0, vHairT)) * (1.0 - 0.6 * pow(abs(vHairAcross), 6.0)) * vHairCover;`
          );
      } else {
        // the shadow pass needs the position only
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `${HAIR_VERT_MAIN}\nvec3 transformed = hP;`);
      }
    };
    // the same key for all three groups: their shaders differ in uniforms only
    mat.customProgramCacheKey = () => (isDepth ? 'hair-depth' : 'hair-main');
  }

  // Draws fewer strands where they are thinner than a pixel: the share kept is
  // a strand's width on screen over LOD_PX pixels, at least LOD_MIN.
  lod(camera) {
    this.strandsDrawn = 0;
    for (const mesh of this.meshes) {
      const g = mesh.userData.group;
      const o = ((g.G >> 1) * g.N + (g.N >> 1)) * 3; // the middle of the middle guide
      const d = Math.hypot(g.pos[o] - camera.position.x, g.pos[o + 1] - camera.position.y, g.pos[o + 2] - camera.position.z);
      const px = (mesh.userData.width * this.pixelK.value) / Math.max(d, 0.1);
      const k = this.lodOn ? Math.min(1, Math.max(LOD_MIN, px / LOD_PX)) : 1;
      const r = lodRange(mesh.userData.count, k);
      mesh.material.userData.uniforms.uLod.value.copy(r.uniform);
      mesh.geometry.setDrawRange(0, r.strands * (g.N - 1) * 6);
      this.strandsDrawn += r.strands;
    }
  }

  // One frame. dt is in seconds, horseVelocity in m/s, and sunDir is the
  // direction the sunlight travels, to which the shadow pass turns the
  // ribbons. With a camera and the height of the drawing in pixels it also
  // sets the pixel coverage and the level of detail. It steps the guides, in
  // two halves when dt is over 1/50 s, and writes them into the textures.
  update(dt, horseVelocity, sunDir, camera = null, viewportHeight = 0) {
    if (camera && viewportHeight) {
      // pixels per metre at 1 m: the projection's vertical scale times half
      // the height in pixels
      this.pixelK.value = (camera.projectionMatrix.elements[5] * viewportHeight) / 2;
      this.lod(camera);
    }
    this.time += dt;
    // The wind swells between 0.4 and 1.6 of its strength. What the hair
    // feels is that less the horse's own velocity.
    const gust = 1 + 0.6 * Math.sin(this.time * 0.7) * Math.sin(this.time * 1.9 + 1.3);
    const w = this.wind.clone().multiplyScalar(gust).sub(horseVelocity);
    const sub = dt > 1 / 50 ? 2 : 1;
    for (const g of this.groups) for (let i = 0; i < sub; i++) g.step(dt / sub, w, this.time);
    for (const mesh of this.meshes) {
      const g = mesh.userData.group;
      const tex = mesh.userData.tex;
      const data = tex.image.data;
      const N = g.N;
      for (let gi = 0; gi < g.G; gi++) {
        // positions row, whose fourth number is the bundle's optical depth
        // (light, below), then side-vector row (parallel transported): the
        // side vector starts as the root's rest normal and is carried along
        // the chain, the part along each tangent taken off. It is the frame
        // in which the vertex shader lays the strands' offsets.
        const r = g.roots[gi];
        let sx = r.nrm.x, sy = r.nrm.y, sz = r.nrm.z;
        for (let i = 0; i < N; i++) {
          const o = (gi * N + i) * 3;
          const po = (gi * 2 * N + i) * 4;
          data[po] = g.pos[o];
          data[po + 1] = g.pos[o + 1];
          data[po + 2] = g.pos[o + 2];
          // tangent
          const o2 = i < N - 1 ? o + 3 : o;
          const o1 = i < N - 1 ? o : o - 3;
          let tx = g.pos[o2] - g.pos[o1], ty = g.pos[o2 + 1] - g.pos[o1 + 1], tz = g.pos[o2 + 2] - g.pos[o1 + 2];
          const tl = Math.hypot(tx, ty, tz) || 1;
          tx /= tl;
          ty /= tl;
          tz /= tl;
          const d = sx * tx + sy * ty + sz * tz;
          sx -= d * tx;
          sy -= d * ty;
          sz -= d * tz;
          const sl = Math.hypot(sx, sy, sz) || 1;
          sx /= sl;
          sy /= sl;
          sz /= sl;
          const so = ((gi * 2 + 1) * N + i) * 4;
          data[so] = sx;
          data[so + 1] = sy;
          data[so + 2] = sz;
          data[so + 3] = 1;
        }
      }
      if (sunDir) this.light(mesh, sunDir);
      tex.needsUpdate = true;
    }
  }

  // Tells one group's strands where the sun is. sunDir, the direction its
  // light travels, turns the ribbons of the shadow pass and shades a strand
  // within its lock: both materials share the uniform. For the tail it also
  // writes the optical depth of the bundle before each guide point into the
  // fourth number of the point's texel. Only the tail is a bundle thick
  // enough to shade itself as a whole: in a mane or a forelock that number
  // stays 0.
  light(mesh, sunDir) {
    mesh.material.userData.uniforms.uExpandDir.value.copy(sunDir);
    const g = mesh.userData.group;
    if (g !== this.tail) return;
    g.bundleDepth(sunDir);
    const data = mesh.userData.tex.image.data, N = g.N;
    // a guide's points are every other row of the texture
    for (let j = 0; j < g.deep.length; j++) data[(j + Math.floor(j / N) * N) * 4 + 3] = BUNDLE_DENSITY * g.deep[j];
  }
}

// ---------------------------------------------------------------------------
// Render strands for one guide group.
// ---------------------------------------------------------------------------
// A strand is two vertices for each of the guide's N points, joined into a
// ribbon. The position and normal attributes are left at zero: the vertex
// shader places each vertex from what it carries.
//   aStrand: first guide, second guide, blend toward the second (0 to 0.5),
//            length as a share of the guides'.
//   aOffset: offset from the blended guide in metres (x and y within a disc
//            of radius spread), the share of that offset left at the tip
//            (the clump), and the phase of the wave.
//   aParam:  side of the ribbon times (t + 1), the strand's number, its
//            brightness, and its width at the root in metres.
// A strand takes its first guide at random, so any first part of the index is
// an even sample of the group. The level of detail draws such a part.
function buildStrands(group, { count, width, seed, neighbours, spread, clumpTip, wave, lenJitter, colorJitter }) {
  const N = group.N;
  const rand = rng(seed);
  const verts = count * N * 2;
  const aStrand = new Float32Array(verts * 4);
  const aOffset = new Float32Array(verts * 4);
  const aParam = new Float32Array(verts * 4);
  const index = new Uint32Array(count * (N - 1) * 6);
  let vi = 0, ii = 0;
  for (let s = 0; s < count; s++) {
    const gA = Math.floor(rand() * group.G);
    const nb = neighbours(gA, rand);
    const b = rand() * 0.5;
    const lenF = 1 - rand() * lenJitter;
    // offset within a disc, clumped
    const ang = rand() * Math.PI * 2, rad = Math.sqrt(rand()) * spread;
    const ox = Math.cos(ang) * rad, oy = Math.sin(ang) * rad;
    const clump = clumpTip * (0.6 + rand() * 0.8);
    const phase = rand() * Math.PI * 2;
    const col = 1 - colorJitter * 0.5 + rand() * colorJitter;
    const w = width * (0.7 + rand() * 0.6);
    const start = vi;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      for (const side of [-1, 1]) {
        aStrand.set([gA, nb, b, lenF], vi * 4);
        aOffset.set([ox, oy, clump, phase], vi * 4);
        // the side sits in the sign of x (t + 1, so t = 0 keeps it), freeing y
        // for the strand's number: the LOD reads that instead of gl_VertexID,
        // which some GL drivers (macOS) get wrong
        aParam.set([side * (t + 1), s, col, w], vi * 4);
        vi++;
      }
    }
    for (let i = 0; i < N - 1; i++) {
      const a = start + i * 2;
      index[ii++] = a;
      index[ii++] = a + 1;
      index[ii++] = a + 2;
      index[ii++] = a + 1;
      index[ii++] = a + 3;
      index[ii++] = a + 2;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
  // placeholder tangent: real tangents are computed in the vertex shader, but
  // three.js reads tangent.w for the bitangent sign, so it must be 1.
  const tan = new Float32Array(verts * 4);
  for (let i = 3; i < tan.length; i += 4) tan[i] = 1;
  geo.setAttribute('tangent', new THREE.BufferAttribute(tan, 4));
  geo.setAttribute('aStrand', new THREE.BufferAttribute(aStrand, 4));
  geo.setAttribute('aOffset', new THREE.BufferAttribute(aOffset, 4));
  geo.setAttribute('aParam', new THREE.BufferAttribute(aParam, 4));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  // the real positions are not known here, so the sphere is 100 km in radius
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return geo;
}

// For n strands and a share k: how many to draw and the shader's uLod (end of
// the fade, its length, and the width factor that keeps the total coverage: n
// over the sum of the fades).
function lodRange(n, k) {
  const F = Math.max(FADE_MIN, FADE * n);
  const D = k * (n + F);
  const full = Math.max(0, Math.min(n, D - F));
  const a = Math.max(0, D - F), hi = Math.min(n, D);
  const sum = full + (hi > a ? ((D - a) ** 2 - (D - hi) ** 2) / (2 * F) : 0);
  return { strands: Math.min(n, Math.ceil(D)), uniform: new THREE.Vector3(D, F, n / Math.max(sum, 1)) };
}
