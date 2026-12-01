/*
 * motifs-science.js: the specimens from the lab side of the list.
 *
 * Contract for every motif (see engine.drawSpecimen):
 *   init(s, rnd)          per-instance setup on the state object s
 *   tick(s, dt, t, h)     animate; h is hover (0..1, eased by the field)
 *   bound(s)              half-extent in local units at scale 1
 *   sample(s, x, y, o)    write o.d (signed distance), o.m (material),
 *                         optional o.l (tone 0..1) and o.g (glyph)
 *   stamps(s, emit)       optional text: emit(str, x, y, tone, red, alpha)
 * Local space: x right, y down, one unit = one cell width.
 */

import { M } from './engine.js';
import {
  TAU, clamp, mix, smooth, smin, sdCircle, sdBox, sdRoundBox, sdSeg, sdEllipse, sdRing, sdArc, hash2, len,
} from './sdf.js';

/* ── shared helpers ── */
export function put(o, d, m, l = -1, g = '') {
  if (d < o.d) { o.d = d; o.m = m; o.l = l; o.g = g; }
}
/* Regular n-gon of circumradius r (exact-ish polar form). */
export function sdNgon(x, y, r, n, a0 = 0) {
  const an = Math.PI / n;
  let a = Math.atan2(y, x) - a0;
  a = ((a % (2 * an)) + 2 * an) % (2 * an) - an;
  const l = Math.sqrt(x * x + y * y);
  return l * Math.cos(a) - r * Math.cos(an);
}
/* Convex polygon from flat [x,y,...] in either winding. */
export function sdConvex(x, y, p) {
  let d = 1e9, inside = true;
  const n = p.length / 2;
  let area = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]; }
  const sgn = area > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * j], by = p[2 * j + 1];
    const e = sdSeg(x, y, ax, ay, bx, by);
    if (e < d) d = e;
    const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (cross * sgn < 0) inside = false;
  }
  return inside ? -d : d;
}

/* ── 01 erythrocytes: biconcave discs tumbling, the hematology specimen ── */
export const rbc = {
  id: 'rbc', steer: 'drift',
  init(s, rnd) {
    const n = rnd.int(4, 5);
    s.cells = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd.range(-0.3, 0.3);
      const rr = i === 0 ? 0 : rnd.range(8.5, 11);
      s.cells.push({
        ox: Math.cos(a) * rr, oy: Math.sin(a) * rr * 0.85, r: rnd.range(4.4, 5.4), z: rnd(),
        ph: rnd.range(0, TAU), sp: rnd.range(0.25, 0.55) * rnd.sign(), ax: rnd.range(0, Math.PI), orb: rnd.range(0.03, 0.07),
        c: 1, ca: 1, sa: 0,
      });
    }
    s.cells.sort((a, b) => b.z - a.z); // front first
  },
  tick(s, dt, t, h) {
    for (const c of s.cells) {
      const th = c.ph + t * c.sp * (1 + h * 1.5);
      c.face = Math.abs(Math.cos(th));
      c.c = Math.max(0.3, c.face);
      const a = c.ax + t * 0.07;
      c.ca = Math.cos(a); c.sa = Math.sin(a);
      const orb = t * c.orb;
      c.x = c.ox * Math.cos(orb) - c.oy * Math.sin(orb);
      c.y = c.ox * Math.sin(orb) + c.oy * Math.cos(orb);
      const squeeze = h * 0.24 * Math.sin(t * 7 + c.ph);
      c.sx = 1 + squeeze; c.sy = 1 - squeeze;
      c.x *= 1 - h * 0.3; c.y *= 1 - h * 0.3;
    }
  },
  bound: () => 18,
  sample(s, x, y, o) {
    for (const c of s.cells) {
      const dx = x - c.x, dy = y - c.y;
      const u = (dx * c.ca + dy * c.sa) / c.sx, v = (-dx * c.sa + dy * c.ca) / c.sy;
      const a = c.r, b = c.r * c.c;
      const d = sdEllipse(u, v, a, b);
      if (d < 0.6) {
        // a dark rim separates overlapping discs; the central pallor shows face-on
        if (d > -0.75) return put(o, d, M.RED, 0.32);
        const di = sdEllipse(u, v, a * 0.52, b * 0.52);
        const pall = di < 0 ? smooth(0.2, -1.4, di) * c.face : 0;
        return put(o, d, M.RED, 0.86 - 0.5 * pall);
      }
    }
  },
};

