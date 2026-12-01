/*
 * resume/figure.js: the figure that stands beside the resume.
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
 */

import { makeSpecimen } from '../../stage/scenes/specimen.js';
import { gi, red } from '../../field/engine.js';

export const STYLE = { research: 'diffuse', clinical: 'sweep', building: 'print', teaching: 'arc', school: 'stack', honors: 'flip' };
const LEVELS = 7;
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const hash = (i) => {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0; x ^= x >>> 16;
  return x / 4294967296;
};

export function createFigure(entries) {
  const specs = new Map(), poses = new Map(), pairs = new Map();
  let sizeKey = '';
  let from = 0, to = 0, q = 0;
  const G = {};

  const specOf = (k) => {
    const en = entries[k];
    let s = specs.get(en.id);
    if (!s) { s = makeSpecimen(en.motif, en.id); specs.set(en.id, s); }
    return s;
  };

  /* draw entry k once at this size and keep what every cell holds */
  const pose = (e, k) => {
    const key = `${e.cols}x${e.rows}`;
    if (key !== sizeKey) { poses.clear(); pairs.clear(); sizeKey = key; }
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

  return {
    /* show entry a turning into entry b, t of the way (0..1) */
    set(a, b, t) { from = a; to = b; q = t; },
    get state() { return { from, to, q }; },
    draw(e) {
      if (!G.dot) { G.dot = gi('·'); G.lo = gi('▄'); G.hi = gi('▀'); G.bar = gi('│'); G.blk = gi('█'); }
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
    },
  };
}
