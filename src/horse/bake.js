// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Bakes the horse sculpt into a skinned triangle mesh with per-vertex data.
//
// What it is for. The sculpt is a distance field (anatomy.js, sdf.js) and the
// page draws triangles. The bake goes from the one to the other once: the
// surface as a mesh, and at every vertex what the skinning and the coat's
// shader read afterwards. Drawing a frame never evaluates the field.
//
// How it is loaded. The bake worker (horse.worker.js) imports the module when
// it has to bake, and the build's tool (tools/bake.mjs) imports it in Node to
// write the baked files. Both call bakeHorse with a cell size. A page that
// has to bake shows its first frame after about 11 s at the low quality and
// 17 s at the high one, against 4 to 5 s from the baked file (measured with
// software WebGL on 4 cores: docs/research/render-perf.md, P1).
//
// The idea. Every node of the sculpt carries the bones it follows, its
// material and the direction of its hair, and its name may put it in a muscle
// group (muscles.js). A vertex takes these from the nodes in the measure in
// which each shapes the surface at its place (influence), and the values are
// then smoothed along the skin.
// The rest comes from the field or from the mesh: occlusion and curvature,
// the nearest vein, the rim of each muscle group, a centre of rotation for
// the skinning, and how the normal turns when the muscles blend less. The
// head is meshed with a finer cell and stitched to the body (stitch.js).
//
// What it leaves out. The rest pose only: nothing here moves. No texture
// coordinates: the coat's shader works from the rest position and these
// vertex values (coat.js). The eyeballs and the hair are not in the mesh
// (Eyes.js, Hair.js). Keeping the result is cache.js and bakefile.js.
//
// The order: the constants, bakeHorse, then what every bake calls in the
// order it calls it (influence, muscleAttr, centresOfRotation, bakeVeins,
// sharpNormals), then transferWeights, which only a bake with a finer head
// calls, and the tools they share.

import { Field, OP_ADD } from './sdf.js';
import { polygonize } from './mesher.js';
import { stitchAtX } from './stitch.js';
import { HORSE_NODES, NUM_BONES, VEINS, WHORL } from './anatomy.js';
import { NUM_MUSCLES, muscleOf } from './muscles.js';
import { BONE_INDEX } from './rig.js';

// The box that is meshed for the whole horse (m). It starts 1 cm under the
// ground plane, at which bakeHorse cuts the field (clipY).
export const BOUNDS_MIN = [-1.14, -0.01, -0.37];
export const BOUNDS_MAX = [1.62, 2.36, 0.37];
// The head (rest pose, ears included) is meshed separately with a finer cell,
// so the nostrils, lips and eyelids hold their shape at every quality level,
// and joined to the body at the plane x = HEAD_CUT_X across the upper neck
// (a single convex cross-section there). The head's box (m) starts 3 cm
// behind the plane. Its cell is HEAD_CELL_SCALE of the body's: 3 to 4.3 mm at
// the three qualities (README, "How it works", 3).
export const HEAD_CUT_X = 1.0;
export const HEAD_BOX_MAX = [1.4, 2.25, 0.16];
export const HEAD_BOX_MIN = [HEAD_CUT_X - 0.03, 1.4, -0.16];
export const HEAD_CELL_SCALE = 0.36; // never finer than 3 mm

// The muscle map's constants (muscleAttr). docs/research/muscles.md, part C,
// has the rest.
// muscle group of each anatomy node (-1: none)
const NODE_MUSCLE = HORSE_NODES.map((n) => muscleOf(n.name));
const MUSCLE_LEAD = 0.15; // share lead over the next group that makes a vertex the group's
const MUSCLE_RISE = 0.06; // metres from the rim to full swelling
// the tail's bones: skin that swings with them takes no muscle (bakeHorse)
const TAIL_BONES = Object.keys(BONE_INDEX).filter((n) => n.startsWith('tail')).map((n) => BONE_INDEX[n]);

