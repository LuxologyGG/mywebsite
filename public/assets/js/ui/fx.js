/*
 * fx.js: one overlay canvas for small effects anywhere on the page. A burst of
 * glyphs where you let go of a button, confetti for a new best, a ring of
 * glyphs that runs across the screen when you change rooms, a "+1" that floats
 * up. Coordinates are client pixels. While nothing is flying the canvas is
 * clear and its loop surface is paused, so it costs nothing.
 *
 *   fx.burst(x, y, { n, chars, color, speed, size })
 *   fx.confetti(x, y, { n })
 *   fx.wave(x, y, { color })
 *   fx.pop(x, y, text, { color, size })
 *
 * Under reduced motion bursts, confetti and waves are skipped and pops fade in
 * place.
 */

import { addSurface } from '../field/loop.js';
import { reduced } from '../core/util.js';

const FONT = '"Departure Mono", ui-monospace, Menlo, monospace';
const BURST = '*+·×✦';
const CONFETTI = '*✦+×◆●▲■♥';
let canvas = null, g = null, surf = null, dpr = 1, W = 0, H = 0, live = false;
const parts = [];
const rings = [];
const texts = [];
let col = { ink: '#f2f0e9', accent: '#ff4b36', ink3: '#8f8d86' };

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  col = {
    ink: cs.getPropertyValue('--ink').trim() || col.ink,
    accent: cs.getPropertyValue('--accent').trim() || col.accent,
    ink3: cs.getPropertyValue('--ink-3').trim() || col.ink3,
  };
}

function size() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
}

function ensure() {
  if (canvas) return true;
  if (typeof document === 'undefined' || !document.body) return false;
  canvas = document.createElement('canvas');
  canvas.className = 'fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  g = canvas.getContext('2d');
  size();
  readColors();
  window.addEventListener('resize', size);
  window.addEventListener('themechange', () => requestAnimationFrame(readColors));
  surf = addSurface(canvas, tick, { fps: 120 });
  surf.pause();
  return true;
}

function wake() {
  if (!ensure()) return false;
  if (!live) { live = true; canvas.classList.add('on'); surf.resume(); }
  return true;
}

function tick(t, dt) {
  dt = Math.min(dt, 0.05);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';

  // rings: glyphs on a circle that grows, snapped to a 7 x 11 grid so it reads as ASCII
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.t += dt;
    const p = r.t / r.ttl;
    if (p >= 1) { rings.splice(i, 1); continue; }
    const ease = 1 - Math.pow(1 - p, 3);
    const rad = 8 + ease * r.max;
    g.font = `11px ${FONT}`;
    g.fillStyle = r.color;
    g.globalAlpha = (1 - p) * 0.9;
    const step = 15 / rad;
    const seen = new Set();
    for (let a = 0; a < Math.PI * 2; a += step) {
      const cx = Math.round((r.x + Math.cos(a) * rad) / 7), cy = Math.round((r.y + Math.sin(a) * rad) / 11);
      const k = cx * 4096 + cy;
      if (seen.has(k)) continue;
      seen.add(k);
      const px = cx * 7, py = cy * 11;
      if (px < -8 || py < -8 || px > W + 8 || py > H + 8) continue;
      g.fillText(r.chars[(cx + cy + Math.floor(p * 9)) % r.chars.length], px, py);
    }
  }

  // particles
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i];
    q.life += dt;
    if (q.life >= q.ttl) { parts.splice(i, 1); continue; }
    q.vx *= Math.pow(q.drag, dt * 60); q.vy *= Math.pow(q.drag, dt * 60);
    q.vy += q.grav * dt;
    q.x += q.vx * dt; q.y += q.vy * dt;
    q.rot += q.spin * dt;
    const p = q.life / q.ttl;
    g.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
    g.fillStyle = q.color;
    g.font = `${q.size}px ${FONT}`;
    if (q.spin) {
      g.save(); g.translate(q.x, q.y); g.rotate(q.rot); g.fillText(q.ch, 0, 0); g.restore();
    } else g.fillText(q.ch, q.x, q.y);
  }

  // floating text
  for (let i = texts.length - 1; i >= 0; i--) {
    const s = texts[i];
    s.life += dt;
    const p = s.life / s.ttl;
    if (p >= 1) { texts.splice(i, 1); continue; }
    const k = 1 - Math.pow(1 - Math.min(1, p * 1.6), 3);
    const y = s.y - (s.still ? 0 : k * 38);
    const sc = s.still ? 1 : p < 0.15 ? 0.6 + (p / 0.15) * 0.5 : 1.1 - Math.min(0.1, (p - 0.15) * 0.4);
    g.globalAlpha = p < 0.65 ? 1 : 1 - (p - 0.65) / 0.35;
    g.fillStyle = s.color;
    g.font = `${Math.round(s.size * sc)}px ${FONT}`;
    g.fillText(s.str, s.x, y);
  }
  g.globalAlpha = 1;

  if (!parts.length && !rings.length && !texts.length) {
    g.clearRect(0, 0, W, H);
    live = false;
    canvas.classList.remove('on');
    surf.pause();
  }
}

const pickColor = (c) => (c === 'ink' ? col.ink : c === 'dim' ? col.ink3 : c === 'accent' || !c ? col.accent : c);

export const fx = {
  /* a handful of glyphs thrown out from a point */
  burst(x, y, { n = 7, chars = BURST, color = 'accent', speed = 170, size = 11, grav = 260 } = {}) {
    if (reduced() || !wake()) return;
    const c = pickColor(color);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.8;
      const v = speed * (0.55 + Math.random() * 0.6);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.25, grav, drag: 0.9, life: 0, ttl: 0.42 + Math.random() * 0.2, ch: chars[(Math.random() * chars.length) | 0], color: c, size, rot: 0, spin: 0 });
    }
    if (parts.length > 600) parts.splice(0, parts.length - 600);
  },
  /* a celebration: glyphs fly up and tumble down */
  confetti(x, y, { n = 70, chars = CONFETTI } = {}) {
    if (reduced() || !wake()) return;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
      const v = 380 + Math.random() * 520;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, grav: 900, drag: 0.965, life: 0, ttl: 1.3 + Math.random() * 0.9, ch: chars[(Math.random() * chars.length) | 0], color: Math.random() < 0.55 ? col.accent : col.ink, size: Math.random() < 0.3 ? 22 : 11, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 14 });
    }
    if (parts.length > 600) parts.splice(0, parts.length - 600);
  },
  /* a ring of glyphs that runs out across the whole screen */
  wave(x, y, { color = 'accent', chars = '·:+*', ttl = 0.65 } = {}) {
    if (reduced() || !wake()) return;
    const max = Math.hypot(Math.max(x, W - x), Math.max(y, H - y)) + 20;
    rings.push({ x, y, t: 0, ttl, max, color: pickColor(color), chars });
    if (rings.length > 4) rings.shift();
  },
  /* a word that floats up and fades: "+1", "combo x3", "new best" */
  pop(x, y, str, { color = 'accent', size = 22, ttl = 0.9 } = {}) {
    if (!wake()) return;
    texts.push({ x, y, str: String(str), color: pickColor(color), size, life: 0, ttl: reduced() ? 0.7 : ttl, still: reduced() });
    if (texts.length > 24) texts.shift();
  },
  /* drop everything (a room leaving mid-celebration) */
  clear() { parts.length = 0; rings.length = 0; texts.length = 0; },
};
