/*
 * toss.js: pin toss, the guestbook map's game.
 *
 * A click or tap anywhere on the map that is not a pin starts it at once (no
 * start card, no countdown): the map dives to a target (Ann Arbor, or the
 * newest note's pin) and a crosshair sways over it in a slow figure eight
 * that quickens with every pin. Tap, click or press Space to throw (Space
 * works wherever the focus is, bar a field or another control): the pin arcs
 * over its shadow, sticks with a wobble, the land ripples, and the miss is
 * measured on the ground (the map's projection backwards, then haversine). A
 * pin scores 1000 less a quarter of the km it missed by; under 100 km is a
 * bullseye. Five pins a round, through play/shell.js like every game here.
 *
 * After five pins the shell shows the result; a tap goes again, or it fades
 * back by itself. The game borrows the map (map.setOverlay): while it plays the
 * guestbook pins step aside and the map runs at display rate; Esc, the x or the
 * result fading out hands it back, view, pins and all, exactly as it was.
 */

import { h, reduced, fine } from '../../core/util.js';
import { gameShell } from '../../play/shell.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { gi, grey, red } from '../../field/engine.js';
import { project } from '../../field/map.js';
import { unproject } from '../guestbook/map.js';

const PINS = 5;
const SWAY_KM = 1500;  // how far east and west of the target the crosshair swings
const GROW = 1.22;     // every pin, the crosshair crosses the target this much faster
const FLY = 0.5, WOBBLE = 0.5, SETTLE = 1.25; // seconds
const PING = 1.7;      // the target's radar ping, every this many seconds

/* great-circle km between two [lat, lng] */
export function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
export const pointsFor = (d) => Math.round(Math.max(0, 1000 - d / 4));
const kmText = (d) => `${Math.round(d).toLocaleString('en-US')} km`;

/* the view that puts a place at (0.5, 0.56) of a box, at kmPx km per px */
function viewFor(at, W, H, kmPx) {
  const [X, Y] = project(at[0], at[1], 0);
  const kmPerUnit = (40075 * Math.cos((at[0] * Math.PI) / 180)) / 256; // along the parallel, per projected unit
  const s = kmPerUnit / kmPx; // px per projected unit
  const ox = X - (0.5 * W) / s, oy = Y - (0.56 * H) / s;
  const [n, w] = unproject(ox, oy), [so] = unproject(ox, oy + H / s);
  const wl = (ox / 256) * 360 - 180, el = ((ox + W / s) / 256) * 360 - 180;
  return { n: Math.min(84, n), s: Math.max(-84, so), w: Number.isFinite(wl) ? wl : w, e: el };
}

function closing(score, best, bulls) {
  const tail = `closest ${kmText(best)}`;
  if (bulls >= 3) return `${bulls} bullseyes. who taught you geography. ${tail}`;
  if (score >= 4700) return `dead on. the map is impressed. ${tail}`;
  if (score >= 4200) return `close enough to wave. ${tail}`;
  if (score >= 3200) return `in the neighborhood, mostly. ${tail}`;
  return `the pins took the scenic route. ${tail}`;
}

