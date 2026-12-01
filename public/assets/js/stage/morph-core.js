/*
 * morph-core.js: cells lift off, scramble through random glyphs in flight, and
 * land as something else. The stage uses it between rooms; the resume uses it
 * between entries. Matching is by angle around a centre, so one shape seems to
 * pour into the next instead of cross-fading.
 */

import { gi, grey } from '../field/engine.js';
import { clamp, ease, mix, rng } from '../field/sdf.js';

const SCRAMBLE = '.:-=+*#%@/\\|<>01';
const SCR = [];

/* Every visible cell in the buffers right now (optionally only inside a box). */
export function snapshot(e, box = null) {
  const out = [];
  const c0 = box ? Math.max(0, box.c0) : 0, c1 = box ? Math.min(e.cols - 1, box.c1) : e.cols - 1;
  const r0 = box ? Math.max(0, box.r0) : 0, r1 = box ? Math.min(e.rows - 1, box.r1) : e.rows - 1;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * e.cols + c;
      if (!e.tileA[i] && !e.glyphA[i]) continue;
      out.push({ c, r, tileC: e.tileC[i], tileA: e.tileA[i], glyph: e.glyph[i], glyphC: e.glyphC[i], glyphA: e.glyphA[i] });
    }
  }
  return out;
}

/* Pair up two snapshots. `dir` (-1, 0, 1) sweeps the departures sideways. */
export function makeMorph(from, to, { cx, cy, aspect, seed = 7, dir = 0, cols = 100, dur = 0.85 } = {}) {
  const r = rng(seed);
  const key = (p) => {
    p.a = Math.atan2((p.r - cy) * aspect, p.c - cx);
    p.d = Math.hypot(p.c - cx, (p.r - cy) * aspect);
    return p;
  };
  from = from.map(key).sort((p, q) => p.a - q.a || p.d - q.d);
  to = to.map(key).sort((p, q) => p.a - q.a || p.d - q.d);
  const n = Math.max(from.length, to.length);
  const ps = new Array(n);
  for (let k = 0; k < n; k++) {
    const a = from.length ? from[Math.floor((k / n) * from.length)] : null;
    const b = to.length ? to[Math.floor((k / n) * to.length)] : null;
    const src = a || { c: b.c + r.range(-18, 18), r: b.r + r.range(-10, 10), tileA: 0, glyphA: 0, tileC: b.tileC, glyph: b.glyph, glyphC: b.glyphC };
    const dst = b || { c: a.c + r.range(-24, 24), r: a.r + r.range(-14, 14), tileA: 0, glyphA: 0, tileC: a.tileC, glyph: -1, glyphC: a.glyphC, gone: true };
    // a sideways sweep: cells on the leading edge leave first
    const sweep = dir ? clamp((dir > 0 ? src.c / cols : 1 - src.c / cols), 0, 1) * 0.3 : (k / n) * 0.16;
    ps[k] = { x0: src.c, y0: src.r, x1: dst.c, y1: dst.r, delay: r() * 0.22 + sweep, bend: r.range(-6, 6), src, dst };
  }
  return { ps, t: 0, dur };
}

const prog = (m, p) => ease.inOut(clamp((m.t - p.delay) / m.dur, 0, 1));

/* Draw one frame of the morph into the (already cleared) buffers. True when done. */
export function drawMorph(e, m, dt, { alpha = 1 } = {}) {
  if (!SCR.length) for (const ch of SCRAMBLE) SCR.push(gi(ch));
  m.t += dt;
  let done = true;
  const pale = grey(0.85);
  for (const p of m.ps) {
    const k = prog(m, p);
    if (k < 1) done = false;
    const bend = Math.sin(k * Math.PI) * p.bend;
    const c = Math.round(mix(p.x0, p.x1, k) + bend * 0.4), rr = Math.round(mix(p.y0, p.y1, k) + bend * 0.25);
    if (c < 0 || rr < 0 || c >= e.cols || rr >= e.rows) continue;
    const i = rr * e.cols + c;
    const src = k < 0.5 ? p.src : p.dst;
    const fade = (p.dst.gone ? 1 - k : p.src.tileA === 0 && p.src.glyphA === 0 ? k : 1) * alpha;
    if (k > 0.02 && k < 0.98) {
      e.put(i, src.tileA ? src.tileC : -1, (src.tileA / 7) * 0.45 * fade, SCR[(Math.random() * SCR.length) | 0], pale, 0.85 * fade);
    } else {
      e.put(i, src.tileA ? src.tileC : -1, (src.tileA / 7) * fade, src.glyph >= 0 ? src.glyph : -1, src.glyphC, (src.glyphA / 7) * fade);
    }
  }
  return done && m.t > m.dur + 0.4;
}
