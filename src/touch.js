// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// On-screen controls for touch screens. The markup is in index.html (#touch);
// the buttons run the same actions as the keys, and the steer buttons count
// as held for as long as a finger stays on them, like A and D.

export class TouchControls {
  // act(name): runs one of main.js's actions ('faster', 'halt', 'camera', …)
  constructor(root, act) {
    this.root = root;
    this.held = new Map(); // pointerId -> steer direction (+1 left, -1 right)
    this.labels = {};
    this.shown = false;

    for (const b of root.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));

    for (const b of root.querySelectorAll('[data-hold]')) {
      const dir = +b.dataset.hold;
      b.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        b.setPointerCapture?.(e.pointerId);
        this.held.set(e.pointerId, dir);
        b.classList.add('pressed');
      });
      const release = (e) => {
        if (!this.held.delete(e.pointerId)) return;
        if (![...this.held.values()].includes(dir)) b.classList.remove('pressed');
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
    }
    // a long press must not open the callout or select text
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    const full = root.querySelector('#tcFull');
    if (full && document.fullscreenEnabled) full.hidden = false;
  }

  show() {
    if (this.shown) return;
    this.shown = true;
    this.root.hidden = false;
    document.body.classList.add('touch');
  }

  // +1 steers left, -1 right, 0 straight on
  steer() {
    let s = 0;
    for (const d of new Set(this.held.values())) s += d;
    return s;
  }

  setHidden(hidden) {
    this.root.classList.toggle('ui-hidden', hidden);
    this.label('tcHide', hidden ? 'show' : 'hide');
    if (hidden) {
      this.held.clear(); // the steer buttons disappear under the finger
      for (const b of this.root.querySelectorAll('.pressed')) b.classList.remove('pressed');
    }
  }

  // keep the buttons' captions in step with the state, whatever changed it
  update(state) {
    this.label('tcCamera', state.camera);
    this.label('tcSlow', `${+state.slowmo.toFixed(1)}×`);
    this.label('tcFree', state.free ? 'on' : 'off');
  }

  label(id, text) {
    if (this.labels[id] === text) return;
    this.labels[id] = text;
    const el = this.root.querySelector('#' + id);
    if (el) el.textContent = text;
  }
}
