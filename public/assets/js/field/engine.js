/*
 * engine.js: the character-cell renderer under every ASCII surface on the site.
 *
 * The screen is a grid of cells. Each frame, specimens write into per-cell
 * buffers (a tile colour, a glyph, alphas) and the renderer flushes them in a
 * handful of batched calls: tiles grouped by colour into single paths, glyphs
 * blitted from a pre-rendered atlas grouped by alpha. That keeps ~10k cells
 * well inside a 60fps budget on a laptop.
 *
 * Lighting is the noir part. A light (the cursor, when there is one) shades
 * every specimen: edges facing it brighten, edges facing away fall into the
 * dark, and anything near it gets a pool of lit dust behind it. Light skin gets
 * sparse glyphs, shadowed skin dense ones (technique after ascii-koi, MIT).
 */

import { clamp, hash2, noise2 } from './sdf.js';
import { GLBackend } from './gl.js';

export const M = {
  NONE: 0, BODY: 1, DARK: 2, RED: 3, LINE: 4, GLOW: 5, FAINT: 6,
  WHITE: 7, RLINE: 8, MID: 9, RGLOW: 10, DOTS: 11, KNOCK: 12,
};

const BASE = []; // base tone per material for mosaic materials
BASE[M.BODY] = 0.62; BASE[M.DARK] = 0.17; BASE[M.RED] = 0.72; BASE[M.WHITE] = 0.9; BASE[M.MID] = 0.4;

const MOSAIC = new Uint8Array(16);
[M.BODY, M.DARK, M.RED, M.WHITE, M.MID].forEach((m) => (MOSAIC[m] = 1));

export const RAMP = ' .·:-=+*#%@';
const STROKE_ASCII = ['-', '\\', '|', '/'];
const STROKE_BOX = ['─', '╲', '│', '╱'];
const EXTRA = '·•°×─│╱╲┼╳○●◊░▒▓█▀▄▲△▼▽←↑→↓¤§¶♥φ■□▪▫';

export const THEMES = {
  dark: { mode: 'dark', bg: '#060606', lit: '#141412', fg: '#f2f0e9', red: '#ff4b36', grid: 0.075, shadow: '#000000' },
  light: { mode: 'light', bg: '#ecebe5', lit: '#f8f7f2', fg: '#121210', red: '#c4180f', grid: 0.11, shadow: '#b9b8b1' },
};

/* The site picks a palette per visit (see theme/palettes.js) and registers it
 * here under its own name; "red" is whatever the palette's accent is. */
export function registerTheme(name, def) { THEMES[name] = def; return name; }
const currentThemeName = () => document.documentElement.dataset.engineTheme || document.documentElement.dataset.theme || 'dark';

const GREYS = 16, REDS = 8, COLORS = GREYS + REDS;
export const grey = (t) => clamp(Math.round(t * (GREYS - 1)), 0, GREYS - 1);
export const red = (t) => GREYS + clamp(Math.round(t * (REDS - 1)), 0, REDS - 1);
const ALPHAS = 8; // alpha levels 0..7 (0 = invisible)
const alphaLevel = (a) => clamp(Math.round(a * (ALPHAS - 1)), 0, ALPHAS - 1);

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

export function paletteFor(themeName) {
  const th = THEMES[themeName] || THEMES.dark;
  const out = [];
  for (let i = 0; i < GREYS; i++) {
    const t = 0.06 + 0.94 * Math.pow(i / (GREYS - 1), 1.15);
    out.push(mixHex(th.bg, th.fg, t));
  }
  for (let i = 0; i < REDS; i++) out.push(mixHex(th.bg, th.red, 0.22 + 0.78 * (i / (REDS - 1))));
  return out;
}

/* ── glyph atlas: every glyph in every palette colour, shared between canvases ── */
const atlasCache = new Map();
export function resetAtlases() { atlasCache.clear(); }
let glyphList = null;
const glyphIndex = new Map();

function buildGlyphList() {
  if (glyphList) return glyphList;
  const set = new Set();
  for (let c = 32; c < 127; c++) set.add(String.fromCharCode(c));
  for (const ch of EXTRA) set.add(ch);
  glyphList = [...set];
  glyphList.forEach((ch, i) => glyphIndex.set(ch, i));
  return glyphList;
}
export function gi(ch) {
  buildGlyphList();
  const i = glyphIndex.get(ch);
  return i === undefined ? glyphIndex.get('?') : i;
}

