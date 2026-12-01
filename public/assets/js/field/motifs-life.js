/*
 * motifs-life.js: specimens from the life side of the list (places, sports,
 * hobbies, the long-run ideas from the essays).
 */

import { M } from './engine.js';
import { TAU, clamp, mix, smooth, smin, sdCircle, sdBox, sdRoundBox, sdSeg, sdEllipse, sdRing, sdTri, hash2, noise2 } from './sdf.js';
import { put, sdConvex } from './motifs-science.js';

/* A stick figure helper: head + body + limbs, all LINE strokes. */
function stick(o, x, y, P, tone = 0.95, w = 0.55) {
  const head = sdCircle(x - P.hx, y - P.hy, 1.25);
  if (head < 0.6) return put(o, head, M.WHITE, tone);
  let d = 1e9;
  for (let i = 0; i + 3 < P.lines.length; i += 4) d = Math.min(d, sdSeg(x, y, P.lines[i], P.lines[i + 1], P.lines[i + 2], P.lines[i + 3]));
  if (d - w < 0.6) put(o, d - w, M.WHITE, tone * 0.92);
}

/* sample() runs for every cell of every frame, so anything that only depends
 * on the specimen's state is worked out once per frame (in tick) and reused. */

/* ── 06 Sisyphus: philosophy and the hedonistic imperative ── */
function sisyphusPose(s) {
  const g = s.pose || (s.pose = { lines: new Float64Array(16) });
  const { ax, ay, bx, by } = s;
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
  const nx = uy, ny = -ux; // normal pointing up-left (away from hill body)
  const r = 4.4;
  const cx = ax + dx * s.p + nx * r, cy = ay + dy * s.p + ny * r;
  // the figure leaning in from downhill
  const fx = cx - ux * (r + 1.2) + nx * 0.2, fy = cy - uy * (r + 1.2);
  const step = Math.sin((s.walk || 0) * 3) * (s.state === 'up' ? 0.9 : 0);
  const hipX = fx - ux * 1.4 - nx * 1.8, hipY = fy - uy * 1.4 - ny * 1.8;
  const shX = fx - ux * 0.2 + nx * 0.9, shY = fy - uy * 0.2 + ny * 0.9;
  const l = g.lines;
  l[0] = hipX; l[1] = hipY; l[2] = shX; l[3] = shY; // spine
  l[4] = shX; l[5] = shY; l[6] = cx - ux * r * 0.92 + nx * 0.6; l[7] = cy - uy * r * 0.92 + ny * 0.6; // arm to the boulder
  l[8] = hipX; l[9] = hipY; l[10] = hipX - ux * (2.2 + step) - nx * 3.1; l[11] = hipY - uy * (2.2 + step) - ny * 3.1;
  l[12] = hipX; l[13] = hipY; l[14] = hipX - ux * (1 - step) - nx * 3.3; l[15] = hipY - uy * (1 - step) - ny * 3.3;
  g.hx = shX + nx * 1.4 - ux * 0.3; g.hy = shY + ny * 1.4 - uy * 0.3;
  g.ux = ux; g.uy = uy; g.nx = nx; g.ny = ny; g.r = r; g.cx = cx; g.cy = cy;
  return g;
}

export const sisyphus = {
  id: 'sisyphus', steer: 'still',
  init(s, rnd) { s.p = rnd.range(0.1, 0.6); s.state = 'up'; s.roll = 0; s.ax = -17; s.ay = 9.5; s.bx = 15; s.by = -6; },
  tick(s, dt, t, h) {
    if (s.state === 'up') {
      s.p += dt * 0.028 * (1 - h * 0.9);
      if (h > 0.6 && !s.slipped) { s.p -= 0.06; s.slipped = true; }
      if (h < 0.2) s.slipped = false;
      if (s.p >= 0.86) s.state = 'down';
    } else {
      s.p -= dt * 0.22;
      if (s.p <= 0.12) { s.p = 0.12; s.state = 'up'; }
    }
    const L = Math.hypot(s.bx - s.ax, s.by - s.ay);
    s.roll = s.p * L / 4.4;
    s.walk = t;
    sisyphusPose(s);
  },
  bound: () => 19,
  sample(s, x, y, o) {
    const { ax, ay, bx, by } = s;
    const g = s.pose || sisyphusPose(s);
    const { nx, ny, r, cx, cy } = g;
    // boulder with rolling craters
    const bd = sdCircle(x - cx, y - cy, r);
    if (bd < 0.6) {
      const a = Math.atan2(y - cy, x - cx) + s.roll;
      const rr = Math.hypot(x - cx, y - cy) / r;
      const crater = noise2(Math.cos(a) * rr * 3 + 5, Math.sin(a) * rr * 3 + 2);
      return put(o, bd, crater > 0.62 ? M.MID : M.BODY, crater > 0.62 ? 0.35 : 0.62);
    }
    stick(o, x, y, g);
    if (o.m) return;
    // slope line and hill body
    const sd = sdSeg(x, y, ax, ay, bx, by) - 0.3;
    if (sd < 0.6) return put(o, sd, M.LINE, 0.8);
    const below = (x - ax) * ny - (y - ay) * nx; // >0 below the slope line
    if (below > 0 && x > ax && x < bx + 2 && y < ay + 3 && hash2(Math.floor(x), Math.floor(y * 1.3)) > 0.72) put(o, -0.1, M.FAINT, 0.3, hash2(Math.floor(x) + 9, Math.floor(y)) > 0.5 ? '.' : ',');
  },
};

