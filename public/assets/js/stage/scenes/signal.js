/*
 * signal.js: the now plate. A radar centred on Ann Arbor. Everyone on the site
 * right now is a blip (you are the one in the accent colour), and the sweep
 * makes each one glow as it passes. When music is playing, the radar's
 * horizon turns into an oscilloscope.
 */

import { gi, grey, red } from '../../field/engine.js';
import { clamp, hash2, mix, noise2 } from '../../field/sdf.js';

export function signalScene() {
  let cx = 0, cy = 0, R = 10, music = 0, musicT = 0;
  let blips = [], S = null;
  const G = {};

  const layout = (st) => {
    const e = st.e, W = e.worldW, H = e.worldH;
    if (st.small) { cx = W * 0.5; cy = H * 0.26; R = Math.min(W * 0.42, H * 0.2); }
    else { cx = W * 0.3; cy = H * 0.5; R = Math.min(W * 0.21, H * 0.36); }
    G.dot = gi('·'); G.colon = gi(':'); G.blip = gi('•'); G.you = gi('●'); G.v = gi('│'); G.h = gi('─'); G.up = gi('╱'); G.dn = gi('╲');
  };

  return {
    id: 'signal',
    lightR: 18,
    enter(st) { S = st; layout(st); },
    resize(st) { layout(st); },
    /* [{ bearing (radians, 0 = east), dist (0..1), label, you }] */
    setBlips(list) { blips = list.map((b) => ({ ...b, glow: 0 })); S?.invalidate?.(); },
    setMusic(on) { musicT = on ? 1 : 0; S?.invalidate?.(); },
    draw(st, t, dt) {
      const e = st.e;
      const { cols, rows, aspect } = e;
      music = st.still ? musicT : mix(music, musicT, 0.04);
      // ink on paper needs more weight than light on glass
      const L = e.isLight ? 1.8 : 1, A = (a) => Math.min(1, a * L);
      const sweep = (t * 0.9) % (Math.PI * 2);

      const c0 = Math.max(0, Math.floor(cx - R - 2)), c1 = Math.min(cols - 1, Math.ceil(cx + R + 2));
      const r0 = Math.max(0, Math.floor((cy - R - 2) / aspect)), r1 = Math.min(rows - 1, Math.ceil((cy + R + 2) / aspect));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const wx = c + 0.5 - cx, wy = (r + 0.5) * aspect - cy;
          const d = Math.hypot(wx, wy);
          if (d > R + 0.6) continue;
          const i = r * cols + c;
          const a = Math.atan2(wy, wx);
          let behind = sweep - a; behind = ((behind % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const trail = behind < 1.1 ? 1 - behind / 1.1 : 0;
          const ring = Math.abs(d - R) < 0.55 || Math.abs(d - R * 0.66) < 0.45 || Math.abs(d - R * 0.33) < 0.45;
          const axis = Math.abs(wx) < 0.5 || Math.abs(wy) < 0.6;
          // the afterglow is a sparse phosphor speckle, densest right behind the beam
          if (trail > 0.04 && hash2(c * 5 + Math.floor(t * 8), r * 3 - Math.floor(t * 5)) < 0.12 + trail * 0.5) {
            e.put(i, -1, 0, trail > 0.8 ? G.colon : G.dot, red(0.4 + trail * 0.6), A(0.15 + trail * 0.65));
          } else if (ring) {
            e.put(i, -1, 0, G.dot, grey(0.55), A(0.45));
          } else if (axis && hash2(c, r) > 0.35) {
            e.put(i, -1, 0, G.dot, grey(0.5), A(0.25));
          }
        }
      }
      // the beam itself
      for (let k = 0; k < R; k += 0.5) {
        const x = cx + Math.cos(sweep) * k, y = cy + Math.sin(sweep) * k;
        const c = Math.floor(x), r = Math.floor(y / aspect);
        if (c >= 0 && r >= 0 && c < cols && r < rows) e.put(r * cols + c, -1, 0, G.colon, red(1), 0.4 + 0.6 * (k / R));
      }
      // the centre: Ann Arbor
      e.text(Math.round(cx) - 4, Math.floor(cy / aspect) + 1, 'ann arbor', grey(0.7), A(0.7));
      e.put(Math.floor(cy / aspect) * cols + Math.floor(cx), -1, 0, gi('+'), grey(0.95), 1);

      // blips glow when the sweep passes them, then fade like phosphor
      for (const b of blips) {
        const a = b.bearing, d = clamp(b.dist, 0.06, 0.95) * R;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        let behind = sweep - Math.atan2(Math.sin(a), Math.cos(a)); behind = ((behind % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        if (behind < 0.15) b.glow = 1;
        b.glow = Math.max(b.you ? 0.55 : 0.3, b.glow - dt * 0.45);
        const c = Math.floor(x), r = Math.floor(y / aspect);
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        e.put(r * cols + c, b.you ? red(0.5) : -1, b.you ? 0.5 * b.glow : 0, b.you ? G.you : G.blip, b.you ? red(1) : grey(0.95), b.glow);
        if (b.label) e.text(c + 2, r, b.label, b.you ? red(0.9) : grey(0.75), A(0.5 + b.glow * 0.5));
      }

      // when music is playing, the radar's horizon turns into an oscilloscope
      if (music > 0.04) {
        const mid = Math.floor(cy / aspect);
        const span = Math.floor(R * 0.92);
        let prev = null;
        for (let c = Math.ceil(cx - span); c <= Math.floor(cx + span); c++) {
          const x = (c - (cx - span)) / (2 * span);
          const env = Math.sin(x * Math.PI);
          const y = (Math.sin(c * 0.37 + t * 7) * 0.6 + Math.sin(c * 0.13 - t * 2.7) * 0.5 + (noise2(c * 0.25, t * 3) - 0.5) * 1.3) * music * env * (R * 0.11);
          const r = mid + Math.round(y);
          let g = G.h;
          if (prev != null && prev !== r) g = r < prev ? G.up : G.dn;
          if (prev != null && Math.abs(prev - r) > 1) {
            for (let rr = Math.min(prev, r) + 1; rr < Math.max(prev, r); rr++) if (rr >= 0 && rr < rows && c >= 0 && c < cols) e.put(rr * cols + c, -1, 0, G.v, red(0.85), 0.55 * music);
          }
          if (r >= 0 && r < rows && c >= 0 && c < cols) e.put(r * cols + c, -1, 0, g, red(0.95), 0.9 * music);
          prev = r;
        }
      }
    },
  };
}