function getAtlas(cw, ch, theme, fontFamily) {
  const key = `${cw}x${ch}:${theme}:${fontFamily}`;
  if (atlasCache.has(key)) return atlasCache.get(key);
  const list = buildGlyphList();
  const pal = paletteFor(theme);
  const cv = document.createElement('canvas');
  cv.width = list.length * cw;
  cv.height = COLORS * ch;
  const g = cv.getContext('2d');
  // Departure Mono is a pixel font on a 7 px advance / 11 px grid: set it at a
  // size that lands on whole pixels and draw from integer positions so it stays crisp
  const pixel = /Departure/.test(fontFamily);
  if (pixel) {
    const px = Math.min(ch, Math.round((cw * 11) / 7)); // 14 px cell -> 22 px type at 2x, exactly
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `${px}px ${fontFamily}`;
    const ox = Math.round((cw - px * 0.6364) / 2), base = Math.round(ch * 0.82);
    for (let c = 0; c < COLORS; c++) {
      g.fillStyle = pal[c];
      for (let i = 0; i < list.length; i++) g.fillText(list[i], i * cw + ox, c * ch + base);
    }
  } else {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${Math.round(ch * 0.8)}px ${fontFamily}`;
    for (let c = 0; c < COLORS; c++) {
      g.fillStyle = pal[c];
      for (let i = 0; i < list.length; i++) g.fillText(list[i], i * cw + cw / 2, c * ch + ch * 0.54);
    }
  }
  const atlas = { canvas: cv, pal };
  atlasCache.set(key, atlas);
  return atlas;
}

/* Scratch sample objects. A motif's sample() writes d (signed distance), m
 * (material), and optionally l (tone override 0..1), g (glyph char). */
const O = { d: 0, m: 0, l: -1, g: '' };
const O2 = { d: 0, m: 0, l: -1, g: '' };
function resetO(o) { o.d = 1e9; o.m = 0; o.l = -1; o.g = ''; }

export class AsciiCanvas {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.transparent = !!opts.transparent;
    this.glb = null;
    if (opts.webgl && !/[?&]gl=0/.test(location.search)) {
      try { this.glb = new GLBackend(canvas, this.transparent); } catch { this.glb = null; }
      // the cell buffers still hold the last frame, so a restored context can
      // repaint at once (a still or paused surface would otherwise stay blank)
      if (this.glb) this.glb.onRestore = () => { if (this.n) this.render(); };
    }
    this.ctx = this.glb ? null : canvas.getContext('2d', { alpha: this.transparent });
    // requested cell size in CSS px; resize() settles the real one (see there)
    this.baseW = opts.cellW || 10;
    this.baseH = opts.cellH || 12;
    this.cellW = this.baseW;
    this.cellH = this.baseH;
    this.maxDpr = opts.maxDpr || 2;
    this.theme = opts.theme && THEMES[opts.theme] ? opts.theme : currentThemeName();
    this.font = opts.font || '"Departure Mono", ui-monospace, Menlo, monospace';
    this.ink = opts.ink || 'ascii';
    this.grid = opts.grid !== false;
    this.ripples = !!opts.ripples;
    this.light = { x: 0, y: 0, on: false, r: 26, k: 0 };
    this.time = 0;
    this.cols = 0; this.rows = 0;
    this.aspect = this.cellH / this.cellW;
    this.dim = 1; // global brightness multiplier (scroll dimming)
  }

  get isLight() { return (THEMES[this.theme] || THEMES.dark).mode === 'light'; }

  setTheme(name) {
    this.theme = THEMES[name] ? name : currentThemeName();
    this._atlas = null;
    this._gridCanvas = null;
  }

  resize(cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.dpr = dpr;
    this.cssW = cssW; this.cssH = cssH;
    // A cell is a whole number of device pixels so glyphs stay crisp. At a
    // fractional ratio (125%, 175%) that makes its CSS size fractional too:
    // 10px asked becomes 13 device px = 10.4 CSS px. Everything that maps
    // pointer or layout px to cells reads cellW/cellH, so they must be the
    // real size, not the requested one.
    this.cw = Math.max(1, Math.round(this.baseW * dpr));
    this.ch = Math.max(1, Math.round(this.baseH * dpr));
    this.cellW = this.cw / dpr;
    this.cellH = this.ch / dpr;
    this.aspect = this.cellH / this.cellW;
    this.cols = Math.ceil(cssW / this.cellW);
    this.rows = Math.ceil(cssH / this.cellH);
    this.canvas.width = this.cols * this.cw;
    this.canvas.height = this.rows * this.ch;
    this.canvas.style.width = `${this.cols * this.cellW}px`;
    this.canvas.style.height = `${this.rows * this.cellH}px`;
    const n = this.cols * this.rows;
    this.n = n;
    this.tileC = new Int8Array(n);
    this.tileA = new Uint8Array(n);
    this.glyph = new Int16Array(n);
    this.glyphC = new Int8Array(n);
    this.glyphA = new Uint8Array(n);
    this.owner = new Int16Array(n); // which specimen wrote this cell (for picking)
    if (this.ripples) {
      this.wA = new Float32Array(n);
      this.wB = new Float32Array(n);
    }
    this._atlas = null;
    this._gridCanvas = null;
    this.order = new Int32Array(n);
    this.counts = new Int32Array(COLORS * ALPHAS + 1);
  }

  /* World units: x in cell widths, y in cell widths (rows scaled by aspect). */
  get worldW() { return this.cols; }
  get worldH() { return this.rows * this.aspect; }
  cellAt(wx, wy) {
    const c = Math.floor(wx), r = Math.floor(wy / this.aspect);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  atlas() {
    if (!this._atlas) this._atlas = getAtlas(this.cw, this.ch, this.theme, this.font);
    return this._atlas;
  }

  begin(t) {
    this.time = t;
    this.tileC.fill(-1);
    this.tileA.fill(0);
    this.glyph.fill(-1);
    this.glyphA.fill(0);
    this.owner.fill(-1);
  }

  put(i, tileColor, tileAlpha, glyphIdx, glyphColor, glyphAlpha, owner = -1) {
    if (tileColor >= 0) { this.tileC[i] = tileColor; this.tileA[i] = alphaLevel(tileAlpha * this.dim); }
    else { this.tileC[i] = -1; this.tileA[i] = 0; }
    if (glyphIdx >= 0) { this.glyph[i] = glyphIdx; this.glyphC[i] = glyphColor; this.glyphA[i] = alphaLevel(glyphAlpha * this.dim); }
    else { this.glyph[i] = -1; this.glyphA[i] = 0; }
    if (owner >= 0) this.owner[i] = owner;
  }

  /* Write a string of characters starting at a cell. */
  text(col, row, str, color, alpha = 1, tile = -1, tileAlpha = 0) {
    if (row < 0 || row >= this.rows) return;
    for (let k = 0; k < str.length; k++) {
      const c = col + k;
      if (c < 0 || c >= this.cols) continue;
      const ch = str[k];
      const i = row * this.cols + c;
      if (ch === ' ' && tile < 0) continue;
      this.put(i, tile, tileAlpha, ch === ' ' ? -1 : gi(ch), color, alpha);
    }
  }

  /* ── ripple field (classic two-buffer wave equation) ── */
  drop(wx, wy, strength = 1, radius = 1.5) {
    if (!this.ripples) return;
    const c0 = Math.floor(wx), r0 = Math.floor(wy / this.aspect);
    const rr = Math.ceil(radius);
    for (let r = r0 - rr; r <= r0 + rr; r++) {
      for (let c = c0 - rr; c <= c0 + rr; c++) {
        if (c < 1 || r < 1 || c >= this.cols - 1 || r >= this.rows - 1) continue;
        const dx = c - c0, dy = r - r0;
        if (dx * dx + dy * dy <= radius * radius) this.wA[r * this.cols + c] += strength;
      }
    }
  }
  stepRipples() {
    if (!this.ripples) return;
    const { cols, rows } = this;
    const cur = this.wA, prev = this.wB;
    for (let r = 1; r < rows - 1; r++) {
      const row = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const i = row + c;
        let v = (cur[i - 1] + cur[i + 1] + cur[i - cols] + cur[i + cols]) * 0.5 - prev[i];
        v *= 0.955;
        prev[i] = v > 4 ? 4 : v < -4 ? -4 : v;
      }
    }
    this.wA = prev; this.wB = cur;
  }
  rippleAt(wx, wy) {
    if (!this.ripples) return 0;
    const i = this.cellAt(wx, wy);
    return i < 0 ? 0 : this.wA[i];
  }

  /*
   * Rasterise one specimen. `s` carries x, y (world), scale, rot, flip, id,
   * and the motif's own state; `motif.sample(s, lx, ly, O)` does the drawing.
   */
  drawSpecimen(s, motif, opts = {}) {
    const { cols, rows, aspect } = this;
    const scale = s.scale || 1;
    const rx = motif.bound(s) * scale;
    const c0 = Math.max(0, Math.floor(s.x - rx)), c1 = Math.min(cols - 1, Math.ceil(s.x + rx));
    const r0 = Math.max(0, Math.floor((s.y - rx) / aspect)), r1 = Math.min(rows - 1, Math.ceil((s.y + rx) / aspect));
    if (c0 > c1 || r0 > r1) return;
    const cosr = Math.cos(s.rot || 0), sinr = Math.sin(s.rot || 0);
    const flip = s.flip ? -1 : 1;
    const inv = 1 / scale;
    // light direction for this specimen (towards the light)
    let lx = -0.55, ly = -0.83, lightK = 1;
    if (this.light.on) {
      const dx = this.light.x - s.x, dy = this.light.y - s.y;
      const dl = Math.sqrt(dx * dx + dy * dy) || 1;
      lx = dx / dl; ly = dy / dl;
      lightK = 0.78 + 0.32 * clamp(1 - dl / (this.light.r * 2.2), 0, 1);
    }
    // rotate light into the specimen's local frame
    const llx = (lx * cosr + ly * sinr) * flip, lly = -lx * sinr + ly * cosr;
    const strokes = this.ink === 'box' ? STROKE_BOX : STROKE_ASCII;
    const t = this.time;
    const owner = opts.owner ?? -1;
    const alphaMul = opts.alpha ?? 1;
    const isLight = this.isLight;
    const e = 0.32;
    // anchored: pick texture by where a cell sits on the body, not on the screen, so a
    // specimen that moves carries its texture with it instead of boiling
    const anchored = !!opts.anchored;
    const qx = scale / 0.9, qy = scale / (0.9 * aspect);
    const hc = (c, r, px, py) => (anchored ? hash2(Math.floor(px * qx) + 7919, Math.floor(py * qy) - 104729) : hash2(c, r));

    for (let r = r0; r <= r1; r++) {
      const wy = (r + 0.5) * aspect;
      for (let c = c0; c <= c1; c++) {
        const wx = c + 0.5;
        const dx = wx - s.x, dy = wy - s.y;
        const px = (dx * cosr + dy * sinr) * inv * flip;
        const py = (-dx * sinr + dy * cosr) * inv;
        resetO(O);
        motif.sample(s, px, py, O);
        const m = O.m;
        if (!m || O.d > 0.62) continue;
        const cov = clamp(0.5 - O.d / 0.75, 0, 1);
        if (cov < 0.08) continue;
        const i = r * cols + c;

        if (m === M.KNOCK) { this.put(i, -1, 0, -1, 0, 0); continue; }

        if (MOSAIC[m]) {
          // gradient by forward differences (shading + edge direction)
          resetO(O2); motif.sample(s, px + e, py, O2); const gx = O2.d - O.d;
          resetO(O2); motif.sample(s, px, py + e, O2); const gy = O2.d - O.d;
          const gl = Math.sqrt(gx * gx + gy * gy) || 1;
          const nx = gx / gl, ny = gy / gl;
          const depth = clamp(-O.d / 1.7, 0, 1);
          const facing = nx * llx + ny * lly;
          let tone = O.l >= 0 ? O.l : BASE[m];
          tone += (0.34 * facing * (1 - depth) + 0.06 * (noise2(px * 0.9 + s.seed, py * 0.9) - 0.5)) * (isLight ? -1 : 1);
          if (m === M.DARK && facing > 0.25 && depth < 0.5) tone += 0.22 * facing; // rim light on dark objects
          tone *= lightK;
          tone = clamp(tone, 0.02, 1);
          const isRed = m === M.RED;
          const tc = isRed ? red(tone) : grey(tone);
          if (cov < 0.5) {
            // soft edge: glyph only, density by coverage
            const g = RAMP[clamp(Math.round(cov * 7 + hc(c, r, px, py) * 1.5), 1, RAMP.length - 1)];
            this.put(i, -1, 0, gi(O.g || g), tc, cov * 1.4 * alphaMul, owner);
          } else {
            const h = anchored ? hc(c, r, px + (s.seed % 13), py) : hash2(c * 7 + (s.seed | 0), r * 3);
            if (tone < 0.3 && !isRed) {
              // near-black skin stays near-black: sparse, barely-there glyphs
              const g = h > 0.66 ? '·' : h > 0.4 ? '.' : ' ';
              this.put(i, tc, cov * alphaMul, g === ' ' && !O.g ? -1 : gi(O.g || g), grey(tone + 0.14), 0.7 * alphaMul, owner);
              continue;
            }
            const gIdx = clamp(Math.round((1 - tone) * (RAMP.length - 2) + (h - 0.5) * 2.2), 1, RAMP.length - 1);
            const gTone = tone > 0.55 ? tone - 0.36 : tone + 0.3;
            const gc = isRed ? red(gTone) : grey(gTone);
            this.put(i, tc, cov * alphaMul, gi(O.g || RAMP[gIdx]), gc, 0.85 * alphaMul, owner);
          }
          continue;
        }

        if (m === M.LINE || m === M.RLINE) {
          let ch = O.g;
          if (!ch) {
            resetO(O2); motif.sample(s, px + e, py, O2); const gx = O2.d - O.d;
            resetO(O2); motif.sample(s, px, py + e, O2); const gy = O2.d - O.d;
            // tangent = normal rotated 90deg, measured in screen space (undo flip/rotation)
            let tx = -gy * flip, ty = gx;
            const sx = tx * cosr - ty * sinr, sy = tx * sinr + ty * cosr;
            let a = Math.atan2(sy, sx);
            if (a < 0) a += Math.PI;
            const k = Math.round(a / (Math.PI / 4)) % 4;
            ch = strokes[k];
          }
          const tone = O.l >= 0 ? O.l : 0.86;
          this.put(i, -1, 0, gi(ch), m === M.RLINE ? red(tone) : grey(tone * lightK), Math.min(1, cov * 1.6) * alphaMul, owner);
          continue;
        }

        if (m === M.GLOW || m === M.RGLOW) {
          const tone = O.l >= 0 ? O.l : 1;
          const isR = m === M.RGLOW;
          const gch = O.g || RAMP[clamp(Math.round(4 + cov * 6), 1, RAMP.length - 1)];
          this.put(i, isR ? red(0.35) : grey(0.22), 0.45 * cov * alphaMul, gi(gch), isR ? red(tone) : grey(tone), cov * alphaMul, owner);
          continue;
        }

        if (m === M.FAINT) {
          const ch = O.g || (hc(c, r, px, py) > 0.5 ? '·' : '.');
          const tone = O.l >= 0 ? O.l : 0.45;
          this.put(i, -1, 0, gi(ch), grey(tone), 0.6 * cov * alphaMul, owner);
          continue;
        }

        if (m === M.DOTS) {
          const ch = O.g || '.';
          const tone = O.l >= 0 ? O.l : 0.75;
          this.put(i, -1, 0, gi(ch), grey(tone), cov * alphaMul, owner);
        }
      }
    }
  }

  /* ── rendering ── */
  _buildGrid() {
    const cv = document.createElement('canvas');
    cv.width = this.canvas.width; cv.height = this.canvas.height;
    const g = cv.getContext('2d');
    const at = this.atlas();
    const th = THEMES[this.theme] || THEMES.dark;
    const dot = gi('·'), plus = gi('+');
    const gc = grey(this.isLight ? 0.5 : 0.55);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cross = c % 12 === 6 && r % 8 === 4;
        if (!cross && (c % 3 !== 1 || r % 2 !== 1)) continue;
        g.globalAlpha = cross ? th.grid * 1.9 : th.grid;
        const gIdx = cross ? plus : dot;
        g.drawImage(at.canvas, gIdx * this.cw, gc * this.ch, this.cw, this.ch, c * this.cw, r * this.ch, this.cw, this.ch);
      }
    }
    this._gridCanvas = cv;
  }

  render() {
    const { ctx, cols, cw, ch, n } = this;
    const at = this.atlas();
    const th = THEMES[this.theme] || THEMES.dark;
    if (this.glb && !this.glb.lost) {
      this.glb.setAtlas(at, cw, ch, this.theme);
      this.glb.render(this, this.theme, th, { dot: gi('·'), plus: gi('+'), gridCol: grey(this.isLight ? 0.5 : 0.55) });
      return;
    }
    if (!ctx) return;
    const W = this.canvas.width, H = this.canvas.height;

    if (this.transparent) ctx.clearRect(0, 0, W, H);
    else { ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H); }

    if (this.light.on && !this.transparent && this.light.k > 0.01) {
      const lx = this.light.x * cw, ly = (this.light.y / this.aspect) * ch;
      const rad = this.light.r * cw * 1.4;
      const grd = ctx.createRadialGradient(lx, ly, 0, lx, ly, rad);
      grd.addColorStop(0, th.lit);
      grd.addColorStop(1, th.bg);
      ctx.globalAlpha = this.light.k * this.dim;
      ctx.fillStyle = grd;
      ctx.fillRect(lx - rad, ly - rad, rad * 2, rad * 2);
      ctx.globalAlpha = 1;
    }
    if (this.grid && !this.transparent) {
      if (!this._gridCanvas) this._buildGrid();
      ctx.globalAlpha = this.dim;
      ctx.drawImage(this._gridCanvas, 0, 0);
      ctx.globalAlpha = 1;
    }

    // tiles: counting sort by (colour, alpha) then one path per bucket
    const counts = this.counts;
    counts.fill(0);
    const tileC = this.tileC, tileA = this.tileA;
    for (let i = 0; i < n; i++) if (tileA[i]) counts[tileC[i] * ALPHAS + tileA[i] + 1]++;
    for (let k = 1; k < counts.length; k++) counts[k] += counts[k - 1];
    const order = this.order;
    const fill = counts.slice();
    for (let i = 0; i < n; i++) if (tileA[i]) order[fill[tileC[i] * ALPHAS + tileA[i]]++] = i;
    const gap = Math.max(1, Math.round(this.dpr * 0.75));
    for (let b = 0; b < COLORS * ALPHAS; b++) {
      const s0 = counts[b], s1 = counts[b + 1];
      if (s1 <= s0) continue;
      const color = (b / ALPHAS) | 0, al = b % ALPHAS;
      ctx.globalAlpha = al / (ALPHAS - 1);
      ctx.fillStyle = at.pal[color];
      ctx.beginPath();
      for (let k = s0; k < s1; k++) {
        const i = order[k];
        const r = (i / cols) | 0, c = i - r * cols;
        ctx.rect(c * cw, r * ch, cw - gap, ch - gap);
      }
      ctx.fill();
    }

    // glyphs grouped by alpha
    const glyph = this.glyph, glyphA = this.glyphA, glyphC = this.glyphC;
    for (let al = 1; al < ALPHAS; al++) {
      ctx.globalAlpha = al / (ALPHAS - 1);
      for (let i = 0; i < n; i++) {
        if (glyphA[i] !== al) continue;
        const r = (i / cols) | 0, c = i - r * cols;
        ctx.drawImage(at.canvas, glyph[i] * cw, glyphC[i] * ch, cw, ch, c * cw, r * ch, cw, ch);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* Lit dust and ripples fill empty cells after specimens are drawn. */
  ambient(t) {
    const { cols, rows, aspect, n } = this;
    const L = this.light;
    const isLight = this.isLight;
    if (L.on && L.k > 0.01) {
      const rad = L.r;
      const c0 = Math.max(0, Math.floor(L.x - rad)), c1 = Math.min(cols - 1, Math.ceil(L.x + rad));
      const r0 = Math.max(0, Math.floor((L.y - rad) / aspect)), r1 = Math.min(rows - 1, Math.ceil((L.y + rad) / aspect));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const i = r * cols + c;
          if (this.glyphA[i] || this.tileA[i]) continue;
          const dx = c + 0.5 - L.x, dy = (r + 0.5) * aspect - L.y;
          const f = 1 - Math.sqrt(dx * dx + dy * dy) / rad;
          if (f <= 0) continue;
          const nz = noise2(c * 0.35 + t * 0.25, r * 0.5 - t * 0.18);
          const v = f * f * nz;
          if (v < 0.16) continue;
          const ch = v > 0.5 ? ':' : v > 0.3 ? '·' : '.';
          this.put(i, -1, 0, gi(ch), grey(isLight ? 0.55 : 0.5 + v * 0.4), v * 1.1 * L.k);
        }
      }
    }
    if (this.ripples) {
      const w = this.wA;
      for (let i = 0; i < n; i++) {
        const v = w[i];
        const a = v < 0 ? -v : v;
        if (a < 0.06 || this.glyphA[i] || this.tileA[i]) continue;
        const ch = a > 0.9 ? 'o' : a > 0.45 ? '~' : a > 0.2 ? '-' : '·';
        this.put(i, -1, 0, gi(ch), grey(0.55 + Math.min(0.4, a * 0.3)), Math.min(1, a * 1.2));
      }
    }
  }
}
