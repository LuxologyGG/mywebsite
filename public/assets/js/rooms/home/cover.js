/*
 * home/cover.js: the record that is playing, as cells. The cover is read once,
 * small (it is a cross-origin picture, so it is loaded with crossOrigin and
 * its pixels are only readable when its host allows it), into tiles in its own
 * colours with a glyph pressed into each one, like the rest of the site's
 * ASCII, and into a swatch: its loudest colour and its biggest one, which the
 * page borrows while it plays (theme/palettes.js tint()).
 *
 *   const img = await loadCover(url)
 *   const art = readCover(img, 32)        -> { n, rgb, lum, detail, swatch } or null (not readable)
 *   const cv = coverCells(el, { n: 32, cell: 14, glyphs: true })
 *   cv.show(art, { print: true })         a row at a time, like the board (vinyl(): a record at rest)
 *   cv.destroy()
 */

import { addSurface } from '../../field/loop.js';
import { reduced } from '../../core/util.js';
import { CELL_FONT } from '../../stage/cells.js';

const RAMP = ' .·:-=+*#%@';
const ROW_MS = 20, FRAME_MS = 46; // the print: each row flaps (top halves, bottom halves) then lands, a row every ROW_MS

export function loadCover(url, { timeout = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // a cover that never answers is no cover: the record shows instead
    const t = setTimeout(() => { img.onload = img.onerror = null; img.src = ''; reject(new Error('cover timeout')); }, timeout);
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => { clearTimeout(t); resolve(img); });
    img.onerror = () => { clearTimeout(t); reject(new Error('cover')); };
    img.src = url;
  });
}

/* a record seen from above, in greys: what shows when there is no cover to read */
export function vinyl(n = 12) {
  const rgb = new Uint8ClampedArray(n * n * 3), L = new Float32Array(n * n).fill(-1);
  const c = (n - 1) / 2;
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) {
      const d = Math.hypot(k - c, r - c) / (n / 2);
      if (d > 1.02) continue;
      const v = d < 0.12 ? 0.05 : d < 0.36 ? 0.7 : 0.12 + (Math.floor(d * n) % 2 ? 0.06 : 0) + Math.pow(Math.abs(Math.cos(Math.atan2(r - c, k - c) - 0.8)), 12) * 0.32;
      const i = r * n + k;
      L[i] = v;
      rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = Math.round(v * 255);
    }
  }
  return { n, rgb, lum: L, swatch: null, vinyl: true };
}

/* the cover as n x n tiles, and its swatch; null when the host does not let us read its pixels */
export function readCover(img, n = 32) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const w = img.naturalWidth || n, hh = img.naturalHeight || n, s = Math.min(w, hh);
  g.drawImage(img, (w - s) / 2, (hh - s) / 2, s, s, 0, 0, n, n);
  let d;
  try { d = g.getImageData(0, 0, n, n).data; } catch { return null; } // tainted: no CORS
  const N = n * n, rgb = new Uint8ClampedArray(N * 3), L = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    rgb[i * 3] = d[i * 4]; rgb[i * 3 + 1] = d[i * 4 + 1]; rgb[i * 3 + 2] = d[i * 4 + 2];
    L[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  }
  // how much is going on around each cell: flat colour gets a faint dot, edges and detail get ink
  const detail = new Float32Array(N);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let s = 0, k = 0;
      for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= n || rr >= n) continue;
        s += L[rr * n + cc]; k++;
      }
      detail[r * n + c] = Math.abs(L[r * n + c] - s / k);
    }
  }
  return { n, rgb, lum: L, detail, swatch: swatchOf(rgb, N) };
}

const hex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

/* the loudest colour (chroma, with a sliver of the cover at least) and the biggest one (area; the
 * greys count as one colour). A grey cover is flat: it lends a tint but keeps the site's accent. */
