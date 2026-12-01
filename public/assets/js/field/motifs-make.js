/*
 * motifs-make.js: specimens from the building side (code, agents, design,
 * markets, games, engineering).
 */

import { M } from './engine.js';
import { TAU, clamp, mix, smooth, sdCircle, sdBox, sdRoundBox, sdSeg, sdRing, sdTri, sdArc, hash2, noise2, rng } from './sdf.js';
import { put, sdNgon, sdConvex } from './motifs-science.js';

/* ── 07 terminal: code and web ── */
const SCRIPT = [
  ['$ ', 'git push origin main'],
  ['> ', 'deploying camr.one'],
  ['  ', 'built 29 specimens in 412ms'],
  ['$ ', 'curl camr.one/api/feed | jq .writing'],
  ['  ', '11 essays, 6 papers, 0 dupes'],
  ['$ ', 'node homa/seed.js --compounds'],
  ['  ', '2,900+ compounds, 130k interactions'],
];
export const terminal = {
  id: 'terminal', steer: 'drift',
  init(s, rnd) { s.line = rnd.int(0, SCRIPT.length - 1); s.ch = 0; s.shown = []; s.wait = 0; },
  tick(s, dt, t, h) {
    s.t = t;
    if (s.wait > 0) { s.wait -= dt; return; }
    const [, txt] = SCRIPT[s.line];
    s.ch += dt * (18 + h * 50);
    if (s.ch >= txt.length) {
      s.shown.push(SCRIPT[s.line][0] + txt);
      if (s.shown.length > 5) s.shown.shift();
      s.line = (s.line + 1) % SCRIPT.length;
      s.ch = 0;
      s.wait = SCRIPT[s.line][0] === '$ ' ? 0.9 : 0.25;
    }
  },
  bound: () => 21,
  sample(s, x, y, o) {
    const win = sdRoundBox(x, y, 19.5, 8.4, 1.4);
    if (win > 0.6) return;
    if (y < -6.6) {
      for (let k = 0; k < 3; k++) {
        const dot = sdCircle(x + 17.4 - k * 1.9, y + 7.5, 0.55);
        if (dot < 0.4) return put(o, dot, k === 0 ? M.RED : M.MID, k === 0 ? 0.85 : 0.45);
      }
      return put(o, win, M.BODY, 0.48);
    }
    const rim = Math.abs(win) - 0.3;
    if (rim < 0.4) return put(o, rim, M.BODY, 0.45);
    put(o, win, M.DARK, 0.06);
  },
  stamps(s, emit) {
    const x0 = -18.2;
    let row = -5.2;
    for (const ln of s.shown) { emit(ln, x0, row, ln.startsWith('$') ? 0.62 : 0.5, false); row += 1.9; }
    const [pre, txt] = SCRIPT[s.line];
    const cur = pre + txt.slice(0, Math.floor(s.ch));
    emit(cur, x0, row, 0.95, false);
    if (Math.floor(s.t * 2) % 2 === 0) emit('█', x0 + cur.length, row, 0.9, false);
    emit('camron@camr.one: ~', -6, -7.5, 0.42, false, 0.9);
  },
};

