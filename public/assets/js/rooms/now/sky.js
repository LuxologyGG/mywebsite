/*
 * sky.js: Ann Arbor's real weather, behind the board, in a cell canvas at
 * 20 fps. Snow falls as * and settles along the board's top edge; rain falls
 * as | and splashes there; a clear night is a handful of stars; clouds and fog
 * drift. Never more than 120 particles (40 on a phone). A clear day is an
 * empty sky and costs nothing. A click on the open sky is an event in the
 * world: a ring, and whatever is falling near it is pushed away.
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

const RING_R = 13, RING_T = 0.5;

export function createSky(el, { cells, small }) {
  const cap = small ? 40 : 120;
  const R = rng(0x5a17);
  let kind = 'none', amount = 0, dark = false, still = reduced();
  let ground = null; // { r, c0, c1 }: the cell row resting on the board's top edge, and its span
  let drift = new Float32Array(0);
  let parts = [], stars = [], splashes = [];
  let ring = null, meltAt = 0, ringOff = 0;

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

  function draw(e, t, dt) {
    if (!e.n || kind === 'none') return;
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

    // fog: low bands drifting just above the board
    if (kind === 'fog') {
      const base = g ? g.r : rows - 1;
      for (let r = Math.max(0, base - 9); r <= base; r++) {
        const k = 1 - (base - r) / 10;
        for (let c = 0; c < cols; c++) {
          const n = noise2((c + t * 0.55) * 0.05, r * 0.45) * 0.7 + noise2((c - t * 0.3) * 0.13, r * 0.9 + 4) * 0.3;
          const v = (n - 0.42) * 1.9 * k;
          if (v <= 0.05) continue;
          put(e, c, r, v < 0.3 ? '-' : '=', (0.28 + v * 0.25) * dim, 0.4 + v * 0.4);
        }
      }
    }

    // stars, twinkling slowly
    for (const s of stars) {
      const a = still ? 0.8 : 0.62 + 0.38 * Math.sin(t * s.w + s.ph);
      put(e, s.c, s.r, s.g, s.tone, a);
    }

    // snow and rain
    const ringR = ring ? ((t - ring.t0) / RING_T) * RING_R : -1;
    for (const p of parts) {
      if (step) {
        p.y += (p.vy + p.ky) * step;
        p.x += (p.kx + (p.sw ? Math.sin(t * p.f + p.ph) * p.sw : 0)) * step;
        const decay = Math.pow(0.04, step);
        p.kx *= decay; p.ky *= decay;
        if (p.x < 0) p.x += cols; else if (p.x >= cols) p.x -= cols;
      }
      const c = Math.floor(p.x);
      let r = Math.floor(p.y);
      const onBoard = g && c >= g.c0 && c <= g.c1;
      if (onBoard && r >= g.r) {
        if (kind === 'snow') drift[c] = Math.min(4.8, drift[c] + 0.22);
        else splashes.push({ c, t: t + 0.12 });
        spawn(p, cols, rows, false);
        continue;
      }
      if (r >= rows) { spawn(p, cols, rows, false); continue; }
      if (r < 0) continue;
      // beside the board, the last rows of the sky fade what falls through them
      const fade = !g || onBoard ? 1 : Math.min(1, (rows - 0.5 - p.y) / 6);
      if (kind === 'snow') {
        const near = p.z > 0.62;
        put(e, c, r, near ? '*' : p.z > 0.3 ? '·' : '.', (near ? 0.92 : 0.5 + p.z * 0.4) * dim, (near ? 1 : 0.75) * fade);
      } else {
        const tone = (0.35 + p.z * 0.4) * dim;
        put(e, c, r, '|', tone, (0.55 + p.z * 0.45) * fade);
        if (p.z > 0.55 && r > 0 && !(onBoard && r - 1 >= g.r)) put(e, c, r - 1, '|', tone * 0.7, 0.35 * fade);
      }
    }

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
      if (ringR > RING_R) ring = null;
      else {
        const fade = 1 - ringR / RING_R;
        const steps = Math.max(12, Math.round(ringR * 7));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * 6.283;
          const c = Math.round(ring.c + Math.cos(a) * ringR), r = Math.round(ring.r + (Math.sin(a) * ringR) / aspect);
          if (g && c >= g.c0 && c <= g.c1 && r >= g.r) continue;
          put(e, c, r, '·', 0.75, fade);
        }
      }
    }
  }

  const cv = cells(el, { cellW: 7, cellH: 11, fps: 0, draw, className: 'nw-sky-cv' });
  const animates = () => !still && kind !== 'clear' && kind !== 'none';

  return {
    cv,
    /* the weather arrived (or changed) */
    set(w) {
      const k = w ? weatherKind(w.desc, w.dark) : { kind: 'clear', amount: 0, dark: false };
      if (k.kind === kind && k.amount === amount && k.dark === dark) return;
      kind = k.kind; amount = k.amount; dark = k.dark;
      parts = []; stars = []; splashes = [];
      if (cv.e.n) seed(cv.e);
      cv.fps = animates() ? 20 : 0;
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
    /* a click on the open sky */
    poke(x, y) {
      if (still) return;
      const e = cv.e;
      if (!e.n) return;
      const c = x / e.cellW, r = y / e.cellH;
      ring = { c, r, t0: performance.now() / 1000 };
      for (const p of parts) {
        const dx = p.x - c, dy = (p.y - r) * e.aspect;
        const d = Math.hypot(dx, dy);
        if (d > RING_R || d < 0.01) continue;
        const f = (1 - d / RING_R) * (kind === 'snow' ? 9 : 5);
        p.kx += (dx / d) * f; p.ky += ((dy / d) * f) / e.aspect - (kind === 'snow' ? 0 : p.vy * 0.4);
      }
      if (!animates()) {
        cv.fps = 20;
        clearTimeout(ringOff);
        ringOff = setTimeout(() => { if (!ring || !animates()) cv.fps = 0; }, (RING_T + 0.15) * 1000);
      }
    },
    setStill(v) { still = v; cv.fps = animates() ? 20 : 0; cv.invalidate(); },
    get kind() { return kind; },
    destroy() { clearTimeout(ringOff); cv.destroy(); },
  };
}