// The bake. cell is the body's cell and headCell the head's, in metres.
// onProgress takes a share from 0 to 1 and a label. Returns the mesh and its
// vertex arrays under the names in cache.js FIELDS, and counts and timings
// (ms) in stats. The parts in order: the surface; what each vertex takes from
// the sculpt's nodes; smoothing; the muscle map; the forehead whorl; the four
// skin weights and the centre of rotation; the hair's direction; the veins;
// occlusion and curvature; the sharp normals.
export function bakeHorse({ cell = 0.0075, onProgress, headCell = Math.max(0.003, cell * HEAD_CELL_SCALE) } = {}) {
  const t0 = now();
  // ---- the surface ----
  // The field is cut at the ground, y = clipY, and rounded there over clipK
  // (both in metres). The head gets a mesh of its own (split) when its cell
  // is more than 5 % finer than the body's.
  const field = new Field(HORSE_NODES, { clipY: 0, clipK: 0.006 });
  const split = headCell < cell * 0.95;
  // head first: the field keeps the acceleration grid of the last pass, and
  // the per-vertex work below needs the whole-body one
  const head = split
    ? polygonize(field, HEAD_BOX_MIN, HEAD_BOX_MAX, headCell, {
        block: 8,
        project: 2,
        onProgress: (p) => onProgress && onProgress(0.25 * p, 'Sculpting the head'),
      })
    : null;
  const body = polygonize(field, BOUNDS_MIN, BOUNDS_MAX, cell, {
    block: 8,
    project: 2,
    onProgress: (p) => onProgress && onProgress((split ? 0.25 : 0) + (split ? 0.5 : 0.75) * p, 'Sculpting'),
  });
  // the two become one mesh at the plane across the upper neck (stitch.js)
  const mesh = split ? stitchAtX(body, head, HEAD_CUT_X, { coarseMargin: cell * 0.5, fineMargin: headCell }) : body;
  const t1 = now();

  const P = mesh.positions;
  const N = mesh.normals;
  const V = P.length / 3;

  // ---- per-vertex primitive influence -> bone weights, material, hair flow
  // Bone weights are always worked out on the whole-body (coarse) mesh and
  // smoothed there, so joint transitions span the same distance everywhere;
  // the finer head vertices take theirs from the nearest coarse vertices.
  // Material and hair flow are worked out on the final mesh itself.
  let W, MATS, HAIR, MUS;
  if (split) {
    const bodyInf = influence(field, body.positions, null, onProgress);
    smoothAttr(bodyInf.W, NUM_BONES, buildAdjacency(body.indices, body.positions.length / 3), 14, 0.55);
    // origin: a vertex's index in the body's mesh, or -1 for one of the head's
    const origin = mesh.origin;
    const fine = [];
    for (let v = 0; v < V; v++) if (origin[v] < 0) fine.push(v);
    const fineInf = influence(field, P, fine, null);
    W = new Float32Array(V * NUM_BONES);
    MATS = new Float32Array(V * 4);
    HAIR = new Float32Array(V * 3);
    MUS = new Float32Array(V * NUM_MUSCLES);
    const M = NUM_MUSCLES;
    for (let v = 0; v < V; v++) {
      const o = origin[v];
      if (o < 0) continue;
      W.set(bodyInf.W.subarray(o * NUM_BONES, (o + 1) * NUM_BONES), v * NUM_BONES);
      MATS.set(bodyInf.MATS.subarray(o * 4, o * 4 + 4), v * 4);
      HAIR.set(bodyInf.HAIR.subarray(o * 3, o * 3 + 3), v * 3);
      MUS.set(bodyInf.MUS.subarray(o * M, o * M + M), v * M);
    }
    fine.forEach((v, i) => {
      MATS.set(fineInf.MATS.subarray(i * 4, i * 4 + 4), v * 4);
      HAIR.set(fineInf.HAIR.subarray(i * 3, i * 3 + 3), v * 3);
      MUS.set(fineInf.MUS.subarray(i * M, i * M + M), v * M);
    });
    transferWeights(body, bodyInf.W, P, N, fine, W, cell, fineInf.W);
  } else {
    ({ W, MATS, HAIR, MUS } = influence(field, P, null, onProgress));
  }

  // ---- smooth across the surface ----
  // the two numbers are smoothAttr's passes and its share per pass
  const adj = buildAdjacency(mesh.indices, V);
  if (!split) smoothAttr(W, NUM_BONES, adj, 14, 0.55); // softer joint transitions in motion
  smoothAttr(MATS, 4, adj, 2, 0.5);
  smoothAttr(HAIR, 3, adj, 6, 0.6);
  smoothAttr(MUS, NUM_MUSCLES, adj, 3, 0.5);
  // the dock swings with the tail and carries the tail's hair roots, so no
  // muscle of the croup swells on it: skin with more than 0.3 of its weight
  // on the tail's bones (docs/research/muscles.md, part C)
  for (let v = 0; v < V; v++) {
    let t = 0;
    for (const b of TAIL_BONES) t += W[v * NUM_BONES + b];
    if (t > 0.3) MUS.fill(0, v * NUM_MUSCLES, (v + 1) * NUM_MUSCLES);
  }
  const muscle = muscleAttr(MUS, P, N, adj, V);

  // ---- forehead whorl: hair spirals around a point ----
  // Within WHORL.radius of its centre (anatomy.js, metres) the flow turns
  // about the centre: wholly at the centre, not at all at the rim.
  {
    const [cx, cy, cz] = WHORL.center;
    for (let v = 0; v < V; v++) {
      const dx = P[v * 3] - cx, dy = P[v * 3 + 1] - cy, dz = P[v * 3 + 2] - cz;
      const d = Math.hypot(dx, dy, dz);
      if (d > WHORL.radius) continue;
      const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
      // tangential (swirl) + slight outward component
      let sx = ny * dz - nz * dy, sy = nz * dx - nx * dz, sz = nx * dy - ny * dx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const t = 1 - d / WHORL.radius;
      const w = t * t * (3 - 2 * t);
      const hl = Math.hypot(HAIR[v * 3], HAIR[v * 3 + 1], HAIR[v * 3 + 2]) || 1;
      HAIR[v * 3] = (HAIR[v * 3] / hl) * (1 - w) + (sx / sl * 0.85 + dx / (d + 1e-4) * 0.15) * w;
      HAIR[v * 3 + 1] = (HAIR[v * 3 + 1] / hl) * (1 - w) + (sy / sl * 0.85 + dy / (d + 1e-4) * 0.15) * w;
      HAIR[v * 3 + 2] = (HAIR[v * 3 + 2] / hl) * (1 - w) + (sz / sl * 0.85 + dz / (d + 1e-4) * 0.15) * w;
    }
  }

  // ---- top-4 skin weights ----
  // three.js skins a vertex by four bones: the four heaviest of its weights,
  // scaled to sum to 1.
  const skinIndex = new Uint16Array(V * 4);
  const skinWeight = new Float32Array(V * 4);
  const top = [0, 0, 0, 0], topw = [0, 0, 0, 0];
  for (let v = 0; v < V; v++) {
    topw.fill(-1);
    top.fill(0);
    for (let b = 0; b < NUM_BONES; b++) {
      const w = W[v * NUM_BONES + b];
      if (w <= topw[3]) continue;
      let j = 3;
      while (j > 0 && w > topw[j - 1]) {
        topw[j] = topw[j - 1];
        top[j] = top[j - 1];
        j--;
      }
      topw[j] = w;
      top[j] = b;
    }
    let s = 0;
    for (let j = 0; j < 4; j++) s += Math.max(0, topw[j]);
    for (let j = 0; j < 4; j++) {
      skinIndex[v * 4 + j] = top[j];
      skinWeight[v * 4 + j] = s > 0 ? Math.max(0, topw[j]) / s : j === 0 ? 1 : 0;
    }
  }

  // ---- centres of rotation, from those four weights ----
  const cor = centresOfRotation(P, mesh.indices, skinIndex, skinWeight, V);

  // ---- hair-flow tangents (projected into the tangent plane) ----
  // The attribute has three.js's name for a tangent; coat.js reads the hair's
  // direction from it.
  const tangent = new Float32Array(V * 4);
  for (let v = 0; v < V; v++) {
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let hx = HAIR[v * 3], hy = HAIR[v * 3 + 1], hz = HAIR[v * 3 + 2];
    const d = hx * nx + hy * ny + hz * nz;
    hx -= d * nx;
    hy -= d * ny;
    hz -= d * nz;
    let l = Math.hypot(hx, hy, hz);
    if (l < 1e-5) {
      // fall back to "downward" flow
      hx = -ny * nx;
      hy = 1 - ny * ny;
      hz = -ny * nz;
      hx = -hx;
      hy = -hy;
      hz = -hz;
      l = Math.hypot(hx, hy, hz) || 1;
    }
    tangent[v * 4] = hx / l;
    tangent[v * 4 + 1] = hy / l;
    tangent[v * 4 + 2] = hz / l;
  }
  // w: how coherent the flow is around the vertex, the length left after
  // averaging the unit flow over a few rings (1 where the hair lies one way,
  // low at whorls and where two directions meet). three.js only takes the sign
  // of w (bitangent handedness), so it stays positive.
  {
    const flow = new Float32Array(V * 3);
    for (let v = 0; v < V; v++) flow.set(tangent.subarray(v * 4, v * 4 + 3), v * 3);
    smoothAttr(flow, 3, adj, 4, 0.6);
    for (let v = 0; v < V; v++) {
      tangent[v * 4 + 3] = Math.max(0.02, Math.min(1, Math.hypot(flow[v * 3], flow[v * 3 + 1], flow[v * 3 + 2])));
    }
  }

  // ---- superficial veins: closest point on the nearest vein, per vertex ----
  const vein = bakeVeins(field, P, V);

  // ---- ambient occlusion + curvature from the distance field ----
  // The occlusion probes the field at six distances along the normal, from 1
  // to 22 cm out, the near ones weighing most. Where the field at a probe is
  // less than the probe's distance, something stands in the way.
  const aoCurv = new Float32Array(V * 2);
  for (let v = 0; v < V; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    // multi-scale SDF occlusion along the normal
    let occ = 0, wsum = 0;
    for (let i = 1; i <= 6; i++) {
      const h = 0.012 * i * i * 0.5 + 0.004;
      const d = field.eval(x + nx * h, y + ny * h, z + nz * h);
      const w = 1 / (1 + i * 0.6);
      occ += w * Math.max(0, h - d) / h;
      wsum += w;
    }
    // ground contact darkening: under 0.25 m, and more the further down a
    // face looks
    const ground = Math.max(0, 1 - y / 0.25) * 0.25 * Math.max(0, -ny + 0.2);
    const ao = Math.max(0, 1 - 1.35 * (occ / wsum) - ground);
    // mean curvature ~ laplacian of the field, by differences over e (m); the
    // coat's shader clamps the scaled value to -1..1
    const e = 0.012;
    const f0 = field.eval(x, y, z);
    const lap =
      field.eval(x + e, y, z) + field.eval(x - e, y, z) +
      field.eval(x, y + e, z) + field.eval(x, y - e, z) +
      field.eval(x, y, z + e) + field.eval(x, y, z - e) - 6 * f0;
    aoCurv[v * 2] = ao;
    aoCurv[v * 2 + 1] = lap / (e * e) * 0.01;
    if ((v & 8191) === 0 && onProgress) onProgress(0.85 + 0.15 * (v / V), 'Shading');
  }
  smoothAttr(aoCurv, 2, adj, 2, 0.5);

  const t2 = now();
  // ---- sharp normals and grooves ----
  const sharp = sharpNormals(field, P, N, tangent, adj, V);
  const t3 = now();
  return {
    positions: P,
    normals: N,
    indices: mesh.indices,
    skinIndex,
    skinWeight,
    tangent,
    mats: MATS,
    aoCurv,
    vein,
    muscle,
    cor,
    sharp,
    stats: { ...mesh.stats, meshMs: Math.round(t1 - t0), attrMs: Math.round(t2 - t1), sharpMs: Math.round(t3 - t2) },
  };
}