/* ── 13 iceberg: policy debate, the Arctic topic. Most of an argument is below the line. ── */
export const iceberg = {
  id: 'iceberg', steer: 'still',
  init(s, rnd) { s.ph = rnd.range(0, TAU); },
  tick(s, dt, t, h) { s.t = t; s.bob = Math.sin(t * 0.7 + s.ph) * 0.5; s.wave = 0.35 + h * 0.6; },
  bound: () => 18,
  sample(s, x, y, o) {
    const wy = s.wave * Math.sin(x * 0.55 + s.t * 1.8) + 0.25 * Math.sin(x * 1.3 - s.t * 2.4);
    const yy = y - s.bob;
    // above water: jagged peaks
    let top = sdTri(x + 2, yy + 3.4, 5.2, 7.2);
    top = Math.min(top, sdTri(x - 3.2, yy + 1.6, 4.6, 4.6));
    top = Math.min(top, sdTri(x + 6.5, yy + 0.4, 3.2, 2.6));
    const below = smin(sdEllipse(x - 0.5, yy - 6.2, 10.5, 6.6), sdTri(x - 4, yy - 9.5, 5, 8), 1.5);
    const water = Math.abs(y - wy) - 0.22;
    if (y < wy) {
      if (top < 0.6) return put(o, top, M.WHITE, 0.92 - smooth(-6, 0, yy) * 0.25);
    } else {
      if (water < 0.55) return put(o, water, M.LINE, 0.7, '~');
      const sub = Math.min(below, top);
      if (sub < 0) {
        const dens = hash2(Math.floor(x * 1.1), Math.floor(y * 1.4));
        if (dens > 0.42 + smooth(0, 14, y) * 0.3) put(o, sub, M.FAINT, 0.5 - smooth(0, 14, y) * 0.25, dens > 0.8 ? ':' : '·');
        return;
      }
    }
    if (water < 0.55 && Math.abs(x) < 17) put(o, water, M.LINE, 0.7, '~');
  },
  stamps(s, emit) {
    emit('claim', 7.5, -5.5 + s.bob, 0.8, false);
    emit('warrant', 9, 4.5 + s.bob, 0.45, false, 0.8);
    emit('evidence', -14, 8.5 + s.bob, 0.4, false, 0.8);
    emit('impact', 3, 12.5 + s.bob, 0.38, false, 0.8);
  },
};

/* ── 14 Poom belt: taekwondo. A 1st Poom belt is half red, half black. ── */
export const belt = {
  id: 'belt', steer: 'drift',
  init(s, rnd) { s.ph = rnd.range(0, TAU); },
  tick(s, dt, t, h) { s.t = t; s.w = 0.6 + h * 1.6; },
  bound: () => 17,
  band(x, y, ax, ay, bx, by, o, w = 1.25) {
    // a band with a red half and a black half along its length
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    const u = ((x - ax) * dx + (y - ay) * dy) / (L * L);
    if (u < 0 || u > 1) return false;
    const side = ((x - ax) * -dy + (y - ay) * dx) / L; // signed offset across the band
    const d = Math.abs(side) - w;
    if (d >= 0.6) return false;
    put(o, d, side < 0 ? M.RED : M.DARK, side < 0 ? 0.62 : 0.24);
    return true;
  },
  sample(s, x, y, o) {
    // knot
    const kx = x, ky = y + 0.5;
    const knot = sdRoundBox(kx * 0.72 + ky * 0.7, -kx * 0.7 + ky * 0.72, 2.3, 2.0, 0.6);
    if (knot < 0.6) {
      const stripe = Math.abs(kx * 0.7 - ky * 0.72) < 0.25;
      return put(o, knot, stripe ? M.MID : M.DARK, stripe ? 0.4 : 0.22);
    }
    // the wrap behind the knot
    if (Math.abs(x) < 15.5 && belt.band(x, y, -15.5, -0.2, 15.5, -0.2, o, 1.3)) return;
    // two tails, swaying
    const sw = Math.sin(s.t * 1.7) * s.w, sw2 = Math.sin(s.t * 1.4 + 1.3) * s.w;
    if (belt.band(x, y, 0.5, 1.2, -3.6 + sw, 11.5, o, 1.2)) return;
    if (belt.band(x, y, 0.3, 1.2, 4.8 + sw2, 10.8, o, 1.2)) return;
  },
  stamps(s, emit) { emit('1st poom', 6.5, 13, 0.7, false, 0.85); },
};

