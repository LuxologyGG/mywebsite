/*
 * app.js: camr.one, booted. One stage (the ASCII canvas that never reloads),
 * seven rooms on top of it, a new palette every visit, and a live connection
 * to everyone else who is here.
 */

import { Stage } from './stage/stage.js';
import { syncEngineTheme, setFavicon, initThemeToggle } from './theme/palettes.js';
import { createRouter } from './router.js';
import { ROOMS } from './rooms/index.js';
import { initLive, live } from './data/live.js';
import { initRoomsNav, initHere, initCursor, initRoomKeys, initPalette } from './ui/chrome.js';
import { initInteractions } from './ui/interactions.js';
import { RESUME, EMAIL, SOCIALS } from './content/site.js';
import { copy, clock } from './core/util.js';

async function boot() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load('12px "Geist Mono"'), document.fonts.load('100px "Instrument Serif"'), document.fonts.load('italic 100px "Instrument Serif"')]),
      new Promise((r) => setTimeout(r, 1400)),
    ]);
  } catch { /* fallback fonts */ }

  syncEngineTheme();
  const stage = new Stage(document.getElementById('stage'));
  window.__stage = stage;
  const ctx = { stage, get small() { return window.matchMedia('(max-width: 760px)').matches; } };
  let setNav = () => {};
  const router = createRouter({
    rooms: ROOMS,
    ctx,
    onEnter: (room) => {
      setNav(room);
      setFavicon({ room: room.id === 'home' ? 'c' : room.id });
      live.setPage(room.path);
      stage.clearPeers();
    },
  });
  setNav = initRoomsNav(ROOMS, router);
  initThemeToggle(document.querySelector('[data-theme-toggle]'));
  initHere();
  initCursor(stage);
  initRoomKeys(ROOMS, router);
  initPalette(() => [
    ...ROOMS.map((r) => ({ group: 'Rooms', label: r.label, hint: r.numeral, icon: '→', run: () => router.go(r.path) })),
    { group: 'Do', label: 'Switch light and dark', icon: '◐', run: () => document.querySelector('[data-theme-toggle]').click() },
    { group: 'Do', label: 'Copy my email', hint: EMAIL, icon: '@', run: () => copy(EMAIL, 'email copied') },
    { group: 'Do', label: 'Open the resume PDF', hint: 'Google Drive', icon: '↗', run: () => window.open(RESUME.view, '_blank', 'noopener') },
    { group: 'Do', label: 'A new palette', hint: 'reload', icon: '✳', run: () => location.reload() },
    ...ROOMS.flatMap((r) => (r.commands ? r.commands((p, o) => router.go(p, o)) : [])),
    ...SOCIALS.map((s) => ({ group: 'Elsewhere', label: s.label, icon: '↗', run: () => window.open(s.href, '_blank', 'noopener') })),
  ]);
  initInteractions({ rooms: ROOMS, router, stage });

  // other people's cursors, on the room you are both in
  live.on((type, data) => {
    if (type === 'cur') {
      const p = live.state.peers.get(data.id);
      if (data.x >= 0 && data.x <= 1 && data.y >= 0 && data.y <= 1) stage.setPeer(data.id, data.x, data.y, p ? clock(p.tz) : '');
    } else if (type === 'leave') stage.dropPeer(data);
  });

  router.start();
  initLive(router.current?.path || '/');
}

boot();
