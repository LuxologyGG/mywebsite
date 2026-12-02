/*
 * home/keepy.js: keepy-uppy, with whatever is on the field today as the ball.
 *
 * Click the pet and it floats up to the middle while the start card is up.
 * Then gravity comes on: tap it to bump it back up (it goes sideways by where
 * you hit it, off-centre taps spin it), the walls and the ceiling bounce, the
 * floor ends the round. Score is bumps. Quick bumps in a row build a streak
 * (a rising note each time), and gravity grows a little with every bump, so
 * the rhythm keeps getting faster. Every bump throws glyphs, ripples the
 * field and kicks the score. Esc or the x puts the pet back to wandering.
 *
 * The chrome (start card, 3-2-1, HUD, pause, game over, best) is play/shell.js.
 */

import { gameShell } from '../../play/shell.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { addSurface } from '../../field/loop.js';
import { reduced, fine } from '../../core/util.js';
import { clamp, mix } from '../../field/sdf.js';
import { red } from '../../field/engine.js';

const LINES = [
  [0, 'it slipped. happens to the best of us.'],
  [1, 'a warm-up. go again.'],
  [5, 'solid hands.'],
  [12, 'now we’re juggling.'],
  [25, 'the floor is getting nervous.'],
  [45, 'ok, that’s unreasonably good.'],
];
const lineFor = (n) => LINES.reduce((out, [min, s]) => (n >= min ? s : out), LINES[0][1]);

