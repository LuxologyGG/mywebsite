/*
 * map.js: the guestbook's world, in characters.
 *
 * Land is laid once per size from Natural Earth (field/map.js's Mercator and
 * /assets/data/world.json), set in . : - = by distance from the coast (inked
 * densest at the shore, thinning to a stipple inland, the way an atlas inks
 * its coastlines), on quiet tiles, with a faint 30° graticule in the oceans.
 * Every note is a pin (▼) at its region; notes within a cell of each other
 * are one numbered pin that fans out under the pointer. You are a hollow pin
 * (▽) at roughly where you are; signing fills it and sends one ripple across
 * the land. Notes with no known region wait in the "somewhere" tray.
 *
 * Two canvases: the land, drawn once per size, theme or view, and above it
 * the pins and the ripple, which draw when something changes and run at
 * display rate only while a ripple, a drop or a fan is in motion.
 */

import { gi, grey } from '../../field/engine.js';
import { project } from '../../field/map.js';
import { hash2 } from '../../field/sdf.js';
import { reduced } from '../../core/util.js';
import { placeOf, CONTINENTS } from './regions.js';

export const WORLD = { n: 72, s: -56, w: -170, e: 190 };
const CW = 7, CH = 11, SS = 3; // cell size, and samples per cell side when laying land
const LAND = '.:-=';
const BOOST = '.:-=+*#';
const RIPPLE_SPEED = 64; // cells per second
const FAN_MS = 170, DROP_MS = 320;

let worldP = null;
/* world rings projected once (Mercator at zoom 0, 256 px wide), with their boxes */
function world() {
  return (worldP ||= fetch('/assets/data/world.json').then((r) => r.json()).then((d) => {
    const prep = (rings) => rings.map((ring) => {
      const pts = new Float32Array(ring.length);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k < ring.length; k += 2) {
        const [x, y] = project(ring[k + 1] / d.q, ring[k] / d.q, 0);
        pts[k] = x; pts[k + 1] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      return { pts, x0, x1, y0, y1 };
    });
    return { land: prep(d.land), lakes: prep(d.lakes || []) };
  }));
}

const easeOut = (p) => 1 - Math.pow(1 - p, 3);

export function aspectOf(view = WORLD) {
  const [x0, y0] = project(view.n, view.w, 0), [x1, y1] = project(view.s, view.e, 0);
  return (x1 - x0) / (y1 - y0);
}