/* ── 08 agent graph: AI agents and automation ── */
export const agents = {
  id: 'agents', steer: 'drift',
  init(s, rnd) {
    s.nodes = [];
    const names = ['lint', 'data', 'qa', 'deploy', 'mail', 'cron', 'scout'];
    const n = 6;
    for (let i = 0; i < n; i++) s.nodes.push({ a: (i / n) * TAU + rnd.range(-0.2, 0.2), r: rnd.range(9, 12), name: names[i] });
    s.edges = s.nodes.map((_, i) => [-1, i]);
    s.edges.push([0, 1], [2, 3], [4, 5]);
    s.packets = [];
    s.rot = 0; s.spawn = 0;
  },
  tick(s, dt, t, h) {
    s.rot += dt * 0.06;
    for (const nd of s.nodes) { nd.x = Math.cos(nd.a + s.rot) * nd.r; nd.y = Math.sin(nd.a + s.rot) * nd.r * 0.72; }
    s.spawn -= dt * (1 + h * 4);
    if (s.spawn <= 0) {
      s.spawn = 0.35;
      const e = s.edges[Math.floor(Math.random() * s.edges.length)];
      s.packets.push({ e, p: 0, dir: Math.random() < 0.5 ? 1 : -1, red: Math.random() < 0.08 });
    }
    for (const pk of s.packets) pk.p += dt * (0.7 + h * 1.2);
    s.packets = s.packets.filter((pk) => pk.p < 1);
    s.pulse = 0.5 + 0.5 * Math.sin(t * 3);
  },
  bound: () => 16,
  pos(s, i) { return i < 0 ? [0, 0] : [s.nodes[i].x, s.nodes[i].y]; },
  sample(s, x, y, o) {
    for (const pk of s.packets) {
      const [ax, ay] = agents.pos(s, pk.e[0]), [bx, by] = agents.pos(s, pk.e[1]);
      const p = pk.dir > 0 ? pk.p : 1 - pk.p;
      const d = sdCircle(x - mix(ax, bx, p), y - mix(ay, by, p), 0.75);
      if (d < 0.5) return put(o, d, pk.red ? M.RGLOW : M.GLOW, 1, 'o');
    }
    const hub = sdCircle(x, y, 2.6);
    if (hub < 0.6) return put(o, hub, M.WHITE, 0.82 + s.pulse * 0.12);
    for (const nd of s.nodes) {
      const d = sdCircle(x - nd.x, y - nd.y, 1.35);
      if (d < 0.6) return put(o, d, M.BODY, 0.62);
    }
    for (const [a, b] of s.edges) {
      const [ax, ay] = agents.pos(s, a), [bx, by] = agents.pos(s, b);
      const d = sdSeg(x, y, ax, ay, bx, by) - 0.16;
      if (d < 0.5) return put(o, d, M.FAINT, 0.45, a < 0 ? '' : '·');
    }
  },
  stamps(s, emit) {
    emit('orchestrator', -5.5, 3.6, 0.6, false, 0.85);
    for (const nd of s.nodes) emit(nd.name, nd.x + 1.8, nd.y - 1.2, 0.5, false, 0.85);
  },
};

/* ── 11 sapling: entrepreneurship. It grows. ── */
export const sapling = {
  id: 'sapling', steer: 'drift',
  init(s, rnd) {
    s.g = rnd.range(0.45, 1);
    const r = rng(rnd.int(1, 1e6));
    s.leaves = [];
    for (let i = 0; i < 7; i++) s.leaves.push({ at: 0.22 + i * 0.11, side: i % 2 ? 1 : -1, len: 2.6 + r() * 1.6, a: 0.55 + r() * 0.4 });
  },
  tick(s, dt, t, h) { s.g = Math.min(1, s.g + dt * (0.08 + h * 0.4)); s.t = t; s.sway = Math.sin(t * 0.9) * 0.6; },
  bound: () => 14,
  stem(s, p) { return [Math.sin(p * 2.6 + 0.4) * 1.3 + s.sway * p * p, 9 - p * 18]; },
  sample(s, x, y, o) {
    // soil
    if (y > 9 && y < 10.6 && Math.abs(x) < 7) {
      const top = Math.abs(y - 9.2) < 0.35;
      if (top) return put(o, -0.1, M.LINE, 0.7, '_');
      if (hash2(Math.floor(x * 1.3), Math.floor(y * 2)) > 0.6) return put(o, -0.1, M.FAINT, 0.35, '.');
    }
    const g = s.g;
    let d = 1e9;
    let prev = sapling.stem(s, 0);
    const steps = 18;
    for (let k = 1; k <= steps; k++) {
      const p = (k / steps) * g;
      const cur = sapling.stem(s, p);
      d = Math.min(d, sdSeg(x, y, prev[0], prev[1], cur[0], cur[1]) - (0.55 - 0.3 * p));
      prev = cur;
    }
    if (d < 0.6) return put(o, d, M.BODY, 0.6);
    for (const lf of s.leaves) {
      const grow = clamp((g - lf.at) / 0.14, 0, 1);
      if (grow <= 0) continue;
      const [bx, by] = sapling.stem(s, lf.at);
      const a = -Math.PI / 2 + lf.side * lf.a + Math.sin(s.t * 1.3 + lf.at * 9) * 0.08;
      const L = lf.len * grow;
      const ex = bx + Math.cos(a) * L * 2, ey = by + Math.sin(a) * L * 2;
      const mx = (bx + ex) / 2, my = (by + ey) / 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const u = (x - mx) * ca + (y - my) * sa, v = -(x - mx) * sa + (y - my) * ca;
      const leaf = Math.sqrt((u * u) / (L * L) + (v * v) / ((L * 0.42) * (L * 0.42) + 1e-6)) - 1;
      if (leaf * L * 0.5 < 0.5) {
        if (Math.abs(v) < 0.22 && Math.abs(u) < L * 0.9) return put(o, leaf * L * 0.5, M.LINE, 0.5);
        return put(o, leaf * L * 0.5, M.WHITE, 0.78);
      }
    }
    // a bud at the top once grown
    if (g > 0.95) {
      const [tx, ty] = sapling.stem(s, g);
      const bud = sdCircle(x - tx, y - ty + 0.6, 1.0);
      if (bud < 0.5) return put(o, bud, M.RED, 0.8);
    }
  },
};

