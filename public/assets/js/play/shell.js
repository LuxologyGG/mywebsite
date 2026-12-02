/*
 * play/shell.js: the arcade frame every game on the site shares, so the four
 * games feel like one arcade. A game supplies its canvas and its rules; the
 * shell supplies the chrome: the start card, a 3-2-1, the score HUD, pause
 * when the tab hides, the game-over card with best score and confetti, and
 * the way out (the x, Esc, "done").
 *
 *   const game = gameShell(host, {
 *     id: 'keepy',                       // best score key: localStorage best:<id>
 *     title: 'keepy-uppy',
 *     how: 'tap it before it lands',     // one line on the start card
 *     unit: 'bumps',                     // or format: (n) => `${n} m`
 *     lowerIsBetter: false,
 *     onStart(api) {},                   // reset and begin (after the 3-2-1)
 *     onStop(api) {},                    // left the game: put the room back
 *     onPause(api) {}, onResume(api) {}, // optional
 *   });
 *   game.open()        show the start card over host (call when the ASCII is clicked)
 *   game.score(n)      set the live score (the HUD pops)
 *   game.score(n, { quiet: true })   set it without the pop, for a score that climbs every frame
 *   game.over({ score, line })   end a round: the game-over card (line: one short sentence)
 *   game.say(text)     a word that floats up from the middle of host ("combo x3")
 *   game.close()       leave (also the x, Esc and "done")
 *   game.state         'idle' | 'card' | 'count' | 'play' | 'pause' | 'over'
 *   game.destroy()     room cleanup: closes without calling onStop twice
 *
 * host must be positioned (relative/absolute/fixed): the shell adds one overlay
 * layer inside it. During play the overlay passes every pointer event through
 * to your canvas except on the x.
 */

import { h, reduced } from '../core/util.js';
import { fx } from '../ui/fx.js';
import { sfx } from '../ui/sfx.js';
import { kick } from '../ui/press.js';

const X_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

export function readBest(id) {
  try { const v = Number(localStorage.getItem(`best:${id}`)); return Number.isFinite(v) && localStorage.getItem(`best:${id}`) != null ? v : null; } catch { return null; }
}

