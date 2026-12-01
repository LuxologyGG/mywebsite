/*
 * field.js: the specimen field behind the whole site.
 *
 * A seeded handful of specimens (see topics.js) drift through a dark plate.
 * The cursor is a flashlight: it lights the specimens from where it is, throws
 * a pool of lit dust, magnifies the name like a lens, and leaves ripples when
 * it clicks. Click a specimen to read its story. Other visitors' cursors show
 * up as small reticles and disturb the water too.
 */

import { AsciiCanvas, M, grey, red, gi, RAMP } from './engine.js';
import { MOTIFS, footprint } from './motifs.js';
import { TOPICS, TOPIC_BY_MOTIF, figLabel } from '../content/topics.js';
import { rng, seedFrom, clamp, mix, smooth, hash2, noise2, TAU } from './sdf.js';
import { addSurface, reducedMotion } from './loop.js';

const SPEED = { drift: 0.9, swim: 2.1, flip: 1.7, still: 0.28 };

export class Field {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = opts;
    const small = window.innerWidth < 720;
    this.engine = new AsciiCanvas(canvas, {
      cellW: small ? 8 : 10, cellH: small ? 10 : 12, ripples: true, theme: opts.theme, webgl: true,
    });
    this.small = small;
    this.count = opts.count || (small ? 4 : window.innerWidth < 1100 ? 5 : 7);
    this.pointer = { x: 0, y: 0, on: false, down: false, inside: false };
    this.lightK = 0;
    this.hovered = -1;
    this.specs = [];
    this.peers = new Map();
    this.dimTarget = 1;
    this.nameLift = 0; // 0..1, scroll-driven dissolve of the name
    this.seed = opts.seed ?? Math.floor(Math.random() * 0xffff);
    this.nameLines = opts.name || null;
    this.keepOut = opts.keepOut || (() => []);
    this.onOpen = opts.onOpen || (() => {});
    this.onHover = opts.onHover || (() => {});
    this.t = 0;
    // decided before the first resize/populate, so a still plate gets drawn at once
    this.still = reducedMotion();
    this._bind();
    this.resize();
    this.populate(this.seed);
    this.surface = addSurface(canvas, (t, dt) => this.frame(t, dt), { fps: 60 });
  }

  /* ── setup ── */
  _bind() {
    const toWorld = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const x = (e.clientX - r.left) / this.engine.cellW;
      const y = ((e.clientY - r.top) / this.engine.cellH) * this.engine.aspect;
      return [x, y];
    };
    this._move = (e) => {
      if (e.pointerType === 'touch' && !this.pointer.down) return;
      const [x, y] = toWorld(e);
      const p = this.pointer;
      if (p.on) {
        const sp = Math.hypot(x - p.x, y - p.y);
        if (sp > 0.6) this.engine.drop(x, y, Math.min(0.9, sp * 0.12), 1);
      }
      p.x = x; p.y = y; p.on = true;
      this.opts.onPointer?.(e.clientX / window.innerWidth, e.clientY / window.innerHeight);
      if (this.still) this.renderStill();
    };
    this._leave = () => { this.pointer.on = false; this.hovered = -1; this.onHover(null); };
    this._down = (e) => { this.pointer.down = true; if (e.pointerType === 'touch') this._move(e); };
    this._up = () => { this.pointer.down = false; if (this.pointer.touch) this.pointer.on = false; };
    // Only a click on the bare plate reaches the field. Text, cards, dialogs and
    // controls sitting over it keep their clicks, even with a specimen behind.
    const onPlate = (t) => !t || t === document.body || t === document.documentElement || t.id === 'main' || !!t.closest?.('[data-plate]');
    this._click = (e) => {
      if (!onPlate(e.target)) return;
      if (this.hitTest && !this.hitTest(e)) return;
      const [x, y] = toWorld(e);
      const idx = this.pick(x, y);
      if (idx >= 0) {
        const s = this.specs[idx];
        s.kick = 1;
        this.engine.drop(s.x, s.y, 2.2, 2.5);
        this.onOpen(s.topic, e.clientX, e.clientY, s);
        return;
      }
      this.engine.drop(x, y, 3.2, 2.2);
      for (const s of this.specs) {
        const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy) || 1;
        if (d < 30) { const f = (1 - d / 30) * 3.5; s.vx += (dx / d) * f; s.vy += (dy / d) * f; }
      }
    };
    window.addEventListener('pointermove', this._move, { passive: true });
    window.addEventListener('pointerdown', this._down, { passive: true });
    window.addEventListener('pointerup', this._up, { passive: true });
    document.addEventListener('pointerleave', this._leave);
    window.addEventListener('click', this._click);
    window.addEventListener('blur', this._leave);
    this._resize = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this.resize(true), 120); };
    window.addEventListener('resize', this._resize);
  }

  resize(repopulate = false) {
    const w = this.canvas.parentElement?.clientWidth || window.innerWidth;
    const h = this.canvas.parentElement?.clientHeight || window.innerHeight;
    this.engine.resize(w, h);
    this._nameCov = null;
    if (this.nameLines) this._buildName();
    if (repopulate && this.specs.length) {
      // keep the same seed, re-place inside the new bounds
      for (const s of this.specs) { s.x = clamp(s.x, 4, this.engine.worldW - 4); s.y = clamp(s.y, 4, this.engine.worldH - 4); }
    }
    if (this.still) this.renderStill();
  }

  populate(seed) {
    this.seed = seed;
    const r = rng(seedFrom(String(seed)));
    const pool = TOPICS.map((t) => ({ t, w: t.weight }));
    const chosen = [];
    while (chosen.length < this.count && pool.length) {
      const total = pool.reduce((a, b) => a + b.w, 0);
      let k = r() * total, i = 0;
      while (k > pool[i].w) { k -= pool[i].w; i++; }
      chosen.push(pool[i].t);
      pool.splice(i, 1);
    }
    const W = this.engine.worldW, H = this.engine.worldH;
    const zones = this._zonesWorld();
    this.specs = [];
    for (const topic of chosen) {
      const motif = MOTIFS[topic.motif];
      if (!motif) continue;
      const s = { motifId: topic.motif, motif, topic, seed: r.int(1, 99999), h: 0, kick: 0 };
      s.scale = (this.small ? 0.58 : W < 120 ? 0.72 : 0.86) * r.range(0.88, 1.08);
      motif.init(s, r);
      const R = footprint(motif, s);
      let best = null, bestScore = -1e9;
      for (let tries = 0; tries < 40; tries++) {
        const x = r.range(R * 0.6, W - R * 0.6), y = r.range(R * 0.6, H - R * 0.6);
        let score = 0;
        for (const o of this.specs) { const d = Math.hypot(o.x - x, o.y - y) - (o.R + R) * 0.8; score += Math.min(0, d) * 3; }
        for (const z of zones) if (x > z.x0 - R * 0.4 && x < z.x1 + R * 0.4 && y > z.y0 - R * 0.4 && y < z.y1 + R * 0.4) score -= 30;
        score += r() * 2;
        if (score > bestScore) { bestScore = score; best = [x, y]; }
      }
      s.x = best[0]; s.y = best[1]; s.R = R;
      const a = r.range(0, TAU);
      s.heading = a; s.vx = Math.cos(a) * 0.5; s.vy = Math.sin(a) * 0.5;
      s.rot = 0; s.flip = false;
      s.wander = r.range(0, 1000);
      this.specs.push(s);
    }
    this.hovered = -1;
    this.opts.onPopulate?.(this.specs.map((s) => s.topic), seed);
    if (this.still) this.renderStill();
  }

  reroll(seed = Math.floor(Math.random() * 0xffff)) {
    this.engine.drop(this.engine.worldW / 2, this.engine.worldH / 2, 4, 4);
    this.populate(seed);
  }

  setTheme(name) { this.engine.setTheme(name); if (this.still) this.renderStill(); }
  setDim(v) { this.dimTarget = v; }
  setMotion(on) { this.still = !on; if (this.still) this.renderStill(); else this.surface.resume(); }
  setNameLift(v) { this.nameLift = v; }

  setPeer(id, nx, ny, label) {
    const e = this.engine;
    const p = this.peers.get(id) || { x: 0, y: 0, label: '', seen: 0 };
    const x = nx * e.worldW, y = ny * e.worldH;
    if (p.seen) { const sp = Math.hypot(x - p.x, y - p.y); if (sp > 0.6) e.drop(x, y, Math.min(0.8, sp * 0.1), 1); }
    p.x = x; p.y = y; p.label = label || p.label; p.seen = performance.now();
    this.peers.set(id, p);
  }
  dropPeer(id) { this.peers.delete(id); }

  _zonesWorld() {
    const e = this.engine;
    const rects = this.keepOut();
    if (this._nameRect && this.nameLift < 0.5) rects.push(this._nameRect);
    return rects.map((r) => ({ x0: r.left / e.cellW, x1: r.right / e.cellW, y0: (r.top / e.cellH) * e.aspect, y1: (r.bottom / e.cellH) * e.aspect }));
  }

  /* ── picking ── */
  pick(x, y) {
    const e = this.engine;
    const c = Math.floor(x), r = Math.floor(y / e.aspect);
    for (let rad = 0; rad <= 2; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          const cc = c + dc, rr = r + dr;
          if (cc < 0 || rr < 0 || cc >= e.cols || rr >= e.rows) continue;
          const o = e.owner[rr * e.cols + cc];
          if (o >= 0) return o;
        }
      }
    }
    return -1;
  }

  /* ── simulation ── */
  step(t, dt) {
    const e = this.engine;
    const W = e.worldW, H = e.worldH;
    const P = this.pointer;
    const zones = this._zonesWorld();
    for (let i = 0; i < this.specs.length; i++) {
      const s = this.specs[i];
      const m = s.motif;
      const steer = m.steer || 'drift';
      const hovered = i === this.hovered;
      s.h = mix(s.h, hovered ? 1 : 0, hovered ? 0.1 : 0.05);
      s.kick = Math.max(0, s.kick - dt * 1.5);
      // local cursor position for specimens that look at it
      if (P.on) {
        const dx = P.x - s.x, dy = P.y - s.y, sc = 1 / (s.scale || 1);
        const c = Math.cos(s.rot), sn = Math.sin(s.rot), f = s.flip ? -1 : 1;
        s.cur = { x: (dx * c + dy * sn) * sc * f, y: (-dx * sn + dy * c) * sc };
      } else s.cur = null;
      m.tick(s, dt, t + s.seed * 0.01, s.h);

      // wander
      const sp = SPEED[steer] * (1 - s.h * 0.85);
      s.heading += (noise2(s.wander + t * 0.12, 3.3) - 0.5) * dt * 1.6;
      let ax = Math.cos(s.heading) * sp, ay = Math.sin(s.heading) * sp;
      if (steer === 'still') { ax *= 0.6; ay *= 0.25; }
      // phototaxis: the algae swims toward the light
      if (m.phototaxis && P.on) {
        const dx = P.x - s.x, dy = P.y - s.y, d = Math.hypot(dx, dy);
        if (d > 6 && d < 70) {
          const want = Math.atan2(dy, dx);
          let dh = want - s.heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          s.heading += dh * dt * 1.6;
          ax = Math.cos(s.heading) * sp * 1.4; ay = Math.sin(s.heading) * sp * 1.4;
        }
      }
      // separation
      for (let j = 0; j < this.specs.length; j++) {
        if (j === i) continue;
        const o = this.specs[j];
        const dx = s.x - o.x, dy = s.y - o.y, d = Math.hypot(dx, dy) || 1;
        const min = (s.R + o.R) * 0.9;
        if (d < min) { const f = (1 - d / min) * 3.2; ax += (dx / d) * f; ay += (dy / d) * f; }
      }
      // keep-out zones (hero copy)
      for (const z of zones) {
        const cx = clamp(s.x, z.x0, z.x1), cy = clamp(s.y, z.y0, z.y1);
        const dx = s.x - cx, dy = s.y - cy, d = Math.hypot(dx, dy);
        const pad = s.R * 0.55;
        if (d < pad) { const f = (1 - d / pad) * 2; ax += (d ? dx / d : 0) * f; ay += (d ? dy / d : -1) * f; }
      }
      // soft walls: steer back when the body drifts past an edge
      const mx = s.R * 0.35, my = s.R * 0.35;
      if (s.x < mx) ax += (mx - s.x) * 0.18;
      if (s.x > W - mx) ax -= (s.x - (W - mx)) * 0.18;
      if (s.y < my) ay += (my - s.y) * 0.18;
      if (s.y > H - my) ay -= (s.y - (H - my)) * 0.18;
      if (s.x < mx || s.x > W - mx || s.y < my || s.y > H - my) s.heading = Math.atan2(ay, ax);
      // ripples nudge things
      const rp = e.rippleAt(s.x, s.y);
      s.vx = mix(s.vx, ax, 0.025) * (1 - Math.min(0.5, Math.abs(rp) * 0.02));
      s.vy = mix(s.vy, ay, 0.025);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (steer === 'swim') {
        const want = Math.atan2(s.vy, s.vx) - (m.forward || 0);
        let d = want - s.rot; d = Math.atan2(Math.sin(d), Math.cos(d));
        s.rot += d * Math.min(1, dt * 2.5);
      } else if (steer === 'flip') {
        if (s.vx < -0.15) s.flip = true; else if (s.vx > 0.15) s.flip = false;
        s.rot = 0;
      } else {
        s.rot = Math.sin(t * 0.21 + s.seed) * 0.05;
      }
      // a moving specimen leaves a faint wake
      if (steer !== 'still' && Math.random() < 0.18) {
        const back = s.R * 0.45;
        const hd = Math.atan2(s.vy, s.vx);
        e.drop(s.x - Math.cos(hd) * back, s.y - Math.sin(hd) * back, 0.25, 1);
      }
    }
  }

  /* ── the name, drawn in cells and magnified by the cursor ── */
  _buildName() {
    const e = this.engine;
    const lines = this.nameLines;
    if (!lines) return;
    const S = 3; // supersample per cell
    const cv = document.createElement('canvas');
    cv.width = e.cols * S; cv.height = e.rows * S;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const area = this.opts.nameArea ? this.opts.nameArea() : { left: 0.06, top: 0.42, width: 0.82 };
    const wantW = cv.width * area.width;
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    // measure at a reference size, then scale to the target width
    const fontFor = (px, italic) => `${italic ? 'italic ' : ''}400 ${px}px "Instrument Serif", Georgia, serif`;
    const measure = (px) => {
      let w = 0;
      for (const ln of lines) {
        let lw = 0;
        for (const part of ln) { g.font = fontFor(px, part.italic); lw += g.measureText(part.text).width; }
        w = Math.max(w, lw);
      }
      return w;
    };
    const ref = 100;
    let px = (ref * wantW) / measure(ref);
    const maxH = (cv.height * (area.maxHeight || 0.42)) / lines.length;
    px = Math.min(px, maxH * 1.15);
    let y = cv.height * area.top + px * 0.78;
    const x0 = cv.width * area.left;
    // thicken the hairlines so a high-contrast serif survives at cell resolution
    g.strokeStyle = '#fff';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(2, px * (this.small ? 0.05 : 0.042));
    for (const ln of lines) {
      let x = x0;
      for (const part of ln) {
        g.font = fontFor(px, part.italic);
        g.fillText(part.text, x, y);
        g.strokeText(part.text, x, y);
        x += g.measureText(part.text).width;
      }
      y += px * 0.86;
    }
    const data = g.getImageData(0, 0, cv.width, cv.height).data;
    const cov = new Float32Array(e.n);
    let minC = e.cols, maxC = 0, minR = e.rows, maxR = 0;
    for (let r = 0; r < e.rows; r++) {
      for (let c = 0; c < e.cols; c++) {
        let sum = 0;
        for (let yy = 0; yy < S; yy++) for (let xx = 0; xx < S; xx++) sum += data[((r * S + yy) * cv.width + (c * S + xx)) * 4 + 3];
        const v = sum / (S * S * 255);
        cov[r * e.cols + c] = v;
        if (v > 0.05) { minC = Math.min(minC, c); maxC = Math.max(maxC, c); minR = Math.min(minR, r); maxR = Math.max(maxR, r); }
      }
    }
    this._nameCov = cov;
    this._nameBox = { c0: minC, c1: maxC, r0: minR, r1: maxR };
    const rect = { left: minC * e.cellW, right: (maxC + 1) * e.cellW, top: minR * e.cellH, bottom: (maxR + 1) * e.cellH };
    this._nameRect = { left: rect.left + e.cellW * 2, right: rect.right - e.cellW * 2, top: rect.top + e.cellH, bottom: rect.bottom - e.cellH };
    this.opts.onNameBox?.(rect);
  }

  _drawName(t) {
    const e = this.engine;
    if (!this.nameLines) return;
    if (!this._nameCov) this._buildName();
    const cov = this._nameCov, box = this._nameBox;
    if (!cov || !box) return;
    const { cols, aspect } = e;
    const P = this.pointer;
    const lensR = 11;
    const lift = this.nameLift;
    const isLight = e.theme === 'light';
    const sampleCov = (fc, fr) => {
      const c = Math.floor(fc), r = Math.floor(fr);
      if (c < 0 || r < 0 || c >= cols || r >= e.rows) return 0;
      return cov[r * cols + c];
    };
    for (let r = Math.max(0, box.r0 - 6); r <= Math.min(e.rows - 1, box.r1 + 6); r++) {
      for (let c = Math.max(0, box.c0 - 6); c <= Math.min(cols - 1, box.c1 + 6); c++) {
        let fc = c + 0.5, fr = r + 0.5;
        // lens: magnify around the cursor
        if (P.on && this.lightK > 0.05) {
          const dx = fc - P.x, dy = fr * aspect - P.y;
          const d = Math.hypot(dx, dy);
          if (d < lensR) {
            const k = 0.58 + 0.42 * smooth(0, lensR, d);
            fc = P.x + dx * k;
            fr = (P.y + dy * k) / aspect;
          }
        }
        // scroll dissolve: cells drift up and thin out
        if (lift > 0) {
          const n = hash2(c, r);
          if (n < lift * 1.15) continue;
          fr += lift * (4 + n * 10);
        }
        const v = sampleCov(fc, fr);
        const i = r * cols + c;
        if (v < 0.12) {
          if (lift < 0.5 && (sampleCov(fc + 1, fr) > 0.3 || sampleCov(fc - 1, fr) > 0.3 || sampleCov(fc, fr + 1) > 0.3 || sampleCov(fc, fr - 1) > 0.3)) e.put(i, -1, 0, -1, 0, 0);
          continue;
        }
        // lighting from the coverage gradient
        const gx = sampleCov(fc + 1, fr) - sampleCov(fc - 1, fr);
        const gy = sampleCov(fc, fr + 1) - sampleCov(fc, fr - 1);
        let L = 0;
        if (P.on) {
          const lx = P.x - c, ly = P.y - r * aspect, ll = Math.hypot(lx, ly) || 1;
          L = (-gx * lx - gy * ly) / ll;
        } else L = (gx * 0.55 + gy * 0.83);
        const shimmer = (noise2(c * 0.16 + t * 0.3, r * 0.28 - t * 0.18) - 0.5) * 0.08;
        let tone = 0.88 + L * 0.14 * (isLight ? -1 : 1) + shimmer;
        tone = clamp(tone, 0.45, 1);
        if (v < 0.42) {
          // anti-aliased edge: glyph only
          const g = v > 0.3 ? ':' : v > 0.2 ? '·' : '.';
          e.put(i, -1, 0, gi(g), grey(tone), Math.min(1, v * 2));
        } else {
          // solid letter cell with a quiet engraved texture
          const h = hash2(c * 13, r * 7);
          const g = h > 0.82 ? ':' : h > 0.6 ? '·' : h > 0.45 ? '.' : ' ';
          e.put(i, grey(tone), Math.min(1, 0.55 + v * 0.45), g === ' ' ? -1 : gi(g), grey(tone - 0.42), 0.7);
        }
      }
    }
  }

  /* ── labels, peers ── */
  _stamp(s, str, lx, ly, tone, isRed, alpha = 1) {
    const e = this.engine;
    const f = s.flip ? -1 : 1, sc = s.scale || 1;
    const c = Math.cos(s.rot), sn = Math.sin(s.rot);
    const ux = lx * f * sc, uy = ly * sc;
    const wx = s.x + ux * c - uy * sn, wy = s.y + ux * sn + uy * c;
    let col = Math.floor(wx), row = Math.floor(wy / e.aspect);
    if (s.flip) col -= str.length - 1;
    e.text(col, row, str, isRed ? red(tone) : grey(tone), alpha * e.dim);
  }

  _labels() {
    const e = this.engine;
    for (let i = 0; i < this.specs.length; i++) {
      const s = this.specs[i];
      const hv = s.h;
      const R = s.R;
      const col = Math.floor(s.x - R * 0.72), row = Math.floor((s.y - R * 0.78) / e.aspect);
      const label = hv > 0.4 ? `${figLabel(s.topic)} · ${s.topic.specimen}` : figLabel(s.topic);
      e.text(Math.max(0, col), Math.max(0, row), label, hv > 0.4 ? grey(0.92) : grey(0.5), (0.55 + hv * 0.45) * e.dim);
      if (hv > 0.4) e.text(Math.max(0, col), Math.max(0, row) + 1, `${s.topic.title.toLowerCase()} · click to read`, grey(0.6), hv * 0.8);
    }
  }

  _peers(t) {
    const e = this.engine;
    const now = performance.now();
    for (const [id, p] of this.peers) {
      if (now - p.seen > 9000) { this.peers.delete(id); continue; }
      const col = Math.floor(p.x), row = Math.floor(p.y / e.aspect);
      const fade = 1 - clamp((now - p.seen - 6000) / 3000, 0, 1);
      e.text(col, row, '+', red(0.9), fade);
      if (p.label) e.text(col + 2, row, p.label, grey(0.6), 0.8 * fade);
    }
  }

  /* falling snow: stateless, each flake is a hash of its column */
  _snow(t) {
    const e = this.engine;
    const n = Math.floor(e.cols * 0.9);
    for (let k = 0; k < n; k++) {
      const c = Math.floor(hash2(k, 7) * e.cols);
      const speed = 2 + hash2(k, 3) * 5;
      const r = Math.floor(((t * speed + hash2(k, 11) * e.rows * 3) % (e.rows + 4)) - 2);
      const drift = Math.round(Math.sin(t * 0.6 + k) * 1.5);
      const cc = c + drift;
      if (r < 0 || r >= e.rows || cc < 0 || cc >= e.cols) continue;
      const i = r * e.cols + cc;
      if (e.tileA[i] || e.glyphA[i]) continue;
      e.put(i, -1, 0, gi(hash2(k, 5) > 0.7 ? '*' : '·'), grey(0.7), 0.35 + hash2(k, 9) * 0.5);
    }
  }

  /* ── frame ── */
  frame(t, dt) {
    if (this.still) return;
    this.t = t;
    const e = this.engine;
    e.dim = mix(e.dim, this.dimTarget, 0.08);
    this.lightK = mix(this.lightK, this.pointer.on ? 1 : 0, 0.06);
    e.light.on = this.lightK > 0.02;
    e.light.k = this.lightK;
    e.light.x = this.pointer.x; e.light.y = this.pointer.y;
    this.step(t, dt);
    e.stepRipples();
    this.draw(t);
    // adapt: if a frame costs too much, drop to 30fps
    if (this.surface.cost > 11 && this.surface.fps > 30) this.surface.fps = 30;
  }

  draw(t) {
    const e = this.engine;
    e.begin(t);
    // furthest first: bigger specimens behind smaller ones
    const order = this.specs.map((s, i) => i).sort((a, b) => this.specs[b].R - this.specs[a].R);
    for (const i of order) {
      const s = this.specs[i];
      e.drawSpecimen(s, s.motif, { owner: i, alpha: 1 });
      if (s.motif.stamps) s.motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => this._stamp(s, str, lx, ly, tone, isRed, alpha));
    }
    // hover (after drawing, owner[] is fresh)
    if (this.pointer.on) {
      const idx = this.pick(this.pointer.x, this.pointer.y);
      if (idx !== this.hovered) {
        this.hovered = idx;
        this.onHover(idx >= 0 ? this.specs[idx].topic : null);
        this.canvas.style.cursor = idx >= 0 ? 'pointer' : '';
      }
    }
    this._labels();
    if (this.opts.snow) this._snow(t);
    this._drawName(t);
    this._peers(t);
    e.ambient(t);
    e.render();
  }

  renderStill() {
    const e = this.engine;
    const t = 4.2;
    for (const s of this.specs) s.motif.tick(s, 0.016, t + s.seed * 0.01, s.h || 0);
    e.light.on = this.pointer.on; e.light.k = this.pointer.on ? 1 : 0;
    e.light.x = this.pointer.x; e.light.y = this.pointer.y;
    this.draw(t);
  }

  destroy() {
    this.surface.remove();
    window.removeEventListener('pointermove', this._move);
    window.removeEventListener('pointerdown', this._down);
    window.removeEventListener('pointerup', this._up);
    document.removeEventListener('pointerleave', this._leave);
    window.removeEventListener('click', this._click);
    window.removeEventListener('resize', this._resize);
  }
}
