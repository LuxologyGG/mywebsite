/*
 * work/screens.js: the shelf's screens. Every build gets a small display made
 * of character cells, all drawn on the one CellCanvas that spans the rail.
 *
 * Each screen keeps its picture in its own buffer (tile colour, glyph,
 * alphas: the engine's own cell format), built once in an idle callback.
 * Only the focused screen is re-sampled, at 12 fps; the rest are still frames
 * copied into the canvas at their current place. So moving the rail costs a
 * copy, not a redraw of seven specimens.
 *
 * A screen is an LED panel: every cell a dim square with a gutter (that
 * panel is a static CSS layer under the canvas, see work.css; the canvas only
 * draws the picture pressed into it). Unfocused screens show their last frame
 * in grey at about a third of the light. Focusing one powers it on like a
 * tube: a bright line opens across the middle (180 ms), then the rows come up
 * top to bottom once.
 */

import { AsciiCanvas, M, gi, grey, red } from '../../field/engine.js';
import { CELL_FONT } from '../../stage/cells.js';
import { makeSpecimen, stamp, localPointer } from '../../stage/scenes/specimen.js';
import { HOMA_PATHS, HOMA_VIEWBOX } from '../../content/homa-mark.js';
import { coverage, pathPainter, findHoles } from '../../stage/raster.js';
import { hash2 } from '../../field/sdf.js';
import { STATS, pad2 } from './data.js';

export const IDLE_FPS = 12;
const LINE_S = 0.18; // the line opens
const ROW_S = 0.0085; // then each row comes up

const lv = (a) => Math.max(0, Math.min(7, Math.round(a * 7))); // alpha 0..1 -> the engine's 8 levels

/* Lit / unlit colour maps. Content is stored in the engine's own palette
 * indices (16 greys from paper to ink, 8 steps toward the accent); an unlit
 * screen keeps its picture but loses its colour and most of its light. */
const lum = (c) => (c < 16 ? c / 15 : 0.32 + (0.68 * (c - 16)) / 7);
const dimMap = (k) => Int8Array.from({ length: 24 }, (_, c) => grey(lum(c) * k));
const DIM = dimMap(0.42), PEEK = dimMap(0.62);
/* a lit screen glows in the visit's accent like a phosphor tube: the darkest cells stay
 * black, the brightest stay white-hot, everything between takes the colour */
const LIT = Int8Array.from({ length: 24 }, (_, c) => {
  if (c >= 16) return c;
  const t = c / 15;
  return t < 0.2 || t > 0.86 ? c : red(0.12 + ((t - 0.2) / 0.66) * 0.84);
});
const DIM_A = Uint8Array.from({ length: 8 }, (_, a) => Math.round(a * 0.86));
/* On a screen in standby the glyphs pressed into its tiles cannot be seen, and each one costs a
 * draw: only glyphs clearly brighter than what is under them (text, outlines) are kept. */
const LUM = Float32Array.from({ length: 24 }, (_, c) => lum(c));
const LINE_TILE = red(1), WHITE = grey(1), GLOW = red(0.7);
const G_LINE = gi('─'), G_DOT = gi('·');

/* A screen's picture, in the engine's cell format. */
class Buf {
  constructor(C, R) {
    const n = C * R;
    this.C = C; this.R = R; this.n = n;
    this.tc = new Int8Array(n); this.ta = new Uint8Array(n);
    this.g = new Int16Array(n); this.gc = new Int8Array(n); this.ga = new Uint8Array(n);
    this.clear();
  }
  clear() { this.tc.fill(-1); this.ta.fill(0); this.g.fill(-1); this.ga.fill(0); }
  copy(o) { this.tc.set(o.tc); this.ta.set(o.ta); this.g.set(o.g); this.gc.set(o.gc); this.ga.set(o.ga); }
  put(c, r, tc, ta, g, gc, ga) {
    if (c < 0 || r < 0 || c >= this.C || r >= this.R) return;
    const i = r * this.C + c;
    if (tc >= 0) { this.tc[i] = tc; this.ta[i] = ta; }
    if (g >= 0) { this.g[i] = g; this.gc[i] = gc; this.ga[i] = ga; }
  }
  text(c, r, str, gc, ga) {
    for (let k = 0; k < str.length; k++) if (str[k] !== ' ') this.put(c + k, r, -1, 0, gi(str[k]), gc, ga);
  }
}

