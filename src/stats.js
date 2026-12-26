// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Performance overlay in the spirit of MangoHud: frame rate, frame times with
// a graph, CPU (JavaScript) and GPU time per frame, the GPU's name, the render
// resolution, draw calls and triangles, GPU resources, JavaScript memory and
// what the scene holds. Hidden until switched on.
//
// How it is run. src/main.js makes one PerfStats with the renderer and a
// function that says what the scene holds. Its frame loop calls begin() as a
// frame starts and end() after the last render call. The F key, the panel's
// checkbox and ?stats switch it on through setVisible().
//
// The idea. The two calls bracket a frame. The frame time is from one begin()
// to the next. The CPU time is from begin() to end(): the page's own work,
// simulation and draw calls alike. The GPU time is a timer query over the
// same span. The counts are the renderer's own (renderer.info), reset once a
// frame here, so that every pass of the frame is counted. The overlay is one
// element (#perf) that this module builds and adds to the page: rows of text,
// rewritten four times a second, and a canvas with the graph, redrawn every
// frame.
//
// GPU time uses the EXT_disjoint_timer_query_webgl2 extension where the
// browser offers it (results arrive a few frames late); the GPU's name uses
// WEBGL_debug_renderer_info. Both fall back to "n/a". JavaScript memory is
// Chromium-only (performance.memory).
//
// What it leaves out. It measures only what the two calls bracket: the time
// the browser spends outside the frame loop shows in the frame time alone.
// While hidden it still keeps the frame times, so that the graph is full when
// it is switched on, but it asks for no GPU timings and draws nothing. Its
// look is in src/style.css (#perf).

import * as THREE from 'three';

// How many frame times are kept: the graph's width in frames, and the span of
// the 1% low and of the least and greatest frame time. 150 frames are 2.5 s at
// 60 frames a second, and about 2 px each on the 300 px canvas.
const GRAPH_FRAMES = 150;
const _size = new THREE.Vector2(); // scratch, for the drawing buffer's size

export class PerfStats {
  // getScene(): what the scene holds, asked each time the text is rewritten.
  // It may give quality, browser, vertices, strands, strandsAll, grass and
  // sim; a row whose value is missing is left out.
  constructor(renderer, { getScene = () => ({}) } = {}) {
    this.renderer = renderer;
    this.getScene = getScene;
    this.visible = false;
    this.frameTimes = new Float32Array(GRAPH_FRAMES); // ms, ring buffer
    this.head = 0;
    this.filled = 0;
    this.last = performance.now();
    this.cpuMs = 0;
    this.gpuMs = null; // smoothed; null until the first result arrives
    this.textTimer = 0; // s until the text is rewritten
    this.renderer.info.autoReset = false; // count every pass of the frame

    // GPU timing: at most one query is open at a time (`active`), and those
    // whose results have not arrived wait in `queries`.
    const gl = renderer.getContext();
    this.gl = gl;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.queries = [];
    this.active = null;
    // The GPU's name. Of a name wrapped as "ANGLE (…)" only the inside is
    // shown.
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    this.gpuName = String(this.gpuName || 'n/a').replace(/^ANGLE \((.*)\)$/, '$1');

    // The overlay itself: the rows of text above a graph of 300 × 56 px.
    const el = h('div', null, (this.rows = h('div', 'rows')), (this.canvas = h('canvas')));
    el.id = 'perf';
    el.hidden = true;
    this.canvas.width = 300;
    this.canvas.height = 56;
    document.body.appendChild(el);
    this.el = el;
    this.ctx2d = this.canvas.getContext('2d');
  }

  // The F key, the panel's checkbox and ?stats.
  setVisible(on) {
    this.visible = on;
    this.el.hidden = !on;
  }

  // call at the start of a frame, before any simulation. It notes the time
  // since the last frame began, clears the renderer's counts and, while the
  // overlay shows, opens a GPU timer query unless one is still open.
  begin() {
    const now = performance.now();
    const ft = now - this.last;
    this.last = now;
    this.frameTimes[this.head] = ft;
    this.head = (this.head + 1) % GRAPH_FRAMES;
    this.filled = Math.min(GRAPH_FRAMES, this.filled + 1);
    this.cpuStart = now;
    this.renderer.info.reset();
    if (this.visible && this.timer && !this.active) {
      const q = this.gl.createQuery();
      this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
      this.active = q;
    }
  }

  // call after the frame's last render call. dt: the frame's real time in s,
  // which paces the text.
  end(dt) {
    this.cpuMs = performance.now() - this.cpuStart;
    const gl = this.gl;
    if (this.active) {
      gl.endQuery(this.timer.TIME_ELAPSED_EXT);
      this.queries.push(this.active);
      this.active = null;
    }
    // collect finished GPU timings, oldest first. A result is in ns. One
    // taken while the GPU's timer was disjoint is not to be trusted and is
    // dropped. The rest are smoothed, 15 % of each new one, so that the
    // number can be read.
    while (this.queries.length) {
      const q = this.queries[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT);
      if (!disjoint) this.gpuMs = this.gpuMs == null ? ns / 1e6 : this.gpuMs * 0.85 + (ns / 1e6) * 0.15;
      gl.deleteQuery(q);
      this.queries.shift();
    }
    // The graph moves every frame; text that changed as often could not be
    // read, so it is rewritten every 0.25 s.
    if (!this.visible) return;
    this.drawGraph();
    this.textTimer -= dt;
    if (this.textTimer <= 0) {
      this.textTimer = 0.25;
      this.drawText();
    }
  }