/* ── 02 ECG trace on a monitor: clinical medicine ── */
function pqrst(p) {
  // p in [0,1): one heartbeat
  const g = (mu, sig, amp) => amp * Math.exp(-((p - mu) * (p - mu)) / (2 * sig * sig));
  return g(0.16, 0.025, -0.9) + g(0.36, 0.008, 0.9) + g(0.39, 0.009, -5.6) + g(0.42, 0.009, 1.6) + g(0.66, 0.045, -1.5);
}
export const ecg = {
  id: 'ecg', steer: 'drift',
  init(s) { s.W = 15; s.bpm = 68; s.phase = 0; },
  tick(s, dt, t, h) {
    s.bpm = mix(s.bpm, 68 + h * 64, 0.05);
    s.phase += dt * (s.bpm / 60);
    s.sweep = ((t * 9) % (s.W * 2)) - s.W;
  },
  bound: (s) => s.W + 3,
  sample(s, x, y, o) {
    const W = s.W;
    const panel = sdRoundBox(x, y - 0.5, W + 1.6, 7.2, 1.6);
    if (panel > 0.7) return;
    const period = 9;
    if (Math.abs(x) <= W) {
      const xx = x + s.phase * period;
      const fx = (v) => pqrst((((v / period) % 1) + 1) % 1);
      const f = fx(xx), f2 = fx(xx + 0.2);
      const slope = (f2 - f) / 0.2;
      const d = Math.abs(y - f) / Math.sqrt(1 + slope * slope) - 0.34;
      let age = (s.sweep - x) / (W * 2);
      if (age < 0) age += 1;
      if (d < 0.62 && age < 0.97) {
        if (Math.abs(x - s.sweep) < 0.9) return put(o, d - 0.3, M.GLOW, 1, 'o');
        return put(o, d, M.LINE, 0.98 - 0.62 * age);
      }
    }
    const rim = Math.abs(panel) - 0.22;
    if (rim < 0.4) return put(o, rim, M.LINE, 0.42);
    const gx = Math.abs(((x + 300) % 4.5) - 2.25), gy = Math.abs(((y + 300) % 4.5) - 2.25);
    if (panel < -0.6 && gx < 0.3 && gy < 0.3) put(o, -0.1, M.FAINT, 0.4, '+');
  },
  stamps(s, emit) {
    emit(`${Math.round(s.bpm)} bpm`, s.W - 7, -6, 0.9, false);
    emit('II', -s.W + 0.5, -6, 0.6, false);
    emit('♥', s.W - 8.5, -6, 1, true);
  },
};

/* ── 03 algae microrobot: Chlamydomonas with a drug payload. Swims toward light. ── */
export const algae = {
  id: 'algae', steer: 'swim', phototaxis: true,
  init(s, rnd) { s.beat = rnd.range(0, TAU); s.speed = 1; },
  tick(s, dt, t, h) {
    s.beat += dt * (5.2 + h * 4);
    s.stroke = Math.sin(s.beat); // -1..1
  },
  bound: () => 19,
  sample(s, x, y, o) {
    // body (forward is +x)
    const body = sdEllipse(x, y, 6.2, 4.7);
    if (body < 0.7) {
      const eye = sdCircle(x - 2.2, y + 3.2, 0.95);
      if (eye < 0) return put(o, eye, M.RED, 0.9);
      const pyr = sdCircle(x + 1.2, y - 0.4, 1.3);
      if (pyr < 0) return put(o, pyr, M.WHITE, 0.92);
      // cup-shaped chloroplast at the rear
      const inner = sdEllipse(x - 2.4, y, 4.2, 3.0);
      if (body < 0 && inner > 0 && x < 3.2) return put(o, body, M.MID, 0.38);
      return put(o, body, M.BODY, 0.66);
    }
    // payload sphere tethered behind
    const pay = sdCircle(x + 9.6, y, 2.6);
    if (pay < 0.7) return put(o, pay, M.DARK, 0.22);
    const teth = sdSeg(x, y, -6.0, 0, -7.2, 0) - 0.25;
    if (teth < 0.6) return put(o, teth, M.LINE, 0.6);
    // two flagella, breaststroke
    const st = s.stroke;
    for (const side of [-1, 1]) {
      let px = 5.9, py = side * 0.9;
      let ang = side * (0.25 + 1.05 * (st * 0.5 + 0.5)) ;
      let best = 1e9;
      for (let k = 0; k < 9; k++) {
        const segL = 1.35;
        const nx = px + Math.cos(ang) * segL, ny = py + Math.sin(ang) * segL;
        const d = sdSeg(x, y, px, py, nx, ny);
        if (d < best) best = d;
        px = nx; py = ny;
        ang += side * (0.16 + 0.22 * (0.5 - 0.5 * st));
      }
      if (best - 0.28 < 0.6) return put(o, best - 0.28, M.LINE, 0.8);
    }
  },
};