// What each vertex takes from the sculpt's nodes, at the given vertices (all,
// or the listed ones): normalised bone weights, material mix, hair flow and
// the share of each muscle group. A node counts at a vertex while its own
// distance is within its wk (m) of the nearest node's there, with the weight
// (1 - (d - dmin) / wk)^2: the nearest node counts fully and one further out
// fades. Only the nodes that add to the form count (OP_ADD): one that carves
// passes on no bones, material or hair. The hair flow is a sum of directions;
// bakeHorse gives it its length.
function influence(field, P, list, onProgress) {
  const nodes = HORSE_NODES;
  const count = list ? list.length : P.length / 3;
  const W = new Float32Array(count * NUM_BONES);
  const MATS = new Float32Array(count * 4);
  const HAIR = new Float32Array(count * 3);
  const MUS = new Float32Array(count * NUM_MUSCLES);
  const acc = new Float32Array(NUM_BONES);
  const mus = new Float32Array(NUM_MUSCLES);
  const dvals = new Float64Array(nodes.length);
  for (let k = 0; k < count; k++) {
    const v = list ? list[k] : k;
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const nl = field.listAt(x, y, z);
    const n = nl ? nl.length : nodes.length;
    let dmin = 1e9;
    for (let i = 0; i < n; i++) {
      const node = nodes[nl ? nl[i] : i];
      if (node.op !== OP_ADD) continue;
      const d = node.prim.eval(x, y, z);
      dvals[i] = d;
      if (d < dmin) dmin = d;
    }
    acc.fill(0);
    mus.fill(0);
    let wsum = 0, m0 = 0, m1 = 0, m2 = 0, m3 = 0, hx = 0, hy = 0, hz = 0;
    for (let i = 0; i < n; i++) {
      const node = nodes[nl ? nl[i] : i];
      if (node.op !== OP_ADD) continue;
      const r = 1 - (dvals[i] - dmin) / node.wk;
      if (r <= 0) continue;
      const w = r * r;
      node.weights(node.prim, x, y, z, acc, w);
      wsum += w;
      m0 += node.mat[0] * w;
      m1 += node.mat[1] * w;
      m2 += node.mat[2] * w;
      m3 += node.mat[3] * w;
      hx += node.hair[0] * w;
      hy += node.hair[1] * w;
      hz += node.hair[2] * w;
      const g = NODE_MUSCLE[nl ? nl[i] : i];
      if (g >= 0) mus[g] += w;
    }
    const inv = wsum > 0 ? 1 / wsum : 0;
    let bs = 0;
    for (let b = 0; b < NUM_BONES; b++) bs += acc[b];
    const binv = bs > 0 ? 1 / bs : 0;
    for (let b = 0; b < NUM_BONES; b++) W[k * NUM_BONES + b] = acc[b] * binv;
    MATS[k * 4] = m0 * inv;
    MATS[k * 4 + 1] = m1 * inv;
    MATS[k * 4 + 2] = m2 * inv;
    MATS[k * 4 + 3] = m3 * inv;
    HAIR[k * 3] = hx;
    HAIR[k * 3 + 1] = hy;
    HAIR[k * 3 + 2] = hz;
    for (let g = 0; g < NUM_MUSCLES; g++) MUS[k * NUM_MUSCLES + g] = mus[g] * inv;
    if ((k & 8191) === 0 && onProgress) onProgress(0.75 + 0.1 * (k / count), 'Rigging');
  }
  return { W, MATS, HAIR, MUS };
}

