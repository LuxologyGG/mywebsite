/*
 * press.js: every button feels like a button.
 *
 * Press: it squishes. Release: it springs back past its size and settles, and
 * throws a few glyphs from where you let go. With a mouse, buttons lean toward
 * the pointer (magnetic) and spring home when it leaves. Springs are real
 * springs (stiffness and damping, stepped per frame), and they write only the
 * individual CSS properties `scale` and `translate`, so a room's own
 * transforms are never touched.
 *
 *   pressed:  button, .btn, .icon-btn, .rm, .tab, [data-press]
 *   magnetic: .btn, .icon-btn, [data-magnet]           (fine pointers only)
 *   opt out:  data-press="off" / data-magnet="off" on the element or a parent
 *
 * Each pointer is its own press (two fingers on two buttons both spring back), and with motion
 * off a press only dims the scale a touch, with no spring kept for it.
 */

import { fine, reduced } from '../core/util.js';
import { fx } from './fx.js';
import { sfx } from './sfx.js';

const PRESS = 'button, .btn, .icon-btn, .rm, .tab, [data-press]';
const MAGNET = '.btn, .icon-btn, [data-magnet]';

/* ── springs: one per element, stepped together while any is moving. An element's spring is kept
 *    weakly (a button that has left the page takes its spring with it); only moving springs are held ── */
const springs = new WeakMap();
const moving = new Set();
let raf = 0, last = 0;
function spring(el) {
  let s = springs.get(el);
  if (!s) { s = { el, x: 0, y: 0, s: 1, vx: 0, vy: 0, vs: 0, tx: 0, ty: 0, ts: 1, k: 420, c: 18 }; springs.set(el, s); }
  moving.add(s); // whoever asks for a spring is about to move it
  return s;
}
function run() {
  if (!raf) { last = 0; raf = requestAnimationFrame(step); }
}
function step(now) {
  raf = 0;
  const dt = Math.min(0.032, last ? (now - last) / 1000 : 0.016);
  last = now;
  let any = false;
  for (const s of moving) {
    const el = s.el;
    if (!el.isConnected) { moving.delete(s); springs.delete(el); continue; }
    // a few sub-steps keep a stiff spring stable at 30 fps
    for (let i = 0; i < 3; i++) {
      const h = dt / 3;
      s.vx += ((s.tx - s.x) * s.k - s.vx * s.c) * h; s.x += s.vx * h;
      s.vy += ((s.ty - s.y) * s.k - s.vy * s.c) * h; s.y += s.vy * h;
      s.vs += ((s.ts - s.s) * s.k * 1.6 - s.vs * s.c) * h; s.s += s.vs * h;
    }
    const rest = Math.abs(s.tx - s.x) < 0.05 && Math.abs(s.ty - s.y) < 0.05 && Math.abs(s.ts - s.s) < 0.001
      && Math.abs(s.vx) < 0.5 && Math.abs(s.vy) < 0.5 && Math.abs(s.vs) < 0.01;
    if (rest) {
      s.x = s.tx; s.y = s.ty; s.s = s.ts;
      el.style.translate = s.x || s.y ? `${s.x.toFixed(2)}px ${s.y.toFixed(2)}px` : '';
      el.style.scale = s.s !== 1 ? s.s.toFixed(4) : '';
      moving.delete(s);
      if (!s.x && !s.y && s.s === 1) springs.delete(el);
      continue;
    }
    any = true;
    el.style.translate = `${s.x.toFixed(2)}px ${s.y.toFixed(2)}px`;
    el.style.scale = s.s.toFixed(4);
  }
  if (any) raf = requestAnimationFrame(step);
}

const off = (el, what) => !!el.closest(`[data-${what}="off"]`);

