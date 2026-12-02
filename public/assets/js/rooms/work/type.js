/*
 * work/type.js: type that changes without ever changing a letter in place.
 * A word is swapped whole behind a mask: the old one slides up and out
 * (160 ms), the new one rises in from below (200 ms). A second swap that
 * arrives mid-slide starts from wherever the first one got to, so nothing
 * jumps; that position is worked out from the slide's own clock and curve,
 * never read back from the page (reading styles mid-frame stalls it).
 * Reduced motion gets a 150 ms crossfade instead.
 *
 *   const name = slot(el);   name.set('Homa');
 *   const n = counter(el, 7); n.set(3);      // "03 / 07", only changed digits move
 */

import { h, reduced } from '../../core/util.js';

const OUT_MS = 160, IN_MS = 200, FADE_MS = 150, TRAVEL = 112; // % of the line
const OUT = { duration: OUT_MS, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' };
const IN = { duration: IN_MS, easing: 'cubic-bezier(.2,0,0,1)' };
const FADE = { duration: FADE_MS, easing: 'linear', fill: 'forwards' };

/* cubic-bezier(x1, y1, x2, y2) as a function of time, the same curve CSS uses */
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t, Y = (t) => ((ay * t + by) * t + cy) * t;
  const dX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let t = x;
    for (let k = 0; k < 6; k++) { const d = dX(t); if (Math.abs(d) < 1e-6) break; t -= (X(t) - x) / d; }
    return Y(Math.max(0, Math.min(1, t)));
  };
}
const easeIn = bezier(0.2, 0, 0, 1);

/* A masked slot holding one word at a time. The element should clip (overflow: clip). */
export function slot(el, first = '') {
  el.classList.add('w-slot');
  let cur = h('span', { class: 'w-slot-w' }, first);
  el.replaceChildren(cur);
  const leaving = new Set();
  let arriving = null; // { anim, t0, fade } for the word still coming in

  /* where the arriving word is now: its offset (% of the line, below = positive) and opacity */
  const where = () => {
    if (!arriving) return { y: 0, o: 1 };
    const p = Math.min(1, (performance.now() - arriving.t0) / (arriving.fade ? FADE_MS : IN_MS));
    if (p >= 1) return { y: 0, o: 1 };
    return arriving.fade ? { y: 0, o: p } : { y: TRAVEL * (1 - easeIn(p)), o: 1 };
  };

  return {
    get text() { return cur.textContent; },
    set(text) {
      if (text === cur.textContent) return false;
      const old = cur, from = where();
      if (arriving) { arriving.anim.cancel(); arriving = null; }
      old.classList.add('w-slot-out');
      old.setAttribute('aria-hidden', 'true');
      leaving.add(old);
      cur = h('span', { class: 'w-slot-w' }, text);
      el.append(cur);
      const done = () => { old.remove(); leaving.delete(old); };
      if (reduced()) {
        old.animate([{ opacity: from.o }, { opacity: 0 }], FADE).onfinish = done;
        arriving = { anim: cur.animate([{ opacity: 0 }, { opacity: 1 }], { ...FADE, fill: 'none' }), t0: performance.now(), fade: true };
      } else {
        old.animate([{ transform: `translateY(${from.y}%)` }, { transform: `translateY(-${TRAVEL}%)` }], OUT).onfinish = done;
        arriving = { anim: cur.animate([{ transform: `translateY(${TRAVEL}%)` }, { transform: 'translateY(0)' }], IN), t0: performance.now(), fade: false };
      }
      return true;
    },
    /* finish at once (layout changes, teardown) */
    settle() {
      for (const n of leaving) n.remove();
      leaving.clear();
      if (arriving) { arriving.anim.finish(); arriving = null; }
    },
    /* replace without any motion */
    reset(text) { this.settle(); cur.textContent = text; },
  };
}

/* "03 / 07": each digit is its own slot, so only a digit that changes moves. */
export function counter(el, total, start = 1) {
  const pad = String(total).length < 2 ? 2 : String(total).length;
  const first = String(start).padStart(pad, '0');
  const digits = [];
  el.replaceChildren();
  for (let k = 0; k < pad; k++) {
    const d = h('span', { class: 'w-dig' });
    el.append(d);
    digits.push(slot(d, first[k]));
  }
  el.append(h('span', { class: 'w-of', text: ` / ${String(total).padStart(pad, '0')}` }));
  return {
    set(n) {
      const s = String(n).padStart(pad, '0');
      digits.forEach((d, k) => d.set(s[k]));
    },
  };
}
