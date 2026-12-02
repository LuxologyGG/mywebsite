/*
 * writing/plane.js: PAPER PLANE, the writing room's game.
 *
 * The page you were reading folds into a paper plane (its own words, as
 * glyphs, creased corner by corner) and lands on a stack of books, the
 * book's parts by their spines. Drag back from it and let go: a slingshot,
 * the pull is the power. It flies (writing/flight.js) over hills written in
 * the essays' words, past their marks; gusts of ~ push it around, stars are
 * worth a little extra, a loop more. It lands when it touches the ground,
 * and the score is how far.
 *
 *   space throws at a default angle; before the throw ↑ ↓ aim, in flight
 *   they tip the nose. With a pointer, hold above or below the plane.
 *
 * The world is one CellCanvas (ground, books, marks, flags), moved by whole
 * cells plus a sub-cell CSS shift so it glides; the plane, its trail, the
 * wind, stars and clouds are free glyphs on a canvas over it
 * (writing/glyphs.js). The game runs on that canvas's loop surface, every
 * display frame while you play, 30 fps behind the cards; the world's cells
 * run at every frame only while the camera moves (in flight) and are drawn
 * once otherwise. The stage covers the page and never touches it, so closing
 * the game leaves the page exactly as it was.
 */

import { h, reduced, fine } from '../../core/util.js';
import { gameShell } from '../../play/shell.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { gi, grey, red } from '../../field/engine.js';
import { addSurface } from '../../field/loop.js';
import { PHYS, THROW, STAR_BONUS, LOOP_BONUS, makeWorld, makePlane, launch, stepPlane, predict } from './flight.js';
import { shapeOf, isDim } from './marks.js';