export function createMap(box, { cells, onHover, onSelect }) {
  let view = WORLD;
  let W = 0, H = 0, fit = null; // fit: px = (X - ox) * s
  let cw = CW, ch = CH, nc = 0, nr = 0; // the engine's real cell size and grid
  let layer = null;             // the static land layer for the current size + view
  let worldData = null;
  let notes = [];               // { id, name, body, created, region, at:[lat,lng]|null }
  let clusters = [], tray = [], byId = new Map();
  let you = null;               // { at:[lat,lng], label, filled }
  let youCell = null;
  let hover = null, sel = null, lit = null, open = null; // open: cluster key that is fanned out
  let inside = false; // the pointer is over the map
  let fanT = 0, ripples = [], drops = new Map();
  let token = 0;
  const still = () => reduced();

  // ── projection ──
  function frame() {
    const [x0, y0] = project(view.n, view.w, 0), [x1, y1] = project(view.s, view.e, 0);
    const bw = x1 - x0, bh = y1 - y0;
    const s = Math.min(W / bw, H / bh);
    return { s, ox: x0 - (W / s - bw) / 2, oy: y0 - (H / s - bh) / 2 };
  }
  const toCell = (at) => {
    if (!at || !fit) return null;
    const [X, Y] = project(at[0], at[1], 0);
    const span = 256 * fit.s;
    let px = (X - fit.ox) * fit.s;
    if (px < 0 && px + span <= W) px += span; else if (px >= W && px - span >= 0) px -= span;
    const py = (Y - fit.oy) * fit.s;
    const c = Math.floor(px / cw), r = Math.floor(py / ch);
    return { c, r, x: px, y: py };
  };

  // ── the land layer: coverage per cell, distance from the coast, glyphs ──
  function lay(e) {
    if (!worldData || !e.n) return null;
    const cols = e.cols, rows = e.rows;
    const off = document.createElement('canvas');
    off.width = cols * SS; off.height = rows * SS;
    const g = off.getContext('2d', { willReadFrequently: true });
    const a = (fit.s * SS) / e.cellW, d = (fit.s * SS) / e.cellH;
    const vx0 = fit.ox, vx1 = fit.ox + W / fit.s, vy0 = fit.oy, vy1 = fit.oy + H / fit.s;
    const trace = (rings) => {
      g.beginPath();
      for (const ring of rings) {
        if (ring.y1 < vy0 || ring.y0 > vy1) continue;
        for (const shift of [-256, 0, 256]) {
          if (ring.x1 + shift < vx0 || ring.x0 + shift > vx1) continue;
          const p = ring.pts;
          for (let k = 0; k < p.length; k += 2) {
            const x = (p[k] + shift - fit.ox) * a, y = (p[k + 1] - fit.oy) * d;
            if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.closePath();
        }
      }
    };
    g.fillStyle = '#fff';
    trace(worldData.land); g.fill('evenodd');
    g.globalCompositeOperation = 'destination-out';
    trace(worldData.lakes); g.fill();
    const px = g.getImageData(0, 0, off.width, off.height).data;
    const n = cols * rows;
    const cov = new Float32Array(n);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        for (let yy = 0; yy < SS; yy++) {
          let k = ((r * SS + yy) * off.width + c * SS) * 4 + 3;
          for (let xx = 0; xx < SS; xx++, k += 4) sum += px[k];
        }
        cov[r * cols + c] = sum / (SS * SS * 255);
      }
    }
    // distance from the water, in cells (4-neighbour flood from every sea cell)
    const dist = new Uint8Array(n).fill(255);
    const q = new Int32Array(n);
    let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) if (cov[i] < 0.45) { dist[i] = 0; q[qt++] = i; }
    while (qh < qt) {
      const i = q[qh++], r = (i / cols) | 0, c = i - r * cols, nd = dist[i] + 1;
      if (c > 0 && dist[i - 1] > nd) { dist[i - 1] = nd; q[qt++] = i - 1; }
      if (c < cols - 1 && dist[i + 1] > nd) { dist[i + 1] = nd; q[qt++] = i + 1; }
      if (r > 0 && dist[i - cols] > nd) { dist[i - cols] = nd; q[qt++] = i - cols; }
      if (r < rows - 1 && dist[i + cols] > nd) { dist[i + cols] = nd; q[qt++] = i + cols; }
    }
    const glyph = new Int16Array(n).fill(-1), color = new Int8Array(n), alpha = new Uint8Array(n);
    const tileC = new Int8Array(n).fill(-1), tileA = new Uint8Array(n);
    const base = new Int8Array(n).fill(-1);
    const landIdx = [];
    const lv = (x) => Math.max(0, Math.min(7, Math.round(x * 7)));
    // the coast is inked densest (=), the interior thins out to a stipple (.)
    const TONE = [0.66, 0.5, 0.42, 0.36], ALPHA = [1, 0.9, 0.85, 0.8];
    for (let i = 0; i < n; i++) {
      const dd = dist[i];
      const r = (i / cols) | 0, c = i - r * cols;
      if (dd > 0 && dd < 255) {
        const b = Math.min(3, dd - 1);
        base[i] = 3 - b; // where its glyph sits on the ramp (a ripple pushes it up)
        tileC[i] = grey(0.06); tileA[i] = lv(0.9);
        if (b < 3 || hash2(c, r) > 0.42) {
          glyph[i] = gi(LAND[3 - b]);
          color[i] = grey(TONE[b]);
          alpha[i] = lv(ALPHA[b]);
        }
        landIdx.push(i);
      } else if (cov[i] > 0.12) {
        // a shore too thin to count as land still leaves a mark
        base[i] = 0;
        glyph[i] = gi('.');
        color[i] = grey(0.46);
        alpha[i] = lv(0.8);
        landIdx.push(i);
      }
    }
    // a faint graticule in the oceans: parallels and meridians every 30°
    const grat = [];
    for (let lat = -30; lat <= 60; lat += 30) {
      const p = toCell([lat, view.w]);
      if (!p || p.r < 0 || p.r >= rows) continue;
      for (let c = 0; c < cols; c += 2) { const i = p.r * cols + c; if (glyph[i] < 0) { glyph[i] = gi(lat === 0 ? '-' : '·'); color[i] = grey(0.3); alpha[i] = lv(lat === 0 ? 0.55 : 0.7); } }
      grat.push({ r: p.r, label: lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}` });
    }
    for (let lng = -150; lng <= 180; lng += 30) {
      const p = toCell([0, lng]);
      if (!p || p.c < 0 || p.c >= cols) continue;
      for (let r = 1; r < rows; r += 2) { const i = r * cols + p.c; if (glyph[i] < 0) { glyph[i] = gi('·'); color[i] = grey(0.3); alpha[i] = lv(0.7); } }
    }
    for (const gr of grat) {
      for (let k = 0; k < gr.label.length; k++) {
        const i = gr.r * cols + 1 + k;
        if (cov[i] < 0.12) { glyph[i] = gi(gr.label[k]); color[i] = grey(0.42); alpha[i] = lv(0.9); }
      }
    }
    return { cols, rows, glyph, color, alpha, tileC, tileA, base, land: Int32Array.from(landIdx) };
  }

  // ── pins: clusters of notes within a cell of each other, and the tray ──
  function place() {
    clusters = []; tray = []; byId = new Map();
    if (!fit) return;
    for (const nt of notes) {
      const p = nt.at ? toCell(nt.at) : null;
      if (!p || p.c < 0 || p.r < 0 || p.c >= nc || p.r >= nr) {
        if (!nt.at) { tray.push(nt); byId.set(nt.id, { tray: true }); }
        continue;
      }
      let cl = clusters.find((k) => Math.abs(k.c - p.c) <= 1 && Math.abs(k.r - p.r) <= 1);
      if (!cl) { cl = { key: `${p.c}:${p.r}`, c: p.c, r: p.r, x: p.x, y: p.y, members: [] }; clusters.push(cl); }
      cl.members.push(nt);
      byId.set(nt.id, { cl });
    }
    youCell = you?.at ? toCell(you.at) : null;
  }

  /* where each member of an open cluster sits: a ring around the anchor */
  function fanned(cl) {
    const k = cl.members.length, R = k > 8 ? 3 : 2;
    const out = [];
    const used = new Set([`${cl.c},${cl.r}`]);
    for (let i = 0; i < k; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / k;
      let rad = R, c, r;
      do {
        c = cl.c + Math.round(Math.cos(ang) * rad * 1.6);
        r = cl.r + Math.round(Math.sin(ang) * rad);
        rad += 0.6;
      } while (used.has(`${c},${r}`) && rad < R + 4);
      used.add(`${c},${r}`);
      out.push({ nt: cl.members[i], c, r });
    }
    return out;
  }

  // ── drawing: the land on its own canvas, drawn once per size, theme or view; pins, the
  // tray and the ripple on a second canvas above it, so a moving frame only touches what moves
  function drawLand(e) {
    if (!e.n || !layer || layer.cols !== e.cols || layer.rows !== e.rows) return; // laid on the next idle moment
    e.glyph.set(layer.glyph); e.glyphC.set(layer.color); e.glyphA.set(layer.alpha);
    e.tileC.set(layer.tileC); e.tileA.set(layer.tileA);
  }
  function draw(e) {
    if (!e.n) return;
    if (!layer || layer.cols !== e.cols || layer.rows !== e.rows) return;
    const now = performance.now();
    const { cols, rows, aspect } = e;
    const put = (c, r, ch, tone, a, tile = -1, ta = 0) => { if (c >= 0 && r >= 0 && c < cols && r < rows) e.put(r * cols + c, tile, ta, gi(ch), grey(tone), a); };
    const litPin = (c, r) => { put(c - 1, r, '[', 1, 1, grey(0), 1); put(c, r, '▼', 0.02, 1, grey(0.95), 1); put(c + 1, r, ']', 1, 1, grey(0), 1); };
    let moving = false;

    // one ripple per signature, across the land (and faintly through the sea)
    if (ripples.length) {
      const maxR = Math.hypot(cols, rows * aspect);
      ripples = ripples.filter((rp) => ((now - rp.t0) / 1000) * RIPPLE_SPEED < maxR + 4);
      for (const rp of ripples) {
        const R = ((now - rp.t0) / 1000) * RIPPLE_SPEED, band = 3.2, fade = Math.max(0, 1 - R / maxR) ** 0.6;
        const land = layer.land;
        for (let k = 0; k < land.length; k++) {
          const i = land[k], r = (i / cols) | 0, c = i - r * cols;
          const d = Math.abs(Math.hypot(c - rp.c, (r - rp.r) * aspect) - R);
          if (d > band) continue;
          const boost = (1 - d / band) * fade;
          const b = layer.base[i] + Math.round(boost * 3);
          // an opaque tile covers the land glyph on the canvas below
          e.put(i, grey(0.06 + boost * 0.14), 1, gi(BOOST[Math.min(BOOST.length - 1, b)]), grey(Math.min(1, 0.5 + boost * 0.5)), Math.min(1, 0.75 + boost));
        }
        if (fade > 0.05) {
          const steps = Math.max(24, Math.round(R * 6));
          for (let s = 0; s < steps; s++) {
            const ang = (s / steps) * Math.PI * 2;
            const c = Math.round(rp.c + Math.cos(ang) * R), r = Math.round(rp.r + (Math.sin(ang) * R) / aspect);
            if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
            const i = r * cols + c;
            if (layer.base[i] < 0 && hash2(c, r) > 0.35) e.put(i, -1, 0, gi('~'), grey(0.42), 0.55 * fade);
          }
        }
        moving = true;
      }
    }

    // the tray: notes from nowhere in particular
    const youLost = you && you.at === null; // we could not tell where you are
    if (tray.length || youLost) {
      const items = [...tray];
      const w = Math.max(11, Math.min(cols - 4, items.length * 2 + (youLost ? 2 : 0) + 3));
      const perRow = Math.max(1, Math.floor((w - 3) / 2));
      const lines = Math.max(1, Math.ceil((items.length + (youLost ? 1 : 0)) / perRow));
      const c0 = 2, r0 = rows - 3 - lines;
      for (let r = r0 - 1; r <= r0 + lines; r++) for (let c = c0 - 1; c <= c0 + w; c++) if (c >= 0 && r >= 0 && c < cols && r < rows) e.put(r * cols + c, grey(0), 1, -1, 0, 0);
      for (let c = c0; c < c0 + w; c++) { put(c, r0 - 1, c % 2 ? '·' : '-', 0.32, 0.8); put(c, r0 + lines, c % 2 ? '·' : '-', 0.32, 0.8); }
      e.text(c0, r0 - 1, ' somewhere ', grey(0.6), 1, grey(0), 1);
      let k = 0;
      const slot = () => { const c = c0 + 1 + (k % perRow) * 2, r = r0 + Math.floor(k / perRow); k++; return [c, r]; };
      for (const nt of items) {
        const [c, r] = slot();
        const on = nt.id === sel || nt.id === lit || (hover?.id === nt.id);
        if (on) litPin(c, r); else put(c, r, '▼', 0.92, 1);
        nt._cell = { c, r };
      }
      if (youLost) { const [c, r] = slot(); put(c, r, you.filled ? '▼' : '▽', 0.95, 1); you._tray = { c, r }; }
    }

    // pins and numbered clusters
    const fanP = open ? Math.min(1, (now - fanT) / FAN_MS) : 0;
    if (open && fanP < 1 && !still()) moving = true;
    for (const cl of clusters) {
      const isOpen = open === cl.key && cl.members.length > 1;
      if (cl.members.length === 1) {
        const nt = cl.members[0];
        const dr = drops.get(nt.id);
        let r = cl.r;
        if (dr) {
          const p = Math.min(1, (now - dr) / DROP_MS);
          r = cl.r - Math.round((1 - easeOut(p)) * 7);
          if (p < 1) moving = true; else drops.delete(nt.id);
        }
        const on = nt.id === sel || nt.id === lit || hover?.id === nt.id;
        if (on) litPin(cl.c, r);
        else put(cl.c, r, '▼', 0.95, 1, grey(0), 1);
        continue;
      }
      if (!isOpen) {
        const label = String(cl.members.length > 99 ? '99' : cl.members.length);
        const anyOn = cl.members.some((m) => m.id === sel || m.id === lit);
        for (let k = 0; k < label.length; k++) put(cl.c + k, cl.r, label[k], anyOn ? 0.02 : 0.04, 1, grey(anyOn ? 1 : 0.86), 1);
        continue;
      }
      // fanned out: the anchor becomes a small cross, members sit on a ring
      put(cl.c, cl.r, '+', 0.6, 1, grey(0), 1);
      const p = still() ? 1 : easeOut(fanP);
      for (const f of fanned(cl)) {
        const c = Math.round(cl.c + (f.c - cl.c) * p), r = Math.round(cl.r + (f.r - cl.r) * p);
        const on = f.nt.id === sel || f.nt.id === lit || hover?.id === f.nt.id;
        if (on) litPin(c, r); else put(c, r, '▼', 0.95, 1, grey(0), 1);
        f.nt._cell = { c, r };
      }
    }

    // you
    if (you && youCell) {
      const { c, r } = youCell;
      put(c, r, you.filled ? '▼' : '▽', 1, 1, grey(0), 1);
      // the label goes right of the pin, or left, or above: wherever it covers no other pin
      // your pin can sit on a cluster's own cell and hide its count: the label carries it
      const under = clusters.find((k) => k.c === c && k.r === r);
      const others = under ? under.members.filter((m) => !m.you).length : 0;
      const label = `${(you.label || 'you').slice(0, 14)}${others ? ` +${others}` : ''}`;
      const free = (c0, rr) => c0 >= 0 && c0 + label.length < cols && rr >= 0 && !clusters.some((k) => k.r === rr && k.c >= c0 - 1 && k.c <= c0 + label.length);
      const spots = [[c + 2, r], [c - 1 - label.length, r], [c - (label.length >> 1), r - 1], [c - (label.length >> 1), r + 1]];
      const [lc, lr] = spots.find(([x, y]) => free(x, y)) || spots[0];
      e.text(lc, lr, label, grey(0.92), 1, grey(0), 1);
    }

    if (!moving && (ripples.length === 0) && cv.fps) cv.fps = 0;
  }

  const land = cells(box, { cellW: CW, cellH: CH, fps: 0, draw: drawLand, className: 'gb-land-cv' });
  const cv = cells(box, { cellW: CW, cellH: CH, fps: 0, draw, className: 'gb-map-cv' });
  const run = () => { if (!still()) cv.fps = 120; else cv.invalidate(); };

  // lay the land on an idle moment after each resize (never inside a frame the visitor is waiting on)
  let idle = 0;
  const idleCb = window.requestIdleCallback || ((fn) => setTimeout(fn, 1));
  const cancelIdle = window.cancelIdleCallback || clearTimeout;
  let boxW = 0, boxH = 0; // the map box's size, as the ResizeObserver last reported it
  function relayout(now = false) {
    const e = cv.e;
    if (!e.n) return;
    cw = e.cellW; ch = e.cellH; nc = e.cols; nr = e.rows;
    W = boxW || e.cols * e.cellW; H = boxH || e.rows * e.cellH;
    fit = frame();
    place();
    cancelIdle(idle);
    const my = ++token;
    // a new view asked for by the visitor is laid at once (the world is already here)
    if (now && worldData) { layer = lay(e); place(); land.invalidate(); cv.invalidate(); return; }
    idle = idleCb(() => {
      world().then((d) => {
        if (my !== token) return;
        worldData = d;
        layer = lay(cv.e);
        place();
        land.invalidate();
        cv.invalidate();
      }).catch(() => {});
    }, { timeout: 300 });
  }
  // (the canvases' own observers were created first, so their engines have already resized)
  const ro = new ResizeObserver((entries) => {
    const r = entries[entries.length - 1].contentRect;
    if (r.width < 1 || r.height < 1) return;
    boxW = r.width; boxH = r.height;
    relayout();
  });
  ro.observe(box);

  // ── pointer: hover lights a pin (and its note), a cluster fans out ──
  const targetAt = (cell) => {
    if (!cell) return null;
    const { c, r } = cell;
    const near = (a, b, dc = 1, drr = 0) => Math.abs(a.c - b.c) <= dc && Math.abs(a.r - b.r) <= drr;
    const cl = open && clusters.find((k) => k.key === open);
    if (cl) for (const f of fanned(cl)) if (near(f, cell)) return { id: f.nt.id, nt: f.nt, c: f.c, r: f.r };
    for (const nt of tray) if (nt._cell && near(nt._cell, cell)) return { id: nt.id, nt, ...nt._cell };
    let best = null, bd = 9;
    for (const k of clusters) {
      const d = Math.max(Math.abs(k.c - c), Math.abs(k.r - r) * 1.6);
      if (d <= 1.6 && d < bd) { bd = d; best = k; }
    }
    if (best) return best.members.length === 1 ? { id: best.members[0].id, nt: best.members[0], c: best.c, r: best.r } : { cluster: best.key, c: best.c, r: best.r };
    if (youCell && near(youCell, cell, 1, 0)) return { you: true, ...youCell };
    return null;
  };
  const setOpen = (key) => {
    if (open === key) return;
    open = key; fanT = performance.now();
    if (key) run(); else cv.invalidate();
  };
  const report = (tg) => {
    const id = tg?.id ?? null;
    if ((hover?.id ?? null) === id && !!hover?.you === !!tg?.you) return;
    hover = tg && (tg.id != null || tg.you) ? tg : null;
    cv.invalidate();
    onHover?.(hover ? { note: tg.nt || null, you: !!tg.you, x: (tg.c + 0.5) * cw, y: tg.r * ch } : null);
  };
  const onMove = (ev) => {
    if (ev.pointerType === 'touch') return;
    inside = true;
    const cell = cv.cellAt(ev.clientX, ev.clientY);
    const tg = targetAt(cell);
    if (tg?.cluster) setOpen(tg.cluster);
    else if (open && cell) {
      const cl = clusters.find((k) => k.key === open);
      const keep = cl && (Math.abs(cl.c - cell.c) <= 6 && Math.abs(cl.r - cell.r) <= 4);
      if (!keep && !cl?.members.some((m) => m.id === sel || m.id === lit)) setOpen(null);
    }
    report(tg?.cluster ? null : tg);
    box.style.cursor = tg ? 'pointer' : '';
  };
  const onLeave = () => {
    inside = false;
    report(null);
    box.style.cursor = '';
    const cl = clusters.find((k) => k.key === open);
    if (cl && !cl.members.some((m) => m.id === sel || m.id === lit)) setOpen(null);
  };
  const onClick = (ev) => {
    const tg = targetAt(cv.cellAt(ev.clientX, ev.clientY));
    if (tg?.cluster) { setOpen(open === tg.cluster ? null : tg.cluster); return; }
    if (tg?.id != null) { onSelect?.(tg.id); return; }
    if (!tg) { setOpen(null); onSelect?.(null); }
  };
  box.addEventListener('pointermove', onMove);
  box.addEventListener('pointerleave', onLeave);
  box.addEventListener('click', onClick);

  const clusterOf = (id) => (id == null ? null : byId.get(id)?.cl || null);
  const openFor = () => {
    const want = [lit, sel].map(clusterOf).find((cl) => cl && cl.members.length > 1);
    if (want) setOpen(want.key);
    else if (open && !inside) setOpen(null);
  };

  return {
    cv,
    get view() { return view; },
    setView(v) { view = v || WORLD; relayout(true); },
    setNotes(list) {
      const had = new Map(notes.map((n) => [n.id, n]));
      notes = list.map((n) => { const o = had.get(n.id); return o?.you ? { ...n, at: o.at, you: true } : { ...n, at: placeOf(n.region) }; });
      place(); cv.invalidate();
    },
    /* a new note: it drops onto its place and sends a ripple (unless it is already there) */
    add(note, { drop = true, at = null } = {}) {
      if (notes.some((n) => n.id === note.id)) return;
      const nt = { ...note, at: at || placeOf(note.region), you: !!at };
      notes.unshift(nt);
      place();
      if (drop && !still()) drops.set(nt.id, performance.now());
      const p = nt.at && toCell(nt.at);
      if (p && !still()) ripples.push({ c: p.c, r: p.r, t0: performance.now() + (drop ? DROP_MS : 0) });
      run(); cv.invalidate();
    },
    remove(id) { notes = notes.filter((n) => String(n.id) !== String(id)); place(); cv.invalidate(); },
    /* where you are (roughly), what your pin says, and whether you have signed */
    setYou(at, { label, filled } = {}) {
      // at: [lat, lng] where you roughly are, null when nobody can tell (the tray), undefined while we ask
      you = { at: at !== undefined ? at : you?.at, label: label ?? you?.label ?? 'you', filled: filled ?? you?.filled ?? false };
      youCell = you.at ? toCell(you.at) : null;
      cv.invalidate();
    },
    /* signing: the hollow pin fills and one ripple crosses the land */
    sign() {
      if (!you) return;
      you.filled = true;
      const p = youCell || you._tray;
      if (p && !still()) { ripples.push({ c: p.c, r: p.r, t0: performance.now() }); run(); }
      cv.invalidate();
    },
    /* from the notes list: light a pin (hover/focus) or select one (click) */
    light(id) { if (lit === id) return; lit = id; openFor(); cv.invalidate(); },
    select(id) { if (sel === id) return; sel = id; openFor(); cv.invalidate(); },
    /* is this note's pin on the current view? (phones crop to one continent) */
    shows(id) { const b = byId.get(id); return !!b; },
    placeOf: (n) => placeOf(n.region),
    pinXY(id) {
      const b = byId.get(id);
      if (!b) return null;
      if (b.tray) { const nt = tray.find((t) => t.id === id); return nt?._cell ? { x: (nt._cell.c + 0.5) * cw, y: nt._cell.r * ch } : null; }
      const nt = b.cl.members.find((m) => m.id === id);
      const cell = (open === b.cl.key && nt?._cell) || b.cl;
      return { x: (cell.c + 0.5) * cw, y: cell.r * ch };
    },
    destroy() {
      token++;
      cancelIdle(idle);
      ro.disconnect();
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerleave', onLeave);
      box.removeEventListener('click', onClick);
      cv.destroy();
      land.destroy();
    },
  };
}

export { CONTINENTS };
