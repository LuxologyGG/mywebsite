/*
 * writing/flight.js: how a paper plane flies, and the land it flies over.
 * No DOM here: the game (plane.js) draws it, and the numbers can be tuned
 * from a script.
 *
 * The plane is a glider in 2D, in metres and seconds. Lift and drag come off
 * the angle between its nose and the air going past (the angle of attack);
 * past about 15 degrees the lift falls away (a stall) and the nose drops into
 * a dive, picks up speed, and climbs again (the phugoid every thrown paper
 * plane does). The nose weathervanes towards its path plus a trim, which is
 * what the player holds: up for more angle, down for less. Thrown hard and
 * steep, or pulled up at speed, it loops. Wind is the air moving: a gust adds
 * to the airspeed, so a tailwind with an updraft lifts it and carries it on.
 *
 * Constants were tuned with a sweep (scratch scripts, not shipped): a default
 * throw glides a few hundred metres, a weak toss half that, a hard steep throw
 * loops, and gusts are worth chasing.
 */

export const PHYS = {
  G: 19,        // gravity, m/s²
  K: 0.046,     // ½ρS/m: how hard the air pushes per (m/s)²
  CLA: 4.6,     // lift per radian of angle of attack
  AS: 0.27,     // the stall angle
  CD0: 0.045,   // drag with no lift
  KI: 0.06,     // drag for making lift
  KM: 0.11,     // how stiffly the nose follows the path
  ZETA: 0.5,    // and how damped it is
  TRIM0: 0.16,  // hands off: about the best glide
  TRIM_UP: 0.31,
  TRIM_DN: 0.03,
};

export const THROW = { vMin: 16, vMax: 45, y: 26, angMin: -0.42, angMax: 1.45, ang0: 0.24, power0: 0.6 };
export const STAR_BONUS = 15;
export const LOOP_BONUS = 40;
const PUSH = 1.15; // a gust also shoves the plane along directly, per m/s of wind

const TAU = Math.PI * 2;
export const wrap = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU; return a; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* a small seeded generator (mulberry32) */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cl(a) {
  const m = a < 0 ? -a : a, s = a < 0 ? -1 : 1;
  if (m <= PHYS.AS) return PHYS.CLA * a;
  if (m <= PHYS.AS + 0.25) return s * (PHYS.CLA * PHYS.AS - (m - PHYS.AS) * 3.2);
  return 0.75 * Math.sin(2 * a); // a flat plate, way past the stall (or flying backwards)
}
function cd(a, c) {
  const m = a < 0 ? -a : a;
  const over = m > PHYS.AS ? m - PHYS.AS : 0;
  return PHYS.CD0 + PHYS.KI * c * c + 1.1 * over * over + 0.15 * over;
}

export function makePlane(x = 0, y = THROW.y) {
  return { x, y, vx: 0, vy: 0, th: 0, w: 0, spin: 0, a: 0, V: 0, trim: PHYS.TRIM0 };
}

/* Throw from (x, y): power 0..1, angle in radians (up is positive). */
export function launch(p, power, ang) {
  const v = THROW.vMin + (THROW.vMax - THROW.vMin) * Math.pow(clamp(power, 0, 1), 0.9);
  p.vx = Math.cos(ang) * v; p.vy = Math.sin(ang) * v;
  p.th = ang; p.w = 0; p.spin = 0; p.trim = PHYS.TRIM0;
  return v;
}

/* One step of dt seconds. trim: the nose the player asks for. wind: [wx, wy] in m/s. */
export function stepPlane(p, dt, trim, wind) {
  // the trim moves at a hand's pace, not instantly
  const dT = trim - p.trim, rate = 1.6 * dt;
  p.trim += dT > rate ? rate : dT < -rate ? -rate : dT;
  const vax = p.vx - (wind ? wind[0] : 0), vay = p.vy - (wind ? wind[1] : 0);
  const V = Math.hypot(vax, vay) || 1e-6;
  const gam = Math.atan2(vay, vax);
  const a = wrap(p.th - gam);
  const c = cl(a), d = cd(a, c);
  let ax = PHYS.K * V * (-c * vay - d * vax);
  let ay = PHYS.K * V * (c * vax - d * vay) - PHYS.G;
  if (wind) { ax += wind[0] * PUSH; ay += wind[1] * PUSH; }
  // the nose follows the path plus the trim; the damping acts on how fast the angle of attack changes
  const wn = Math.sqrt(PHYS.KM) * (V > 7 ? V : 7);
  const gd = (vax * ay - vay * ax) / (V * V);
  const wd = -wn * wn * Math.sin(wrap(p.th - gam - p.trim)) - 2 * PHYS.ZETA * wn * (p.w - gd);
  p.vx += ax * dt; p.vy += ay * dt;
  p.w += wd * dt;
  p.th = wrap(p.th + p.w * dt);
  p.spin += p.w * dt;
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.a = a; p.V = V;
  return a > PHYS.AS || a < -PHYS.AS;
}

