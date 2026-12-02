/*
 * router.js: rooms, not one long page. Each path is a room with a real URL.
 * Moving between rooms is one quick beat: the room you leave is pinned where
 * it was and fades out in 120 ms, the new one fades in, and its name flies
 * from the old title to the new one on the carry canvas. Each room keeps its
 * own scroll position, and Back works.
 */

import { h, reduced } from './core/util.js';

export function createRouter({ rooms, ctx, onEnter, carry }) {
  const byPath = new Map(rooms.map((r) => [r.path, r]));
  const main = document.getElementById('room');
  const norm = (p) => (p.replace(/\/+$/, '') || '/');
  const scrolls = new Map();
  let current = null, cleanup = null, token = 0, shownSearch = location.search;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  const indexOf = (r) => rooms.indexOf(r);
  const match = (path) => byPath.get(norm(path)) || null;

  function show(room, { push = true, force = false, url = room.path } = {}) {
    if (!room || (room === current && !force)) return;
    const my = ++token;
    const dir = current ? Math.sign(indexOf(room) - indexOf(current)) || 1 : 0;
    if (push && location.pathname + location.search !== url) history.pushState({ room: room.id }, '', url);
    if (current) scrolls.set(current.id, window.scrollY);
    shownSearch = location.search;

    // the room you are leaving: note its title plate, pin it in place, fade it out
    const old = main.querySelector('.view:not(.leaving)');
    const from = old && carry ? carry.measure(old) : null;
    try { cleanup?.(); } catch (e) { console.error(e); }
    cleanup = null;
    if (old) {
      old.style.setProperty('--leave-top', `${-window.scrollY}px`);
      old.classList.add('leaving');
      old.setAttribute('aria-hidden', 'true');
      old.inert = true;
      setTimeout(() => old.remove(), reduced() ? 0 : 140);
    }

    current = room;
    document.documentElement.dataset.room = room.id;
    document.title = room.title;
    ctx.dir = dir;

    const view = h('section', { class: `view v-${room.id}${old ? ' entering' : ''}`, 'aria-label': room.label });
    main.append(view);
    try { cleanup = room.mount(view, ctx) || null; } catch (e) { console.error(e); }
    onEnter?.(room, dir);
    if (!old) { window.scrollTo(0, scrolls.get(room.id) || 0); return; }

    // the new room's first layout happens on the next frame, not inside the click: restore its
    // scroll, find its title plate, start the carry, fade it in
    requestAnimationFrame(() => {
      if (my !== token) return;
      window.scrollTo(0, scrolls.get(room.id) || 0);
      const to = carry ? carry.measure(view) : null;
      // focus first: the flight hides the plate, and the plate is usually what takes focus
      (view.querySelector('[data-focus]') || main).focus({ preventScroll: true });
      if (from && to && !reduced()) carry.fly(from, to);
      requestAnimationFrame(() => { if (my === token) view.classList.remove('entering'); });
    });
  }

  function go(path, opts = {}) {
    const url = new URL(path, location.origin);
    const room = match(url.pathname);
    if (!room) { location.href = path; return; }
    show(room, { ...opts, url: url.pathname + url.search + url.hash });
  }
  ctx.go = go;

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    const room = match(url.pathname);
    if (!room) return;
    // an in-page anchor (the skip link) is the browser's job
    if (url.hash && url.pathname === location.pathname && url.search === location.search) return;
    e.preventDefault();
    show(room, { url: url.pathname + url.search, force: room === current && url.search !== location.search });
  });
  window.addEventListener('popstate', () => {
    const room = match(location.pathname) || rooms[0];
    // Back between two states of one room (/work?b=a, /work?b=b) shows the other state
    show(room, { push: false, force: room === current && location.search !== shownSearch });
  });

  return {
    go,
    start() {
      // links into the old one-page site (/#writing, /#contact, ...), and browsers that cached its redirects there
      const LEGACY = { work: '/work', projects: '/work', research: '/research', writing: '/writing', blog: '/writing', resume: '/resume', now: '/now', contact: '/now', guestbook: '/guestbook' };
      const legacy = norm(location.pathname) === '/' && LEGACY[location.hash.slice(1)];
      if (legacy) history.replaceState(null, '', legacy);
      show(match(location.pathname) || rooms[0], { push: false, url: location.pathname + location.search });
    },
    get current() { return current; },
    step(k) { const i = indexOf(current); const r = rooms[(i + k + rooms.length) % rooms.length]; show(r, { url: r.path }); },
    match,
  };
}