export function gameShell(host, { id, title, how = '', unit = '', format = null, lowerIsBetter = false, onStart, onStop, onPause, onResume } = {}) {
  const fmt = format || ((n) => `${Math.round(n).toLocaleString('en-US')}${unit ? ` ${unit}` : ''}`);
  let state = 'idle', score = 0, best = readBest(id), opener = null, countT = 0, dead = false, overAt = 0;
  const better = (a, b) => (b == null ? true : lowerIsBetter ? a < b : a > b);
  // the game-over card holds for a beat: the key or tap that ended a round must not skip it
  const settled = () => state !== 'over' || performance.now() - overAt > 650;
  // keys typed into the command palette (open over a game) are the palette's
  const inPalette = (e) => !!e.target?.closest?.('[data-cmdk]');

  const nScore = h('b', { class: 'gs-n', text: '0' });
  const nBest = h('span', { class: 'gs-b' });
  const xBtn = h('button', { class: 'icon-btn gs-x', type: 'button', 'aria-label': `Close ${title}`, html: X_SVG });
  const hud = h('div', { class: 'gs-hud' }, h('span', { class: 'gs-sc' }, nScore, nBest), xBtn);

  const cTitle = h('h3', { class: 'gs-t', text: title });
  const cLine = h('p', { class: 'gs-l', text: how });
  const cBest = h('p', { class: 'gs-best' });
  const goBtn = h('button', { class: 'btn solid gs-go', type: 'button', 'data-burst': 'big' }, 'play', h('span', { class: 'arrow', 'aria-hidden': 'true', text: ' ▸' }));
  const quitBtn = h('button', { class: 'btn gs-quit', type: 'button' }, 'not now');
  const card = h('div', { class: 'gs-card', role: 'group', 'aria-label': title },
    h('p', { class: 'kicker gs-k', text: 'game' }), cTitle, cLine, cBest, h('div', { class: 'gs-row' }, goBtn, quitBtn));
  const count = h('div', { class: 'gs-count', 'aria-hidden': 'true' });
  const said = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const layer = h('div', { class: 'gs', 'data-state': 'idle', hidden: true }, hud, card, count, said);
  host.append(layer);

  const setState = (s) => { state = s; layer.dataset.state = s; };
  const paintBest = () => {
    nBest.textContent = best != null ? `best ${fmt(best)}` : '';
    cBest.textContent = best != null ? `your best: ${fmt(best)}` : 'no score yet';
  };
  paintBest();

  function showCard(kind, { score: sc = null, line = '' } = {}) {
    if (kind === 'start') {
      card.querySelector('.gs-k').textContent = 'game';
      cTitle.textContent = title; cLine.textContent = how;
      goBtn.firstChild.textContent = 'play'; quitBtn.textContent = 'not now';
    } else {
      card.querySelector('.gs-k').textContent = 'game over';
      cTitle.textContent = fmt(sc);
      cLine.textContent = line || how;
      goBtn.firstChild.textContent = 'again'; quitBtn.textContent = 'done';
    }
    paintBest();
    card.classList.remove('gs-in'); void card.offsetWidth; card.classList.add('gs-in');
    requestAnimationFrame(() => { if (!dead && (state === 'card' || state === 'over')) goBtn.focus({ preventScroll: true }); });
  }

  function countdown() {
    clearTimeout(countT);
    setState('count');
    score = 0; nScore.textContent = fmt(0).replace(/\s.*$/, '');
    const steps = reduced() ? ['go'] : ['3', '2', '1', 'go'];
    let i = 0;
    const next = () => {
      if (dead || state !== 'count') return;
      if (i >= steps.length) {
        count.textContent = ''; setState('play'); onStart?.(api);
        if (document.hidden) pause(); // the 3-2-1 ran out in a hidden tab: the round waits for you
        return;
      }
      count.textContent = steps[i];
      count.classList.remove('gs-tick'); void count.offsetWidth; count.classList.add('gs-tick');
      sfx.play(steps[i] === 'go' ? 'coin' : 'tick', { pitch: steps[i] === 'go' ? 1 : 0.9 + i * 0.05 });
      i++;
      countT = setTimeout(next, steps[i - 1] === 'go' ? 260 : 420);
    };
    next();
  }

  const api = {
    get state() { return state; },
    get best() { return best; },
    host,
    open() {
      if (dead) return;
      if (state !== 'idle') return;
      opener = document.activeElement;
      layer.hidden = false;
      setState('card');
      showCard('start');
      sfx.play('pop');
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('visibilitychange', onVis);
      document.addEventListener('focusin', onFocusIn);
      window.addEventListener('popstate', onPop);
    },
    start() { if (state === 'card' || state === 'over') countdown(); },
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
      const fresh = better(sc, best) && (lowerIsBetter || sc > 0);
      if (fresh) {
        best = sc;
        try { localStorage.setItem(`best:${id}`, String(sc)); } catch { /* private mode */ }
        const r = host.getBoundingClientRect();
        fx.confetti(r.left + r.width / 2, r.top + r.height * 0.45);
        sfx.play('win');
      } else sfx.play('lose');
      showCard('over', { score: sc, line: fresh ? `new best! ${line}`.trim() : line });
      said.textContent = `Game over: ${fmt(sc)}.${fresh ? ' A new best.' : ''}`;
    },
    say(text, { color = 'accent' } = {}) {
      const r = host.getBoundingClientRect();
      fx.pop(r.left + r.width / 2, r.top + r.height * 0.32, text, { color });
    },
    close() {
      if (state === 'idle') return;
      clearTimeout(countT);
      setState('idle');
      layer.hidden = true;
      count.textContent = '';
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('popstate', onPop);
      onStop?.(api);
      // a game the URL opened (?play=...) is over now: a reload or Back shows the room, not the card again
      try {
        const q = new URLSearchParams(location.search);
        if (q.has('play')) { q.delete('play'); const s = q.toString(); history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`); }
      } catch { /* history is not ours to change */ }
      if (!dead && opener?.isConnected) opener.focus?.({ preventScroll: true });
    },
    destroy() {
      if (dead) return;
      const was = state;
      dead = true;
      clearTimeout(countT);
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
  /* Esc leaves; Enter or Space starts from a card and resumes a pause. A key the shell uses stops here,
   * so a game's own key handler never also acts on it (a resume is not a throw). */
  function onKey(e) {
    if (inPalette(e)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); api.close(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (!settled()) { take(); return; }
    if (state === 'count') { if (!e.target.closest?.('button, a, input, textarea, select, [contenteditable]')) take(); return; }
    if ((state === 'card' || state === 'over') && e.target === document.body) { take(); if (!e.repeat) countdown(); return; }
    if (state === 'pause' && !e.target.closest?.('button, a')) { take(); if (!e.repeat) resume(); }
  }

  // a pointer click on "again" waits only for the card to arrive; a key (detail 0) waits the full beat
  goBtn.addEventListener('click', (e) => { if (state === 'over' && performance.now() - overAt < (e.detail ? 350 : 650)) return; countdown(); });
  quitBtn.addEventListener('click', () => api.close());
  xBtn.addEventListener('click', () => api.close());
  // tap anywhere on the scrim (not the card) also starts, the way arcade screens do
  layer.addEventListener('click', (e) => {
    // (a click that closes the game must not land on the room under it: a map that reads it as a
    // click on the sea would open the game again)
    e.stopPropagation();
    if (e.target !== layer) return;
    if ((state === 'card' || state === 'over') && settled()) countdown();
    else if (state === 'pause') resume();
  });

  return api;
}
