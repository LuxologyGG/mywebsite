/*
 * specimen.js: the home plate. One subject, chosen at random from the 31 on
 * each visit, drawn large and alive. It knows where the light is, it reacts
 * when you hover, and it opens its story when you click it.
 */

import { MOTIFS } from '../../field/motifs.js';
import { grey, red } from '../../field/engine.js';
import { rng, seedFrom, mix } from '../../field/sdf.js';

/* Text stamped in the specimen's own frame (labels, readouts). */
export function stamp(e, s, str, lx, ly, tone, isRed, alpha = 1) {
  const f = s.flip ? -1 : 1, sc = s.scale || 1;
  const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0);
  const ux = lx * f * sc, uy = ly * sc;
  const wx = s.x + ux * c - uy * sn, wy = s.y + ux * sn + uy * c;
  let col = Math.floor(wx); const row = Math.floor(wy / e.aspect);
  if (s.flip) col -= str.length - 1;
  e.text(col, row, str, isRed ? red(tone) : grey(tone), alpha * e.dim);
}

/* Local pointer position for motifs that look at it (the eye, the lighthouse). */
export function localPointer(s, P) {
  if (!P.on) return null;
  const sc = 1 / (s.scale || 1), f = s.flip ? -1 : 1;
  const c = Math.cos(s.rot || 0), sn = Math.sin(s.rot || 0);
  const dx = P.x - s.x, dy = P.y - s.y;
  return { x: (dx * c + dy * sn) * sc * f, y: (-dx * sn + dy * c) * sc };
}

export function makeSpecimen(motifId, seedKey) {
  const motif = MOTIFS[motifId];
  const r = rng(seedFrom(seedKey || motifId));
  const s = { motifId, motif, seed: r.int(1, 99999), h: 0, kick: 0, rot: 0, flip: false, x: 0, y: 0, scale: 1, vx: 0, vy: 0 };
  motif.init(s, r);
  return s;
}

export function specimenScene(topic, { onOpen, onHover } = {}) {
  const s = makeSpecimen(topic.motif, `${topic.id}:${Math.random()}`);
  const motif = s.motif;
  let ax = 0, ay = 0, hovered = false, charge = 0;

  const place = (st) => {
    const e = st.e, W = e.worldW, H = e.worldH;
    const R = motif.bound(s);
    // desktop: big, right of centre, leaving the name its corner; phone: centred, upper half
    const target = st.small ? Math.min(W * 0.4, H * 0.2) : Math.min(W * 0.27, H * 0.4);
    s.scale = target / R;
    ax = st.small ? W * 0.5 : W * 0.63;
    ay = st.small ? H * 0.56 : H * 0.47;
  };

  return {
    id: 'specimen',
    topic,
    s,
    lightR: 30,
    enter(st) { place(st); s.x = ax; s.y = ay; },
    resize(st) { place(st); },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      const hov = st.hit === 0;
      if (hov !== hovered) { hovered = hov; st.setHot(hov); onHover?.(hov); }
      // press and hold to charge it up; letting go sends a ring out
      charge = P.down && hov ? Math.min(1, charge + dt * 0.8) : Math.max(0, charge - dt * 2);
      s.h = mix(s.h, Math.max(hov ? 1 : 0, charge), hov ? 0.1 : 0.05);
      s.cur = localPointer(s, P);
      motif.tick(s, dt, t + s.seed * 0.01, s.h);
      // a slow orbit around its anchor; swimmers lean toward the light
      let tx = ax + Math.sin(t * 0.13 + s.seed) * 2.4, ty = ay + Math.cos(t * 0.11 + s.seed) * 1.7;
      if (motif.phototaxis && P.on) { tx = mix(tx, P.x, 0.3); ty = mix(ty, P.y, 0.3); }
      s.vx = mix(s.vx, (tx - s.x) * 0.8, 0.04);
      s.vy = mix(s.vy, (ty - s.y) * 0.8, 0.04);
      s.x += s.vx * dt; s.y += s.vy * dt;
      const steer = motif.steer || 'drift';
      if (steer === 'swim') {
        if (Math.hypot(s.vx, s.vy) > 0.25) {
          const want = Math.atan2(s.vy, s.vx) - (motif.forward || 0);
          let d = want - s.rot; d = Math.atan2(Math.sin(d), Math.cos(d));
          s.rot += d * Math.min(1, dt * 2);
        }
      } else if (steer === 'flip') {
        if (s.vx < -0.3) s.flip = true; else if (s.vx > 0.3) s.flip = false;
        s.rot = 0;
      } else {
        s.rot = Math.sin(t * 0.21 + s.seed) * 0.04 + (charge ? Math.sin(t * 40) * 0.01 * charge : 0);
      }
      e.drawSpecimen(s, motif, { owner: 0 });
      if (motif.stamps) motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => stamp(e, s, str, lx, ly, tone, isRed, alpha));
    },
    press(st, ev, down) {
      if (!down && charge > 0.25) { st.e.drop(s.x, s.y, 4 + charge * 6, 3 + charge * 4); charge = 0; }
    },
    click(st, ev) {
      // test the tap itself: on touch the pointer is already gone by the time the click lands
      if (!(ev ? st.pick(...st.toWorld(ev.clientX, ev.clientY)) === 0 : hovered)) return false;
      s.kick = 1;
      st.e.drop(s.x, s.y, 2.4, 3);
      onOpen?.(topic);
      return true;
    },
  };
}