/* ── 04 neuron: dendrites, soma, myelinated axon, a red action potential ── */
// axon terminals are fixed: [x, y] pairs off the end of the axon (sample() is
// called for every cell, so nothing in it may allocate)
const AXON_END_Y = 1.3 * Math.sin((18.2 + 6) * 0.22);
const TERMINALS = [21.5, AXON_END_Y - 2.6, 22.4, AXON_END_Y + 0.4, 21, AXON_END_Y + 3];
export const neuron = {
  id: 'neuron', steer: 'drift',
  init(s, rnd) {
    s.den = [];
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 0.55 + (i / (n - 1)) * Math.PI * 0.9 + rnd.range(-0.15, 0.15);
      const L = rnd.range(5, 7.5);
      const x0 = -10 + Math.cos(a) * 2.6, y0 = Math.sin(a) * 2.6;
      const x1 = -10 + Math.cos(a) * (2.6 + L), y1 = Math.sin(a) * (2.6 + L);
      s.den.push([x0, y0, x1, y1, 0.75]);
      for (const k of [-1, 1]) {
        const b = a + k * rnd.range(0.35, 0.7), L2 = rnd.range(2.5, 4.5);
        s.den.push([x1, y1, x1 + Math.cos(b) * L2, y1 + Math.sin(b) * L2, 0.38]);
      }
    }
    s.pulses = [0];
    s.rate = 0.55;
    s.next = 0;
  },
  tick(s, dt, t, h) {
    s.rate = 0.55 + h * 2.2;
    s.next -= dt;
    if (s.next <= 0) { s.pulses.push(0); s.next = 1 / s.rate; }
    for (let i = 0; i < s.pulses.length; i++) s.pulses[i] += dt * 14;
    s.pulses = s.pulses.filter((p) => p < 34);
  },
  bound: () => 24,
  axonY: (x) => 1.3 * Math.sin((x + 6) * 0.22),
  sample(s, x, y, o) {
    const sx = x + 10;
    const soma = sdCircle(sx, y, 3.3);
    let d = soma;
    // dendrites reach at most ~14 units from the soma; skip them beyond that
    if (soma < 11) {
      const den = s.den;
      for (let k = 0; k < den.length; k++) { const q = den[k]; d = smin(d, sdSeg(x, y, q[0], q[1], q[2], q[3]) - q[4], 0.9); }
    }
    if (d < 0.7) {
      const nuc = sdCircle(sx - 0.3, y - 0.2, 1.25);
      if (nuc < 0) return put(o, nuc, M.MID, 0.34);
      return put(o, d, M.BODY, 0.7);
    }
    // axon from soma (x=-6.8) to x=18 with myelin sheaths, then terminals
    if (x > -7.2 && x < 18.5) {
      const ay = neuron.axonY(x);
      const dy = Math.abs(y - ay);
      // action potentials: red, travelling down the axon
      const along = x + 7.2;
      const pulses = s.pulses;
      for (let i = 0; i < pulses.length; i++) {
        const k = Math.abs(along - pulses[i]);
        if (k < 1.2 && dy < 1.35) return put(o, dy - 1.2 + k * 0.4, M.RED, 0.95);
      }
      const seg = ((along % 5) + 5) % 5;
      if (seg > 0.7 && along > 1.5 && along < 24) {
        const dm = dy - 0.95;
        if (dm < 0.6) return put(o, dm, M.MID, 0.55);
      }
      const dl = dy - 0.28;
      if (dl < 0.6) return put(o, dl, M.LINE, 0.75);
    }
    // axon terminals
    const tx = 18.2, ty = AXON_END_Y;
    for (let k = 0; k < TERMINALS.length; k += 2) {
      const ex = TERMINALS[k], ey = TERMINALS[k + 1];
      const b = sdCircle(x - ex, y - ey, 0.9);
      if (b < 0.6) return put(o, b, M.WHITE, 0.85);
      const l = sdSeg(x, y, tx, ty, ex, ey) - 0.25;
      if (l < 0.6) return put(o, l, M.LINE, 0.7);
    }
  },
};

