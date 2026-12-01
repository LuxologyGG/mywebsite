/*
 * stage.js: the one ASCII canvas behind every room.
 *
 * It never reloads. Each room hands it a scene (a specimen, a blueprint, a
 * microscope, a lifeline...), and when you move between rooms the cells of the
 * old scene lift off and land as the new one. The cursor is the light. Other
 * visitors on the same room show up as small reticles.
 */

import { AsciiCanvas, gi, grey, red } from '../field/engine.js';
import { addSurface, reducedMotion } from '../field/loop.js';
import { clamp, mix } from '../field/sdf.js';
import { snapshot, makeMorph, drawMorph } from './morph-core.js';

/* the same test mobile.css loads under, so the phone layout and phone cells always agree */
const isSmall = () => window.matchMedia('(max-width: 760px)').matches;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.small = isSmall();
    this.e = new AsciiCanvas(canvas, { cellW: this.small ? 8 : 10, cellH: this.small ? 10 : 12, ripples: true, webgl: true });
    this.P = { x: 0, y: 0, on: false, down: false, cx: 0, cy: 0, touch: false };
    this.scene = null;
    this.morph = null;
    this.t = 0;
    this.lightK = 0;
    this.dimTarget = 1;
    this.peers = new Map();
    this.hot = false;
    this.hit = -1;
    this.still = reducedMotion();
    this._bind();
    this.resize();
    this.surface = addSurface(canvas, (t, dt) => this.frame(t, dt), { fps: 60 });
    window.addEventListener('themechange', (ev) => { this.e.setTheme(ev.detail); this.redraw(); });
    window.addEventListener('motionchange', (ev) => this.setMotion(ev.detail));
  }

  /* ── input ── */
  toWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return [(clientX - r.left) / this.e.cellW, ((clientY - r.top) / this.e.cellH) * this.e.aspect];
  }

  _bind() {
    const P = this.P;
    // Only the bare plate reaches the stage: text, cards, dialogs and controls keep their clicks.
    const onPlate = (t) => !t || t === document.body || t === document.documentElement || t.id === 'room' || !!t.closest?.('[data-plate]');
    this._move = (e) => {
      if (e.pointerType === 'touch' && !P.down) return;
      const [x, y] = this.toWorld(e.clientX, e.clientY);
      if (P.on && !this.still) {
        const sp = Math.hypot(x - P.x, y - P.y);
        if (sp > 0.6) this.e.drop(x, y, Math.min(0.9, sp * 0.12), 1);
      }
      P.x = x; P.y = y; P.on = true; P.cx = e.clientX; P.cy = e.clientY;
      P.touch = e.pointerType === 'touch';
      this.scene?.pointer?.(this, e);
      if (this.still) this.redrawSoon();
    };
    this._leave = () => { P.on = false; this.setHot(false); if (this.still) this.redrawSoon(); };
    this._down = (e) => { P.down = true; if (e.pointerType === 'touch') this._move(e); this.scene?.press?.(this, e, true); };
    this._up = (e) => { P.down = false; if (P.touch) P.on = false; this.scene?.press?.(this, e, false); };
    this._click = (e) => {
      // keyboard-activated clicks and clicks on controls belong to the control, never the plate
      if (e.detail === 0 || !onPlate(e.target) || e.target.closest?.('a, button, input, textarea, select, summary, label')) return;
      if (this.scene?.click?.(this, e)) { if (this.still) this.redrawSoon(); return; }
      const [x, y] = this.toWorld(e.clientX, e.clientY);
      if (!this.still) this.e.drop(x, y, 3.2, 2.2);
    };
    window.addEventListener('pointermove', this._move, { passive: true });
    window.addEventListener('pointerdown', this._down, { passive: true });
    window.addEventListener('pointerup', this._up, { passive: true });
    document.addEventListener('pointerleave', this._leave);
    window.addEventListener('blur', this._leave);
    window.addEventListener('click', this._click);
    window.addEventListener('wheel', (e) => { if (onPlate(e.target) || e.target.closest?.('[data-wheel]')) this.scene?.wheel?.(this, e); }, { passive: true });
    window.addEventListener('resize', () => { clearTimeout(this._rt); this._rt = setTimeout(() => this.resize(), 120); });
  }

  /* Which owner (0..) wrote the cell under a world point, looking a cell or two around. */
  pick(x, y, rad = 2) {
    const e = this.e;
    const c = Math.floor(x), r = Math.floor(y / e.aspect);
    for (let k = 0; k <= rad; k++) {
      for (let dr = -k; dr <= k; dr++) {
        for (let dc = -k; dc <= k; dc++) {
          const cc = c + dc, rr = r + dr;
          if (cc < 0 || rr < 0 || cc >= e.cols || rr >= e.rows) continue;
          const o = e.owner[rr * e.cols + cc];
          if (o >= 0) return o;
        }
      }
    }
    return -1;
  }

  /* The custom cursor (and the native one) react when the pointer is over something clickable. */
  setHot(v) {
    if (v === this.hot) return;
    this.hot = v;
    document.documentElement.classList.toggle('stage-hot', v);
  }

  /* ── scenes ── */
  setScene(scene, { dir = 0 } = {}) {
    const e = this.e;
    const prev = this.scene;
    const canMorph = prev && !this.still && !document.hidden && e.n > 0;
    const from = canMorph ? snapshot(e) : null;
    prev?.leave?.(this);
    this.scene = scene;
    this.setHot(false);
    this.dimTarget = scene.dim ?? 1;
    scene.enter?.(this);
    this.hit = -1;
    e.begin(this.t);
    scene.draw(this, this.t, 0.016);
    if (canMorph) {
      const to = snapshot(e);
      this.morph = makeMorph(from, to, { cx: e.cols / 2, cy: e.rows / 2, aspect: e.aspect, seed: (Math.random() * 1e6) | 0, dir, cols: e.cols, dur: 0.8 });
      e.begin(this.t); // the first morph frame draws over a clean slate
    } else {
      this.morph = null;
      this.finish();
      e.render();
    }
  }

  finish() {
    const e = this.e;
    if (this.scene?.ambient !== false) e.ambient(this.t);
    this._peers();
  }

  setDim(v) { this.dimTarget = v; if (this.still) { this.e.dim = v; this.redrawSoon(); } }

  setMotion(on) {
    this.still = !on;
    if (this.still) { this.morph = null; this.redraw(); } else this.surface.resume();
  }

  resize() {
    const e = this.e;
    const w = window.innerWidth, h = window.innerHeight;
    const small = isSmall();
    if (small !== this.small) { this.small = small; e.baseW = small ? 8 : 10; e.baseH = small ? 10 : 12; }
    e.resize(w, h);
    this.morph = null;
    this.scene?.resize?.(this);
    this.redraw();
  }

  /* One frame without the clock (reduced motion, theme switch, resize). */
  redraw() {
    const e = this.e;
    if (!this.scene || !e.n) return;
    e.dim = this.still ? this.dimTarget : e.dim;
    e.light.on = this.P.on; e.light.k = this.P.on ? 1 : 0; e.light.x = this.P.x; e.light.y = this.P.y;
    this.hit = this.P.on ? this.pick(this.P.x, this.P.y) : -1;
    e.begin(this.t);
    this.scene.draw(this, this.t || 4.2, 0.016);
    this.finish();
    e.render();
  }
  /* a scene changed state outside a frame: with motion off, nothing else would draw it */
  invalidate() { if (this.still) this.redrawSoon(); }
  redrawSoon() {
    if (this._rq) return;
    this._rq = requestAnimationFrame(() => { this._rq = 0; this.redraw(); });
  }

  frame(t, dt) {
    if (this.still || !this.scene) return;
    this.t = t;
    const e = this.e;
    e.dim = mix(e.dim, this.dimTarget * (this.sleep ? 0.45 : 1), this.sleep ? 0.02 : 0.07);
    this.lightK = mix(this.lightK, this.P.on ? 1 : 0, 0.06);
    e.light.on = this.lightK > 0.02;
    e.light.k = this.lightK;
    e.light.x = this.P.x; e.light.y = this.P.y;
    e.light.r = this.scene.lightR || 26;
    // what is under the pointer, read from last frame's owners before they are cleared
    this.hit = this.P.on ? this.pick(this.P.x, this.P.y) : -1;
    e.begin(t);
    if (this.morph) {
      if (drawMorph(e, this.morph, dt)) this.morph = null;
    } else {
      this.scene.draw(this, t, dt);
      e.stepRipples();
      this.finish();
    }
    e.render();
    if (!this.sleep && this.surface.cost > 12 && this.surface.fps > 30) this.surface.fps = 30;
  }

  /* idle for a while: the plate dims and slows down until someone touches it */
  setSleep(on) {
    this.sleep = on;
    this.surface.fps = on ? 20 : 60;
    if (this.still) { this.e.dim = this.dimTarget * (on ? 0.45 : 1); this.redrawSoon(); }
  }

  /* ── other visitors' cursors on this room ── */
  setPeer(id, nx, ny, label) {
    const e = this.e;
    const p = this.peers.get(id) || { x: 0, y: 0, label: '', seen: 0 };
    const x = nx * e.worldW, y = ny * e.worldH;
    if (p.seen && !this.still) { const sp = Math.hypot(x - p.x, y - p.y); if (sp > 0.6) e.drop(x, y, Math.min(0.8, sp * 0.1), 1); }
    p.x = x; p.y = y; p.label = label || p.label; p.seen = performance.now();
    this.peers.set(id, p);
  }
  dropPeer(id) { this.peers.delete(id); }
  clearPeers() { this.peers.clear(); }
  _peers() {
    const e = this.e, now = performance.now();
    for (const [id, p] of this.peers) {
      if (now - p.seen > 9000) { this.peers.delete(id); continue; }
      const col = Math.floor(p.x), row = Math.floor(p.y / e.aspect);
      const fade = 1 - clamp((now - p.seen - 6000) / 3000, 0, 1);
      e.text(col, row, '+', red(0.9), fade);
      if (p.label) e.text(col + 2, row, p.label, grey(0.6), 0.8 * fade);
    }
  }
}

/* A scene helper: write a string, clipped to the grid. */
export function label(e, col, row, str, color, alpha = 1) { e.text(Math.round(col), Math.round(row), str, color, alpha); }
export { gi };
