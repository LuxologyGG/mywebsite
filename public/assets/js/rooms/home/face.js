/*
 * home/face.js: Camron, in glyphs. The drawing at /photos/pfp.png (a stippled
 * cartoon: round glasses, a big grin) is read once, while the page is idle,
 * into a mosaic of cells in the same language as the pet: tiles whose tone
 * follows the drawing (in the dark it glows; in the light it is ink), with
 * the stipple pressed into the skin as dots, the lines left as gaps, the
 * hair as dark textured tiles. That raster is drawn once. After that only
 * the eyes are ever redrawn, at half-cell precision.
 *
 * His eyes are wherever he really is (his Discord presence, see mood()):
 *  - online: they follow the pointer (or the pet, or the ball) and blink
 *  - idle: half lids, slow blinks, and now and then he nods off
 *  - do not disturb: narrowed, steady, glancing at you only for a moment
 *  - offline: shut, and the whole portrait a little dimmer
 *  - listening: a note in each lens, and his head bobs to it
 *  - playing a game: a little invader in each lens, marching
 *  - coding: reading along a line of code, the glasses catching the screen
 * A poke gets something physical (a squint, a blink, a jiggle, his eyes on
 * his own nose); the game swaps the eyes for a moment (knocked out, stars).
 *
 *   const face = createFace(room, { onPoke, onLayout })
 *   face.look(x, y, from)   from: 'ptr' | 'pet' | 'ball'
 *   face.react(kind)        'cheer' | 'star' | 'wince' | 'ko' | 'wide'
 *   face.mood({ status, act, music })
 *   face.collider()  -> { x, y, r } in client px (the pet bounces off it)
 *   face.box()       -> { left, top, width, height } in client px, or null
 *   face.destroy()
 */

import { AsciiCanvas, gi, grey, red } from '../../field/engine.js';
import { addSurface } from '../../field/loop.js';
import { CELL_FONT } from '../../stage/cells.js';
import { h, reduced } from '../../core/util.js';
import { clamp, hash2, mix } from '../../field/sdf.js';
import { kick } from '../../ui/press.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';

const IMG = '/photos/pfp.png';
/* the part of the 576 x 576 drawing that is face (image px) */
const SRC = { x: 118, y: 86, w: 360, h: 404 };
/* measured off the drawing: the inside of each lens, the lid lines, the pupils */
const LENS = [
  { cx: 230.5, cy: 319.5, rx: 33.5, ry: 31.5 },
  { cx: 330, cy: 319, rx: 33, ry: 31 },
];
const LID = [
  [[209, 312.5], [220, 308.5], [238, 306.5], [255, 310], [263, 315.5]],
  [[304, 315], [312, 309.5], [320, 306], [334, 303.5], [345, 304], [358, 308]],
];
const PUPIL_R = [9.6, 9.3];
const HEAD = { x: 298, y: 292, r: 170 };

const RAMP = ' .·:-=+*#%@';
/* little pictures for the eyes, a quarter cell per pixel (quarters are tall, so they run wide) */
const MARKS = {
  star: ['...X...', '..XXX..', 'XXXXXXX', '..XXX..', '...X...'],
  dizzy: ['.XXXXX.', 'X.....X', 'X..XX.X', 'X.....X', '.XXXX..'],
  note: ['...XX..', '...X.X.', '...X..X', 'XXXX...', 'XXX....'],
  notes: ['.XXXXXX', '.X....X', '.X....X', 'XX...XX', 'XX...XX'],
  bug: ['.X.....X.', '..XXXXX..', '.XX.X.XX.', 'XXXXXXXXX', 'X.XXXXX.X', '..X...X..'],
  bug2: ['.X.....X.', 'X.XXXXX.X', 'XXX.X.XXX', 'XXXXXXXXX', '..XXXXX..', '.X.....X.'],
};
const HOT = new Set(['star', 'note', 'notes', 'bug', 'bug2']);

/* the resting look for each mood (see mood()): lid is how far the upper lids come down at rest,
 * tilt brings the inner corners down (focused), follow is how much of the pointer the eyes take,
 * ease how fast they get there, blink the gap between blinks (ms), blinkS how long one takes */
const REST = {
  online: { lid: 0, follow: 1, ease: 24, blink: [2200, 6000], blinkS: 0.16 },
  idle: { lid: 0.5, follow: 0.55, ease: 3.5, blink: [3600, 7500], blinkS: 0.46, droop: 0.42, nod: true },
  dnd: { lid: 0.36, tilt: 5, follow: 0.4, ease: 14, blink: [5000, 9500], blinkS: 0.13, work: 'screen' },
  offline: { shut: true, follow: 0, ease: 6 },
  listening: { lid: 0.08, follow: 0, ease: 10, blink: [2600, 6000], blinkS: 0.16, marks: ['note', 'notes'] },
  playing: { lid: 0.12, follow: 0, ease: 10, blink: [3000, 7000], blinkS: 0.14, marks: ['bug', 'bug2'], march: true },
  coding: { lid: 0.2, follow: 0.6, ease: 18, blink: [3200, 7000], blinkS: 0.14, work: 'read', code: true },
  watching: { lid: 0.06, follow: 0.5, ease: 9, blink: [6000, 11000], blinkS: 0.16, work: 'screen' },
};
const restName = (m) => {
  if (m.status === 'offline') return 'offline';
  if (m.status === 'idle') return 'idle';
  if (m.act === 'coding') return 'coding';
  if (m.act === 'playing') return 'playing';
  if (m.act === 'watching') return 'watching';
  if (m.music) return 'listening';
  if (m.status === 'dnd') return 'dnd';
  return 'online';
};