/* Departure Mono drawn so one of its pixels is exactly one cell: LED numerals. */
function ledText(str) {
  const S = 3, px = 11 * S;
  const w = str.length * 7 + 1, h = 10;
  return coverage({ x: 0, y: 0, w, h }, (g) => {
    g.font = `${px}px ${CELL_FONT}`;
    g.textBaseline = 'alphabetic';
    g.fillText(str, 0, 8 * S);
  }, S);
}

/* ── one screen ── */
class Screen {
  constructor(card, idx) {
    this.card = card; this.idx = idx;
    this.C = 0; this.R = 0; this.col = 0; this.row = 0;
    this.buf = null; this.base = null;
    this.ready = false; this.dirty = true; this.stale = false;
    this.lit = false; this.on0 = -1; this.peek = false;
    this.h = 0; this.ptr = null; // hover amount, pointer in screen cells
    this.acc = 0; this.t = 0;
    this.spec = null;
    this.fresh = false; this.queued = 0; // a picture sampled in idle time, waiting to be shown
  }

  size(C, R) {
    if (C === this.C && R === this.R && this.buf) return;
    this.C = C; this.R = R;
    this.buf = new Buf(C, R); this.base = new Buf(C, R);
    this.ready = false; this.dirty = true;
  }

  /* the bezel every screen shares, along the bottom: channel number left, power lamp right
   * (the top rows stay clear: the pinned name sits over them) */
  chrome(b, label, right = '') {
    const C = this.C, r = this.R - 2;
    b.text(2, r, `CH ${pad2(this.idx + 1)}${label ? ` · ${label}` : ''}`, grey(0.6), 6);
    if (right) b.text(C - 5 - right.length, r, right, grey(0.42), 5);
    b.put(C - 3, r, -1, 0, gi('●'), red(1), 7);
  }
}

