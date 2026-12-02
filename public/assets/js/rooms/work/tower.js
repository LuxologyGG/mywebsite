/*
 * work/tower.js: TOWER, the shelf's game. The builds become blocks of lit
 * cells, each with its name and year on it, and slide back and forth over
 * the stack: tap, click or press space to drop one. Whatever hangs over the
 * floor below is sliced off and tumbles away cell by cell. Land it (nearly)
 * exactly and it keeps its whole width: "perfect!"; three in a row and it
 * grows back a little. Every floor is a touch faster. Miss the stack and the
 * round is over. Score = floors.
 *
 * The arcade covers the room between the frame and the phone's tab bar. One
 * CellCanvas (stage/cells.js, fps 120 while it is open) draws the sky, the
 * ground and the stack, and rises with the tower (whole rows on the canvas,
 * the leftover part of a row as a translate, so the camera glides). A plain
 * canvas over it draws the moving things, the slider and the debris, from
 * the same glyph atlas at device-pixel positions: they glide too, instead of
 * stepping a cell at a time. The shell (play/shell.js) brings the cards, the
 * 3-2-1, the score, pause and the way out. Closing it puts the shelf back
 * exactly as it was: the arcade never touched it.
 *
 * Reduced motion: the game plays the same; the sky holds still, the camera
 * cuts instead of gliding, and sliced-off pieces fade where they are.
 */

import { h, reduced } from '../../core/util.js';
import { gi, grey, red } from '../../field/engine.js';
import { gameShell } from '../../play/shell.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { CARDS } from './data.js';

const FH = 3; // rows per floor
const T0 = 2.3, T_MIN = 1.02, T_STEP = 0.034; // seconds for a full sweep: at the start, at the end, per floor
const TOL_S = 0.042; // how close (in time) counts as perfect
const GROW_AT = 3; // perfects in a row before a block grows back
const FALL_S = 0.8; // a miss falls this long before the card
const ON_S = 0.32, OFF_S = 0.2; // the arcade powers on and off like a tube

/* labels: the build's name and year, shorter as the block gets narrower */
const yearOf = (c) => (/\d/.test(c.year) ? c.year.replace(/\s*[–-]\s*/g, '-') : c.year === 'ongoing' ? 'ongoing' : '');
const LABELS = CARDS.map((c) => {
  const y = yearOf(c), first = c.title.split(' ')[0];
  return [...new Set([y ? `${c.title} · ${y}` : c.title, c.title, first, first.slice(0, 4), first.slice(0, 2)])];
});
function labelFor(k, w) {
  if (k < 0) return w >= 12 ? 'II · work' : '';
  for (const v of LABELS[k]) if (v.length <= w - 2) return v;
  return '';
}