function swatchOf(rgb, N) {
  const bins = Array.from({ length: 12 }, () => ({ n: 0, w: 0, r: 0, g: 0, b: 0, ar: 0, ag: 0, ab: 0 }));
  const grey = { n: 0, r: 0, g: 0, b: 0 };
  for (let i = 0; i < N; i++) {
    const r = rgb[i * 3] / 255, g = rgb[i * 3 + 1] / 255, b = rgb[i * 3 + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn, l = (mx + mn) / 2;
    if (c < 0.1 || l < 0.05 || l > 0.97) { grey.n++; grey.r += r; grey.g += g; grey.b += b; continue; }
    const hp = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
    const B = bins[Math.floor(hp * 2) % 12];
    const w = c * c * c * (1 - Math.min(0.9, Math.abs(l - 0.52) * 1.5));
    B.n++; B.w += w; B.r += r * w; B.g += g * w; B.b += b * w; B.ar += r; B.ag += g; B.ab += b;
  }
  const near = (k, f) => f(bins[k]) + 0.5 * (f(bins[(k + 11) % 12]) + f(bins[(k + 1) % 12]));
  const loud = [];
  let big = -1, bigN = grey.n;
  for (let k = 0; k < 12; k++) {
    if (bins[k].n >= Math.max(3, N * 0.012)) loud.push({ k, s: near(k, (B) => B.w) });
    const an = near(k, (B) => B.n);
    if (an > bigN) { bigN = an; big = k; }
  }
  let wash;
  if (big < 0) wash = grey.n ? hex((grey.r / grey.n) * 255, (grey.g / grey.n) * 255, (grey.b / grey.n) * 255) : '#808080';
  else { const B = bins[big]; wash = hex((B.ar / B.n) * 255, (B.ag / B.n) * 255, (B.ab / B.n) * 255); }
  if (!loud.length) return { accent: wash, accents: [wash], wash, flat: true };
  // the loudest few (each: its bin and half of each neighbour, weighted by loudness), loudest first;
  // the palette picks whichever reads on its background with the least change
  loud.sort((x, y) => y.s - x.s);
  const accents = [];
  for (const { k, s: sc } of loud) {
    if (accents.length >= 3 || sc < loud[0].s * 0.22) break;
    if (accents.some((x) => Math.min(Math.abs(x.k - k), 12 - Math.abs(x.k - k)) < 2)) continue; // another hue, not a neighbour
    let r = 0, g = 0, b = 0, w = 0;
    for (const [kk, f] of [[k, 1], [(k + 11) % 12, 0.5], [(k + 1) % 12, 0.5]]) { const B = bins[kk]; r += B.r * f; g += B.g * f; b += B.b * f; w += B.w * f; }
    accents.push({ k, hex: hex((r / w) * 255, (g / w) * 255, (b / w) * 255) });
  }
  const meanC = bins[loud[0].k].w / Math.max(1, bins[loud[0].k].n);
  return { accent: accents[0].hex, accents: accents.map((x) => x.hex), wash, flat: meanC < 0.006 };
}

/* ── the cells: tiles in the cover's colours with the mosaic's gaps, a glyph pressed into each ── */
export function coverCells(el, { n = 32, cell = 14, glyphs = true, className = '' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = `h-cover-cv ${className}`.trim();
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);
  const g = canvas.getContext('2d');
  let dpr = 1, cw = cell, gap = 1, size = cell * n, px = 0;
  let cur = null, next = null, t0 = 0, dead = false, size0 = -1;

  function fit() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    cw = Math.max(1, Math.round(cell * dpr));
    gap = Math.max(1, Math.round(dpr * 0.75));
    // the pixel font only at whole multiples of its 11 px size (crisp), and only if one fits in a tile
    px = glyphs ? Math.floor((cw - gap) / 11) * 11 : 0;
    size = cw * n;
    if (size === size0) return;
    size0 = size;
    canvas.width = canvas.height = size;
    canvas.style.width = canvas.style.height = `${(size / dpr).toFixed(2)}px`;
  }
  fit();

  /* one row of a cover, or a flap over it (the top half of each tile, then the bottom half) */
  function row(art, r, frame) {
    const y = r * cw;
    g.clearRect(0, y, size, cw);
    if (frame) {
      const t = cw - gap, half = Math.round(t / 2);
      g.fillStyle = document.documentElement.dataset.theme === 'light' ? 'rgba(20,20,18,.5)' : 'rgba(240,238,230,.5)';
      for (let c = 0; c < n; c++) g.fillRect(c * cw, frame === 1 ? y : y + half, t, frame === 1 ? half : t - half);
      return;
    }
    if (!art) return;
    const k0 = r * art.n * 3;
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (art.lum[i] < 0) continue;
      const R = art.rgb[k0 + c * 3], G = art.rgb[k0 + c * 3 + 1], B = art.rgb[k0 + c * 3 + 2];
      g.fillStyle = `rgb(${R},${G},${B})`;
      g.fillRect(c * cw, y, cw - gap, cw - gap);
    }
    if (!px) return;
    g.font = `${px}px ${CELL_FONT}`;
    g.textBaseline = 'alphabetic';
    for (let c = 0; c < n; c++) {
      const i = r * n + c, L = art.lum[i];
      if (L < 0) continue;
      // the glyph: denser where the picture has detail; pressed into the tile, dark on light, light on dark
      const dv = art.detail ? 0.16 + art.detail[i] * 3.4 : L;
      const ch = RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round(dv * (RAMP.length - 1))))];
      const R = art.rgb[k0 + c * 3], G = art.rgb[k0 + c * 3 + 1], B = art.rgb[k0 + c * 3 + 2];
      const to = L > 0.5 ? 0 : 255, k = L > 0.5 ? 0.3 : 0.24;
      g.fillStyle = `rgb(${Math.round(R + (to - R) * k)},${Math.round(G + (to - G) * k)},${Math.round(B + (to - B) * k)})`;
      g.fillText(ch, c * cw + Math.round((cw - gap - px * 0.6364) / 2), y + Math.round((cw - gap) * 0.8));
    }
  }
  const whole = (art) => { for (let r = 0; r < n; r++) row(art, r, ''); };

  const surf = addSurface(canvas, tick, { fps: 60 });
  surf.pause();
  const done = new Set();
  function tick() {
    if (dead || !next) { surf.pause(); return; }
    const now = performance.now();
    let all = true;
    for (let r = 0; r < n; r++) {
      const f = Math.floor((now - t0 - r * ROW_MS) / FRAME_MS);
      if (f >= 2) { if (!done.has(r)) { done.add(r); row(next.art, r, ''); } continue; }
      all = false;
      if (f >= 0) row(null, r, f + 1);
    }
    if (all) { cur = next.art; const cb = next.cb; next = null; done.clear(); surf.pause(); cb?.(); }
  }

  return {
    canvas,
    get art() { return next?.art || cur; },
    /* show a cover (art from readCover or vinyl()); print: a row at a time */
    show(art, { print = false, onDone } = {}) {
      if (dead) return;
      fit();
      if (!print || reduced()) { next = null; done.clear(); surf.pause(); cur = art; whole(art); onDone?.(); return; }
      next = { art, cb: onDone }; done.clear(); t0 = performance.now();
      surf.resume();
    },
    destroy() { dead = true; surf.remove(); canvas.remove(); },
  };
}
