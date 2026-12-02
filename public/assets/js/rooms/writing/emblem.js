/*
 * writing/emblem.js: the small mark beside an essay's note (marks.js), set
 * in the mono's own characters. It is a toy: every glyph sits on its home
 * cell on a spring. Move a mouse through it and the glyphs shy away from the
 * pointer and drift back; poke it and they scatter and tumble home; turn to
 * another essay and the old mark blows away while the new one assembles.
 * Glyphs knocked off their cell light up in the accent until they settle.
 *
 * It costs nothing at rest: the loop surface pauses once every glyph is home.
 * Under reduced motion nothing moves; the mark simply changes.
 */

import { reduced } from '../../core/util.js';
import { addSurface } from '../../field/loop.js';
import { markFor, shapeOf, isDim } from './marks.js';

const K = 150, C = 13; // the spring home: stiff enough to snap back, loose enough to wobble once

export function createEmblem(el, G, { align = 'left', pad = 28, size = 1 } = {}) {
  const CW = 7 * size, CH = 11 * size; // the mark's cell: the site's 7 x 11, or twice that
  const canvas = document.createElement('canvas');
  canvas.className = 'emb-cv';
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);
  const g = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, cur = null;
  let parts = [], gone = []; // the glyphs of the mark, and those of the last one on their way out
  const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false, t: 0 };

  const surf = addSurface(canvas, tick, { fps: 120 });
  surf.pause();
  const wake = () => surf.resume();

  function fit() {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    W = r.width; H = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    // the canvas hangs `pad` px past the box on every side, so a scattered glyph is never clipped
    canvas.width = Math.round((W + pad * 2) * dpr); canvas.height = Math.round((H + pad * 2) * dpr);
    Object.assign(canvas.style, { width: `${W + pad * 2}px`, height: `${H + pad * 2}px`, left: `${-pad}px`, top: `${-pad}px` });
    layout(false);
    paint();
  }
  const ro = new ResizeObserver(fit);
  ro.observe(el);

  /* home cells for the current mark, in css px (glyph centres) */
  function homes(id) {
    const { lines, w, h } = shapeOf(id);
    const cols = Math.floor(W / CW + 0.01), rows = Math.floor(H / CH + 0.01);
    const c0 = align === 'center' ? Math.max(0, Math.floor((cols - w) / 2)) : 0;
    const r0 = Math.max(0, Math.floor((rows - h) / 2));
    // where the mark ends, for what sits beside it (the play chip): set on the toy that holds both
    const host = el.closest('.wr-toy') || el;
    host.style.setProperty('--mark-r', `${Math.round((c0 + w) * CW)}px`);
    host.style.setProperty('--mark-b', `${Math.round((r0 + h) * CH)}px`);
    const out = [];
    lines.forEach((line, r) => [...line].forEach((ch, c) => {
      if (ch === ' ' || c0 + c >= cols || r0 + r >= rows) return;
      out.push({ ch, hx: pad + (c0 + c + 0.5) * CW, hy: pad + (r0 + r + 0.5) * CH, dim: isDim(ch) });
    }));
    return out;
  }

  /* lay the mark out; `fly` makes it assemble from a scatter instead of appearing in place */
  function layout(fly) {
    if (!cur || !W) { parts = []; return; }
    const hs = homes(cur);
    parts = hs.map((p, i) => {
      const a = (i * 2.399) % (Math.PI * 2), d = fly ? 30 + ((i * 37) % 50) : 0;
      return { ...p, x: p.hx + Math.cos(a) * d, y: p.hy + Math.sin(a) * d * 0.7, vx: 0, vy: 0, r: fly ? (((i * 13) % 7) - 3) * 0.3 : 0, vr: 0, lit: fly ? 0.6 : 0 };
    });
  }

  function show(post) { mark(markFor(post?.title || '')); }
  function mark(id) {
    if (id === cur) return;
    const first = !cur;
    // the old glyphs blow away to the right and fade
    if (!first && !reduced()) gone = parts.map((p, i) => ({ ...p, vx: 120 + ((i * 53) % 160), vy: -40 + ((i * 29) % 80), vr: (((i * 7) % 5) - 2) * 3, life: 0 }));
    cur = id;
    layout(!first && !reduced());
    if (reduced()) { paint(); return; }
    wake();
  }

  function poke(clientX, clientY, strong = 1) {
    if (reduced() || !parts.length) return;
    const r = canvas.getBoundingClientRect();
    const px = clientX - r.left, py = clientY - r.top;
    for (const p of parts) {
      const dx = p.x - px, dy = p.y - py, d = Math.hypot(dx, dy) || 1;
      const f = Math.max(0, 1 - d / (90 * strong));
      if (f <= 0) continue;
      const kick = 520 * f * f * strong;
      p.vx += (dx / d) * kick + (Math.random() - 0.5) * 60;
      p.vy += (dy / d) * kick - 60 * f;
      p.vr += (Math.random() - 0.5) * 16 * f;
      p.lit = 1;
    }
    wake();
  }

  /* a mouse passing through pushes the glyphs out of its way */
  function onMove(e) {
    if (e.pointerType !== 'mouse' || reduced()) return;
    const r = canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now();
    if (ptr.on) { const dt = Math.max(8, now - ptr.t) / 1000; ptr.vx = (x - ptr.x) / dt; ptr.vy = (y - ptr.y) / dt; }
    ptr.x = x; ptr.y = y; ptr.t = now; ptr.on = true;
    wake();
  }
  function onLeave() { ptr.on = false; ptr.x = ptr.y = -1e4; wake(); }
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerleave', onLeave);

  function tick(t, dt) {
    dt = Math.min(dt, 1 / 30);
    let moving = false, still = true; // still: nothing changed this frame, even if glyphs are held off home
    const R = 36;
    for (const p of parts) {
      const lit0 = p.lit;
      if (ptr.on) {
        const dx = p.x - ptr.x, dy = p.y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1, f = 1 - d / R;
          // pushed away from the pointer, and a little along the way it is moving
          p.vx += ((dx / d) * 3600 * f + ptr.vx * 1.2 * f) * dt;
          p.vy += ((dy / d) * 3600 * f + ptr.vy * 1.2 * f) * dt;
          if (Math.abs(ptr.vx) + Math.abs(ptr.vy) > 20) p.vr += (Math.random() - 0.5) * 30 * f * dt; // a passing mouse spins them; a resting one doesn't
          p.lit = Math.max(p.lit, f);
        }
      }
      p.vx += (-(p.x - p.hx) * K - p.vx * C) * dt;
      p.vy += (-(p.y - p.hy) * K - p.vy * C) * dt;
      p.vr += (-p.r * K * 0.6 - p.vr * C) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      const off = Math.abs(p.x - p.hx) + Math.abs(p.y - p.hy);
      p.lit = Math.max(0, p.lit - dt * 1.6);
      if (off > 0.25 || Math.abs(p.vx) + Math.abs(p.vy) > 4 || Math.abs(p.r) > 0.01 || p.lit > 0) moving = true;
      else { p.x = p.hx; p.y = p.hy; p.vx = p.vy = 0; p.r = 0; p.vr = 0; }
      if (Math.abs(p.vx) + Math.abs(p.vy) > 2 || Math.abs(p.vr) > 0.05 || Math.abs(p.lit - lit0) > 0.002) still = false;
    }
    for (let i = gone.length - 1; i >= 0; i--) {
      const q = gone[i];
      q.life += dt; q.vy += 300 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.r += q.vr * dt;
      if (q.life > 0.45) gone.splice(i, 1);
    }
    if (gone.length) moving = true;
    // the pointer's push fades when it stops moving
    ptr.vx *= 0.8; ptr.vy *= 0.8;
    paint();
    if (!moving && !ptr.on) surf.pause();
    // the pointer resting on the mark: once the glyphs it holds off have stopped, so does the canvas (a move wakes it)
    else if (ptr.on && still && !gone.length && Math.abs(ptr.vx) + Math.abs(ptr.vy) < 1) surf.pause();
  }

  function paint() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (!G) return;
    for (const q of gone) G.draw(g, q.ch, 'ink-3', q.x * dpr, q.y * dpr, { alpha: 1 - q.life / 0.45, rot: q.r, size });
    for (const p of parts) {
      const tone = p.lit > 0.35 ? 'accent' : p.dim ? 'ink-3' : 'ink';
      G.draw(g, p.ch, tone, p.x * dpr, p.y * dpr, p.r ? { rot: p.r, size } : { size });
    }
  }

  const onTheme = () => requestAnimationFrame(paint);
  window.addEventListener('themechange', onTheme);

  return {
    show, mark, poke,
    get id() { return cur; },
    repaint: paint,
    destroy() {
      surf.remove();
      ro.disconnect();
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('themechange', onTheme);
      canvas.remove();
    },
  };
}
