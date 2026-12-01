/*
 * writing/emblem.js: the small mark beside an essay's note, set in the
 * mono's own characters (see marks.js) on an event-driven CellCanvas. It is
 * drawn once per note and never moves.
 */

import { gi, grey } from '../../field/engine.js';
import { markFor, shapeOf, isDim } from './marks.js';

export function createEmblem(el, ctx, { align = 'left' } = {}) {
  let cur = null;
  const cv = ctx.cells(el, {
    cellW: 7, cellH: 11, fps: 0,
    draw(e) {
      if (!cur) return;
      const { lines, w, h } = shapeOf(cur);
      // the cells the box really shows (the canvas rounds up past its box)
      const cols = Math.floor(e.cssW / e.cellW + 0.01), rows = Math.floor(e.cssH / e.cellH + 0.01);
      const c0 = align === 'center' ? Math.max(0, Math.floor((cols - w) / 2)) : 0;
      const r0 = Math.max(0, Math.floor((rows - h) / 2));
      const ink = grey(0.82), soft = grey(0.42);
      for (let r = 0; r < h && r0 + r < rows; r++) {
        const chars = [...lines[r]];
        for (let c = 0; c < chars.length && c0 + c < cols; c++) {
          const ch = chars[c];
          if (ch === ' ') continue;
          e.put((r0 + r) * e.cols + c0 + c, -1, 0, gi(ch), isDim(ch) ? soft : ink, 1);
        }
      }
    },
  });
  return {
    show(post) {
      const id = markFor(post?.title || '');
      if (id === cur) return;
      cur = id;
      cv.invalidate();
    },
    /* draw a mark by its name (for checking them side by side) */
    mark(id) { cur = id; cv.invalidate(); },
    destroy() { cv.destroy(); },
  };
}