/* ── 15 barbell: lifting. A rep, with the bar whipping on the turn. ── */
// [x offset, half height, material, tone]
const PLATES = [[11.2, 6.3, M.DARK, 0.22], [12.9, 5.2, M.MID, 0.4], [14.4, 3.9, M.BODY, 0.6], [15.7, 2.8, M.WHITE, 0.9]];
export const barbell = {
  id: 'barbell', steer: 'drift',
  init(s, rnd) { s.ph = rnd.range(0, TAU); s.rep = 1; s.set = rnd.int(1, 3); },
  tick(s, dt, t, h) {
    s.ph += dt * (1.1 + h * 1.4);
    const c = Math.sin(s.ph);
    s.lift = -2.6 * (c * 0.5 + 0.5);
    s.bend = 0.7 * Math.cos(s.ph);
    const rep = Math.floor(s.ph / TAU) % 5 + 1;
    s.rep = rep;
    s.extra = h > 0.5 ? 1 : 0;
  },
  bound: () => 21,
  sample(s, x, y, o) {
    const by = s.lift + s.bend * (x / 18) * (x / 18) * 1.6;
    if (Math.abs(x) > 19.5) return;
    const yy = y - by;
    const ax = Math.abs(x);
    // plates from the inside out; the fourth (white) one only goes on when you hover
    for (let k = 0, n = s.extra ? 4 : 3; k < n; k++) {
      const P = PLATES[k];
      const d = sdRoundBox(ax - P[0], yy, 0.72, P[1], 0.35);
      if (d < 0.6) return put(o, d, P[2], P[3]);
    }
    const col = sdRoundBox(ax - 10.1, yy, 0.35, 1.1, 0.2);
    if (col < 0.6) return put(o, col, M.WHITE, 0.85);
    const bar = Math.abs(yy) - 0.36;
    if (bar < 0.6 && ax < 19) return put(o, bar, ax < 8 ? M.LINE : M.BODY, 0.8, ax < 8 && ax > 3 && Math.floor(x) % 2 === 0 ? '=' : '');
  },
  stamps(s, emit) { emit(`set ${s.set} · rep ${s.rep}/5`, -6.5, 9.5 + s.lift * 0.3, 0.6, false); },
};

/* ── 16 watch: biometrics. Heart rate around the clock. ── */
export const watch = {
  id: 'watch', steer: 'drift',
  init(s, rnd) { s.hr = 56 + rnd.int(0, 6); s.beat = 0; s.batt = rnd.range(0.55, 0.9); },
  tick(s, dt, t, h) {
    s.hr = mix(s.hr, 56 + h * 82, 0.02);
    s.beat += dt * (s.hr / 60);
    const ph = s.beat % 1;
    s.pulse = Math.exp(-ph * 9);
    s.t = t;
  },
  bound: () => 13,
  sample(s, x, y, o) {
    // straps
    for (const sy of [-1, 1]) {
      const st = sdRoundBox(x, y - sy * 10.4, 4.3, 3.6, 1.2);
      if (st < 0.6 && Math.abs(y) > 6) {
        const hole = sy > 0 && Math.abs(x) < 0.5 && (Math.abs(y - 11) < 0.4 || Math.abs(y - 12.6) < 0.4);
        return put(o, st, hole ? M.DARK : M.MID, hole ? 0.12 : 0.36);
      }
    }
    const ring = sdRing(x, y, 7.1, 0.75);
    if (ring < 0.6) {
      // body-battery gauge as a lit arc on the bezel
      const a = (Math.atan2(y, x) + Math.PI * 1.5) % TAU;
      if (a / TAU < s.batt) return put(o, ring, M.WHITE, 0.92);
      return put(o, ring, M.BODY, 0.55);
    }
    const face = sdCircle(x, y, 6.35);
    if (face < 0.6) {
      // heart, beating
      const k = 1 + s.pulse * 0.28;
      const hx = (x + 2.6) / k, hy = (y + 0.2) / k;
      const heart = Math.min(sdCircle(hx + 0.62, hy + 0.35, 0.78), sdCircle(hx - 0.62, hy + 0.35, 0.78), sdTri(hx, -hy + 0.55, 1.42, 1.7));
      if (heart < 0.5) return put(o, heart, M.RED, 0.8 + s.pulse * 0.2);
      // a tiny HR trace across the bottom of the face
      if (y > 2.2 && y < 4.4 && Math.abs(x) < 4.5) {
        const v = 3.3 - 0.9 * Math.exp(-(((x - ((s.t * 3) % 9) + 4.5) ** 2) * 4)) * 1.2;
        const d = Math.abs(y - v) - 0.22;
        if (d < 0.5) return put(o, d, M.LINE, 0.8);
      }
      return put(o, face, M.DARK, 0.09);
    }
  },
  stamps(s, emit) {
    emit(String(Math.round(s.hr)), -0.4, -0.3, 1, false);
    emit('bpm', -0.4, 0.9, 0.55, false);
    emit('hrv 71', -3, -3.4, 0.5, false, 0.9);
  },
};