/* Where a throw goes for the next `secs` seconds, no wind: points every `every` seconds, until the ground. */
export function predict(x, y, power, ang, world, { secs = 1.5, every = 0.07, out = [] } = {}) {
  const p = makePlane(x, y);
  launch(p, power, ang);
  out.length = 0;
  const dt = 1 / 120;
  let t = 0, next = every;
  while (t < secs) {
    stepPlane(p, dt, PHYS.TRIM0, null);
    t += dt;
    if (p.y <= world.ground(p.x)) break;
    if (t >= next) { out.push(p.x, p.y); next += every; }
  }
  return out;
}

/* ── the land: hills of words, the stack of books it is thrown from, gusts, stars, the marks of the essays ── */

export function makeWorld(seed, { words = [], marks = [] } = {}) {
  const r = rng(seed);
  const ph = [r() * TAU, r() * TAU, r() * TAU, r() * TAU];
  // a few big hills you have to clear, placed once
  const hills = [];
  for (let x = 250 + r() * 60; x < 6000; x += 190 + r() * 170) hills.push({ x, h: 5 + r() * 7, w: 13 + r() * 12 });
  const base = (x) => 6 + 2.8 * Math.sin(x / 41 + ph[0]) + 1.8 * Math.sin(x / 17.5 + ph[1]) + 0.8 * Math.sin(x / 7.1 + ph[2]) + 1.3 * Math.sin(x / 97 + ph[3]);
  function ground(x) {
    let h = base(x);
    for (let i = 0; i < hills.length; i++) {
      const hl = hills[i], d = (x - hl.x) / hl.w;
      if (d > -3 && d < 3) h += hl.h * Math.exp(-d * d);
      else if (hl.x > x + 60) break;
    }
    // the ground under the stack of books is level
    if (x > -40 && x < 26) { const k = x < -14 ? 1 : x > 10 ? 1 - (x - 10) / 16 : 1; h = h * (1 - k) + 5 * k; }
    return h < 1.5 ? 1.5 : h;
  }

  // the text the ground is written in: the titles' words, shuffled into lines
  const pool = words.length ? words : ['writing', 'suffering', 'forever', 'minds', 'natural', 'argument'];
  const strata = [];
  for (let k = 0; k < 6; k++) {
    const list = pool.slice();
    for (let i = list.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [list[i], list[j]] = [list[j], list[i]]; }
    let s = '';
    while (s.length < 360) s += `${list.join(' ')} `;
    strata.push(s);
  }

  const gusts = [], stars = [], signs = [];
  let gEnd = 70, sEnd = 40, mEnd = 95, mi = 0;
  function extend(to) {
    while (gEnd < to) {
      const down = r() < 0.18;
      const hw = 18 + r() * 16, hh = 9 + r() * 8;
      gusts.push({
        x: gEnd + hw, y: 14 + r() * 32, hw, hh, down,
        wx: down ? -1 + r() * 3 : 6 + r() * 6, wy: down ? -(3 + r() * 2.5) : 3.5 + r() * 5,
        seed: (r() * 1e6) | 0,
      });
      gEnd += hw * 2 + 50 + r() * 110;
    }
    while (sEnd < to) {
      const n = r() < 0.4 ? 3 : 1, y0 = 12 + r() * 40, slope = (r() - 0.5) * 0.5;
      for (let k = 0; k < n; k++) stars.push({ x: sEnd + k * 7, y: y0 + k * 7 * slope + (k === 1 && n === 3 ? 2.5 : 0), got: false, ph: r() * TAU });
      sEnd += 26 + r() * 46 + n * 7;
    }
    while (mEnd < to && marks.length) {
      signs.push({ x: mEnd, mark: marks[mi % marks.length] });
      mi++;
      mEnd += 120 + r() * 70;
    }
  }
  extend(900);

  /* the air at (x, y): the sum of the gusts, each fading out towards its edges */
  const wind = [0, 0];
  function windAt(x, y) {
    wind[0] = 0; wind[1] = 0;
    for (let i = 0; i < gusts.length; i++) {
      const g = gusts[i], dx = (x - g.x) / g.hw;
      if (dx < -1 || dx > 1) { if (g.x - g.hw > x) break; continue; }
      const dy = (y - g.y) / g.hh;
      if (dy < -1 || dy > 1) continue;
      const fx = Math.cos(dx * Math.PI / 2), fy = Math.cos(dy * Math.PI / 2);
      const f = fx * fx * fy * fy;
      wind[0] += g.wx * f; wind[1] += g.wy * f;
    }
    return wind;
  }

  return { seed, ground, strata, gusts, stars, signs, windAt, extend, get reach() { return Math.min(gEnd, sEnd); } };
}
