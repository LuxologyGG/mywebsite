/*
 * work/rail.js: how the shelf moves. A position in px along the rail and a
 * velocity. Wheel and drag feed it; it coasts with friction (v *= 0.92 per
 * 60 Hz frame), then a spring settles it on a card, a little past and back,
 * so a step lands with a bounce. The card it settles on is chosen from where
 * the coast would come to rest, and a deliberate nudge (a single wheel notch,
 * a short drag) always moves at least one card. Pushing past either end
 * bonks: the shelf gives a little and springs back.
 *
 * Time is in seconds and every rate is frame-rate independent, so a 120 Hz
 * screen moves exactly like a 60 Hz one.
 */

const FRICTION = 0.92; // per 1/60 s
const COAST_PROJECT = FRICTION / (1 - FRICTION) / 60; // distance left to coast = v * this
const WHEEL_GAIN = 0.08 * 60; // px/s added per px of wheel: tracks a trackpad about 1:1
const WHEEL_IDLE = 0.14; // s without wheel events = the gesture ended
const SETTLE_SPEED = 260; // px/s: below this the spring takes over
const W = 12.5, Z = 0.68; // spring: angular frequency, damping ratio (under 1: it overshoots a touch)

export class Rail {
  constructor() {
    this.pos = 0; this.vel = 0;
    this.mode = 'idle'; // idle | drag | free | settle
    this.target = 0;
    this.snaps = [0];
    this.lo = 0; this.hi = 0;
    this.nudge = 40; // px of travel that always counts as "next card"
    this.from = 0; this.fromPos = 0; // where the current gesture started
    this.samples = [];
    this.wheelAt = -1;
  }

  get moving() { return this.mode !== 'idle'; }
  get speed() { return Math.abs(this.vel); }

  setSnaps(snaps, nudge) {
    this.snaps = snaps; this.lo = snaps[0]; this.hi = snaps[snaps.length - 1];
    this.nudge = nudge;
    this.target = Math.min(this.target, snaps.length - 1);
  }

  nearest(x) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.snaps.length; i++) { const d = Math.abs(this.snaps[i] - x); if (d < bd) { bd = d; best = i; } }
    return best;
  }

  /* put it on a card with no motion (first paint, reduced motion) */
  jump(i) {
    this.target = this.clampI(i);
    this.pos = this.snaps[this.target]; this.vel = 0; this.mode = 'idle';
  }

  /* glide to a card (keys, clicks, the ruler) */
  goTo(i) {
    this.target = this.clampI(i);
    this.mode = 'settle';
  }

  clampI(i) { return Math.max(0, Math.min(this.snaps.length - 1, i)); }

  /* there is no card that way: lean into it and spring back */
  bonk(dir) {
    if (this.mode === 'drag') return;
    this.mode = 'settle';
    this.vel += dir * 900;
  }

  begin() { this.from = this.nearest(this.pos); this.fromPos = this.pos; }

  /* ── drag ── */
  grab(x, t) { this.mode = 'drag'; this.vel = 0; this.gx = x; this.gpos = this.pos; this.samples = [[t, this.pos]]; this.begin(); }
  drag(x, t) {
    let p = this.gpos - (x - this.gx);
    // past either end the rail gets heavy
    if (p < this.lo) p = this.lo - rubber(this.lo - p);
    else if (p > this.hi) p = this.hi + rubber(p - this.hi);
    this.pos = p;
    this.samples.push([t, p]);
    while (this.samples.length > 2 && t - this.samples[0][0] > 0.1) this.samples.shift();
  }
  release(t) {
    const s = this.samples;
    let v = 0;
    if (s.length > 1) {
      const [t0, p0] = s[0], [t1, p1] = s[s.length - 1];
      if (t - t1 < 0.08 && t1 - t0 > 0.004) v = (p1 - p0) / (t1 - t0);
    }
    this.vel = Math.max(-6000, Math.min(6000, v));
    this.mode = 'free';
    this.wheelAt = -1;
    this.decide();
  }

  /* ── wheel (either axis) ── */
  wheel(d, t) {
    if (this.mode !== 'free' || this.wheelAt < 0 || t - this.wheelAt > WHEEL_IDLE) this.begin();
    this.mode = 'free';
    this.wheelAt = t;
    // less push past the ends
    const out = (this.pos <= this.lo && d < 0) || (this.pos >= this.hi && d > 0);
    this.vel += d * WHEEL_GAIN * (out ? 0.25 : 1);
  }

  /* where the coast will end, and the card that gets */
  decide() {
    const rest = this.pos + this.vel * COAST_PROJECT;
    let i = this.nearest(rest);
    const travel = rest - this.fromPos;
    if (i === this.from && Math.abs(travel) > this.nudge) i = this.from + Math.sign(travel);
    this.target = this.clampI(i);
    return this.target;
  }

  /* advance by dt seconds; true while still moving */
  step(dt, t) {
    if (this.mode === 'idle' || this.mode === 'drag') return this.mode === 'drag';
    dt = Math.min(dt, 0.05);
    if (this.mode === 'free') {
      const inputDone = this.wheelAt < 0 || t - this.wheelAt > WHEEL_IDLE;
      this.pos += this.vel * dt;
      this.vel *= Math.pow(FRICTION, dt * 60);
      // past the ends the coast dies fast
      if (this.pos < this.lo || this.pos > this.hi) this.vel *= Math.pow(0.7, dt * 60);
      if (inputDone) {
        if (this.wheelAt >= 0) { this.wheelAt = -1; this.decide(); }
        if (Math.abs(this.vel) < SETTLE_SPEED) this.mode = 'settle';
      }
      return true;
    }
    // settle: a slightly underdamped spring onto the target card
    const goal = this.snaps[this.target];
    let left = dt;
    while (left > 0) {
      const h = Math.min(left, 1 / 120);
      const acc = W * W * (goal - this.pos) - 2 * Z * W * this.vel;
      this.vel += acc * h;
      this.pos += this.vel * h;
      left -= h;
    }
    if (Math.abs(goal - this.pos) < 0.35 && Math.abs(this.vel) < 8) { this.pos = goal; this.vel = 0; this.mode = 'idle'; return false; }
    return true;
  }
}

/* resistance past the ends: the further you pull, the less it gives */
function rubber(d) { return 90 * (1 - 1 / (1 + d / 260)); }
