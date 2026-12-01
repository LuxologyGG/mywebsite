/*
 * blueprint.js: the work plate. A drafting table: construction lines, a
 * crosshair that follows you with its coordinates, and the Homa bird (the real
 * mark from homa.bio) drafted in characters: outline strokes that follow the
 * curve, hatching inside, a dimension line underneath. Its eye drifts toward
 * the cursor. Click the bird to visit Homa.
 */

import { gi, grey, red } from '../../field/engine.js';
import { clamp, mix } from '../../field/sdf.js';
import { HOMA_PATHS, HOMA_VIEWBOX } from '../../content/homa-mark.js';
import { coverage, pathPainter, findHoles } from '../raster.js';

const STROKE = ['─', '╲', '│', '╱'];
const HATCH = [
  (c, r, o) => ((c - r + o) % 4 + 4) % 4 === 0 ? '╱' : '',
  (c, r, o) => ((c + r + o) % 4 + 4) % 4 === 0 ? '╲' : '',
  (c, r, o) => ((c + o) % 3 + 3) % 3 === 0 ? '│' : '',
  (c, r, o) => ((r + o) % 2 + 2) % 2 === 0 ? '─' : '',
  (c, r, o) => (((c + o) % 4 + 4) % 4 === 0 && r % 2 === 0) ? '+' : '',
];

