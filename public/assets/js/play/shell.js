/*
 * play/shell.js: the arcade frame every game on the site shares, so the four
 * games feel like one arcade. There is no start button and no start card:
 * poking the thing is the start, so open() begins a round at once. A game
 * supplies its canvas and its rules; the shell supplies the score HUD and its
 * x, a hint for a moment as the round starts, pause when the tab hides, and
 * the result: the score and your best, with confetti for a new one. The result
 * fades back to the room by itself unless you go again (a tap, Space, Enter,
 * or poking the thing again). The way out is the x, Esc, or just waiting.
 *
 *   const game = gameShell(host, {
 *     id: 'keepy',                       // best score key: localStorage best:<id>
 *     title: 'keepy-uppy',               // names the x and the round for screen readers
 *     how: 'tap it to bump it up',       // shows for a moment as a round starts ('' for none)
 *     unit: 'bumps',                     // or format: (n) => `${n} m`
 *     lowerIsBetter: false,
 *     onStart(api) {},                   // reset and begin (also every round after the first)
 *     onStop(api) {},                    // left the game: put the room back
 *     onPause(api) {}, onResume(api) {}, // optional
 *   });
 *   game.open()        start now (call when the ASCII is poked); on a result it goes again
 *   game.score(n)      set the live score (the HUD pops)
 *   game.score(n, { quiet: true })   set it without the pop, for a score that climbs every frame
 *   game.over({ score, line })   end a round: the result (line: one short sentence)
 *   game.say(text)     a word that floats up from the middle of host ("combo x3")
 *   game.close()       leave (also the x, Esc, and the result fading out)
 *   game.state         'idle' | 'play' | 'pause' | 'over'
 *   game.destroy()     room cleanup: closes without calling onStop twice
 *
 * host must be positioned (relative/absolute/fixed): the shell adds one overlay
 * layer inside it. During play the overlay passes every pointer event through
 * to your canvas except on the x; on a result or a pause it takes the tap.
 */

import { h, reduced, fine } from '../core/util.js';
import { fx } from '../ui/fx.js';
import { sfx } from '../ui/sfx.js';
import { kick } from '../ui/press.js';

const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const RESULT_MS = 5200; // how long a result stays before the room comes back by itself

export function readBest(id) {
  try { const v = Number(localStorage.getItem(`best:${id}`)); return Number.isFinite(v) && localStorage.getItem(`best:${id}`) != null ? v : null; } catch { return null; }
}