/* ── 12 golden spiral: design ── */
function goldenPlan() {
  const squares = [], arcs = [];
  let rect = { x: 0, y: 0, w: 34, h: 21 };
  const dirs = ['left', 'top', 'right', 'bottom'];
  for (let k = 0; k < 9; k++) {
    const d = dirs[k % 4];
    let sx, sy, s, cx, cy, a0;
    if (d === 'left') { s = rect.h; sx = rect.x; sy = rect.y; cx = sx + s; cy = sy + s; a0 = Math.PI; rect.x += s; rect.w -= s; }
    else if (d === 'top') { s = rect.w; sx = rect.x; sy = rect.y; cx = sx; cy = sy + s; a0 = Math.PI * 1.5; rect.y += s; rect.h -= s; }
    else if (d === 'right') { s = rect.h; sx = rect.x + rect.w - s; sy = rect.y; cx = sx; cy = sy; a0 = 0; rect.w -= s; }
    else { s = rect.w; sx = rect.x; sy = rect.y + rect.h - s; cx = sx + s; cy = sy; a0 = Math.PI * 0.5; rect.h -= s; }
    if (s < 0.5) break;
    squares.push([sx + s / 2, sy + s / 2, s / 2]);
    arcs.push([cx, cy, s, a0]);
  }
  return { squares, arcs };
}
const GOLD = goldenPlan();
export const spiral = {
  id: 'spiral', steer: 'drift',
  init(s, rnd) { s.p = rnd.range(0, 9); },
  tick(s, dt, t, h) { s.p = (s.p + dt * (0.9 + h * 2.4)) % 12; },
  bound: () => 18,
  sample(s, x, y, o) {
    const K = 0.88;
    const X = x / K + 17, Y = y / K + 10.5;
    if (X < -0.8 || Y < -0.8 || X > 34.8 || Y > 21.8) return;
    const drawn = Math.min(s.p, 9);
    for (let k = 0; k < GOLD.arcs.length; k++) {
      const prog = clamp(drawn - k, 0, 1);
      if (prog <= 0) break;
      const [cx, cy, r, a0] = GOLD.arcs[k];
      const d = sdArc(X - cx, Y - cy, r, a0, (Math.PI / 2) * prog, 0.3) * K;
      if (d < 0.55) return put(o, d, k === Math.floor(drawn) ? M.RLINE : M.LINE, 0.92);
    }
    for (const [cx, cy, hs] of GOLD.squares) {
      const d = (Math.abs(sdBox(X - cx, Y - cy, hs, hs)) - 0.12) * K;
      if (d < 0.4) return put(o, d, M.FAINT, 0.4, hash2(Math.floor(X * 2), Math.floor(Y * 2)) > 0.4 ? '·' : '.');
    }
  },
  stamps(s, emit) { emit('φ = 1.618', 6, 10.6, 0.5, false, 0.85); },
};