/* Homa: the bird from homa.bio, rasterised into the panel, and its numbers as LED type. */
class HomaScreen extends Screen {
  build(small) {
    const { C, R } = this, b = this.base;
    this.fontOK = !!document.fonts?.check(`11px ${CELL_FONT}`); // the LED numerals are drawn in it
    b.clear();
    this.chrome(b, small ? '' : 'HOMA.BIO', small ? '' : 'MECHANISM, NOT MARKETING.');
    // the bird, fitted to the left of the panel, clear of the bezel row
    const bh = Math.max(8, R - (small ? 5 : 7));
    const bw = Math.max(6, Math.round(bh * this.asp * (HOMA_VIEWBOX[2] / HOMA_VIEWBOX[3])));
    const bx = small ? 2 : Math.max(3, Math.round(C * 0.05)), by = small ? 1 : 2;
    const bird = coverage({ x: 0, y: 0, w: bw, h: bh }, pathPainter(HOMA_PATHS, HOMA_VIEWBOX, this.asp), 3);
    const eye = findHoles(bird);
    const hole = new Set(eye ? eye.cells : []);
    const RAMP = '.:-=+*#';
    for (let r = 0; r < bird.rows; r++) {
      for (let c = 0; c < bird.cols; c++) {
        const i = r * bird.cols + c;
        if (hole.has(i)) continue;
        const v = bird.cov[i];
        if (v < 0.14) continue;
        // light from the top left, the glyph pressed into the tile a few steps darker
        const shade = 1 - (r / bird.rows) * 0.45 - (c / bird.cols) * 0.25;
        const hsh = hash2(c * 3 + 11, r * 7 + 5);
        if (v >= 0.58) {
          const tone = 0.42 + 0.5 * shade;
          const gch = RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round((1 - shade) * 4 + hsh * 2.4)))];
          b.put(bx + c, by + r, red(tone), lv(0.95), gi(gch), red(tone - 0.42), lv(0.75));
        } else {
          b.put(bx + c, by + r, -1, 0, gi(v > 0.4 ? '+' : v > 0.26 ? ':' : '.'), red(0.82), lv(0.55 + v * 0.6));
        }
      }
    }
    this.eye = eye ? { x: bx + eye.cx, y: by + eye.cy, cells: eye.cells.map((i) => [bx + (i % bird.cols), by + ((i / bird.cols) | 0)]) } : null;

    // the numbers, as LED type, centred in the rest of the panel
    const tx = bx + bw + (small ? 3 : Math.max(6, Math.round(C * 0.07)));
    if (!small) {
      const a = ledText(STATS.compounds), z = ledText(STATS.interactions);
      const wide = Math.max(a.cols, z.cols);
      const x0 = tx + Math.max(0, Math.round((C - 3 - tx - wide) / 2));
      const top = Math.max(2, Math.round((R - 2 - 23) / 2));
      const rows = [[a, top, 'COMPOUNDS'], [z, top + 12, 'INTERACTIONS']];
      for (const [led, y, label] of rows) {
        for (let r = 0; r < led.rows; r++) {
          for (let c = 0; c < led.cols; c++) {
            if (led.cov[r * led.cols + c] < 0.5) continue;
            b.put(x0 + c, y + r, red(0.8 - r * 0.035), lv(1), -1, 0, 0);
          }
        }
        b.text(x0, y + 10, label, grey(0.66), 6);
      }
    } else {
      const y = Math.round(R / 2) - 4;
      b.text(tx, y, STATS.compounds, red(0.95), 7);
      b.text(tx, y + 1, 'compounds', grey(0.62), 6);
      b.text(tx, y + 4, STATS.interactions, red(0.95), 7);
      b.text(tx, y + 5, 'interactions', grey(0.62), 6);
      b.text(tx, y + 8, 'homa.bio', grey(0.45), 5);
    }
    this.ready = true; this.dirty = true;
    this.blink = 3 + Math.random() * 3; this.lid = 0; this.lx = 0; this.ly = 0;
  }

  paint() {} // the bird and the numbers never change; compose() adds the eye

  tick(dt, still) {
    // an occasional blink; the pupil leans toward the pointer
    if (!this.eye) return;
    if (!still) {
      this.blink -= dt;
      if (this.blink < 0) { this.lid = 0.16; this.blink = 4 + Math.random() * 4; }
      if (this.lid > 0) this.lid -= dt;
    }
    let tx = 0, ty = 0;
    if (this.ptr) {
      const dx = this.ptr.c - this.eye.x, dy = (this.ptr.r - this.eye.y) * this.asp, d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 24);
      tx = (dx / d) * k; ty = ((dy / d) * k) / this.asp;
    }
    this.lx += (tx - this.lx) * (still ? 1 : 0.5); this.ly += (ty - this.ly) * (still ? 1 : 0.5);
  }

  compose() {
    const b = this.buf;
    b.copy(this.base);
    const eye = this.eye;
    if (!eye) return;
    if (this.lid > 0) {
      for (const [c, r] of eye.cells) b.put(c, r, red(0.6), lv(0.95), gi('-'), red(0.2), lv(0.7));
      return;
    }
    const pc = Math.round(eye.x - 0.5 + this.lx), pr = Math.round(eye.y - 0.5 + this.ly);
    b.put(pc, pr, -1, 0, gi('●'), grey(1), 7);
  }
}

/* Every other build: its specimen from the home field, idling on the panel. */
let scratch = null; // one sampling surface shared by every specimen screen
function scratchFor(C, R) {
  if (!scratch) scratch = new AsciiCanvas(document.createElement('canvas'), { cellW: 7, cellH: 11, transparent: true, webgl: false, font: CELL_FONT });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (scratch.cols !== C || scratch.rows !== R || scratch._dpr !== dpr) {
    // ask for a hair under C x R cells: resize() rounds up to whole cells
    const cw = Math.round(7 * dpr) / dpr, ch = Math.round(11 * dpr) / dpr;
    scratch.resize((C - 0.5) * cw, (R - 0.5) * ch);
    scratch._dpr = dpr;
  }
  // the theme may have changed while the room was closed
  const name = document.documentElement.dataset.engineTheme;
  if (name && scratch.theme !== name) scratch.setTheme(name);
  return scratch;
}
export function syncScratchTheme(name) { scratch?.setTheme(name); }