export function keepy(arena, scene, { stage, on = {} } = {}) {
  let bumps = 0, streak = 0, lastBump = -9, hitT = -9, clock = 0, g = 1, g0 = 1, overT = 0, danger = 0;
  const emit = (type, data) => { try { on[type]?.(data); } catch (err) { console.error(err); } };

  const game = gameShell(arena, {
    id: 'keepy',
    title: 'keepy-uppy',
    how: fine() ? 'click it or press space to bump it up. walls bounce, the floor wins.' : 'tap it to bump it up. walls bounce, the floor wins.',
    unit: 'bumps',
    onStart: start,
    onStop: stop,
    onPause() { emit('pause'); },
  });

  // reduced motion: the stage draws only on demand, so the game draws it while the ball moves (the
  // 3-2-1, the round, and a moment after a card comes up while it settles), then rests
  let drawnState = '', settleUntil = 0;
  const drive = addSurface(arena, () => {
    const s = game.state;
    if (s === 'idle') return;
    const t = performance.now();
    if (s !== drawnState) { drawnState = s; settleUntil = t + 1200; }
    if (s === 'count' || s === 'play' || t < settleUntil) stage.redraw();
  }, { fps: 60 });
  drive.pause();

  /* the card is up: wait just under it, bobbing. The 3-2-1: float up to where the round starts */
  let cardAt = null, cardState = '';
  const serve = {
    step(b, dt, t, st) {
      const A = scene.arena();
      if (game.state !== cardState) {
        cardState = game.state;
        const card = arena.querySelector('.gs-card');
        const r = cardState === 'card' && card ? card.getBoundingClientRect() : null;
        cardAt = r && r.height ? r : null;
      }
      const tx = (A.left + A.right) / 2;
      let ty = A.top + (A.bottom - A.top) * (scene.small ? 0.2 : 0.24);
      if (cardAt) ty = cardAt.bottom + b.rT + 26 + b.rT < A.bottom - 8 ? cardAt.bottom + b.rT + 26 : Math.max(A.top + b.rT, cardAt.top - b.rT - 20);
      ty += reduced() ? 0 : Math.sin(t * 2.3) * 7;
      const k = reduced() ? 60 : 34, c = reduced() ? 15 : 8.5;
      b.vx += ((tx - b.x) * k - b.vx * c) * dt;
      b.vy += ((ty - b.y) * k - b.vy * c) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.spin = 0;
      b.rot = mix(b.rot - Math.round(b.rot / (Math.PI * 2)) * Math.PI * 2, 0, 1 - Math.exp(-dt * 5));
      if (game.state === 'idle') scene.setController(null);
      emit('ball', b);
      st.wake();
    },
  };

  /* the round itself */
  const play = {
    step(b, dt, t, st) {
      if (game.state === 'pause') { emit('ball', b); return; }
      if (game.state !== 'play') return;
      clock += dt;
      const A = scene.arena();
      g = g0 * (1 + Math.min(1.15, bumps * 0.032));
      b.vy += g * dt;
      b.vx *= Math.exp(-dt * 0.22);
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.rot += b.spin * dt; b.spin *= Math.exp(-dt * 0.5);
      const r = b.r * 0.86;
      if (b.x < A.left + r) { b.x = A.left + r; if (b.vx < 0) wall(b, 1, 0, -b.vx, A.left + 2, b.y); b.vx = Math.abs(b.vx); }
      if (b.x > A.right - r) { b.x = A.right - r; if (b.vx > 0) wall(b, -1, 0, b.vx, A.right - 2, b.y); b.vx = -Math.abs(b.vx); }
      if (b.y < A.top + r) { b.y = A.top + r; if (b.vy < 0) { wall(b, 0, 1, -b.vy, b.x, A.top + 2); b.vy = Math.abs(b.vy) * 0.55; } }
      bonk(b);
      if (b.y > A.bottom - r) { lose(b, A); return; }
      // the floor glows as it gets close
      danger = mix(danger, b.vy > 0 ? clamp(1 - (A.bottom - r - b.y) / ((A.bottom - A.top) * 0.45), 0, 1) : 0, 1 - Math.exp(-dt * 10));
      floor(st, A, 0.18 + danger * 0.7);
      emit('ball', b);
      st.wake();
    },
    press(st, e, down, field) {
      if (!down || game.state !== 'play' || !field) return;
      bump(e);
    },
  };

  /* it landed: lie there, squashed, until "again" or "done" */
  const flat = {
    step(b, dt, t, st) {
      const A = scene.arena();
      b.vx *= Math.exp(-dt * 6); b.x += b.vx * dt;
      b.x = clamp(b.x, A.left + b.r * 0.86, A.right - b.r * 0.86);
      b.y = mix(b.y, A.bottom - b.r * 0.62, 1 - Math.exp(-dt * 14));
      b.spin = 0;
      floor(st, A, 0.5);
      if (game.state === 'count' || game.state === 'card') { scene.squash(0); scene.setController(serve); }
      emit('ball', b);
    },
  };

  /* the floor, as a dashed line in the accent that glows as the ball comes down */
  let floorLine = '';
  function floor(st, A, alpha) {
    const e = st.e;
    const row = Math.min(e.rows - 1, Math.floor(A.bottom / e.cellH) - 1);
    if (row < 0) return;
    if (floorLine.length !== e.cols) { floorLine = ''; for (let c = 0; c < e.cols; c++) floorLine += c % 3 === 1 ? '-' : ' '; }
    e.text(0, row, floorLine, red(0.85), alpha);
  }

  function wall(b, nx, ny, speed, x, y) {
    scene.impact(nx, ny, speed, x, y);
    b.spin += (ny ? b.vx : -b.vy) * 0.002 * (nx || ny);
  }

  /* the ball off the portrait's head */
  function bonk(b) {
    for (const o of on.obstacles?.() || []) {
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy) || 1, min = o.r + b.r * 0.8;
      if (d >= min) continue;
      const nx = dx / d, ny = dy / d;
      b.x = o.x + nx * min; b.y = o.y + ny * min;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        b.vx -= 1.75 * vn * nx; b.vy -= 1.75 * vn * ny;
        scene.impact(nx, ny, -vn, o.x + nx * o.r, o.y + ny * o.r);
        emit('bonk', -vn);
      }
    }
  }

  function bump(e) {
    const b = scene.body;
    const touch = e.pointerType === 'touch';
    const hr = b.r * 1.08 + (touch ? 36 : 12);
    const dx = b.x - e.clientX, dy = b.y - e.clientY;
    if (dx * dx + dy * dy > hr * hr) {
      // a miss: the field still notices
      scene.ripple(e.clientX, e.clientY, 1, 1.4);
      fx.burst(e.clientX, e.clientY, { n: 3, chars: '·.', color: 'dim', speed: 60, grav: 0 });
      sfx.play('tick', { pitch: 0.6, gain: 0.5 });
      return;
    }
    if (clock - hitT < 0.09) return; // two fingers on one tap count once
    hitT = clock;
    const A = scene.arena();
    const vUp = Math.sqrt(2 * g * (A.bottom - A.top) * 0.43);
    const side = clamp(dx / b.r, -1, 1); // tap its left side and it goes right
    const low = clamp(-dy / b.r, 0, 1);
    b.vy = -vUp * (1 + 0.08 * low);
    b.vx = clamp(b.vx * 0.45 + side * 560 + (Math.random() - 0.5) * 140, -1300, 1300);
    b.spin = b.spin * 0.35 + side * 9;
    const d = Math.hypot(dx, dy) || 1;
    scene.impact(dx / d, dy / d, 1500, e.clientX, e.clientY, { quiet: true });

    bumps++;
    streak = clock - lastBump < 0.9 ? streak + 1 : 1;
    lastBump = clock;
    game.score(bumps);
    if (streak >= 2) game.say(`streak x${streak}`);
    sfx.play('bounce', { pitch: 1 + Math.min(12, streak - 1) * 0.075, gain: 0.9 });
    if (streak >= 3) sfx.play('coin', { pitch: 1 + Math.min(8, streak - 3) * 0.06, gain: 0.5 });
    fx.burst(e.clientX, e.clientY, { n: streak >= 3 ? 11 : 7, chars: streak >= 3 ? '✦*+♥' : '*+·', speed: 170 + Math.min(10, streak) * 12 });
    scene.ripple(b.x, b.y + b.r * 0.5, 1.9 + Math.min(1.1, streak * 0.15), 2 + Math.min(0.6, streak * 0.1));
    emit('bump', { bumps, streak });
  }

  function lose(b, A) {
    const v = Math.max(700, b.vy);
    b.y = A.bottom - b.r * 0.86;
    b.vy = 0; b.vx *= 0.35; b.spin *= 0.2;
    scene.impact(0, -1, v * 1.6, b.x, A.bottom - 2, { big: true });
    sfx.play('thud');
    scene.setController(flat);
    scene.squash(0.34); // after the hand-over, which resets the squash: it lies there flattened
    const best = game.best;
    emit('lose', { bumps, best: best == null || bumps > best });
    clearTimeout(overT);
    overT = setTimeout(() => {
      // a hidden tab pauses the shell: the round is still over
      if (game.state !== 'play' && game.state !== 'pause') return;
      game.over({ score: bumps, line: lineFor(bumps) });
      if (bumps > 0 && (best == null || bumps > best)) emit('best', bumps);
    }, reduced() ? 250 : 700);
  }

  function start() {
    const b = scene.body;
    const A = scene.arena();
    bumps = 0; streak = 0; lastBump = -9; hitT = -9; clock = 0; danger = 0;
    g0 = 1.75 * (A.bottom - A.top);
    g = g0;
    scene.squash(0);
    b.vy = -260; b.vx = (Math.random() - 0.5) * 180; b.spin = (Math.random() - 0.5) * 2;
    scene.setController(play);
    emit('start');
  }

  /* keys: Space or up bumps it straight up from underneath */
  function onKey(e) {
    if (game.state !== 'play' || e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== ' ' && e.key !== 'ArrowUp') return;
    if (e.target.closest?.('button, a, input, textarea, select, [data-cmdk]')) return;
    e.preventDefault();
    const b = scene.body;
    bump({ clientX: b.x, clientY: b.y + b.r * 0.35, pointerType: 'key' });
  }

  function stop() {
    clearTimeout(overT);
    document.removeEventListener('keydown', onKey);
    scene.squash(0);
    scene.setController(null);
    drive.pause();
    stage.invalidate(); // with motion off nothing else would draw the field without the game
    emit('close');
  }

  return {
    game,
    get active() { return game.state !== 'idle'; },
    open() {
      if (game.state !== 'idle') return;
      scene.setController(serve);
      game.open();
      document.addEventListener('keydown', onKey);
      if (reduced()) drive.resume();
      emit('open');
    },
    destroy() {
      clearTimeout(overT);
      document.removeEventListener('keydown', onKey);
      game.destroy();
      drive.remove();
    },
  };
}
