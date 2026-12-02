/*
 * home/field.js: the pet. One subject, picked at random for this visit, lives
 * loose on the field, and it is a little animal about it:
 *
 *  - it wanders, and it notices you: it turns and leans toward the pointer,
 *    comes over to sniff it if you hold still, and scoots off with a "!" if
 *    you rush at it
 *  - stroke it slowly and it gets worked up: sparks, a wiggle, a purr (sound on)
 *  - grab it and throw it: it hangs off your hand on a spring, flies off
 *    with your velocity, squashes against the edges of the screen and the
 *    field ripples where it lands
 *  - a plain click (no drag) starts its game (onPlay, with the click)
 *
 * A game takes the body over with setController(); null hands it back. The
 * physics run in CSS pixels; drawing converts to world units (cell widths).
 * The texture is anchored to the body, so it moves like an animal, not static.
 */

import { makeSpecimen, stamp, localPointer } from '../../stage/scenes/specimen.js';
import { clamp, mix, noise2 } from '../../field/sdf.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { reduced } from '../../core/util.js';

const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

/* A motif that can squash and stretch: it samples through an extra linear map
 * (set per frame on s.sq as the inverse matrix), and its bound grows to fit. */
function squashable(motif) {
  const w = Object.create(motif);
  w.bound = (s) => motif.bound(s) * (s.sqMax || 1);
  w.sample = (s, x, y, o) => {
    const q = s.sq;
    if (!q) { motif.sample(s, x, y, o); return; }
    motif.sample(s, q.a * x + q.b * y, q.c * x + q.d * y, o);
  };
  return w;
}

/* M = (scale f along unit axis (ux, uy), g across it) * M, in place on a 2x2 [a b c d] */
function axisMul(M, ux, uy, f, g) {
  const a0 = f * ux * ux + g * uy * uy, a1 = (f - g) * ux * uy, a3 = f * uy * uy + g * ux * ux;
  const n0 = a0 * M[0] + a1 * M[2], n1 = a0 * M[1] + a1 * M[3], n2 = a1 * M[0] + a3 * M[2], n3 = a1 * M[1] + a3 * M[3];
  M[0] = n0; M[1] = n1; M[2] = n2; M[3] = n3;
}

