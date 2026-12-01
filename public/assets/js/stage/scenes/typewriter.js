/*
 * typewriter.js: the writing plate. Ruled paper with a red margin, and one
 * giant drop cap set in characters. Hover an essay and the cap dissolves into
 * that essay's first letter.
 */

import { gi, grey, red, RAMP } from '../../field/engine.js';
import { clamp, hash2, noise2 } from '../../field/sdf.js';
import { coverage, textPainter } from '../raster.js';

export function typewriterScene({ letter = '¶' } = {}) {
  let rect = null, cur = null, prev = null, k = 1, want = letter, have = null;
  let margin = 0, S = null;
  const RG = [...RAMP].map((ch) => gi(ch));
  const cache = new Map();

  const layout = (st) => {
    const e = st.e, W = e.cols, H = e.rows;
    rect = st.small ? { x: W * 0.58, y: H * 0.045, w: W * 0.38, h: H * 0.17 } : { x: W * 0.6, y: H * 0.1, w: W * 0.34, h: H * 0.7 };
    margin = Math.round(st.small ? W * 0.05 : W * 0.085);
    cache.clear();
    have = null;
  };
  const glyphCov = (st, ch) => {
    if (!cache.has(ch)) cache.set(ch, coverage(rect, textPainter(ch, st.e.aspect, { italic: /[a-z]/.test(ch), fill: 0.96 }), 3));
    return cache.get(ch);
  };

  return {
    id: 'typewriter',
    lightR: 24,
    enter(st) { S = st; layout(st); },
    resize(st) { layout(st); },
    setLetter(ch) { want = (ch || '¶').slice(0, 1); S?.invalidate?.(); },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const { cols, rows, aspect } = e;
      if (want !== have) {
        prev = cur; cur = glyphCov(st, want); have = want; k = prev ? 0 : 1;
      }
      k = st.still ? 1 : Math.min(1, k + dt * 2.4);

      // ruled paper: a line every third row, the margin in the accent
      const ruleC = grey(0.5);
      for (let r = 3; r < rows; r += 3) {
        const row = r * cols;
        for (let c = margin + 1; c < cols; c += 1) if ((c + r) % 2 === 0) e.put(row + c, -1, 0, gi('_'), ruleC, 0.07);
      }
      for (let r = 0; r < rows; r++) e.put(r * cols + margin, -1, 0, gi('│'), red(0.75), 0.32);

      // the drop cap, in ink characters, dissolving from the last letter
      const drawCov = (res, alpha, dissolve, sign) => {
        if (!res || !res.box) return;
        const { box, cols: rc, x: ox, y: oy, cov } = res;
        for (let r = box.r0; r <= box.r1; r++) {
          for (let c = box.c0; c <= box.c1; c++) {
            const v = cov[r * rc + c];
            if (v < 0.12) continue;
            const gc = ox + c, gr = oy + r;
            if (gc < 0 || gr < 0 || gc >= cols || gr >= rows) continue;
            const h = hash2(gc, gr);
            if (sign > 0 ? h > dissolve : h < 1 - dissolve) continue;
            const n = noise2(gc * 0.3 + t * 0.15, gr * 0.4);
            const wx = gc + 0.5, wy = (gr + 0.5) * aspect;
            const near = P.on ? clamp(1 - Math.hypot(P.x - wx, P.y - wy) / 16, 0, 1) : 0;
            const idx = clamp(Math.floor((v * 0.75 + n * 0.3) * (RG.length - 1)), 1, RG.length - 1);
            e.put(gr * cols + gc, v > 0.6 ? grey(0.12 + near * 0.1) : -1, 0.5, RG[idx], near > 0.2 ? red(0.4 + near * 0.6) : grey(0.62 + near * 0.3), alpha * (0.5 + near * 0.5), 0);
          }
        }
      };
      if (prev && k < 1) drawCov(prev, 0.7, 1 - k, 1);
      drawCov(cur, 0.7, k, 1);
    },
  };
}
