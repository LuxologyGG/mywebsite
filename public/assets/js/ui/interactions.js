/*
 * interactions.js: small things with no buttons.
 *
 *  - leave the tab and it dozes off (title and favicon); come back and it wakes
 *  - sit still and the chrome fades; sit still longer and the stage dims to sleep
 *  - type a room's name anywhere to go there
 *  - up up down down left right left right b a: the palettes cycle, then settle
 *  - after midnight your time, a quiet "still up?"
 *  - a note in the console for the curious
 */

import { toast, reduced } from '../core/util.js';
import { PALETTES, syncEngineTheme, setFavicon } from '../theme/palettes.js';
import { live } from '../data/live.js';

export function initInteractions({ rooms, router, stage }) {
  const root = document.documentElement;

  // ── tab away ──
  let wake = 0;
  document.addEventListener('visibilitychange', () => {
    const base = router.current?.title || 'Camron Farjami';
    clearTimeout(wake);
    if (document.hidden) {
      document.title = '(-_-) zz · camr.one';
      setFavicon({ away: true });
    } else {
      document.title = '(o_o) welcome back';
      setFavicon({ away: false, ping: false });
      wake = setTimeout(() => { document.title = router.current?.title || base; }, 1800);
    }
  });
  live.on((type) => { if (type === 'join' && document.hidden) setFavicon({ ping: true }); });

  // ── idle: fade, then sleep ──
  let idleT = 0, sleepT = 0;
  const poke = () => {
    if (root.classList.contains('asleep')) stage.setSleep(false);
    root.classList.remove('idle', 'asleep');
    clearTimeout(idleT); clearTimeout(sleepT);
    idleT = setTimeout(() => root.classList.add('idle'), 7000);
    sleepT = setTimeout(() => { root.classList.add('asleep'); stage.setSleep(true); }, 60000);
  };
  ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, poke, { passive: true }));
  poke();

  // ── words and codes ──
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let seq = [], typed = '', typedAt = 0;
  const words = rooms.filter((r) => r.label.length >= 4).map((r) => [r.label, r.path]);
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, [contenteditable]')) return;
    seq = [...seq, e.key].slice(-KONAMI.length);
    if (KONAMI.every((k, i) => (seq[i] || '').toLowerCase() === k.toLowerCase())) { seq = []; party(); return; }
    if (!/^[a-z]$/i.test(e.key)) return;
    const now = performance.now();
    typed = ((now - typedAt > 1600 ? '' : typed) + e.key.toLowerCase()).slice(-16);
    typedAt = now;
    const hit = words.find(([w]) => typed.endsWith(w));
    if (hit && hit[1] !== router.current?.path) { typed = ''; router.go(hit[1]); }
  });

  function party() {
    if (reduced()) { toast('↑↑↓↓←→←→ b a'); return; }
    toast('party mode');
    let k = 0;
    const tick = setInterval(() => {
      root.dataset.palette = PALETTES[k++ % PALETTES.length];
      const name = syncEngineTheme();
      window.dispatchEvent(new CustomEvent('themechange', { detail: name }));
      if (k > PALETTES.length * 2) {
        clearInterval(tick);
        const p = PALETTES[Math.floor(Math.random() * PALETTES.length)];
        root.dataset.palette = p;
        try { localStorage.setItem('palette', p); } catch { /* */ }
        const n2 = syncEngineTheme();
        window.dispatchEvent(new CustomEvent('themechange', { detail: n2 }));
        setFavicon({});
        toast(`settled on ${p}`);
      }
    }, 260);
  }

  // ── still up? ──
  const hr = new Date().getHours();
  if (hr >= 0 && hr < 5) setTimeout(() => toast('still up? same, probably'), 2600);

  // ── for the curious ──
  const css = 'font-family: ui-monospace, Menlo, monospace; color: #888';
  console.log('%c\n   ·  ·  ·\n  · camr.one ·\n   ·  ·  ·\n\n  every room is a plate. try typing a room\'s name,\n  or ↑ ↑ ↓ ↓ ← → ← → b a.\n  built by hand, no frameworks.  camron@camr.one\n', css);
}