/* ── 05 benzene with a curly electron-pushing arrow: organic chemistry ── */
export const benzene = {
  id: 'benzene', steer: 'drift',
  init(s, rnd) { s.flip = 0; s.target = 0; s.arrow = rnd.range(0, 1); s.v = []; for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i * TAU) / 6; s.v.push([Math.cos(a) * 6.4, Math.sin(a) * 6.4]); } },
  tick(s, dt, t, h) {
    s.arrow = (s.arrow + dt * (0.32 + h * 0.6)) % 1.4;
    if (h > 0.5 && !s.flipping) { s.target = 1 - s.target; s.flipping = true; }
    if (h < 0.2) s.flipping = false;
    s.flip = mix(s.flip, s.target, 0.08);
  },
  bound: () => 15,
  sample(s, x, y, o) {
    const v = s.v;
    for (let i = 0; i < 6; i++) {
      const [ax, ay] = v[i], [bx, by] = v[(i + 1) % 6];
      const d = sdSeg(x, y, ax, ay, bx, by) - 0.26;
      if (d < 0.6) return put(o, d, M.LINE, 0.88);
      // inner double bond on alternating edges (resonance flips on hover)
      const on = (i % 2 === 0 ? 1 - s.flip : s.flip);
      if (on > 0.08) {
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        const k = 0.78;
        const ix0 = mx + (ax - mx) * 0.62, iy0 = my + (ay - my) * 0.62;
        const ix1 = mx + (bx - mx) * 0.62, iy1 = my + (by - my) * 0.62;
        const di = sdSeg(x, y, ix0 * k, iy0 * k, ix1 * k, iy1 * k) - 0.24;
        if (di < 0.6) return put(o, di + (1 - on) * 0.5, M.LINE, 0.5 + 0.4 * on);
      }
    }
    // hydroxyl substituent on the top vertex
    const [tx, ty] = v[0];
    const sub = sdSeg(x, y, tx, ty, tx, ty - 3.4) - 0.26;
    if (sub < 0.6) return put(o, sub, M.LINE, 0.88);
    // curly arrow: from the C=C bond out toward the substituent, drawing itself on
    const p = clamp(s.arrow, 0, 1);
    const span = 2.6 * p;
    const ad = sdArc(x - 4.6, y + 4.4, 5.2, -Math.PI * 0.05 - span, span, 0.24);
    if (p > 0.02 && ad < 0.6) return put(o, ad, M.RLINE, 0.9);
    if (p > 0.97) {
      const hx = 4.6 + Math.cos(-Math.PI * 0.05 - span) * 5.2, hy = -4.4 + Math.sin(-Math.PI * 0.05 - span) * 5.2;
      const hd = Math.min(sdSeg(x, y, hx, hy, hx + 1.2, hy - 0.3), sdSeg(x, y, hx, hy, hx + 0.3, hy + 1.2)) - 0.24;
      if (hd < 0.6) return put(o, hd, M.RLINE, 0.9);
    }
  },
  stamps(s, emit) { emit('OH', -1, -9.6, 0.9, false); },
};

