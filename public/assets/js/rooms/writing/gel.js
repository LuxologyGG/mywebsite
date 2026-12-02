/*
 * writing/gel.js: the papers' figure, a gel slab drawn in cells on one
 * CellCanvas (it was the research room's; the papers are now the last part of
 * the writing room's book).
 *
 * Under UV the gel is a dark plate on a black transilluminator and the bands
 * glow in the palette's accent; under white light it is a pale plate on a
 * light box and the bands are dark. Both looks are two engine themes made
 * from the palette's own tokens (see gelThemes), so the gel follows every
 * palette and both site themes without a hard-coded colour.
 *
 * Agarose is a jelly, and this one acts like it: the lane under the pointer
 * lights up, a band you touch wobbles (its rows slide a cell side to side and
 * settle), and a poke sends a ring through the slab that jiggles every band
 * it passes. Under reduced motion the lanes still light; nothing wobbles.
 *
 * The canvas is event-driven: it draws once per change. It runs at display
 * rate only while something is in motion (the one-time run, a band's 150 ms
 * glow, a cut, a wobble, a ripple), then drops back to still. The static
 * layer (gel body, wells, ruler) is worked out once per layout and copied in
 * per frame, so a frame is a few hundred band cells plus the engine's flush.
 */

import { gi, grey, red, registerTheme, AsciiCanvas } from '../../field/engine.js';
import { hash2 } from '../../field/sdf.js';
import { reduced } from '../../core/util.js';
import { CELL_FONT } from '../../stage/cells.js';

/* Build a theme's glyph atlas and have the browser take its first snapshot of it, on a throwaway
 * one-cell canvas, in idle time: the gel's own first frame then costs a millisecond, not twenty. */
export function warmAtlas(theme) {
  const e = new AsciiCanvas(document.createElement('canvas'), { cellW: 7, cellH: 11, transparent: true, grid: false, webgl: false, font: CELL_FONT });
  e.resize(7, 11);
  e.setTheme(theme);
  e.begin(0);
  e.put(0, -1, 0, gi('='), grey(1), 1);
  e.render();
}

