// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Freeform: the horse left to itself. A small state machine of moods (graze,
// rest, wander, trot, canter laps, sprint, kick, rear) picks what to do next at
// random, weighted by what it was just doing and by an energy level that runs
// down with fast work and comes back while it rests or grazes. Each mood sets
// a gait, steers along a wandering route and now and then asks Locomotion for
// an action (Actions.js): bucks and leaps in the laps, head tosses, shakes,
// an alert look round. The timings and the mix follow the paddock footage
// measured in docs/VIDEO-REFERENCE.md ("Play").
//
// Gaits at random (an option): every lo–hi seconds the horse moves to another
// gait, each of the other four as likely, whatever its energy; standing is one
// of the standing moods. The moods' own lengths and what-follows-what step
// aside, while their routes and actions stay.
//
//   const free = new Freeform(loco);
//   free.setGaitEvery([10, 30]);  // optional; null turns it off
//   each frame: const { gait, steer } = free.update(dt);  // gait 0 stand … 4 gallop

const FAST = new Set(['trot', 'laps', 'sprint', 'kick', 'rear']);

// mood -> [gait, min s, max s]
const MOODS = {
  graze: [0, 18, 45],
  rest: [0, 4, 10],
  wander: [1, 8, 20],
  trot: [2, 6, 14],
  laps: [3, 12, 28],
  sprint: [4, 5, 11],
  kick: [0, 2, 8], // one-offs end when the action has run
  rear: [0, 2, 8],
};

// what tends to follow what (weights; FAST moods are scaled by energy)
const NEXT = {
  graze: { rest: 2.5, wander: 3.5, trot: 1.5, laps: 1, kick: 0.8, rear: 0.5 },
  rest: { graze: 3.5, wander: 3, trot: 1, laps: 1, kick: 1, rear: 0.9 },
  wander: { graze: 3, rest: 1.5, trot: 3, laps: 1.5, kick: 0.7, rear: 0.7 },
  trot: { wander: 3, laps: 3.5, rest: 1, graze: 1, sprint: 1, kick: 0.6 },
  laps: { sprint: 3, trot: 3, wander: 2, laps: 1, rear: 0.8 },
  sprint: { laps: 6, trot: 4 },
  kick: { rest: 3, wander: 3, laps: 2, graze: 2 },
  rear: { laps: 5, rest: 3, wander: 2 },
};

// actions now and then within a mood: [mean seconds between, { action: weight }]
const TRICKS = {
  rest: [5, { alert: 3, shake: 2, toss: 1 }],
  wander: [9, { toss: 2, shake: 1, alert: 1 }],
  trot: [7, { toss: 2, shake: 1 }],
  laps: [4.5, { buck: 6, leap: 2, toss: 2 }],
  sprint: [6, { buck: 1, toss: 1 }],
};
const IN_STRIDE = new Set(['buck', 'leap']);

// gaits at random: the moods of each gait, weighted
const BY_GAIT = [{ graze: 3, rest: 3, kick: 0.8, rear: 0.6 }, { wander: 1 }, { trot: 1 }, { laps: 1 }, { sprint: 1 }];
const ONE_OFF = new Set(['kick', 'rear']);
// standing on after a kick or rear, until the gait's time is up
const STAND_ON = { graze: 1, rest: 1 };

function pick(weights, rand) {
  let sum = 0;
  for (const k in weights) sum += weights[k];
  let r = rand() * sum;
  for (const k in weights) if ((r -= weights[k]) <= 0) return k;
  return Object.keys(weights)[0];
}

export class Freeform {
  // rand: a () => [0, 1) source (seeded in the headless check)
  constructor(loco, rand = Math.random) {
    this.loco = loco;
    this.rand = rand;
    this.energy = 0.6; // 0 tired … 1 fresh
    this.moods = {}; // how often each mood and action came up (headless check)
    this.acts = {};
    this.last = {}; // clock time each mood last began
    this.clock = 0;
    this.every = null; // gaits at random: [lo, hi] s
    this.gaitT = 0; // time in the current gait
    this.gaitDur = Infinity; // and how long it lasts
    this.changes = []; // seconds between gait changes at random (headless check)
    this.reset();
  }

  // Gaits at random every lo–hi seconds, or null for the moods' own pace. The
  // current gait's time starts again.
  setGaitEvery(range) {
    this.every = range ? [Math.min(range[0], range[1]), Math.max(range[0], range[1])] : null;
    this.gaitT = 0;
    this.gaitDur = this.drawGaitDur();
    if (ONE_OFF.has(this.mood)) return;
    if (this.every) this.dur = this.t + this.gaitDur;
    else this.dur = Math.min(this.dur, MOODS[this.mood][2]); // back to the mood's own length
  }

  drawGaitDur() {
    return this.every ? this.every[0] + (this.every[1] - this.every[0]) * this.rand() : Infinity;
  }

  // start afresh from whatever the horse is doing
  reset() {
    this.t = 0;
    this.phase = this.rand() * 100; // the route's noise phase
    this.gait = undefined; // the gait's time starts again too
    this.enter(this.loco.speed > 4 ? 'laps' : this.loco.speed > 1 ? 'wander' : 'rest');
  }

  get name() {
    return this.mood;
  }