/* ── 09 Homa: a supplement stack ── */
export const homa = {
  id: 'homa', steer: 'drift',
  init(s, rnd) {
    s.caps = [];
    for (let i = 0; i < 4; i++) s.caps.push({ y: 5.2 - i * 3.5, a: rnd.range(-0.16, 0.16), x: rnd.range(-1.2, 1.2), dark: i % 2 });
    s.open = 0; s.labels = ['l-theanine', 'creatine', 'magnesium', 'omega-3', 'b12', 'caffeine'];
    s.lab = rnd.int(0, 5);
  },
  tick(s, dt, t, h) {
    s.open = mix(s.open, h, 0.06);
    s.bob = Math.sin(t * 0.9) * 0.5;
    s.t = t;
    if (Math.floor(t / 3.2) !== s.lastSwap) { s.lastSwap = Math.floor(t / 3.2); s.lab = (s.lab + 1) % s.labels.length; }
  },
  bound: () => 15,
  sample(s, x, y, o) {
    const top = s.caps.length - 1;
    for (let i = top; i >= 0; i--) {
      const c = s.caps[i];
      let cx = x - c.x, cy = y - c.y - s.bob * (i / top);
      const ca = Math.cos(c.a), sa = Math.sin(c.a);
      let u = cx * ca + cy * sa, v = -cx * sa + cy * ca;
      if (i === top && s.open > 0.01) {
        // the top capsule opens: halves pull apart
        const half = u < 0 ? -1 : 1;
        u -= half * s.open * 2.2;
        v += s.open * 0.6 * half;
      }
      const d = sdRoundBox(u, v, 6.4, 1.55, 1.55);
      if (d < 0.7) {
        const left = u < 0;
        const seam = Math.abs(u) - 0.18;
        if (seam < 0 && d < 0) return put(o, d, M.DARK, 0.25);
        return put(o, d, left ? M.WHITE : (c.dark ? M.MID : M.BODY), left ? 0.9 : c.dark ? 0.42 : 0.6);
      }
    }
    // granules spilling from the open capsule
    if (s.open > 0.15) {
      const gx = Math.floor(x * 1.2), gy = Math.floor((y + s.t * 3) * 1.1);
      const near = Math.abs(x) < 3 && y > -8 && y < 9;
      if (near && hash2(gx, gy) > 0.9 - s.open * 0.12) return put(o, -0.2, M.DOTS, 0.8, hash2(gx + 3, gy) > 0.5 ? '.' : '·');
    }
  },
  stamps(s, emit) {
    emit(s.labels[s.lab], 8.5, -6.5, 0.75, false, 0.85);
    emit('stack', 8.5, -3.9, 0.45, false, 0.7);
  },
};