/* How much of its bound a specimen really covers, in its own units: sampled once,
 * so each one can be fitted to its screen by what it draws, not by a guess. */
function extentOf(s) {
  const m = s.motif, B = m.bound(s), O = { d: 0, m: 0, l: -1, g: '' };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let y = -B; y <= B; y += 1) {
    for (let x = -B; x <= B; x += 1) {
      O.d = 1e9; O.m = 0; O.l = -1; O.g = '';
      m.sample(s, x, y, O);
      // solid parts only: sparse dust and dots (a shadow, a soil line) may spill over the edge
      if (!O.m || O.d > 0.25 || O.m === M.FAINT || O.m === M.DOTS || O.m === M.KNOCK) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x0 > x1 ? { x0: -B, x1: B, y0: -B, y1: B } : { x0, x1, y0, y1 };
}

class SpecimenScreen extends Screen {
  build(small) {
    const card = this.card;
    if (!this.spec) {
      this.spec = makeSpecimen(card.motif, `work:${card.id}`);
      // run it for a few seconds so its still frame is a typical one
      const s = this.spec, m = s.motif;
      for (let k = 0; k < 96; k++) m.tick(s, 1 / 12, k / 12 + s.seed * 0.01, 0);
      this.t = 8;
      if (card.motif === 'spiral') s.p = 9.4;
      if (card.motif === 'eye') { s.blink = 0; s.lid = 0; s.blinkT = 3; }
      if (card.motif === 'voxel') { s.crack = 0; s.burst = 0; }
      this.ext = extentOf(s);
      // sampled whole units apart: allow for the half unit either side
      this.ext.x0 -= 0.5; this.ext.x1 += 0.5; this.ext.y0 -= 0.5; this.ext.y1 += 0.5;
    }
    this.small = small;
    this.place();
    this.chromeBuf = new Buf(this.C, this.R);
    this.chrome(this.chromeBuf, '');
    this.paint();
    this.ready = true;
  }

  place() {
    const s = this.spec, x = this.ext;
    const { C, R, asp } = this;
    const top = 1.5 * asp, bottom = 3.5 * asp; // keep clear of the bezel row
    const W = C - 6, H = R * asp - top - bottom;
    const w = x.x1 - x.x0 + 1, hh = x.y1 - x.y0 + 1;
    s.scale = Math.max(0.42, Math.min((W * 0.86) / w, (H * 0.84) / hh));
    // the terminal's text is set one cell per letter whatever its scale: keep its window wide enough
    if (this.card.motif === 'terminal') s.scale = Math.max(s.scale, this.small ? 0.82 : 0.9);
    s.x = C / 2 - ((x.x0 + x.x1) / 2) * s.scale;
    s.y = top + H / 2 - ((x.y0 + x.y1) / 2) * s.scale;
  }

  tick(dt, still) {
    const s = this.spec;
    if (!s) return;
    this.h += ((this.ptr ? 1 : 0) - this.h) * Math.min(1, dt * 5);
    if (still) return;
    this.t += dt;
    s.cur = this.ptr ? localPointer(s, { on: true, x: this.ptr.c, y: this.ptr.r * this.asp }) : null;
    s.motif.tick(s, dt, this.t + s.seed * 0.01, this.h);
    this.dirty = true;
  }

  /* sample the specimen's distance field into the panel: the expensive part, so it runs in idle
   * time and the frame only ever copies the last finished picture */
  paint() {
    this.theme = document.documentElement.dataset.engineTheme;
    const e = scratchFor(this.C, this.R);
    const s = this.spec;
    e.begin(this.t);
    e.drawSpecimen(s, s.motif, { owner: 0 });
    if (s.motif.stamps) s.motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => stamp(e, s, str, lx, ly, tone, isRed, alpha));
    const b = this.base;
    b.tc.set(e.tileC); b.ta.set(e.tileA); b.g.set(e.glyph); b.gc.set(e.glyphC); b.ga.set(e.glyphA);
    // nothing of the picture on the bezel rows
    const z = (this.R - 3) * this.C;
    b.tc.fill(-1, z); b.ta.fill(0, z); b.g.fill(-1, z); b.ga.fill(0, z);
    // the chrome sits over the picture
    const k = this.chromeBuf;
    for (let i = 0; i < k.n; i++) if (k.g[i] >= 0) { b.g[i] = k.g[i]; b.gc[i] = k.gc[i]; b.ga[i] = k.ga[i]; if (b.tc[i] >= 0) b.ta[i] = Math.min(b.ta[i], 2); }
  }

  compose() { this.buf.copy(this.base); }
}

