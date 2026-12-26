// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Adaptive resolution: the render resolution follows the frame rate.
//
// What it is for. When frames are slow, the render resolution steps down by a
// tenth of the quality level's pixel ratio, to no less than 60 % of it; when
// frames keep up with a 60 Hz screen it steps back up. A weak graphics card
// then draws fewer pixels instead of fewer frames. It is render P4 in
// docs/research/render-perf.md, which has the proposal, how this differs from
// it and what a run in software WebGL showed.
//
// How it is run. src/main.js makes one AdaptiveRes and hands it `apply`, a
// function that sets the renderer's and the composer's pixel ratio. It calls
// update() once a frame with the real time since the last frame, and the
// panel's checkbox calls setOn(). main.js leaves it switched off on the pages
// with fixed frames (?still, ?capture, ?sim, ?freeze) and with ?adaptive=0.
// tools/adaptive-check.mjs runs the same class against simulated devices:
//
//   npm run test:adaptive
//
// The idea. It judges the mean rate over 2 s of 0.25 s windows, and after each
// change waits for the resize hitch to pass.
//
// A lower resolution only helps when the graphics card is the limit. When the
// rate is capped (a phone's power saving holds it at 30 per second) or the main
// thread is the limit, a step down gains nothing: so a step down that does not
// raise the rate by 5 % is undone and adapting stops. A step up that proves too
// slow is undone too; the second time, adapting stops at the lower level.
//
// What it leaves out. It never goes above the quality level's pixel ratio. It
// does not ask for the screen's refresh rate: the two rates it compares with
// are fixed. It changes the resolution and nothing else: the quality level,
// the grass and the hair stay as they are. It touches neither the renderer nor
// the page, only `apply`, which is why the check can run it under Node.

// The 0.25 s windows and the steps of a tenth are those of the proposal (P4 in
// docs/research/render-perf.md), which models them on drei's
// PerformanceMonitor. The floor of 0.6 is the proposal's too.
export class AdaptiveRes {
  constructor(apply, { min = 0.6, down = 45, up = 57 } = {}) {
    this.apply = apply; // (scale of the quality level's pixel ratio) => void
    this.min = min; // the lowest scale it steps down to
    this.down = down; // mean frames per second below which it steps down
    this.up = up; // and at or above which it steps up
    this.scale = 1; // the share of the quality level's pixel ratio in use
    this.on = true;
    this.stopped = false; // it has given up adapting, until setOn()
    this.fps = []; // mean rate of each 0.25 s window, newest last
    this.t = this.n = 0; // the open window: its seconds and its frames
    this.wait = 3; // s: start-up and shader compiles
    this.before = 0; // the rate before the last step down, to see that it helped
    this.lastUp = false; // the last step was a step up
    this.upsUndone = 0; // steps up that proved too slow and were taken back
  }

  // Called once a frame. dt: the real time since the last frame, in s, not
  // clamped: a frame of over 2 s is how it knows that the tab was hidden.
  update(dt) {
    if (!this.on || this.stopped) return;
    if (dt > 2) return this.reset(1); // back from a hidden tab: start over
    if ((this.wait -= dt) > 0) return;
    // A window closes after 0.25 s, and not before its second frame. Below
    // eight frames a second a window is therefore two frames long, and the
    // eight windows span more than 2 s.
    this.t += dt;
    if (++this.n < 2 || this.t < 0.25) return;
    this.fps.push(this.n / this.t);
    this.t = this.n = 0;
    // Eight windows are judged together. The oldest then goes, so every new
    // window brings a new verdict until a step empties the list.
    if (this.fps.length < 8) return;
    const mean = (w) => w.reduce((a, b) => a + b) / w.length;
    const fps = mean(this.fps);
    const recent = mean(this.fps.slice(-4)); // the newest second, after any change of load
    this.fps.shift();
    // The first verdict after a step down says whether it helped. If the rate
    // did not rise by 5 %, the card is not the limit: undo it and stop.
    if (this.before) {
      const helped = fps > this.before * 1.05;
      this.before = 0;
      if (!helped) return this.step(0.1, true);
    }
    // Too slow: step down, and remember the rate to compare with. If the step
    // before was a step up, that one is undone here, and the second such undo
    // stops the adapting. Fast enough: step up.
    if (fps < this.down && this.scale > this.min + 1e-6) {
      if (this.lastUp && ++this.upsUndone >= 2) return this.step(-0.1, true);
      this.step(-0.1);
      this.before = recent;
    } else if (fps >= this.up && this.scale < 1 - 1e-6) this.step(0.1);
  }

  // One step of the scale, by d. The scale is rounded so that it stays an
  // exact number of tenths. The 0.75 s of waiting lets the resize hitch pass:
  // the frame in which the render targets are made anew is a slow one.
  step(d, stop = false) {
    this.scale = Math.round((this.scale + d) * 10) / 10;
    this.lastUp = d > 0;
    this.stopped = stop;
    this.apply(this.scale);
    this.reset(0.75);
  }

  // Starts the measuring over after `wait` seconds: the windows gathered so
  // far describe the frames before the change.
  reset(wait) {
    this.fps.length = this.t = this.n = 0;
    this.wait = wait;
    this.before = 0;
  }

  // The panel's checkbox. Switched off: back to the full pixel ratio.
  // Switched on, it adapts afresh: a stop does not outlive the switch.
  setOn(on) {
    this.on = on;
    this.stopped = false;
    this.upsUndone = 0;
    if (!on && this.scale !== 1) {
      this.scale = 1;
      this.apply(1);
    }
    this.reset(1);
  }
}