export function gameShell(host, { id, title, how = '', unit = '', format = null, lowerIsBetter = false, onStart, onStop, onPause, onResume } = {}) {
  // (one floor, two floors: a plural unit loses its s at exactly one)
  const fmt = format || ((n) => { const r = Math.round(n); const u = unit && r === 1 && unit.endsWith('s') ? unit.slice(0, -1) : unit; return `${r.toLocaleString('en-US')}${u ? ` ${u}` : ''}`; });
  let state = 'idle', score = 0, best = readBest(id), opener = null, dead = false, overAt = 0, resT = 0, howT = 0;
  const better = (a, b) => (b == null ? true : lowerIsBetter ? a < b : a > b);
  // the result holds for a beat: the key or tap that ended a round must not start the next
  const settled = () => state !== 'over' || performance.now() - overAt > 650;
  // keys typed into the command palette (open over a game) are the palette's
  const inPalette = (e) => !!e.target?.closest?.('[data-cmdk]');

  const nScore = h('b', { class: 'gs-n', text: '0' });
  const nBest = h('span', { class: 'gs-b' });
  const xBtn = h('button', { class: 'icon-btn gs-x', type: 'button', 'aria-label': `Close ${title}`, html: X_SVG });
  const hud = h('div', { class: 'gs-hud' }, h('span', { class: 'gs-sc' }, nScore, nBest), xBtn);

  const rKick = h('p', { class: 'kicker gs-rk' });
  const rScore = h('p', { class: 'gs-rn' });
  const rLine = h('p', { class: 'gs-rl' });
  const rHint = h('p', { class: 'gs-rh' });
  const res = h('div', { class: 'gs-res glass', 'aria-hidden': 'true' }, rKick, rScore, rLine, rHint);
  const tip = h('p', { class: 'gs-how', 'aria-hidden': 'true' });
  const count = h('div', { class: 'gs-count', 'aria-hidden': 'true' });
  const said = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const layer = h('div', { class: 'gs', 'data-state': 'idle', hidden: true }, hud, res, tip, count, said);
  host.append(layer);

  const setState = (s) => { state = s; layer.dataset.state = s; };
  const paintBest = () => { nBest.textContent = best != null ? `best ${fmt(best)}` : ''; };
  paintBest();

  function hint() {
    clearTimeout(howT);
    if (!how) return;
    tip.textContent = how;
    tip.classList.remove('on'); void tip.offsetWidth; tip.classList.add('on');
    howT = setTimeout(() => tip.classList.remove('on'), 2600);
  }

  /* a round: from the first poke, and again from a result */
  function begin() {
    clearTimeout(resT);
    score = 0; nScore.textContent = fmt(0).replace(/\s.*$/, '');
    setState('play');
    hint();
    sfx.play('coin', { gain: 0.7 });
    onStart?.(api);
    if (document.hidden) pause(); // started in a tab that is already hidden: wait for the player
  }

  const api = {
    get state() { return state; },
    get best() { return best; },
    host,
    open() {
      if (dead) return;
      if (state === 'over') { if (settled()) begin(); return; }
      if (state !== 'idle') return;
      opener = document.activeElement;
      layer.hidden = false;
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('visibilitychange', onVis);
      document.addEventListener('focusin', onFocusIn);
      window.addEventListener('popstate', onPop);
      begin();
    },
    score(n, { quiet = false } = {}) {
      if (state !== 'play') return;
      if (n === score) return;
      score = n;
      nScore.textContent = fmt(n).replace(/\s.*$/, '');
      if (!quiet) kick(nScore, { s: 1.22 });
    },
    over({ score: sc = score, line = '' } = {}) {
      if (state !== 'play' && state !== 'pause') return;
      score = sc;
      setState('over');
      overAt = performance.now();
      count.textContent = '';
      clearTimeout(howT); tip.classList.remove('on');
      const fresh = better(sc, best) && (lowerIsBetter || sc > 0);
      if (fresh) {
        best = sc;
        try { localStorage.setItem(`best:${id}`, String(sc)); } catch { /* private mode */ }
        const r = host.getBoundingClientRect();
        fx.confetti(r.left + r.width / 2, r.top + r.height * 0.45);
        sfx.play('win');
      } else sfx.play('lose');
      paintBest();
      rKick.textContent = fresh ? 'new best' : best != null ? `best ${fmt(best)}` : 'game over';
      rScore.textContent = fmt(sc);
      rLine.textContent = line;
      rHint.textContent = fine() ? 'click or press space to go again' : 'tap to go again';
      res.classList.remove('gs-in'); void res.offsetWidth; res.classList.add('gs-in');
      said.textContent = `${title}: ${fmt(sc)}.${fresh ? ' A new best.' : ''} Press Space to go again, or Escape to leave.`;
      // nobody goes again: the room comes back by itself
      clearTimeout(resT);
      resT = setTimeout(() => { if (state === 'over') api.close(); }, RESULT_MS);
    },
    say(text, { color = 'accent' } = {}) {
      const r = host.getBoundingClientRect();
      fx.pop(r.left + r.width / 2, r.top + r.height * 0.32, text, { color });
    },
    close() {
      if (state === 'idle') return;
      clearTimeout(resT); clearTimeout(howT);
      setState('idle');
      layer.hidden = true;
      count.textContent = '';
      tip.classList.remove('on');
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('popstate', onPop);
      onStop?.(api);
      // a game the URL opened (?play=...) is over now: a reload or Back shows the room, not the game again
      try {
        const q = new URLSearchParams(location.search);
        if (q.has('play')) { q.delete('play'); const s = q.toString(); history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`); }
      } catch { /* history is not ours to change */ }
      if (!dead && opener?.isConnected && opener !== document.body) opener.focus?.({ preventScroll: true });
    },
    destroy() {
      if (dead) return;
      const was = state;
      dead = true;
      clearTimeout(resT); clearTimeout(howT);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('popstate', onPop);
      if (was !== 'idle') { try { onStop?.(api); } catch (e) { console.error(e); } }
      layer.remove();
    },
  };

  function pause() {
    if (state !== 'play') return;
    setState('pause');
    count.textContent = 'paused';
    onPause?.(api);
  }
  function resume() {
    if (state !== 'pause') return;
    count.textContent = '';
    setState('play');
    onResume?.(api);
  }
  function onVis() { if (document.hidden) pause(); }
  // the palette opened over a round: hold the round until the player is back
  function onFocusIn(e) { if (state === 'play' && inPalette(e)) pause(); }
  // Back while a game is up: the game goes (a new room, if Back left this one, has already unmounted it)
  function onPop() { if (state !== 'idle') api.close(); }
  /* Esc leaves; Enter or Space goes again from a result and resumes a pause. A key the shell uses stops
   * here, so a game's own key handler never also acts on it (a resume is not a throw). */
  function onKey(e) {
    if (inPalette(e)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (!settled()) { take(); return; }
    const onControl = !!e.target.closest?.('button, a, input, textarea, select, [contenteditable]');
    if (state === 'over' && (!onControl || e.target === opener)) { take(); if (!e.repeat) begin(); return; }
    if (state === 'pause' && !onControl) { take(); if (!e.repeat) resume(); }
  }

  xBtn.addEventListener('click', () => api.close());
  // a tap on the result goes again; a tap on the pause resumes
  layer.addEventListener('click', (e) => {
    // (a click on the arcade's own layer never reaches the room under it: a map that read it as a
    // click on the sea would start the game again)
    e.stopPropagation();
    if (e.target.closest('.gs-x')) return;
    if (state === 'over' && settled()) begin();
    else if (state === 'pause') resume();
  });

  return api;
}
