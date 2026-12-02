/*
 * sky.js: Ann Arbor's real weather, behind the board, in a cell canvas at
 * 30 fps. Snow falls as * and settles along the board's top edge; rain falls
 * as | and splashes there; a clear night is a handful of stars; clouds and fog
 * drift. Never more than 120 particles (40 on a phone). A clear day is an
 * empty sky and costs nothing.
 *
 * It is a toy, too. Weather shies away from the pointer (snow swirls off it,
 * rain parts around it like an umbrella, stars brighten near it). A click on
 * the open sky is a burst of whatever the weather is: a handful of snow thrown
 * from the spot (it falls and settles on the board like the rest), a
 * cloudburst, a puff of cloud that rains a little, a hole in the fog, a
 * shooting star, or on a clear day, sun rays. Bursts run at 60 fps until they
 * are gone; reduced motion keeps the sky still and skips them.
 */

import { gi, grey } from '../../field/engine.js';
import { noise2, rng } from '../../field/sdf.js';
import { reduced } from '../../core/util.js';

/* what the description means for the sky: a kind and an amount (0..1) */
export function weatherKind(desc = '', dark = false) {
  const d = String(desc).toLowerCase();
  const amount = /heavy|thunder/.test(d) ? 1 : /light|drizzle|partly|mostly|grains|flurr/.test(d) ? 0.45 : 0.75;
  let kind = 'clear';
  if (/snow|flurr|sleet|ice/.test(d)) kind = 'snow';
  else if (/rain|drizzle|shower|thunder/.test(d)) kind = 'rain';
  else if (/fog|mist|haze|smoke/.test(d)) kind = 'fog';
  else if (/overcast|cloud/.test(d)) kind = 'cloud';
  if (kind === 'clear' && dark) kind = 'stars';
  if (kind === 'cloud' && /partly|mostly clear/.test(d)) return { kind, amount: 0.4, dark };
  return { kind, amount, dark };
}

/* the glyphs a burst throws on the fx layer, by weather */
export const BURST_GLYPHS = { snow: '*·+', rain: '|·,', cloud: '~=-', fog: '~-·', stars: '*+·', clear: '+*·', none: '+*·' };

const RING_R = 13, RING_T = 0.5, HOVER_R = 6.5;
const easeOut = (p) => 1 - Math.pow(1 - p, 3);