  // The figures of the first two rows. The frame rate and the frame time are
  // the mean of the newest 30 frames, least and greatest are over all the
  // frames kept, and the 1% low is the frame rate of the frame that 1 % of
  // those are slower than: of 150 frames, the second slowest.
  frameStats() {
    const n = this.filled;
    const a = [];
    for (let i = 0; i < n; i++) a.push(this.frameTimes[(this.head - 1 - i + GRAPH_FRAMES) % GRAPH_FRAMES]);
    const recent = a.slice(0, 30);
    const avg = recent.reduce((s, x) => s + x, 0) / Math.max(1, recent.length);
    const sorted = a.slice().sort((x, y) => y - x);
    const low1 = sorted[Math.max(0, Math.floor(sorted.length * 0.01))] || avg; // 1% low (as a frame time)
    return { fps: 1000 / avg, avg, min: Math.min(...a), max: Math.max(...a), low1: 1000 / low1 };
  }

  // The rows, built afresh each time. A row that does not apply is `false` or
  // `undefined` in the list and is filtered out. Times are in ms, memory in
  // MB (2^20 bytes), counts as k and M from a thousand up.
  drawText() {
    const r = this.renderer;
    const info = r.info;
    const s = this.frameStats();
    const sc = this.getScene();
    const size = r.getDrawingBufferSize(_size);
    const mem = performance.memory;
    const fmt = (x, d = 1) => (x == null || !isFinite(x) ? 'n/a' : x.toFixed(d));
    const big = (x) => (x >= 1e6 ? (x / 1e6).toFixed(2) + ' M' : x >= 1e3 ? (x / 1e3).toFixed(1) + ' k' : String(x));
    this.rows.replaceChildren(
      ...[
        row('FPS', fmt(s.fps, s.fps < 10 ? 1 : 0), `1% low ${fmt(s.low1, s.low1 < 10 ? 1 : 0)}`, 'fps'),
        row('Frame time', `${fmt(s.avg)} ms`, `${fmt(s.min)}–${fmt(s.max)}`),
        row('CPU (JS)', `${fmt(this.cpuMs)} ms`),
        row('GPU', this.timer ? `${fmt(this.gpuMs)} ms` : 'n/a'),
        row('GPU name', '', this.gpuName, 'gpu'),
        sc.browser && row('Browser', '', sc.browser, 'gpu'),
        row('Resolution', `${size.x}×${size.y}`, `@${r.getPixelRatio().toFixed(2)}x · ${sc.quality ?? ''}`),
        row('Draw calls', `${info.render.calls}`),
        row('Triangles', big(info.render.triangles)),
        row('Programs', `${info.programs ? info.programs.length : 'n/a'}`, `geo ${info.memory.geometries} · tex ${info.memory.textures}`),
        mem
          ? row('JS heap', `${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB`, `of ${(mem.jsHeapSizeLimit / 1048576).toFixed(0)}`)
          : row('JS heap', 'n/a'),
        sc.vertices != null && row('Horse mesh', `${big(sc.vertices)} verts`),
        sc.strands != null && row('Hair', `${big(sc.strands)} strands`, sc.strandsAll > sc.strands ? `of ${big(sc.strandsAll)}` : undefined),
        sc.grass != null && row('Grass', `${big(sc.grass)} blades`, 'drawn'),
        sc.sim && row('Simulation', sc.sim),
      ].filter(Boolean),
    );
  }

  // The frame times kept, oldest on the left. The height of the canvas is
  // 50 ms: a slower frame is drawn at the top edge.
  drawGraph() {
    const c = this.ctx2d, W = this.canvas.width, H = this.canvas.height;
    c.clearRect(0, 0, W, H);
    // guide lines at 60 and 30 fps
    const scale = (ms) => H - Math.min(H, (ms / 50) * H);
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1;
    for (const ms of [16.7, 33.3]) {
      c.beginPath();
      c.moveTo(0, scale(ms) + 0.5);
      c.lineTo(W, scale(ms) + 0.5);
      c.stroke();
    }
    c.strokeStyle = '#9be37a';
    c.lineWidth = 1.5;
    c.beginPath();
    const n = this.filled;
    for (let i = 0; i < n; i++) {
      const ft = this.frameTimes[(this.head - n + i + GRAPH_FRAMES) % GRAPH_FRAMES];
      const x = (i / (GRAPH_FRAMES - 1)) * W;
      const y = scale(ft);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.font = '10px ui-monospace, monospace';
    c.fillText('60', 2, scale(16.7) - 2);
    c.fillText('30', 2, scale(33.3) - 2);
  }
}

// an element with a class and children; strings become text nodes, never
// markup (the GPU and browser names come from the browser)
function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

// one overlay row: a label and a value, with optional small print after it
function row(label, value, small, cls) {
  const b = small == null ? h('b', null, value) : h('b', null, ...(value === '' ? [] : [value + ' ']), h('small', null, small));
  return h('div', cls ? `row ${cls}` : 'row', h('span', null, label), b);
}
