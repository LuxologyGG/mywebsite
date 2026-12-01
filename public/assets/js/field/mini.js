/*
 * mini.js: a single specimen in a small transparent canvas. Used in story
 * cards, hover previews and the cabinet page. Hovering the canvas plays the
 * specimen's hover behaviour, the same as in the field.
 */

import { AsciiCanvas } from './engine.js';
import { MOTIFS } from './motifs.js';
import { rng, seedFrom, mix } from './sdf.js';
import { addSurface, reducedMotion } from './loop.js';

export class MiniSpecimen {
  constructor(canvas, motifId, opts = {}) {
    this.canvas = canvas;
    this.motif = MOTIFS[motifId];
    this.opts = opts;
    this.engine = new AsciiCanvas(canvas, {
      cellW: opts.cellW || 7, cellH: opts.cellH || 9, transparent: opts.transparent !== false,
      grid: false, theme: opts.theme || document.documentElement.dataset.theme || 'dark',
    });
    const r = rng(seedFrom(opts.seed || motifId));
    this.s = { motifId, motif: this.motif, seed: r.int(1, 9999), h: 0, rot: 0, flip: false, scale: 1 };
    this.motif.init(this.s, r);
    this.hover = 0;
    this.pointer = null;
    this.fit();
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect();
      this.pointer = { x: (e.clientX - b.left) / this.engine.cellW, y: ((e.clientY - b.top) / this.engine.cellH) * this.engine.aspect };
      this.hover = 1;
      if (this.still) this.render(4);
    });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; this.hover = 0; if (this.still) this.render(4); });
    // follow the page: the theme toggle re-inks it, "pause motion" freezes it
    this._onTheme = (e) => this.setTheme(e.detail);
    this._onMotion = (e) => this.setMotion(e.detail);
    window.addEventListener('themechange', this._onTheme);
    window.addEventListener('motionchange', this._onMotion);
    this.setMotion(!reducedMotion());
  }

  setMotion(on) {
    this.still = !on;
    if (this.still) { this.surface?.remove(); this.surface = null; this.render(4); }
    else if (!this.surface) this.surface = addSurface(this.canvas, (t) => this.render(t), { fps: this.opts.fps || 40 });
  }

  fit() {
    const w = this.canvas.clientWidth || this.opts.width || 220;
    const h = this.canvas.clientHeight || this.opts.height || 160;
    this.engine.resize(w, h);
    const R = this.motif.bound(this.s);
    const W = this.engine.worldW, H = this.engine.worldH;
    this.s.scale = Math.min(W, H) / (2 * R) * (this.opts.zoom || 1.05);
    this.s.x = W / 2; this.s.y = H / 2;
  }

  setTheme(name) { this.engine.setTheme(name); if (this.still) this.render(4); }

  render(t) {
    const e = this.engine, s = this.s;
    this.h = mix(this.h || 0, this.hover, 0.1);
    s.h = this.h;
    if (this.pointer) {
      const sc = 1 / s.scale;
      s.cur = { x: (this.pointer.x - s.x) * sc, y: (this.pointer.y - s.y) * sc };
      e.light.on = true; e.light.k = 1; e.light.x = this.pointer.x; e.light.y = this.pointer.y; e.light.r = 18;
    } else { s.cur = null; e.light.on = false; }
    const now = t || 0;
    const dt = this._last ? Math.min(0.05, now - this._last) : 0.016;
    this._last = now;
    this.motif.tick(s, dt, now + s.seed * 0.01, s.h);
    if (this.motif.steer === 'swim') s.rot = Math.sin(now * 0.4) * 0.25 - (this.motif.forward || 0) * 0;
    e.begin(now);
    e.drawSpecimen(s, this.motif, { owner: 0 });
    if (this.motif.stamps && this.opts.stamps !== false) {
      this.motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => {
        const col = Math.floor(s.x + lx * s.scale), row = Math.floor((s.y + ly * s.scale) / e.aspect);
        e.text(col, row, str, isRed ? 16 + 6 : Math.round(tone * 15), alpha);
      });
    }
    e.render();
  }

  destroy() {
    this.surface?.remove();
    this.surface = null;
    window.removeEventListener('themechange', this._onTheme);
    window.removeEventListener('motionchange', this._onMotion);
  }
}