/* ── 17 skier: a mountain, an S-curve carved into it, snow ── */
export const skier = {
  id: 'skier', steer: 'still',
  init(s, rnd) { s.p = rnd.range(0, 1); },
  tick(s, dt, t, h) {
    s.p = (s.p + dt * (0.05 + h * 0.08)) % 1; s.t = t; s.h = h;
    // precompute this frame's skier pose and carved track
    const [sx, sy] = skier.path(s.p), [qx, qy] = skier.path(Math.max(0, s.p - 0.01));
    s.sx = sx; s.sy = sy; s.ang = Math.atan2(sy - qy, sx - qx);
    s.track = [];
    for (let k = 0; k <= 24; k++) s.track.push(skier.path((k / 24) * s.p));
    s.spray = [];
    for (let k = 1; k < 6; k++) s.spray.push(skier.path(Math.max(0, s.p - k * 0.012)));
  },
  bound: () => 19,
  path(p) {
    // S-curve down the face from the summit area to the bottom right
    const y = -7 + p * 15;
    const x = -4 + p * 11 + 3.4 * Math.sin(p * TAU * 1.6);
    return [x, y];
  },
  sample(s, x, y, o) {
    // falling snow everywhere in the bound
    const fx = Math.floor(x * 0.9), fy = Math.floor((y - s.t * 2.2) * 0.8);
    const flake = hash2(fx, fy) > 0.965;
    // skier and spray
    if (!s.track) return;
    const sx = s.sx, sy = s.sy, ang = s.ang;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const lx = (x - sx) * ca + (y - sy) * sa, ly = -(x - sx) * sa + (y - sy) * ca;
    const ski = Math.abs(ly - 0.6) - 0.16 < 0.4 && Math.abs(lx) < 2.2;
    if (ski) return put(o, Math.abs(ly - 0.6) - 0.16, M.LINE, 1, '=');
    const body = Math.min(sdSeg(x, y, sx, sy - 0.2, sx - 0.4, sy - 2.6) - 0.35, sdCircle(x - sx + 0.5, y - sy + 3.4, 0.75));
    if (body < 0.6) return put(o, body, M.RED, 0.85);
    // spray trailing the skier
    for (let k = 1; k < 6; k++) {
      const sp = s.spray[k - 1], tx = sp[0], ty = sp[1];
      if (Math.abs(x - tx) < 3 && Math.abs(y - ty) < 3 && Math.hypot(x - tx, y - ty) < 0.9 + k * 0.25 && hash2(Math.floor(x * 2 + s.t * 9), Math.floor(y * 2)) > 0.5 - s.h * 0.2) return put(o, -0.1, M.DOTS, 0.9 - k * 0.1, '.');
    }
    // carved track behind (skip the loop when far from its bounding box)
    let tr = 1e9;
    if (x > -8 && x < 11 && y > -8 && y < 9) {
      const T = s.track;
      for (let k = 1; k < T.length; k++) tr = Math.min(tr, sdSeg(x, y, T[k - 1][0], T[k - 1][1], T[k][0], T[k][1]));
    }
    // mountain
    const m1 = sdTri(x + 3, y - 1.5, 15.5, 19);
    const m2 = sdTri(x - 9, y - 6, 9, 9);
    const mtn = Math.min(m1, m2);
    if (tr - 0.22 < 0.5 && mtn < 0) return put(o, tr - 0.22, M.LINE, 0.95);
    if (mtn < 0.6) {
      const snowline = -3.2 + 1.3 * noise2(x * 0.35, 3.1) + 0.0 * y;
      if (y < snowline) return put(o, mtn, M.WHITE, 0.9);
      const rock = noise2(x * 0.6, y * 0.6) > 0.6;
      return put(o, mtn, rock ? M.MID : M.BODY, rock ? 0.3 : 0.52);
    }
    if (flake) put(o, -0.1, M.DOTS, 0.8, hash2(fx + 1, fy) > 0.5 ? '*' : '·');
  },
};

