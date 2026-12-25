// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The precomputed horse mesh (docs/research/render-perf.md, P1).
//
// What it is for. The build bakes each quality in Node (tools/bake.mjs) and
// writes the arrays to public/bake/ in this format; a first visit downloads
// and decodes one file (about 1.5 to 3.5 MB) instead of baking for seconds in
// a worker.
//
// How it is loaded. tools/bake.mjs calls encodeBake, gzips the result and
// reads it back with decodeBake to check it. In the page the bake worker
// (horse.worker.js) calls fetchBake with the URL that Horse.js or preview.js
// makes from bakeFile. main.js takes CELL for the cell size of each quality.
//
// The idea. Every vertex value is quantised to a few bits and predicted from
// the vertex's earlier neighbours (lower index, sharing an edge): the rounded
// mean of their quantised values. The residuals, split into a low and a high
// byte plane per channel, and the triangles (edge shared with the previous
// triangle, or a vertex from a 32-entry FIFO, or a new one) gzip far better
// than the raw arrays. The browser inflates them with DecompressionStream, so
// this needs no WebAssembly and no change to the Content-Security-Policy.
//
// Precision: positions 16 bits over the bounding box (under 0.04 mm), normals
// octahedral 2 × 12 bits (under 0.06°), the hair flow one 12-bit angle about
// the decoded normal, skin weights 16 bits, the rest 10 to 12 bits. The
// centre of rotation (bake.js) is stored as its offset from the position in 8
// bits (under 2 mm): it follows the ring of skin around a joint, so it changes
// from vertex to vertex as fast as the position does and would cost 0.4 MiB at
// 12 bits, while an error in it moves the skin only by the difference between
// the blended rotation and the blended matrix, under a third of it at a right
// angle. The sharp-normal tilt (bake.js sharpNormals) is 8 bits over -1..1
// (under 0.25°) and the groove 8 bits over its range (under 0.1 mm): both only
// shade, and 10 bits cost 0.13 MiB more on high.
//
// What it leaves out. The file is not the bake to the last bit: the values are
// rounded as above, and tools/bake.mjs holds the error of each array to a
// limit. The file does not describe itself: its channels are the list CH
// below, and decodeBake refuses a file of another FORMAT. Nothing here bakes:
// when fetchBake throws, the worker bakes the mesh (horse.worker.js).

// The mesh cell size of each quality (m): one baked file each. src/main.js
// picks the quality.
export const CELL = { low: 0.012, medium: 0.009, high: 0.0075 };

// The layout's version, and the file's path under the page. The name holds the
// sculpt key (cache.js) and the version, so a changed sculpt or a changed
// layout asks for another file.
const FORMAT = 3; // bump whenever the layout below changes
export const bakeFile = (key) => `bake/${key}-${FORMAT}.bin`;

const PI = Math.PI;
// The vertex channels in the file's order: encodeBake adds them in this order
// and decodeBake reads them by their place. Per channel: bits, and the range
// when it is fixed (otherwise the data's).
const CH = [
  [16],
  [16],
  [16], // position
  [12, -1, 1],
  [12, -1, 1], // normal, octahedral
  [12, -PI, PI],
  [10, 0, 1], // hair flow: angle about the normal; coherence (tangent.w)
  [8, 0, 255],
  [8, 0, 255],
  [8, 0, 255],
  [8, 0, 255], // skin indices
  [16, 0, 1],
  [16, 0, 1],
  [16, 0, 1], // skin weights 1-3 (0 is one minus their sum)
  [12, 0, 1],
  [12, 0, 1],
  [12, 0, 1],
  [12, 0, 1], // mats
  [12, 0, 1],
  [12], // ao, curvature
  [12, -0.05, 0.05],
  [12, -0.05, 0.05],
  [12, -0.05, 0.05],
  [10, 0, 0.005], // vein: point - position, radius
  [8, 0, 255],
  [12, 0, 1],
  [12],
  [12],
  [12], // muscle: group, mask, gradient
  [8],
  [8],
  [8], // centre of rotation - position
  [8, -1, 1],
  [8, -1, 1],
  [8], // sharp normal: tilt along T and B, groove
];
// bytes of header: "HBK" and the format, five counts as uint32, then each
// channel's lowest value and step as two float64
const HEAD = 24 + CH.length * 16;
// recent vertices that a triangle can name by their place, in one byte
const FIFO = 32;

// the rounded mean of n non-negative integers summing to s, in integers so the
// encoder and decoder agree exactly
const mean = (s, n) => ((2 * s + n) / (2 * n)) | 0;

