/*
 * art.js: the record on the deck, as a 14 x 14 cell tile. The album art is
 * read once into 14 x 14 tones, and each cell is a tile in its tone with a
 * glyph pressed into it (the glyph sits at ~42% of the tile, toward the
 * background). A new record flips in row by row, like the board around it.
 * With nothing playing, or art that cannot be read, it is a vinyl at rest.
 * Poke it and it flips over again (a vinyl turns, so its glint moves).
 */

import { gi, grey } from '../../field/engine.js';
import { seedFrom } from '../../field/sdf.js';
import { reduced } from '../../core/util.js';

const N = 14, RAMP = ' .:-=+*#%@', ROW = 18, FRAME = 40;

/* a record seen from above: label, spindle, grooves, and two glints */
export function vinyl(seed = 0) {
  const out = new Float32Array(N * N).fill(-1);
  const glint = ((seed % 628) / 100);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const dx = c - 6.5, dy = r - 6.5, d = Math.hypot(dx, dy);
      if (d > 7.05) continue;
      let v;
      if (d < 0.8) v = 0.03;
      else if (d < 2.5) v = 0.78;
      else {
        v = 0.09 + (Math.floor(d) % 2 ? 0.05 : 0);
        v += Math.pow(Math.abs(Math.cos(Math.atan2(dy, dx) - glint)), 10) * 0.3;
      }
      out[r * N + c] = v;
    }
  }
  return out;
}

/* album art -> 14 x 14 tones, contrast stretched (throws if the image is not CORS-readable) */
function sample(img) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const w = img.naturalWidth, hh = img.naturalHeight, s = Math.min(w, hh);
  g.drawImage(img, (w - s) / 2, (hh - s) / 2, s, s, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const out = new Float32Array(N * N);
  let lo = 1, hi = 0;
  for (let k = 0; k < N * N; k++) {
    const L = (0.2126 * d[k * 4] + 0.7152 * d[k * 4 + 1] + 0.0722 * d[k * 4 + 2]) / 255;
    out[k] = L; if (L < lo) lo = L; if (L > hi) hi = L;
  }
  // (out is float32 and lo float64: the darkest cell can come out a hair below zero)
  const span = Math.max(0.12, hi - lo);
  for (let k = 0; k < N * N; k++) out[k] = 0.05 + 0.92 * Math.pow(Math.min(1, Math.max(0, (out[k] - lo) / span)), 0.9);
  return out;
}

export function createArt(el, { cells }) {
  let cur = vinyl(0), next = null, t0 = 0, key = 'vinyl:0', token = 0, isVinyl = true, turn = 0;

  function draw(e) {
    const light = e.isLight;
    const now = performance.now();
    const rows = Math.min(N, e.rows), cols = Math.min(N, e.cols);
    for (let r = 0; r < rows; r++) {
      let src = cur, frame = '';
      if (next) {
        const f = Math.floor((now - t0 - r * ROW) / FRAME);
        if (f >= 2) src = next; else if (f >= 0) frame = f === 0 ? '▀' : '▄';
      }
      for (let c = 0; c < cols; c++) {
        const i = r * e.cols + c;
        if (frame) { if (src[r * N + c] >= 0 || (next && next[r * N + c] >= 0)) e.put(i, -1, 0, gi(frame), grey(0.4), 0.85); continue; }
        const L = src[r * N + c];
        if (!(L >= 0)) continue;
        const tone = light ? 1 - L : L;
        const ch = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round(L * (RAMP.length - 1))))];
        e.put(i, grey(tone * 0.94 + 0.03), 1, gi(ch), grey(tone * 0.42), 0.9);
      }
    }
    if (next && now - t0 > (N - 1) * ROW + 2 * FRAME) { cur = next; next = null; cv.fps = 0; cv.invalidate(); }
  }

  const cv = cells(el, { cellW: 11, cellH: 11, fps: 0, draw, className: 'nw-art-cv' });

  const flip = (grid) => {
    if (reduced()) { cur = grid; next = null; cv.invalidate(); return; }
    next = grid; t0 = performance.now();
    cv.fps = 120;
  };

  return {
    /* show a record: an image url (album art) or nothing (a vinyl at rest) */
    show(url, name = '') {
      const k = url || `vinyl:${name}`;
      if (k === key) return;
      key = k;
      const my = ++token;
      isVinyl = !url;
      if (!url) { flip(vinyl(seedFrom(name))); return; }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.onload = () => {
        if (my !== token) return;
        let grid;
        try { grid = sample(img); } catch { grid = vinyl(seedFrom(name)); isVinyl = true; }
        flip(grid);
      };
      img.onerror = () => { if (my === token) { isVinyl = true; flip(vinyl(seedFrom(name))); } };
      img.src = url;
    },
    /* a poke: flip the record over again; a vinyl turns a little first */
    poke() {
      if (next || reduced()) return false;
      if (isVinyl) { turn += 157; flip(vinyl(seedFrom(key) + turn)); } else flip(cur);
      return true;
    },
    destroy() { token++; cv.destroy(); },
  };
}
