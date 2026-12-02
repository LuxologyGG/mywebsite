/*
 * home/field.js: the home room's field. One subject, picked at random for
 * this visit, wanders the whole screen on its own. It slows and turns to look
 * when your pointer comes near, and a click on the empty field startles it
 * away while a ring goes out from where you clicked. Its texture is anchored
 * to its body, so it moves like an animal, not like static.
 */

import { makeSpecimen, stamp, localPointer } from '../../stage/scenes/specimen.js';
import { clamp, mix, noise2 } from '../../field/sdf.js';

export function roamerScene(topic, { onOpen, onHover, onMove } = {}) {
  const s = makeSpecimen(topic.motif, `${topic.id}:${Math.random()}`);
  const motif = s.motif;
  const seed = Math.random() * 100;
  let W = 1, H = 1, R = 1, hovered = false, near = 0, frames = 0;
  let box = { x0: 0, x1: 1, y0: 0, y1: 1 };
  let vx = 0, vy = 0, startle = 0;

  const place = (st) => {
    const e = st.e;
    W = e.worldW; H = e.worldH;
    const px = 1 / e.cellW; // CSS px -> world units (world y is cells * aspect = px / cellW too)
    R = st.small ? Math.min(W * 0.3, H * 0.15) : Math.min(W * 0.15, H * 0.26);
    s.scale = R / motif.bound(s);
    // keep clear of the frame, and of the line + links at the bottom (the big name may be crossed)
    const top = (st.small ? 0.42 * window.innerHeight : 72) * px;
    const bottom = (st.small ? 150 + 64 : 150) * px;
    box = { x0: R + 2, x1: Math.max(R + 3, W - R - 2), y0: top + R, y1: Math.max(top + R + 1, H - bottom - R) };
    s.x = clamp(s.x || (box.x0 + box.x1) * 0.6, box.x0, box.x1);
    s.y = clamp(s.y || (box.y0 + box.y1) * 0.5, box.y0, box.y1);
  };

  return {
    id: 'roamer',
    topic,
    s,
    lightR: 30,
    enter(st) { place(st); },
    resize(st) { place(st); },
    draw(st, t, dt) {
      const e = st.e, P = st.P;
      dt = Math.min(dt, 0.05);
      frames++;
      // where it wants to be: a slow wander across the whole field
      const tx = box.x0 + (box.x1 - box.x0) * (0.5 + 0.62 * (noise2(seed, t * 0.045) - 0.5) * 2);
      const ty = box.y0 + (box.y1 - box.y0) * (0.5 + 0.62 * (noise2(seed + 40, t * 0.038) - 0.5) * 2);
      const hov = st.hit === 0;
      if (hov !== hovered) { hovered = hov; st.setHot(hov); onHover?.(hov); }
      const dp = P.on ? Math.hypot(P.x - s.x, P.y - s.y) : 1e9;
      near = mix(near, dp < R * 1.6 ? 1 : 0, 0.08);
      const vmax = (st.small ? 2.4 : 3.6) * (1 - 0.8 * near) + startle * 26;
      let ax = clamp(tx, box.x0, box.x1) - s.x, ay = clamp(ty, box.y0, box.y1) - s.y;
      const al = Math.hypot(ax, ay) || 1;
      ax = (ax / al) * vmax - vx; ay = (ay / al) * vmax - vy;
      const k = 1 - Math.exp(-dt * (1.2 + startle * 3));
      vx += ax * k; vy += ay * k;
      s.x = clamp(s.x + vx * dt, box.x0, box.x1);
      s.y = clamp(s.y + vy * dt, box.y0, box.y1);
      startle = Math.max(0, startle - dt * 0.9);
      // face where it is going, or the pointer when it is looking at you
      const look = near > 0.5 && P.on ? P.x - s.x : vx;
      if (Math.abs(look) > 0.4) s.flip = look < 0;
      s.rot = mix(s.rot || 0, clamp(vy * 0.018, -0.12, 0.12), 0.05);
      s.cur = localPointer(s, P);
      s.h = mix(s.h || 0, hov ? 1 : near * 0.5, 0.08);
      motif.tick(s, dt, t + s.seed * 0.01, s.h);
      e.drawSpecimen(s, motif, { owner: 0, anchored: true });
      if (motif.stamps) motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => stamp(e, s, str, lx, ly, tone, isRed, alpha));
      // tell the page where it is (for the little name tag that rides with it), every other frame
      if (onMove && frames % 2 === 0) onMove((s.x + R * 0.72) * e.cellW, ((s.y - R * 0.9) / e.aspect) * e.cellH);
    },
    click(st, ev) {
      const [x, y] = st.toWorld(ev.clientX, ev.clientY);
      if (st.pick(x, y) === 0) { s.kick = 1; onOpen?.(topic); return true; }
      // an event in the world: it flinches away from the click, the stage sends the ring
      const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy) || 1;
      const reach = R * 4.2;
      if (d < reach) {
        const push = (1 - d / reach) * 30;
        vx += (dx / d) * push; vy += (dy / d) * push;
        startle = Math.min(1, startle + 0.8 * (1 - d / reach));
      }
      return false;
    },
  };
}