export function petScene(topic, hooks = {}) {
  const s = makeSpecimen(topic.motif, `${topic.id}:${Math.random()}`);
  const motif = s.motif;
  const drawn = squashable(motif);
  const steer = motif.steer || 'drift';
  const seed = Math.random() * 100;

  let st = null, dead = false, last = 0, clock = 0;
  let W = 1, H = 1, cw = 7, small = false, topY = 56, barH = 0;
  let rRoam = 100, rGame = 60;
  const body = { x: 0, y: 0, vx: 0, vy: 0, r: 100, rT: 100, rot: 0, spin: 0, h: 0, held: false };
  const sq = { k: 0, v: 0, rest: 0, ux: 0, uy: 1 }; // impact squash spring along (ux, uy)
  const ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, speed: 0, on: false, moved: 0, samples: [] };
  let ctrl = null;
  let mode = 'roam'; // roam | grab | fling
  let armed = null, justDragged = 0, hovered = false; // justDragged: when the last grab ended (ms)
  let near = 0, curious = 0, startle = 0, startleCD = 0, noticed = 0;
  let pet = 0, happy = 0, sparkT = 0, purrT = 0, wig = 0;

  const now = () => performance.now() / 1000;
  const toWorld = (x) => x / cw; // world units are cell widths on both axes

  function measure() {
    const e = st.e;
    cw = e.cellW;
    W = window.innerWidth; H = window.innerHeight;
    small = st.small;
    const cs = getComputedStyle(document.documentElement);
    topY = parseFloat(cs.getPropertyValue('--frame-h')) || 56;
    barH = small ? (document.querySelector('.bar-m')?.getBoundingClientRect().height || 60) : 0;
    rRoam = small ? Math.min(W * 0.23, H * 0.13) : Math.min(W * 0.12, H * 0.22);
    rGame = small ? Math.min(W * 0.17, H * 0.1) : Math.min(W * 0.075, H * 0.115);
  }

  /* where the pet may wander: clear of the frame, the line + links, the fig label */
  function roamBox() {
    const r = body.r;
    const t0 = small ? Math.max(topY + 20, H * 0.42) : topY + 18;
    const b0 = small ? barH + 140 : 150;
    return { x0: r + 10, x1: Math.max(r + 11, W - r - 10), y0: t0 + r, y1: Math.max(t0 + r + 1, H - b0 - r) };
  }
  /* the whole screen the body can bounce around in */
  function arena() { return { left: 0, right: W, top: topY, bottom: H - barH }; }

  /* ── effects any controller can use ── */
  function ripple(x, y, strength = 3, radius = 2.4) {
    if (reduced() || !st) return;
    st.e.drop(toWorld(clamp(x, cw * 1.5, W - cw * 1.5)), toWorld(clamp(y, cw * 1.5, H - cw * 1.5)), strength, radius);
  }
  /* hit something: (nx, ny) points from the surface into the body */
  function impact(nx, ny, speed, x, y, { quiet: q = false, big = false } = {}) {
    if (reduced()) return;
    const k = clamp(speed / 1100, 0, big ? 3.4 : 2.6);
    if (k < 0.08) return;
    sq.ux = nx; sq.uy = ny;
    sq.v += k * 2.6;
    if (q) return;
    ripple(x, y, clamp(speed / 650, 1, big ? 4 : 2.6), clamp(speed / 900, 1.4, big ? 3 : 2.2));
    fx.burst(x, y, { n: big ? 14 : 5, chars: big ? '*+·×' : '*+·', color: big ? 'accent' : 'ink', speed: 90 + speed * 0.06 });
    sfx.play('bounce', { pitch: 0.65 + Math.min(0.7, speed / 3200), gain: Math.min(1, 0.25 + speed / 1800) });
  }

  /* ── the pet's own behaviour ── */
  function bounceEdges(b, A, rest) {
    const r = b.r * 0.84;
    let hit = 0;
    if (b.x < A.left + r) { b.x = A.left + r; if (b.vx < 0) { hit = -b.vx; b.vx = -b.vx * rest; impact(1, 0, hit, A.left + 2, b.y); } }
    if (b.x > A.right - r) { b.x = A.right - r; if (b.vx > 0) { hit = b.vx; b.vx = -b.vx * rest; impact(-1, 0, hit, A.right - 2, b.y); } }
    if (b.y < A.top + r) { b.y = A.top + r; if (b.vy < 0) { hit = -b.vy; b.vy = -b.vy * rest; impact(0, 1, hit, b.x, A.top + 2); } }
    if (b.y > A.bottom - r) { b.y = A.bottom - r; if (b.vy > 0) { hit = b.vy; b.vy = -b.vy * rest; impact(0, -1, hit, b.x, A.bottom - 2); } }
    return hit;
  }

  /* round things in the way (the portrait): bounce off them, or steer round them */
  function obstacles(b, hard) {
    const list = hooks.obstacles?.() || [];
    for (const o of list) {
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy) || 1;
      const min = o.r + b.r * 0.8;
      if (d >= min) continue;
      const nx = dx / d, ny = dy / d;
      if (hard) {
        b.x = o.x + nx * min; b.y = o.y + ny * min;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          b.vx -= 1.8 * vn * nx; b.vy -= 1.8 * vn * ny;
          impact(nx, ny, -vn, o.x + nx * o.r, o.y + ny * o.r);
          hooks.onBonk?.(-vn, b);
        }
      } else {
        // soft: lean away, stronger the deeper it is
        const push = (min - d) * 3.2;
        b.vx += nx * push; b.vy += ny * push;
      }
    }
  }

  function roam(b, dt, t) {
    const box = roamBox();
    const red = reduced();
    // where it wants to be: a slow wander across the field
    let tx = box.x0 + (box.x1 - box.x0) * (0.5 + 0.62 * (noise2(seed, t * 0.045) - 0.5) * 2);
    let ty = box.y0 + (box.y1 - box.y0) * (0.5 + 0.62 * (noise2(seed + 40, t * 0.038) - 0.5) * 2);
    for (const o of hooks.obstacles?.() || []) {
      const dx = tx - o.x, dy = ty - o.y, d = Math.hypot(dx, dy) || 1, min = o.r + b.r * 1.05;
      if (d < min) { tx = o.x + (dx / d) * min; ty = o.y + (dy / d) * min; }
    }
    const dpx = ptr.x - b.x, dpy = ptr.y - b.y, dp = Math.hypot(dpx, dpy) || 1;
    const inRange = ptr.on && !ptr.touch && dp < b.r * 3.4;
    near = mix(near, ptr.on && dp < b.r * 1.9 ? 1 : 0, 1 - Math.exp(-dt * 4));
    // a still pointer close by is interesting: come over and sniff it
    const still = ptr.speed < 160 && clock - ptr.moved > 0.35;
    curious = mix(curious, inRange && still && dp > b.r * 1.05 ? 1 : 0, 1 - Math.exp(-dt * (curious > 0.5 ? 1.2 : 2.4)));
    if (curious > 0.05) {
      const k = clamp(curious, 0, 1);
      tx = mix(tx, ptr.x - (dpx / dp) * b.r * 1.25, k);
      ty = mix(ty, ptr.y - (dpy / dp) * b.r * 1.25, k);
    }
    if (curious > 0.6 && noticed <= 0) { noticed = 6; if (!red) fx.pop(b.x + b.r * 0.2, b.y - b.r * 0.95, '?', { color: 'ink', size: 22 }); }
    noticed -= dt;
    // rushing at it: it scoots off
    startleCD -= dt;
    const toward = (ptr.vx * -dpx + ptr.vy * -dpy) / dp;
    if (ptr.on && !ptr.touch && startleCD <= 0 && dp < b.r * 2.6 && toward > 1500 && ptr.speed > 1500) {
      startleCD = 1.4; startle = 1; curious = 0; noticed = 3;
      b.vx -= (dpx / dp) * 420; b.vy -= (dpy / dp) * 420;
      if (!red) fx.pop(b.x - b.r * 0.1, b.y - b.r * 1.0, '!', { color: 'accent', size: 22 });
      sfx.play('whoosh', { pitch: 1.5, gain: 0.5 });
    }
    startle = Math.max(0, startle - dt * 0.8);
    const vmax = (small ? 17 : 25) * (1 - 0.75 * near) + curious * 70 + startle * 220;
    let ax = clamp(tx, box.x0, box.x1) - b.x, ay = clamp(ty, box.y0, box.y1) - b.y;
    const al = Math.hypot(ax, ay) || 1;
    // outside its box (after a throw, after the game): head home briskly
    const outside = b.x < box.x0 - 4 || b.x > box.x1 + 4 || b.y < box.y0 - 4 || b.y > box.y1 + 4;
    const cap = outside ? 180 : vmax;
    ax = (ax / al) * Math.min(cap, al * 1.6) - b.vx; ay = (ay / al) * Math.min(cap, al * 1.6) - b.vy;
    const k = 1 - Math.exp(-dt * (1.2 + startle * 2.2 + (outside ? 1.5 : 0)));
    b.vx += ax * k; b.vy += ay * k;
    obstacles(b, false);
    if (red) {
      // reduced motion: it stays where it is (back inside its patch at once, after a game or a throw)
      b.vx = 0; b.vy = 0;
      b.x = clamp(b.x, box.x0, box.x1); b.y = clamp(b.y, box.y0, box.y1);
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (!outside) { b.x = clamp(b.x, box.x0 - 2, box.x1 + 2); b.y = clamp(b.y, box.y0 - 2, box.y1 + 2); }

    // petting: a slow stroke across it fills it up; it drains when you stop
    const over = (hovered || (ptr.on && dp < b.r * 0.72)) && !ptr.down;
    const stroke = over && ptr.speed > 30 && ptr.speed < 1300 && clock - ptr.moved < 0.12;
    if (stroke) pet = Math.min(2.4, pet + (ptr.speed * dt) / 300);
    pet = Math.max(0, pet - dt * (stroke ? 0.12 : 0.55));
    happy = mix(happy, pet > 0.7 ? 1 : 0, 1 - Math.exp(-dt * (pet > 0.7 ? 6 : 1.6)));
    if (happy > 0.5 && stroke) {
      sparkT -= dt; purrT -= dt;
      if (sparkT <= 0) {
        sparkT = 0.14 + Math.random() * 0.1;
        fx.burst(ptr.x, ptr.y - 8, { n: 2, chars: '+·✦*', color: Math.random() < 0.5 ? 'accent' : 'ink', speed: 80, grav: -190, size: Math.random() < 0.3 ? 22 : 11 });
      }
      if (purrT <= 0 && sfx.on) { purrT = 0.055; sfx.play('flap', { pitch: 0.16 + Math.random() * 0.03, gain: 0.55 }); }
      wig = Math.min(1, wig + dt * 3);
    }
    wig = Math.max(0, wig - dt * 0.9);
    hooks.onPet?.(happy, stroke);
  }

  function grab(b, dt) {
    // hang off the pointer on a spring; the grab point eases toward the middle
    armed.ox *= Math.exp(-dt * 2.5); armed.oy *= Math.exp(-dt * 2.5);
    const tx = ptr.x + armed.ox, ty = ptr.y + armed.oy;
    if (reduced()) { b.x = tx; b.y = ty; b.vx = 0; b.vy = 0; return; }
    for (let i = 0; i < 3; i++) {
      const h = dt / 3;
      b.vx += ((tx - b.x) * 420 - b.vx * 21) * h; b.vy += ((ty - b.y) * 420 - b.vy * 21) * h;
      b.x += b.vx * h; b.y += b.vy * h;
    }
    b.spin = 0;
    b.rot = mix(b.rot, clamp(b.vx / 1900, -0.45, 0.45), 1 - Math.exp(-dt * 10));
  }

  function fling(b, dt) {
    const drag = Math.exp(-dt * 0.85);
    b.vx *= drag; b.vy *= drag;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.rot += b.spin * dt; b.spin *= Math.exp(-dt * 0.9);
    bounceEdges(b, arena(), 0.8);
    obstacles(b, true);
    if (Math.hypot(b.vx, b.vy) < 45) { mode = 'roam'; startle = 0.4; }
  }

  function release(e, cancelled) {
    if (!armed) return;
    const wasGrab = mode === 'grab';
    armed = null;
    if (!wasGrab) return;
    justDragged = performance.now();
    body.held = false;
    hooks.onGrab?.(false);
    if (cancelled || reduced()) { mode = 'roam'; body.vx = 0; body.vy = 0; return; }
    let vx = ptr.vx, vy = ptr.vy;
    if (clock - ptr.moved > 0.08) { vx = 0; vy = 0; } // let go after holding still: it just drops
    const sp = Math.hypot(vx, vy), cap = 3400;
    if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
    body.vx = vx; body.vy = vy;
    body.spin = clamp(vx / 650, -14, 14);
    mode = Math.hypot(vx, vy) > 90 ? 'fling' : 'roam';
    if (mode === 'fling') sfx.play('whoosh', { pitch: 0.8 + Math.min(0.8, sp / 4000), gain: 0.7 });
  }

  /* is this event on the bare field (not a control, the portrait, a panel)? */
  const onField = (ev) => {
    const t = ev.target;
    return !!t?.closest?.('.h-room') && !t.closest('a, button, input, textarea, .h-face, .h-story, .h-now, .h-take, .gs-res, .gs-hud');
  };
  const onPet = (x, y) => {
    if (!st) return false;
    const [wx, wy] = st.toWorld(x, y);
    return st.pick(wx, wy, 1) === 0 || Math.hypot(x - body.x, y - body.y) < body.r * 0.55;
  };

  /* ── draw: one frame of the pet ── */
  function draw(stage, t, dtIn) {
    st = stage;
    const e = st.e, P = st.P;
    const tn = now();
    const dt = Math.min(0.05, last ? Math.max(0, tn - last) : dtIn || 0.016);
    last = tn;
    clock += dt;
    if (dead) { place(); return; }

    // pointer: speed fades when it stops sending moves
    ptr.on = P.on; ptr.touch = P.touch; ptr.down = P.down;
    if (clock - ptr.moved > 0.1) { ptr.vx *= Math.exp(-dt * 12); ptr.vy *= Math.exp(-dt * 12); ptr.speed = Math.hypot(ptr.vx, ptr.vy); }

    const hov = !ctrl && st.hit === 0;
    if (hov !== hovered) { hovered = hov; st.setHot(hov && mode !== 'grab'); hooks.onHover?.(hov); }

    // hold still on it for a beat and it is picked up
    if (armed && mode !== 'grab' && !ctrl && clock - armed.t > 0.3) startGrab();

    // while things keep hitting things (a game, a throw), the ripples settle a little faster, so
    // the field never fills with rings (every lit cell is a glyph to draw)
    if ((ctrl || mode === 'fling') && e.wA) {
      const a = e.wA, w2 = e.wB, k = Math.pow(0.978, dt * 60);
      for (let i = 0; i < a.length; i++) { a[i] *= k; w2[i] *= k; }
    }

    const b = body;
    if (ctrl) ctrl.step(b, dt, clock, st);
    else if (mode === 'grab') grab(b, dt);
    else if (mode === 'fling') fling(b, dt);
    else roam(b, dt, t);

    // size eases to what the moment wants (held: a touch bigger; game: smaller)
    b.r = mix(b.r, b.rT * (mode === 'grab' && !ctrl ? 1.06 : 1), 1 - Math.exp(-dt * 7));

    // the impact spring (squash) and the stretch of flight
    if (!reduced()) {
      for (let i = 0; i < 2; i++) {
        const h = dt / 2;
        sq.v += (-(sq.k - sq.rest) * 430 - sq.v * 12.5) * h;
        sq.k += sq.v * h;
      }
      sq.k = clamp(sq.k, -0.32, 0.52);
    } else { sq.k = 0; sq.v = 0; }
    const sp = Math.hypot(b.vx, b.vy);
    const stretch = mode === 'roam' && !ctrl ? 0 : clamp((sp - 380) / 5200, 0, 0.2);
    const wiggle = reduced() ? 0 : wig * Math.sin(clock * 21) * 0.09;

    // facing: where it is going, or the pointer when it is paying attention
    if (ctrl || mode !== 'roam') {
      if (steer === 'flip' && Math.abs(b.vx) > 40) s.flip = b.vx < 0;
      s.rot = b.rot;
    } else {
      const look = (near > 0.4 || curious > 0.4) && ptr.on ? ptr.x - b.x : b.vx;
      if (Math.abs(look) > 3) s.flip = look < 0;
      let want = 0;
      if (steer === 'swim' && Math.hypot(b.vx, b.vy) > 8) want = Math.atan2(b.vy, b.vx) - (motif.forward || 0);
      else if (steer !== 'still') want = clamp(b.vy * 0.0026, -0.12, 0.12) + (ptr.on ? clamp((ptr.x - b.x) / b.r, -1, 1) * 0.07 * Math.max(near, curious) : 0);
      b.rot = wrap(b.rot);
      const d = wrap(want - b.rot);
      b.rot += d * (1 - Math.exp(-dt * 3));
      s.rot = b.rot + wiggle * 0.6;
    }
    shape(b, stretch, wiggle);

    // how worked up it is (motifs animate faster with it). In a game it stays under the 0.4 where
    // some of them break into pieces on hover (the voxel block would burst over and over)
    b.h = mix(b.h, ctrl ? 0.34 : Math.max(hovered ? 1 : near * 0.5, happy, mode !== 'roam' ? 1 : 0), 1 - Math.exp(-dt * 5));
    s.h = b.h;
    place();
    s.cur = localPointer(s, P);
    motif.tick(s, dt, t + s.seed * 0.01, s.h);
    e.drawSpecimen(s, drawn, { owner: 0, anchored: true });
    if (motif.stamps) motif.stamps(s, (str, lx, ly, tone = 0.8, isRed = false, alpha = 1) => stamp(e, s, str, lx, ly, tone, isRed, alpha));

    const busy = ctrl || mode !== 'roam' || happy > 0.05 || wig > 0 || Math.abs(sq.k) > 0.005 || Math.abs(b.r - b.rT) > 0.5;
    if (busy) st.wake();
    hooks.onMove?.(b.x, b.y, b.r);
  }

  function place() {
    s.x = toWorld(body.x); s.y = toWorld(body.y);
    s.scale = toWorld(body.r) / motif.bound(s);
  }

  /* the squash/stretch matrix, in the specimen's own (rotated, flipped) frame (no allocations) */
  const M = new Float64Array(4), SQ = { a: 1, b: 0, c: 0, d: 1 };
  function shape(b, stretch, wiggle) {
    const rot = s.rot || 0, f = s.flip ? -1 : 1;
    const c = Math.cos(rot), sn = Math.sin(rot);
    M[0] = 1; M[1] = 0; M[2] = 0; M[3] = 1;
    let grow = 1, any = false;
    if (Math.abs(sq.k) > 0.004) {
      const a = 1 - sq.k, g = 1 + sq.k * 0.6;
      axisMul(M, (sq.ux * c + sq.uy * sn) * f, -sq.ux * sn + sq.uy * c, 1 / a, 1 / g);
      grow = Math.max(grow, a, g); any = true;
    }
    if (stretch > 0.004) {
      const sp = Math.hypot(b.vx, b.vy) || 1, wx = b.vx / sp, wy = b.vy / sp;
      const a = 1 + stretch, g = 1 - stretch * 0.45;
      axisMul(M, (wx * c + wy * sn) * f, -wx * sn + wy * c, 1 / a, 1 / g);
      grow *= Math.max(a, g); any = true;
    }
    if (Math.abs(wiggle) > 0.002) {
      const a = 1 + wiggle, g = 1 - wiggle * 0.8;
      axisMul(M, 0, 1, 1 / a, 1 / g);
      grow *= Math.max(a, g); any = true;
    }
    if (!any) { s.sq = null; s.sqMax = 1; return; }
    SQ.a = M[0]; SQ.b = M[1]; SQ.c = M[2]; SQ.d = M[3];
    s.sq = SQ;
    s.sqMax = grow;
  }

  function startGrab() {
    if (!armed) return;
    mode = 'grab';
    body.held = true;
    curious = 0; pet = 0;
    st?.setHot(false);
    hooks.onGrab?.(true);
    sfx.play('pop', { pitch: 1.3, gain: 0.6 });
  }

  const scene = {
    id: 'pet',
    topic,
    s,
    body,
    lightR: 30,
    get mode() { return ctrl ? 'game' : mode; },
    get rRoam() { return rRoam; },
    get rGame() { return rGame; },
    get small() { return small; },
    arena,
    impact,
    ripple,
    squash(rest) { sq.rest = rest; },
    /* a game takes over the body (null gives it back) */
    setController(c) {
      ctrl = c;
      armed = null;
      if (mode === 'grab') { body.held = false; hooks.onGrab?.(false); }
      mode = 'roam';
      sq.rest = 0;
      body.rT = c ? rGame : rRoam;
      if (!c) { body.spin = 0; startle = 0.3; }
      st?.setHot(false);
      st?.wake();
    },
    kill() { dead = true; ctrl = null; },

    enter(stage) {
      st = stage;
      measure();
      body.r = body.rT = rRoam;
      const box = roamBox();
      body.x = mix(box.x0, box.x1, 0.42); body.y = mix(box.y0, box.y1, 0.45);
      last = 0;
      place();
    },
    resize(stage) {
      st = stage;
      measure();
      body.rT = ctrl ? rGame : rRoam;
      const A = arena();
      body.x = clamp(body.x, body.r * 0.8, Math.max(body.r, A.right - body.r * 0.8));
      body.y = clamp(body.y, A.top + body.r * 0.8, Math.max(A.top + body.r, A.bottom - body.r * 0.8));
    },
    draw,
    pointer(stage, e) {
      if (dead) return;
      const tn = now();
      const smp = ptr.samples;
      smp.push(e.clientX, e.clientY, tn);
      while (smp.length > 3 && tn - smp[2] > 0.09) smp.splice(0, 3);
      const n = smp.length;
      if (n >= 6) {
        const dtv = Math.max(0.008, smp[n - 1] - smp[2]);
        ptr.vx = (smp[n - 3] - smp[0]) / dtv; ptr.vy = (smp[n - 2] - smp[1]) / dtv;
        ptr.speed = Math.hypot(ptr.vx, ptr.vy);
      }
      if (Math.abs(e.clientX - ptr.x) + Math.abs(e.clientY - ptr.y) > 0.5) ptr.moved = clock;
      ptr.x = e.clientX; ptr.y = e.clientY;
      if (armed && mode !== 'grab' && !ctrl && Math.hypot(e.clientX - armed.x0, e.clientY - armed.y0) > 6) startGrab();
      if (!ctrl && mode === 'roam' && stage.hit !== 0) hooks.onHoverPoint?.(e.clientX, e.clientY);
      if (reduced() && mode === 'grab') stage.redrawSoon();
    },
    press(stage, e, down) {
      if (dead) return;
      if (ctrl) { ctrl.press?.(stage, e, down, onField(e)); return; }
      if (down) {
        if (e.button || !onField(e)) return;
        ptr.x = e.clientX; ptr.y = e.clientY; ptr.samples.length = 0; ptr.vx = 0; ptr.vy = 0; ptr.speed = 0;
        ptr.samples.push(e.clientX, e.clientY, now());
        if (!onPet(e.clientX, e.clientY)) return;
        armed = { x0: e.clientX, y0: e.clientY, t: clock, ox: body.x - e.clientX, oy: body.y - e.clientY, id: e.pointerId };
        if (mode === 'fling') { body.vx *= 0.2; body.vy *= 0.2; }
      } else {
        if (armed && e.pointerId !== armed.id) return;
        release(e, e.type === 'pointercancel');
      }
    },
    click(stage, e) {
      if (dead) return false;
      if (e.target?.closest?.('.h-face')) return true;
      if (performance.now() - justDragged < 350) { justDragged = 0; return true; }
      if (ctrl) return true; // the game reads its own taps on pointerdown
      if (onPet(e.clientX, e.clientY)) {
        sq.ux = 0; sq.uy = 1; sq.v += reduced() ? 0 : 2.2;
        hooks.onPlay?.(e);
        return true;
      }
      if (hooks.onTap?.(e.clientX, e.clientY, e)) return true;
      // an event in the world: it flinches away from the click, the stage sends the ring
      const dx = body.x - e.clientX, dy = body.y - e.clientY, d = Math.hypot(dx, dy) || 1;
      const reach = body.r * 4.2;
      if (d < reach && mode === 'roam') {
        const push = (1 - d / reach) * 210;
        body.vx += (dx / d) * push; body.vy += (dy / d) * push;
        startle = Math.min(1, startle + 0.8 * (1 - d / reach));
        curious = 0;
      }
      return false;
    },
  };
  // a pointer that leaves the window mid-drag still lets go
  scene.cancel = () => { if (armed) release(null, true); };
  return scene;
}
