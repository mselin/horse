// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Adaptive resolution (render P4 in docs/research/render-perf.md): when frames
// are slow, the render resolution steps down by a tenth of the quality level's
// pixel ratio, to no less than 60 % of it; when frames keep up with a 60 Hz
// screen it steps back up. It judges the mean rate over 2 s of 0.25 s windows,
// and after each change waits for the resize hitch to pass.
//
// A lower resolution only helps when the graphics card is the limit. When the
// rate is capped (a phone's power saving holds it at 30 per second) or the main
// thread is the limit, a step down gains nothing: so a step down that does not
// raise the rate by 5 % is undone and adapting stops. A step up that proves too
// slow is undone too; the second time, adapting stops at the lower level.
export class AdaptiveRes {
  constructor(apply, { min = 0.6, down = 45, up = 57 } = {}) {
    this.apply = apply; // (scale of the quality level's pixel ratio) => void
    this.min = min;
    this.down = down; // mean frames per second below which it steps down
    this.up = up; // and at or above which it steps up
    this.scale = 1;
    this.on = true;
    this.stopped = false;
    this.fps = []; // mean rate of each 0.25 s window, newest last
    this.t = this.n = 0;
    this.wait = 3; // s: start-up and shader compiles
    this.before = 0; // the rate before the last step down, to see that it helped
    this.lastUp = false;
    this.upsUndone = 0;
  }

  // dt: the real time since the last frame, in s, not clamped
  update(dt) {
    if (!this.on || this.stopped) return;
    if (dt > 2) return this.reset(1); // back from a hidden tab: start over
    if ((this.wait -= dt) > 0) return;
    this.t += dt;
    if (++this.n < 2 || this.t < 0.25) return;
    this.fps.push(this.n / this.t);
    this.t = this.n = 0;
    if (this.fps.length < 8) return;
    const mean = (w) => w.reduce((a, b) => a + b) / w.length;
    const fps = mean(this.fps);
    const recent = mean(this.fps.slice(-4)); // the newest second, after any change of load
    this.fps.shift();
    if (this.before) {
      const helped = fps > this.before * 1.05;
      this.before = 0;
      if (!helped) return this.step(0.1, true);
    }
    if (fps < this.down && this.scale > this.min + 1e-6) {
      if (this.lastUp && ++this.upsUndone >= 2) return this.step(-0.1, true);
      this.step(-0.1);
      this.before = recent;
    } else if (fps >= this.up && this.scale < 1 - 1e-6) this.step(0.1);
  }

  step(d, stop = false) {
    this.scale = Math.round((this.scale + d) * 10) / 10;
    this.lastUp = d > 0;
    this.stopped = stop;
    this.apply(this.scale);
    this.reset(0.75);
  }

  reset(wait) {
    this.fps.length = this.t = this.n = 0;
    this.wait = wait;
    this.before = 0;
  }

  // switched off: back to the full pixel ratio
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