/* ── 21 candlesticks: markets and trading ── */
export const candles = {
  id: 'candles', steer: 'drift',
  init(s, rnd) {
    s.r = rng(rnd.int(1, 1e7));
    s.list = [];
    let p = 0;
    for (let i = 0; i < 13; i++) { const c = candles.next(s, p, 1); s.list.push(c); p = c.c; }
    s.timer = 0; s.shift = 0;
  },
  next(s, p, vol) {
    const o = p, c = p + (s.r() - 0.47) * 2.6 * vol;
    const hi = Math.max(o, c) + s.r() * 1.2 * vol, lo = Math.min(o, c) - s.r() * 1.2 * vol;
    return { o, c, hi, lo };
  },
  tick(s, dt, t, h) {
    s.timer += dt * (1 + h * 2.5);
    s.vol = 1 + h * 1.4;
    if (s.timer > 1.4) {
      s.timer = 0;
      const last = s.list[s.list.length - 1];
      s.list.push(candles.next(s, last.c, s.vol));
      s.list.shift();
    }
    // live candle wobbles until it closes
    const last = s.list[s.list.length - 1];
    last.cLive = last.c + Math.sin(t * 7) * 0.25 * s.vol;
    let mn = 1e9, mx = -1e9;
    for (const c of s.list) { mn = Math.min(mn, c.lo); mx = Math.max(mx, c.hi); }
    s.mid = (mn + mx) / 2; s.span = Math.max(4, mx - mn);
    s.pct = ((last.cLive - s.list[0].o) / 10) * 2;
  },
  bound: () => 18,
  sample(s, x, y, o) {
    if (Math.abs(x) > 16.5 || Math.abs(y) > 10.5) return;
    const k = 16 / s.span;
    const toY = (v) => -(v - s.mid) * k;
    const n = s.list.length;
    const i = Math.round((x + 15) / 2.5);
    // moving average line
    let ma = 0, cnt = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { ma += s.list[j].c; cnt++; }
    if (i >= 0 && i < n) {
      const c = s.list[i];
      const cx = -15 + i * 2.5;
      const close = i === n - 1 ? c.cLive : c.c;
      const top = toY(Math.max(c.o, close)), bot = toY(Math.min(c.o, close));
      const up = close >= c.o;
      const body = sdBox(x - cx, y - (top + bot) / 2, 0.8, Math.max(0.3, (bot - top) / 2));
      if (body < 0.6) return put(o, body, up ? M.WHITE : M.RED, up ? 0.85 : 0.75);
      const wick = Math.max(Math.abs(x - cx) - 0.16, Math.abs(y - (toY(c.hi) + toY(c.lo)) / 2) - (toY(c.lo) - toY(c.hi)) / 2);
      if (wick < 0.5) return put(o, wick, M.LINE, 0.6, '|');
      if (cnt) {
        const mv = toY(ma / cnt);
        if (Math.abs(y - mv) < 0.35) return put(o, -0.1, M.FAINT, 0.5, '-');
      }
    }
    if (Math.abs(y - 9.8) < 0.3) put(o, -0.1, M.FAINT, 0.35, x % 5 < 0.5 ? '+' : '-');
  },
  stamps(s, emit) {
    const p = s.pct || 0;
    emit(`${p >= 0 ? '+' : ''}${p.toFixed(1)}%`, 12.5, -9.6, 0.9, p < 0);
    emit('yes 0.62', -16, -9.6, 0.45, false, 0.8);
  },
};