/* ── 18 piano: keys pressed by an invisible hand ── */
const MELODY = [0, 2, 4, 7, 9, 7, 4, 2, 5, 9, 12, 9, 4, 7, 11, 14];
export const piano = {
  id: 'piano', steer: 'drift',
  init(s, rnd) { s.i = rnd.int(0, MELODY.length - 1); s.timer = 0; s.notes = []; s.press = new Float32Array(15); },
  tick(s, dt, t, h) {
    s.timer -= dt * (1 + h * 1.6);
    if (s.timer <= 0) {
      s.timer = 0.42;
      s.i = (s.i + 1) % MELODY.length;
      const k = MELODY[s.i] % 15;
      s.press[k] = 1;
      s.notes.push({ x: -14 + k * 2.05, y: -6.2, a: 1 });
    }
    for (let k = 0; k < 15; k++) s.press[k] = Math.max(0, s.press[k] - dt * 3.2);
    for (const n of s.notes) { n.y -= dt * 2.6; n.a -= dt * 0.45; n.x += Math.sin(t * 2 + n.y) * dt * 0.6; }
    s.notes = s.notes.filter((n) => n.a > 0);
  },
  bound: () => 17,
  sample(s, x, y, o) {
    // notes floating up: head + stem
    if (y < -5) for (const n of s.notes) {
      if (Math.abs(x - n.x) > 2 || Math.abs(y - n.y + 1.2) > 2.5) continue;
      const hd = sdEllipse(x - n.x, y - n.y, 0.85, 0.65);
      if (hd < 0.5) return put(o, hd, M.WHITE, 0.4 + n.a * 0.55);
      const st = sdSeg(x, y, n.x + 0.75, n.y, n.x + 0.75, n.y - 2.6) - 0.15;
      if (st < 0.5) return put(o, st, M.LINE, 0.35 + n.a * 0.5);
    }
    if (y < -5.6 || y > 6.4 || x < -15.2 || x > 15.6) return;
    // black keys first (they sit on top); only the nearest one can matter
    const pattern = [1, 1, 0, 1, 1, 1, 0];
    if (y < 1.9) {
      const kb = Math.round((x + 14 - 1.02) / 2.05);
      if (kb >= 0 && kb < 14 && pattern[kb % 7]) {
        const bk = sdRoundBox(x - (-14 + kb * 2.05 + 1.02), y + 1.9, 0.62, 3.2, 0.2);
        if (bk < 0.5) return put(o, bk, M.DARK, 0.18);
      }
    }
    const k = Math.round((x + 14) / 2.05);
    if (k < 0 || k > 14) return;
    const kx = -14 + k * 2.05;
    const p = s.press[k] || 0;
    const wk = sdRoundBox(x - kx, y - p * 0.35, 0.92, 5.4, 0.3);
    if (wk < 0.6) put(o, wk, M.WHITE, 0.92 - p * 0.35);
  },
};

/* ── 19 pomegranate: Persian cooking. Hover and it splits open. ── */
export const pomegranate = {
  id: 'pomegranate', steer: 'drift',
  init(s) { s.open = 0; },
  tick(s, dt, t, h) { s.open = mix(s.open, h, 0.05); s.t = t; },
  bound: () => 14,
  sample(s, x, y, o) {
    const sep = s.open * 2.6;
    const half = x < 0 ? -1 : 1;
    const hx = x - half * sep;
    const R = 7.6;
    const fruit = sdCircle(hx, y, R);
    // crown
    const crown = Math.min(sdTri(hx, y + R + 1.0, 1.8, 2.4), sdTri(hx - 1.6, y + R + 0.6, 0.9, 1.8), sdTri(hx + 1.6, y + R + 0.6, 0.9, 1.8));
    if (crown < 0.6 && s.open < 0.5) return put(o, crown, M.RED, 0.4);
    if (fruit < 0.6) {
      const inner = sdCircle(hx, y, R - 1.1);
      if (s.open > 0.08 && inner < 0) {
        // arils packed in a hex lattice, white pith between chambers
        const ax = hx / 1.5, ay = y / 1.3;
        const row = Math.round(ay), off = row % 2 ? 0.5 : 0;
        const col = Math.round(ax - off);
        const cx = (col + off) * 1.5, cy = row * 1.3;
        const ar = sdCircle(hx - cx, y - cy, 0.64);
        const pith = Math.abs(Math.sin(Math.atan2(y, hx) * 3)) < 0.12;
        if (pith) return put(o, inner, M.WHITE, 0.82);
        if (ar < 0.2) return put(o, ar, M.RED, 0.95);
        return put(o, inner, M.RED, 0.35);
      }
      return put(o, fruit, M.RED, 0.62);
    }
    // a few arils that rolled away
    for (let k = 0; k < 4; k++) {
      const ax = -6 + k * 3.7 + Math.sin(k * 7) * 1.2, ay = 10.2 + Math.cos(k * 3) * 0.6;
      const d = sdCircle(x - ax, y - ay, 0.6);
      if (d < 0.4) return put(o, d, M.RED, 0.85);
    }
  },
};

