/*
 * sdf.js: the small geometry kit every specimen is drawn with.
 *
 * Everything here is a signed distance function in "world units", where one
 * unit is one character cell wide. Negative means inside. Functions are kept
 * allocation-free because the field samples them tens of thousands of times a
 * frame.
 */

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const fract = (v) => v - Math.floor(v);
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const len = (x, y) => Math.sqrt(x * x + y * y);

/* Polynomial smooth minimum: organic joins (soma to dendrite, stem to leaf). */
export function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
}

export const sdCircle = (x, y, r) => Math.sqrt(x * x + y * y) - r;

export function sdBox(x, y, hx, hy) {
  const dx = Math.abs(x) - hx;
  const dy = Math.abs(y) - hy;
  const ox = dx > 0 ? dx : 0;
  const oy = dy > 0 ? dy : 0;
  const inside = dx > dy ? dx : dy;
  return Math.sqrt(ox * ox + oy * oy) + (inside < 0 ? inside : 0);
}

export const sdRoundBox = (x, y, hx, hy, r) => sdBox(x, y, hx - r, hy - r) - r;

/* Distance to a segment (subtract a radius for a capsule). */
export function sdSeg(x, y, ax, ay, bx, by) {
  const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
  const dd = bax * bax + bay * bay;
  let h = dd > 0 ? (pax * bax + pay * bay) / dd : 0;
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h;
  return Math.sqrt(dx * dx + dy * dy);
}

/* Cheap ellipse distance (exact on the axes, close enough between them). */
export function sdEllipse(x, y, a, b) {
  const k0 = Math.sqrt((x * x) / (a * a) + (y * y) / (b * b));
  const k1 = Math.sqrt((x * x) / (a * a * a * a) + (y * y) / (b * b * b * b));
  if (k1 < 1e-6) return -Math.min(a, b);
  return (k0 * (k0 - 1)) / k1;
}

export const sdRing = (x, y, r, w) => Math.abs(Math.sqrt(x * x + y * y) - r) - w;

/*
 * Isosceles triangle pointing up: apex at (0, -h/2), base of half-width w at
 * y = +h/2. Exact distance (after Inigo Quilez's sdTriangleIsosceles).
 */
export function sdTri(x, y, w, h) {
  const px = Math.abs(x), py = y + h / 2;
  const qq = w * w + h * h;
  let t = (px * w + py * h) / qq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ax = px - w * t, ay = py - h * t;
  let u = px / w;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const bx = px - w * u, by = py - h;
  const da = ax * ax + ay * ay, db = bx * bx + by * by;
  const sa = px * h - py * w, sb = py - h;
  const dmin = da < db ? da : db;
  const smax = sa > sb ? sa : sb;
  return smax > 0 ? Math.sqrt(dmin) : -Math.sqrt(dmin);
}

/* Arc: circle of radius r, from angle a0 sweeping by span (radians), thickness w. */
export function sdArc(x, y, r, a0, span, w) {
  let a = Math.atan2(y, x) - a0;
  a = ((a % TAU) + TAU) % TAU;
  if (a <= span) return Math.abs(Math.sqrt(x * x + y * y) - r) - w;
  const e1x = Math.cos(a0) * r, e1y = Math.sin(a0) * r;
  const e2x = Math.cos(a0 + span) * r, e2y = Math.sin(a0 + span) * r;
  return Math.min(len(x - e1x, y - e1y), len(x - e2x, y - e2y)) - w;
}

/* Distance to a polyline given as a flat [x0,y0,x1,y1,...] array. */
export function sdPolyline(x, y, pts) {
  let d = 1e9;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const s = sdSeg(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]);
    if (s < d) d = s;
  }
  return d;
}

/* Rotation helpers write into a shared scratch pair to avoid allocation. */
export const R = { x: 0, y: 0 };
export function rot(x, y, a) {
  const c = Math.cos(a), s = Math.sin(a);
  R.x = x * c + y * s;
  R.y = -x * s + y * c;
  return R;
}

/* Integer hash to [0,1). Deterministic per cell, used for texture. */
export function hash2(x, y) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = x - xi, v = y - yi;
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}

/* Seeded PRNG (mulberry32) so a seed reproduces the same field. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (a0, b0) => a0 + (b0 - a0) * next();
  next.int = (a0, b0) => Math.floor(a0 + (b0 - a0 + 1) * next());
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.sign = () => (next() < 0.5 ? -1 : 1);
  return next;
}

/* Turn a free-form seed string ("7f3a", "camron") into a 32-bit integer. */
export function seedFrom(str) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

export const ease = {
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  expo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
};