// Muscle bulge (coat.js): the group whose muscles shape each vertex, a mask
// that rises from 0 at the group's rim to 1 a few centimetres in (a rounded
// swelling, and no two activations ever step against each other), and the
// mask's surface gradient, which tilts the normal so the bulge shades. MUS
// holds each group's share of the vertex's influence; a vertex belongs to
// its leading group where that leads the next one clearly. Packed as
// (group + 0.999 * mask, gradient), in rest space.
// docs/research/muscles.md, part C, has why the mask is a distance and not
// the lead itself.
function muscleAttr(MUS, P, N, adj, V) {
  const M = NUM_MUSCLES;
  const id = new Uint8Array(V);
  const mask = new Float32Array(V);
  const { start, nb } = adj;
  for (let v = 0; v < V; v++) {
    let a = 0, sa = 0, sb = 0;
    for (let g = 0; g < M; g++) {
      const s = MUS[v * M + g];
      if (s > sa) {
        sb = sa;
        sa = s;
        a = g;
      } else if (s > sb) sb = s;
    }
    id[v] = a;
    mask[v] = sa - sb > MUSCLE_LEAD ? 1 : 0;
  }
  // distance along the surface to the rim (Dial's bucket queue, 1 mm steps)
  const R = MUSCLE_RISE;
  const dist = new Float32Array(V).fill(R);
  const done = new Uint8Array(V);
  const NB = Math.ceil(R / 0.001);
  const buckets = Array.from({ length: NB }, () => []);
  for (let v = 0; v < V; v++)
    if (!mask[v]) {
      dist[v] = 0;
      buckets[0].push(v);
    }
  for (let b = 0; b < NB; b++) {
    const list = buckets[b];
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (done[v]) continue;
      done[v] = 1;
      for (let j = start[v]; j < start[v + 1]; j++) {
        const u = nb[j];
        if (done[u]) continue;
        const d = dist[v] + Math.hypot(P[u * 3] - P[v * 3], P[u * 3 + 1] - P[v * 3 + 1], P[u * 3 + 2] - P[v * 3 + 2]);
        if (d < dist[u]) {
          dist[u] = d;
          buckets[Math.min(NB - 1, Math.max(b, Math.floor(d / 0.001)))].push(u);
        }
      }
    }
  }
  for (let v = 0; v < V; v++) {
    const t = dist[v] / R;
    mask[v] = t * t * (3 - 2 * t);
  }
  // round off the steps of the graph distance; a neighbour in another group
  // counts as 0
  const tmp = new Float32Array(V);
  for (let it = 0; it < 2; it++) {
    for (let v = 0; v < V; v++) {
      const s0 = start[v], e = start[v + 1];
      let sum = 0;
      for (let j = s0; j < e; j++) if (id[nb[j]] === id[v]) sum += mask[nb[j]];
      tmp[v] = e > s0 ? mask[v] + 0.5 * (sum / (e - s0) - mask[v]) : mask[v];
    }
    mask.set(tmp);
  }
  const out = new Float32Array(V * 4);
  for (let v = 0; v < V; v++) {
    const s0 = start[v], e = start[v + 1];
    const m = mask[v];
    let gx = 0, gy = 0, gz = 0;
    // least-squares slope over the one-ring: sum(dm dp / |dp|^2) * 2 / n
    for (let j = s0; j < e; j++) {
      const u = nb[j];
      const dm = (id[u] === id[v] ? mask[u] : 0) - m;
      const dx = P[u * 3] - P[v * 3], dy = P[u * 3 + 1] - P[v * 3 + 1], dz = P[u * 3 + 2] - P[v * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 1e-12) continue;
      gx += (dm * dx) / d2;
      gy += (dm * dy) / d2;
      gz += (dm * dz) / d2;
    }
    const k = e > s0 ? 2 / (e - s0) : 0;
    gx *= k;
    gy *= k;
    gz *= k;
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    const gn = gx * nx + gy * ny + gz * nz;
    out[v * 4] = id[v] + 0.999 * m;
    out[v * 4 + 1] = gx - gn * nx;
    out[v * 4 + 2] = gy - gn * ny;
    out[v * 4 + 3] = gz - gn * nz;
  }
  return out;
}