export function initPress() {
  const held = new Map(); // pointerId -> { el, sx, sy }: two fingers are two presses

  document.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const el = e.target.closest?.(PRESS);
    if (!el || el.disabled || off(el, 'press')) return;
    if (held.has(e.pointerId)) release(e, false); // its last press never heard a pointerup: let that one go first
    held.set(e.pointerId, { el, sx: e.clientX, sy: e.clientY });
    // small things squish a lot, a full-width row barely: the same press reads the same at any size
    const r = el.getBoundingClientRect(), big = Math.max(r.width, r.height);
    const to = big < 64 ? 0.86 : big < 160 ? 0.92 : big < 360 ? 0.96 : 0.985;
    if (reduced()) { el.style.scale = String(Math.max(to, 0.97)); return; } // no spring: nothing to keep
    const s = spring(el);
    s.ts = to; s.k = 900; s.c = 38; // quick and firm going down
    run();
  }, { passive: true });

  const release = (e, ok) => {
    const p = held.get(e.pointerId);
    if (!p) return;
    held.delete(e.pointerId);
    const { el, sx, sy } = p;
    for (const q of held.values()) if (q.el === el) return; // another finger still holds it down
    if (reduced()) { const s0 = springs.get(el); if (s0) moving.delete(s0); springs.delete(el); el.style.scale = ''; return; }
    const s = spring(el);
    s.ts = 1; s.k = 520; s.c = 13; // loose coming back: it overshoots and wobbles once
    s.vs += (1 - s.s) * 18;
    run();
    const moved = Math.hypot(e.clientX - sx, e.clientY - sy) > 10;
    if (ok && !moved && el.contains(e.target)) {
      const big = el.matches('.btn.solid, .primary, [data-burst="big"]');
      fx.burst(e.clientX, e.clientY, { n: big ? 12 : 6, speed: big ? 230 : 150 });
      sfx.play('tap', { pitch: big ? 1.25 : 1 });
    }
  };
  document.addEventListener('pointerup', (e) => release(e, true), { passive: true });
  document.addEventListener('pointercancel', (e) => release(e, false), { passive: true });

  // keyboard: Enter / Space squish the focused control too
  document.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || reduced()) return;
    const el = e.target;
    if (!el.matches?.(PRESS) || off(el, 'press')) return;
    const s = spring(el);
    s.ts = 0.92; s.k = 900; s.c = 38; run();
    setTimeout(() => { s.ts = 1; s.k = 520; s.c = 13; s.vs += 1.6; run(); }, 90);
  });

  // magnetic buttons: they lean toward the pointer, a few pixels at most
  if (!fine()) return;
  // the button the mouse is on, held weakly: a room left by a key (the mouse never moved) is not kept
  // alive by the last button it rested on
  let curRef = null, box = null;
  const current = () => { const el = curRef?.deref() || null; return el && el.isConnected ? el : null; };
  const leave = () => {
    const el = current();
    curRef = null; box = null;
    if (!el) return;
    const s = spring(el);
    s.tx = 0; s.ty = 0; s.k = 260; s.c = 11;
    run();
  };
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || reduced()) return;
    const el = e.target.closest?.(MAGNET);
    const ok = el && !el.disabled && !off(el, 'magnet') ? el : null;
    if (ok !== current()) { leave(); curRef = ok ? new WeakRef(ok) : null; box = null; }
    const cur = current();
    if (!cur) return;
    if (!box) {
      const r = cur.getBoundingClientRect(), s = spring(cur);
      box = { cx: r.left + r.width / 2 - s.x, cy: r.top + r.height / 2 - s.y, w: r.width, h: r.height };
    }
    const reach = Math.min(7, 3 + box.w * 0.04);
    const s = spring(cur);
    s.tx = Math.max(-1, Math.min(1, (e.clientX - box.cx) / (box.w / 2))) * reach;
    s.ty = Math.max(-1, Math.min(1, (e.clientY - box.cy) / (box.h / 2))) * reach * 0.7;
    s.k = 300; s.c = 16;
    run();
  }, { passive: true });
  window.addEventListener('scroll', () => { box = null; }, { passive: true });
  document.addEventListener('pointerleave', leave);
  window.addEventListener('blur', leave);
}

/* For rooms: give any element a one-off spring kick, e.g. kick(el, { s: 1.15 }) on a score change. */
export function kick(el, { s = 1.12, x = 0, y = 0 } = {}) {
  if (!el || reduced()) return;
  const sp = spring(el);
  sp.k = 520; sp.c = 12;
  sp.vs += (s - 1) * 14; sp.vx += x * 14; sp.vy += y * 14;
  run();
}
