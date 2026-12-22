// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Synthesised hoofbeats: a short band-passed noise "clop", a knock low enough
// to sound solid yet high enough for laptop speakers, and a low thump, varied
// per footfall and panned towards the hoof's side of the screen. Starts muted
// (browsers require a user gesture). The volume (0-100 %) is remembered in
// localStorage; a limiter keeps 100 % from clipping when footfalls overlap.

const KEY = 'horse-volume';

export class Hoofbeats {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.slow = 1; // slow-motion factor: hoofbeats drop in pitch and ring longer
    let v = 70;
    try {
      v = +(localStorage.getItem(KEY) ?? v);
    } catch {}
    this.volume = Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 70;
  }

  // slider to gain on a square law, so the slider feels even by ear: 70 % is
  // about 6 dB above the old fixed level, 100 % about 9 dB
  gain() {
    return 2 * (this.volume / 100) ** 2;
  }

  setVolume(v) {
    this.volume = v;
    try {
      localStorage.setItem(KEY, String(v));
    } catch {}
    if (this.ctx) this.master.gain.setTargetAtTime(this.gain(), this.ctx.currentTime, 0.02);
  }

  enable(on) {
    this.enabled = on;
    if (on && !this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      const len = ctx.sampleRate * 0.25;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      this.master = ctx.createGain();
      this.master.gain.value = this.gain();
      // a limiter: fast enough for the clop's 4 ms attack, released between footfalls
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -9;
      lim.knee.value = 6;
      lim.ratio.value = 12;
      lim.attack.value = 0.001;
      lim.release.value = 0.1;
      this.master.connect(lim).connect(ctx.destination);
    }
    if (on && this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  // a sine that drops from f0 to f1 and dies away by `end` s
  tone(t, k, f0, f1, peak, end, out) {
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(f0 / k, t);
    o.frequency.exponentialRampToValueAtTime(f1 / k, t + 0.75 * end * k);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005 * k);
    g.gain.exponentialRampToValueAtTime(0.0001, t + end * k);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + (end + 0.04) * k);
  }

  // pan: -1 (left of the screen) to 1 (right)
  play(speed, fore, pan = 0) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = Math.min(1, 0.4 + speed / 14);
    const k = Math.sqrt(Math.max(1, this.slow));
    let out = this.master;
    if (ctx.createStereoPanner) {
      out = ctx.createStereoPanner();
      out.pan.value = pan;
      out.connect(this.master);
    }
    // click / clop
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = (0.8 + Math.random() * 0.4) / k;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = ((fore ? 900 : 750) + Math.random() * 300) / k;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * vol, t + 0.004 * k);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12 * k);
    src.connect(bp).connect(g).connect(out);
    src.start(t);
    src.stop(t + 0.2 * k);
    // knock, then the body thump
    this.tone(t, k, 190 + Math.random() * 40, 110, 0.3 * vol, 0.09, out);
    this.tone(t, k, 95 + Math.random() * 20, 45, 0.6 * vol, 0.16, out);
  }
}