/* a fast integer hash for the sky (0..1) */
function hh(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/* clouds: a few to a band of sky, placed by hash, so the same sky comes back every round */
const CLOUDS = [
  ['   .--.', '.-(    ).', '(___.__)__)'],
  [' .-.', '(   ).', ' `--\''],
  ['      .--.', '   .-(    ).-.', '  (___.__)____)'],
];
function cloudsIn(band, cols) {
  const out = [];
  const n = 1 + Math.floor(hh(band, 5) * 2.2);
  for (let k = 0; k < n; k++) {
    const art = Math.floor(hh(band, 11 + k) * CLOUDS.length);
    out.push({ art, x: Math.floor(hh(band, 23 + k) * (cols + 10)) - 6, y: -(band * 12) - Math.floor(hh(band, 41 + k) * 8) });
  }
  return out;
}

const ENDINGS = [
  [0, 'gravity wins this one.'],
  [1, 'a cozy little stack.'],
  [5, 'a respectable walk-up.'],
  [10, 'that is a real building.'],
  [20, 'skyline material.'],
  [35, 'okay, show-off.'],
];
const ending = (n) => ENDINGS.reduce((a, [k, s]) => (n >= k ? s : a), ENDINGS[0][1]);

/*
 * createTower(view, { cells, onOpen, onClose }): the arcade, built the first time it opens.
 * open({ x, y }) shows the start card (x, y: where the click came from, for a burst).
 */
export function createTower(view, { cells, onOpen, onClose } = {}) {
  let arcade = null, world = null, over = null, og = null, game = null, cv = null, ro = null;
  let dead = false, offTok = 0, opened = 0, inerts = [];
  let W = 0, H = 0, dpr = 1; // the arcade in CSS px

  // ── the world: floors stack upward from the ground (row 0); y grows downward, in rows ──
  let cols = 0, viewRows = 0, W0 = 0, A = 0, cx0 = 0;
  let stack = [], slider = null, parts = [], rings = [];
  let phase = 'attract', clock = 0, fallAt = 0, streak = 0, missed = 0;
  let camY = 0, shake = 0, shakeV = 0, openAt = -1, offAt = -1;
  let lastX = 0, lastT = 0; // the slider at the last frame, for drops between frames
  let lastTr = '';

  const floors = () => stack.length - 1;
  // the clouds between floor 6 and floor 40 or so (a band is 12 rows of sky)
  const cloudsNear = (Y0, R) => {
    const out = [];
    for (let band = Math.max(2, Math.floor(-(Y0 + R) / 12)); band <= Math.min(11, Math.ceil(-Y0 / 12) + 1); band++) out.push(...cloudsIn(band, cols));
    return out;
  };
  const floorTop = (f) => -(f + 1) * FH; // the top row of floor f (0 is the foundation)
  const sweep = (f) => Math.max(T_MIN, T0 - T_STEP * f);
  const speed = (f) => (2 * A) / sweep(f);

  function geometry(e) {
    const oldCx = cx0;
    cols = e.cols;
    viewRows = H / e.cellH;
    W0 = Math.max(14, Math.min(42, Math.round(cols * 0.42)));
    A = Math.min(W0 * 1.12, cols / 2 - 2);
    cx0 = Math.floor(cols / 2);
    // a resize mid-round keeps the tower centred
    if (stack.length && oldCx && oldCx !== cx0) {
      const d = cx0 - oldCx;
      for (const f of stack) f.x += d;
      if (slider) { slider.c += d; slider.tc += d; }
    }
  }

  function reset() {
    stack = [{ x: cx0 - (W0 >> 1), w: W0, k: -1, t0: -9, perfect: false }];
    parts = []; rings = []; streak = 0; markF = 0;
    spawn();
    camY = camTarget();
    shake = 0; shakeV = 0;
  }

  function spawn() {
    const top = stack[stack.length - 1], f = stack.length;
    const tc = top.x + top.w / 2, dir = f % 2 ? 1 : -1;
    slider = { w: top.w, k: (f - 1) % CARDS.length, c: tc - dir * A, dir, tc, born: clock };
    lastX = slider.c - slider.w / 2; lastT = performance.now();
  }

  function camTarget() {
    const f = stack.length; // the slider's floor
    return Math.min(floorTop(f) - 0.34 * viewRows, -0.8 * viewRows);
  }

  // ── a drop ──
  function sliderX(at = performance.now()) {
    // where the slider is right now, between frames (the frame drew it a moment ago)
    if (!slider) return 0;
    const v = speed(floors()) * slider.dir;
    let c = slider.c + v * Math.min(0.05, Math.max(0, (at - lastT) / 1000));
    const lo = slider.tc - A, hi = slider.tc + A;
    if (c > hi) c = 2 * hi - c; else if (c < lo) c = 2 * lo - c;
    return c - slider.w / 2;
  }

  function drop() {
    if (phase !== 'play' || !slider || game?.state !== 'play') return;
    if (clock - slider.born < 0.12) return; // a new block can't be dropped the instant it appears
    const top = stack[stack.length - 1];
    const x = sliderX(), w = slider.w, k = slider.k;
    const v = speed(floors());
    const tol = Math.max(0.55, Math.min(1.6, v * TOL_S));
    const fy = floorTop(stack.length);
    if (Math.abs(x - top.x) <= tol) {
      // perfect: snapped onto the floor below, the whole width kept
      streak++;
      let nx = top.x, nw = w;
      const grow = streak >= GROW_AT && (streak - GROW_AT) % 2 === 0 && nw < W0;
      if (grow) { const add = Math.min(2, W0 - nw); nw += add; nx -= add >> 1; }
      stack.push({ x: nx, w: nw, k, t0: clock, perfect: true });
      rings.push({ x: nx, w: nw, y: fy, t0: clock });
      game.say(streak > 1 ? `perfect x${streak}` : 'perfect!');
      sfx.play('coin', { pitch: 1 + Math.min(10, streak - 1) * 0.06 });
      if (grow) { setTimeout(() => game?.state === 'play' && game.say('+ wider', { color: 'ink' }), 260); sfx.play('pop', { pitch: 1.4 }); }
      kickCam(1.6);
    } else {
      const xi = Math.round(x);
      const a = Math.max(xi, top.x), b = Math.min(xi + w, top.x + top.w);
      if (b - a < 1) { miss(xi, w, k, fy); return; }
      streak = 0;
      stack.push({ x: a, w: b - a, k, t0: clock, perfect: false });
      // the part that hangs over falls, cell by cell
      const side = xi < top.x ? -1 : 1;
      for (let c = xi; c < xi + w; c++) if (c < a || c >= b) shatter(c, fy, k, w, xi, side, 0);
      sfx.play('hit', { pitch: 0.8 + 0.4 * ((b - a) / w) });
      kickCam(3);
    }
    const n = floors();
    game.score(n);
    if (n % 10 === 0) milestone(n);
    spawn();
  }

  /* every ten floors: the height mark lights up and says so */
  let markF = 0, markAt = -9;
  function milestone(n) {
    markF = n; markAt = clock;
    sfx.play('coin', { pitch: 1.5 });
    const e = cv?.e;
    if (!e || !arcade) return;
    const r = arcade.getBoundingClientRect();
    const x = r.left + (Math.max(1, cx0 - (W0 >> 1) - 9) + 2) * e.cellW, y = r.top + (floorTop(n) + 1.5 - camTarget()) * e.cellH;
    fx.pop(x, y - 14, `${n} floors`, { color: 'ink', size: 16, ttl: 1.2 });
  }

  function miss(xi, w, k, fy) {
    for (let c = xi; c < xi + w; c++) shatter(c, fy, k, w, xi, slider.dir, slider.dir * speed(floors()) * 0.35);
    slider = null; missed = k;
    phase = 'fall'; fallAt = clock;
    sfx.play('thud');
    kickCam(9);
  }

  /* one cell of a block becomes a tumbling piece: its tile, its glyph, its colours */
  function shatter(c, fy, k, w, x0, side, push) {
    const label = labelFor(k, w), l0 = Math.floor((w - label.length) / 2);
    for (let r = 0; r < FH; r++) {
      const ch = r === 1 ? label[c - x0 - l0] : undefined;
      parts.push({
        x: c + 0.5, y: fy + r + 0.5, // cells
        vx: push ? push * (0.7 + Math.random() * 0.5) + (Math.random() - 0.5) * 2 : side * (1.2 + Math.random() * 4),
        vy: push ? -Math.random() * 2.5 : -(0.6 + Math.random() * 3.4),
        a: 0, va: side * (2.5 + Math.random() * 7) + (Math.random() - 0.5) * 3,
        r, g: ch && ch !== ' ' ? gi(ch) : -1, t0: clock, ttl: 1.6 + Math.random() * 0.6,
      });
    }
    if (parts.length > 900) parts.splice(0, parts.length - 900);
  }

  function kickCam(px) { if (!reduced()) shakeV += px * 22; }

  // ── one frame ──
  function advance(dt) {
    clock += dt;
    const st = game?.state;
    // the countdown starts a new round: a clean tower to look at while it counts
    if (st === 'count' && phase !== 'count') { phase = 'count'; reset(); }
    if (st === 'play' && phase === 'count') { phase = 'play'; slider.born = clock; }
    const moving = slider && (phase === 'play' || phase === 'attract') && (st === 'play' || st === 'card');
    if (moving) {
      const v = speed(floors()) * slider.dir * (phase === 'attract' ? 0.45 : 1);
      let c = slider.c + v * dt;
      const lo = slider.tc - A, hi = slider.tc + A;
      if (c > hi) { c = 2 * hi - c; slider.dir = -1; } else if (c < lo) { c = 2 * lo - c; slider.dir = 1; }
      slider.c = c;
    }
    if (slider) { lastX = slider.c - slider.w / 2; lastT = performance.now(); }
    if (phase === 'fall' && clock - fallAt > FALL_S && st === 'play') {
      phase = 'over';
      const n = floors();
      game.over({ score: n, line: `${CARDS[missed]?.title || 'that one'} fell off. ${ending(n)}` });
    }
    // the camera follows the top; a drop gives it a little weight
    const want = camTarget();
    if (reduced()) camY = want; else camY += (want - camY) * (1 - Math.exp(-dt * 6.5));
    shakeV += (-shake * 420 - shakeV * 18) * dt; shake += shakeV * dt;
    if (Math.abs(shake) < 0.05 && Math.abs(shakeV) < 1) { shake = 0; shakeV = 0; }
    // debris: thrown, spinning, falling (or, with reduced motion, fading where it was cut)
    const g = 58; // rows/s², in cells
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (clock - p.t0 > (reduced() ? 0.35 : p.ttl)) { parts.splice(i, 1); continue; }
      if (reduced()) continue;
      p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
      if (p.y - camY > viewRows + 4) parts.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) if (clock - rings[i].t0 > 0.5) rings.splice(i, 1);
  }

  // ── drawing: the sky, the ground, the stack (cells) ──
  let G = null;
  const glyphs = () => G || (G = { dot: gi('·'), plus: gi('+'), star: gi('*'), plank: gi('▀'), dirt: gi('.'), comma: gi(','), dash: gi('─'), soft: gi('░'), mid: gi('▒') });

  function paintCells(e, t) {
    const Gl = glyphs();
    const { cols: C, rows: R } = e;
    const TC = e.tileC, TA = e.tileA, GG = e.glyph, GC = e.glyphC, GA = e.glyphA;
    const shakeRows = shake / e.cellH;
    const top = camY - shakeRows;
    const Y0 = Math.floor(top);
    // the canvas moves by the part of a row the camera is between, in whole device pixels
    const frac = Math.round((top - Y0) * e.ch) / e.dpr;
    const tr = frac ? `0 ${(-frac).toFixed(2)}px` : '';
    if (tr !== lastTr) { lastTr = tr; world.style.translate = tr; }
    const still = reduced();
    const light = e.isLight;

    // the sky: a few stars low down, more the higher you go; clouds between floors 8 and 40
    for (let k = 0; k < R; k++) {
      const y = Y0 + k;
      if (y >= -1) break;
      const alt = -y / FH;
      const dens = 0.003 + 0.016 * Math.min(1, alt / 70);
      const row = k * C;
      for (let c = 0; c < C; c++) {
        const v = hh(c, y);
        if (v >= dens) continue;
        const tw = still ? 0.6 : 0.45 + 0.4 * Math.sin(t * (0.8 + v * 900) + v * 7000);
        const i = row + c;
        GG[i] = v < dens * 0.08 ? Gl.star : v < dens * 0.3 ? Gl.plus : Gl.dot;
        GC[i] = grey(0.4 + (v / dens) * 0.3); GA[i] = Math.max(1, Math.round(tw * 6));
      }
    }
    // clouds: little ASCII ones, pinned to the sky (the camera rising past them is their motion)
    for (const cl of cloudsNear(Y0, R)) {
      const art = CLOUDS[cl.art];
      for (let r = 0; r < art.length; r++) {
        const k = cl.y + r - Y0;
        if (k < 0 || k >= R) continue;
        const line = art[r];
        for (let j = 0; j < line.length; j++) {
          const ch = line[j], c = cl.x + j;
          if (ch === ' ' || c < 0 || c >= C) continue;
          const i = k * C + c;
          GG[i] = gi(ch); GC[i] = grey(light ? 0.36 : 0.42); GA[i] = 5;
        }
      }
    }
    // height marks every five floors, left of the tower
    const markX = Math.max(1, cx0 - (W0 >> 1) - 9);
    for (let f = 5; ; f += 5) {
      const y = floorTop(f) + 1, k = y - Y0;
      if (k < 0) break;
      if (k >= R) continue;
      const lit = f === markF && clock - markAt < 1.4;
      e.text(markX, k, `${String(f).padStart(2, ' ')} ─`, lit ? red(1) : grey(f % 10 ? 0.38 : 0.55), lit || !(f % 10) ? 0.9 : 0.7);
    }
    // the ground: a plank the width of the room, a little dirt under it
    for (let k = Math.max(0, -Y0); k < R; k++) {
      const y = Y0 + k, row = k * C;
      for (let c = 0; c < C; c++) {
        const i = row + c;
        if (y === 0) { TC[i] = grey(0.2); TA[i] = 5; GG[i] = Gl.plank; GC[i] = grey(0.42); GA[i] = 5; continue; }
        const v = hh(c, y * 7 + 3);
        if (v < 0.07) { GG[i] = v < 0.02 ? Gl.comma : Gl.dirt; GC[i] = grey(0.3); GA[i] = 3; }
      }
    }
    // the stack: the floors fade into standby grey the further down they are
    const n = stack.length, topF = n - 1;
    for (let f = 0; f < n; f++) {
      const fl = stack[f], y0 = floorTop(f);
      if (y0 + FH - 1 < Y0 || y0 > Y0 + R) continue;
      const depth = topF - f;
      const hot = clock - fl.t0;
      block(e, Y0, fl.x, fl.w, y0, fl.k, { depth, flash: hot < 0.16 ? 1 - hot / 0.16 : 0, base: f === 0, light });
    }
    // where the slider would land: the floor under it warms up
    if (slider && (phase === 'play' || phase === 'attract')) {
      const top = stack[topF], y = floorTop(topF) - Y0;
      if (y >= 0 && y < R) {
        const sx = Math.round(slider.c - slider.w / 2);
        const a = Math.max(sx, top.x), b = Math.min(sx + slider.w, top.x + top.w);
        for (let c = Math.max(0, a); c < Math.min(C, b); c++) { const i = y * C + c; if (TA[i]) TC[i] = Math.min(23, TC[i] + 2); }
      }
    }
    // powering on: a line opens across the middle, then the picture comes up from it
    if (openAt >= 0 || offAt >= 0) tube(e, t);
  }

  /* one floor, in cells: three rows of lit tiles, the name on the middle one */
  function block(e, Y0, x, w, y0, k, { depth = 0, flash = 0, base = false, light = false }) {
    const { cols: C, rows: R } = e;
    const TC = e.tileC, TA = e.tileA, GG = e.glyph, GC = e.glyphC, GA = e.glyphA;
    const fade = Math.min(1, depth / 9);
    const label = labelFor(k, w), l0 = Math.floor((w - label.length) / 2);
    const ink = light ? grey(0.02) : grey(1);
    for (let r = 0; r < FH; r++) {
      const kk = y0 + r - Y0;
      if (kk < 0 || kk >= R) continue;
      const row = kk * C;
      // lit from above: the top row brightest, a darker bottom row reads as the seam between floors
      const tone = (r === 0 ? 0.98 : r === 1 ? 0.84 : 0.6) - fade * 0.3;
      const tc = base ? grey(r === 2 ? 0.16 : 0.24) : flash > 0.5 ? (light ? red(1) : grey(0.95)) : fade > 0.85 ? grey(0.32 - (r === 2 ? 0.08 : 0)) : red(tone);
      const ta = base ? 6 : 7;
      for (let c = 0; c < w; c++) {
        const col = x + c;
        if (col < 0 || col >= C) continue;
        const i = row + col;
        TC[i] = tc; TA[i] = ta;
        if (r === 1) {
          const ch = label[c - l0];
          if (ch && ch !== ' ') { GG[i] = gi(ch); GC[i] = base ? grey(0.55) : flash > 0.5 && !light ? grey(0.1) : depth > 6 ? grey(light ? 0.15 : 0.7) : ink; GA[i] = depth > 10 ? 5 : 7; }
        }
      }
    }
  }

  /* the arcade switching on (or off): rows outside a growing band are dark, a line runs at its edge */
  function tube(e, t) {
    const p = offAt >= 0 ? 1 - Math.min(1, (performance.now() / 1000 - offAt) / OFF_S) : Math.min(1, (performance.now() / 1000 - openAt) / ON_S);
    if (p >= 1 && offAt < 0) { openAt = -1; return; }
    const { cols: C, rows: R } = e;
    const mid = R / 2, half = p < 0.35 ? 0 : (R / 2 + 1) * (1 - Math.pow(1 - (p - 0.35) / 0.65, 3));
    const lineW = p < 0.35 ? Math.round((C / 2) * (1 - Math.pow(1 - p / 0.35, 3))) : C;
    const TC = e.tileC, TA = e.tileA, GG = e.glyph, GC = e.glyphC, GA = e.glyphA;
    for (let k = 0; k < R; k++) {
      const d = Math.abs(k + 0.5 - mid);
      const row = k * C;
      if (d <= half - 0.5) continue;
      const edge = d <= half + 0.8;
      for (let c = 0; c < C; c++) {
        const i = row + c;
        if (edge && Math.abs(c + 0.5 - C / 2) <= lineW) { TC[i] = red(1); TA[i] = 7; GG[i] = gi('─'); GC[i] = grey(1); GA[i] = 7; }
        else { TA[i] = 0; GA[i] = 0; GG[i] = -1; }
      }
    }
  }

  // ── drawing: the slider, the debris and the perfect rings (pixels, over the cells) ──
  function paintOver(e, t) {
    if (!og) return;
    const at = e.atlas(), pal = at.pal, cw = e.cw, ch = e.ch;
    const gap = Math.max(1, Math.round(e.dpr * 0.75));
    const px = (cx) => Math.round(cx * cw), py = (cy) => Math.round((cy - camY) * ch + shake * e.dpr);
    og.setTransform(1, 0, 0, 1, 0, 0);
    og.clearRect(0, 0, og.canvas.width, og.canvas.height);
    if (openAt >= 0 && performance.now() / 1000 - openAt < ON_S * 0.8) return;
    if (offAt >= 0) return;
    const light = e.isLight, ink = light ? grey(0.02) : grey(1);

    // the slider: the brightest block on the screen
    if (slider && phase !== 'over' && phase !== 'fall') {
      const x = slider.c - slider.w / 2, y = floorTop(stack.length);
      const label = labelFor(slider.k, slider.w), l0 = Math.floor((slider.w - label.length) / 2);
      const X = px(x);
      for (let r = 0; r < FH; r++) {
        const Y = py(y + r);
        og.globalAlpha = 1;
        og.fillStyle = pal[red(r === 0 ? 1 : r === 1 ? 0.92 : 0.7)];
        // one rect per row: the cells' gutters drawn as gaps between them
        for (let c = 0; c < slider.w; c++) og.fillRect(X + c * cw, Y, cw - gap, ch - gap);
        if (r === 1) for (let c = 0; c < slider.w; c++) {
          const s = label[c - l0];
          if (s && s !== ' ') og.drawImage(at.canvas, gi(s) * cw, ink * ch, cw, ch, X + c * cw, Y, cw, ch);
        }
      }
    }

    // debris: each cut cell tumbles away on its own
    const still = reduced();
    for (const p of parts) {
      const age = clock - p.t0;
      const life = still ? 0.35 : p.ttl;
      const a = Math.max(0, Math.min(1, (life - age) / (still ? 0.35 : 0.5)));
      if (a <= 0) continue;
      og.globalAlpha = a;
      const X = p.x * cw, Y = (p.y - camY) * ch + shake * e.dpr;
      const tile = pal[red(p.r === 0 ? 0.95 : p.r === 1 ? 0.82 : 0.6)];
      if (!p.a || still) {
        og.fillStyle = tile;
        og.fillRect(Math.round(X - cw / 2), Math.round(Y - ch / 2), cw - gap, ch - gap);
        if (p.g >= 0) og.drawImage(at.canvas, p.g * cw, ink * ch, cw, ch, Math.round(X - cw / 2), Math.round(Y - ch / 2), cw, ch);
        continue;
      }
      og.setTransform(Math.cos(p.a), Math.sin(p.a), -Math.sin(p.a), Math.cos(p.a), X, Y);
      og.fillStyle = tile;
      og.fillRect(-cw / 2, -ch / 2, cw - gap, ch - gap);
      if (p.g >= 0) og.drawImage(at.canvas, p.g * cw, ink * ch, cw, ch, -cw / 2, -ch / 2, cw, ch);
      og.setTransform(1, 0, 0, 1, 0, 0);
    }

    // a perfect: its outline rings outward in little crosses
    if (rings.length && !still) {
      const plus = gi('+'), dot = gi('·');
      for (const rg of rings) {
        const p = (clock - rg.t0) / 0.5;
        if (p < 0 || p >= 1) continue;
        og.globalAlpha = 1 - p;
        const grow = 1 + p * 3.2; // cells outward
        const x0 = rg.x - grow, x1 = rg.x + rg.w + grow - 1, y0 = rg.y - grow * 0.6, y1 = rg.y + FH - 1 + grow * 0.6;
        const col = red(1);
        const dotAt = (cx, cy, k) => og.drawImage(at.canvas, (k % 2 ? dot : plus) * cw, col * ch, cw, ch, px(cx), py(cy), cw, ch);
        for (let c = Math.ceil(x0), k = 0; c <= x1; c += 2, k++) { dotAt(c, y0, k); dotAt(c, y1, k); }
        for (let r = Math.ceil(y0) + 1, k = 0; r < y1; r++, k++) { dotAt(x0, r, k); dotAt(x1, r, k); }
      }
    }
    og.globalAlpha = 1;
  }

  // ── the canvas: one frame ──
  function draw(e, t, dt) {
    if (!e.n) return;
    if (e.cols !== cols || Math.abs(H / e.cellH - viewRows) > 0.01) {
      const first = !cols;
      geometry(e);
      if (first || !stack.length) reset();
    }
    advance(Math.min(dt, 0.05));
    paintCells(e, t);
    paintOver(e, t);
    // fully off: the arcade goes away
    if (offAt >= 0 && performance.now() / 1000 - offAt >= OFF_S) finishClose();
  }

  // ── the DOM: built once, the first time the arcade opens ──
  function build() {
    world = h('div', { class: 'ta-world' });
    over = h('canvas', { class: 'ta-over', 'aria-hidden': 'true' });
    og = over.getContext('2d');
    arcade = h('div', { class: 'w-arcade', hidden: true, role: 'region', 'aria-label': 'Tower, a stacking game' }, world, over);
    view.append(arcade);
    game = gameShell(arcade, {
      id: 'tower',
      title: 'tower',
      how: 'stack the builds. tap, click or space to drop.',
      unit: 'floors',
      onStart() { /* the countdown already reset the tower (see advance) */ },
      onStop() { powerOff(); },
      onPause() {},
      onResume() { lastT = performance.now(); },
    });
    // a tap anywhere drops (but not on the x)
    arcade.addEventListener('pointerdown', onDown);
    // the page behind stays where it was
    arcade.addEventListener('wheel', stop, { passive: false });
    arcade.addEventListener('contextmenu', stop);
    ro = new ResizeObserver(() => size());
    ro.observe(arcade);
  }
  const stop = (ev) => ev.preventDefault();

  function size() {
    if (!arcade || arcade.hidden) return;
    const r = arcade.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    over.width = Math.round(W * dpr); over.height = Math.round(H * dpr);
    over.style.width = `${W}px`; over.style.height = `${H}px`;
    // the cell canvas is a row taller than the arcade, so the camera can glide between rows
    world.style.height = `${H + 12}px`;
  }

  function onDown(ev) {
    if (ev.button > 0 || ev.target.closest?.('.gs-x, .gs-card')) return;
    if (game.state === 'play') { ev.preventDefault(); drop(); }
  }
  function onKey(ev) {
    if (!game || game.state === 'idle') return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const k = ev.key;
    if (game.state === 'play' && (k === ' ' || k === 'ArrowDown' || k === 'Enter') && !ev.target.closest?.('.gs-x')) {
      ev.preventDefault();
      if (!ev.repeat) drop();
      return;
    }
    // nothing scrolls the page while the arcade is up
    if ([' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(k) && !ev.target.closest?.('button, a')) ev.preventDefault();
    if (k === 'ArrowLeft' || k === 'ArrowRight') ev.stopPropagation();
  }

  function powerOff() {
    document.removeEventListener('keydown', onKey, true);
    // the room comes back to life under the arcade before it fades
    for (const [el, was] of inerts) el.inert = was;
    inerts = [];
    if (dead || !cv) { finishClose(); return; }
    offAt = reduced() ? performance.now() / 1000 - OFF_S : performance.now() / 1000;
    arcade.classList.remove('on');
    cv.fps = 120;
  }
  function finishClose() {
    offAt = -1; openAt = -1;
    cv?.destroy(); cv = null;
    if (arcade) { arcade.hidden = true; arcade.classList.remove('on'); }
    if (world) { world.style.translate = ''; lastTr = ''; }
    parts = []; rings = [];
    if (opened) { opened = 0; onClose?.(); }
  }

  return {
    get state() { return game ? game.state : 'idle'; },
    open(from) {
      if (dead) return;
      if (game && game.state !== 'idle') return;
      if (!arcade) build();
      if (cv) finishClose(); // still powering off from last time
      offTok++;
      arcade.hidden = false;
      size();
      // the rest of the room sits still (and out of reach) under the arcade
      inerts = [...view.children].filter((el) => el !== arcade).map((el) => [el, el.inert]);
      for (const [el] of inerts) el.inert = true;
      opened = 1;
      onOpen?.();
      cols = 0; phase = 'attract'; clock = 0; stack = []; slider = null;
      openAt = reduced() ? -1 : performance.now() / 1000;
      cv = cells(world, { cellW: 7, cellH: 11, fps: 120, draw, className: 'ta-cells' });
      document.addEventListener('keydown', onKey, true);
      requestAnimationFrame(() => arcade?.classList.add('on'));
      game.open();
      // QA only: a test that sets window.__towerBot = true before opening can watch the round
      if (window.__towerBot === true || window.__towerBot?.state) window.__towerBot = { state: () => ({ phase, floors: floors(), x: slider ? sliderX() : null, w: slider?.w ?? 0, top: { ...stack[stack.length - 1] }, v: speed(floors()), streak, cam: camY, parts: parts.length }) };
      if (from && !reduced()) fx.burst(from.x, from.y, { n: 14, chars: '▀▄█+*', speed: 260, size: 12 });
    },
    close() { game?.close(); },
    destroy() {
      dead = true;
      document.removeEventListener('keydown', onKey, true);
      try { game?.destroy(); } catch (e) { console.error(e); }
      finishClose();
      ro?.disconnect(); ro = null;
      arcade?.removeEventListener('pointerdown', onDown);
      arcade?.remove(); arcade = null; game = null;
    },
  };
}