export function blueprintScene({ onBird, onHover } = {}) {
  let bird = null, eye = null, hovered = false, hatch = 0, hatchT = 0, S = null;
  let lx = 0, ly = 0; // eye offset, in cells
  const G = {};

  const build = (st) => {
    const e = st.e, W = e.cols, H = e.rows;
    const rect = st.small
      ? { x: W * 0.16, y: H * 0.07, w: W * 0.68, h: H * 0.34 }
      : { x: W * 0.07, y: H * 0.15, w: W * 0.36, h: H * 0.68 };
    bird = coverage(rect, pathPainter(HOMA_PATHS, HOMA_VIEWBOX, e.aspect), 3);
    eye = findHoles(bird);
    if (eye) { eye.r = Math.sqrt(eye.n / Math.PI); eye.set = new Set(eye.cells); }
    G.dot = gi('·'); G.hl = gi('─'); G.vl = gi('│'); G.cross = gi('┼');
    G.stroke = STROKE.map(gi);
  };

  const at = (c, r) => {
    if (c < 0 || r < 0 || c >= bird.cols || r >= bird.rows) return 0;
    return bird.cov[r * bird.cols + c];
  };

  return {
    id: 'blueprint',
    lightR: 22,
    enter(st) { S = st; build(st); },
    resize(st) { build(st); },
    setHatch(i) { if (i !== hatch) { hatch = ((i % HATCH.length) + HATCH.length) % HATCH.length; hatchT = 0; S?.invalidate?.(); } },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const { cols, rows, aspect } = e;
      const hov = st.hit === 0;
      if (hov !== hovered) { hovered = hov; st.setHot(hov); onHover?.(hov); }
      hatchT = st.still ? 1 : Math.min(1, hatchT + dt * 2.5);

      // construction lines on the engine's own plate grid (its '+' crosses sit on these)
      const lineC = red(0.55);
      for (let r = 0; r < rows; r++) {
        const row = r * cols;
        const onH = r % 8 === 4;
        for (let c = 0; c < cols; c++) {
          const onV = c % 12 === 6;
          if (!onH && !onV) continue;
          e.put(row + c, -1, 0, onH && onV ? G.cross : onH ? G.hl : G.vl, lineC, onH && onV ? 0.3 : 0.12);
        }
      }

      // the bird
      if (bird && bird.box) {
        const { x: bx, y: by, box } = bird;
        // the eye leans toward the pointer
        let ex = 0, ey = 0;
        if (eye) {
          const wx = bx + eye.cx, wy = (by + eye.cy) * aspect;
          if (P.on) {
            const dx = P.x - wx, dy = P.y - wy, d = Math.hypot(dx, dy) || 1;
            const k = Math.min(1, d / 30) * eye.r * 0.38;
            ex = (dx / d) * k; ey = (dy / d) * k / aspect;
          }
          lx = mix(lx, ex, 0.12); ly = mix(ly, ey, 0.12);
        }
        const holeSet = eye ? eye.set : null;
        const ecx = eye ? eye.cx + lx : 0, ecy = eye ? eye.cy + ly : 0, er = eye ? eye.r * 0.96 : 0;
        const val = (c, r) => {
          let v = at(c, r);
          if (holeSet && holeSet.has(r * bird.cols + c)) v = 1; // fill the old eye
          if (eye) { const dx = c + 0.5 - ecx, dy = (r + 0.5 - ecy) * aspect; if (dx * dx + dy * dy < er * er * aspect) v = 0; }
          return v;
        };
        const offset = Math.floor(t * (hovered ? 6 : 1.2));
        const strokeC = red(0.95), hatchC = red(0.6);
        for (let r = box.r0 - 1; r <= box.r1 + 1; r++) {
          for (let c = box.c0 - 1; c <= box.c1 + 1; c++) {
            const v = val(c, r);
            if (v < 0.1) continue;
            const gc = bx + c, gr = by + r;
            if (gc < 0 || gr < 0 || gc >= cols || gr >= rows) continue;
            const i = gr * cols + gc;
            const edge = v < 0.85 || val(c + 1, r) < 0.3 || val(c - 1, r) < 0.3 || val(c, r + 1) < 0.3 || val(c, r - 1) < 0.3;
            // light from the cursor: strokes facing it burn brighter
            const wx = gc + 0.5, wy = (gr + 0.5) * aspect;
            const near = P.on ? clamp(1 - Math.hypot(P.x - wx, P.y - wy) / 18, 0, 1) : 0;
            if (edge) {
              const gx = val(c + 1, r) - val(c - 1, r), gy = (val(c, r + 1) - val(c, r - 1)) / aspect;
              let a = Math.atan2(gy, gx) + Math.PI / 2; // tangent
              a = ((a % Math.PI) + Math.PI) % Math.PI;
              const k = Math.round(a / (Math.PI / 4)) % 4;
              e.put(i, -1, 0, G.stroke[k], strokeC, clamp(0.72 + v * 0.2 + near * 0.3, 0, 1), 0);
            } else {
              const fn = HATCH[hatch];
              const ch = fn(c, r, offset);
              e.put(i, red(0.3), 0.05 + near * 0.06, ch ? gi(ch) : -1, hatchC, (0.32 + near * 0.4) * (0.4 + 0.6 * hatchT), 0);
            }
          }
        }
        // dimension line under the bird
        const dr = by + box.r1 + 3, d0 = bx + box.c0, d1 = bx + box.c1;
        if (dr < rows - 2) {
          const dc = grey(0.55);
          for (let c = d0; c <= d1; c++) {
            const ch = c === d0 || c === d1 ? '|' : c === d0 + 1 ? '<' : c === d1 - 1 ? '>' : '─';
            e.put(dr * cols + c, -1, 0, gi(ch), dc, 0.55);
          }
          const tag = ' homa · est. 2026 ';
          e.text(Math.round((d0 + d1) / 2 - tag.length / 2), dr, tag, grey(0.75), 0.9, grey(0.03), 1);
        }
      }

      // the crosshair, with its coordinates at the edges
      if (P.on && !P.touch) {
        const pc = Math.floor(P.x), pr = Math.floor(P.y / aspect);
        const cc = red(0.7);
        for (let r = 0; r < rows; r++) { const i = r * cols + pc; if (pc >= 0 && pc < cols && !e.glyphA[i] && Math.abs(r - pr) > 1) e.put(i, -1, 0, G.vl, cc, 0.2); }
        for (let c = 0; c < cols; c++) { const i = pr * cols + c; if (pr >= 0 && pr < rows && !e.glyphA[i] && Math.abs(c - pc) > 2) e.put(i, -1, 0, G.hl, cc, 0.2); }
        const xs = `x ${String(pc).padStart(3, '0')}`, ys = `y ${String(pr).padStart(3, '0')}`;
        e.text(pc + 2, Math.max(1, Math.round(st.small ? 3 : 7)), xs, grey(0.7), 0.85);
        e.text(2, pr - 1, ys, grey(0.7), 0.85);
      }
    },
    click(st, ev) {
      // test the tap itself: on touch the pointer is already gone by the time the click lands
      if (!(ev ? st.pick(...st.toWorld(ev.clientX, ev.clientY)) === 0 : hovered)) return false;
      st.e.drop(st.P.x, st.P.y, 3, 3);
      onBird?.();
      return true;
    },
  };
}
