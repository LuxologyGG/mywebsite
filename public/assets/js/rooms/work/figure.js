/*
 * work/figure.js: the figure that stands beside the timeline.
 *
 * Every entry has a specimen. Between two entries the figure changes from one
 * to the other, and how far along it is comes from the scroll position
 * between their rows: it scrubs, it reverses when you scroll back, and it
 * never plays by itself. Each kind of entry changes its own way:
 *   research  diffuses (cells drift to their new places)
 *   clinical  sweeps across like an ECG trace
 *   building  prints in row by row
 *   teaching  traces around an arc, like a kick
 *   school    stacks up from the bottom
 *   honors    flips like a flip-dot board
 * Poses are drawn once per entry and cached, so a frame is only arithmetic.
 *
 * It is also a toy: the cells part around the pointer (they bunch up at the
 * rim of a little clearing that follows you, a few steps brighter), and a
 * poke sends a ring out through the figure that pushes it outward as it goes.
 */

import { makeSpecimen } from '../../stage/scenes/specimen.js';
import { gi, red } from '../../field/engine.js';

export const STYLE = { research: 'diffuse', clinical: 'sweep', building: 'print', teaching: 'arc', school: 'stack', honors: 'flip' };
const LEVELS = 7;
const PART_R = 9, PART_A = 3.2; // the clearing: radius and how far it pushes, in cells
const RIP_LIFE = 0.8, RIP_V = 46;
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const hash = (i) => {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
  return x / 4294967296;
};
const up = (c, n) => (c < 16 ? Math.min(15, c + n) : Math.min(23, c + n));