export function createToss({ box, map, target, onOpen, onClose }) {
  let game = null, label = '', dead = false, busy = false;
  let S = null; // the session, while the game has the map
  const hud = h('p', { class: 'pt-hud', 'aria-hidden': 'true' },
    h('span', { class: 'pt-n' }), h('span', { class: 'pt-t' }));
  const hudN = hud.firstChild, hudT = hud.lastChild;
  box.append(hud);

  // the phase and whether the crosshair is on the bullseye, on the map's element (the HUD reads them)
  const mark = (phase) => { if (box.dataset.phase !== phase) box.dataset.phase = phase; };
  let wasHot = false;
  const setHot = (v) => { if (v !== wasHot) { wasHot = v; box.toggleAttribute('data-hot', v); } };

  // ── the shell: made (again) whenever the target changes, so its hint names it ──
  function shellFor(tg) {
    if (game && label === tg.short) return game;
    game?.destroy();
    label = tg.short;
    game = gameShell(box, {
      id: 'pins',
      title: 'pin toss',
      how: `${fine() ? 'click or press space' : 'tap'} when the crosshair is on ${tg.short}`,
      unit: 'pts', // ("points" wraps the result's big number onto two lines)
      onStart: start,
      onStop: stop,
      onPause() { if (S) { S.paused = true; map.fps = 0; } },
      onResume() { if (S) { S.paused = false; map.fps = 120; } },
    });
    return game;
  }

  // ── a session: the map zoomed to the target, the overlay drawing the game ──
  function begin(tg) {
    S = {
      tg, prev: map.view,
      phase: 'idle', g: 0, pt: 0, th: 0, w: 0, shape: null,
      pins: [], n: 0, total: 0, bulls: 0, paused: false,
      rx: 0, ry: 0, fly: null, hot: false,
    };
    fitTo();
    map.setOverlay(draw);
    map.fps = reduced() ? 0 : 30; // the target's ping, until the round starts a moment later
    box.classList.add('playing');
    mark('ready');
  }

  /* size the game to the map's box: the zoom, the sway, the bullseye (again after a resize, such
   * as a phone turning sideways; thrown pins keep their places) */
  function fitTo() {
    const { W, H, cw, ch } = map.size;
    const Ax = 0.3 * W, ty = 0.56 * H;
    const Ay = Math.max(24, Math.min(0.32 * H, ty - 58, H - 16 - ty));
    const kmPx = SWAY_KM / Ax;
    Object.assign(S, { W, H, cw, ch, Ax, Ay, kmPx, rb: 100 / kmPx, tx: 0.5 * W, ty });
    map.setView(viewFor(S.tg.at, W, H, kmPx), { lines: true });
    // where the target really landed (the fit can shift it by a hair)
    const p = map.toXY(S.tg.at);
    if (p) { S.tx = p.x; S.ty = p.y; }
    for (const pin of S.pins) {
      const q = map.toXY(pin.at);
      if (q) Object.assign(pin, { x: q.x, y: q.y, c: Math.floor(q.x / cw), r: Math.floor(q.y / ch) });
    }
    if (S.shape) S.shape = { ...shapeFor(S.n), sx: S.shape.sx, sy: S.shape.sy, psi: S.shape.psi };
  }

  function shapeFor(k) {
    const [a, b] = k % 2 ? [2, 1] : [1, 2];
    const v = 20 * S.rb * GROW ** k; // px per second through the target
    const w = v / Math.hypot(a * S.Ax, b * S.Ay);
    return { a, b, w, sx: Math.random() < 0.5 ? -1 : 1, sy: Math.random() < 0.5 ? -1 : 1, psi: Math.random() * 6.283 };
  }
  function sway(th) {
    const { a, b, sx, sy, psi } = S.shape;
    // a figure eight through the target, and a slow drift about the size of the bullseye,
    // so some passes are dead on and some just miss
    return {
      x: S.tx + sx * S.Ax * Math.sin(a * th) + 0.9 * S.rb * Math.sin(0.37 * th + psi),
      y: S.ty + sy * S.Ay * Math.sin(b * th) + 0.7 * S.rb * Math.sin(0.29 * th + psi * 1.7),
    };
  }
  function aim() {
    S.phase = 'aim'; S.pt = S.g; mark('aim');
    S.shape = shapeFor(S.n);
    S.th = (Math.PI / 2) / S.shape.a + (Math.random() - 0.5) * 0.5; // start out at a turn, away from the target
    hudN.textContent = `pin ${S.n + 1} of ${PINS}`;
    hudT.textContent = `aim for ${S.tg.short}`;
  }

  function start() {
    if (!S) return;
    S.pins = []; S.n = 0; S.total = 0; S.bulls = 0; S.paused = false; S.g = 0;
    aim();
    hud.classList.add('on');
    map.fps = 120;
  }

  function toss() {
    if (!S || S.phase !== 'aim' || S.paused) return;
    S.fly = { x0: S.W / 2, y0: S.H + 16, x1: S.rx, y1: S.ry };
    S.phase = 'fly'; S.pt = S.g; mark('fly'); setHot(false);
    if (reduced()) S.pt = S.g - FLY; // no arc: it lands where you threw it
    sfx.play('whoosh', { pitch: 1.25, gain: 0.8 });
  }

  function land() {
    // layout is read before anything is written this frame, so nothing forces a second layout
    const rc = box.getBoundingClientRect();
    const { x1: x, y1: y } = S.fly;
    const at = map.toLatLng(x, y);
    const d = at ? km(at, S.tg.at) : 9999;
    const pts = pointsFor(d);
    const c = Math.floor(x / S.cw), r = Math.floor(y / S.ch);
    const cx = rc.left + x, cy = rc.top + y;
    S.pins.push({ x, y, c, r, at, km: d, pts, t: S.g });
    S.n++; S.total += pts;
    S.phase = 'land'; S.pt = S.g;
    if (d < 100) {
      S.bulls++;
      game.say('bullseye!'); // (reads the same rect, still clean)
      fx.confetti(cx, cy);
      sfx.play('coin');
    }
    game.score(S.total);
    mark('land');
    map.ripple(c, r, { speed: 0.9, max: 15 });
    fx.burst(cx, cy, { n: 9, chars: '·*+', speed: 160, color: 'accent' });
    fx.pop(cx, cy - 22, `+${pts}`, { size: 18 });
    sfx.play('thud', { pitch: 1.1 });
    hudT.textContent = `${kmText(d)} off`;
  }

  function next() {
    if (S.n >= PINS) {
      S.phase = 'done'; mark('done');
      map.fps = 0;
      hud.classList.remove('on');
      const best = Math.min(...S.pins.map((p) => p.km));
      game.over({ score: S.total, line: closing(S.total, best, S.bulls) });
      return;
    }
    aim();
  }

  // ── drawing, on the map's pin canvas: target, old pins, the crosshair or the pin in the air.
  // Everything the game draws sits on a dark tile, so it reads over the land at any zoom. ──
  function draw(e, dt, put, now) {
    if (!S) return;
    const sz = map.size;
    if (Math.abs(sz.W - S.W) > 1 || Math.abs(sz.H - S.H) > 1) fitTo(); // the box changed size (a phone turned): fit again
    const playing = game?.state === 'play' && !S.paused;
    if (playing) S.g += Math.min(dt, 0.05);
    const { cols, rows, aspect } = e;
    const cw = S.cw, ch = S.ch, still = reduced();
    const D = grey(0);
    const acc = (c, r, g, t, a = 1, ta = 0.9) => { if (c >= 0 && r >= 0 && c < cols && r < rows) e.put(r * cols + c, ta ? D : -1, ta, gi(g), red(t), a); };
    const ink = (c, r, g, t, a = 1, ta = 0.9) => { if (c >= 0 && r >= 0 && c < cols && r < rows) e.put(r * cols + c, ta ? D : -1, ta, gi(g), grey(t), a); };
    const tc = Math.floor(S.tx / cw), tr = Math.floor(S.ty / ch);

    // the phase clock
    if (playing) {
      if (S.phase === 'aim') { S.th += S.shape.w * Math.min(dt, 0.05); const p = sway(S.th); S.rx = p.x; S.ry = p.y; }
      else if (S.phase === 'fly' && S.g - S.pt >= FLY) land();
      else if (S.phase === 'land' && S.g - S.pt >= SETTLE) next();
    }
    const showing = S.phase === 'land' || S.phase === 'done';

    // rings at 1000, 500 and (when it is big enough to see) 100 km, in the accent, fading outward
    const ring = (km2, g, tone, a, every, ta) => {
      const R = km2 / S.kmPx / cw; // radius in cells, across
      if (R < 1.4) return;
      const steps = Math.max(16, Math.round(R * 6.4));
      for (let k = 0; k < steps; k += every) {
        const ang = (k / steps) * Math.PI * 2;
        const c = Math.round(tc + Math.cos(ang) * R), r = Math.round(tr + (Math.sin(ang) * R) / aspect);
        if (c === tc && r === tr) continue;
        acc(c, r, g, tone, a, ta);
      }
    };
    ring(1000, '·', 0.3, 0.9, 3, 0);
    ring(500, '·', 0.55, 1, 2, 0);
    // the ping: a ring that runs out from the target and fades
    if (!still && S.phase !== 'done') {
      const p = ((now / 1000) % PING) / PING;
      const R = (1.5 + p * (500 / S.kmPx / cw));
      const steps = Math.max(16, Math.round(R * 6));
      for (let k = 0; k < steps; k += 2) {
        const ang = (k / steps) * Math.PI * 2;
        acc(Math.round(tc + Math.cos(ang) * R), Math.round(tr + (Math.sin(ang) * R) / aspect), '·', 0.8, (1 - p) * 0.9, (1 - p) * 0.5);
      }
    }
    const hot = S.phase === 'aim' && playing && Math.hypot(S.rx - S.tx, S.ry - S.ty) < S.rb;
    setHot(hot);
    if (S.rb / cw >= 1.4) ring(100, '·', hot ? 1 : 0.85, 1, 1, 0.8);
    // the target, and its name
    acc(tc, tr, hot ? '●' : '○', 1, 1, 1);
    const name = S.tg.short.toUpperCase();
    const nameAt = { c: tc + 3 + name.length < cols ? tc + 3 : tc - 3 - name.length, r: tr - 2 };
    const clearOf = (c, r, len) => r !== nameAt.r || c + len < nameAt.c - 1 || c > nameAt.c + name.length;

    // pins already thrown: head and needle; the newest, once down, with its line and distance
    for (let k = 0; k < S.pins.length; k++) {
      const p = S.pins[k], newest = k === S.pins.length - 1;
      const age = S.g - p.t;
      let lean = 0;
      if (newest && !still && age < WOBBLE) {
        const q = age / WOBBLE;
        lean = Math.round(Math.sin(q * Math.PI * 3.2) * (1 - q) * 1.6);
      }
      if (newest && showing) {
        // a dotted line back to the target, drawn out from the pin
        const grow = still ? 1 : Math.min(1, age / 0.3);
        const dc = tc - p.c, dr = tr - p.r, steps = Math.max(Math.abs(dc), Math.abs(dr));
        for (let s2 = 2; s2 < steps * grow - 1; s2 += 2) acc(Math.round(p.c + (dc * s2) / steps), Math.round(p.r + (dr * s2) / steps), '·', 0.9, 1, 0.6);
      }
      const needle = lean < 0 ? '╲' : lean > 0 ? '╱' : '│';
      ink(p.c, p.r, needle, newest ? 0.95 : 0.55, 1);
      acc(p.c + lean, p.r - 1, '●', newest ? 1 : 0.5, 1);
      if (newest && showing) {
        const t = kmText(p.km);
        // beside the needle, wherever it is clear of the target's name
        const spots = [[p.c + 2, p.r], [p.c - 1 - t.length, p.r], [p.c - (t.length >> 1), p.r + 1], [p.c + 2, p.r - 2]];
        const [lx, ly] = spots.find(([x, y]) => x >= 0 && x + t.length <= cols && y >= 0 && y < rows && clearOf(x, y, t.length)) || spots[0];
        e.text(lx, ly, t, grey(1), 1, D, 0.92);
      }
    }

    // the pin in the air, over its shadow
    if (S.phase === 'fly') {
      const q = Math.min(1, (S.g - S.pt) / FLY);
      const f = S.fly;
      const gx = f.x0 + (f.x1 - f.x0) * q, gy = f.y0 + (f.y1 - f.y0) * q;
      const lift = Math.min(0.42 * S.H, 150) * 4 * q * (1 - q);
      const sc = Math.floor(gx / cw), sr = Math.floor(gy / ch);
      ink(sc, sr, lift > 60 ? '·' : lift > 24 ? '•' : '●', 0.5, 1, 0.95);
      const pc = Math.floor(gx / cw), pr = Math.floor((gy - lift) / ch);
      ink(pc, pr, '│', 0.95, 1);
      acc(pc, pr - 1, '●', 1, 1);
    }

    // the target's name, over the pins' lines (they must never eat its letters)
    e.text(nameAt.c, nameAt.r, name, grey(0.9), 1, D, 0.9);

    // the crosshair: four arrows pointing in at an open middle, so you can see what is under it
    if (S.phase === 'aim' && game?.state !== 'over') {
      const c = Math.floor(S.rx / cw), r = Math.floor(S.ry / ch);
      const t = hot ? 1 : 0.82;
      acc(c - 2, r, '→', t); acc(c + 2, r, '←', t);
      acc(c, r - 1, '↓', t); acc(c, r + 1, '↑', t);
      if (hot) { acc(c - 1, r - 1, '·', 1, 1, 0); acc(c + 1, r - 1, '·', 1, 1, 0); acc(c - 1, r + 1, '·', 1, 1, 0); acc(c + 1, r + 1, '·', 1, 1, 0); }
    }
  }

  // ── input: tap, click, or Space ──
  const onDown = (ev) => {
    if (!S || game?.state !== 'play') return;
    if (ev.button > 0 || ev.target.closest?.('.gs-x, button, a')) return;
    if (ev.cancelable) ev.preventDefault();
    toss();
  };
  const onKey = (ev) => {
    // (a Space the shell already used, to resume from a pause, is not also a throw)
    if (ev.key !== ' ' || ev.defaultPrevented || !S || game?.state !== 'play' || ev.repeat) return;
    // a poke on the map leaves the focus where it was (often the room itself), so Space throws from
    // anywhere but a field, the palette, or a control outside the map (its own Space is its own)
    const t = ev.target;
    if (t.closest?.('input, textarea, select, [contenteditable], [data-cmdk], .gs-x')) return;
    if (!box.contains(t) && t.closest?.('button, a[href], [role="radio"], [role="button"]')) return;
    ev.preventDefault();
    toss();
  };
  box.addEventListener('pointerdown', onDown);
  document.addEventListener('keydown', onKey);

  // ── in and out: a quick dive into the target, and back out to the map as it was ──
  const swap = (fn, done) => {
    if (reduced()) { fn(); done?.(); return; }
    const out = box.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 150, easing: 'cubic-bezier(.4,0,1,1)' });
    out.onfinish = () => {
      if (dead) return;
      fn();
      box.animate([{ opacity: 0, transform: 'scale(.95)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,0,0,1)' });
      done?.();
    };
  };

  function stop() {
    hud.classList.remove('on');
    if (!S) return;
    const prev = S.prev;
    S = null;
    map.fps = 0;
    setHot(false); delete box.dataset.phase;
    if (dead) return;
    // (no new round can start until the map is back)
    busy = true;
    swap(() => {
      map.setOverlay(null);
      map.setView(prev);
      box.classList.remove('playing');
    }, () => { busy = false; });
    onClose?.();
  }

  return {
    /* start a round: the map dives to the target and the first pin is up (on a result: again) */
    async open() {
      if (game?.state === 'over') { game.open(); return; }
      if (dead || busy || (game && game.state !== 'idle')) return;
      busy = true;
      try {
        // the land has to be here to aim at; if it is not coming (offline), let go of the click
        let waitT = 0;
        const ok = await Promise.race([(map.load ? map.load() : map.ready).then(() => true), new Promise((r) => { waitT = setTimeout(() => r(false), 5000); })]);
        clearTimeout(waitT);
        if (dead) return;
        if (!ok) { busy = false; return; }
        const tg = target();
        shellFor(tg);
        onOpen?.();
        swap(() => begin(tg), () => { busy = false; if (!dead) game.open(); });
      } catch (err) { busy = false; console.error(err); }
    },
    get state() { return game?.state || 'idle'; },
    destroy() {
      dead = true;
      box.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      game?.destroy();
      if (S) { S = null; map.setOverlay(null); }
      hud.remove();
    },
  };
}