// A signed difference as an unsigned integer that is small for a small
// difference either way, and back, so that its varint is short.
const zigzag = (d) => ((d << 1) ^ (d >> 31)) >>> 0;
const unzigzag = (z) => (z >>> 1) ^ -(z & 1);

// The baked arrays (bake.js) to the uncompressed file; tools/bake.mjs gzips it.
export function encodeBake(r) {
  const P0 = r.positions, I = r.indices, V = P0.length / 3, T = I.length / 3;
  const Q = [], lo = [], step = [];
  // quantise channel Q.length; returns the decoded values
  const add = (data) => {
    const [bits, a, b] = CH[Q.length],
      M = 2 ** bits - 1;
    let mn = a, mx = b;
    if (a === undefined) {
      mn = Infinity;
      mx = -Infinity;
      for (const x of data) ((mn = Math.min(mn, x)), (mx = Math.max(mx, x)));
    }
    const s = (mx - mn) / M || 1, q = new Uint16Array(V), dec = new Float64Array(V);
    for (let v = 0; v < V; v++) {
      q[v] = Math.min(M, Math.max(0, Math.round((data[v] - mn) / s)));
      dec[v] = mn + q[v] * s;
    }
    (Q.push(q), lo.push(mn), step.push(s));
    return dec;
  };
  // The channels, in the order of CH. A value that hangs on another is taken
  // against the decoded one, which is what the decoder has: the hair's angle
  // about the decoded normal, the vein's point and the centre of rotation as
  // offsets from the decoded position.
  const col = (arr, n, k, f = (x) => x) => Float64Array.from({ length: V }, (_, v) => f(arr[v * n + k], v));
  const P = [0, 1, 2].map((k) => add(col(P0, 3, k)));
  // the normal folded onto the octahedron: (u, v) in [-1, 1]²
  const ou = new Float64Array(V), ov = new Float64Array(V);
  for (let v = 0; v < V; v++) {
    const x = r.normals[v * 3], y = r.normals[v * 3 + 1], z = r.normals[v * 3 + 2];
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z);
    let u = x / l, w = y / l;
    if (z < 0) [u, w] = [(1 - Math.abs(w)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (w >= 0 ? 1 : -1)];
    ou[v] = u;
    ov[v] = w;
  }
  const du = add(ou), dv = add(ov);
  const tang = r.tangent;
  add(
    Float64Array.from({ length: V }, (_, v) => {
      const B = basis(...octNormal(du[v], dv[v]));
      const tx = tang[v * 4], ty = tang[v * 4 + 1], tz = tang[v * 4 + 2];
      return Math.atan2(tx * B[3] + ty * B[4] + tz * B[5], tx * B[0] + ty * B[1] + tz * B[2]);
    }),
  );
  add(col(tang, 4, 3));
  for (let k = 0; k < 4; k++) add(col(r.skinIndex, 4, k));
  for (let k = 1; k < 4; k++) add(col(r.skinWeight, 4, k));
  for (let k = 0; k < 4; k++) add(col(r.mats, 4, k));
  for (let k = 0; k < 2; k++) add(col(r.aoCurv, 2, k));
  const vn = r.vein;
  for (let k = 0; k < 3; k++) add(col(vn, 4, k, (x, v) => (vn[v * 4 + 3] > 0 ? x - P[k][v] : 0)));
  add(col(vn, 4, 3));
  // muscle.x is the group plus 0.999 times the mask (bake.js muscleAttr): the
  // two are stored apart
  const mu = r.muscle;
  add(col(mu, 4, 0, Math.floor));
  add(col(mu, 4, 0, (x) => (x - Math.floor(x)) / 0.999));
  for (let k = 1; k < 4; k++) add(col(mu, 4, k));
  for (let k = 0; k < 3; k++) add(col(r.cor, 3, k, (x, v) => x - P[k][v]));
  for (let k = 0; k < 3; k++) add(col(r.sharp, 3, k));
  if (Q.length !== CH.length) throw new Error('bakefile: channel count');

  // Triangles. A code 0 to 8 says which edge of the previous triangle this
  // one shares and where it lies in this one (e * 3 + k), so only the third
  // vertex is named; 9 names all three. A vertex is named by its place in the
  // FIFO, or as new (FIFO: how many indices it skips beyond the highest seen),
  // or as far (FIFO + 1: its difference from the last one named).
  const codes = new Uint8Array(T), sym = [], fresh = [], far = [];
  const ff = fifo(V);
  let maxSeen = -1, last = 0, prev = null;
  for (let t = 0; t < T; t++) {
    const tri = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    let code = 9;
    if (prev)
      find: for (let e = 0; e < 3; e++)
        for (let k = 0; k < 3; k++)
          if (tri[k] === prev[(e + 1) % 3] && tri[(k + 1) % 3] === prev[e]) {
            code = e * 3 + k;
            break find;
          }
    codes[t] = code;
    for (const x of code < 9 ? [tri[((code % 3) + 2) % 3]] : tri) {
      const i = ff.find(x);
      if (i >= 0) sym.push(i);
      else if (x > maxSeen) (sym.push(FIFO), fresh.push(x - maxSeen - 1));
      else (sym.push(FIFO + 1), far.push(zigzag(x - last)));
      maxSeen = Math.max(maxSeen, x);
      last = x;
    }
    for (const x of tri) ff.push(x);
    prev = tri;
  }
  const fr = varints(fresh), fa = varints(far);

  // The file: the header, the triangle codes, the vertex symbols, the two
  // varint streams, then each channel's residuals as a low byte plane and,
  // over 8 bits, a high one.
  const planes = CH.reduce((n, [bits]) => n + (bits > 8 ? 2 : 1), 0);
  const out = new Uint8Array(HEAD + T + sym.length + fr.length + fa.length + planes * V);
  const dw = new DataView(out.buffer);
  out.set([72, 66, 75, FORMAT]); // "HBK", format
  [V, T, sym.length, fr.length, fa.length].forEach((n, i) => dw.setUint32(4 + i * 4, n, true));
  for (let c = 0; c < CH.length; c++) {
    dw.setFloat64(24 + c * 16, lo[c], true);
    dw.setFloat64(32 + c * 16, step[c], true);
  }
  let o = HEAD;
  for (const part of [codes, sym, fr, fa]) (out.set(part, o), (o += part.length));
  // Each value as its difference from the prediction, modulo the channel's
  // range: the rounded mean of the earlier neighbours, or the vertex before
  // when there are none.
  const { start, nb } = earlier(I, V);
  for (let c = 0; c < CH.length; c++) {
    const M = 2 ** CH[c][0] - 1, q = Q[c], two = M > 255;
    for (let v = 0; v < V; v++) {
      const a = start[v], b = start[v + 1];
      let p = v ? q[v - 1] : 0;
      if (b > a) {
        let sum = 0;
        for (let j = a; j < b; j++) sum += q[nb[j]];
        p = mean(sum, b - a);
      }
      const d = (q[v] - p) & M;
      out[o + v] = d & 255;
      if (two) out[o + V + v] = d >> 8;
    }
    o += two ? 2 * V : V;
  }
  return out;
}