export function createFigure(entries) {
  const specs = new Map(), poses = new Map(), pairs = new Map();
  let sizeKey = '';
  let from = 0, to = 0, q = 0;
  const G = {};
  // the toy: where the pointer is (cells), how much the clearing is open, the rings running
  let px = 0, py = 0, part = 0, partT = 0;
  const rings = [];
  let snap = null; // a copy of the frame the effects read from

  const specOf = (k) => {
    const en = entries[k];
    let s = specs.get(en.id);
    if (!s) { s = makeSpecimen(en.motif, en.id); specs.set(en.id, s); }
    return s;
  };

  /* draw entry k once at this size and keep what every cell holds */
  const pose = (e, k) => {
    const key = `${e.cols}x${e.rows}`;
    if (key !== sizeKey) { poses.clear(); pairs.clear(); sizeKey = key; snap = null; }
    const id = entries[k].id;
    let p = poses.get(id);
    if (p) return p;
    const s = specOf(k);
    const W = e.cols, H = e.rows * e.aspect;
    s.scale = (Math.min(W, H) * 0.42) / s.motif.bound(s);
    s.x = W / 2; s.y = H / 2;
    e.begin(0);
    s.motif.tick(s, 0.016, 2.4 + (s.seed % 97) * 0.01, 0);
    e.drawSpecimen(s, s.motif, {});
    const n = e.n;
    p = { g: Int16Array.from(e.glyph), gc: Int8Array.from(e.glyphC), ga: Uint8Array.from(e.glyphA), tc: Int8Array.from(e.tileC), ta: Uint8Array.from(e.tileA), list: [] };
    for (let i = 0; i < n; i++) if (p.ga[i] || p.ta[i]) p.list.push(i);
    poses.set(id, p);
    return p;
  };

  const putFrom = (e, P, i) => {
    if (!(P.ga[i] || P.ta[i])) return;
    e.put(i, P.ta[i] ? P.tc[i] : -1, P.ta[i] / LEVELS, P.ga[i] ? P.g[i] : -1, P.gc[i], P.ga[i] / LEVELS);
  };
  const edge = (e, i, glyph, a = 0.95) => e.put(i, -1, 0, glyph, red(1), a);

  /* research: every cell of one pose drifts to a cell of the next, paired in reading order */
  const diffuse = (e, A, B, t) => {
    const key = `${from}>${to}`;
    let pr = pairs.get(key);
    if (!pr) {
      const nA = A.list.length, nB = B.list.length, N = Math.max(nA, nB);
      pr = new Array(N);
      for (let k = 0; k < N; k++) pr[k] = [A.list[Math.floor((k * nA) / N)] ?? -1, B.list[Math.floor((k * nB) / N)] ?? -1, hash(k) * 0.3];
      pairs.set(key, pr);
    }
    const { cols } = e;
    for (const [ia, ib, off] of pr) {
      if (ia < 0 || ib < 0) continue;
      const u = ease(Math.min(1, Math.max(0, (t - off * 0.5) / (1 - off * 0.5))));
      const ca = ia % cols, ra = (ia / cols) | 0, cb = ib % cols, rb = (ib / cols) | 0;
      const c = Math.round(ca + (cb - ca) * u), r = Math.round(ra + (rb - ra) * u);
      const i = r * cols + c;
      if (u < 0.5) e.put(i, -1, 0, A.ga[ia] ? A.g[ia] : G.dot, A.gc[ia], Math.max(0.25, A.ga[ia] / LEVELS));
      else e.put(i, -1, 0, B.ga[ib] ? B.g[ib] : G.dot, B.gc[ib], Math.max(0.25, B.ga[ib] / LEVELS));
    }
  };

  /* the wipes: a cell shows the old pose or the new one depending on where the front is */
  const wipe = (e, A, B, t, side, front) => {
    const n = e.n;
    for (let i = 0; i < n; i++) {
      const d = side(i);
      if (d < -front) putFrom(e, B, i);
      else if (d > front) putFrom(e, A, i);
      else if (A.ga[i] || A.ta[i] || B.ga[i] || B.ta[i]) edge(e, i, d < 0 ? G.lo : G.hi);
    }
  };

  /* the morph itself: entry `from` turning into `to`, q of the way */
  function morph(e) {
    const A = pose(e, from);
    if (to === from || q <= 0.001) { e.begin(0); for (const i of A.list) putFrom(e, A, i); return; }
    const B = pose(e, to);
    e.begin(0);
    if (q >= 0.999) { for (const i of B.list) putFrom(e, B, i); return; }
    const { cols, rows, aspect } = e;
    const style = STYLE[entries[to].cat] || 'diffuse';
    if (style === 'diffuse') diffuse(e, A, B, q);
    else if (style === 'sweep') {
      const x0 = q * (cols + 4) - 2;
      wipe(e, A, B, q, (i) => (i % cols) - x0, 0.6);
      // the trace itself: a bright column with a little ECG kick where it crosses the middle
      const c = Math.round(x0), mid = rows >> 1;
      if (c >= 0 && c < cols) for (let r = 0; r < rows; r++) e.put(r * cols + c, -1, 0, Math.abs(r - mid) < 2 ? G.blk : G.bar, red(1), Math.abs(r - mid) < 2 ? 1 : 0.45);
    } else if (style === 'print') {
      const y0 = q * (rows + 2) - 1;
      wipe(e, A, B, q, (i) => ((i / cols) | 0) - y0, 0.5);
    } else if (style === 'stack') {
      const y0 = rows + 1 - q * (rows + 2);
      wipe(e, A, B, q, (i) => y0 - ((i / cols) | 0), 0.5);
    } else if (style === 'arc') {
      const a0 = q * Math.PI * 2, cx = cols / 2, cy = rows / 2;
      wipe(e, A, B, q, (i) => {
        const dx = (i % cols) + 0.5 - cx, dy = (((i / cols) | 0) + 0.5 - cy) * aspect;
        let a = Math.atan2(dx, -dy); if (a < 0) a += Math.PI * 2;
        return (a - a0) * 6;
      }, 0.45);
    } else {
      // honors: each cell flips at its own moment
      wipe(e, A, B, q, (i) => (hash(i) - q) * 40, 2.2);
    }
  }

  /* keep a copy of the frame so the effects can move cells around without losing any */
  function snapshot(e) {
    if (!snap || snap.n !== e.n) snap = { n: e.n, tc: new Int8Array(e.n), ta: new Uint8Array(e.n), g: new Int16Array(e.n), gc: new Int8Array(e.n), ga: new Uint8Array(e.n) };
    snap.tc.set(e.tileC); snap.ta.set(e.tileA); snap.g.set(e.glyph); snap.gc.set(e.glyphC); snap.ga.set(e.glyphA);
    return snap;
  }
  /* cell i shows what cell j held, n steps brighter */
  function move(e, S, i, j, n) {
    e.tileC[i] = S.ta[j] ? S.tc[j] : -1; e.tileA[i] = S.ta[j];
    if (S.ga[j]) { e.glyph[i] = S.g[j]; e.glyphC[i] = up(S.gc[j], n); e.glyphA[i] = Math.min(7, S.ga[j] + (n ? 1 : 0)); }
    else { e.glyph[i] = -1; e.glyphA[i] = 0; }
    if (S.ta[j] && n) e.tileC[i] = up(S.tc[j], n >> 1);
  }

  /* the clearing: inverse-mapped, so every cell knows where its picture came from (no gaps) */
  function parting(e, S) {
    const { cols, rows, aspect } = e, k = part;
    const R = PART_R, A = PART_A * k, cx = px, cy = py;
    const c0 = Math.max(0, Math.floor(cx - R)), c1 = Math.min(cols - 1, Math.ceil(cx + R));
    const r0 = Math.max(0, Math.floor(cy - R / aspect)), r1 = Math.min(rows - 1, Math.ceil(cy + R / aspect));
    for (let r = r0; r <= r1; r++) {
      const dy = (r + 0.5 - cy) * aspect;
      for (let c = c0; c <= c1; c++) {
        const dx = c + 0.5 - cx, dp = Math.sqrt(dx * dx + dy * dy);
        if (dp >= R) continue;
        let d = dp;
        for (let it = 0; it < 4; it++) { const u = 1 - Math.min(1, d / R); d = dp - A * u * u; }
        const i = r * cols + c;
        if (d < 0.35) { e.tileC[i] = -1; e.tileA[i] = 0; e.glyph[i] = -1; e.glyphA[i] = 0; continue; }
        const f = d / (dp || 1);
        const sc = Math.round(cx + dx * f - 0.5), sr = Math.round(cy + (dy * f) / aspect - 0.5);
        if (sc < 0 || sr < 0 || sc >= cols || sr >= rows) continue;
        move(e, S, i, sr * cols + sc, Math.round((1 - dp / R) * 3 * k));
      }
    }
  }

  function ringsPass(e, S, t) {
    const { cols, rows, aspect } = e;
    for (let n = rings.length - 1; n >= 0; n--) {
      const rg = rings[n], p = (t - rg.t0) / RIP_LIFE;
      if (p >= 1) { rings.splice(n, 1); continue; }
      if (p < 0) continue;
      const rad = 0.5 + p * RIP_V * RIP_LIFE, amp = Math.pow(1 - p, 1.3), band = 1.7;
      const c0 = Math.max(0, Math.floor(rg.c - rad - band)), c1 = Math.min(cols - 1, Math.ceil(rg.c + rad + band));
      const r0 = Math.max(0, Math.floor(rg.r - (rad + band) / aspect)), r1 = Math.min(rows - 1, Math.ceil(rg.r + (rad + band) / aspect));
      for (let r = r0; r <= r1; r++) {
        const dy = (r + 0.5 - rg.r) * aspect;
        for (let c = c0; c <= c1; c++) {
          const dx = c + 0.5 - rg.c, d = Math.sqrt(dx * dx + dy * dy), off = Math.abs(d - rad);
          if (off >= band || d < 0.01) continue;
          const w = (1 - off / band) * amp, i = r * cols + c;
          const sc = Math.round(c - (dx / d) * 1.5), sr = Math.round(r - ((dy / d) * 1.5) / aspect);
          const j = sc >= 0 && sr >= 0 && sc < cols && sr < rows ? sr * cols + sc : -1;
          if (j >= 0 && (S.ga[j] || S.ta[j])) move(e, S, i, j, Math.round(w * 5));
          else if (w > 0.2) { e.glyph[i] = G.ring[Math.min(3, Math.floor(w * 4))]; e.glyphC[i] = red(0.45 + w * 0.55); e.glyphA[i] = Math.round(w * 7); }
        }
      }
    }
  }

  return {
    /* draw entry k's pose ahead of time (idle time): it uses e's buffers, which every frame rebuilds */
    prepare(e, k) { if (e.n) pose(e, k); },
    has(e, k) { return `${e.cols}x${e.rows}` === sizeKey && poses.has(entries[k].id); },
    /* show entry a turning into entry b, t of the way (0..1) */
    set(a, b, t) { from = a; to = b; q = t; },
    get state() { return { from, to, q }; },
    /* the pointer over the figure, in cells (fractional); leave() when it goes */
    pointer(c, r) { px = c; py = r; partT = 1; },
    leave() { partT = 0; },
    /* a poke at (c, r): a ring runs out from it */
    poke(c, r, t) { rings.push({ c, r, t0: t }); if (rings.length > 3) rings.shift(); },
    /* ease the clearing open or shut; true while anything is still moving at time t */
    step(dt, still) {
      part = still ? partT : part + (partT - part) * Math.min(1, dt * 10);
      if (Math.abs(part - partT) < 0.01) part = partT;
    },
    busy(t) { return Math.abs(part - partT) > 0.01 || rings.some((rg) => t - rg.t0 < RIP_LIFE); },
    get open() { return part > 0.01; },
    draw(e, t = 0) {
      if (!G.dot) { G.dot = gi('·'); G.lo = gi('▄'); G.hi = gi('▀'); G.bar = gi('│'); G.blk = gi('█'); G.ring = ['·', '+', '*', '+'].map(gi); }
      morph(e);
      if (part <= 0.01 && !rings.length) return;
      const S = snapshot(e);
      if (part > 0.01) parting(e, S);
      if (rings.length) ringsPass(e, S, t);
    },
  };
}