// ---- centres of rotation (Le & Hodgins 2016) ----
// coat.js turns each vertex about its own centre p* with the blended rotation
// of its bones and moves p* by linear blending: v' = q(v - p*) + LBS(p*).
// Blending the bones' matrices instead (linear blend skinning) shrinks the
// limb where it bends, at the elbow and the stifle. p* is the mean of the
// surface weighted by how alike its skin weights are to the vertex's,
//   s(a, b) = sum over bone pairs j < k of
//             a_j a_k b_j b_k exp(-(a_j b_k - a_k b_j)^2 / sigma^2),
// sigma 0.1, so a vertex on a joint takes the middle of the ring of skin that
// shares its blend. The surface is lumped by vertex area into clusters of like
// weights (steps of 1/40 on each bone), and s is a sum over bone pairs, so each
// vertex visits only the clusters that carry each of its pairs. A vertex with
// one bone keeps p* at its position (any p* gives it the same result).
// docs/research/look.md #1 has the counts and the times.
export function centresOfRotation(P, I, SI, SW, V) {
  // STEP: the clusters' weight steps to 1. SIG2: sigma squared. CUT: past it
  // exp(-d^2/sigma^2) is under e^-12 and is left out. MIN: a weight of that or
  // less does not make a bone one of the vertex's. The keys pack a bone and a
  // step, two bones or two steps by 64, which is above the 41 bones and the
  // 40 steps.
  const STEP = 40, SIG2 = 0.01, CUT = 12 * SIG2, MIN = 1e-4;
  const area = new Float64Array(V);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const A = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 6;
    area[I[t]] += A;
    area[I[t + 1]] += A;
    area[I[t + 2]] += A;
  }
  // clusters of vertices whose quantised weights match: area, area-weighted
  // position and weights, on the bones the key names
  const byKey = new Map(), clusters = [];
  for (let v = 0; v < V; v++) {
    const ent = [];
    for (let j = 0; j < 4; j++) {
      const q = Math.round(SW[v * 4 + j] * STEP);
      if (q > 0) ent.push([SI[v * 4 + j], q, j]);
    }
    if (ent.length < 2) continue;
    ent.sort((x, y) => x[0] - y[0]);
    const key = ent.map((e) => e[0] * 64 + e[1]).join(',');
    let c = byKey.get(key);
    if (!c) {
      c = { bones: ent.map((e) => e[0]), w: new Float64Array(ent.length), m: 0, x: 0, y: 0, z: 0 };
      byKey.set(key, c);
      clusters.push(c);
    }
    const m = area[v];
    c.m += m;
    c.x += m * P[v * 3];
    c.y += m * P[v * 3 + 1];
    c.z += m * P[v * 3 + 2];
    ent.forEach((e, i) => (c.w[i] += m * SW[v * 4 + e[2]]));
  }
  // per bone pair (j < k): the clusters carrying both, merged again where their
  // weights on the pair match (they differ only on other bones), as flat arrays
  const bins = new Map();
  for (const c of clusters) {
    if (!(c.m > 0)) continue;
    const n = c.bones.length;
    for (let i = 0; i < n; i++)
      for (let k = i + 1; k < n; k++) {
        const key = c.bones[i] * 64 + c.bones[k];
        let p = bins.get(key);
        if (!p) bins.set(key, (p = new Map()));
        const bin = Math.round((c.w[i] / c.m) * STEP) * 64 + Math.round((c.w[k] / c.m) * STEP);
        let e = p.get(bin);
        if (!e) p.set(bin, (e = [0, 0, 0, 0, 0, 0]));
        e[0] += c.w[i];
        e[1] += c.w[k];
        e[2] += c.m;
        e[3] += c.x;
        e[4] += c.y;
        e[5] += c.z;
      }
  }
  const pairs = new Map();
  for (const [key, p] of bins) {
    const L = new Float64Array(p.size * 6);
    let o = 0;
    for (const e of p.values()) {
      const m = e[2];
      L.set([e[0] / m, e[1] / m, m, e[3] / m, e[4] / m, e[5] / m], o);
      o += 6;
    }
    pairs.set(key, L);
  }

  const cor = new Float32Array(V * 3);
  const b = [0, 0, 0, 0], w = [0, 0, 0, 0];
  for (let v = 0; v < V; v++) {
    cor[v * 3] = P[v * 3];
    cor[v * 3 + 1] = P[v * 3 + 1];
    cor[v * 3 + 2] = P[v * 3 + 2];
    let n = 0;
    for (let j = 0; j < 4; j++) if (SW[v * 4 + j] > MIN) ((b[n] = SI[v * 4 + j]), (w[n] = SW[v * 4 + j]), n++);
    if (n < 2) continue;
    let S = 0, X = 0, Y = 0, Z = 0;
    for (let i = 0; i < n; i++)
      for (let k = 0; k < n; k++) {
        if (b[i] >= b[k]) continue;
        const L = pairs.get(b[i] * 64 + b[k]);
        if (!L) continue;
        const ai = w[i], ak = w[k], aa = ai * ak;
        for (let o = 0; o < L.length; o += 6) {
          const ci = L[o], ck = L[o + 1], d = ai * ck - ak * ci, dd = d * d;
          if (dd > CUT) continue; // exp(-12): nothing
          const s = aa * ci * ck * Math.exp(-dd / SIG2) * L[o + 2];
          S += s;
          X += s * L[o + 3];
          Y += s * L[o + 4];
          Z += s * L[o + 5];
        }
      }
    if (S > 1e-30) {
      cor[v * 3] = X / S;
      cor[v * 3 + 1] = Y / S;
      cor[v * 3 + 2] = Z / S;
    }
  }
  return cor;
}

