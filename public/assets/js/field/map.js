/*
 * map.js: maps drawn in characters, with no map API at runtime.
 *
 * Continental maps rasterise self-hosted Natural Earth land and state lines
 * (public domain, /assets/data/world.json). City maps read OpenStreetMap
 * raster tiles (CORS-open, no key) and keep only what matters in noir: roads
 * as bright strokes, water as a faint swell, everything else dark. CARTO's
 * basemaps, which the old site used, now answer "API KEY REQUIRED".
 */

import { AsciiCanvas, gi, grey, red } from './engine.js';
import { hash2 } from './sdf.js';

const TILE = 256;

export function project(lat, lng, z) {
  const s = TILE * 2 ** z;
  const x = ((lng + 180) / 360) * s;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s;
  return [x, y];
}

export function miles(a, b) {
  const R = 3958.8, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b[0] - a[0]), dLng = toR(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

let worldP = null;
const world = () => (worldP ||= fetch('/assets/data/world.json').then((r) => r.json()));

function loadImg(src) {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'strict-origin-when-cross-origin';
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

function setup(canvas, opts) {
  const W = canvas.clientWidth || 600, H = canvas.clientHeight || 320;
  const e = new AsciiCanvas(canvas, { cellW: opts.cellW || 7, cellH: opts.cellH || 9, transparent: true, grid: false, theme: opts.theme || document.documentElement.dataset.engineTheme || document.documentElement.dataset.theme });
  e.resize(W, H);
  // the engine settles the real (possibly fractional) cell size for this screen
  const { cellW, cellH } = e;
  const [cx, cy] = project(opts.center[0], opts.center[1], opts.zoom);
  return { e, W, H, cellW, cellH, x0: cx - W / 2, y0: cy - H / 2 };
}

/* per-cell average of a channel function over the offscreen image */
function cells(data, W, H, e, cellW, cellH, fn) {
  const out = new Float32Array(e.n);
  for (let r = 0; r < e.rows; r++) {
    for (let c = 0; c < e.cols; c++) {
      let sum = 0, cnt = 0;
      for (let y = Math.floor(r * cellH); y < Math.min(H, Math.floor((r + 1) * cellH)); y += 2) {
        for (let x = Math.floor(c * cellW); x < Math.min(W, Math.floor((c + 1) * cellW)); x += 2) {
          const k = (y * W + x) * 4;
          sum += fn(data[k], data[k + 1], data[k + 2]); cnt++;
        }
      }
      out[r * e.cols + c] = cnt ? sum / cnt : 0;
    }
  }
  return out;
}

function drawPins(ctx, opts) {
  const { e, x0, y0, cellW, cellH } = ctx;
  const toCell = (at) => { const [px, py] = project(at[0], at[1], opts.zoom); return [Math.floor((px - x0) / cellW), Math.floor((py - y0) / cellH)]; };
  const pins = (opts.pins || []).map((p) => ({ ...p, cell: toCell(p.at) }));
  if (opts.line && pins[opts.line[0]] && pins[opts.line[1]]) {
    const [a, b] = [pins[opts.line[0]].cell, pins[opts.line[1]].cell];
    const steps = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    for (let k = 1; k < steps; k += 2) {
      const t = k / steps;
      const c = Math.round(a[0] + (b[0] - a[0]) * t), r = Math.round(a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * steps * 0.1);
      if (c >= 0 && r >= 0 && c < e.cols && r < e.rows) e.put(r * e.cols + c, -1, 0, gi('•'), red(0.95), 1);
    }
  }
  for (const p of pins) {
    const [c, r] = p.cell;
    if (c < 0 || r < 0 || c >= e.cols || r >= e.rows) continue;
    e.put(r * e.cols + c, -1, 0, gi(p.glyph || '●'), p.red ? red(1) : grey(1), 1);
    if (p.label) e.text(c + 2, r, p.label, p.red ? red(0.95) : grey(0.95), 1);
  }
  return pins;
}

/* Continental map from Natural Earth: coast bright, land stippled, water empty. */
export async function asciiWorld(canvas, opts) {
  const ctx = setup(canvas, opts);
  const { e, W, H, x0, y0, cellW, cellH } = ctx;
  const data = await world();
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const g = off.getContext('2d', { willReadFrequently: true });
  const q = data.q, z = opts.zoom, wrap = TILE * 2 ** z;
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f00';
  g.beginPath();
  for (const ring of data.land) {
    // project once, then draw a copy at each world offset that overlaps the view
    const pts = new Float32Array(ring.length);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < ring.length; k += 2) {
      const [px, py] = project(ring[k + 1] / q, ring[k] / q, z);
      pts[k] = px - x0; pts[k + 1] = py - y0;
      if (pts[k] < minX) minX = pts[k]; if (pts[k] > maxX) maxX = pts[k];
      if (pts[k + 1] < minY) minY = pts[k + 1]; if (pts[k + 1] > maxY) maxY = pts[k + 1];
    }
    if (maxY < 0 || minY > H) continue;
    for (const off of [-wrap, 0, wrap]) {
      if (maxX + off < 0 || minX + off > W) continue;
      for (let k = 0; k < pts.length; k += 2) { if (k === 0) g.moveTo(pts[k] + off, pts[k + 1]); else g.lineTo(pts[k] + off, pts[k + 1]); }
      g.closePath();
    }
  }
  g.fill('evenodd');
  // big lakes punch back out of the land (the Great Lakes matter here)
  g.fillStyle = '#000';
  g.beginPath();
  for (const ring of data.lakes || []) {
    for (let k = 0; k < ring.length; k += 2) {
      const [px, py] = project(ring[k + 1] / q, ring[k] / q, z);
      if (k === 0) g.moveTo(px - x0, py - y0); else g.lineTo(px - x0, py - y0);
    }
    g.closePath();
  }
  g.fill();
  g.globalCompositeOperation = 'lighter'; // keep the land mask intact under the border strokes
  g.strokeStyle = '#0f0';
  g.lineWidth = 1.2;
  g.beginPath();
  for (const ln of data.lines) {
    for (let k = 0; k < ln.length; k += 2) {
      const [px, py] = project(ln[k + 1] / q, ln[k] / q, z);
      if (k === 0) g.moveTo(px - x0, py - y0); else g.lineTo(px - x0, py - y0);
    }
  }
  g.stroke();
  const px = g.getImageData(0, 0, W, H).data;
  const land = cells(px, W, H, e, cellW, cellH, (r) => (r > 128 ? 1 : 0));
  const line = cells(px, W, H, e, cellW, cellH, (r, gg) => (gg > 128 ? 1 : 0));
  e.begin(0);
  const at = (c, r) => land[Math.min(e.rows - 1, Math.max(0, r)) * e.cols + Math.min(e.cols - 1, Math.max(0, c))];
  for (let r = 0; r < e.rows; r++) {
    for (let c = 0; c < e.cols; c++) {
      const i = r * e.cols + c;
      const v = land[i];
      const coast = v > 0.08 && (v < 0.92 || at(c + 1, r) < 0.5 || at(c - 1, r) < 0.5 || at(c, r + 1) < 0.5 || at(c, r - 1) < 0.5);
      if (coast) { e.put(i, -1, 0, gi(v > 0.6 ? '#' : v > 0.3 ? '+' : ':'), grey(0.82), 0.95); continue; }
      if (line[i] > 0.15 && v > 0.5) { e.put(i, -1, 0, gi(hash2(c, r) > 0.5 ? '·' : '.'), grey(0.62), 0.95); continue; }
      if (v > 0.5) {
        const h = hash2(c, r);
        if (h > 0.72) e.put(i, -1, 0, gi(h > 0.93 ? ':' : '.'), grey(0.36), 0.7);
      } else if (hash2(c * 3, r * 7) > 0.985) e.put(i, -1, 0, gi('~'), grey(0.3), 0.5);
    }
  }
  const pins = drawPins(ctx, opts);
  e.render();
  return { engine: e, pins };
}

/* City map from OpenStreetMap tiles: roads in light, water as swell, rest dark. */
export async function asciiCity(canvas, opts) {
  const ctx = setup(canvas, opts);
  const { e, W, H, x0, y0, cellW, cellH } = ctx;
  const z = opts.zoom, n = 2 ** z;
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const g = off.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let ty = Math.max(0, Math.floor(y0 / TILE)); ty <= Math.min(n - 1, Math.floor((y0 + H) / TILE)); ty++) {
    for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + W) / TILE); tx++) {
      const wx = ((tx % n) + n) % n;
      jobs.push(loadImg(`https://tile.openstreetmap.org/${z}/${wx}/${ty}.png`).then((img) => { if (img) g.drawImage(img, tx * TILE - x0, ty * TILE - y0, TILE, TILE); }));
    }
  }
  await Promise.all(jobs);
  let px;
  try { px = g.getImageData(0, 0, W, H).data; } catch { return null; }
  const road = cells(px, W, H, e, cellW, cellH, (r, gg, b) => ((r > 246 && gg > 246 && b > 246) || (r > 230 && gg > 150 && b < 170 && r - b > 60) ? 1 : 0));
  const water = cells(px, W, H, e, cellW, cellH, (r, gg, b) => (b > r + 18 && b > 190 ? 1 : 0));
  const green = cells(px, W, H, e, cellW, cellH, (r, gg, b) => (gg > r + 12 && gg > b + 8 ? 1 : 0));
  e.begin(0);
  for (let i = 0; i < e.n; i++) {
    const r = (i / e.cols) | 0, c = i - r * e.cols;
    if (road[i] > 0.12) e.put(i, -1, 0, gi(road[i] > 0.45 ? '#' : road[i] > 0.25 ? '+' : '·'), grey(0.5 + road[i] * 0.45), 0.5 + road[i] * 0.5);
    else if (water[i] > 0.5) { if (hash2(c, r) > 0.6) e.put(i, -1, 0, gi('~'), grey(0.35), 0.6); }
    else if (green[i] > 0.5) { if (hash2(c * 5, r) > 0.7) e.put(i, -1, 0, gi('"'), grey(0.28), 0.5); }
  }
  const pins = drawPins(ctx, opts);
  e.render();
  return { engine: e, pins };
}