/* After the last build, an empty slot: a still test card and NO SIGNAL. Never lit. */
class BlankScreen extends Screen {
  build() {
    const { C, R } = this, b = this.base;
    b.clear();
    this.chrome(b, 'NEXT');
    // seven bars stepping down from light to dark, the old broadcast test card
    const top = 2, bot = R - 5, bars = 7, bw = Math.floor((C - 8) / bars), x0 = Math.floor((C - bw * bars) / 2);
    for (let k = 0; k < bars; k++) {
      const tone = 0.62 - k * 0.075;
      for (let r = top; r < bot; r++) for (let c = 0; c < bw - 1; c++) b.put(x0 + k * bw + c, r, grey(tone), lv(0.55), -1, 0, 0);
    }
    const msg = 'NO SIGNAL', mr = Math.round((top + bot) / 2) - 1, mc = Math.round((C - msg.length) / 2);
    for (let c = mc - 2; c < mc + msg.length + 2; c++) for (let r = mr - 1; r <= mr + 1; r++) b.put(c, r, grey(0.02), lv(1), -1, 0, 0);
    b.text(mc, mr, msg, grey(0.9), 7);
    this.ready = true;
  }
  paint() {}
  compose() { this.buf.copy(this.base); }
  tick() {}
}

/* The glyph atlas every 7 x 11 cell canvas shares (about 3,000 glyphs drawn once per theme and
 * pixel ratio) is drawn in idle time while you are still in another room, so stepping onto the
 * shelf never pays for it. Only once the theme is synced and the pixel font has arrived: an atlas
 * drawn in a fallback face would be cached as if it were the real one. */
export function prewarm(also, tries = 0) {
  const run = () => {
    const root = document.documentElement;
    if (!root.dataset.engineTheme || !document.fonts?.check('11px "Departure Mono"')) {
      if (tries < 20) setTimeout(() => prewarm(also, tries + 1), 700);
      return;
    }
    also?.();
    try {
      const e = new AsciiCanvas(document.createElement('canvas'), { cellW: 7, cellH: 11, transparent: true, webgl: false, font: CELL_FONT });
      e.resize(7, 11);
      e.atlas();
    } catch { /* it will be drawn on first use instead */ }
  };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 2000 }); else setTimeout(run, 400);
}

/* sampling runs between frames */
const onIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 70 }) : setTimeout(fn, 0));
const cancelIdle = (id) => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));
function queuePaint(s) {
  if (s.queued) return;
  s.queued = onIdle(() => {
    s.queued = 0;
    if (!s.ready || !s.lit) return;
    s.paint();
    s.fresh = true;
  });
}

/* ── the set of screens, and drawing them into the canvas ── */
/* Screens outlive a visit to the room: their pictures depend on nothing in the page, so coming
 * back to the shelf finds them built (a specimen sampled in another theme is sampled again). */
const pool = new Map();
function pooled(key, make) {
  let s = pool.get(key);
  if (!s) { s = make(); pool.set(key, s); }
  s.lit = false; s.on0 = -1; s.peek = false; s.ptr = null; s.acc = 0; s.fresh = false; s.queued = 0; s.h = 0;
  if (s.ready && s.spec && s.theme !== document.documentElement.dataset.engineTheme) s.stale = true;
  return s;
}