  enter(mood) {
    const [gait, lo, hi] = MOODS[mood];
    if (gait !== this.gait) {
      if (this.every && this.gait !== undefined) this.changes.push(this.gaitT);
      this.gaitT = 0;
      this.gaitDur = this.drawGaitDur();
    }
    this.mood = mood;
    this.gait = gait;
    this.t = 0;
    this.dur = lo + (hi - lo) * this.rand();
    // gaits at random: the mood lasts as long as the gait has left
    if (this.every && !ONE_OFF.has(mood)) this.dur = Math.max(1, this.gaitDur - this.gaitT);
    this.started = false; // the mood's own action has been asked for
    this.leapNext = this.prev === 'rear' && mood === 'laps'; // leap out of a rear
    this.prev = mood;
    // laps circle one way; the lead follows the turn
    this.circle = (this.rand() < 0.5 ? -1 : 1) * (0.3 + 0.25 * this.rand());
    this.trickAt = this.nextTrick();
    this.shuffle = 0; // graze: the next few steps
    this.moods[mood] = (this.moods[mood] ?? 0) + 1;
    this.last[mood] = this.clock;
  }

  nextTrick() {
    const tr = TRICKS[this.mood];
    // a first wait, then roughly exponential gaps around the mean
    return tr ? this.t + tr[0] * (0.4 + -Math.log(1 - this.rand() * 0.95)) : Infinity;
  }

  ask(name, opts) {
    const got = this.loco.perform(name, opts);
    if (got) this.acts[got] = (this.acts[got] ?? 0) + 1;
    return got;
  }

  // smooth wandering: two slow sines with a random phase
  noise(amp) {
    const p = this.phase + this.clock;
    return amp * (0.6 * Math.sin(p * 0.21) + 0.4 * Math.sin(p * 0.53 + 1.7));
  }

  nextMood() {
    const w = { ...NEXT[this.mood] };
    for (const k in w) {
      w[k] *= FAST.has(k) ? 0.15 + this.energy : 1.2 - 0.7 * this.energy;
      // what has not come up for a while grows likelier (up to 3× after 4 min)
      w[k] *= 1 + Math.min(2, (this.clock - (this.last[k] ?? 0)) / 120);
    }
    return pick(w, this.rand);
  }

  // gaits at random: another gait once this one's time is up (a kick or rear
  // can end sooner, and the horse stands on)
  nextGait() {
    if (this.gaitT + 0.5 < this.gaitDur) return pick(this.gait === 0 ? STAND_ON : BY_GAIT[this.gait], this.rand);
    let g = Math.floor(this.rand() * 4);
    if (g >= this.gait) g++; // any but the current one
    return pick(BY_GAIT[g], this.rand);
  }

  update(dt) {
    const L = this.loco;
    this.t += dt;
    this.clock += dt;
    this.gaitT += dt;
    const v = L.speed;
    const fast = FAST.has(this.mood);
    // energy: fast work tires, rest and grazing restore
    const drain = this.mood === 'sprint' ? 0.03 : this.mood === 'laps' ? 0.018 : this.mood === 'trot' ? 0.006 : 0;
    this.energy = Math.min(1, Math.max(0, this.energy - drain * dt + (fast ? 0 : 0.012 * dt)));

    let gait = this.gait;
    let steer = 0;
    switch (this.mood) {
      case 'graze': {
        // head down for a while, a few slow steps, head down again
        if (this.shuffle > 0) {
          this.shuffle -= dt;
          gait = 1; // the graze action holds the walk to a shuffle
          steer = this.noise(0.6);
        } else if (this.rand() < dt / 9) this.shuffle = 1 + 1.5 * this.rand();
        if (!L.action && v < 1.4 && this.t < this.dur - 2) this.ask('graze', { dur: Math.max(3, this.dur - this.t) });
        if (this.t > this.dur && L.action === 'graze') L.act.cancel();
        break;
      }
      case 'rest':
        break;
      case 'wander':
        steer = this.noise(0.55);
        break;
      case 'trot':
        steer = this.noise(0.4);
        break;
      case 'laps':
        steer = this.circle + this.noise(0.15);
        break;
      case 'sprint':
        steer = this.noise(0.2);
        break;
      case 'kick':
      case 'rear':
        if (!this.started) {
          if (this.ask(this.mood, this.mood === 'rear' ? { hold: 0.4 * this.rand() } : {})) this.started = true;
        } else if (!L.action) this.t = Math.max(this.t, this.dur); // done
        break;
    }

    // actions now and then
    const canStride = (L.gaitName === 'canter' || L.gaitName === 'gallop') && v > 3;
    if (this.leapNext && canStride && !L.action) {
      if (this.ask('leap')) this.leapNext = false;
    }
    if (this.t > this.trickAt) {
      const name = pick(TRICKS[this.mood][1], this.rand);
      // bucks and leaps only in the stride; otherwise try again soon
      if (IN_STRIDE.has(name) && !canStride) this.trickAt = this.t + 1;
      else {
        if (!L.action) this.ask(name);
        this.trickAt = this.nextTrick();
      }
    }

    // next mood once the running action is over (a buck finishes in the
    // canter it began in; grazing is faded out above)
    if (this.t > this.dur && !L.action) this.enter(this.every ? this.nextGait() : this.nextMood());

    // no turning on the spot: the horse turns as it walks
    if (gait === 0) steer = 0;
    return { gait, steer: Math.max(-1, Math.min(1, steer)) };
  }
}
