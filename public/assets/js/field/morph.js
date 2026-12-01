/*
 * morph.js: one specimen at a time, morphing into the next.
 *
 * When the stage changes specimen, the cells of the old one lift off as
 * particles, scramble through random glyphs in flight, and land on the cells
 * of the new one (matched by angle around the centre, so the shape seems to
 * pour from one into the other). Once they land, the new specimen comes alive.
 */

import { AsciiCanvas, gi, grey, RAMP } from './engine.js';
import { MOTIFS } from './motifs.js';
import { rng, seedFrom, mix, ease, clamp } from './sdf.js';
import { addSurface, reducedMotion } from './loop.js';

const SCRAMBLE = '.:-=+*#%@/\\|<>01';

export class MorphStage {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    this.engine = new AsciiCanvas(canvas, { cellW: opts.cellW || 8, cellH: opts.cellH || 10, transparent: true, grid: false, theme: opts.theme, webgl: true });
    this.spec = null;
    this.particles = null;
    this.morphT = 0;
    this.pointer = null;
    this.hover = 0;
    this.fit();
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect();
      this.pointer = { x: (e.clientX - b.left) / this.engine.cellW, y: ((e.clientY - b.top) / this.engine.cellH) * this.engine.aspect };
    });
    canvas.addEventListener('pointerleave', () => { this.pointer = null; });
    window.addEventListener('resize', () => { clearTimeout(this._rt); this._rt = setTimeout(() => { this.fit(); if (this.spec) this._place(this.spec); if (this.still) this.renderStill(); }, 150); });
    window.addEventListener('themechange', (e) => this.setTheme(e.detail));
    this.still = reducedMotion();
    this.surface = addSurface(canvas, (t, dt) => this.frame(t, dt), { fps: 50 });
  }

  fit() {
    const w = this.canvas.clientWidth || 480, h = this.canvas.clientHeight || 420;
    this.engine.resize(w, h);
  }

  setTheme(name) { this.engine.setTheme(name); if (this.still) this.renderStill(); }

  _place(s) {
    const e = this.engine;
    const R = s.motif.bound(s);
    s.scale = (Math.min(e.worldW, e.worldH) / (2 * R)) * (this.opts.zoom || 0.98);
    s.x = e.worldW / 2; s.y = e.worldH / 2;
  }

  _make(motifId, seed) {
    const motif = MOTIFS[motifId];
    const r = rng(seedFrom(seed || motifId));
    const s = { motifId, motif, seed: r.int(1, 9999), h: 0, rot: 0, flip: false, scale: 1 };
    motif.init(s, r);
    this._place(s);
    return s;
  }

  /* Draw the given specimen into the buffers and snapshot its cells. */
  _snapshot(s, t) {
    const e = this.engine;
    e.begin(t);
    s.motif.tick(s, 0.016, t, 0);
    e.drawSpecimen(s, s.motif, { owner: 0 });
    const out = [];
    const cx = e.cols / 2, cy = e.rows / 2;
    for (let i = 0; i < e.n; i++) {
      if (!e.tileA[i] && !e.glyphA[i]) continue;
      const r = (i / e.cols) | 0, c = i - r * e.cols;
      out.push({ c, r, a: Math.atan2((r - cy) * e.aspect, c - cx), d: Math.hypot(c - cx, (r - cy) * e.aspect), tileC: e.tileC[i], tileA: e.tileA[i], glyph: e.glyph[i], glyphC: e.glyphC[i], glyphA: e.glyphA[i] });
    }
    out.sort((p, q) => p.a - q.a || p.d - q.d);
    return out;
  }

  show(motifId, key) {
    if (this.spec && this.spec.motifId === motifId && this.key === key) return;
    this.key = key;
    const t = performance.now() / 1000;
    const next = this._make(motifId, key || motifId);
    if (!this.spec || this.still) { this.spec = next; this.particles = null; if (this.still) this.renderStill(); return; }
    const from = this.particles ? this._fromParticles() : this._snapshot(this.spec, t);
    const to = this._snapshot(next, t);
    const r = rng(seedFrom(`${motifId}${key}`));
    const n = Math.max(from.length, to.length);
    const ps = [];
    for (let k = 0; k < n; k++) {
      const a = from[Math.floor((k / n) * from.length)] || null;
      const b = to[Math.floor((k / n) * to.length)] || null;
      const src = a || { c: b.c + r.range(-20, 20), r: b.r + r.range(-12, 12), tileA: 0, glyphA: 0, tileC: b.tileC, glyph: b.glyph, glyphC: b.glyphC };
      const dst = b || { c: a.c + r.range(-30, 30), r: a.r + r.range(-20, 20), tileA: 0, glyphA: 0, tileC: a.tileC, glyph: -1, glyphC: a.glyphC, gone: true };
      ps.push({ x0: src.c, y0: src.r, x1: dst.c, y1: dst.r, delay: r() * 0.28 + (k / n) * 0.18, bend: r.range(-6, 6), src, dst });
    }
    this.particles = ps;
    this.morphT = 0;
    this.spec = next;
  }

  _fromParticles() {
    // re-target from wherever the flying particles currently are
    const out = [];
    for (const p of this.particles) {
      const k = this._prog(p);
      out.push({ c: Math.round(mix(p.x0, p.x1, k)), r: Math.round(mix(p.y0, p.y1, k)), a: 0, d: 0, tileC: p.dst.tileC, tileA: p.dst.tileA, glyph: p.dst.glyph, glyphC: p.dst.glyphC, glyphA: p.dst.glyphA });
    }
    return out;
  }

  _prog(p) { return ease.inOut(clamp((this.morphT - p.delay) / 0.85, 0, 1)); }

  frame(t, dt) {
    if (this.still) return;
    const e = this.engine;
    const s = this.spec;
    if (!s) return;
    this.hover = mix(this.hover, this.pointer ? 1 : 0, 0.08);
    s.h = this.hover;
    if (this.pointer) {
      const sc = 1 / s.scale;
      s.cur = { x: (this.pointer.x - s.x) * sc, y: (this.pointer.y - s.y) * sc };
      e.light.on = true; e.light.k = 1; e.light.x = this.pointer.x; e.light.y = this.pointer.y; e.light.r = 22;
    } else { s.cur = null; e.light.on = false; }

    if (this.particles) {
      this.morphT += dt;
      e.begin(t);
      let done = true;
      for (const p of this.particles) {
        const k = this._prog(p);
        if (k < 1) done = false;
        const bend = Math.sin(k * Math.PI) * p.bend;
        const x = mix(p.x0, p.x1, k) + bend * 0.4, y = mix(p.y0, p.y1, k) + bend * 0.25;
        const c = Math.round(x), r = Math.round(y);
        if (c < 0 || r < 0 || c >= e.cols || r >= e.rows) continue;
        const i = r * e.cols + c;
        const flying = k > 0.02 && k < 0.98;
        const src = k < 0.5 ? p.src : p.dst;
        const fade = p.dst.gone ? 1 - k : p.src.tileA === 0 && p.src.glyphA === 0 ? k : 1;
        if (flying) {
          const ch = SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
          e.put(i, src.tileA ? src.tileC : -1, (src.tileA / 7) * 0.5 * fade, gi(ch), grey(0.85), 0.9 * fade);
        } else {
          e.put(i, src.tileA ? src.tileC : -1, (src.tileA / 7) * fade, src.glyph >= 0 ? src.glyph : -1, src.glyphC, (src.glyphA / 7) * fade);
        }
      }
      e.render();
      if (done && this.morphT > 1.3) this.particles = null;
      return;
    }
    s.motif.tick(s, dt, t, s.h);
    e.begin(t);
    e.drawSpecimen(s, s.motif, { owner: 0 });
    if (s.motif.stamps) {
      s.motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => {
        const col = Math.floor(s.x + lx * s.scale), row = Math.floor((s.y + ly * s.scale) / e.aspect);
        e.text(col, row, str, isRed ? 22 : grey(tone), alpha);
      });
    }
    e.render();
  }

  renderStill() {
    const e = this.engine, s = this.spec;
    if (!s) return;
    s.motif.tick(s, 0.016, 4, 0);
    e.begin(4);
    e.drawSpecimen(s, s.motif, { owner: 0 });
    e.render();
  }
}

void RAMP;
