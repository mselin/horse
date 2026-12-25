// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Screenshot baselines for the smoke test: a frame shrunk, two frames
// compared, and the PNG files they are kept in read and written.
//
// What it is for. tests/smoke.mjs compares the frames the page renders with
// the ones in tests/baselines/. The arithmetic of that is here.
// tools/baselines-from-log.mjs uses the PNG reader too, to check a file before
// it writes it.
//
// How it is run. It is imported by name and does nothing by itself.
//
// The idea. The frames are compared shrunk, so film grain and a flicking ear
// average out while a change of colour, light or shape does not.
//
// What it leaves out. A dependency: PNG is read and written with Node's zlib
// alone, and only the kind Chromium writes its screenshots in (8-bit RGB or
// RGBA, not interlaced). The limits a frame has to keep are in the smoke test.
//
// How it is laid out. The shrink and the compare first, then the PNG reader
// and writer.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

// An image here is { width, height, data }, with data RGB, 3 bytes a pixel.

// The mean of each n × n block. A partial block at the edge is dropped.
export function shrink({ width, height, data }, n) {
  const w = Math.floor(width / n),
    h = Math.floor(height / n);
  const out = new Uint8Array(w * h * 3);
  for (let Y = 0; Y < h; Y++)
    for (let X = 0; X < w; X++)
      for (let k = 0; k < 3; k++) {
        let s = 0;
        for (let y = Y * n; y < (Y + 1) * n; y++) for (let x = X * n; x < (X + 1) * n; x++) s += data[(y * width + x) * 3 + k];
        out[(Y * w + X) * 3 + k] = Math.round(s / (n * n));
      }
  return { width: w, height: h, data: out };
}

// Returns mean: the mean difference over every channel (0–255); over[j]: the
// share of cells where a channel differs by more than levels[j]; max: the
// largest difference; diff: an image of the difference, × 4. Two frames of
// different sizes are not compared: the result is then { size } alone, a
// sentence that names both sizes.
export function compare(expected, actual, levels) {
  if (expected.width !== actual.width || expected.height !== actual.height)
    return { size: `${actual.width}×${actual.height}, the baseline is ${expected.width}×${expected.height}` };
  const n = expected.width * expected.height;
  const diff = new Uint8Array(n * 3);
  const over = levels.map(() => 0);
  let sum = 0,
    max = 0;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(expected.data[i * 3 + k] - actual.data[i * 3 + k]);
      sum += d;
      m = Math.max(m, d);
      diff[i * 3 + k] = Math.min(255, d * 4);
    }
    levels.forEach((l, j) => {
      if (m > l) over[j]++;
    });
    max = Math.max(max, m);
  }
  return { mean: sum / (n * 3), over: over.map((o) => o / n), max, diff: { width: expected.width, height: expected.height, data: diff } };
}

// The PNG reader and writer, enough for a screenshot and no more.
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Returns { width, height, data } with data RGB, 3 bytes a pixel (alpha dropped).
export function decodePng(buf) {
  if (!SIGNATURE.equals(buf.subarray(0, 8))) throw new Error('not a PNG file');
  let width = 0,
    height = 0,
    channels = 0;
  const idat = [];
  for (let o = 8; o + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    const body = buf.subarray(o + 8, o + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, , , interlace] = body.subarray(8, 13);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace)
        throw new Error(`PNG with bit depth ${depth}, colour type ${colour}, interlace ${interlace}: not supported`);
      channels = colour === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    o += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const data = new Uint8Array(width * height * 3);
  let prev = new Uint8Array(stride),
    row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1),
      filter = raw[at];
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0,
        b = prev[i],
        c = i >= channels ? prev[i - channels] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c),
          pb = Math.abs(a - c),
          pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error(`PNG row filter ${filter}: not valid`);
      row[i] = (raw[at + 1 + i] + p) & 255;
    }
    for (let x = 0; x < width; x++) for (let k = 0; k < 3; k++) data[(y * width + x) * 3 + k] = row[x * channels + k];
    [prev, row] = [row, prev];
  }
  return { width, height, data };
}

// Writes 8-bit RGB, every row with the Sub filter.
export function encodePng({ width, height, data }) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 1;
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = (data[y * stride + i] - (i >= 3 ? data[y * stride + i - 3] : 0)) & 255;
  }
  const chunk = (type, body) => {
    const b = Buffer.alloc(12 + body.length);
    b.writeUInt32BE(body.length, 0);
    b.write(type, 4, 'latin1');
    body.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)), 8 + body.length);
    return b;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bits per channel
  header[9] = 2; // RGB
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