// The uncompressed file to the arrays bakeHorse returns.
export function decodeBake(buf) {
  const u8 = new Uint8Array(buf), dw = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8[0] !== 72 || u8[1] !== 66 || u8[2] !== 75 || u8[3] !== FORMAT) throw new Error('not a baked horse');
  const [V, T, nSym, nFresh, nFar] = [0, 1, 2, 3, 4].map((i) => dw.getUint32(4 + i * 4, true));

  // triangles
  let o = HEAD, s = o + T, f = s + nSym, g = f + nFresh;
  const end = g + nFar;
  const varint = (at) => {
    let z = 0, sh = 0, b;
    do {
      b = u8[at.i++];
      z += (b & 127) * 2 ** sh;
      sh += 7;
    } while (b & 128);
    return z;
  };
  const fr = { i: f }, fa = { i: g };
  const indices = new Uint32Array(T * 3), ff = fifo(V);
  let maxSeen = -1, last = 0;
  const vert = () => {
    const k = u8[s++];
    const x = k < FIFO ? ff.get(k) : k === FIFO ? maxSeen + 1 + varint(fr) : last + unzigzag(varint(fa));
    if (!(x >= 0 && x < V)) throw new Error('baked horse: bad triangles');
    if (x > maxSeen) maxSeen = x;
    return (last = x);
  };
  for (let t = 0, i = 0; t < T; t++, i += 3) {
    const code = u8[o + t];
    if (code < 9) {
      const e = (code / 3) | 0, k = code % 3;
      indices[i + k] = indices[i - 3 + ((e + 1) % 3)];
      indices[i + ((k + 1) % 3)] = indices[i - 3 + e];
      indices[i + ((k + 2) % 3)] = vert();
    } else for (let k = 0; k < 3; k++) indices[i + k] = vert();
    (ff.push(indices[i]), ff.push(indices[i + 1]), ff.push(indices[i + 2]));
  }
  if (s !== f || fr.i !== g || fa.i !== end) throw new Error('baked horse: bad triangles');

  // vertex channels, one vertex at a time: Q holds each vertex's C quantised
  // values together, so a neighbour's are one read away
  const C = CH.length, Q = new Uint16Array(V * C);
  const M = new Uint16Array(C), lo8 = new Uint32Array(C), hi8 = new Int32Array(C);
  o = end;
  for (let c = 0; c < C; c++) {
    M[c] = 2 ** CH[c][0] - 1;
    lo8[c] = o;
    hi8[c] = M[c] > 255 ? o + V : -1;
    o += M[c] > 255 ? 2 * V : V;
  }
  if (o !== u8.length) throw new Error('baked horse: bad length');
  const { start, nb } = earlier(indices, V);
  const sum = new Int32Array(C);
  for (let v = 0, row = 0; v < V; v++, row += C) {
    const a = start[v], b = start[v + 1], n = b - a;
    if (n) {
      sum.fill(0);
      for (let j = a; j < b; j++) for (let c = 0, r = nb[j] * C; c < C; c++) sum[c] += Q[r + c];
      for (let c = 0; c < C; c++) sum[c] = mean(sum[c], n);
    } else for (let c = 0; c < C; c++) sum[c] = v ? Q[row - C + c] : 0;
    for (let c = 0; c < C; c++) {
      const d = u8[lo8[c] + v] + (hi8[c] < 0 ? 0 : u8[hi8[c] + v] << 8);
      Q[row + c] = (sum[c] + d) & M[c];
    }
  }

  // back to the arrays: one vertex at a time, dequantised, with what the
  // encoder took against the position or the normal put back
  const lo = new Float64Array(C), st = new Float64Array(C);
  for (let c = 0; c < C; c++) ((lo[c] = dw.getFloat64(24 + c * 16, true)), (st[c] = dw.getFloat64(32 + c * 16, true)));
  const positions = new Float32Array(V * 3), normals = new Float32Array(V * 3);
  const skinIndex = new Uint16Array(V * 4), skinWeight = new Float32Array(V * 4);
  const tangent = new Float32Array(V * 4), mats = new Float32Array(V * 4), aoCurv = new Float32Array(V * 2);
  const vein = new Float32Array(V * 4), muscle = new Float32Array(V * 4), cor = new Float32Array(V * 3), sharp = new Float32Array(V * 3);
  const x = new Float64Array(C); // one vertex, dequantised
  for (let v = 0, row = 0; v < V; v++, row += C) {
    for (let c = 0; c < C; c++) x[c] = lo[c] + Q[row + c] * st[c];
    const v2 = v * 2, v3 = v * 3, v4 = v * 4;
    const px = x[0], py = x[1], pz = x[2];
    positions[v3] = px;
    positions[v3 + 1] = py;
    positions[v3 + 2] = pz;
    // octNormal and basis, inline
    const u = x[3], w = x[4], z0 = 1 - Math.abs(u) - Math.abs(w), t0 = Math.max(-z0, 0);
    const x0 = u + (u >= 0 ? -t0 : t0), y0 = w + (w >= 0 ? -t0 : t0), l = Math.hypot(x0, y0, z0);
    const nx = x0 / l, ny = y0 / l, nz = z0 / l;
    normals[v3] = nx;
    normals[v3 + 1] = ny;
    normals[v3 + 2] = nz;
    const sg = nz >= 0 ? 1 : -1, ia = -1 / (sg + nz), ib = nx * ny * ia;
    const ang = x[5], ca = Math.cos(ang), sa = Math.sin(ang);
    tangent[v4] = ca * (1 + sg * nx * nx * ia) + sa * ib;
    tangent[v4 + 1] = ca * sg * ib + sa * (sg + ny * ny * ia);
    tangent[v4 + 2] = -ca * sg * nx - sa * ny;
    tangent[v4 + 3] = x[6];
    const w1 = x[11], w2 = x[12], w3 = x[13];
    for (let k = 0; k < 4; k++) {
      skinIndex[v4 + k] = Q[row + 7 + k];
      mats[v4 + k] = x[14 + k];
    }
    skinWeight[v4] = Math.max(0, 1 - w1 - w2 - w3);
    skinWeight[v4 + 1] = w1;
    skinWeight[v4 + 2] = w2;
    skinWeight[v4 + 3] = w3;
    aoCurv[v2] = x[18];
    aoCurv[v2 + 1] = x[19];
    const vr = x[23];
    if (vr > 0) ((vein[v4] = px + x[20]), (vein[v4 + 1] = py + x[21]), (vein[v4 + 2] = pz + x[22]), (vein[v4 + 3] = vr));
    else ((vein[v4] = px), (vein[v4 + 1] = py + 1), (vein[v4 + 2] = pz)); // bake.js: no vein
    muscle[v4] = Q[row + 24] + 0.999 * x[25];
    muscle[v4 + 1] = x[26];
    muscle[v4 + 2] = x[27];
    muscle[v4 + 3] = x[28];
    cor[v3] = px + x[29];
    cor[v3 + 1] = py + x[30];
    cor[v3 + 2] = pz + x[31];
    sharp[v3] = x[32];
    sharp[v3 + 1] = x[33];
    sharp[v3 + 2] = x[34];
  }
  return {
    positions,
    normals,
    indices,
    skinIndex,
    skinWeight,
    tangent,
    mats,
    aoCurv,
    vein,
    muscle,
    cor,
    sharp,
  };
}