/* the plane, nose right: a dart from the side, its crease along the middle row, set in the 22 px glyphs */
export const PLANE = ['|`-._', '>====>', "|_.-'"];
const SPR = [];
PLANE.forEach((line, r) => [...line].forEach((ch, c) => { if (ch !== ' ') SPR.push({ c: c - 2.5, r: r - 1, ch, crease: r === 1 }); }));
const CW = 14, CH = 22; // the sprite's cell, in css px
const NOSE = 2.5 * CW; // px from the plane's centre to its nose
const TAIL = 2.5 * CW;

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (p) => (p <= 0 ? 0 : p >= 1 ? 1 : p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const easeOut = (p) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
const hash = (v) => { const s = Math.sin(v) * 43758.5453; return s - Math.floor(s); };
const SESSION_SEED = (Math.random() * 1e9) | 0; // one world per visit, so "again" is the same sky
const BOOKS = ['on suffering', 'on living longer', 'on minds', 'papers', 'notes', 'writing', 'on medicine'];
const NUM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function createPlane(ctx, { glyphs: G, words = () => [], signs = () => [], onClose } = {}) {
  let built = false, stage, worldEl, top, tctx, tip, cv, game, ro, drive;
  let W = 0, H = 0, dpr = 1, PXM = 9, viewM = 100, SR = { left: 0, top: 0 };
  let phase = 'off'; // off | intro | ready | aim | fly | land | done
  let world = null, paused = false, scroll0 = 0;
  let thinWorld = false, skyWords = null; // the world was built before the essays came; the words in the sky this round
  const plane = makePlane(0, THROW.y);
  const cam = { x: 0 };
  let aim = { ang: THROW.ang0, pow: THROW.power0 };
  let pull = null, steer = null, keys = { up: false, down: false }, keyAim = false;
  let bonus = 0, loops = 0, gotStars = 0, loopBase = 0, shown = -1, stallT = 0, stallCool = 0, gustCool = 0, best = null;
  let trail = [], trailT = 0, landing = null, intro = null, dust = [], shake = 0;
  let clock = 0, flightT = 0; // ambient time (frozen under reduced motion) and time in the air
  let night = true;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const pts = [];

  /* ── the stage, built on the first throw ── */
  function build() {
    if (built) return;
    built = true;
    worldEl = h('div', { class: 'pl-world' });
    top = h('canvas', { class: 'pl-top', 'aria-hidden': 'true' });
    tip = h('p', { class: 'pl-tip', 'aria-hidden': 'true' });
    stage = h('div', { class: 'pl', hidden: true, role: 'region', 'aria-label': 'paper plane' }, worldEl, top, tip);
    // on the body, beside the effects overlay, not in the room: building it never touches the page's own tree
    document.body.append(stage);
    tctx = top.getContext('2d');
    // the game's own loop surface, made before the world's so it runs first in every frame: the world
    // is then drawn with the camera this frame moved to, never the last one
    drive = addSurface(top, tick, { fps: 120 });
    drive.pause();
    const how = 'pull back from the plane and let go. then hold above or below it to steer.';
    game = gameShell(stage, {
      id: 'plane', title: 'paper plane', how, format: (n) => `${Math.round(n)} m`,
      onStart: start, onStop: () => finish(),
      onPause: () => { paused = true; wake(); },
      onResume: () => { paused = false; wake(); },
    });
    cv = ctx.cells(worldEl, { cellW: 7, cellH: 11, fps: 0, draw: drawWorld });
    ro = new ResizeObserver(size);
    ro.observe(stage);
  }

  function size() {
    const r = stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    W = r.width; H = r.height; SR = { left: r.left, top: r.top };
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    top.width = Math.round(W * dpr); top.height = Math.round(H * dpr);
    PXM = W < 640 ? 7 : 9;
    viewM = W / PXM;
    worldDirty = true;
    wake();
  }

  /* world metres -> stage px, and -> client px (for the effects overlay) */
  const sx = (x) => (x - cam.x) * PXM;
  const sy = (y) => H - y * PXM;
  const cx = (x) => SR.left + sx(x), cy = (y) => SR.top + sy(y);

  /* ── a round ── */
  function newRound() {
    // the world is built from the essays' words; one built before the feed landed is built again once it has
    const ws = words();
    if (!world || (thinWorld && ws.length)) { world = makeWorld(SESSION_SEED, { words: ws, marks: signs() }); thinWorld = !ws.length; }
    skyWords = ws;
    for (const s of world.stars) s.got = false;
    aim = { ang: THROW.ang0, pow: THROW.power0 };
    Object.assign(plane, makePlane(0, THROW.y));
    bonus = 0; loops = 0; gotStars = 0; loopBase = 0; shown = -1; stallT = 0; stallCool = 0; flightT = 0;
    trail = []; landing = null; dust = []; pull = null; steer = null; keyAim = false; shake = 0;
    cam.x = -viewM * (W < 640 ? 0.5 : 0.24);
    best = bestX();
  }

  function start() {
    newRound();
    phase = 'aim';
    say(fine() ? 'pull back from the plane and let go · or press space' : 'pull back from the plane and let go');
    paused = false;
    worldDirty = true;
    wake();
    setScore(0, true);
  }

  /* ── open and close ── */
  function open({ from = null } = {}) {
    if (phase !== 'off') return;
    build();
    stage.hidden = false;
    size();
    scroll0 = window.scrollY;
    newRound();
    listen(true);
    void stage.offsetWidth;
    stage.classList.add('is-on');
    document.documentElement.classList.add('pl-open');
    night = document.documentElement.dataset.theme !== 'light';
    clock = 0;
    if (from && !reduced()) startIntro(from);
    else { phase = 'ready'; game.open(); }
    worldDirty = true;
    wake();
  }
  function finish(leaving = false) {
    if (phase === 'off') return;
    phase = 'off';
    intro = null;
    listen(false);
    pull = null; steer = null; keys = { up: false, down: false };
    drive.pause();
    cv.fps = 0;
    stage.classList.remove('is-on');
    document.documentElement.classList.remove('pl-open');
    hush();
    later(() => { if (phase === 'off') stage.hidden = true; }, reduced() ? 0 : 240);
    // the page under the stage never moved; make sure nothing scrolled it either (unless the room is going)
    if (!leaving && Math.abs(window.scrollY - scroll0) > 1) window.scrollTo(0, scroll0);
    onClose?.(leaving);
  }

  /* ── the line under the plane ── */
  function say(text) { tip.textContent = text; tip.classList.add('is-on'); }
  function hush() { tip?.classList.remove('is-on'); }

  /* ── input ── */
  const onDown = (e) => {
    if (e.button > 0 || e.target.closest('.gs-x, .gs-card')) return;
    if (phase === 'intro') { intro.t = Math.max(intro.t, intro.dur); return; }
    if (game.state !== 'play') return;
    if (phase === 'aim') {
      pull = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, ok: false };
      try { stage.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
      sfx.play('tap', { pitch: 0.8 });
    } else if (phase === 'fly') {
      steer = { id: e.pointerId, y: e.clientY - SR.top };
      try { stage.setPointerCapture(e.pointerId); } catch { /* */ }
    }
  };
  const onMove = (e) => {
    if (pull && e.pointerId === pull.id) { pull.dx = e.clientX - pull.x0; pull.dy = e.clientY - pull.y0; readPull(pull); }
    else if (steer && e.pointerId === steer.id) steer.y = e.clientY - SR.top;
  };
  const onUp = (e) => {
    if (pull && e.pointerId === pull.id) {
      const p = pull;
      pull = null;
      if (e.type === 'pointerup') { p.dx = e.clientX - p.x0; p.dy = e.clientY - p.y0; readPull(p); }
      if (p.ok && e.type === 'pointerup' && phase === 'aim' && game.state === 'play') throwIt(aim.pow, aim.ang);
      else { aim = { ang: THROW.ang0, pow: THROW.power0 }; keyAim = false; }
    }
    if (steer && e.pointerId === steer.id) steer = null;
  };
  const maxPull = () => (W < 640 ? 120 : 150);
  /* the pull, as a throw: back and down from where you pressed throws forward and up */
  function readPull(p) {
    const d = Math.hypot(p.dx, p.dy);
    const ang = Math.atan2(p.dy, -p.dx);
    p.ok = d > 14 && p.dx < 6 && ang > THROW.angMin - 0.35 && ang < THROW.angMax + 0.25;
    aim = { ang: clamp(ang, THROW.angMin, THROW.angMax), pow: p.ok ? clamp(d / maxPull(), 0, 1) : 0 };
  }
  const SCROLLERS = [' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];
  const onKey = (e) => {
    if (phase === 'off') return;
    const k = e.key;
    const taken = e.defaultPrevented; // the shell used this key (a resume is not a throw)
    const onControl = e.target.closest?.('button, a, input, textarea, select');
    if (phase === 'intro' && k === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); return; }
    if (SCROLLERS.includes(k) && !onControl) e.preventDefault();
    if (game.state !== 'play') return;
    if (k === ' ' && !onControl && !e.repeat && !taken && phase === 'aim') { throwIt(THROW.power0, aim.ang); return; }
    if (k === 'ArrowUp') { keys.up = true; if (phase === 'aim') keyAim = true; }
    if (k === 'ArrowDown') { keys.down = true; if (phase === 'aim') keyAim = true; }
  };
  const onKeyUp = (e) => {
    if (e.key === 'ArrowUp') keys.up = false;
    if (e.key === 'ArrowDown') keys.down = false;
  };
  const onBlur = () => { keys = { up: false, down: false }; };
  const onWheel = (e) => e.preventDefault();
  const onTheme = () => { worldDirty = true; night = document.documentElement.dataset.theme !== 'light'; requestAnimationFrame(wake); };
  let listening = false;
  function listen(on) {
    if (on === listening || !stage) return;
    listening = on;
    const f = on ? 'addEventListener' : 'removeEventListener';
    stage[f]('pointerdown', onDown);
    stage[f]('pointermove', onMove);
    stage[f]('pointerup', onUp);
    stage[f]('pointercancel', onUp);
    stage[f]('wheel', onWheel, { passive: false });
    document[f]('keydown', onKey);
    document[f]('keyup', onKeyUp);
    window[f]('blur', onBlur);
    window[f]('themechange', onTheme);
  }

  let taught = false;
  function throwIt(pow, ang) {
    const v = launch(plane, Math.max(0.04, pow), ang);
    plane.x = 0; plane.y = THROW.y + 0.5;
    phase = 'fly';
    pull = null; keyAim = false;
    hush();
    // the first flight of a visit says how to steer, while there is something to steer
    if (!taught) {
      taught = true;
      later(() => { if (phase === 'fly') say(fine() ? 'hold above or below the plane to steer · or ↑ ↓' : 'hold above or below the plane to steer'); }, 450);
      later(hush, 3400);
    }
    flightT = 0;
    sfx.play('whoosh', { pitch: 0.8 + v / 60 });
    fx.burst(cx(plane.x - 2), cy(plane.y), { n: 8, chars: '·\'`', color: 'ink', speed: 120 });
  }

  /* ── the score in the HUD: every metre quietly, a pop every 25 ── */
  function setScore(n, force = false) {
    if (n === shown && !force) return;
    const was = shown;
    shown = n;
    game.score(n, { quiet: !(n > 0 && Math.floor(n / 25) > Math.floor(Math.max(0, was) / 25)) });
  }

  /* ── a frame of the game ── */
  function update(dt) {
    if (!reduced()) clock += dt;
    if (phase === 'intro') { intro.t += dt; if (intro.t >= intro.dur + 0.1) endIntro(); return; }
    if (paused) return;
    if (phase === 'aim') {
      if (keys.up) aim.ang = clamp(aim.ang + dt * 0.9, THROW.angMin, THROW.angMax);
      if (keys.down) aim.ang = clamp(aim.ang - dt * 0.9, THROW.angMin, THROW.angMax);
    }
    if (phase === 'fly') fly(dt);
    else if (phase === 'land') settle(dt);
    for (let i = dust.length - 1; i >= 0; i--) {
      const d = dust[i];
      d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vy -= 14 * dt;
      if (d.t > 0.5) dust.splice(i, 1);
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 3);
    // the camera keeps the plane a third of the way in, leading where it is going
    const flying = phase === 'fly' || phase === 'land' || phase === 'done';
    const lead = flying ? (plane.vx < -2 ? 0.55 : 0.3) : W < 640 ? 0.5 : 0.24;
    const want = (flying ? plane.x : 0) - viewM * lead;
    cam.x += (want - cam.x) * (1 - Math.exp(-dt * (phase === 'fly' ? 4.5 : 3)));
  }

  function fly(dt) {
    flightT += dt;
    let trim = PHYS.TRIM0;
    if (keys.up && !keys.down) trim = PHYS.TRIM_UP;
    else if (keys.down && !keys.up) trim = PHYS.TRIM_DN;
    else if (steer) {
      const k = clamp((sy(plane.y) - steer.y) / 120, -1, 1);
      trim = k > 0 ? PHYS.TRIM0 + k * (PHYS.TRIM_UP - PHYS.TRIM0) : PHYS.TRIM0 + k * (PHYS.TRIM0 - PHYS.TRIM_DN);
    }
    const n = Math.max(1, Math.ceil(dt * 240)), step = dt / n;
    let stalled = false, gust = null;
    for (let i = 0; i < n; i++) {
      const w = world.windAt(plane.x, plane.y);
      if (w[0] || w[1]) gust = w[1];
      if (stepPlane(plane, step, trim, w)) stalled = true;
      if (plane.y <= world.ground(plane.x) + 0.35) { touchDown(); return; }
    }
    world.extend(plane.x + viewM + 220);
    // stars
    for (const s of world.stars) {
      if (s.got || Math.abs(s.x - plane.x) > 2.6 || Math.abs(s.y - plane.y) > 2.6) continue;
      s.got = true; gotStars++; bonus += STAR_BONUS;
      fx.burst(cx(s.x), cy(s.y), { n: 10, chars: '✦*+·', speed: 190 });
      fx.pop(cx(s.x), cy(s.y) - 14, `+${STAR_BONUS} m`, { size: 22 });
      sfx.play('coin', { pitch: 1 + Math.min(0.5, gotStars * 0.06) });
    }
    // a full turn of the nose is a loop
    if (Math.abs(plane.spin - loopBase) >= TAU) {
      loopBase += Math.sign(plane.spin - loopBase) * TAU;
      loops++; bonus += LOOP_BONUS;
      fx.pop(cx(plane.x), cy(plane.y) - 28, `loop! +${LOOP_BONUS} m`, { size: 22 });
      fx.burst(cx(plane.x), cy(plane.y), { n: 14, chars: '○·*+', speed: 220 });
      sfx.play('win', { pitch: 1.2, gain: 0.7 });
    }
    // a stall says so, once in a while
    stallCool -= dt;
    stallT = stalled ? stallT + dt : 0;
    if (stallT > 0.18 && stallCool <= 0 && plane.V < 26) {
      stallCool = 2.4;
      fx.pop(cx(plane.x), cy(plane.y) - 24, 'stall', { color: 'dim', size: 11, ttl: 0.8 });
    }
    gustCool -= dt;
    if (gust !== null && gustCool <= 0) { gustCool = 1.4; sfx.play('whoosh', { pitch: gust < 0 ? 0.6 : 1.3, gain: 0.45 }); }
    trailT += dt;
    if (trailT > 0.035) { trailT = 0; trail.push(plane.x, plane.y, flightT); if (trail.length > 3 * 70) trail.splice(0, 3); }
    setScore(Math.max(0, Math.floor(plane.x)) + bonus);
  }

  /* the ground: a shallow, slow touch slides to a stop; anything else sticks nose first */
  function touchDown() {
    hush();
    const gam = Math.atan2(plane.vy, plane.vx);
    const soft = gam > -0.52 && plane.vx > 3 && plane.V < 38;
    plane.y = world.ground(plane.x) + 0.35;
    landing = { t: 0, soft, word: wordAt(plane.x), stopped: !soft, at: soft ? -1 : 0 };
    phase = 'land';
    steer = null; keys = { up: false, down: false };
    if (soft) { plane.vy = 0; sfx.play('thud', { pitch: 1.4, gain: 0.6 }); }
    else {
      plane.vx = 0; plane.vy = 0; plane.w = 0;
      fx.burst(cx(plane.x), cy(plane.y), { n: 16, chars: '.,\'`*', color: 'ink', speed: 210 });
      sfx.play('hit', { pitch: 0.7 });
      if (!reduced()) shake = 1;
    }
  }
  function settle(dt) {
    const L = landing;
    L.t += dt;
    if (!L.stopped) {
      plane.vx -= 0.55 * PHYS.G * dt;
      if (plane.vx <= 0) { plane.vx = 0; L.stopped = true; L.at = L.t; sfx.play('thud', { pitch: 0.9, gain: 0.5 }); }
      plane.x += plane.vx * dt;
      const g0 = world.ground(plane.x), g1 = world.ground(plane.x + 1);
      plane.y = g0 + 0.35;
      plane.th += (Math.atan2(g1 - g0, 1) - plane.th) * Math.min(1, dt * 10);
      if (!reduced() && Math.random() < dt * 40) dust.push({ x: plane.x - 1.5, y: plane.y - 0.2, vx: -2 - Math.random() * 3, vy: 2 + Math.random() * 3, t: 0 });
      setScore(Math.max(0, Math.floor(plane.x)) + bonus);
    }
    if (L.stopped && L.t - L.at > 0.75) {
      phase = 'done';
      const was = game.best;
      game.over({ score: Math.max(0, Math.floor(plane.x)) + bonus, line: lineFor() });
      if (game.best !== was) { try { localStorage.setItem('best:plane-x', String(Math.floor(plane.x))); } catch { /* private mode */ } }
      best = bestX();
    }
  }
  function lineFor() {
    const w = landing.word ? `“${landing.word}”` : 'the grass';
    if (Math.floor(plane.x) < 40) return 'a gentle toss. pull back further.';
    if (loops) return `${loops > 1 ? `${loops} loops` : 'a loop'}, then down on ${w}.`;
    if (gotStars >= 3) return `${gotStars} stars, then a landing on ${w}.`;
    return landing.soft ? `a soft landing on ${w}.` : `nose first into ${w}.`;
  }
  /* where the best throw came down (the best score counts stars and loops too; the flag marks the ground) */
  function bestX() {
    try { const v = Number(localStorage.getItem('best:plane-x')); return v > 0 ? v : null; } catch { return null; }
  }
  /* the word written in the ground where the plane came down */
  function wordAt(x) {
    // the first row of words under the surface where it came down, read out to the spaces either side
    const wc = Math.floor((x * PXM) / 7), r = Math.max(0, Math.floor(sy(world.ground(x)) / 11) + 1);
    if (textAt(wc, r) === ' ') return wordAt(x + 7 / PXM);
    let a = wc, b = wc, guard = 0;
    while (textAt(a - 1, r) !== ' ' && guard++ < 40) a--;
    while (textAt(b + 1, r) !== ' ' && guard++ < 80) b++;
    let w = '';
    for (let c = a; c <= b; c++) w += textAt(c, r);
    return w.trim();
  }

  /* ── a frame: the game's loop surface ── */
  let view0 = { camPx: 0, shy: 0 }, lastCam = NaN, worldDirty = true, lastShift = '';
  function wake() { if (drive && phase !== 'off') drive.resume(); }
  function tick(t, dt) {
    if (phase === 'off' || !world || !W) { drive.pause(); return; }
    update(Math.min(dt || 0.016, 0.05));
    const sh = shake > 0 ? { x: Math.sin(t * 90) * 4 * shake, y: Math.cos(t * 70) * 3 * shake } : { x: 0, y: 0 };
    view0 = { camPx: cam.x * PXM + sh.x, shy: sh.y };
    // the world's cells: every frame while the camera moves, once when it stops or something changes
    const moving = Math.abs(view0.camPx - lastCam) > 0.02 || sh.y !== 0;
    if (moving || worldDirty) {
      lastCam = view0.camPx;
      worldDirty = false;
      if (moving) { if (cv.fps !== 120) cv.fps = 120; } else { if (cv.fps) cv.fps = 0; cv.invalidate(); }
    } else if (cv.fps) cv.fps = 0;
    drawTop(view0.camPx, view0.shy);
    // the game's own rate: every frame in play, 30 fps of breeze behind the cards, nothing when there is nothing to move
    const want = paused ? 0 : phase === 'ready' || phase === 'done' ? (reduced() ? 0 : 30) : 120;
    if (!want) drive.pause();
    else if (drive.fps !== want) drive.fps = want;
  }

  /* ── the world, in cells ── */
  function drawWorld(e) {
    if (phase === 'off' || !world || !W) return;
    const cw = e.cellW, ch = e.cellH, { camPx, shy } = view0;
    const col0 = Math.floor(camPx / cw), frac = camPx - col0 * cw;
    const shift = `${(-frac).toFixed(2)}px ${shy.toFixed(1)}px`;
    if (shift !== lastShift) { cv.canvas.style.translate = shift; lastShift = shift; }
    drawGround(e, col0, cw, ch);
    drawSigns(e, col0, cw, ch);
    drawFlags(e, col0, cw, ch);
    drawStack(e, col0, cw, ch);
  }

  /* the letter of the ground's text at a world column and a screen row */
  function textAt(wc, r) {
    const line = world.strata[r % world.strata.length], len = line.length;
    return line[(((wc + r * 11) % len) + len) % len];
  }
  function drawGround(e, col0, cw, ch) {
    const { cols, rows } = e;
    const surf = grey(0.86);
    const rowOf = (wc) => (H - world.ground(((wc + 0.5) * cw) / PXM) * PXM) / ch;
    let prev = Math.floor(rowOf(col0 - 1)), rf = rowOf(col0);
    for (let c = 0; c < cols; c++) {
      const wc = col0 + c;
      const r0 = Math.floor(rf), f = rf - r0;
      const rfNext = rowOf(wc + 1), next = Math.floor(rfNext);
      if (r0 < rows) {
        if (r0 >= 0) e.put(r0 * cols + c, -1, 0, gi(f < 0.25 ? '\'' : f < 0.5 ? '-' : f < 0.75 ? '.' : '_'), surf, 1);
        // a steep side gets a stroke up to its neighbour's surface
        if (next < r0 - 1) for (let r = Math.max(0, next + 1); r < r0; r++) e.put(r * cols + c, -1, 0, gi('/'), surf, 0.9);
        if (prev < r0 - 1) for (let r = Math.max(0, prev + 1); r < r0; r++) e.put(r * cols + c, -1, 0, gi('\\'), surf, 0.9);
        // and under it, the words: lines of the titles on fixed rows, as if the hills were cut out of a page,
        // dimmer the deeper they lie
        for (let r = Math.max(r0 + 1, 0); r < rows; r++) {
          const chr = textAt(wc, r);
          if (chr !== ' ') e.put(r * cols + c, -1, 0, gi(chr), grey(Math.max(0.2, 0.64 - (r - r0) * 0.07)), 1);
        }
      }
      prev = r0; rf = rfNext;
    }
  }

  /* the stack of books the plane is thrown from, spines out */
  function drawStack(e, col0, cw, ch) {
    const { cols, rows } = e;
    const right = Math.round((1.2 * PXM) / cw) - col0; // the stack's right edge, just past the plane's middle
    if (right < -2 || right - 20 > cols) return;
    const topRow = Math.floor((sy(THROW.y + 0.5) + 30) / ch); // the plane's keel rests on the top book
    const groundRow = Math.floor(sy(5) / ch);
    for (let k = 0; topRow + k * 3 < groundRow && k < 14; k++) {
      const width = 24 - ((k * 5) % 4);
      const c1 = right - ((k * 7) % 3), c0 = c1 - width;
      const title = BOOKS[k % BOOKS.length], num = NUM[k % NUM.length];
      const spine = `| ${title}`.padEnd(width - num.length - 3, ' ') + ` ${num} |`;
      const lines = [`.${'-'.repeat(width - 2)}.`, spine, `'${'-'.repeat(width - 2)}'`];
      for (let j = 0; j < 3; j++) {
        const r = topRow + k * 3 + j;
        if (r < 0 || r >= rows) continue;
        const line = lines[j];
        for (let x = 0; x < line.length; x++) {
          const c = c0 + x;
          if (c < 0 || c >= cols) continue;
          const g = line[x], edge = j !== 1 || x === 0 || x === line.length - 1;
          e.put(r * cols + c, grey(0.07), 0.95, g === ' ' ? -1 : gi(g), edge ? grey(0.6) : grey(0.8), 1);
        }
      }
    }
  }

  /* the essays' marks along the way, each with its title on a little sign */
  function drawSigns(e, col0, cw, ch) {
    const { cols, rows } = e;
    for (const s of world.signs) {
      const mc = Math.round((s.x * PXM) / cw) - col0;
      if (mc < -40 || mc > cols + 40) continue;
      const { lines, w, h: hgt } = shapeOf(s.mark.id);
      const c0 = mc - Math.floor(w / 2);
      // it stands on the highest ground under it, so no part of it sinks into the words
      let base = Infinity;
      for (let x = 0; x < w; x += 2) base = Math.min(base, Math.floor(sy(world.ground(((col0 + c0 + x + 0.5) * cw) / PXM)) / ch));
      const r0 = base - hgt;
      for (let r = 0; r < hgt; r++) {
        const row = r0 + r;
        if (row < 0 || row >= rows) continue;
        let x = 0;
        for (const g of lines[r]) {
          const c = c0 + x++;
          if (g === ' ' || c < 0 || c >= cols) continue;
          e.put(row * cols + c, -1, 0, gi(g), isDim(g) ? grey(0.42) : grey(0.8), 1);
        }
      }
      const label = s.mark.title, lr = r0 - 2;
      if (lr >= 0 && lr < rows) e.text(mc - Math.floor(label.length / 2), lr, label, grey(0.52), 1);
    }
  }

  /* a flag every 50 m, and one at your best */
  function drawFlags(e, col0, cw, ch) {
    const { cols, rows } = e;
    const flag = (xm, label, hot) => {
      const c = Math.round((xm * PXM) / cw) - col0;
      if (c < -14 || c > cols + 1) return;
      const base = Math.floor(sy(world.ground(xm)) / ch);
      const tone = hot ? red(0.95) : grey(0.55);
      for (let k = 1; k <= 3; k++) { const r = base - k; if (r >= 0 && r < rows && c >= 0 && c < cols) e.put(r * cols + c, -1, 0, gi('|'), tone, 1); }
      const r = base - 3;
      if (r < 0 || r >= rows) return;
      if (c + 1 >= 0 && c + 1 < cols) e.put(r * cols + c + 1, -1, 0, gi('>'), tone, 1);
      e.text(c + 3, r, label, hot ? red(0.8) : grey(0.5), 1);
    };
    const m0 = Math.max(50, Math.floor((col0 * cw) / PXM / 50) * 50);
    for (let m = m0; m <= m0 + viewM + 50; m += 50) if (!(best > 0) || Math.abs(m - best) > 14) flag(m, `${m} m`, false);
    if (best > 0) flag(best, `best ${Math.round(game.best ?? best)} m`, true);
  }

  /* ── the free glyphs: clouds, wind, stars, the trail, the aim, the plane ── */
  function drawTop(camPx, shy) {
    const g = tctx, D = dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, top.width, top.height);
    const X = (x) => (x * PXM - camPx) * D, Y = (y) => (H - y * PXM + shy) * D;
    // a few faint stars when it is dark, nearly still
    if (night) {
      for (let i = 0; i < 26; i++) {
        const px = ((hash(i * 9.1) * (W + 200) - camPx * 0.04) % (W + 200) + W + 200) % (W + 200) - 100;
        const a = 0.25 + 0.2 * (reduced() ? 1 : Math.sin(clock * (0.6 + hash(i) * 1.4) + i));
        G.draw(g, i % 7 ? '·' : '+', 'ink-4', px * D, (60 + hash(i * 4.7) * H * 0.42 + shy) * D, { alpha: a });
      }
    }
    // far hills: one dim ridge at a third of the camera's speed, never over the near ground
    for (let x = 0; x <= W; x += 7) {
      const rx = x + camPx * 0.32;
      const hgt = 120 + 46 * Math.sin(rx / 260) + 20 * Math.sin(rx / 103 + 1.3) + 7 * Math.sin(rx / 37 + 0.4);
      const near = world.ground((x + camPx) / PXM) * PXM;
      if (hgt < near + 16) continue;
      const slope = (46 / 260) * Math.cos(rx / 260) + (20 / 103) * Math.cos(rx / 103 + 1.3);
      G.draw(g, Math.abs(slope) > 0.09 ? '.' : Math.abs(slope) > 0.03 ? '-' : '\'', 'ink-4', x * D, (H - hgt + shy) * D, { alpha: 0.5 });
    }
    // clouds: the titles' words, high and slow (parallax: half the camera's speed, and a breeze)
    const list = skyWords?.length ? skyWords : (skyWords = words()); // kept once the essays are in
    if (list.length) {
      const gap = 280, base = camPx * 0.45 + clock * 9;
      for (let i = Math.floor((base - 240) / gap); i <= Math.floor((base + W + 40) / gap); i++) {
        const word = list[((i % list.length) + list.length) % list.length];
        const px = i * gap + hash(i * 1.7) * 110 - base, py = 84 + hash(i * 3.1) * Math.min(150, H * 0.2);
        G.text(g, word, 'ink-4', px * D, (py + shy) * D, { alpha: 0.6 });
      }
    }
    // wind: streaks of ~ that run along each gust and wrap (falling commas in a downdraft), lit while the plane is in it
    const x0 = cam.x - 40, x1 = cam.x + viewM + 40, cell = 7 / PXM;
    for (const gu of world.gusts) {
      if (gu.x + gu.hw < x0) continue;
      if (gu.x - gu.hw > x1) break;
      const hot = phase === 'fly' && Math.abs(plane.x - gu.x) < gu.hw * 0.9 && Math.abs(plane.y - gu.y) < gu.hh * 0.9;
      const sp = Math.hypot(gu.wx, gu.wy) || 1;
      const along = Math.abs(gu.wx) >= Math.abs(gu.wy); // mostly sideways, or mostly up and down
      const dir = along ? Math.sign(gu.wx || 1) : Math.sign(gu.wy || -1);
      const span = (along ? gu.hw : gu.hh) * 2, slope = along ? gu.wy / (gu.wx || 1) : 0;
      const n = Math.max(4, Math.round((along ? gu.hh : gu.hw) / 1.7));
      for (let k = 0; k < n; k++) {
        const h1 = hash(gu.seed + k * 7.31), h2 = hash(gu.seed * 0.17 + k * 3.3);
        const across = ((k + 0.5) / n) * 2 - 1 + (h1 - 0.5) * 0.3;
        const len = 4 + Math.floor(h2 * 5);
        const head = ((((h2 * span + clock * sp * (0.55 + h1 * 0.5)) % span) + span) % span) - span / 2;
        for (let j = 0; j < len; j++) {
          let t = head - j * cell * (along ? 1.4 : 1.1);
          if (t < -span / 2) t += span;
          const lx = along ? dir * t : across * gu.hw * 0.9;
          const ly = along ? across * gu.hh * 0.9 + dir * t * slope * 0.5 : dir * t;
          const edge = Math.max(Math.abs(lx) / gu.hw, Math.abs(ly) / gu.hh);
          const a = clamp((1 - edge) * 3, 0, 1) * (1 - j / (len + 1)) * (gu.down ? 0.6 : 0.8);
          if (a < 0.04) continue;
          G.draw(g, gu.down ? (j ? ',' : '\'') : j ? '~' : '≈', hot ? 'accent' : gu.down ? 'ink-4' : 'ink-3', X(gu.x + lx), Y(gu.y + ly), { alpha: a });
        }
      }
    }
    // stars
    for (const s of world.stars) {
      if (s.got || s.x < x0 || s.x > x1) continue;
      const tw = reduced() ? 1 : 0.78 + 0.22 * Math.sin(clock * 5 + s.ph);
      G.draw(g, '✦', 'accent', X(s.x), Y(s.y + (reduced() ? 0 : Math.sin(clock * 2.2 + s.ph) * 0.35)), { alpha: tw, scale: 0.92 + 0.18 * tw });
    }
    // the trail
    for (let i = 0; i < trail.length; i += 3) {
      const a = 1 - (flightT - trail[i + 2]) / 1.6;
      if (a > 0) G.draw(g, '·', 'ink-3', X(trail[i]), Y(trail[i + 1]), { alpha: a * 0.85 });
    }
    for (const d of dust) G.draw(g, '.', 'ink-2', X(d.x), Y(d.y), { alpha: 1 - d.t / 0.5 });
    if (phase === 'intro') { drawIntro(g); return; }
    // the plane, and before the throw, where it would go
    let px = plane.x, py = plane.y, th = plane.th;
    if (phase === 'aim' || phase === 'ready') {
      const aiming = !!(pull?.ok || keyAim);
      const pw = pull ? aim.pow : THROW.power0;
      px = 0; py = THROW.y + 0.5 + (phase === 'ready' && !reduced() ? Math.sin(clock * 2.4) * 0.15 : 0);
      th = aiming ? aim.ang : 0.12;
      if (aiming) {
        if (pull) { px -= Math.cos(aim.ang) * pw * 2.4; py -= Math.sin(aim.ang) * pw * 2.4; }
        predict(px, py, pw, aim.ang, world, { secs: 0.55 + pw * 1.25, out: pts });
        for (let i = 0; i < pts.length; i += 2) G.draw(g, '·', pw > 0.94 ? 'accent' : 'ink-2', X(pts[i]), Y(pts[i + 1]), { alpha: (1 - i / pts.length) * 0.95 });
        if (pull) {
          // the band, from the top book's corner to the plane's tail
          const ax = 1.1, ay = THROW.y - 2.6, bx = px - (Math.cos(th) * TAIL) / PXM, by = py - (Math.sin(th) * TAIL) / PXM;
          const steps = Math.max(2, Math.round((Math.hypot(bx - ax, by - ay) * PXM) / 6));
          const rot = -Math.atan2(by - ay, bx - ax);
          for (let s = 1; s < steps; s++) G.draw(g, '-', 'ink-3', X(ax + ((bx - ax) * s) / steps), Y(ay + ((by - ay) * s) / steps), { alpha: 0.85, rot });
          G.text(g, `${Math.round(pw * 100)}%`, pw > 0.94 ? 'accent' : 'ink-3', X(px) - 14 * D, Y(py) - 40 * D, {});
        }
      }
    }
    const above = Y(py) < 20 * D;
    drawPlane(g, X(px), above ? 30 * D : Y(py), th, 1, 1);
    if (above) G.text(g, `↑ ${Math.round(py)} m`, 'ink-3', X(px) + 44 * D, 30 * D, {});
  }
  function drawPlane(g, x, y, th, alpha = 1, scale = 1) {
    scale *= W < 640 ? 0.82 : 1;
    const c = Math.cos(-th), s = Math.sin(-th);
    const ux = CW * dpr * scale, uy = CH * dpr * scale;
    for (const p of SPR) {
      const lx = p.c * ux, ly = p.r * uy;
      G.draw(g, p.ch, p.crease ? 'ink' : 'ink-2', x + lx * c - ly * s, y + lx * s + ly * c, { rot: -th, alpha, scale, size: 2 });
    }
  }

  /* ── the intro: the page you were reading folds into the plane ──
   * Every character on screen becomes a glyph where it stood. The sheet's top corners fold to its middle,
   * it folds in half along its length, turns nose first and flies down to the stack. */
  function startIntro(from) {
    const L = clamp(from.rect.left - SR.left, 0, W), T = clamp(from.rect.top - SR.top, 0, H);
    const R = clamp(from.rect.right - SR.left, 0, W), B = clamp(from.rect.bottom - SR.top, 0, H);
    const sw = Math.max(80, R - L), shh = Math.max(80, B - T);
    const parts = [];
    for (const it of from.texts) {
      const x0 = it.left - SR.left - L, v = it.top - SR.top + it.height / 2 - T;
      const n = it.text.length;
      if (!n || v < 0 || v > shh) continue;
      const step = it.width / n;
      for (let i = 0; i < n; i++) {
        const c = it.text[i];
        if (c !== ' ' && G.has(c)) parts.push({ u: x0 + (i + 0.5) * step, v, ch: c, tone: it.tone, size: it.size || 1 });
      }
    }
    // the sheet itself: a dotted edge and a faint grain, so it reads as paper (thinned when the page is
    // dense, so the fold stays cheap; the words themselves are never dropped)
    const paper = [];
    for (let x = 0; x <= sw; x += 9) paper.push({ u: x, v: 0, ch: '·', tone: 'ink-3' }, { u: x, v: shh, ch: '·', tone: 'ink-3' });
    for (let y = 11; y < shh; y += 11) paper.push({ u: 0, v: y, ch: '·', tone: 'ink-3' }, { u: sw, v: y, ch: '·', tone: 'ink-3' });
    for (let y = 33, k = 0; y < shh - 11; y += 44, k++) for (let x = 21 + (k % 2) * 28; x < sw - 7; x += 56) paper.push({ u: x, v: y, ch: '·', tone: 'ink-4' });
    // past ~1100 glyphs the fold costs frames: thin the words evenly if there are that many, the paper first
    const words0 = parts.length, wantWords = Math.min(words0, 1000), stepW = words0 / Math.max(1, wantWords);
    const kept = [];
    for (let i = 0; i < wantWords; i++) kept.push(parts[Math.floor(i * stepW)]);
    const room = Math.max(160, 1150 - kept.length), keep = Math.ceil(paper.length / room);
    for (let i = 0; i < paper.length; i += keep) kept.push(paper[i]);
    intro = { t: 0, dur: 1.02, L, T, W: sw, H: shh, parts: kept };
    phase = 'intro';
    sfx.play('flap', { pitch: 0.7 });
    later(() => sfx.play('flap', { pitch: 0.9 }), 300);
    later(() => sfx.play('whoosh', { pitch: 1.1, gain: 0.6 }), 650);
  }
  function endIntro() {
    intro = null;
    phase = 'ready';
    fx.burst(cx(0), cy(THROW.y + 0.5), { n: 12, chars: '✦·*', speed: 160 });
    sfx.play('pop', { pitch: 1.2 });
    game.open();
  }
  function drawIntro(g) {
    const I = intro, D = dpr, t = I.t;
    const fL = ease((t - 0.12) / 0.3), fR = ease((t - 0.18) / 0.3), half = ease((t - 0.48) / 0.24);
    const turn = ease((t - 0.7) / 0.26), gather = clamp((t - 0.9) / 0.14, 0, 1);
    const hw = I.W / 2, mx = I.L + hw;
    const endX = sx(0), endY = sy(THROW.y + 0.5);
    const k3 = 1 + ((84 / Math.max(120, I.H)) - 1) * turn;
    const a3 = (Math.PI / 2) * turn, c3 = Math.cos(a3), n3 = Math.sin(a3);
    // the crease's top end becomes the nose and flies to where the nose will be
    const apexX = mx + (endX + NOSE - mx) * turn, apexY = I.T + (endY - I.T) * turn;
    const R2 = Math.SQRT1_2;
    for (const p of I.parts) {
      let u = p.u, v = p.v, z = 0, back = false;
      // 1: the top corners fold down onto the middle, about 45° creases from the top centre
      if (u < hw && u + v < hw) {
        const sd = (u + v - hw) * R2, ph = Math.PI * fL, k = sd * (Math.cos(ph) - 1) * R2;
        u += k; v += k; z = -sd * Math.sin(ph); back = ph > Math.PI / 2;
      } else if (u > hw && u - v > hw) {
        const sd = (u - v - hw) * R2, ph = Math.PI * fR, k = sd * (Math.cos(ph) - 1) * R2;
        u += k; v -= k; z = sd * Math.sin(ph); back = ph > Math.PI / 2;
      }
      // 2: in half along its length, the right over the left
      if (u > hw) { const d = u - hw, ph = Math.PI * half; u = hw + d * Math.cos(ph); z += d * Math.sin(ph); if (ph > Math.PI / 2) back = !back; }
      // a little perspective about the sheet's middle
      const k = 1 + z * 0.0011;
      const x0 = mx + (u - hw) * k, y0 = I.T + I.H * 0.4 + (v - I.H * 0.4) * k;
      // 3: turn nose first, shrink, fly to the stack
      const rx = x0 - mx, ry = y0 - I.T;
      let x = apexX + (rx * c3 - ry * n3) * k3, y = apexY + (rx * n3 + ry * c3) * k3;
      // 4: what is left of the sheet gathers into the plane
      if (gather > 0) { x += (endX - x) * gather; y += (endY - y) * gather; }
      const alpha = (1 - gather) * (back ? 0.5 : 1) * clamp(t / 0.08, 0, 1);
      if (alpha <= 0.02) continue;
      G.draw(g, back ? '·' : p.ch, back ? 'ink-4' : p.tone, x * D, y * D, { alpha, rot: a3, scale: Math.max(0.6, k3 * k), size: p.size === 2 && turn < 0.4 ? 2 : 1 });
    }
    if (gather > 0) drawPlane(g, endX * D, endY * D, 0.12, gather, 0.8 + 0.2 * easeOut(gather));
  }

  return {
    open,
    /* build the stage now, hidden, so the first click only has to show it */
    prepare() { build(); },
    close() { if (phase === 'intro') finish(); else if (game && game.state !== 'idle') game.close(); },
    get isOpen() { return phase !== 'off'; },
    destroy() {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      if (!built) return;
      finish(true);
      game.destroy();
      drive.remove();
      timers.forEach((t) => clearTimeout(t));
      ro.disconnect();
      cv.destroy();
      stage.remove();
    },
  };
}
