/*
 * loop.js: one requestAnimationFrame for every animated surface on the page.
 *
 * Each surface registers a tick(t, dt) and an element. Surfaces that scroll out
 * of view, or the whole page when its tab is hidden, stop costing anything.
 */

const surfaces = new Set();
let raf = 0;
let last = 0;
let running = false, kicked = false;
const io = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      for (const s of surfaces) if (s.el === e.target) s.visible = e.isIntersecting;
    }
    kick();
  }, { rootMargin: '120px' })
  : null;

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'off';

function frame(now) {
  raf = 0;
  running = true; kicked = false;
  const t = now / 1000;
  const dt = Math.min(0.05, last ? t - last : 0.016);
  last = t;
  let any = false;
  for (const s of surfaces) {
    if (!s.visible || s.paused) continue;
    s.acc += dt;
    const minDt = 1 / (s.fps || 60);
    if (s.acc + 0.002 < minDt) { any = true; continue; }
    const step = s.acc;
    s.acc = 0;
    const t0 = performance.now();
    // one broken surface stops itself, not the loop every other surface runs on
    try { s.tick(t, step); } catch (err) { console.error(err); s.paused = true; }
    const cost = performance.now() - t0;
    s.cost = s.cost * 0.92 + cost * 0.08;
    any = true;
  }
  running = false;
  // a tick may wake a surface (a rate change, a redraw): that only asks this loop for one more
  // frame. It never starts a second loop beside this one.
  if ((any || kicked) && !raf && !document.hidden) raf = requestAnimationFrame(frame);
}

export function kick() {
  if (running) { kicked = true; return; }
  if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
}

export function addSurface(el, tick, opts = {}) {
  const s = { el, tick, fps: opts.fps || 60, visible: !io, paused: false, acc: 0, cost: 0 };
  surfaces.add(s);
  if (io && el) io.observe(el);
  else s.visible = true;
  kick();
  return {
    set fps(v) { s.fps = v; },
    get fps() { return s.fps; },
    get cost() { return s.cost; },
    pause() { s.paused = true; },
    resume() { s.paused = false; kick(); },
    remove() { surfaces.delete(s); if (io && el) io.unobserve(el); },
  };
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