/* ── 22 voxel block: gaming with friends ── */
export const voxel = {
  id: 'voxel', steer: 'drift',
  init(s, rnd) { s.crack = 0; s.burst = 0; s.ph = rnd.range(0, TAU); },
  tick(s, dt, t, h) {
    s.t = t;
    s.bob = Math.sin(t * 1.1 + s.ph) * 0.8;
    if (s.burst > 0) { s.burst += dt; if (s.burst > 1.6) { s.burst = 0; s.crack = 0; } return; }
    s.crack = h > 0.4 ? Math.min(1, s.crack + dt * 0.7) : Math.max(0, s.crack - dt * 0.5);
    if (s.crack >= 1) s.burst = 0.001;
  },
  bound: () => 14,
  cube(x, y, cx, cy, S, o, crack) {
    const X = x - cx, Y = y - cy;
    const top = sdConvex(X, Y, [0, -S, S * 0.94, -S * 0.5, 0, 0, -S * 0.94, -S * 0.5]);
    const left = sdConvex(X, Y, [-S * 0.94, -S * 0.5, 0, 0, 0, S, -S * 0.94, S * 0.5]);
    const right = sdConvex(X, Y, [0, 0, S * 0.94, -S * 0.5, S * 0.94, S * 0.5, 0, S]);
    const tex = (u, v) => hash2(Math.floor(u / (S * 0.24)), Math.floor(v / (S * 0.24)));
    const cr = crack > 0 && Math.abs(noise2(X * 0.8 + 3, Y * 0.8) - 0.5) < 0.05 * crack;
    if (top < 0.6) return put(o, top, cr ? M.DARK : M.WHITE, cr ? 0.2 : 0.75 + 0.15 * tex(X + Y, X - Y)), true;
    if (left < 0.6) {
      const grassEdge = Y - (X * 0.53) < -S * 0.25;
      return put(o, left, cr ? M.DARK : grassEdge ? M.BODY : M.MID, cr ? 0.12 : grassEdge ? 0.62 : 0.34 + 0.12 * tex(X, Y)), true;
    }
    if (right < 0.6) return put(o, right, cr ? M.DARK : M.DARK, cr ? 0.06 : 0.2 + 0.1 * tex(X, Y)), true;
    return false;
  },
  sample(s, x, y, o) {
    if (s.burst > 0) {
      const b = s.burst;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU + 0.3;
        const cx = Math.cos(a) * b * 9, cy = Math.sin(a) * b * 6 + b * b * 6 + s.bob;
        if (voxel.cube(x, y, cx, cy, 2.2 * (1 - b * 0.4), o, 0)) return;
      }
      return;
    }
    if (voxel.cube(x, y, 0, s.bob, 7.2, o, s.crack)) return;
    // shadow on the ground
    const sh = (x * x) / 64 + ((y - 10.5) * (y - 10.5)) / 2.2 - 1;
    if (sh < 0 && hash2(Math.floor(x), Math.floor(y * 2)) > 0.35) put(o, -0.1, M.FAINT, 0.28, '.');
  },
};

/* ── 25 gears: Science Olympiad, first in Machines ── */
function sdGear(x, y, r, teeth, rot, hole) {
  const a = Math.atan2(y, x) - rot;
  const l = Math.hypot(x, y);
  const seg = TAU / teeth;
  const f = ((a % seg) + seg) % seg / seg; // 0..1 across one tooth period
  const tooth = smooth(0.2, 0.32, f) * (1 - smooth(0.68, 0.8, f));
  const d = l - (r + tooth * 1.25);
  return Math.max(d, -(l - hole));
}
export const gears = {
  id: 'gears', steer: 'drift',
  init(s, rnd) { s.a = rnd.range(0, TAU); },
  tick(s, dt, t, h) { s.a += dt * (0.45 + h * 2.4); },
  bound: () => 15,
  sample(s, x, y, o) {
    const g1 = sdGear(x + 3, y - 1, 6.2, 14, s.a, 1.1);
    // spoke cut-outs on the big gear
    if (g1 < 0.6) {
      const a = Math.atan2(y - 1, x + 3) - s.a;
      const l = Math.hypot(x + 3, y - 1);
      const window = l > 2.2 && l < 4.6 && Math.cos(a * 4) > 0.35;
      if (window && g1 < -0.5) return;
      return put(o, g1, M.BODY, 0.62);
    }
    const g2 = sdGear(x - 6.85, y + 4.4, 3.6, 8, -s.a * (14 / 8) + 0.2, 0.8);
    if (g2 < 0.6) return put(o, g2, M.WHITE, 0.88);
    const g3 = sdGear(x - 2.6, y - 9.6, 2.4, 6, -s.a * (14 / 6) + 0.4, 0.6);
    if (g3 < 0.6) return put(o, g3, M.MID, 0.4);
  },
  stamps(s, emit) { emit('1st · machines', -11.5, 9.2, 0.55, false, 0.85); },
};

