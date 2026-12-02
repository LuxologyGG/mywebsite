/*
 * writing/glyphs.js: glyphs that move freely. The cell engine puts a glyph in
 * a cell; the toys in this room need glyphs that drift between cells, spin
 * and fly (the emblem's letters scattering, the paper plane, the page folding
 * into it). This is a small sprite sheet of Departure Mono glyphs in the
 * palette's colours, drawn with drawImage at any position and angle.
 *
 *   const g = glyphs();                    // one per room; rows are built on first use
 *   g.draw(ctx, '*', 'accent', x, y, { alpha, size, rot })   // x, y: device px, glyph centre
 *   (the context's transform must be the identity between draws; a turned glyph sets and resets it)
 *   g.refresh()                            // after a theme change
 *   g.warm([['ink', 1], ...])              // build sheets in idle time, one per idle callback
 *
 * size 1 is the site's 7 x 11 cell (11 px type), size 2 is 14 x 22 (22 px).
 */

import { CELL_FONT } from '../../stage/cells.js';

const TONES = ['ink', 'ink-2', 'ink-3', 'ink-4', 'accent', 'bg'];
const CHARS = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'
  + '·•°×─│╱╲┼╳◊░▒▓█▀▄▲△▼▽←↑→↓↗↘↙↖¤§¶♥■□▪▫✦✧★☆≈¯●○';

export function glyphs() {
  const index = new Map([...CHARS].map((ch, i) => [ch, i]));
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let colors = {};
  const sheets = new Map(); // `${tone}:${size}` -> { cv, cw, ch }

  const readColors = () => {
    const cs = getComputedStyle(document.documentElement);
    colors = Object.fromEntries(TONES.map((t) => [t, cs.getPropertyValue(`--${t}`).trim() || '#888']));
  };
  readColors();

  function sheet(tone, size) {
    const k = `${tone}:${size}`;
    let s = sheets.get(k);
    if (s) return s;
    const cw = Math.round(7 * size * dpr), ch = Math.round(11 * size * dpr);
    const cv = document.createElement('canvas');
    cv.width = CHARS.length * cw; cv.height = ch;
    const g = cv.getContext('2d');
    // the pixel face on whole pixels, the way the cell engine sets it (field/engine.js)
    const px = Math.min(ch, Math.round((cw * 11) / 7));
    g.font = `${px}px ${CELL_FONT}`;
    g.textBaseline = 'alphabetic';
    g.fillStyle = colors[tone] || colors.ink;
    const ox = Math.round((cw - px * 0.6364) / 2), base = Math.round(ch * 0.82);
    let i = 0;
    for (const c of CHARS) { if (c !== ' ') g.fillText(c, i * cw + ox, base); i++; }
    s = { cv, cw, ch };
    sheets.set(k, s);
    return s;
  }

  return {
    get dpr() { return dpr; },
    has: (ch) => index.has(ch),
    color: (tone) => colors[tone] || colors.ink,
    /* draw one glyph centred on (x, y) in device px */
    draw(ctx, ch, tone, x, y, { alpha = 1, size = 1, rot = 0, scale = 1 } = {}) {
      const i = index.get(ch);
      if (i === undefined || ch === ' ' || alpha <= 0.01) return;
      const s = sheet(tone, size);
      ctx.globalAlpha = alpha > 1 ? 1 : alpha;
      if (rot || scale < 0.97 || scale > 1.03) {
        const c = Math.cos(rot) * scale, n = Math.sin(rot) * scale;
        ctx.setTransform(c, n, -n, c, x, y);
        ctx.drawImage(s.cv, i * s.cw, 0, s.cw, s.ch, -s.cw / 2, -s.ch / 2, s.cw, s.ch);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        ctx.drawImage(s.cv, i * s.cw, 0, s.cw, s.ch, Math.round(x - s.cw / 2), Math.round(y - s.ch / 2), s.cw, s.ch);
      }
    },
    /* a run of glyphs from its left edge, one cell apart (size 1: 7 px) */
    text(ctx, str, tone, x, y, opts = {}) {
      const step = 7 * (opts.size || 1) * dpr;
      let k = 0;
      for (const c of str) { this.draw(ctx, c, tone, x + (k + 0.5) * step, y, opts); k++; }
    },
    refresh() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      readColors();
      sheets.clear();
    },
    /* make sheets ahead of need, one per idle moment, so the first frame that wants them does not pay; returns a cancel */
    warm(list) {
      const ric = window.requestIdleCallback || ((fn) => setTimeout(fn, 50));
      const cic = window.cancelIdleCallback || clearTimeout;
      let i = 0, id = 0;
      const next = () => { id = ric(() => { if (i < list.length) { sheet(list[i][0], list[i][1]); i++; next(); } }, { timeout: 2000 }); };
      next();
      return () => cic(id);
    },
  };
}
