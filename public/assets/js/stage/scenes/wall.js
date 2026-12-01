/*
 * wall.js: the guestbook plate. Plaster, a few hairline cracks, and the names
 * of people who signed, written across the wall in large italic characters.
 * When someone signs while you are here, their name writes itself in, left to
 * right, in the accent colour.
 */

import { gi, grey, red, RAMP } from '../../field/engine.js';
import { clamp, hash2, noise2, rng, seedFrom } from '../../field/sdf.js';
import { coverage, textPainter } from '../raster.js';

export function wallScene() {
  let names = [], sigs = [], st0 = null;
  const RG = [...RAMP].map((ch) => gi(ch));
  const G = {};

  const place = (st) => {
    const e = st.e, W = e.cols, H = e.rows;
    st0 = st;
    G.crack = [gi('╱'), gi('╲'), gi('│'), gi('─')]; G.dust = gi('░');
    sigs = [];
    const max = st.small ? 4 : 7;
    names.slice(0, max).forEach((n, k) => {
      const r = rng(seedFrom(`sig:${n.id}`));
      const w = Math.min(W * (st.small ? 0.7 : 0.32), Math.max(10, n.name.length * (st.small ? 3.2 : 4.2)));
      const h = st.small ? H * 0.07 : H * 0.12;
      // keep the middle column (where the notes are) mostly clear on desktop
      const side = k % 2 === 0 ? 0 : 1;
      const x = st.small ? r.range(2, W - w - 2) : side ? r.range(W * 0.66, W - w - 2) : r.range(2, W * 0.34 - w);
      const y = r.range(H * 0.12, H * 0.84 - h);
      const res = coverage({ x, y, w, h }, textPainter(n.name, e.aspect, { italic: true, fill: 0.94 }), 3);
      sigs.push({ ...n, res, reveal: n.fresh ? 0 : 1, fresh: !!n.fresh });
    });
  };

  return {
    id: 'wall',
    lightR: 26,
    dim: 0.9,
    enter(st) { place(st); },
    resize(st) { place(st); },
    /* [{ id, name, fresh }] newest first */
    setNames(list) { names = list.filter((n) => n.name && n.name !== 'anonymous'); if (st0) { place(st0); st0.invalidate?.(); } },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const { cols, rows, aspect } = e;
      // plaster: a sparse grain and three hairline cracks
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = hash2(c * 7, r * 13);
          if (h > 0.985) e.put(r * cols + c, -1, 0, G.dust, grey(0.4), 0.18);
        }
      }
      for (let k = 0; k < 3; k++) {
        const rr = rng(1000 + k);
        let c = rr.range(0, cols), r = rr.range(0, rows);
        for (let s = 0; s < 26; s++) {
          const dir = rr.int(0, 3);
          const dc = dir === 0 ? 1 : dir === 1 ? -1 : 0, dr = dir === 3 ? 0 : 1;
          c += dc; r += dr;
          const i = Math.floor(r) * cols + Math.floor(c);
          if (r >= 0 && r < rows && c >= 0 && c < cols) e.put(i, -1, 0, G.crack[dir === 0 ? 1 : dir === 1 ? 0 : 2], grey(0.45), 0.22);
        }
      }
      // signatures
      for (const s of sigs) {
        s.reveal = st.still ? 1 : Math.min(1, s.reveal + dt * (s.fresh ? 0.55 : 2));
        const { res } = s;
        if (!res.box) continue;
        const { box, cols: rc, x: ox, y: oy, cov } = res;
        const span = box.c1 - box.c0 + 1;
        for (let r = box.r0; r <= box.r1; r++) {
          for (let c = box.c0; c <= box.c1; c++) {
            if ((c - box.c0) / span > s.reveal) continue;
            const v = cov[r * rc + c];
            if (v < 0.18) continue;
            const gc = ox + c, gr = oy + r;
            if (gc < 0 || gr < 0 || gc >= cols || gr >= rows) continue;
            const wx = gc + 0.5, wy = (gr + 0.5) * aspect;
            const near = P.on ? clamp(1 - Math.hypot(P.x - wx, P.y - wy) / 14, 0, 1) : 0;
            const n = noise2(gc * 0.4, gr * 0.5 + t * 0.1);
            const idx = clamp(Math.floor((v * 0.7 + n * 0.35) * (RG.length - 1)), 1, RG.length - 1);
            const fresh = s.fresh && s.reveal < 1;
            e.put(gr * cols + gc, -1, 0, RG[idx], fresh || near > 0.3 ? red(0.5 + near * 0.5) : grey(0.55 + near * 0.3), (0.38 + near * 0.5) * (fresh ? 1.4 : 1), 0);
          }
        }
        if (s.fresh && s.reveal >= 1) s.fresh = false;
      }
    },
  };
}
