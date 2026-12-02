/*
 * app.js: camr.one, booted. A fixed frame, seven rooms that each lay
 * themselves out their own way, the room name carried from one to the next,
 * a new palette every visit, and a live connection to everyone else here.
 */

import { Stage } from './stage/stage.js';
import { cells } from './stage/cells.js';
import { AsciiCanvas, resetAtlases } from './field/engine.js';
import { CELL_FONT } from './stage/cells.js';
import { syncEngineTheme, setFavicon, initThemeToggle } from './theme/palettes.js';
import { createRouter } from './router.js';
import { ROOMS } from './rooms/index.js';
import { initLive, live } from './data/live.js';
import { initFrame, initHere, initRoomKeys, initPalette, initSound } from './ui/chrome.js';
import { initPress } from './ui/press.js';
import { fx } from './ui/fx.js';
import { sfx } from './ui/sfx.js';
import { createCarry } from './ui/carry.js';
import { initPeers } from './ui/peers.js';
import { initInteractions } from './ui/interactions.js';
import { RESUME, EMAIL, SOCIALS } from './content/site.js';
import { copy } from './core/util.js';

const FONTS = ['22px "Departure Mono"', '100px "Redaction 35"', '16px "Schibsted Grotesk"', '24px "Redaction"', 'italic 24px "Redaction"'];

async function boot() {
  // a short wait so the first frame draws in the real faces; never longer than half a second
  let fontsIn = false;
  const ready = Promise.all(FONTS.map((f) => document.fonts.load(f))).then(() => { fontsIn = true; }, () => {});
  await Promise.race([ready, new Promise((r) => setTimeout(r, 500))]);
  const late = !fontsIn;

  syncEngineTheme();
  const stage = new Stage(document.getElementById('stage'));
  window.__stage = stage;
  const ctx = { stage, cells, get small() { return window.matchMedia('(max-width: 760px)').matches; } };
  const carry = createCarry(document.querySelector('[data-carry]'));
  let setNav = () => {};
  let tapAt = null;
  document.addEventListener('pointerdown', (e) => {
    const a = e.target.closest?.('a[href]');
    if (a && a.origin === location.origin) tapAt = { x: e.clientX, y: e.clientY, t: performance.now() };
  }, { passive: true, capture: true });
  let peers = null;
  const router = createRouter({
    rooms: ROOMS,
    ctx,
    carry,
    onEnter: (room) => {
      setNav(room);
      // a room change you clicked sends a ring of glyphs out from where you clicked
      if (tapAt && performance.now() - tapAt.t < 700) fx.wave(tapAt.x, tapAt.y);
      tapAt = null;
      sfx.play('whoosh', { gain: 0.7 });
      peers?.clear();
      stage.active(room.id === 'home');
      setFavicon({ room: room.id === 'home' ? 'c' : room.id });
      live.setPage(room.path);
    },
  });
  setNav = initFrame(ROOMS, router);
  initThemeToggle(document.querySelector('[data-theme-toggle]'));
  initSound(sfx);
  initPress();
  initHere();
  initRoomKeys(ROOMS, router);
  initPalette(() => [
    ...ROOMS.map((r) => ({ group: 'Rooms', label: r.label, hint: String(ROOMS.indexOf(r) + 1), icon: r.numeral, top: true, run: () => router.go(r.path) })),
    { group: 'Do', label: 'Copy my email', hint: EMAIL, icon: '@', top: true, run: () => copy(EMAIL, `${EMAIL} copied`) },
    { group: 'Do', label: 'Open the CV (PDF)', hint: 'Google Drive', icon: '↗', top: true, run: () => window.open(RESUME.view, '_blank', 'noopener') },
    { group: 'Do', label: 'Switch light and dark', icon: '◐', top: true, run: () => document.querySelector('[data-theme-toggle]').click() },
    { group: 'Do', label: sfx.on ? 'Sound off' : 'Sound on', icon: '♪', run: () => sfx.toggle() },
    { group: 'Do', label: 'A new palette', hint: 'reload', icon: '✳', run: () => location.reload() },
    ...ROOMS.flatMap((r) => (r.commands ? r.commands((p, o) => router.go(p, o)) : [])),
    ...SOCIALS.map((s) => ({ group: 'Elsewhere', label: s.label, icon: '↗', run: () => window.open(s.href, '_blank', 'noopener') })),
  ]);
  initInteractions({ router });
  peers = initPeers();

  router.start();
  initLive(router.current?.path || '/');

  // if the faces arrived after the first frame, redraw every cell atlas in them
  if (late) ready.then(() => { resetAtlases(); window.dispatchEvent(new CustomEvent('themechange', { detail: syncEngineTheme() })); });

  // draw the 7 x 11 glyph atlas the rooms share while nothing else is happening, so the first
  // cell canvas a room opens doesn't pay for it (and again after a theme change)
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  const warm = () => { const c = document.createElement('canvas'); const e = new AsciiCanvas(c, { cellW: 7, cellH: 11, webgl: false, font: CELL_FONT }); e.resize(70, 110); e.atlas(); };
  idle(warm);
  window.addEventListener('themechange', () => idle(warm));
}

boot();