/* ── 23 bicycle: Ann Arbor, riding to class through the snow ── */
// the frame never changes: crank, seat and head tube, then the rider's shoulder and hands
const CK_X = 0, CK_Y = 3.4, SEAT_X = -2.2, SEAT_Y = -3.2, HEAD_X = 4.9, HEAD_Y = -3.6;
const SH_X = 1.8, SH_Y = -7.6, HAND_X = HEAD_X - 0.2, HAND_Y = HEAD_Y - 1.1, HIP_X = SEAT_X + 0.3, HIP_Y = SEAT_Y - 0.6;
function bicyclePose(s) {
  const g = s.pose || (s.pose = {});
  const c = Math.cos(s.crank) * 1.6, sn = Math.sin(s.crank) * 1.6;
  g.p1x = CK_X + c; g.p1y = CK_Y + sn; g.p2x = CK_X - c; g.p2y = CK_Y - sn; // pedals
  g.k1x = (HIP_X + g.p1x) / 2 + 1.2; g.k1y = (HIP_Y + g.p1y) / 2 - 0.8; // knees
  g.k2x = (HIP_X + g.p2x) / 2 + 1.2; g.k2y = (HIP_Y + g.p2y) / 2 - 0.8;
  g.scarf = Math.sin((s.t || 0) * 9) * 0.7;
  return g;
}
export const bicycle = {
  id: 'bicycle', steer: 'flip',
  init(s, rnd) { s.crank = rnd.range(0, TAU); },
  tick(s, dt, t, h) { s.crank += dt * (2.4 + h * 3); s.t = t; bicyclePose(s); },
  bound: () => 15,
  sample(s, x, y, o) {
    const R = 4.3, rx = -6.6, fx = 6.6, wy = 3.2;
    // rider (pedalling)
    const g = s.pose || bicyclePose(s);
    const hd = sdCircle(x - 2.6, y + 9.6, 1.25);
    if (hd < 0.6) return put(o, hd, M.WHITE, 0.92);
    const rd = Math.min(
      sdSeg(x, y, HIP_X, HIP_Y, SH_X, SH_Y),
      sdSeg(x, y, SH_X, SH_Y, HAND_X, HAND_Y),
      sdSeg(x, y, HIP_X, HIP_Y, g.k1x, g.k1y), sdSeg(x, y, g.k1x, g.k1y, g.p1x, g.p1y),
      sdSeg(x, y, HIP_X, HIP_Y, g.k2x, g.k2y), sdSeg(x, y, g.k2x, g.k2y, g.p2x, g.p2y),
    ) - 0.42;
    if (rd < 0.6) return put(o, rd, M.BODY, 0.66);
    // scarf flapping (red)
    const sc = sdSeg(x, y, SH_X - 0.2, SH_Y + 0.3, SH_X - 3.2, SH_Y - 0.4 + g.scarf) - 0.36;
    if (sc < 0.5) return put(o, sc, M.RED, 0.8);
    // wheels with turning spokes
    for (let w = 0; w < 2; w++) {
      const cx = w ? fx : rx;
      const ring = sdRing(x - cx, y - wy, R, 0.34);
      if (ring < 0.6) return put(o, ring, M.LINE, 0.9);
      const a = Math.atan2(y - wy, x - cx) - s.crank * 1.3;
      const sp = Math.abs(Math.sin(a * 3)) * Math.hypot(x - cx, y - wy) - 0.15;
      if (sp < 0.4 && Math.hypot(x - cx, y - wy) < R) return put(o, sp, M.FAINT, 0.6);
    }
    // frame
    const fr = Math.min(
      sdSeg(x, y, rx, wy, CK_X, CK_Y), sdSeg(x, y, rx, wy, SEAT_X, SEAT_Y), sdSeg(x, y, SEAT_X, SEAT_Y, CK_X, CK_Y),
      sdSeg(x, y, CK_X, CK_Y, HEAD_X, HEAD_Y), sdSeg(x, y, SEAT_X, SEAT_Y, HEAD_X, HEAD_Y), sdSeg(x, y, HEAD_X, HEAD_Y, fx, wy),
    ) - 0.28;
    if (fr < 0.6) return put(o, fr, M.LINE, 0.85);
    const bars = sdSeg(x, y, HEAD_X, HEAD_Y, HEAD_X + 0.6, HEAD_Y - 1.4) - 0.3;
    if (bars < 0.6) return put(o, bars, M.LINE, 0.85);
    // ground, with dashes sliding back to show speed
    if (Math.abs(y - (wy + R + 0.6)) < 0.45 && Math.abs(x) < 14) {
      const dash = ((x + s.t * 6) % 3 + 3) % 3 < 1.6;
      if (dash) return put(o, -0.1, M.FAINT, 0.4, '_');
    }
    const fx2 = Math.floor(x * 0.9), fy = Math.floor((y - s.t * 1.8) * 0.8);
    if (hash2(fx2, fy) > 0.972) put(o, -0.1, M.DOTS, 0.7, '*');
  },
};

