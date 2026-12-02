/*
 * stage.js: the full-bleed ASCII field behind the home room (and the 404).
 *
 * One canvas, 7 x 11 cells of Departure Mono. A scene draws into it
 * every frame; the pointer is a soft light, and a click on the bare field is
 * an event in the world (a ring goes out). Moving the pointer never ripples
 * the field. Other rooms draw ASCII inside their own boxes (stage/cells.js),
 * so this canvas pauses whenever home is not on screen.
 */

import { AsciiCanvas, gi } from '../field/engine.js';
import { addSurface, reducedMotion } from '../field/loop.js';
import { mix } from '../field/sdf.js';

/* the same test mobile.css loads under, so the phone layout and phone cells always agree */
const isSmall = () => window.matchMedia('(max-width: 760px)').matches;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.small = isSmall();
    // Canvas 2D: the field is sparse (one subject and a little dust), so 2D draws it in a couple of
    // milliseconds without WebGL's context setup, shader compiles and GPU quirks
    this.e = new AsciiCanvas(canvas, { cellW: 7, cellH: 11, ripples: true, webgl: false, grid: false });
    this.P = { x: 0, y: 0, on: false, down: false, cx: 0, cy: 0, touch: false };
    this.scene = null;
    this.t = 0;
    this.lightK = 0;
    this.dimTarget = 1;
    this.hot = false;
    this.hit = -1;
    this.on = true;
    this.lastInput = 0;
    this.still = reducedMotion();
    this._bind();
    this.resize();
    this.surface = addSurface(canvas, (t, dt) => this.frame(t, dt), { fps: 60 });
    // with motion off nothing here runs on the clock: every redraw goes through redrawSoon()
    if (this.still) this.surface.pause();
    window.addEventListener('themechange', (ev) => { this.e.setTheme(ev.detail); this.redraw(); });
  }

  /* ── input ── */
  toWorld(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    return [(clientX - r.left) / this.e.cellW, ((clientY - r.top) / this.e.cellH) * this.e.aspect];
  }

  _bind() {
    const P = this.P;
    // only the bare field reaches the stage: text, panels and controls keep their own clicks
    const onPlate = (t) => !t || t === document.body || t === document.documentElement || t.id === 'room' || !!t.closest?.('[data-field]');
    this._move = (e) => {
      if (!this.on || (e.pointerType === 'touch' && !P.down)) return;
      const [x, y] = this.toWorld(e.clientX, e.clientY);
      P.x = x; P.y = y; P.on = true; P.cx = e.clientX; P.cy = e.clientY;
      P.touch = e.pointerType === 'touch';
      this.wake();
      this.scene?.pointer?.(this, e);
      if (this.still) this.redrawSoon();
    };
    this._leave = () => { P.on = false; this.setHot(false); if (this.still) this.redrawSoon(); };
    this._down = (e) => { if (!this.on) return; this.wake(); P.down = true; if (e.pointerType === 'touch') this._move(e); this.scene?.press?.(this, e, true); };
    this._up = (e) => { P.down = false; if (P.touch) P.on = false; if (this.on) this.scene?.press?.(this, e, false); };
    this._click = (e) => {
      // keyboard-activated clicks and clicks on controls belong to the control, never the field
      if (!this.on || e.detail === 0 || !onPlate(e.target) || e.target.closest?.('a, button, input, textarea, select, summary, label')) return;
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
    window.addEventListener('wheel', (e) => { if (this.on && onPlate(e.target)) this.scene?.wheel?.(this, e); }, { passive: true });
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

  /* someone is here: full frame rate until three quiet seconds have passed */
  wake() { this.lastInput = performance.now(); if (this.surface && this.surface.fps !== 60) this.surface.fps = 60; }

  setHot(v) {
    if (v === this.hot) return;
    this.hot = v;
    document.documentElement.classList.toggle('stage-hot', v);
  }

  /* ── scenes ── */
  setScene(scene) {
    const e = this.e;
    this.scene?.leave?.(this);
    this.scene = scene;
    this.setHot(false);
    this.dimTarget = scene.dim ?? 1;
    scene.enter?.(this);
    this.hit = -1;
    e.begin(this.t);
    scene.draw(this, this.t, 0.016);
    this.finish();
    e.render();
  }

  finish() { if (this.scene?.ambient !== false) this.e.ambient(this.t); }

  /* home on screen or not: off means no frames and no input at all */
  active(on) {
    this.on = on;
    if (on) { if (!this.still) this.surface.resume(); this.redraw(); } else { this.surface.pause(); this.P.on = false; this.setHot(false); }
  }

  setDim(v) { this.dimTarget = v; if (this.still) { this.e.dim = v; this.redrawSoon(); } }

  resize() {
    const e = this.e;
    this.small = isSmall();
    e.resize(window.innerWidth, window.innerHeight);
    this.scene?.resize?.(this);
    this.redraw();
  }

  /* one frame without the clock (reduced motion, theme switch, resize) */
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
  redrawSoon() {
    if (this._rq) return;
    this._rq = requestAnimationFrame(() => { this._rq = 0; this.redraw(); });
  }
  /* a scene changed state outside a frame: with motion off, nothing else would draw it */
  invalidate() { if (this.still) this.redrawSoon(); }

  frame(t, dt) {
    if (this.still || !this.scene || !this.on) return;
    this.t = t;
    // a field nobody is touching moves slowly: 30 fps looks the same and costs half
    if (this.surface.fps === 60 && performance.now() - this.lastInput > 3000) this.surface.fps = 30;
    const e = this.e;
    e.dim = mix(e.dim, this.dimTarget, 0.07);
    this.lightK = mix(this.lightK, this.P.on ? 1 : 0, 0.06);
    e.light.on = this.lightK > 0.02;
    e.light.k = this.lightK;
    e.light.x = this.P.x; e.light.y = this.P.y;
    e.light.r = this.scene.lightR || 26;
    // what is under the pointer, read from last frame's owners before they are cleared
    this.hit = this.P.on ? this.pick(this.P.x, this.P.y) : -1;
    e.begin(t);
    this.scene.draw(this, t, dt);
    e.stepRipples();
    this.finish();
    e.render();
  }
}

export { gi };