export function createSky(el, { cells, small }) {
  const cap = small ? 40 : 120;
  const R = rng(0x5a17);
  let kind = 'none', amount = 0, dark = false, still = reduced();
  let ground = null; // { r, c0, c1 }: the cell row resting on the board's top edge, and its span
  let drift = new Float32Array(0);
  let parts = [], stars = [], splashes = [];
  let ring = null, meltAt = 0;
  let bits = [];     // what a click throws into the sky: flakes, drops, a puff, rays, a shooting star, sparks
  let hole = null;   // fog parted by a click
  let ptr = null;    // the pointer, in cells, while it is over the sky
  let lastSpark = 0;
  let cv = null;     // (the canvas draws once while it is being made, before this is set)
  const animates = () => !still && kind !== 'clear' && kind !== 'none';

  const spawn = (p, cols, rows, anywhere) => {
    const z = R();
    p.z = z;
    p.x = R() * cols;
    p.y = anywhere ? R() * rows : -R() * 4;
    p.vx = 0; p.kx = 0; p.ky = 0;
    p.ph = R() * 6.283; p.f = 0.6 + R() * 0.9;
    if (kind === 'snow') { p.vy = 1.3 + z * 2.4; p.sw = 0.5 + z * 1.1; }
    else { p.vy = (amount < 0.5 ? 10 : 16) + z * 14; p.sw = 0; }
    return p;
  };

  function seed(e) {
    const { cols, rows } = e;
    const n = kind === 'snow' || kind === 'rain' ? Math.round(cap * (0.35 + 0.65 * amount)) : 0;
    parts = [];
    for (let k = 0; k < n; k++) parts.push(spawn({}, cols, rows, true));
    stars = [];
    if (kind === 'stars') {
      const top = ground ? Math.max(4, ground.r - 3) : rows - 2;
      const m = small ? 12 : 34;
      for (let k = 0; k < m; k++) {
        const h = R();
        stars.push({ c: Math.floor(R() * cols), r: Math.floor(R() * top), g: h > 0.9 ? '*' : h > 0.72 ? '+' : '·', tone: 0.45 + R() * 0.5, w: 0.5 + R() * 1.2, ph: R() * 6.283 });
      }
    }
    drift = new Float32Array(cols);
    // it has been snowing a while: an uneven layer, with a few bare patches
    if (kind === 'snow') for (let c = 0; c < cols; c++) drift[c] = Math.max(0, noise2(c * 0.11, 3.7) * 2.9 - 0.4 + noise2(c * 0.5, 9.1) * 0.5);
  }

  const put = (e, c, r, ch, tone, a) => {
    if (c < 0 || r < 0 || c >= e.cols || r >= e.rows) return;
    e.put(r * e.cols + c, -1, 0, gi(ch), grey(tone), a);
  };
  /* does a cell sit on the board (where things land)? */
  const onBoard = (c, r) => ground && c >= ground.c0 && c <= ground.c1 && r >= ground.r;

  function draw(e, t, dt) {
    if (!e.n || kind === 'none') { drawBits(e, t, dt); rate(); return; }
    if (parts.length === 0 && stars.length === 0 && (kind === 'snow' || kind === 'rain' || kind === 'stars')) seed(e);
    const { cols, rows, aspect } = e;
    const step = still ? 0 : Math.min(0.1, dt || 0);
    const dim = dark ? 0.82 : 1;
    const g = ground;

    // clouds: two layers of drifting noise along the top of the sky
    if (kind === 'cloud') {
      const deck = Math.min(rows, small ? 6 : 11);
      const th = amount < 0.5 ? 0.6 : 0.46;
      for (let r = 0; r < deck; r++) {
        const fade = 1 - (r / deck) * 0.7;
        for (let c = 0; c < cols; c++) {
          const n = noise2((c - t * 0.4) * 0.06, r * 0.3 + 1.7) * 0.68 + noise2((c - t * 0.75) * 0.17, r * 0.8) * 0.32;
          const v = ((n - th) / (1 - th)) * fade;
          if (v <= 0.04) continue;
          put(e, c, r, v < 0.22 ? '.' : v < 0.42 ? '-' : v < 0.62 ? '~' : '=', (0.3 + v * 0.3) * dim, 0.45 + v * 0.45);
        }
      }
    }

    // fog: low bands drifting just above the board (a click parts it for a moment)
    if (kind === 'fog') {
      const base = g ? g.r : rows - 1;
      let hr = 0;
      if (hole) { const p = (t - hole.t0) / 1.6; if (p >= 1) hole = null; else hr = 9 * Math.sin(Math.min(1, p * 2.2) * Math.PI * 0.5) * (1 - Math.max(0, p - 0.45) / 0.55); }
      for (let r = Math.max(0, base - 9); r <= base; r++) {
        const k = 1 - (base - r) / 10;
        for (let c = 0; c < cols; c++) {
          if (hole && Math.hypot(c - hole.c, (r - hole.r) * aspect) < hr) continue;
          const n = noise2((c + t * 0.55) * 0.05, r * 0.45) * 0.7 + noise2((c - t * 0.3) * 0.13, r * 0.9 + 4) * 0.3;
          const v = (n - 0.42) * 1.9 * k;
          if (v <= 0.05) continue;
          put(e, c, r, v < 0.3 ? '-' : '=', (0.28 + v * 0.25) * dim, 0.4 + v * 0.4);
        }
      }
    }

    // stars, twinkling slowly, brighter where the pointer is
    for (const s of stars) {
      let a = still ? 0.8 : 0.62 + 0.38 * Math.sin(t * s.w + s.ph), gl = s.g;
      if (ptr) { const d = Math.hypot(s.c - ptr.c, (s.r - ptr.r) * aspect); if (d < HOVER_R * 1.4) { a = 1; if (d < HOVER_R * 0.7) gl = '*'; } }
      put(e, s.c, s.r, gl, ptr ? Math.min(1, s.tone + 0.2) : s.tone, a);
    }

    // snow and rain
    for (const p of parts) {
      if (step) {
        // the pointer: snow swirls off it, rain parts around it
        if (ptr) {
          const dx = p.x - ptr.c, dy = (p.y - ptr.r) * aspect, d = Math.hypot(dx, dy);
          if (d < HOVER_R && d > 0.01) {
            const f = (1 - d / HOVER_R) * step;
            if (kind === 'snow') { p.kx += ((dx / d) * 30 - (dy / d) * 14) * f; p.ky += ((dy / d) * 12 / aspect + (dx / d) * 6) * f; }
            else p.kx += (dx / d) * 70 * f;
          }
        }
        p.y += (p.vy + p.ky) * step;
        p.x += (p.kx + (p.sw ? Math.sin(t * p.f + p.ph) * p.sw : 0)) * step;
        const decay = Math.pow(0.04, step);
        p.kx *= decay; p.ky *= decay;
        if (p.x < 0) p.x += cols; else if (p.x >= cols) p.x -= cols;
      }
      const c = Math.floor(p.x);
      const r = Math.floor(p.y);
      const lands = g && c >= g.c0 && c <= g.c1;
      if (lands && r >= g.r) {
        if (kind === 'snow') drift[c] = Math.min(4.8, drift[c] + 0.22);
        else splashes.push({ c, t: t + 0.12 });
        spawn(p, cols, rows, false);
        continue;
      }
      if (r >= rows) { spawn(p, cols, rows, false); continue; }
      if (r < 0) continue;
      // beside the board, the last rows of the sky fade what falls through them
      const fade = !g || lands ? 1 : Math.min(1, (rows - 0.5 - p.y) / 6);
      if (kind === 'snow') {
        const near = p.z > 0.62;
        put(e, c, r, near ? '*' : p.z > 0.3 ? '·' : '.', (near ? 0.92 : 0.5 + p.z * 0.4) * dim, (near ? 1 : 0.75) * fade);
      } else {
        const tone = (0.35 + p.z * 0.4) * dim;
        put(e, c, r, '|', tone, (0.55 + p.z * 0.45) * fade);
        if (p.z > 0.55 && r > 0 && !(lands && r - 1 >= g.r)) put(e, c, r - 1, '|', tone * 0.7, 0.35 * fade);
      }
    }

    drawBits(e, t, dt);

    // what has landed on the board
    if (g) {
      if (kind === 'snow') {
        if (!still && t > meltAt) {
          meltAt = t + 1.4;
          for (let c = g.c0; c <= g.c1; c++) if (drift[c] > 1.1 && R() < 0.05) drift[c] -= 0.7;
        }
        // a dithered layer resting on the edge, thicker where more has landed
        for (let c = g.c0; c <= g.c1; c++) {
          const L = drift[c];
          if (L >= 0.35) put(e, c, g.r, L >= 2.4 ? '▓' : L >= 1.3 ? '▒' : '░', 0.8 * dim, L >= 1.3 ? 0.9 : 0.7);
          if (L >= 3.2) put(e, c, g.r - 1, L >= 4.2 ? '░' : '.', 0.8 * dim, 0.8);
        }
      } else if (splashes.length) {
        splashes = splashes.filter((s) => s.t > t);
        for (const s of splashes) put(e, s.c, g.r, R() < 0.5 ? ',' : '.', 0.6 * dim, 0.8);
      }
    }

    // a click on the open sky: one ring of dots, gone in half a second
    if (ring) {
      const ringR = ((t - ring.t0) / RING_T) * RING_R;
      if (ringR > RING_R) ring = null;
      else {
        const fade = 1 - ringR / RING_R;
        const steps = Math.max(12, Math.round(ringR * 7));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * 6.283;
          const c = Math.round(ring.c + Math.cos(a) * ringR), r = Math.round(ring.r + (Math.sin(a) * ringR) / aspect);
          if (onBoard(c, r)) continue;
          put(e, c, r, '·', 0.75, fade);
        }
      }
    }
    rate();
  }

  // ── bursts: what a click throws into the sky ──
  function drawBits(e, t, dt) {
    if (!bits.length) return;
    const { cols, rows, aspect } = e;
    const step = Math.min(0.05, dt || 0);
    const dim = dark ? 0.82 : 1;
    const g = ground;
    const keep = [];
    for (const b of bits) {
      const age = t - b.t0;
      if (age < 0) { keep.push(b); continue; }
      if (b.k === 'flake' || b.k === 'drop') {
        if (b.k === 'flake') {
          const fall = 1.4 + b.z * 2.4;
          b.vx *= Math.pow(0.12, step);
          b.vy += (fall - b.vy) * Math.min(1, step * 1.5);
          b.x += (b.vx + Math.sin(t * b.f + b.ph) * b.sw) * step;
        } else b.x += b.vx * step;
        b.y += b.vy * step;
        const c = Math.floor(b.x), r = Math.floor(b.y);
        if (g && c >= g.c0 && c <= g.c1 && r >= g.r) {
          // it lands like the rest: snow on the drift, rain as a splash
          if (b.k === 'flake' && drift.length) drift[c] = Math.min(4.8, drift[c] + 0.22);
          else splashes.push({ c, t: t + 0.12 });
          continue;
        }
        if (r >= rows || c < -2 || c > cols + 2 || age > 12) continue;
        keep.push(b);
        if (r < 0) continue;
        const fade = !g || (c >= g.c0 && c <= g.c1) ? 1 : Math.min(1, (rows - 0.5 - b.y) / 6);
        if (b.k === 'flake') put(e, c, r, b.z > 0.6 ? '*' : '·', (b.z > 0.6 ? 0.95 : 0.7) * dim, fade);
        else { put(e, c, r, '|', (0.45 + b.z * 0.4) * dim, (0.6 + b.z * 0.4) * fade); put(e, c, r - 1, '|', 0.4 * dim, 0.35 * fade); }
      } else if (b.k === 'puff') {
        const p = age / b.ttl;
        if (p >= 1) continue;
        keep.push(b);
        const rad = b.rad * (0.35 + 0.65 * easeOut(Math.min(1, p * 1.8)));
        const a0 = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4;
        for (let r = Math.floor(b.y - rad / aspect) - 1; r <= Math.ceil(b.y + rad / aspect) + 1; r++) {
          for (let c = Math.floor(b.x - rad) - 1; c <= Math.ceil(b.x + rad) + 1; c++) {
            const d = Math.hypot(c - b.x, (r - b.y) * aspect) / rad;
            const v = (1 - d) + (noise2(c * 0.4 + b.t0, r * 0.7) - 0.5) * 0.6;
            if (v <= 0.08 || onBoard(c, r)) continue;
            put(e, c, r, v < 0.3 ? '-' : v < 0.55 ? '~' : '=', (0.45 + v * 0.35) * dim, Math.min(1, (0.5 + v) * a0));
          }
        }
      } else if (b.k === 'sun') {
        const p = age / b.ttl;
        if (p >= 1) continue;
        keep.push(b);
        const len = 2 + easeOut(Math.min(1, p * 1.6)) * 10, a0 = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
        const N = 12;
        for (let k = 0; k < N; k++) {
          const ang = (k / N) * Math.PI * 2 + b.spin;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const gl = Math.abs(ca) > 0.9 ? '─' : Math.abs(sa) > 0.9 ? '│' : ca * sa > 0 ? '╲' : '╱';
          for (let s = 2; s <= len; s += 1) {
            const c = Math.round(b.x + ca * s), r = Math.round(b.y + (sa * s) / aspect);
            if (onBoard(c, r)) break;
            put(e, c, r, s > len - 1.5 ? '·' : gl, 0.95, a0 * (1 - (s / (len + 1)) * 0.55));
          }
        }
        put(e, Math.round(b.x), Math.round(b.y), p < 0.5 ? '*' : '+', 1, a0);
      } else if (b.k === 'shoot') {
        const p = age / b.ttl;
        if (p >= 1) continue;
        keep.push(b);
        const hx = b.x + b.vx * age, hy = b.y + b.vy * age;
        const sp = Math.hypot(b.vx, b.vy);
        for (let k = 0; k < 9; k++) {
          const tx = hx - (b.vx / sp) * k * 1.1, ty = hy - (b.vy / sp) * k * 1.1 / aspect;
          const c = Math.round(tx), r = Math.round(ty);
          if (onBoard(c, r)) continue;
          put(e, c, r, k === 0 ? '*' : k < 3 ? '+' : k < 6 ? '·' : '.', k === 0 ? 1 : 0.85 - k * 0.07, (1 - p * 0.6) * (1 - k / 10));
        }
      } else if (b.k === 'spark') {
        const p = age / b.ttl;
        if (p >= 1) continue;
        keep.push(b);
        put(e, Math.round(b.x), Math.round(b.y), p < 0.3 ? b.g : p < 0.65 ? '+' : '·', 0.95, 1 - p);
      }
    }
    bits = keep;
  }

  cv = cells(el, { cellW: 7, cellH: 11, fps: 0, draw, className: 'nw-sky-cv' });
  /* 60 while a burst is in the air, 30 while the weather moves, else asleep */
  function rate() {
    if (!cv) return;
    const want = still ? 0 : bits.length || ring || hole ? 60 : animates() ? 30 : 0;
    if (cv.fps !== want) cv.fps = want;
  }

  return {
    cv,
    /* the weather arrived (or changed) */
    set(w) {
      const k = w ? weatherKind(w.desc, w.dark) : { kind: 'clear', amount: 0, dark: false };
      if (k.kind === kind && k.amount === amount && k.dark === dark) return;
      kind = k.kind; amount = k.amount; dark = k.dark;
      parts = []; stars = []; splashes = [];
      if (cv.e.n) seed(cv.e);
      rate();
      cv.invalidate();
    },
    /* where the board's top edge is, in px from the top-left of the sky */
    ground(top, left, right) {
      const e = cv.e;
      if (!e.n) return;
      const r = Math.round(top / e.cellH) - 1;
      const next = { r, c0: Math.max(0, Math.ceil(left / e.cellW)), c1: Math.min(e.cols - 1, Math.floor(right / e.cellW) - 1) };
      if (ground && ground.r === next.r && ground.c0 === next.c0 && ground.c1 === next.c1) return;
      const reseed = !ground || drift.length !== e.cols;
      ground = next;
      if (reseed && kind !== 'none') seed(e);
      cv.invalidate();
    },
    /* a click on the open sky: a ring, a push, and a burst of the weather */
    poke(x, y) {
      if (still) return;
      const e = cv.e;
      if (!e.n) return;
      const c = x / e.cellW, r = y / e.cellH, t0 = performance.now() / 1000;
      ring = { c, r, t0 };
      for (const p of parts) {
        const dx = p.x - c, dy = (p.y - r) * e.aspect;
        const d = Math.hypot(dx, dy);
        if (d > RING_R || d < 0.01) continue;
        const f = (1 - d / RING_R) * (kind === 'snow' ? 9 : 5);
        p.kx += (dx / d) * f; p.ky += ((dy / d) * f) / e.aspect - (kind === 'snow' ? 0 : p.vy * 0.4);
      }
      const k = kind === 'none' ? 'clear' : kind;
      if (k === 'snow') {
        for (let i = 0; i < 36; i++) {
          const a = R() * 6.283, v = 8 + R() * 16;
          bits.push({ k: 'flake', t0, x: c, y: r, vx: Math.cos(a) * v, vy: (Math.sin(a) * v) / e.aspect - 2.5, z: 0.4 + R() * 0.6, ph: R() * 6.283, f: 0.7 + R() * 0.8, sw: 0.5 + R() });
        }
      } else if (k === 'rain') {
        bits.push({ k: 'puff', t0, x: c, y: r - 1, ttl: 1.2, rad: 5 });
        for (let i = 0; i < 36; i++) bits.push({ k: 'drop', t0: t0 + 0.1 + R() * 0.6, x: c + (R() - 0.5) * 8, y: r + R() * 1.5, vx: (R() - 0.5) * 2, vy: 16 + R() * 18, z: 0.4 + R() * 0.6 });
      } else if (k === 'cloud') {
        bits.push({ k: 'puff', t0, x: c, y: r, ttl: 1.5, rad: 7 });
        for (let i = 0; i < 16; i++) bits.push({ k: 'drop', t0: t0 + 0.25 + R() * 0.8, x: c + (R() - 0.5) * 9, y: r + 1, vx: 0, vy: 12 + R() * 10, z: 0.3 + R() * 0.5 });
      } else if (k === 'fog') {
        hole = { c, r, t0 };
      } else if (k === 'stars') {
        const dir = c > e.cols / 2 ? -1 : 1;
        bits.push({ k: 'shoot', t0, x: c, y: r, vx: dir * (34 + R() * 12), vy: 9 + R() * 5, ttl: 0.95 });
        for (let i = 0; i < 7; i++) bits.push({ k: 'spark', t0: t0 + R() * 0.35, x: c + (R() - 0.5) * 18, y: r + (R() - 0.5) * 8, ttl: 0.6 + R() * 0.4, g: R() > 0.5 ? '*' : '+' });
      } else {
        bits.push({ k: 'sun', t0, x: c, y: r, ttl: 0.95, spin: R() * 0.5 });
      }
      if (bits.length > 260) bits.splice(0, bits.length - 260);
      rate();
    },
    /* the pointer over the sky (px from its top-left), or null when it leaves */
    hover(x, y) {
      const e = cv.e;
      if (x == null || !e.n || still) { ptr = null; return; }
      ptr = { c: x / e.cellW, r: y / e.cellH };
      // a clear sky has nothing to push around: it glints where you go
      if (kind === 'clear' || kind === 'none' || kind === 'cloud' || kind === 'fog') {
        const now = performance.now() / 1000;
        if (now - lastSpark > 0.09) {
          lastSpark = now;
          bits.push({ k: 'spark', t0: now, x: ptr.c + (R() - 0.5) * 3, y: ptr.r + (R() - 0.5) * 2, ttl: 0.45, g: '·' });
          rate();
        }
      } else if (kind === 'stars') cv.invalidate();
    },
    setStill(v) { still = v; if (v) { bits = []; ring = null; hole = null; ptr = null; } rate(); cv.invalidate(); },
    get kind() { return kind; },
    destroy() { cv.destroy(); },
  };
}