let imgPromise = null;
function loadImage() {
  if (!imgPromise) {
    imgPromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = (err) => { imgPromise = null; reject(err); };
      img.src = IMG;
    });
  }
  return imgPromise;
}

/* cell kinds in the raster (MIXED cells are drawn a quarter at a time) */
const NONE = 0, SKIN = 1, MIXED = 2, LINE = 3, MASS = 4, WHITE = 5;

export function createFace(room, { onPoke, onLayout } = {}) {
  const canvas = h('canvas', { class: 'h-face-cv', 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'h-face', 'aria-hidden': 'true' }, canvas);
  room.append(wrap);

  const e = new AsciiCanvas(canvas, { cellW: 7, cellH: 11, transparent: true, grid: false, webgl: false, font: CELL_FONT });
  const g = canvas.getContext('2d');
  let base = null, cols = 0, rows = 0, left = 0, top = 0, kx = 1, ky = 1, ready = false, dead = false;
  let kind = null, inkM = null;
  let eyeBox = [], lensCells = [];
  const lastKey = ['', ''];

  // gaze and lids
  const eye = [0, 1].map(() => ({ gx: 0, gy: 0, tx: 0, ty: 0, px: 0, py: 0 }));
  let blink = 0, blinkT = -1, blinkTimer = 0, blink2 = 0, blinkS = 0.16;
  let expr = null; // { kind, until, which: 'both' | 0 | 1 }
  let pokes = [], holdLook = 0, glanceUntil = 0;
  let clock = 0;
  // the mood: its name, its resting look, and what eases toward it
  let moodName = 'online', R = REST.online, pending = null, lidRest = 0, tiltRest = 0;
  let markI = 0, codeY = 0, work = { tx: -0.5, ty: 0.36, n: 0 };
  let beatTimer = 0, codeTimer = 0, readTimer = 0, nodTimer = 0, catchTimer = 0, nodAnim = null, bobbing = false;

  const surf = addSurface(canvas, tick, { fps: 60 });
  surf.pause();
  const wakeUp = () => { if (ready && !dead && !away) surf.resume(); };

  /* ── layout: top right on a desktop, sized to the screen and snapped to the field's cells ── */
  let away = false; // a window made phone-narrow has no room for him: he steps out
  function layout() {
    away = window.matchMedia('(max-width: 760px)').matches;
    wrap.hidden = away;
    const stageE = window.__stage?.e;
    const cw = stageE?.cellW || 7, chh = stageE?.cellH || 11;
    const W = window.innerWidth, H = window.innerHeight;
    const frame = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--frame-h')) || 56;
    const gutter = Math.max(16, Math.min(44, W * 0.032));
    const nr = clamp(Math.round((H * 0.4) / chh), 20, 40);
    const nc = Math.round((nr * chh * (SRC.w / SRC.h)) / cw);
    const x = Math.floor((W - gutter - nc * cw) / cw) * cw;
    const y = Math.ceil((frame + 26) / chh) * chh;
    left = x; top = y;
    wrap.style.left = `${x}px`; wrap.style.top = `${y}px`;
    wrap.style.width = `${nc * cw}px`; wrap.style.height = `${nr * chh}px`;
    const changed = nc !== cols || nr !== rows;
    cols = nc; rows = nr;
    kx = cols / SRC.w; ky = rows / SRC.h;
    onLayout?.(away ? null : { left: x, top: y, width: nc * cw, height: nr * chh });
    return changed;
  }

  const cellW = () => e.cellW || 7;
  const cellH = () => e.cellH || 11;
  const toCell = (ix, iy) => [(ix - SRC.x) * kx, (iy - SRC.y) * ky];
  const toImg = (c, r) => [SRC.x + c / kx, SRC.y + r / ky];
  const inLens = (L, ix, iy, shrink = 0) => ((ix - L.cx) / (L.rx - shrink)) ** 2 + ((iy - L.cy) / (L.ry - shrink)) ** 2 < 1;
  const LENS_SHRINK = 1.5;

  /* ── the raster: read the drawing into cells, once ── */
  /* a quarter of a cell is paper (white), skin (the stipple), ink (a line, the hair) or nothing */
  const qClass = (v, a) => (a < 0.4 ? 0 : v < 0.1 ? 1 : v < 0.46 ? 2 : 3);
  function rasterize(img) {
    const SS = 4, sw = cols * SS, sh = rows * SS;
    const sc = document.createElement('canvas');
    sc.width = sw; sc.height = sh;
    const sg = sc.getContext('2d', { willReadFrequently: true });
    sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';
    sg.drawImage(img, SRC.x, SRC.y, SRC.w, SRC.h, 0, 0, sw, sh);
    const px = sg.getImageData(0, 0, sw, sh).data;
    const n = cols * rows;
    const m = new Float32Array(n), solid = new Float32Array(n), cover = new Float32Array(n);
    const qv = new Float32Array(n * 4), qa = new Float32Array(n * 4);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        let s = 0, so = 0, a = 0;
        for (let y = 0; y < SS; y++) {
          for (let x = 0; x < SS; x++) {
            const j = ((r * SS + y) * sw + c * SS + x) * 4;
            const al = px[j + 3] / 255;
            const ink = al * (1 - (0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2]) / 255);
            s += ink; a += al;
            if (ink > 0.55) so++;
            const q = (y >= SS / 2 ? 2 : 0) + (x >= SS / 2 ? 1 : 0);
            qv[i * 4 + q] += ink; qa[i * 4 + q] += al;
          }
        }
        m[i] = s / (SS * SS); solid[i] = so / (SS * SS); cover[i] = a / (SS * SS);
        for (let q = 0; q < 4; q++) { const k = i * 4 + q; qa[k] /= SS; qv[k] = qa[k] > 0.05 ? qv[k] / SS / qa[k] : 0; }
      }
    }
    // classify every quarter, then clean up the stipple: a white quarter with fewer than two white
    // neighbours is a gap between dots, a dark one with no dark neighbour is a dot, both are skin
    const QW = cols * 2, QH = rows * 2;
    const qcl = new Uint8Array(QW * QH);
    const qi = (x, y) => (y >> 1) * cols * 4 + (x >> 1) * 4 + (y & 1) * 2 + (x & 1);
    for (let y = 0; y < QH; y++) for (let x = 0; x < QW; x++) qcl[y * QW + x] = qClass(qv[qi(x, y)], qa[qi(x, y)]);
    const qcl2 = qcl.slice();
    for (let y = 0; y < QH; y++) {
      for (let x = 0; x < QW; x++) {
        const k = qcl[y * QW + x];
        if (k !== 1 && k !== 3) continue;
        let same = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < QW && yy < QH && qcl[yy * QW + xx] === k) same++;
        }
        if ((k === 1 && same < 2) || (k === 3 && same < 1)) qcl2[y * QW + x] = 2;
      }
    }
    kind = new Uint8Array(n);
    quad = new Uint8Array(n * 4);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (cover[i] < 0.12) continue;
        const [ix, iy] = toImg(c + 0.5, r + 0.5);
        if (LENS.some((L) => inLens(L, ix, iy, LENS_SHRINK))) continue; // the eyes are drawn live
        const nb = (dc, dr) => { const cc = c + dc, rr = r + dr; return cc < 0 || rr < 0 || cc >= cols || rr >= rows ? 0 : solid[rr * cols + cc]; };
        if (solid[i] > 0.8 && nb(-1, 0) > 0.6 && nb(1, 0) > 0.6 && nb(0, -1) > 0.6 && nb(0, 1) > 0.6) { kind[i] = MASS; continue; }
        let same = true, first = -1;
        for (let q = 0; q < 4; q++) {
          const k = qcl2[(r * 2 + (q >> 1)) * QW + c * 2 + (q & 1)];
          quad[i * 4 + q] = k;
          if (first < 0) first = k; else if (k !== first) same = false;
        }
        const v = m[i] / Math.max(0.3, cover[i]);
        if (!same) kind[i] = MIXED;
        else if (first === 0) kind[i] = NONE;
        else if (first === 1) kind[i] = WHITE;
        else if (first === 2) kind[i] = v < 0.46 ? SKIN : LINE;
        else kind[i] = LINE;
      }
    }
    // ink next to the hair is hair (dark tiles in the dark), not a line (a gap)
    hairy = new Uint8Array(n);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (kind[i] !== MIXED && kind[i] !== LINE) continue;
        let near = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const cc = c + dc, rr = r + dr; if (cc >= 0 && rr >= 0 && cc < cols && rr < rows && kind[rr * cols + cc] === MASS) near++; }
        if (near >= 2) hairy[i] = 1;
      }
    }
    inkM = m;
    cellCover = cover;
  }
  let cellCover = null, quad = null, hairy = null;

  /* paint the static raster into the engine buffers, render once, keep a copy */
  function paintBase() {
    if (!kind) return;
    e.setTheme(document.documentElement.dataset.engineTheme);
    e.resize((cols - 0.5) * cellW(), (rows - 0.5) * cellH());
    e.begin(0);
    const dark = !e.isLight;
    // tones: the drawing's paper glows in the dark and is the page in the light
    const T = dark ? { white: 0.84, skin: 0.43, hair: 0.12, ink: -1 } : { white: -1, skin: 0.24, hair: 0.8, ink: 0.9 };
    for (let i = 0; i < cols * rows; i++) {
      const k = kind[i];
      if (!k || k === MIXED) continue;
      const r = (i / cols) | 0, c = i - r * cols;
      const v = inkM[i] / Math.max(0.3, cellCover[i]), a = Math.min(1, cellCover[i] * 1.3);
      const hh = hash2(c * 3.1 + 1.3, r * 1.7 + 5.9);
      if (k === MASS) {
        const tone = T.hair + (hh - 0.5) * (dark ? 0.04 : 0.06);
        const gl = RAMP[clamp(Math.round(4 + (hash2(c + 11, r * 2 + 3) - 0.5) * 4), 2, 7)];
        e.put(i, grey(tone), a, gi(gl), grey(dark ? tone + 0.13 : tone - 0.22), 0.8);
      } else if (k === WHITE) {
        if (T.white >= 0) e.put(i, grey(T.white), a, -1, 0, 0);
      } else if (k === SKIN) {
        const tone = T.skin + (dark ? (0.24 - v) * 0.5 : (v - 0.24) * 0.5);
        // the stipple, pressed in: about as many dots as the drawing has
        const dot = hh < v * 2.2 ? (hh < v * 0.6 ? ':' : hh < v * 1.4 ? '·' : '.') : null;
        e.put(i, grey(tone), a, dot ? gi(dot) : -1, grey(dark ? tone - 0.24 : tone + 0.34), 0.9);
      } else if (k === LINE) {
        if (hairy[i]) e.put(i, grey(T.hair), a, -1, 0, 0);
        else if (T.ink >= 0) e.put(i, grey(T.ink), a, -1, 0, 0);
      }
    }
    e.render();
    // cells a line runs through: a quarter at a time, so the lines stay thin
    const pal = e.atlas().pal;
    for (let i = 0; i < cols * rows; i++) {
      if (kind[i] !== MIXED) continue;
      const r = (i / cols) | 0, c = i - r * cols;
      for (let q = 0; q < 4; q++) {
        const k = quad[i * 4 + q];
        const tone = k === 1 ? T.white : k === 2 ? T.skin : k === 3 ? (hairy[i] ? T.hair : T.ink) : -1;
        if (tone >= 0) quads(c, r, 1 << q, pal[grey(tone)]);
      }
    }
    base = base || document.createElement('canvas');
    base.width = canvas.width; base.height = canvas.height;
    const bg = base.getContext('2d');
    bg.clearRect(0, 0, base.width, base.height);
    bg.drawImage(canvas, 0, 0);
    // where the live parts are, in cells
    lensCells = LENS.map((L) => {
      const out = [];
      const [c0, r0] = toCell(L.cx - L.rx, L.cy - L.ry), [c1, r1] = toCell(L.cx + L.rx, L.cy + L.ry);
      for (let r = Math.max(0, Math.floor(r0)); r <= Math.min(rows - 1, Math.ceil(r1)); r++) {
        for (let c = Math.max(0, Math.floor(c0)); c <= Math.min(cols - 1, Math.ceil(c1)); c++) {
          const [ix, iy] = toImg(c + 0.5, r + 0.5);
          if (inLens(L, ix, iy, LENS_SHRINK)) out.push(c, r);
        }
      }
      return out;
    });
    eyeBox = lensCells.map((lc) => {
      let c0 = 1e9, r0 = 1e9, c1 = -1, r1 = -1;
      for (let j = 0; j < lc.length; j += 2) { c0 = Math.min(c0, lc[j]); c1 = Math.max(c1, lc[j]); r0 = Math.min(r0, lc[j + 1]); r1 = Math.max(r1, lc[j + 1]); }
      return { c0, r0, c1, r1 };
    });
    qbuf = eyeBox.map((b) => new Uint8Array((b.c1 - b.c0 + 1) * 2 * (b.r1 - b.r0 + 1) * 2));
    lidBuf = eyeBox.map((b) => new Int16Array((b.c1 - b.c0 + 1) * 2));
    maskBuf = lensCells.map((lc) => new Uint8Array(lc.length / 2));
    lastKey.fill('');
    paint(true);
  }

  /* ── the live parts ── */
  function restore(b) {
    const cw = e.cw, ch = e.ch;
    const x = b.c0 * cw, y = b.r0 * ch, w = (b.c1 - b.c0 + 1) * cw, hh = (b.r1 - b.r0 + 1) * ch;
    g.clearRect(x, y, w, hh);
    g.drawImage(base, x, y, w, hh, x, y, w, hh);
  }
  /* fill the quarters of a cell named by mask, keeping the mosaic's gaps between cells */
  function quads(c, r, mask, color, alpha = 1) {
    if (!mask) return;
    const cw = e.cw, ch = e.ch, gap = Math.max(1, Math.round(e.dpr * 0.75));
    const hw = Math.round(cw / 2), hh = Math.round(ch / 2);
    g.globalAlpha = alpha;
    g.fillStyle = color;
    if (mask === 15) { g.fillRect(c * cw, r * ch, cw - gap, ch - gap); g.globalAlpha = 1; return; }
    for (let q = 0; q < 4; q++) {
      if (!(mask & (1 << q))) continue;
      const right = q & 1, low = q & 2;
      g.fillRect(c * cw + (right ? hw : 0), r * ch + (low ? hh : 0), right ? cw - gap - hw : hw, low ? ch - gap - hh : hh);
    }
    g.globalAlpha = 1;
  }

  /* what the eye looks like right now: strokes, a lid, a pupil, maybe a picture instead */
  function eyeShape(k) {
    const L = LENS[k];
    const ex = expr && (expr.which === 'both' || expr.which === k) ? expr.kind : null;
    const m = k === 1 ? -1 : 1;
    if (ex === 'happy') return { strokes: [[[L.cx - 18, L.cy + 3], [L.cx, L.cy - 10], [L.cx + 18, L.cy + 3]]] };
    if (ex === 'squint') return { strokes: [[[L.cx - 11 * m, L.cy - 16], [L.cx + 12 * m, L.cy - 1], [L.cx - 11 * m, L.cy + 14]]] };
    if (ex === 'ko') return { strokes: [[[L.cx - 13, L.cy - 12], [L.cx + 13, L.cy + 10]], [[L.cx + 13, L.cy - 12], [L.cx - 13, L.cy + 10]]] };
    const s = eye[k];
    // surprised: the lids fly up out of sight and the pupils go small and round, mid-lens
    if (ex === 'wide') return { lid: null, pupil: { x: L.cx + s.gx * 13, y: L.cy + s.gy * 9, r: 7 } };
    // at rest: the mood's lids (a peek opens one shut eye for a moment)
    const peek = ex === 'peek';
    const shut = (R.shut && !peek) || ex === 'closed';
    const rest = peek ? 0 : lidRest;
    const close = shut ? 1 : Math.max(rest, mix(rest, 1, blink));
    const tilt = peek ? 0 : tiltRest * (1 - close);
    const lid = close < 0.001 && tilt < 0.05 ? LID[k] : LID[k].map(([x, y]) => {
      const u = (x - L.cx) / (L.rx * 0.85);
      const inner = clamp(k === 0 ? u : -u, 0, 1); // toward his nose
      return [x, mix(y, L.cy + 3 + 7 * (1 - Math.min(1, u * u)), close) + tilt * inner];
    });
    const out = { lid, close };
    const px = L.cx + s.gx * 19, py = L.cy - 3.5 + (s.gy > 0 ? s.gy * 10 : s.gy * 3.5);
    const mk = MARKS[ex] ? ex : !ex && R.marks && blink < 0.5 ? R.marks[(markI + (R.march ? 0 : k)) % R.marks.length] : null;
    if (mk) { out.mark = { x: L.cx, y: L.cy + 5, rows: MARKS[mk], hot: HOT.has(mk) }; out.lid = close > 0.2 ? lid : LID[k]; }
    else if (close < 0.6 && !(R.marks && !ex)) out.pupil = { x: px, y: py, r: PUPIL_R[k] };
    if (!ex && R.code && close < 0.6) out.code = codeY;
    return out;
  }

  /* the quarters of the lens that are ink (the frame, the lid, the pupil, strokes), on a grid of
   * quarters over the eye's box that is made once and reused every frame (nothing to collect).
   * Lines are walked a quarter at a time, so they come out one quarter thin. */
  let qbuf = [], lidBuf = [], maskBuf = [];
  function eyeInk(k, sh) {
    const L = LENS[k], b = eyeBox[k];
    const qx0 = b.c0 * 2, qy0 = b.r0 * 2, qw = (b.c1 - b.c0 + 1) * 2, qh = (b.r1 - b.r0 + 1) * 2;
    const ink = qbuf[k], lidRow = lidBuf[k];
    ink.fill(0); lidRow.fill(-1);
    const walk = (pts, lid) => {
      for (let j = 0; j + 1 < pts.length; j++) {
        const x0 = (pts[j][0] - SRC.x) * kx * 2, y0 = (pts[j][1] - SRC.y) * ky * 2;
        const x1 = (pts[j + 1][0] - SRC.x) * kx * 2, y1 = (pts[j + 1][1] - SRC.y) * ky * 2;
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
        for (let s = 0; s <= n; s++) {
          const x = Math.floor(x0 + ((x1 - x0) * s) / n) - qx0, y = Math.floor(y0 + ((y1 - y0) * s) / n) - qy0;
          if (x < 0 || y < 0 || x >= qw || y >= qh) continue;
          ink[y * qw + x] = 1;
          if (lid && y > lidRow[x]) lidRow[x] = y;
        }
      }
    };
    if (sh.strokes) for (const pts of sh.strokes) walk(pts, false);
    if (sh.lid) walk(sh.lid, true);
    const lc = lensCells[k], p = sh.pupil;
    for (let j = 0; j < lc.length; j += 2) {
      for (let q = 0; q < 4; q++) {
        const x = lc[j] * 2 + (q & 1) - qx0, y = lc[j + 1] * 2 + (q >> 1) - qy0;
        const ix = SRC.x + (x + qx0 + 0.5) / (2 * kx), iy = SRC.y + (y + qy0 + 0.5) / (2 * ky);
        if (!inLens(L, ix, iy, 0.5)) { ink[y * qw + x] = 1; continue; }
        if (!p) continue;
        const under = !sh.lid || (lidRow[x] >= 0 ? y > lidRow[x] : iy > lidAt(sh.lid, ix));
        if (under && (ix - p.x) ** 2 + (iy - p.y) ** 2 < p.r * p.r) ink[y * qw + x] = 1;
      }
    }
    return { ink, qx0, qy0, qw };
  }
  function lidAt(lid, x) {
    if (x <= lid[0][0]) return lid[0][1];
    for (let j = 0; j + 1 < lid.length; j++) {
      const [ax, ay] = lid[j], [bx, by] = lid[j + 1];
      if (x <= bx) return ay + ((by - ay) * (x - ax)) / (bx - ax);
    }
    return lid[lid.length - 1][1];
  }

  /* coding: his screen in his glasses, a few lines of code (the same lines in both lenses), scrolled
   * by `scroll` quarters; a line is a quarter tall with a quarter of gap under it. The low four bits
   * are the words, the high four the first word of a line (a keyword: it gets the accent) */
  function codeMask(k, c, r, scroll) {
    const b = eyeBox[k];
    let mk = 0;
    for (let q = 0; q < 4; q++) {
      const qx = (c - b.c0) * 2 + (q & 1), qy = (r - b.r0) * 2 + (q >> 1) + scroll;
      if (qy & 1) continue;
      const line = qy >> 1;
      const indent = 2 + Math.floor(hash2(line * 1.31, 7.7) * 3) * 2;
      const len = 4 + Math.floor(hash2(line * 0.77, 3.1) * 8);
      const x = qx - indent;
      if (x < 0 || x >= len) continue;
      const kw = len > 5 ? 2 + Math.floor(hash2(line, 1.3) * 2) : 0; // where the keyword ends, and a space
      if (kw && x === kw) continue;
      mk |= (kw && x < kw ? 16 : 1) << q;
    }
    return mk;
  }

  function paintEye(k, force) {
    const sh = eyeShape(k);
    const lc = lensCells[k];
    const { ink, qx0, qy0, qw } = eyeInk(k, sh);
    const masks = maskBuf[k];
    let key = 2166136261;
    for (let j = 0, m = 0; j < lc.length; j += 2, m++) {
      const x = lc[j] * 2 - qx0, y = lc[j + 1] * 2 - qy0, i = y * qw + x;
      const mk = ink[i] | (ink[i + 1] << 1) | (ink[i + qw] << 2) | (ink[i + qw + 1] << 3);
      masks[m] = mk;
      key = Math.imul(key ^ mk, 16777619);
    }
    // a picture in place of the pupil: its pixels, a quarter cell each, grouped by cell
    let marks = null;
    if (sh.mark) {
      marks = new Map();
      const m = sh.mark, h0 = m.rows.length, w0 = m.rows[0].length;
      const mx0 = Math.round((m.x - SRC.x) * kx * 2 - w0 / 2), my0 = Math.round((m.y - SRC.y) * ky * 2 - h0 / 2);
      for (let y = 0; y < h0; y++) {
        for (let x = 0; x < w0; x++) {
          if (m.rows[y][x] !== 'X') continue;
          const qx = mx0 + x, qy = my0 + y, ck = (qy >> 1) * 4096 + (qx >> 1);
          if (!inLens(LENS[k], SRC.x + (qx + 0.5) / (2 * kx), SRC.y + (qy + 0.5) / (2 * ky), 1)) continue; // never over the frame
          marks.set(ck, (marks.get(ck) || 0) | (1 << ((qy & 1) * 2 + (qx & 1))));
        }
      }
      key = `${key}|${mx0},${my0},${m.rows.join('/')}`;
    }
    if (sh.code != null) key = `${key}|c${sh.code}`;
    if (!force && key === lastKey[k]) return;
    lastKey[k] = key;
    restore(eyeBox[k]);
    const pal = e.atlas().pal;
    const dark = !e.isLight;
    for (let j = 0; j < lc.length; j += 2) {
      const mk = masks[j / 2];
      if (dark) quads(lc[j], lc[j + 1], 15 & ~mk, pal[grey(0.84)]);
      else quads(lc[j], lc[j + 1], mk, pal[grey(0.9)]);
    }
    if (sh.code != null) {
      const words = pal[grey(dark ? 0.42 : 0.55)], key = pal[red(dark ? 0.8 : 0.9)];
      for (let j = 0; j < lc.length; j += 2) {
        const mk = codeMask(k, lc[j], lc[j + 1], sh.code), open = ~masks[j / 2];
        if (mk & 15 & open) quads(lc[j], lc[j + 1], mk & 15 & open, words, 0.85);
        if ((mk >> 4) & open) quads(lc[j], lc[j + 1], (mk >> 4) & open, key, 0.9);
      }
    }
    if (marks) {
      const col = pal[sh.mark.hot ? red(dark ? 0.8 : 0.95) : grey(dark ? 0.05 : 0.9)];
      for (const [ck, mk] of marks) quads(ck % 4096, Math.floor(ck / 4096), mk, col);
    }
  }

  /* redraw only the parts whose cells changed */
  function paint(force = false) {
    if (!base) return;
    paintEye(0, force); paintEye(1, force);
  }

  /* ── the clock: gaze easing, blinks, the mood's lids, expressions ── */
  function tick(t, dt) {
    if (!ready || dead) { surf.pause(); return; }
    dt = Math.min(dt, 0.05);
    clock += dt;
    const snap = reduced();
    let moving = false;
    // where the eyes go: the pointer (as much of it as the mood takes), or his work when he is busy
    const busy = R.work && clock > glanceUntil && clock > holdLook;
    for (let k = 0; k < 2; k++) {
      const s = eye[k];
      let tx = s.tx * R.follow, ty = s.ty * R.follow;
      if (busy) { tx = work.tx; ty = work.ty; }
      else if (clock < glanceUntil || clock < holdLook) { tx = s.tx; ty = s.ty; }
      if (R.droop) ty = clamp(ty * 0.5 + R.droop, -1, 1);
      const kk = snap ? 1 : 1 - Math.exp(-dt * (clock < holdLook ? 24 : R.ease));
      s.gx += (tx - s.gx) * kk; s.gy += (ty - s.gy) * kk;
      if (Math.abs(tx - s.gx) + Math.abs(ty - s.gy) > 0.004) moving = true;
    }
    if (blinkT >= 0) {
      blinkT += dt;
      blink = blinkT >= blinkS ? 0 : Math.sin((Math.PI * blinkT) / blinkS);
      // a new mood comes in behind the lids
      if (pending && blinkT >= blinkS * 0.5) setRest(pending);
      if (blinkT >= blinkS) { blinkT = -1; if (blink2) { blink2 = 0; blinkT = -0.12; } }
    } else if (blinkT > -1 && blinkT < 0) {
      blinkT += dt; // the gap before a double blink's second one
      if (blinkT >= 0) blinkT = 0;
    }
    if (pending && blinkT === -1) setRest(pending);
    const lidT = R.lid || 0, tiltT = R.tilt || 0;
    const kl = snap ? 1 : 1 - Math.exp(-dt * 5);
    lidRest += (lidT - lidRest) * kl; tiltRest += (tiltT - tiltRest) * kl;
    if (Math.abs(lidT - lidRest) + Math.abs(tiltT - tiltRest) * 0.1 > 0.003) moving = true;
    else { lidRest = lidT; tiltRest = tiltT; }
    if (expr && clock > expr.until) expr = null;
    paint();
    if (!moving && blinkT === -1 && !expr && !pending) surf.pause();
  }

  function scheduleBlink() {
    clearTimeout(blinkTimer);
    if (dead || reduced() || !R.blink) return;
    const [a, b] = R.blink;
    blinkTimer = setTimeout(() => {
      if (dead) return;
      if (!expr && blinkT === -1) { blinkS = R.blinkS || 0.16; blinkT = 0; blink2 = Math.random() < 0.2 ? 1 : 0; wakeUp(); }
      scheduleBlink();
    }, a + Math.random() * (b - a));
  }

  /* ── the mood ── */
  function stopMoodTimers() {
    clearInterval(beatTimer); clearInterval(codeTimer); clearTimeout(readTimer); clearTimeout(nodTimer); clearTimeout(catchTimer);
    beatTimer = codeTimer = readTimer = nodTimer = catchTimer = 0;
    nodAnim?.cancel(); nodAnim = null;
  }
  function setRest(name) {
    pending = null;
    moodName = name;
    R = REST[name] || REST.online;
    wrap.classList.toggle('off', !!R.shut);
    stopMoodTimers();
    lastKey.fill('');
    if (!reduced()) {
      if (R.marks) beatTimer = setInterval(() => { markI++; wakeUp(); }, name === 'listening' ? 640 : 520);
      if (R.code) codeTimer = setInterval(() => { codeY += 2; wakeUp(); }, 1100);
      if (R.work === 'read') read();
      if (R.nod) nodLater();
    }
    if (R.work === 'screen') { work.tx = name === 'dnd' ? -0.18 : -0.3; work.ty = 0.32; }
    scheduleBlink();
    wakeUp();
  }
  /* coding: his eyes go along a line, a few words at a time, then back for the next one */
  function read() {
    readTimer = setTimeout(() => {
      if (dead) return;
      work.n++;
      if (work.tx > 0.32 || Math.random() < 0.12) { work.tx = -0.62 + Math.random() * 0.1; work.ty = 0.22 + ((work.n * 0.07) % 0.3); }
      else work.tx += 0.13 + Math.random() * 0.1;
      wakeUp();
      read();
    }, 230 + Math.random() * 260);
  }
  /* idle: every so often his head drops, and he catches it */
  function nodLater() {
    nodTimer = setTimeout(() => {
      if (dead || moodName !== 'idle') return;
      if (bobbing) { nodLater(); return; } // (busy bobbing: the nod waits for the next one)
      nodAnim = canvas.animate?.([
        { rotate: '0deg', translate: '0 0', easing: 'cubic-bezier(.5, 0, .9, .6)' },
        { rotate: '3.4deg', translate: '0 7px', offset: 0.78, easing: 'cubic-bezier(.2, 1.4, .5, 1)' },
        { rotate: '-0.6deg', translate: '0 -2px', offset: 0.88 },
        { rotate: '0deg', translate: '0 0' },
      ], { duration: 2300 }) || null;
      // the catch: his eyes fly open as his head comes back up
      clearTimeout(catchTimer);
      catchTimer = setTimeout(() => { if (!dead && moodName === 'idle') setExpr('wide', 260); }, 1800);
      nodLater();
    }, 7000 + Math.random() * 6000);
  }

  function setExpr(k, ms, which = 'both') {
    expr = { kind: k, until: clock + ms / 1000, which };
    wakeUp();
  }

  /* ── pokes: something physical, never a word ── */
  function poke(ev) {
    if (!ready) return;
    const r = canvas.getBoundingClientRect();
    const ix = SRC.x + ((ev.clientX - r.left) / r.width) * SRC.w, iy = SRC.y + ((ev.clientY - r.top) / r.height) * SRC.h;
    pokes = pokes.filter((p) => clock - p < 2.4);
    pokes.push(clock);
    sfx.play('pop', { pitch: 0.85 + Math.random() * 0.4, gain: 0.8 });
    fx.burst(ev.clientX, ev.clientY, { n: 5, chars: '·*+', color: 'ink', speed: 110 });
    kick(wrap, { s: 0.92, x: (Math.random() - 0.5) * 6 });
    onPoke?.();
    if (pokes.length >= 6) { pokes = []; setExpr('dizzy', 1500); return; }
    // asleep or away: one eye opens to see who it is, and shuts again
    if (R.shut) { setExpr('peek', 900, ev.clientX < r.left + r.width / 2 ? 0 : 1); return; }
    if (moodName === 'idle') { setExpr('wide', 650); return; }
    if (LENS.some((L) => inLens(L, ix, iy, -10))) { setExpr('squint', 750); return; }
    if (ix > 255 && ix < 302 && iy > 332 && iy < 390) {
      // the nose: he looks at it, cross-eyed
      look(ev.clientX, ev.clientY, 'ptr', true);
      holdLook = clock + 1;
      return;
    }
    if (ix > 240 && ix < 352 && iy > 388 && iy < 442) { setExpr('wide', 500); kick(wrap, { s: 1.05, y: -6 }); return; }
    const c = Math.floor((ix - SRC.x) * kx), rr = Math.floor((iy - SRC.y) * ky);
    if (iy < 250 || kind?.[rr * cols + c] === MASS) {
      // the hair: his eyes go up to see what you did to it
      eye[0].ty = eye[1].ty = -1; holdLook = clock + 0.8; wakeUp();
      return;
    }
    if (moodName === 'dnd' || moodName === 'coding') { setExpr('squint', 600); return; }
    if (blinkT === -1) { blinkS = 0.14; blinkT = 0; blink2 = 1; }
    wakeUp();
  }

  /* ── where he looks ── */
  function look(x, y, from = 'ptr', force = false) {
    if (!ready || (!force && clock < holdLook)) return;
    if (R.work && from === 'pet') return; // busy: the pet can do what it likes
    const sc = (cols * cellW()) / SRC.w, scy = (rows * cellH()) / SRC.h;
    let moved = 0;
    for (let k = 0; k < 2; k++) {
      const L = LENS[k];
      const dx = x - (left + (L.cx - SRC.x) * sc), dy = y - (top + (L.cy - SRC.y) * scy);
      const k2 = 1.2 / (Math.hypot(dx, dy) + 100);
      const tx = clamp(dx * k2, -1, 1), ty = clamp(dy * k2, -1, 1);
      moved += Math.abs(tx - eye[k].tx) + Math.abs(ty - eye[k].ty);
      eye[k].tx = tx; eye[k].ty = ty;
    }
    // busy, he still glances up at you when you move (or at the ball, when you play)
    if (R.work && (from === 'ptr' || from === 'ball') && moved > 0.02) glanceUntil = clock + (from === 'ball' ? 0.6 : 1.3);
    // a wandering pet nudges the target a hair every frame: only wake for a real change
    if (moved > 0.01) wakeUp();
  }

  function react(k) {
    if (!ready) return;
    if (k === 'cheer') { setExpr('happy', 900); kick(wrap, { s: 1.07, y: -8 }); }
    else if (k === 'star') { setExpr('star', 1100); kick(wrap, { s: 1.1, y: -10 }); }
    else if (k === 'wince') { setExpr('squint', 1300); kick(wrap, { s: 0.93, y: 5 }); }
    else if (k === 'ko') { setExpr('ko', 1000); kick(wrap, { s: 0.88, x: (Math.random() < 0.5 ? -1 : 1) * 14 }); }
    else if (k === 'wide') setExpr('wide', 900);
  }

  /* the mood from his presence: { status: online | idle | dnd | offline, act: coding | playing |
   * watching | null, music: bool }. It changes behind a blink; music makes his head bob. */
  function mood(m = {}) {
    const name = restName({ status: m.status || 'online', act: m.act || null, music: !!m.music });
    const bob = !!m.music && m.status !== 'offline' && !reduced();
    if (bob !== bobbing) { bobbing = bob; canvas.classList.toggle('bob', bob); if (bob) { nodAnim?.cancel(); nodAnim = null; } }
    if (name === moodName && !pending) return;
    if (!ready || reduced() || R.shut || REST[name].shut) { setRest(name); return; }
    pending = name;
    if (blinkT === -1) { blinkS = 0.2; blinkT = 0; blink2 = 0; }
    wakeUp();
  }

  /* ── wiring ── */
  const onDown = (ev) => { if (ev.button) return; poke(ev); };
  wrap.addEventListener('pointerdown', onDown);
  const onTheme = () => { if (ready) paintBase(); };
  window.addEventListener('themechange', onTheme);
  let rt = 0;
  const onResize = () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (dead) return; if (layout() && imgRef) rasterize(imgRef); if (ready) paintBase(); }, 140);
  };
  window.addEventListener('resize', onResize);

  // read the drawing while nothing else is happening
  let imgRef = null, idleH = 0;
  layout();
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  const cancelIdle = window.cancelIdleCallback || clearTimeout;
  loadImage().then((img) => {
    if (dead) return;
    imgRef = img;
    idleH = idle(() => {
      idleH = 0;
      if (dead) return;
      rasterize(img);
      // draw on the next frame, then show it, a row at a time
      requestAnimationFrame(() => {
        if (dead) return;
        paintBase();
        ready = true;
        wrap.classList.add('on');
        setRest(pending || moodName);
      });
    }, { timeout: 1500 });
  }).catch(() => { if (!dead) wrap.remove(); });

  return {
    el: wrap,
    get ready() { return ready; },
    get mood() { return moodName; },
    look,
    react,
    mood,
    /* the round part of him, for things that bounce off it (client px) */
    collider() {
      if (!ready || away) return null;
      const sc = (cols * cellW()) / SRC.w, scy = (rows * cellH()) / SRC.h;
      return { x: left + (HEAD.x - SRC.x) * sc, y: top + (HEAD.y - SRC.y) * scy, r: HEAD.r * sc };
    },
    box() { return away ? null : { left, top, width: cols * cellW(), height: rows * cellH() }; },
    destroy() {
      dead = true;
      surf.remove();
      stopMoodTimers();
      clearTimeout(blinkTimer); clearTimeout(rt);
      if (idleH) cancelIdle(idleH);
      window.removeEventListener('themechange', onTheme);
      window.removeEventListener('resize', onResize);
      wrap.removeEventListener('pointerdown', onDown);
      wrap.remove();
    },
  };
}