const T = 2; // band thickness, in rows
const RUN_MS = 1100;
const GLOW_MS = 150;
const LIFT_MS = 240;
const easeOut = (p) => 1 - Math.pow(1 - p, 3);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ── colours: two engine themes per palette, made from the tokens ── */
function hexOf(v) {
  v = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toLowerCase();
  const m = v.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  return m ? `#${[m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('')}` : '#808080';
}
const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const luma = (hex) => { const [r, g, b] = rgbOf(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
function hsl(hex) {
  const [r, g, b] = rgbOf(hex).map((x) => x / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh / 6, s, l];
}
function fromHsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
/* the accent, lit until it glows on black (UV) or deepened until it reads on paper (white light) */
const glowing = (hex) => { const [h, s, l] = hsl(hex); return fromHsl(h, Math.max(s, 0.7), clamp(l, 0.6, 0.7)); };
const inked = (hex) => { const [h, s, l] = hsl(hex); return fromHsl(h, Math.max(s, 0.55), clamp(l, 0.24, 0.38)); };

export function gelThemes() {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const bg = hexOf(cs.getPropertyValue('--bg')), ink = hexOf(cs.getPropertyValue('--ink')), acc = hexOf(cs.getPropertyValue('--accent'));
  const dark = luma(bg) < luma(ink);
  const night = dark ? bg : ink, day = dark ? ink : bg;
  const key = `${root.dataset.palette || 'p'}-${dark ? 'd' : 'l'}`;
  return {
    uv: registerTheme(`gel-uv-${key}`, { mode: 'dark', bg: night, lit: night, fg: day, red: glowing(acc), grid: 0.075, shadow: night }),
    wl: registerTheme(`gel-wl-${key}`, { mode: 'light', bg: day, lit: day, fg: night, red: inked(acc), grid: 0.11, shadow: night }),
    night, day,
  };
}

/* ── layout, in cells ── */
function layoutFor(full, rowsFull, small, laneIds) {
  const L = { small, cols: full, rows: rowsFull };
  L.top = 1; L.bot = rowsFull - 1; // the gel's rows: [top, bot)
  L.well = L.top + 2;
  L.y0 = L.well + 4; // where the first year sits
  L.y1 = L.bot - 3 - T; // where the end of the range sits
  if (small) {
    L.rulerW = 5; L.g0 = 5; L.g1 = full; L.p0 = -1; L.p1 = -1;
  } else {
    const pw = clamp(Math.round(full * 0.19), 20, 40);
    L.rulerW = 6; L.g0 = 6; L.p1 = full - 2; L.p0 = L.p1 - pw; L.g1 = L.p0 - 3;
  }
  const in0 = L.g0 + 1, in1 = L.g1 - 1, n = laneIds.length, lw = (in1 - in0) / n;
  L.lanes = laneIds.map((id, k) => {
    const c0 = Math.round(in0 + k * lw), c1 = Math.round(in0 + (k + 1) * lw);
    const pad = Math.max(1, Math.round((c1 - c0) * (small ? 0.12 : 0.16)));
    return { id, c0, c1, b0: c0 + pad, b1: c1 - pad };
  });
  L.lane = Object.fromEntries(L.lanes.map((l) => [l.id, l]));
  return L;
}

export function createGel(el, ctx, { lanesFor, onLayout } = {}) {
  let themes = gelThemes();
  let light = 'uv';
  let bands = [], range = null, L = null, stat = null, statFor = '';
  let hover = -1, lit = -1, cut = -1;
  let runAt = -1; // performance.now() when the run started, -1 when there is none
  let held = false; // a run is coming: the bands wait in their wells
  const glow = new Map(); // band key -> { v, from, to, at }
  const lift = new Map();
  const wob = new Map(); // band key -> { amp, at }: a jelly wobble, starting at `at` (ms)
  const laneGlow = new Map(); // lane id -> tween
  let lane = null; // the lane under the pointer
  const rings = []; // pokes: { x, y (cells), at }
  let cv = null;

  /* ── static layer: gel body, lane tracks, wells, ruler ── */
  function buildStatic(e) {
    e.begin(0);
    const { cols } = e;
    // The plate itself is the dark between the lanes: only its rim and the loaded lanes carry tiles, so
    // the cell grid reads as a sensor over the lanes (and a frame costs a third fewer cells to flush).
    const body = 0.13, bodyA = 0.42, rim = 0.2;
    for (let r = L.top; r < L.bot; r++) {
      for (let c = L.g0; c < L.g1; c++) {
        const edge = r === L.top || r === L.bot - 1 || c === L.g0 || c === L.g1 - 1;
        if (edge) e.put(r * cols + c, grey(rim), 0.6, -1, 0, 0);
      }
    }
    for (const ln of L.lanes) {
      for (let r = L.well + 1; r < L.bot - 1; r++) {
        // the faint glow a loaded lane leaves behind, fading towards the bottom
        const k = 1 - (r - L.well) / (L.bot - L.well);
        for (let c = ln.b0; c < ln.b1; c++) e.put(r * cols + c, grey(body + 0.03 * k), bodyA + 0.16 * k, -1, 0, 0);
      }
      // the well: a dark slot with a lit floor
      for (let c = ln.b0; c < ln.b1; c++) {
        e.put(L.well * cols + c, -1, 0, gi('▄'), grey(0.24), 0.9);
        e.put((L.well - 1) * cols + c, grey(rim), 0.6, -1, 0, 0);
      }
    }
    // agarose has a grain; a fixed sprinkle so it never boils
    for (let r = L.well + 1; r < L.bot - 1; r++) {
      for (let c = L.g0 + 1; c < L.g1 - 1; c++) {
        const h = hash2(c * 13 + 7, r * 29 + 3);
        if (h > 0.982) { const i = r * cols + c; e.glyph[i] = gi(h > 0.996 ? ':' : '·'); e.glyphC[i] = grey(0.4); e.glyphA[i] = 2; }
      }
    }
    // the ruler: years beside the rungs, quarters as ticks
    if (range) {
      for (let q = range.t0; q <= range.t1 + 1e-6; q += 0.25) {
        const row = Math.round(rowOf(q));
        if (row <= L.top || row >= L.bot - 1) continue;
        const whole = Math.abs(q - Math.round(q)) < 1e-6;
        if (whole && q < range.t1) e.text(0, row, String(q), grey(0.62), 1);
        if (L.small) e.put(row * cols + L.g0 - 1, -1, 0, gi(whole ? '─' : '·'), grey(whole ? 0.5 : 0.3), 1);
        else if (!whole) e.put(row * cols + L.rulerW - 3, -1, 0, gi('·'), grey(0.32), 1);
      }
    }
    // the profile's axis
    if (L.p0 >= 0 && range) {
      for (let r = L.y0 - 2; r <= L.y1 + T + 1; r++) e.put(r * cols + L.p0, -1, 0, gi('│'), grey(0.2), 1);
      for (const y of range.years) e.put(Math.round(rowOf(y)) * cols + L.p0, -1, 0, gi('┼'), grey(0.45), 1);
    }
    stat = { tileC: e.tileC.slice(), tileA: e.tileA.slice(), glyph: e.glyph.slice(), glyphC: e.glyphC.slice(), glyphA: e.glyphA.slice() };
  }

  const rowOf = (t) => L.y0 + ((t - range.t0) / (range.t1 - range.t0)) * (L.y1 - L.y0);

  /* Rows for each band: its date, nudged down when it would touch the band above it in its lane. */
  function place() {
    if (!L || !range) return;
    const byLane = new Map();
    for (const b of bands) { if (!byLane.has(b.lane)) byLane.set(b.lane, []); byLane.get(b.lane).push(b); }
    for (const list of byLane.values()) {
      list.sort((a, b) => a.t - b.t);
      let prev = -Infinity;
      for (const b of list) { b.y = Math.max(rowOf(b.t) - T / 2, prev + T + 1.2); prev = b.y; }
    }
  }

  function relayout(e) {
    const full = Math.max(10, Math.floor(e.cssW / e.cellW + 0.01)), rowsFull = Math.max(12, Math.floor(e.cssH / e.cellH + 0.01));
    const small = ctx.small;
    const ids = lanesFor(small);
    const sig = `${full}x${rowsFull}:${small}:${ids.join(',')}:${range ? `${range.t0}-${range.t1}` : ''}`;
    if (L && sig === statFor) return false;
    L = layoutFor(full, rowsFull, small, ids);
    place();
    buildStatic(e);
    statFor = sig;
    onLayout?.(L, e);
    return true;
  }

  /* ── tweens: a band's glow, the cut band's lift ── */
  function tween(map, key, to, ms, now) {
    let s = map.get(key);
    if (!s) { s = { v: 0, from: 0, to: 0, at: now, ms }; map.set(key, s); }
    if (s.to !== to) { s.from = s.v; s.to = to; s.at = now; s.ms = ms; }
    const p = reduced() ? 1 : clamp((now - s.at) / s.ms, 0, 1);
    s.v = s.from + (s.to - s.from) * easeOut(p);
    return p < 1;
  }

  /* ── painting ── */
  function glyphOnly(e, i, g, c, a) { e.glyph[i] = g; e.glyphC[i] = c; e.glyphA[i] = clamp(Math.round(a * 7), 0, 7); }

  function paintBand(e, ln, y, tone, k, opts) {
    const { cols } = e, uv = light === 'uv';
    const { smear = false, seed = 0, alpha = 1, hot = false, jelly = 0, phase = 0 } = opts;
    const W = ln.b1 - ln.b0, top = y, bottom = y + T;
    const reach = smear ? 3 : 1 + Math.round(k);
    for (let r = Math.floor(top) - reach; r < Math.ceil(bottom) + reach; r++) {
      if (r <= L.top || r >= L.bot - 1) continue;
      const cov = Math.max(0, Math.min(r + 1, bottom) - Math.max(r, top));
      const mid = r + 0.5, d = mid < top ? top - mid : mid - bottom;
      const row = r * cols;
      // a wobble slides each row a cell or two, the rows out of step: jelly
      const dx = jelly ? Math.round(Math.sin(phase + (r - top) * 2.2) * jelly * 1.8) : 0;
      for (let c0 = ln.b0; c0 < ln.b1; c0++) {
        const c = c0 + dx;
        if (c < ln.c0 || c >= ln.c1) continue;
        const x = c0 - ln.b0, edge = Math.min(x, W - 1 - x);
        const prof = edge === 0 ? 0.4 : edge === 1 ? 0.72 : 1;
        const i = row + c;
        if (cov > 0.02) {
          // tiles only (a glyph per cell costs ten times a tile to flush); a fixed tone jitter is the grain
          const h = hash2(seed + x * 7, r - Math.floor(top) + 11);
          const v = clamp(cov * prof * (tone * (smear ? 0.74 : 1) + k * 0.3) * alpha * (0.88 + 0.12 * h), 0, 1);
          if (v < 0.05) continue;
          e.put(i, uv || hot ? red(0.28 + 0.72 * v) : grey(0.22 + 0.7 * v), Math.min(1, 0.2 + v * 1.05), -1, 0, 0);
        } else {
          // a halo while it glows, or a smear's tails for a work dated only to its year
          if (!smear && k < 0.02) continue;
          if (smear && k < 0.5 && (c + r) % 2) continue; // a smear's tails are dithered, like grain
          const fall = smear ? Math.max(0, 1 - d / 3.4) : Math.max(0, 1 - d / (1.1 + k));
          const a = fall * prof * alpha * (smear ? 0.32 + 0.35 * tone + 0.3 * k : 0.06 + 0.2 * tone + 0.5 * k);
          if (a < 0.06) continue;
          glyphOnly(e, i, gi(a > 0.3 ? ':' : '·'), uv || hot ? red(0.45 + 0.5 * a) : grey(0.35 + 0.45 * a), Math.min(1, a * (smear ? 1.5 : 1)));
        }
      }
    }
  }

  function paintLadder(e, q) {
    const ln = L.lane.ladder;
    if (!ln || !range) return;
    const uv = light === 'uv', { cols } = e;
    for (let t = range.t0; t <= range.t1 + 1e-6; t += 0.25) {
      const whole = Math.abs(t - Math.round(t)) < 1e-6, half = !whole && Math.abs(t * 2 - Math.round(t * 2)) < 1e-6;
      const r = Math.round(L.well + 1 + (rowOf(t) - L.well - 1) * q);
      if (r <= L.top || r >= L.bot - 1) continue;
      const tone = whole ? 0.62 : half ? 0.38 : 0.24;
      const inset = whole ? 0 : half ? 1 : 2;
      for (let c = ln.b0 + inset; c < ln.b1 - inset; c++) {
        const edge = Math.min(c - ln.b0 - inset, ln.b1 - inset - 1 - c);
        const v = tone * (edge === 0 ? 0.55 : 1) * (0.9 + 0.1 * hash2(c * 5, r * 3));
        e.put(r * cols + c, uv ? red(0.25 + 0.7 * v) : grey(0.2 + 0.6 * v), Math.min(1, 0.25 + v), -1, 0, 0);
      }
    }
  }

  /* A dashed line from the band to the ladder: how you read a band against the size marker. */
  function paintGuide(e, b, y) {
    const lad = L.lane.ladder, ln = L.lane[b.lane];
    if (!lad || !ln) return;
    const r = Math.round(y + T / 2 - 0.5), { cols } = e;
    for (let c = lad.b1 + 1; c < ln.b0 - 1; c++) {
      const i = r * cols + c;
      // dashes cross the empty gel only, never another band
      if ((c - lad.b1) % 2 === 0 && e.tileC[i] === stat.tileC[i] && e.tileA[i] <= stat.tileA[i]) glyphOnly(e, i, gi('-'), grey(0.6), 0.55);
    }
    // and the reading on the ruler
    glyphOnly(e, r * cols + L.rulerW - 1, gi('→'), grey(0.75), 0.9);
  }

  function paintCut(e, ln, y, k) {
    const { cols } = e;
    const r0 = Math.floor(y), r1 = Math.ceil(y + T), c0 = ln.b0 - 1, c1 = ln.b1 + 1;
    for (let r = r0; r < r1; r++) {
      for (let c = c0; c < c1; c++) {
        const i = r * cols + c;
        if (k > 0.5) { e.tileC[i] = -1; e.tileA[i] = 0; e.glyphA[i] = 0; }
        else { e.tileA[i] = Math.round(e.tileA[i] * (1 - k * 1.6)); }
      }
    }
    if (k < 0.3) return;
    // the scalpel's line around the gap
    const oc = grey(0.82), a = clamp((k - 0.3) / 0.7, 0, 1);
    for (let c = c0 - 1; c <= c1; c++) {
      const g = c === c0 - 1 || c === c1 ? '+' : (c - c0) % 2 === 0 ? '-' : ' ';
      if (g === ' ') continue;
      glyphOnly(e, (r0 - 1) * cols + c, gi(g), oc, a);
      glyphOnly(e, r1 * cols + c, gi(g), oc, a);
    }
    for (let r = r0; r < r1; r++) { glyphOnly(e, r * cols + c0 - 1, gi(':'), oc, a); glyphOnly(e, r * cols + c1, gi(':'), oc, a); }
  }

  /* The lane profile: how bright each row of a lane is, as a densitometer reads it, drawn as a lit histogram
   * (rows are the gel's own rows, so a peak sits level with its band). */
  const prof = new Float32Array(512);
  function paintProfile(e, laneId, focus, fade = 1) {
    if (L.p0 < 0) return;
    const { cols } = e;
    const rA = L.y0 - 2, rB = Math.min(L.y1 + T + 1, rA + prof.length - 1);
    const span = L.p1 - L.p0 - 1;
    let vmax = 1;
    for (let r = rA; r <= rB; r++) {
      let v = 0;
      const mid = r + 0.5;
      for (const b of bands) {
        if (laneId && b.lane !== laneId) continue;
        const c = Math.round(b.y) + T / 2, s = b.exact ? 1.25 : 2.6, amp = b.tone * (b.exact ? 1 : 0.6);
        const d = (mid - c) / s;
        if (d > -4 && d < 4) v += amp * Math.exp(-0.5 * d * d);
      }
      prof[r - rA] = v;
      if (v > vmax) vmax = v;
    }
    const peak = focus ? Math.round(focus.y) + T / 2 : -1, reach = focus && !focus.exact ? 4 : 2.2;
    for (let r = rA; r <= rB; r++) {
      const x = (prof[r - rA] / vmax) * span;
      if (x < 0.3) continue;
      const full = Math.floor(x), frac = x - full, row = r * cols;
      const hot = peak >= 0 && Math.abs(r + 0.5 - peak) < reach;
      for (let c = 0; c <= full && c < span; c++) {
        const a = c === full ? frac : 1;
        if (a < 0.1) continue;
        const k = c / span; // brighter towards the tip, a trace lit from its edge
        e.put(row + L.p0 + 1 + c, hot ? red(0.3 + 0.7 * k) : grey(0.16 + 0.5 * k), a * fade * (0.3 + 0.55 * k), -1, 0, 0);
      }
    }
  }

  /* The lane under the pointer: its track brightens (under UV, a wash of the accent) and its well glows. */
  function paintLanes(e, now) {
    let anim = false;
    const { cols } = e, uv = light === 'uv';
    for (const ln of L.lanes) {
      if (ln.id === 'ladder') continue;
      if (tween(laneGlow, ln.id, ln.id === lane ? 1 : 0, 180, now)) anim = true;
      const v = laneGlow.get(ln.id).v;
      if (v < 0.02) continue;
      for (let r = L.well + 1; r < L.bot - 1; r++) {
        const k = 1 - (r - L.well) / (L.bot - L.well);
        for (let c = ln.b0; c < ln.b1; c++) {
          const i = r * cols + c; // (lanes are painted before the bands, which cover them)
          e.put(i, uv ? red(0.08 + 0.1 * v * (0.5 + k)) : grey(0.2 + 0.08 * v), 0.42 + 0.3 * v * (0.4 + 0.6 * k), e.glyph[i], e.glyphC[i], e.glyphA[i] / 7);
        }
      }
      for (let c = ln.b0; c < ln.b1; c++) glyphOnly(e, L.well * cols + c, gi('▄'), uv ? red(0.35 + 0.6 * v) : grey(0.24 + 0.4 * v), 0.9);
    }
    return anim;
  }

  /* A poke: a ring of glyphs running out through the jelly from where it was touched. */
  function paintRings(e, now) {
    if (!rings.length) return false;
    const { cols } = e, aspect = e.cellH / e.cellW;
    for (let k = rings.length - 1; k >= 0; k--) {
      const ring = rings[k], age = (now - ring.at) / 1000;
      if (age > 0.55) { rings.splice(k, 1); continue; }
      const R = 3 + age * 70, a = 1 - age / 0.55; // radius in cell widths
      const r0 = Math.max(L.top + 1, Math.floor(ring.y - R / aspect - 1)), r1 = Math.min(L.bot - 2, Math.ceil(ring.y + R / aspect + 1));
      const c0 = Math.max(L.g0 + 1, Math.floor(ring.x - R - 1)), c1 = Math.min(L.g1 - 2, Math.ceil(ring.x + R + 1));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const d = Math.hypot(c + 0.5 - ring.x, (r + 0.5 - ring.y) * aspect);
          if (Math.abs(d - R) > 0.75) continue;
          glyphOnly(e, r * cols + c, gi(a > 0.55 ? ':' : '·'), light === 'uv' ? red(0.5 + 0.5 * a) : grey(0.4 + 0.4 * a), a);
        }
      }
    }
    return rings.length > 0;
  }

  function draw(e) {
    const want = themes[light];
    if (e.theme !== want) e.setTheme(want);
    if (!e.n) return;
    relayout(e);
    if (!stat || !range) return;
    e.tileC.set(stat.tileC); e.tileA.set(stat.tileA); e.glyph.set(stat.glyph); e.glyphC.set(stat.glyphC); e.glyphA.set(stat.glyphA);
    const now = performance.now();
    let moving = false;
    // the run: everything leaves the wells together and slows into place
    let q = held ? 0 : 1;
    if (runAt >= 0) {
      const p = reduced() ? 1 : clamp((now - runAt) / RUN_MS, 0, 1);
      q = easeOut(p);
      if (p < 1) moving = true; else runAt = -1;
    }
    paintLanes(e, now) && (moving = true);
    paintLadder(e, q);
    const shown = cut >= 0 ? cut : hover;
    for (let k = 0; k < bands.length; k++) {
      const b = bands[k], ln = L.lane[b.lane];
      if (!ln) continue;
      if (tween(glow, b.key, k === hover || k === lit || k === cut ? 1 : 0, GLOW_MS, now)) moving = true;
      if (tween(lift, b.key, k === cut ? 1 : 0, LIFT_MS, now)) moving = true;
      const g = glow.get(b.key).v, l = lift.get(b.key).v;
      // in flight the band slides between rows; at rest it sits on whole rows, crisp
      const yy = L.well + 1 + (b.y - L.well - 1) * q, y = q === 1 ? Math.round(yy) : yy;
      let jelly = 0, phase = 0;
      const wb = wob.get(b.key);
      if (wb) {
        const age = (now - wb.at) / 1000;
        if (age >= 0) { jelly = wb.amp * Math.exp(-age * 4.2); phase = age * 24; }
        if (jelly < 0.06 && age > 0) wob.delete(b.key); else moving = true;
        if (jelly < 0.06) jelly = 0;
      }
      if (l > 0.001) paintCut(e, ln, Math.round(b.y), l);
      if (l < 0.999) paintBand(e, ln, y - l * 2.2, b.tone, g, { smear: !b.exact, seed: k * 101 + 17, alpha: 1 - l, hot: k === cut || (light === 'wl' && g > 0.5), jelly, phase });
    }
    if (paintRings(e, now)) moving = true;
    const focus = shown >= 0 ? bands[shown] : lit >= 0 ? bands[lit] : null;
    if (focus && q === 1) paintGuide(e, focus, Math.round(focus.y));
    // the readout is taken once the run is done: it fades in over the run's last stretch
    if (q > 0.8) paintProfile(e, focus ? focus.lane : '', focus, (q - 0.8) / 0.2);
    // Change the rate after this tick, never inside it: an event-driven canvas pauses its surface right
    // after drawing, so a rate set from within draw() would be left paused (cells.js).
    wantFps = moving ? 120 : 0;
    if (cv && cv.fps !== wantFps && !fpsQueued) {
      fpsQueued = true;
      queueMicrotask(() => { fpsQueued = false; if (cv && cv.fps !== wantFps) cv.fps = wantFps; });
    }
  }
  let wantFps = 0, fpsQueued = false;

  /* Build the other light's glyph atlas while the page is idle, so the first flip of the switch
   * costs a normal frame instead of a 15 ms atlas build. */
  let idle = 0;
  function prewarm() {
    const ric = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
    const cic = window.cancelIdleCallback || clearTimeout;
    if (idle) cic(idle);
    idle = ric(() => {
      idle = 0;
      if (!cv) return;
      try { warmAtlas(themes[light === 'uv' ? 'wl' : 'uv']); } catch { /* the switch's first frame will do it */ }
    }, { timeout: 2000 });
  }

  const api = {
    get layout() { return L; },
    get bands() { return bands; },
    get canvas() { return cv; },
    start() {
      cv = ctx.cells(el, { cellW: 7, cellH: 11, fps: 0, transparent: false, draw: (e) => draw(e), className: 'gel-cells' });
      prewarm();
      return cv;
    },
    setData(list, r) {
      // keep each band's glow and lift across a live refresh (keyed by work)
      bands = list; range = r; statFor = '';
      if (L) place();
      cv?.invalidate();
    },
    /* the bands wait in the wells until run() */
    hold() { if (!reduced()) { held = true; cv?.invalidate(); } },
    run() { held = false; if (!reduced()) runAt = performance.now(); cv?.invalidate(); },
    get running() { return held || runAt >= 0; },
    set(which, i) {
      if (which === 'hover') { if (hover === i) return; hover = i; }
      else if (which === 'lit') { if (lit === i) return; lit = i; }
      else if (which === 'cut') { if (cut === i) return; cut = i; }
      cv?.invalidate();
    },
    get state() { return { hover, lit, cut }; },
    /* the lane under the pointer lights up (null for none) */
    setLane(id) { if (lane === id) return; lane = id; cv?.invalidate(); },
    laneAt(clientX, clientY, at = null) {
      if (!cv || !L) return null;
      const e = cv.e, r = at || cv.canvas.getBoundingClientRect();
      const c = (clientX - r.left) / e.cellW, row = (clientY - r.top) / e.cellH;
      if (row < L.well - 1 || row > L.bot) return null;
      const ln = L.lanes.find((x) => c >= x.c0 && c < x.c1);
      return ln && ln.id !== 'ladder' ? ln.id : null;
    },
    /* jiggle band i (amp ~1 is a good poke), after `delay` ms */
    wobble(i, amp = 0.7, delay = 0) {
      const b = bands[i];
      if (!b || reduced()) return;
      const was = wob.get(b.key), now = performance.now();
      const left = was ? was.amp * Math.exp(-Math.max(0, now - was.at) / 1000 * 4.2) : 0;
      wob.set(b.key, { amp: Math.min(1.4, Math.max(amp, left + amp * 0.5)), at: now + delay });
      cv?.invalidate();
    },
    /* a poke at a client point: a ring through the jelly, and every band it passes wobbles as it does */
    poke(clientX, clientY) {
      if (!cv || !L || reduced()) return;
      const e = cv.e, r = cv.canvas.getBoundingClientRect();
      const x = (clientX - r.left) / e.cellW, y = (clientY - r.top) / e.cellH, aspect = e.cellH / e.cellW;
      rings.push({ x, y, at: performance.now() });
      if (rings.length > 3) rings.shift();
      bands.forEach((b, i) => {
        const ln = L.lane[b.lane];
        if (!ln) return;
        const d = Math.hypot((ln.b0 + ln.b1) / 2 - x, (b.y + T / 2 - y) * aspect);
        if (d < 46) api.wobble(i, 1.1 * (1 - d / 52), (d / 70) * 1000);
      });
      cv.invalidate();
    },
    setLight(m) { if (light === m) return; light = m; cv?.invalidate(); },
    get light() { return light; },
    retheme() { themes = gelThemes(); cv?.invalidate(); prewarm(); return themes; },
    get themes() { return themes; },
    prewarm,
    /* A band's box in CSS px, relative to the slab. */
    rectOf(i) {
      const b = bands[i], e = cv?.e;
      if (!b || !L || !e) return null;
      const ln = L.lane[b.lane];
      if (!ln) return null;
      return { x: ln.b0 * e.cellW, y: b.y * e.cellH, w: (ln.b1 - ln.b0) * e.cellW, h: T * e.cellH };
    },
    /* Which band is under a pointer (slop in cells, for fingers). `at` is the canvas's top-left in client
     * px when the caller already knows it, so a pointer move never has to ask the layout. */
    bandAt(clientX, clientY, slop = 1, at = null) {
      if (!cv || !L) return -1;
      const e = cv.e, r = at || cv.canvas.getBoundingClientRect();
      const cx = (clientX - r.left) / e.cellW, cy = (clientY - r.top) / e.cellH;
      let best = -1, bestD = Infinity;
      for (let k = 0; k < bands.length; k++) {
        const b = bands[k], ln = L.lane[b.lane];
        if (!ln) continue;
        const dx = cx < ln.b0 ? ln.b0 - cx : cx > ln.b1 ? cx - ln.b1 : 0;
        const top = b.y - (b.exact ? 0.6 : 1.6), bot = b.y + T + (b.exact ? 0.6 : 1.6);
        const dy = cy < top ? top - cy : cy > bot ? cy - bot : 0;
        if (dx > slop || dy > slop) continue;
        const d = dx + dy + Math.abs(cy - (b.y + T / 2)) * 0.01;
        if (d < bestD) { bestD = d; best = k; }
      }
      return best;
    },
    destroy() {
      if (idle) (window.cancelIdleCallback || clearTimeout)(idle);
      idle = 0;
      cv?.destroy(); cv = null;
    },
  };
  return api;
}
