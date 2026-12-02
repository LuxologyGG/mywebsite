/*
 * work/spring.js: the room's own springs, for the toys on the shelf. A screen
 * leans toward the pointer, squishes when you press it, wobbles when you let
 * go and hops when the shelf lands on it.
 *
 * Each element gets one spring with four channels (x, y in px, scale, rotate
 * in degrees). They write only the individual CSS properties `translate`,
 * `scale` and `rotate`, so they never fight a room's own transforms or
 * press.js. They step on the shared frame loop (field/loop.js) and pause it
 * as soon as everything is at rest. A spring at rest writes whole device
 * pixels and clears scale and rotate, so a resting screen is always crisp.
 *
 * Under reduced motion nothing leans, hops or wobbles: press and release
 * still show (a plain squish), everything else is a no-op.
 */

import { addSurface } from '../../field/loop.js';

/* reduced motion, as core/util.js decides it, but cheap enough for every frame: one live query */
const RM = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reduced = () => !!RM?.matches || document.documentElement.dataset.motion === 'off';

const dpx = (v) => { const d = Math.min(window.devicePixelRatio || 1, 2); return Math.round(v * d) / d; };

export function springBank(anchor) {
  const all = new Map();
  let surf = null;

  function get(el) {
    let s = all.get(el);
    if (!s) {
      s = { x: 0, y: 0, s: 1, r: 0, vx: 0, vy: 0, vs: 0, vr: 0, tx: 0, ty: 0, ts: 1, tr: 0, k: 300, c: 16, ks: 0, cs: 0 };
      all.set(el, s);
    }
    return s;
  }

  function write(el, s, rest) {
    const x = rest ? dpx(s.x) : s.x, y = rest ? dpx(s.y) : s.y;
    el.style.translate = x || y ? `${x.toFixed(2)}px ${y.toFixed(2)}px` : '';
    el.style.scale = rest && s.s === 1 ? '' : s.s.toFixed(4);
    el.style.rotate = rest && !s.r ? '' : `${s.r.toFixed(3)}deg`;
  }

  function tick(t, dt) {
    dt = Math.min(dt, 0.04);
    let moving = false;
    for (const [el, s] of all) {
      if (!el.isConnected) { all.delete(el); continue; }
      const ks = s.ks || s.k * 1.6, cs = s.cs || s.c;
      // sub-steps keep a stiff spring stable at 30 fps
      for (let i = 0; i < 4; i++) {
        const h = dt / 4;
        s.vx += ((s.tx - s.x) * s.k - s.vx * s.c) * h; s.x += s.vx * h;
        s.vy += ((s.ty - s.y) * s.k - s.vy * s.c) * h; s.y += s.vy * h;
        s.vs += ((s.ts - s.s) * ks - s.vs * cs) * h; s.s += s.vs * h;
        s.vr += ((s.tr - s.r) * s.k - s.vr * s.c) * h; s.r += s.vr * h;
      }
      const rest = Math.abs(s.tx - s.x) < 0.04 && Math.abs(s.ty - s.y) < 0.04 && Math.abs(s.ts - s.s) < 0.0008 && Math.abs(s.tr - s.r) < 0.01
        && Math.abs(s.vx) < 0.4 && Math.abs(s.vy) < 0.4 && Math.abs(s.vs) < 0.008 && Math.abs(s.vr) < 0.1;
      if (rest) {
        s.x = s.tx; s.y = s.ty; s.s = s.ts; s.r = s.tr; s.vx = s.vy = s.vs = s.vr = 0;
        write(el, s, true);
        if (!s.x && !s.y && s.s === 1 && !s.r) all.delete(el);
        continue;
      }
      moving = true;
      write(el, s, false);
    }
    if (!moving) surf?.pause();
  }

  const run = () => {
    if (!surf) surf = addSurface(anchor, tick, { fps: 120 });
    surf.resume();
  };

  return {
    /* lean toward a point: dx, dy in px (0, 0 to come home) */
    lean(el, dx, dy) {
      if (reduced()) return;
      const s = get(el);
      s.tx = dx; s.ty = dy; s.k = 240; s.c = 15;
      run();
    },
    /* finger down: squish */
    press(el, k = 0.965) {
      const s = get(el);
      if (reduced()) { el.style.scale = String(k + (1 - k) * 0.5); return; }
      s.ts = k; s.k = 520; s.c = 30; s.ks = 1100; s.cs = 40;
      run();
    },
    /* finger up: spring back past the size and settle, with a little wobble */
    release(el, { wobble = 1.4, pop = 1.6 } = {}) {
      const s = get(el);
      if (reduced()) { el.style.scale = ''; return; }
      s.ts = 1; s.ks = 560; s.cs = 11; s.vs += pop;
      s.tr = 0; s.k = 300; s.c = 9; s.vr += (Math.random() < 0.5 ? -1 : 1) * wobble * 40;
      run();
    },
    /* the shelf landed on it: a hop */
    hop(el, { up = 9, spin = 0 } = {}) {
      if (reduced()) return;
      const s = get(el);
      s.vy -= up * 24; s.vs += 0.5; s.vr += spin * 30;
      s.k = 300; s.c = 13; s.ks = 520; s.cs = 14;
      run();
    },
    /* a shake: "no further" */
    shake(el, dir = 1) {
      if (reduced()) return;
      const s = get(el);
      s.vx += dir * 260; s.vr += dir * 26; s.k = 420; s.c = 12;
      run();
    },
    /* back to rest at once (layout changes, leaving) */
    reset(el) {
      all.delete(el);
      el.style.translate = ''; el.style.scale = ''; el.style.rotate = '';
    },
    destroy() {
      surf?.remove(); surf = null;
      for (const el of all.keys()) { el.style.translate = ''; el.style.scale = ''; el.style.rotate = ''; }
      all.clear();
    },
  };
}