// Superficial veins (anatomy.js VEINS: a radius and the points of a line, in
// metres). Per vertex: the nearest point on a vein and the vein's radius
// there, about which the coat's shader raises a ridge (coat.js). Each line is
// rounded with a Catmull-Rom spline, six samples to a span, given a meander
// of up to 3.5 mm and pulled onto the skin along the field's gradient. A
// vertex further than R (5 cm) from every vein gets radius 0 and a point 1 m
// above itself.
function bakeVeins(field, P, V) {
  // densify each vein with Catmull-Rom and snap the samples onto the skin
  const segs = [];
  const g = [0, 0, 0];
  for (const vein of VEINS) {
    const c = vein.pts;
    const pts = [];
    for (let i = 0; i < c.length - 1; i++) {
      const p0 = c[Math.max(0, i - 1)], p1 = c[i], p2 = c[i + 1], p3 = c[Math.min(c.length - 1, i + 2)];
      for (let s = 0; s < 6; s++) {
        const t = s / 6, t2 = t * t, t3 = t2 * t;
        const q = [0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
        // a little meander
        const m = 0.0035 * Math.sin((i * 6 + s) * 1.7 + c.length);
        q[1] += m;
        q[0] += m * 0.5;
        pts.push(q);
      }
    }
    pts.push(c[c.length - 1].slice());
    for (const q of pts) {
      for (let it = 0; it < 6; it++) {
        const d = field.eval(q[0], q[1], q[2]);
        field.gradient(q[0], q[1], q[2], 0.002, g);
        q[0] -= g[0] * d;
        q[1] -= g[1] * d;
        q[2] -= g[2] * d;
      }
    }
    // taper radius toward the ends
    for (let i = 0; i < pts.length - 1; i++) {
      const t = i / (pts.length - 2);
      const taper = Math.min(1, Math.min(t, 1 - t) * 5 + 0.25);
      segs.push([pts[i], pts[i + 1], vein.r * taper]);
    }
  }
  const out = new Float32Array(V * 4);
  const R = 0.05;
  for (let v = 0; v < V; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    let best = R * R, bp = null, br = 0;
    for (const [a, b, r] of segs) {
      const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
      const l2 = abx * abx + aby * aby + abz * abz;
      let t = ((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = a[0] + abx * t, cy = a[1] + aby * t, cz = a[2] + abz * t;
      const d = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
      if (d < best) {
        best = d;
        bp = [cx, cy, cz];
        br = r;
      }
    }
    if (bp) {
      out[v * 4] = bp[0];
      out[v * 4 + 1] = bp[1];
      out[v * 4 + 2] = bp[2];
      out[v * 4 + 3] = br;
    } else {
      out[v * 4] = x;
      out[v * 4 + 1] = y + 1; // far away: no vein
      out[v * 4 + 2] = z;
      out[v * 4 + 3] = 0;
    }
  }
  return out;
}

// ---- sharp normals and grooves (docs/research/look.md #2) ----
// The meshed surface blends each muscle into its neighbours over its node's k,
// which reads as a soft, untrained horse. The same sculpt with those blends cut
// to SHARP of their k lies deeper where two muscles meet. Per vertex: how its
// normal turns from the smooth field's (the gradients' difference, smoothed a
// little over the surface, in the flow frame T, B = N x T) and how far the
// meshed surface lies above the sharp one (the groove, m). coat.js tilts the
// shading normal by the first and shades the groove darker, more under load;
// the geometry and so the silhouette stay as they are. A smaller blend only
// makes the field larger, so the smooth field's acceleration lists (built with
// a margin of 2.6 block radii) still hold every node the sharp field needs.
const SHARP = 0.35;
const SHARP_NODES = new Set(
  'longissimus gluteal bicepsFemoris semitendinosus tensorFascia quadriceps gaskin gastrocnemius shoulder serratusCervicis pectoral deepPectoral arm triceps forearm extensorCarpi forearmFlexors brachiocephalicus splenius'.split(' '),
);
function sharpNormals(field, P, N, T, adj, V) {
  const nodes = field.nodes, sharp = new Field(nodes.map((n) => (SHARP_NODES.has(n.name) ? { ...n, k: n.k * SHARP } : n)), field);
  sharp.accel = field.accel;
  // e: the step of the differences that give the two gradients (m)
  const touched = nodes.map((n) => SHARP_NODES.has(n.name)), D = new Float32Array(V * 4), e = 0.003, gs = [0, 0, 0], gf = [0, 0, 0];
  for (let v = 0; v < V; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], list = field.listAt(x, y, z);
    // blocks with no sharpened node near them: both fields are the same there
    if (list && !list.some((i) => touched[i])) continue;
    sharp.gradient(x, y, z, e, gs);
    field.gradient(x, y, z, e, gf);
    for (let k = 0; k < 3; k++) D[v * 4 + k] = gs[k] - gf[k];
    D[v * 4 + 3] = Math.max(0, sharp.eval(x, y, z) - field.eval(x, y, z));
  }
  smoothAttr(D, 4, adj, 2, 0.5);
  const out = new Float32Array(V * 3);
  for (let v = 0; v < V; v++) {
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2], tx = T[v * 4], ty = T[v * 4 + 1], tz = T[v * 4 + 2];
    const dx = D[v * 4], dy = D[v * 4 + 1], dz = D[v * 4 + 2];
    out[v * 3] = dx * tx + dy * ty + dz * tz;
    out[v * 3 + 1] = dx * (ny * tz - nz * ty) + dy * (nz * tx - nx * tz) + dz * (nx * ty - ny * tx);
    out[v * 3 + 2] = D[v * 4 + 3];
  }
  return out;
}

// Bone weights for the listed vertices from the nearest vertices of the
// coarse mesh (inverse-distance, ignoring ones facing away, so the two sides
// of a lip or an ear don't mix).
// The coarse vertices are in a hash grid of cell h, the body's cell. The
// search widens from one ring of cells to three until it has four vertices.
// With none, the vertex keeps its own influence (fallback).
function transferWeights(coarse, CW, P, N, list, W, h, fallback) {
  const CP = coarse.positions, CN = coarse.normals;
  const CV = CP.length / 3;
  const key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  const grid = new Map();
  for (let c = 0; c < CV; c++) {
    const kk = key(Math.floor(CP[c * 3] / h), Math.floor(CP[c * 3 + 1] / h), Math.floor(CP[c * 3 + 2] / h));
    let cellList = grid.get(kk);
    if (!cellList) grid.set(kk, (cellList = []));
    cellList.push(c);
  }
  const best = [], bestD = [];
  list.forEach((v, li) => {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    best.length = 0;
    bestD.length = 0;
    const i0 = Math.floor(x / h), j0 = Math.floor(y / h), k0 = Math.floor(z / h);
    for (let r = 1; r <= 3 && best.length < 4; r++) {
      best.length = 0;
      bestD.length = 0;
      for (let i = i0 - r; i <= i0 + r; i++)
        for (let j = j0 - r; j <= j0 + r; j++)
          for (let k = k0 - r; k <= k0 + r; k++) {
            const cl = grid.get(key(i, j, k));
            if (!cl) continue;
            for (const c of cl) {
              if (CN[c * 3] * nx + CN[c * 3 + 1] * ny + CN[c * 3 + 2] * nz < 0.2) continue;
              const d = Math.hypot(CP[c * 3] - x, CP[c * 3 + 1] - y, CP[c * 3 + 2] - z);
              if (best.length < 4 || d < bestD[3]) {
                let j2 = Math.min(best.length, 3);
                while (j2 > 0 && bestD[j2 - 1] > d) {
                  best[j2] = best[j2 - 1];
                  bestD[j2] = bestD[j2 - 1];
                  j2--;
                }
                best[j2] = c;
                bestD[j2] = d;
                if (best.length > 4) {
                  best.length = 4;
                  bestD.length = 4;
                }
              }
            }
          }
    }
    let ws = 0;
    const o = v * NUM_BONES;
    for (let q = 0; q < best.length; q++) {
      const w = 1 / (bestD[q] * bestD[q] + 1e-7);
      ws += w;
      for (let b = 0; b < NUM_BONES; b++) W[o + b] += w * CW[best[q] * NUM_BONES + b];
    }
    if (ws > 0) for (let b = 0; b < NUM_BONES; b++) W[o + b] /= ws;
    // nothing facing the same way nearby (deep in a nostril): own influence
    else W.set(fallback.subarray(li * NUM_BONES, (li + 1) * NUM_BONES), o);
  });
}

// ---- tools the stages share ----

// The mesh as a graph, for what spreads along the skin: the neighbours of
// vertex v are nb[start[v]] to nb[start[v + 1] - 1]. Each triangle lists the
// other two corners, so a neighbour across an edge that two triangles share
// stands twice. Where the mesh is closed that is every neighbour, and a mean
// over the list is the plain mean.
function buildAdjacency(indices, V) {
  const deg = new Uint32Array(V);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    deg[a] += 2;
    deg[b] += 2;
    deg[c] += 2;
  }
  const start = new Uint32Array(V + 1);
  for (let v = 0; v < V; v++) start[v + 1] = start[v] + deg[v];
  const fill = start.slice(0, V);
  const nb = new Uint32Array(start[V]);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    nb[fill[a]++] = b;
    nb[fill[a]++] = c;
    nb[fill[b]++] = a;
    nb[fill[b]++] = c;
    nb[fill[c]++] = a;
    nb[fill[c]++] = b;
  }
  return { start, nb };
}

// Smooths a per-vertex attribute along the skin, in place: iters passes, each
// moving every value the share lambda of the way to the mean of its
// neighbours. stride is the number of values to a vertex. The bake uses it
// wherever a value should change gradually over the surface: skin weights,
// materials, hair flow, muscle shares, occlusion, curvature and the sharp
// normals.
function smoothAttr(A, stride, adj, iters, lambda) {
  const V = A.length / stride;
  const tmp = new Float32Array(A.length);
  const { start, nb } = adj;
  for (let it = 0; it < iters; it++) {
    for (let v = 0; v < V; v++) {
      const s = start[v], e = start[v + 1];
      const cnt = e - s;
      const o = v * stride;
      if (cnt === 0) {
        for (let c = 0; c < stride; c++) tmp[o + c] = A[o + c];
        continue;
      }
      for (let c = 0; c < stride; c++) {
        let sum = 0;
        for (let j = s; j < e; j++) sum += A[nb[j] * stride + c];
        tmp[o + c] = A[o + c] + lambda * (sum / cnt - A[o + c]);
      }
    }
    A.set(tmp);
  }
}

// A clock in milliseconds for the timings in stats: performance where the
// runtime has it, the date otherwise.
function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
