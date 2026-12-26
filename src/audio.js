// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Synthesised hoofbeats: a short band-passed noise "clop", a knock low enough
// to sound solid yet high enough for laptop speakers, and a low thump, varied
// per footfall and panned towards the hoof's side of the screen.
//
// What it is for. The page has no sound files. Each hoof that lands is heard
// as it is seen: louder the faster the horse goes, a little brighter for a
// fore hoof than for a hind one, lower and longer in slow motion.
//
// How it is run. src/main.js makes one Hoofbeats. The locomotion's footfall
// listener calls play() with the horse's speed, whether the hoof is a fore
// one, and where the hoof is across the screen. The panel's Hoofbeats
// checkbox calls enable(), its Volume % slider calls setVolume(), and main.js
// writes the slow-motion factor to `slow` each frame.
//
// The idea. A footfall is three short sounds, each built from Web Audio nodes
// for that footfall alone, at the moment it lands: a burst of noise through a
// band-pass filter, and two sines that fall in pitch. All three go through
// one stereo panner into a master gain, and from there through a limiter to
// the output. Starts muted (browsers require a user gesture): the audio
// context is made at the first enable(), which the checkbox's click allows.
// The volume (0-100 %) is remembered in localStorage; a limiter keeps 100 %
// from clipping when footfalls overlap.
//
// What it leaves out. No recorded samples. Nothing about the ground or the
// distance: a footfall far from the camera is as loud as a near one. It does
// not find the footfalls: the locomotion does. Where the browser has no audio
// context it stays silent, and where it has no stereo panner the hoofbeats
// are not panned.

// The name under which localStorage holds the volume.
const KEY = 'horse-volume';

export class Hoofbeats {
  // Silent until enable(true). The volume is the remembered one, or 70 %
  // where none is stored, storage is blocked or the stored value is no number.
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

  // Slider to gain on a square law, so the slider feels even by ear. 70 % is
  // a gain of 0.98, and 100 % a gain of 2, which is 6 dB more before the
  // limiter. Measured offline over the four gaits, 70 % is 5.7 to 9.1 dB
  // louder than the hoofbeats were without a volume control, and 40 % is
  // about as loud as they were (commit 48e2bab; README.md rounds it to 6-9 dB).
  gain() {
    return 2 * (this.volume / 100) ** 2;
  }

  // The slider. The gain glides to its new value with a time constant of
  // 0.02 s instead of jumping.
  setVolume(v) {
    this.volume = v;
    try {
      localStorage.setItem(KEY, String(v));
    } catch {}
    if (this.ctx) this.master.gain.setTargetAtTime(this.gain(), this.ctx.currentTime, 0.02);
  }

  // The checkbox. The first time it is switched on, this builds what every
  // footfall shares: the audio context, the noise and the way out.
  enable(on) {
    this.enabled = on;
    if (on && !this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      // The clop's noise: 0.25 s of white noise that dies away on a cubic
      // curve. Every clop plays this one buffer, at its own rate.
      const len = ctx.sampleRate * 0.25;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      this.master = ctx.createGain();
      this.master.gain.value = this.gain();
      // a limiter: fast enough for the clop's 4 ms attack, released between
      // footfalls. Threshold and knee are in dB, attack and release in s.
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -9;
      lim.knee.value = 6;
      lim.ratio.value = 12;
      lim.attack.value = 0.001;
      lim.release.value = 0.1;
      this.master.connect(lim).connect(ctx.destination);
    }
    // a suspended context plays nothing
    if (on && this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  // a sine that drops from f0 to f1 (Hz) and dies away by `end` s. The knock
  // and the thump are both this. t: when it starts, on the context's clock;
  // k: the stretch in slow motion, which lowers the pitch and lengthens the
  // envelope alike; peak: the gain at its loudest, 5 ms in at full speed.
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

  // One footfall. speed: the horse's, in m/s; fore: a fore hoof, which clops
  // a little higher than a hind one. pan: -1 (left of the screen) to 1 (right)
  play(speed, fore, pan = 0) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    // Louder with speed: 0.4 at a standstill, full from 8.4 m/s. In slow
    // motion the sounds stretch by the square root of the factor, so 16×
    // slow is two octaves lower and four times as long.
    const vol = Math.min(1, 0.4 + speed / 14);
    const k = Math.sqrt(Math.max(1, this.slow));
    let out = this.master;
    if (ctx.createStereoPanner) {
      out = ctx.createStereoPanner();
      out.pan.value = pan;
      out.connect(this.master);
    }
    // click / clop: the noise, played 0.8 to 1.2 times as fast, through a
    // band-pass centred between 900 and 1200 Hz for a fore hoof and between
    // 750 and 1050 Hz for a hind one. At full speed it peaks 4 ms in and is
    // gone by 0.12 s.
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
    // knock, then the body thump: a sine from 190-230 Hz down to 110 Hz,
    // gone by 0.09 s, which small speakers can play, and one from 95-115 Hz
    // down to 45 Hz, gone by 0.16 s, at twice the gain
    this.tone(t, k, 190 + Math.random() * 40, 110, 0.3 * vol, 0.09, out);
    this.tone(t, k, 95 + Math.random() * 20, 45, 0.6 * vol, 0.16, out);
  }
}