export function createScreens(cards, { blank = false } = {}) {
  const screens = cards.map((card, i) => pooled(card.id, () => (card.motif ? new SpecimenScreen(card, i) : new HomaScreen(card, i))));
  if (blank) screens.push(pooled('next', () => new BlankScreen({ id: 'next' }, cards.length)));
  let focus = -1, small = false;

  function build(i) {
    const s = screens[i];
    if (!s || !s.C) return false;
    if (s.ready && s.stale) { s.stale = false; s.paint(); s.compose(); return true; } // a new theme: sample again
    if (s.ready) return false;
    s.build(small);
    s.builtSmall = small;
    s.compose();
    s.dirty = false;
    // a screen switched on before its picture existed powers on now, with the picture
    if (s.lit && s.on0 >= 0) s.on0 = Math.max(s.on0, performance.now() / 1000);
    return true;
  }

  return {
    screens,
    get focus() { return focus; },
    setSmall(v) { small = v; for (const s of screens) if (s.ready && s.builtSmall !== v) s.ready = false; },
    /* geometry in cells: [{ col, row, C, R }] per screen (canvas coordinates before the rail offset);
     * asp is the engine's cell aspect (cellH / cellW) */
    layout(boxes, asp) {
      screens.forEach((s, i) => {
        const bx = boxes[i];
        if (!bx) { s.C = 0; s.R = 0; s.ready = false; return; } // not on this layout
        s.col = bx.col; s.row = bx.row;
        const resized = s.C !== bx.C || s.R !== bx.R || s.asp !== asp;
        s.asp = asp;
        if (resized) { s.C = 0; s.size(bx.C, bx.R); }
      });
    },
    build,
    /* the next screen that still needs its picture: the one asked for first, then nearest to it */
    pending(first = focus) {
      const want = (s) => s.C && (!s.ready || s.stale);
      if (first >= 0 && screens[first] && want(screens[first])) return first;
      let best = -1, bd = Infinity;
      screens.forEach((s, i) => { const d = Math.abs(i - Math.max(0, first)); if (want(s) && d < bd) { bd = d; best = i; } });
      return best;
    },
    /* specimens shade themselves for light or dark: sample them again, one per idle slice */
    retheme(name) {
      syncScratchTheme(name);
      for (const s of screens) {
        if (s.ready && s.spec) s.stale = true;
        if (s.ready && s.fontOK === false) s.ready = false; // its numerals were drawn before the font arrived
      }
    },
    setFocus(i, t, { instant = false } = {}) {
      if (i === focus) return;
      if (focus >= 0) { const o = screens[focus]; o.lit = false; o.on0 = -1; o.ptr = null; }
      focus = i;
      const s = screens[i];
      if (!s) return;
      s.lit = true;
      s.on0 = instant ? -1 : t;
    },
    /* is anything still powering on at time t? */
    powering(t) {
      const s = screens[focus];
      return !!s && s.on0 >= 0 && t - s.on0 < LINE_S + s.R * ROW_S + 0.02;
    },
    /* advance the focused screen's idle clock (12 fps); true when its picture changed.
     * A specimen's new picture is sampled in idle time and shown on the next tick. */
    idle(t, dt, still) {
      const s = screens[focus];
      if (!s || !s.ready) return false;
      if (still) { if (s.dirty) { s.tick(0, true); s.paint(); s.compose(); s.dirty = false; return true; } return false; }
      let changed = false;
      if (s.fresh) { s.fresh = false; s.compose(); changed = true; }
      s.acc += dt;
      if (s.acc < 1 / IDLE_FPS - 0.004) return changed;
      const step = Math.min(0.25, s.acc);
      s.acc = 0;
      s.tick(step, false);
      if (s.spec) queuePaint(s); else { s.compose(); changed = true; }
      return changed;
    },
    /* redraw one screen's picture now (after a pointer change in still mode) */
    touch(i) { const s = screens[i]; if (s?.ready) { s.tick(0, true); s.paint(); s.compose(); } },
    /* stop any sampling still queued */
    stop() { for (const s of screens) { if (s.queued) cancelIdle(s.queued); s.queued = 0; } },
    /* copy every visible screen into the engine, offset by (dx, dy) cells; rows outside
     * [r0, r1) are not on screen (a tall stack on a phone) and are left out */
    draw(e, t, dx = 0, dy = 0, r0 = -Infinity, r1 = Infinity) {
      for (const s of screens) {
        if (!s.C) continue;
        const x0 = s.col - dx, y0 = s.row - dy;
        if (x0 >= e.cols || x0 + s.C <= 0 || y0 >= e.rows || y0 + s.R <= 0 || y0 + s.R <= r0 || y0 >= r1) continue;
        blit(e, s, x0, y0, t);
      }
    },
  };
}