/* ── 24 lighthouse: Palos Verdes. Point Vicente's beam sweeping over the Pacific. ── */
export const lighthouse = {
  id: 'lighthouse', steer: 'still', lookAtCursor: true,
  init(s, rnd) { s.ang = rnd.range(0, TAU); },
  tick(s, dt, t, h) {
    if (s.cur && h > 0.05) {
      const want = Math.atan2(s.cur.y + 9.5, s.cur.x - 6.5);
      let d = want - s.ang; d = Math.atan2(Math.sin(d), Math.cos(d));
      s.ang += d * 0.08;
    } else s.ang += dt * 0.55;
    s.t = t;
  },
  bound: () => 24,
  sample(s, x, y, o) {
    const lx = 6.5, ly = -9.5;
    // ocean
    if (y > 5.2) {
      for (let k = 0; k < 3; k++) {
        const wy = 6.2 + k * 2.1 + 0.4 * Math.sin(x * 0.5 + s.t * 1.3 + k * 1.7);
        const d = Math.abs(y - wy) - 0.2;
        if (d < 0.5 && ((x * 0.7 + k * 3 + s.t * 2) % 5 + 5) % 5 < 3.6) return put(o, d, M.LINE, 0.6 - k * 0.12, '~');
      }
    }
    // cliff
    const cliff = sdConvex(x, y, [2, 5.5, 2.8, -0.2, 6, -1.6, 12, -1.4, 13.5, 1.2, 15, 5.5]);
    if (cliff < 0.6) return put(o, cliff, M.MID, 0.32);
    // tower (white, tapering), gallery, lantern, roof
    const tw = sdConvex(x, y, [4.6, -1.3, 8.4, -1.3, 7.7, -7.8, 5.3, -7.8]);
    if (tw < 0.6) return put(o, tw, M.WHITE, 0.9);
    const gal = sdBox(x - lx, y + 8.2, 2.1, 0.32);
    if (gal < 0.5) return put(o, gal, M.LINE, 0.8, '=');
    const lamp = sdBox(x - lx, y - ly, 1.05, 1.0);
    if (lamp < 0.5) return put(o, lamp, M.GLOW, 1, '@');
    const roof = sdTri(x - lx, y + 11.6, 1.6, 1.6);
    if (roof < 0.5) return put(o, roof, M.DARK, 0.3);
    // the beam: a wedge from the lamp
    const dx = x - lx, dy = y - ly, r = Math.hypot(dx, dy);
    if (r > 1.6 && r < 30) {
      let da = Math.atan2(dy, dx) - s.ang; da = Math.atan2(Math.sin(da), Math.cos(da));
      const w = 0.2 + 0.05 * r / 30;
      if (Math.abs(da) < w) {
        const f = 1 - Math.abs(da) / w;
        const fade = Math.pow(1 - r / 30, 0.7);
        const v = f * fade;
        if (hash2(Math.floor(x * 1.5 + s.t * 4), Math.floor(y * 1.5)) < 0.45 + v * 0.55) return put(o, -0.2, M.GLOW, 0.55 + v * 0.45, v > 0.55 ? '=' : v > 0.3 ? '-' : '·');
      }
    }
  },
};

/* ── 27 pickleball: a rally over the net ── */
export const pickleball = {
  id: 'pickleball', steer: 'drift',
  init(s, rnd) { s.p = rnd.range(0, 1); s.dir = 1; },
  tick(s, dt, t, h) {
    s.p += dt * (0.62 + h * 0.9) * s.dir;
    if (s.p > 1) { s.p = 1; s.dir = -1; s.hitR = 1; }
    if (s.p < 0) { s.p = 0; s.dir = 1; s.hitL = 1; }
    s.hitR = Math.max(0, (s.hitR || 0) - dt * 3);
    s.hitL = Math.max(0, (s.hitL || 0) - dt * 3);
    s.t = t;
  },
  bound: () => 18,
  paddle(x, y, cx, ang, o) {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const u = (x - cx) * ca + (y - 0.5) * sa, v = -(x - cx) * sa + (y - 0.5) * ca;
    const face = sdRoundBox(u, v + 1, 2.4, 3.1, 1.6);
    if (face < 0.6) return put(o, face, M.MID, 0.42), true;
    const grip = sdRoundBox(u, v - 4.3, 0.55, 2.2, 0.3);
    if (grip < 0.6) return put(o, grip, M.DARK, 0.2), true;
    return false;
  },
  sample(s, x, y, o) {
    const bx = mix(-11.2, 11.2, s.p), by = -1 - 7.5 * Math.sin(Math.PI * s.p);
    const ball = sdCircle(x - bx, y - by, 1.35);
    if (ball < 0.6) {
      const hole = sdCircle(((x - bx + 0.6) % 1.1 + 1.1) % 1.1 - 0.55, ((y - by + 0.6) % 1.1 + 1.1) % 1.1 - 0.55, 0.22) < 0;
      return put(o, ball, hole ? M.MID : M.WHITE, hole ? 0.4 : 0.95);
    }
    if (pickleball.paddle(x, y, -13.2, -0.35 - s.hitL * 0.8, o)) return;
    if (pickleball.paddle(x, y, 13.2, 0.35 + s.hitR * 0.8, o)) return;
    // net
    if (Math.abs(x) < 0.3 && y > 1.5 && y < 6.8) return put(o, Math.abs(x) - 0.3, M.LINE, 0.6, Math.floor(y * 1.2) % 2 ? '|' : '+');
    if (Math.abs(y - 1.5) < 0.3 && Math.abs(x) < 0.9) return put(o, -0.1, M.LINE, 0.85, '_');
    if (Math.abs(y - 7.2) < 0.35 && Math.abs(x) < 16.5) put(o, -0.1, M.FAINT, 0.35, '_');
  },
};