/* ── 10 caffeine, ball-and-stick, turning in 3D: nootropics ── */
function caffeineAtoms() {
  const atoms = []; // [x, y, el]
  const hc = [-1.2, 0], R0 = 1.4;
  const hex = [];
  for (let i = 0; i < 6; i++) { const a = (-90 + 60 * i) * Math.PI / 180; hex.push([hc[0] + Math.cos(a) * R0, hc[1] + Math.sin(a) * R0]); }
  // hex: 0 C6 top, 1 C5, 2 C4, 3 N3 bottom, 4 C2, 5 N1
  const [C6, C5, C4, N3, C2, N1] = hex;
  const mid = [(C5[0] + C4[0]) / 2, (C5[1] + C4[1]) / 2];
  const out = [1, 0];
  const N7 = [C5[0] + 1.15, C5[1] - 0.55], N9 = [C4[0] + 1.15, C4[1] + 0.55], C8 = [mid[0] + 2.05, mid[1]];
  void out;
  const push = (p, el) => { atoms.push([p[0], p[1], el]); return atoms.length - 1; };
  const i = {};
  i.C6 = push(C6, 'C'); i.C5 = push(C5, 'C'); i.C4 = push(C4, 'C'); i.N3 = push(N3, 'N'); i.C2 = push(C2, 'C'); i.N1 = push(N1, 'N');
  i.N7 = push(N7, 'N'); i.C8 = push(C8, 'C'); i.N9 = push(N9, 'N');
  i.O6 = push([C6[0], C6[1] - 1.25], 'O');
  i.O2 = push([C2[0] - 1.1, C2[1] + 0.62], 'O');
  i.M1 = push([N1[0] - 1.1, N1[1] - 0.62], 'C');
  i.M3 = push([N3[0], N3[1] + 1.3], 'C');
  i.M7 = push([N7[0] + 0.55, N7[1] - 1.15], 'C');
  const bonds = [
    [i.C6, i.C5, 1], [i.C5, i.C4, 2], [i.C4, i.N3, 1], [i.N3, i.C2, 1], [i.C2, i.N1, 1], [i.N1, i.C6, 1],
    [i.C5, i.N7, 1], [i.N7, i.C8, 1], [i.C8, i.N9, 2], [i.N9, i.C4, 1],
    [i.C6, i.O6, 2], [i.C2, i.O2, 2], [i.N1, i.M1, 1], [i.N3, i.M3, 1], [i.N7, i.M7, 1],
  ];
  // centre it
  let cx = 0, cy = 0;
  for (const a of atoms) { cx += a[0]; cy += a[1]; }
  cx /= atoms.length; cy /= atoms.length;
  for (const a of atoms) { a[0] -= cx; a[1] -= cy; }
  return { atoms, bonds };
}
const CAF = caffeineAtoms();
export const caffeine = {
  id: 'caffeine', steer: 'drift',
  init(s, rnd) { s.ang = rnd.range(0, TAU); s.tilt = rnd.range(-0.4, 0.4); s.P = CAF.atoms.map(() => ({ x: 0, y: 0, z: 0 })); },
  tick(s, dt, t, h) {
    s.ang += dt * (0.3 + h * 1.4);
    s.spin = (s.spin || 0) + dt * (0.12 + h * 0.5);
    const wob = Math.sin(s.ang) * 0.75;
    const ca = Math.cos(wob), sa = Math.sin(wob), ct = Math.cos(s.tilt + Math.cos(s.ang * 0.7) * 0.35), st = Math.sin(s.tilt + Math.cos(s.ang * 0.7) * 0.35);
    const cz = Math.cos(s.spin), sz = Math.sin(s.spin);
    const K = 3.6, vib = h * 0.12;
    CAF.atoms.forEach((a, k) => {
      const x0 = a[0] * K + Math.sin(t * 17 + k) * vib, y0 = a[1] * K + Math.cos(t * 19 + k) * vib, z = 0;
      const x = x0 * cz - y0 * sz, y = x0 * sz + y0 * cz;
      const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
      const y1 = y * ct - z1 * st, z2 = y * st + z1 * ct;
      const p = s.P[k]; p.x = x1; p.y = y1; p.z = z2;
    });
    s.sorted = s.P.map((p, k) => k).sort((a, b) => s.P[b].z - s.P[a].z);
  },
  bound: () => 16,
  sample(s, x, y, o) {
    // nearest atom first (painter's order), then bonds behind
    const order = s.sorted || [];
    for (let q = order.length - 1; q >= 0; q--) {
      const k = order[q];
      const p = s.P[k], el = CAF.atoms[k][2];
      const r = (el === 'O' ? 1.75 : el === 'N' ? 1.65 : 1.5) * (1 + p.z * 0.02);
      const d = sdCircle(x - p.x, y - p.y, r);
      if (d < 0.6) {
        const shade = 0.25 * (p.z / 8);
        if (el === 'O') return put(o, d, M.RED, 0.78 + shade);
        if (el === 'N') return put(o, d, M.WHITE, 0.88 + shade);
        return put(o, d, M.BODY, 0.55 + shade);
      }
    }
    for (const [a, b, n] of CAF.bonds) {
      const A = s.P[a], B = s.P[b];
      if (n === 2) {
        const dx = B.x - A.x, dy = B.y - A.y, L = Math.sqrt(dx * dx + dy * dy) || 1;
        const nx = (-dy / L) * 0.55, ny = (dx / L) * 0.55;
        const d = Math.min(sdSeg(x, y, A.x + nx, A.y + ny, B.x + nx, B.y + ny), sdSeg(x, y, A.x - nx, A.y - ny, B.x - nx, B.y - ny)) - 0.2;
        if (d < 0.6) return put(o, d, M.LINE, 0.7);
      } else {
        const d = sdSeg(x, y, A.x, A.y, B.x, B.y) - 0.24;
        if (d < 0.6) return put(o, d, M.LINE, 0.7);
      }
    }
  },
  stamps(s, emit) { emit('C8H10N4O2', -5, 12.5, 0.55, false, 0.8); },
};

