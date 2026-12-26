// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// On-screen controls for touch screens.
//
// What it is for. A phone or a tablet has no keys, so the page puts buttons
// over the picture: faster, slower and halt, steer left and right, and a row
// of tools (camera, slow motion, freeform, an action, full screen, hide).
//
// How it is run. src/main.js makes one TouchControls with the #touch element
// and a function that runs one of its actions by name. It calls show() on a
// touch screen, with ?touch=1, or at the first touch on a screen that has a
// mouse too, and never with ?touch=0. Each frame it adds steer() to what the
// keys steer, and calls update() so that the captions follow the state.
//
// The idea. The markup is in index.html (#touch); the buttons run the same
// actions as the keys, and the steer buttons count as held for as long as a
// finger stays on them, like A and D. A button says in the markup what it
// does: data-act names the action that a tap runs, data-hold gives the
// direction that a steer button holds. So a button that runs another of the
// actions needs no code here.
//
// What it leaves out. It does not decide when the controls appear: that is
// main.js. It holds no actions and no styles: the actions are main.js's
// ACTIONS, the look is in src/style.css (#touch, and body.touch for what
// moves aside). Dragging to look around and pinching to zoom are the orbit
// controls' work, in main.js. Once shown, the controls stay: show() has no
// opposite, and setHidden() only folds them down to the one button that
// brings them back.

export class TouchControls {
  // root: the #touch element. act(name): runs one of main.js's actions
  // ('faster', 'halt', 'camera', …).
  constructor(root, act) {
    this.root = root;
    this.held = new Map(); // pointerId -> steer direction (+1 left, -1 right)
    this.labels = {}; // caption id -> the text last written to it
    this.shown = false;

    // A tap: the button's action, once.
    for (const b of root.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));

    // A steer button holds for as long as its pointer is down. Each pointer is
    // kept by its id, so two fingers on one button are two holds, and the
    // button stays lit until the last of them lifts. The pointer is captured,
    // so a finger that slides off the button still holds it, and a capture
    // that the browser takes away counts as a release.
    for (const b of root.querySelectorAll('[data-hold]')) {
      const dir = +b.dataset.hold;
      b.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return; // a mouse steers with its main button only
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

    // The full-screen button is hidden in the markup, and shows only where
    // the browser can go full screen.
    const full = root.querySelector('#tcFull');
    if (full && document.fullscreenEnabled) full.hidden = false;
  }

  // Shows the controls. The class on the body lets the style sheet move the
  // HUD and the stats overlay clear of the buttons, and swap the HUD's list
  // of keys for its line on dragging and pinching.
  show() {
    if (this.shown) return;
    this.shown = true;
    this.root.hidden = false;
    document.body.classList.add('touch');
  }

  // +1 steers left, -1 right, 0 straight on. Each direction counts once
  // however many fingers hold it, so left and right together cancel.
  steer() {
    let s = 0;
    for (const d of new Set(this.held.values())) s += d;
    return s;
  }

  // The hide action: everything goes but the button that brings it back
  // (class "keep" in the markup), whose caption turns to "show".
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

  // Writes a caption only when it changes: update() runs every frame, and
  // most frames change nothing.
  label(id, text) {
    if (this.labels[id] === text) return;
    this.labels[id] = text;
    const el = this.root.querySelector('#' + id);
    if (el) el.textContent = text;
  }
}