/* ── 28 hourglass: longevity. Sand runs, and the glass turns over. ── */
export const hourglass = {
  id: 'hourglass', steer: 'drift',
  init(s, rnd) { s.sand = rnd.range(0, 0.9); s.flip = 0; s.flipping = 0; },
  tick(s, dt, t, h) {
    if (s.flipping > 0) {
      s.flipping -= dt;
      s.flip = Math.PI * (1 - Math.max(0, s.flipping) / 1.2);
      if (s.flipping <= 0) { s.flip = 0; s.sand = 0; }
    } else {
      s.sand += dt * (0.045 + h * 0.2);
      if (s.sand >= 1) { s.sand = 1; s.flipping = 1.2; }
    }
    s.t = t;
  },
  bound: () => 13,
  sample(s, x, y, o) {
    let u = x, v = y;
    if (s.flip) { const c = Math.cos(s.flip), sn = Math.sin(s.flip); u = x * c + y * sn; v = -x * sn + y * c; }
    const plate = Math.min(sdRoundBox(u, v + 9.6, 6.2, 0.75, 0.4), sdRoundBox(u, v - 9.6, 6.2, 0.75, 0.4));
    if (plate < 0.6) return put(o, plate, M.BODY, 0.62);
    const post = Math.min(sdSeg(u, v, -5.2, -9, -5.2, 9), sdSeg(u, v, 5.2, -9, 5.2, 9)) - 0.32;
    if (post < 0.6) return put(o, post, M.LINE, 0.7);
    // glass bulbs: width as a function of height, pinched at the neck
    const w = 0.55 + 3.7 * Math.pow(Math.min(1, Math.abs(v) / 8.2), 0.75) * (1 - smooth(7.6, 8.8, Math.abs(v)) * 0.6);
    const glass = Math.abs(u) - w;
    const inGlass = Math.abs(v) < 8.8;
    if (inGlass && Math.abs(glass) < 0.3) return put(o, Math.abs(glass) - 0.3, M.LINE, 0.55);
    if (inGlass && glass < 0) {
      const flipped = s.flip > Math.PI / 2;
      const amount = flipped ? 1 - s.sand : s.sand;
      // top bulb drains from the top down; bottom bulb fills as a mound
      const topLevel = -8.4 + amount * 8.0;
      const mound = 8.4 - amount * 7.4 + Math.abs(u) * 0.45;
      const grain = hash2(Math.floor(u * 2), Math.floor(v * 2)) > 0.5;
      if (v < 0 && v > topLevel) return put(o, glass, M.BODY, grain ? 0.6 : 0.5);
      if (v > 0 && v > mound) return put(o, glass, M.BODY, grain ? 0.6 : 0.5);
      if (Math.abs(u) < 0.3 && v > -0.5 && amount < 0.99 && !s.flipping) return put(o, -0.1, M.DOTS, 0.8, ':');
    }
  },
};

/* ── 29 the eye: consciousness. It watches the cursor, and blinks. ── */
export const eye = {
  id: 'eye', steer: 'drift', lookAtCursor: true,
  init(s, rnd) { s.blinkT = rnd.range(1, 4); s.lid = 0; s.lx = 0; s.ly = 0; },
  tick(s, dt, t, h) {
    s.blinkT -= dt;
    if (s.blinkT < 0) { s.blink = 0.28; s.blinkT = 2.5 + Math.random() * 3.5; }
    if (s.blink > 0) s.blink -= dt;
    s.lid = s.blink > 0 ? Math.sin((1 - s.blink / 0.28) * Math.PI) : 0;
    let tx = 0, ty = 0;
    if (s.cur) { const d = Math.hypot(s.cur.x, s.cur.y) || 1; const k = Math.min(1, d / 18) * 3; tx = (s.cur.x / d) * k; ty = (s.cur.y / d) * k * 0.6; }
    s.lx = mix(s.lx, tx, 0.12); s.ly = mix(s.ly, ty, 0.12);
    s.pupil = mix(s.pupil || 1.5, 1.5 + h * 0.9, 0.08);
  },
  bound: () => 15,
  sample(s, x, y, o) {
    // almond: intersection of two circles
    const almond = Math.max(sdCircle(x, y - 9.5, 13.5), sdCircle(x, y + 9.5, 13.5));
    if (almond > 0.6) {
      // lashes on the upper lid
      for (let k = -3; k <= 3; k++) {
        const a = -Math.PI / 2 + k * 0.22;
        const bx = Math.cos(a) * 13.5, by = Math.sin(a) * 13.5 + 9.5;
        const d = sdSeg(x, y, bx, by, bx * 1.12, by - 1.8 + Math.abs(k) * 0.2) - 0.18;
        if (d < 0.5 && s.lid < 0.5) return put(o, d, M.LINE, 0.7);
      }
      return;
    }
    // upper lid closing
    const lidY = -4.2 + s.lid * 8.4;
    if (y < lidY) return put(o, almond, M.MID, 0.32);
    const ix = x - s.lx, iy = y - s.ly;
    const iris = sdCircle(ix, iy, 3.4);
    if (iris < 0.4) {
      const pupil = sdCircle(ix, iy, s.pupil);
      const glint = sdCircle(ix + 1.1, iy + 1.1, 0.5);
      if (glint < 0.3) return put(o, glint, M.WHITE, 1);
      if (pupil < 0.3) return put(o, pupil, M.DARK, 0.05);
      const a = Math.atan2(iy, ix);
      const stri = hash2(Math.floor(a * 9), 7) > 0.5;
      return put(o, iris, M.MID, stri ? 0.48 : 0.36, stri ? '*' : '');
    }
    put(o, almond, M.WHITE, 0.88);
  },
};

export const LIFE = { sisyphus, iceberg, belt, barbell, watch, skier, piano, pomegranate, bicycle, lighthouse, pickleball, hourglass, eye };