/* ── 26 rocket: aerospace ── */
export const rocket = {
  id: 'rocket', steer: 'swim', forward: -Math.PI / 2,
  init(s) { s.th = 0.6; },
  tick(s, dt, t, h) { s.th = mix(s.th, 0.6 + h * 0.9, 0.08); s.t = t; },
  bound: () => 16,
  sample(s, x, y, o) {
    // flame (below the engine), flickering
    const fl = s.th * (1 + 0.18 * Math.sin(s.t * 31) + 0.1 * Math.sin(s.t * 47));
    const flame = sdTri(x, -(y - 7.2 - 2.6 * fl), 1.6 * fl, 5.2 * fl);
    if (flame < 0.5 && y > 6.4) return put(o, flame, y < 8.5 ? M.GLOW : M.RGLOW, 1, y < 8 ? '#' : '*');
    // smoke puffs trailing
    for (let k = 0; k < 4; k++) {
      const age = ((s.t * 0.9 + k * 0.25) % 1);
      const d = sdCircle(x + Math.sin(k * 4 + s.t) * age * 2, y - 9 - age * 7, 1 + age * 2.6);
      if (d < 0 && hash2(Math.floor(x * 1.5), Math.floor(y * 1.5 + s.t * 3)) > 0.35 + age * 0.4) return put(o, d, M.FAINT, 0.5 - age * 0.3, '.');
    }
    const fins = Math.min(sdConvex(x, y, [-2.1, 2.2, -4.6, 6.6, -2.1, 5.6]), sdConvex(x, y, [2.1, 2.2, 4.6, 6.6, 2.1, 5.6]));
    if (fins < 0.6) return put(o, fins, M.RED, 0.66);
    const nose = sdTri(x, y + 7.4, 2.15, 4.2);
    const body = sdRoundBox(x, y - 0.4, 2.15, 5.8, 0.6);
    const hull = Math.min(nose, body);
    if (hull < 0.6) {
      const win = sdRing(x, y + 1.6, 1.15, 0.28);
      if (win < 0.3) return put(o, win, M.LINE, 0.95);
      if (sdCircle(x, y + 1.6, 0.9) < 0) return put(o, hull, M.DARK, 0.15);
      const band = Math.abs(y - 3.8) < 0.35;
      return put(o, hull, band ? M.MID : M.WHITE, band ? 0.4 : 0.88);
    }
    const nozzle = sdBox(x, y - 6.6, 1.2, 0.6);
    if (nozzle < 0.5) put(o, nozzle, M.DARK, 0.3);
  },
};

/* ── 20 aperture: film. An iris that stops down and opens up. ── */
export const aperture = {
  id: 'aperture', steer: 'drift',
  init(s, rnd) { s.ph = rnd.range(0, TAU); s.open = 0.6; },
  tick(s, dt, t, h) {
    s.ph += dt * 0.5;
    const target = h > 0.3 ? 0.08 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2.2)) : 0.35 + 0.35 * Math.sin(s.ph);
    s.open = mix(s.open, target, 0.06);
    s.rot = s.open * 1.4;
  },
  bound: () => 13,
  fstop(s) { const stops = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22]; return stops[clamp(Math.round((1 - s.open) * 8), 0, 8)]; },
  sample(s, x, y, o) {
    const ring = sdRing(x, y, 10.4, 1.25);
    if (ring < 0.6) {
      const a = Math.atan2(y, x);
      const tick = Math.abs(Math.sin(a * 18)) < 0.12 && Math.hypot(x, y) > 10.5;
      return put(o, ring, tick ? M.WHITE : M.BODY, tick ? 0.95 : 0.55);
    }
    const r = Math.hypot(x, y);
    if (r > 9.3) return;
    const n = 7, rad = 0.8 + 7.8 * s.open;
    const hole = sdNgon(x, y, rad, n, s.rot);
    if (hole < -0.2) {
      const gl = sdCircle(x + rad * 0.3, y + rad * 0.3, rad * 0.22);
      if (gl < 0.3 && rad > 2) return put(o, gl, M.FAINT, 0.5, '·');
      return;
    }
    // blade seams spiral out from each polygon vertex
    const a = Math.atan2(y, x) - s.rot;
    const seg = TAU / n;
    const local = ((a + seg / 2) % seg + seg) % seg - seg / 2;
    const seam = Math.abs(local - (r - rad) * 0.06) * r;
    if (seam < 0.45 && hole > 0) return put(o, seam - 0.45, M.LINE, 0.55);
    put(o, Math.max(-hole, r - 9.3), M.DARK, 0.2 + 0.08 * Math.cos(a * n));
  },
  stamps(s, emit) { emit(`f/${aperture.fstop(s)}`, -1.5, 12.6, 0.85, false); },
};

export const MAKE = { terminal, agents, sapling, spiral, candles, voxel, gears, rocket, aperture };
