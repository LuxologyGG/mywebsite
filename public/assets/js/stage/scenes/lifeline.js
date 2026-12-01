/*
 * lifeline.js: the resume plate. Every line of the resume is one heartbeat on
 * a trace that runs across the screen, oldest on the left. The beat you are
 * on spikes in the accent colour; above it, that chapter's specimen pours out
 * of the last one. Drag the trace, scroll, or use the arrow keys.
 */

import { gi, grey, red } from '../../field/engine.js';
import { clamp, mix } from '../../field/sdf.js';
import { makeSpecimen, localPointer, stamp } from './specimen.js';
import { snapshot, makeMorph, drawMorph } from '../morph-core.js';

const gauss = (u, s) => Math.exp(-(u * u) / (2 * s * s));
/* one PQRST complex; u in beat widths, 0 at the R spike */
const pqrst = (u) => 0.16 * gauss(u + 2.3, 0.45) - 0.14 * gauss(u + 0.38, 0.11) + gauss(u, 0.1) - 0.3 * gauss(u - 0.36, 0.11) + 0.28 * gauss(u - 2.5, 0.6);

export function lifelineScene({ entries = [], active = 0, onPick } = {}) {
  let list = entries, A = active;
  let GAP = 22, scroll = 0, scrollT = 0, drag = 0, Y0 = 0, focusX = 0;
  let spec = null, morph = null, pendingFrom = null;
  let moved = 0, releasedAt = 0, wasDrag = false; // a drag must not also count as a click
  let S = null;
  let mx = 0, my = 0, mR = 10;
  const G = {};

  const layout = (st) => {
    const e = st.e, W = e.worldW, H = e.worldH;
    GAP = st.small ? 15 : 22;
    Y0 = st.small ? H * 0.5 : H * 0.7;
    focusX = st.small ? W * 0.5 : W * 0.5;
    mx = st.small ? W * 0.5 : W * 0.76; my = st.small ? H * 0.25 : H * 0.33; mR = st.small ? Math.min(W * 0.3, H * 0.13) : Math.min(W * 0.14, H * 0.22);
    if (spec) fitSpec();
    scrollT = A * GAP - focusX; scroll = scrollT;
    G.v = gi('│'); G.h = gi('─'); G.up = gi('╱'); G.dn = gi('╲'); G.dot = gi('·'); G.tri = gi('▲');
  };
  const fitSpec = () => { spec.scale = mR / spec.motif.bound(spec); spec.x = mx; spec.y = my; };
  const makeFor = (i) => { const en = list[i]; const s = makeSpecimen(en?.motif || 'spiral', en?.id || 'x'); spec = s; fitSpec(); };

  return {
    id: 'lifeline',
    lightR: 22,
    enter(st) { S = st; layout(st); makeFor(A); },
    resize(st) { layout(st); },
    setActive(i) {
      i = clamp(i, 0, list.length - 1);
      scrollT = i * GAP - focusX; // re-aim even when it is the same beat (after a drag that went nowhere)
      S?.invalidate?.();
      if (i === A && spec) return;
      pendingFrom = spec;
      A = i;
      makeFor(A);
    },
    get active() { return A; },
    nudge(dxWorld) { drag += dxWorld; moved += Math.abs(dxWorld); },
    release() {
      const pos = (scroll + drag + focusX) / GAP;
      scroll += drag; drag = 0;
      wasDrag = moved > 0.8; moved = 0; releasedAt = performance.now();
      // a plain click is click()'s to handle; just settle back on the current beat
      if (!wasDrag) { scrollT = A * GAP - focusX; S?.invalidate?.(); return; }
      const i = clamp(Math.round(pos), 0, list.length - 1);
      scrollT = i * GAP - focusX;
      onPick?.(i);
      S?.invalidate?.();
    },
    gap: () => GAP,
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const { cols, rows, aspect } = e;
      // eased per second, not per frame, so it settles as fast at 30fps as at 60
      scroll = st.still ? scrollT : mix(scroll, scrollT, 1 - Math.pow(0.91, Math.min(dt, 0.1) * 60));
      const off = scroll + drag;

      // the specimen: pour the last one into this one, then let it live
      if (pendingFrom && st.still) { pendingFrom = null; morph = null; } // motion off: just swap
      if (pendingFrom) {
        const box = { c0: Math.floor(mx - mR * 1.3), c1: Math.ceil(mx + mR * 1.3), r0: Math.floor((my - mR * 1.3) / aspect), r1: Math.ceil((my + mR * 1.3) / aspect) };
        e.begin(t); e.drawSpecimen(pendingFrom, pendingFrom.motif, {}); const from = snapshot(e, box);
        e.begin(t); spec.motif.tick(spec, 0.016, t, 0); e.drawSpecimen(spec, spec.motif, {}); const to = snapshot(e, box);
        e.begin(t);
        morph = makeMorph(from, to, { cx: mx, cy: my / aspect, aspect, seed: A * 97 + 3, dur: 0.7 });
        pendingFrom = null;
      }

      // the trace: each column spans the min and max of the curve inside it
      const amp = st.small ? 5.5 : 7.5;
      const yAt = (xw) => {
        let y = Y0;
        const i0 = Math.floor((xw + off) / GAP - 1), i1 = i0 + 2;
        for (let i = Math.max(0, i0); i <= Math.min(list.length - 1, i1); i++) {
          const bx = i * GAP - off;
          const a = i === A ? amp * 1.45 : amp * (list[i].cat === 'honors' ? 0.6 : 0.85);
          y -= a * pqrst((xw - bx) / 2.6);
        }
        return y;
      };
      // one glyph per column unless the line really climbs: flat is ─, a one-row
      // step is a slash, and only the spike itself is drawn as a vertical stroke
      const activeX = A * GAP - off;
      for (let c = 0; c < cols; c++) {
        let lo = Infinity, hi = -Infinity;
        for (let k = 0; k <= 6; k++) { const y = yAt(c + k / 6); if (y < lo) lo = y; if (y > hi) hi = y; }
        const rLo = Math.floor(lo / aspect), rHi = Math.floor(hi / aspect);
        const hot = Math.abs(c + 0.5 - activeX) < 7;
        const col = hot ? red(0.95) : grey(0.55), al = hot ? 1 : 0.7;
        if (rHi - rLo >= 2) {
          for (let r = rLo; r <= rHi; r++) if (r >= 0 && r < rows) e.put(r * cols + c, -1, 0, G.v, col, al, 1);
          continue;
        }
        const ya = Math.floor(yAt(c) / aspect), yb = Math.floor(yAt(c + 1) / aspect);
        const r = Math.floor(yAt(c + 0.5) / aspect);
        const g = ya === yb ? G.h : yb < ya ? G.up : G.dn;
        if (r >= 0 && r < rows) e.put(r * cols + c, -1, 0, g, col, al, 1);
      }

      // beat markers and the years under the line
      const base = Math.floor(Y0 / aspect);
      let lastYear = null;
      for (let i = 0; i < list.length; i++) {
        const bx = Math.round(i * GAP - off);
        if (bx < -6 || bx > cols + 6) { lastYear = list[i].year; continue; }
        if (bx >= 0 && bx < cols) e.put((base + 2) * cols + bx, -1, 0, i === A ? G.tri : G.dot, i === A ? red(1) : grey(0.6), i === A ? 1 : 0.6);
        if (list[i].year !== lastYear) {
          const y = String(list[i].year);
          e.text(bx - 2, base + 4, y, grey(0.7), 0.75);
          lastYear = list[i].year;
        }
      }

      // the specimen
      if (morph) {
        if (drawMorph(e, morph, dt)) morph = null;
      } else if (spec) {
        spec.cur = localPointer(spec, P);
        const near = P.on && Math.hypot(P.x - spec.x, P.y - spec.y) < mR * 1.2;
        spec.h = mix(spec.h || 0, near ? 1 : 0, 0.06);
        spec.motif.tick(spec, dt, t + spec.seed * 0.01, spec.h);
        spec.x = mx + Math.sin(t * 0.3) * 0.6; spec.y = my + Math.cos(t * 0.25) * 0.5;
        e.drawSpecimen(spec, spec.motif, { owner: 2 });
        if (spec.motif.stamps) spec.motif.stamps(spec, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => stamp(e, spec, str, lx, ly, tone, isRed, alpha));
      }
    },
    click(st) {
      if (wasDrag && performance.now() - releasedAt < 500) { wasDrag = false; return true; }
      const P = st.P;
      const base = Y0;
      if (Math.abs(P.y - base) > 12) return false;
      const i = Math.round((P.x + scroll + drag) / GAP);
      if (i < 0 || i >= list.length) return false;
      onPick?.(i);
      return true;
    },
    wheel(st, ev) {
      const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      if (Math.abs(d) < 4) return;
      const now = performance.now();
      if (now - (this._lw || 0) < 260) return;
      this._lw = now;
      onPick?.(clamp(A + (d > 0 ? 1 : -1), 0, list.length - 1));
    },
  };
}