/* One screen into the engine's buffers. Writes the cell arrays directly:
 * the values are already in the engine's format, so this is a copy. */
function blit(e, s, x0, y0, t) {
  const { cols, rows } = e;
  const C = s.C, R = s.R;
  const cA = Math.max(0, -x0), cB = Math.min(C, cols - x0);
  const rA = Math.max(0, -y0), rB = Math.min(R, rows - y0);
  if (cA >= cB || rA >= rB) return;
  const TC = e.tileC, TA = e.tileA, G = e.glyph, GC = e.glyphC, GA = e.glyphA;
  const b = s.ready ? s.buf : null;

  // powering on: first a line opening across the middle, then the rows coming up under a scan line
  let litRows = R, lineRow = -1, lineHalf = 0;
  if (s.lit && s.on0 >= 0) {
    const p = t - s.on0;
    if (p < LINE_S) {
      litRows = 0; lineRow = R >> 1;
      const q = p / LINE_S;
      lineHalf = Math.max(1, Math.round((C / 2) * (1 - (1 - q) * (1 - q) * (1 - q))));
    } else {
      const k = Math.floor((p - LINE_S) / ROW_S);
      if (k >= R) s.on0 = -1;
      else { litRows = k; lineRow = k; lineHalf = C; }
    }
  }
  const lit = s.lit;
  const map = lit ? LIT : (s.peek ? PEEK : DIM);
  const cm = C >> 1;

  for (let r = rA; r < rB; r++) {
    const so = r * C, d0 = (y0 + r) * cols + x0;
    if (r === lineRow) {
      const a = Math.max(cA, cm - lineHalf), z = Math.min(cB - 1, cm + lineHalf);
      for (let c = a; c <= z; c++) { const di = d0 + c; TC[di] = LINE_TILE; TA[di] = 7; G[di] = G_LINE; GC[di] = WHITE; GA[di] = 7; }
      continue;
    }
    if (!b || r >= litRows) {
      // the line's soft spill onto the rows beside it; the panel itself is the page's (see work.css)
      if (lineRow >= 0 && (r === lineRow + 1 || (litRows === 0 && r === lineRow - 1))) {
        const a = Math.max(cA, Math.ceil(cm - lineHalf * 0.85)), z = Math.min(cB - 1, Math.floor(cm + lineHalf * 0.85));
        for (let c = a; c <= z; c++) if ((c + r) & 1) { const di = d0 + c; G[di] = G_DOT; GC[di] = GLOW; GA[di] = 4; }
      }
      continue;
    }
    for (let c = cA; c < cB; c++) {
      const si = so + c;
      const tc = b.tc[si], g = b.g[si];
      if (tc < 0 && g < 0) continue;
      const di = d0 + c;
      if (lit) {
        if (tc >= 0) { TC[di] = map[tc]; TA[di] = b.ta[si]; }
        if (g >= 0) { G[di] = g; GC[di] = map[b.gc[si]]; GA[di] = b.ga[si]; }
        continue;
      }
      if (tc >= 0) { TC[di] = map[tc]; TA[di] = DIM_A[b.ta[si]]; }
      if (g >= 0) {
        const ga = DIM_A[b.ga[si]], gc = b.gc[si];
        if (ga >= 2 && (tc < 0 || LUM[gc] > LUM[tc] + 0.2)) { G[di] = g; GC[di] = map[gc]; GA[di] = ga; }
      }
    }
  }
}