/* ── 30 alpha helix ribbon: protein engineering ── */
export const helix = {
  id: 'helix', steer: 'drift',
  init(s, rnd) { s.ph = rnd.range(0, TAU); },
  tick(s, dt, t, h) { s.ph += dt * (0.9 + h * 2.5); },
  bound: () => 19,
  sample(s, x, y, o) {
    if (Math.abs(x) > 17) return;
    const k = 0.62, ph = x * k + s.ph;
    const cy = 3.6 * Math.sin(ph);
    const front = Math.cos(ph);
    const w = 0.5 + 1.25 * Math.abs(front);
    const slope = 3.6 * k * Math.cos(ph);
    const d = Math.abs(y - cy) / Math.sqrt(1 + slope * slope) - w;
    // side chains poke out at regular residues
    const res = Math.round(x / 1.6) * 1.6;
    const rph = res * k + s.ph;
    const ry = 3.6 * Math.sin(rph);
    const dir = Math.sin(rph * 0.5 + res) > 0 ? 1 : -1;
    const sc = sdSeg(x, y, res, ry, res + 0.4, ry + dir * 3.2) - 0.18;
    const ball = sdCircle(x - res - 0.4, y - ry - dir * 3.6, 0.55);
    if (front > 0 && d < 0.6) return put(o, d, M.WHITE, 0.62 + 0.3 * front);
    if (ball < 0.5 && Math.cos(rph) > -0.2) return put(o, ball, Math.abs(res) % 6.4 < 1.7 ? M.RED : M.BODY, 0.7);
    if (sc < 0.5 && Math.cos(rph) > -0.2) return put(o, sc, M.LINE, 0.55);
    if (d < 0.6) return put(o, d, M.MID, 0.3 + 0.2 * (1 + front));
  },
};

/* ── 31 antibody (IgG), the Y: monoclonals like daratumumab ── */
export const antibody = {
  id: 'antibody', steer: 'drift',
  init(s, rnd) { s.flex = rnd.range(0, TAU); s.adc = rnd() < 0.5; },
  tick(s, dt, t, h) { s.flex += dt * (0.8 + h * 2); s.open = 0.62 + 0.1 * Math.sin(s.flex) + h * 0.12; s.t = t; },
  bound: () => 15,
  sample(s, x, y, o) {
    const hinge = [0, -0.5];
    // Fc stem: two heavy chains
    for (const side of [-1, 1]) {
      const d = sdSeg(x, y, side * 0.8, -0.2, side * 0.8, 9) - 0.75;
      if (d < 0.6) return put(o, d, M.BODY, 0.6 + side * 0.06);
    }
    // Fab arms: heavy chain inner, light chain outer
    for (const side of [-1, 1]) {
      const a = -Math.PI / 2 + side * s.open;
      const ex = Math.cos(a) * 9.5, ey = Math.sin(a) * 9.5 + hinge[1];
      const px = -Math.sin(a) * 1.45 * side, py = Math.cos(a) * 1.45 * side;
      const hvy = sdSeg(x, y, hinge[0], hinge[1], ex, ey) - 0.72;
      const lt = sdSeg(x, y, hinge[0] + Math.cos(a) * 2.5 - px, hinge[1] + Math.sin(a) * 2.5 - py, ex - px, ey - py) - 0.62;
      const tip = sdCircle(x - (ex - px * 0.5 + Math.cos(a) * 0.8), y - (ey - py * 0.5 + Math.sin(a) * 0.8), 1.05);
      if (tip < 0.6) return put(o, tip, M.GLOW, 0.95, '*');
      if (hvy < 0.6) return put(o, hvy, M.BODY, 0.66);
      if (lt < 0.6) return put(o, lt, M.WHITE, 0.86);
    }
    // disulfide bridges at the hinge
    const ds = sdSeg(x, y, -0.8, 0.9, 0.8, 0.9) - 0.16;
    if (ds < 0.5) return put(o, ds, M.LINE, 0.9, '=');
    if (s.adc) {
      // antibody-drug conjugate payload (inotuzumab ozogamicin carries calicheamicin)
      const link = sdSeg(x, y, 0.8, 5.5, 4.2, 6.6) - 0.18;
      if (link < 0.5) return put(o, link, M.LINE, 0.6);
      const pl = sdCircle(x - 5, y - 6.9, 1.3);
      if (pl < 0.6) return put(o, pl, M.RED, 0.82);
    }
  },
};

export const SCIENCE = { rbc, ecg, algae, neuron, benzene, homa, caffeine, helix, antibody };
