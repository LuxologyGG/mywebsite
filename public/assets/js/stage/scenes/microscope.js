/*
 * microscope.js: the research plate. A round field of view with a steel ring,
 * a vernier scale along the stage, a few red cells drifting through, and the
 * slide you picked in the middle. Changing slides racks the focus out and back
 * in. The scroll wheel over the lens zooms.
 */

import { gi, grey, red } from '../../field/engine.js';
import { clamp, hash2, mix, rng } from '../../field/sdf.js';
import { makeSpecimen, localPointer, stamp } from './specimen.js';

export function microscopeScene({ motif = 'rbc', key = 'slide' } = {}) {
  let cx = 0, cy = 0, R = 10, zoom = 1, zoomT = 1;
  let focus = 0.2, focusT = 1, pending = null;
  let S = null;
  let s = makeSpecimen(motif, key);
  let cells = [];
  const G = {};

  const layout = (st) => {
    const e = st.e, W = e.worldW, H = e.worldH;
    if (st.small) { cx = W * 0.5; cy = H * 0.27; R = Math.min(W * 0.4, H * 0.19); }
    else { cx = W * 0.7; cy = H * 0.44; R = Math.min(W * 0.2, H * 0.33); }
    const r = rng(11);
    cells = Array.from({ length: 9 }, () => {
      const a = r.range(0, Math.PI * 2), d = r.range(0.2, 0.85) * R;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d, vx: r.range(-0.5, 0.5), vy: r.range(-0.4, 0.4), r: R * r.range(0.055, 0.075) };
    });
    G.ring = gi('○'); G.dot = gi('·'); G.bar = gi('|'); G.dash = gi('─'); G.period = gi('.');
  };
  const fit = () => {
    const B = s.motif.bound(s);
    s.scale = ((R * 0.56) / B) * zoom;
    s.x = cx; s.y = cy;
  };

  return {
    id: 'microscope',
    lightR: 20,
    enter(st) { S = st; layout(st); fit(); },
    resize(st) { layout(st); fit(); },
    /* rack focus out, swap the slide, rack back in */
    setSlide(m, k) {
      if (m === s.motifId && k === key) return;
      pending = { m, k };
      focusT = 0.08;
      S?.invalidate?.();
    },
    wheel(st, ev) {
      const P = st.P;
      if (Math.hypot(P.x - cx, P.y - cy) > R) return;
      zoomT = clamp(zoomT * (ev.deltaY > 0 ? 0.92 : 1.08), 0.6, 1.9);
      S?.invalidate?.();
    },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const { cols, rows, aspect } = e;
      if (st.still) {
        // motion off: no focus pull, the new slide is simply there
        if (pending) { s = makeSpecimen(pending.m, pending.k); key = pending.k; pending = null; }
        focus = focusT = 1; zoom = zoomT;
      } else {
        focus = mix(focus, focusT, focusT < focus ? 0.22 : 0.07);
        if (pending && focus < 0.2) { s = makeSpecimen(pending.m, pending.k); key = pending.k; pending = null; focusT = 1; }
        zoom = mix(zoom, zoomT, 0.12);
      }
      fit();

      // the fine-focus scale, standing beside the lens
      const sc = Math.round(cx + R + 4);
      if (sc < cols - 4) {
        const rTop = Math.ceil((cy - R) / aspect), rBot = Math.floor((cy + R) / aspect);
        const mark = Math.round(rTop + (rBot - rTop) * (1 - focus * zoom / 1.9));
        for (let r = rTop; r <= rBot; r++) {
          const big = (r - rTop) % 5 === 0;
          e.put(r * cols + sc, -1, 0, big ? G.dash : G.dot, grey(0.5), big ? 0.5 : 0.3);
          if (big) e.text(sc + 2, r, String(Math.round(((rBot - r) / (rBot - rTop)) * 100)).padStart(3, ' '), grey(0.5), 0.4);
        }
        e.text(sc - 1, mark, '>', red(0.95), 0.9);
      }

      // the red cells drifting through the field of view
      for (const b of cells) {
        b.x += b.vx * dt; b.y += b.vy * dt;
        const d = Math.hypot(b.x, b.y);
        if (d > R * 0.92) { b.vx -= (b.x / d) * dt * 0.8; b.vy -= (b.y / d) * dt * 0.8; }
      }

      // inside the lens: grain, cells, the specimen
      const c0 = Math.max(0, Math.floor(cx - R - 3)), c1 = Math.min(cols - 1, Math.ceil(cx + R + 3));
      const r0 = Math.max(0, Math.floor((cy - R - 3) / aspect)), r1 = Math.min(rows - 1, Math.ceil((cy + R + 3) / aspect));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const wx = c + 0.5 - cx, wy = (r + 0.5) * aspect - cy;
          const d = Math.hypot(wx, wy);
          const i = r * cols + c;
          if (d < R) {
            let hit = false;
            for (const b of cells) {
              const dd = Math.hypot(wx - b.x * (zoom * 0.7 + 0.3), wy - b.y * (zoom * 0.7 + 0.3)) / (b.r * zoom);
              if (dd < 1) { e.put(i, red(dd < 0.45 ? 0.32 : 0.6), dd < 0.45 ? 0.55 : 0.8, dd > 0.8 ? gi('o') : -1, red(0.8), 0.5); hit = true; break; }
            }
            if (!hit && hash2(c * 3, r * 7) > 0.93) e.put(i, -1, 0, G.period, grey(0.55), 0.35);
          } else if (d < R + 1.3) {
            const a = Math.atan2(wy, wx);
            e.put(i, grey(0.22), 0.95, Math.floor((a + Math.PI) * 9) % 3 === 0 ? G.ring : -1, grey(0.55), 0.6);
          } else if (d < R + 2.4 && d > R + 1.9) {
            e.put(i, -1, 0, G.dot, grey(0.5), 0.35);
          }
        }
      }
      s.cur = localPointer(s, P);
      const inLens = P.on && Math.hypot(P.x - cx, P.y - cy) < R;
      s.h = mix(s.h || 0, inLens ? 1 : 0, 0.06);
      s.motif.tick(s, dt, t + s.seed * 0.01, s.h);
      e.drawSpecimen(s, s.motif, { owner: 0 });
      if (s.motif.stamps) s.motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => {
        const d = Math.hypot(s.x + lx * s.scale - cx, s.y + ly * s.scale - cy);
        if (d < R - 2) stamp(e, s, str, lx, ly, tone, isRed, alpha);
      });

      // out of focus: cells inside the lens thin out and soften
      if (focus < 0.97) {
        const frame = Math.floor(t * 14);
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const wx = c + 0.5 - cx, wy = (r + 0.5) * aspect - cy;
            if (wx * wx + wy * wy >= R * R) continue;
            const i = r * cols + c;
            if (!e.tileA[i] && !e.glyphA[i]) continue;
            if (hash2(c + frame * 13, r - frame * 7) > focus) {
              e.tileA[i] = e.tileA[i] >> 1;
              if (e.glyphA[i]) { e.glyph[i] = G.dot; e.glyphA[i] = Math.max(1, e.glyphA[i] >> 1); }
            }
          }
        }
      }

      // stage coordinates under the pointer, in the corner of the lens
      if (inLens) {
        const sx = ((P.x - cx) / R) * 4.2, sy = ((P.y - cy) / R) * 4.2;
        const tag = `x ${sx >= 0 ? '+' : '-'}${Math.abs(sx).toFixed(2)}  y ${sy >= 0 ? '+' : '-'}${Math.abs(sy).toFixed(2)} mm  ${(40 * zoom).toFixed(0)}x`;
        e.text(Math.round(cx - tag.length / 2), Math.round((cy + R) / aspect) + 2, tag, grey(0.6), 0.75);
      }
    },
  };
}