// Downloads and decodes a baked file (an absolute URL: the bake worker runs it,
// and a worker resolves relative URLs against its own script); throws if it is
// missing, stale or this browser cannot inflate it.
export async function fetchBake(url, onProgress) {
  if (typeof DecompressionStream === 'undefined') throw new Error('no DecompressionStream');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`baked horse: HTTP ${res.status}`);
  const total = +res.headers.get('content-length') || 0;
  const reader = res.body.getReader(), parts = [];
  for (let got = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.byteLength;
    if (total && onProgress) onProgress(0.9 * Math.min(1, got / total), 'Downloading the horse');
  }
  onProgress && onProgress(0.95, 'Unpacking the horse');
  let blob = new Blob(parts);
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  // gzip, unless the server sent it with Content-Encoding and the browser
  // inflated it
  if (magic[0] === 0x1f && magic[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  return decodeBake(await blob.arrayBuffer());
}

// ---------------------------------------------------------------------------
// What the encoder and the decoder need, in the order encodeBake uses it.
// ---------------------------------------------------------------------------

// Octahedral normal: (u, v) in [-1, 1]² to a unit vector.
function octNormal(u, v) {
  const z = 1 - Math.abs(u) - Math.abs(v);
  const t = Math.max(-z, 0);
  const x = u + (u >= 0 ? -t : t), y = v + (v >= 0 ? -t : t);
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

// A tangent basis that depends only on the normal (Duff et al. 2017).
// encodeBake stores the hair's direction as an angle in it; decodeBake has
// both functions inline.
function basis(nx, ny, nz) {
  const s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
  return [1 + s * nx * nx * a, s * b, -s * nx, b, s + ny * ny * a, -ny];
}

// The triangles' 32-entry FIFO of recent vertices: where each vertex sits in
// it (or -1), so a look-up is one read.
function fifo(V) {
  const at = new Int32Array(FIFO).fill(-1), slot = new Int32Array(V).fill(-1);
  let head = 0;
  return {
    // how many entries ago x went in (0 = newest), or -1
    find: (x) => (slot[x] < 0 ? -1 : (head - 1 - slot[x] + 2 * FIFO) % FIFO),
    get: (i) => at[(head - 1 - i + 2 * FIFO) % FIFO],
    push(x) {
      if (slot[x] >= 0) return;
      if (at[head] >= 0) slot[at[head]] = -1;
      at[head] = x;
      slot[x] = head;
      head = (head + 1) % FIFO;
    },
  };
}

// Unsigned integers as bytes: seven bits to a byte, the low bits first, and
// the top bit set when another byte follows.
function varints(vals) {
  const o = [];
  for (let z of vals) {
    while (z >= 128) {
      o.push((z & 127) | 128);
      z >>>= 7;
    }
    o.push(z);
  }
  return Uint8Array.from(o);
}

// Each vertex's neighbours with a lower index, from the triangles' edges: a
// vertex v's are nb[start[v]] to nb[start[v + 1] - 1]. Each edge is taken in
// the one direction a triangle walks it from the higher index, so an inner edge
// counts once (both directions compress the same and decode twice as slowly).
function earlier(I, V) {
  const start = new Uint32Array(V + 1);
  for (let t = 0; t < I.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = I[t + e], b = I[t + ((e + 1) % 3)];
      if (a > b) start[a + 1]++;
    }
  for (let v = 0; v < V; v++) start[v + 1] += start[v];
  const fill = start.slice(0, V), nb = new Uint32Array(start[V]);
  for (let t = 0; t < I.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const a = I[t + e], b = I[t + ((e + 1) % 3)];
      if (a > b) nb[fill[a]++] = b;
    }
  return { start, nb };
}
