/*
 * router.js: rooms, not one long page. Each path is a room; moving between
 * them morphs the stage underneath while the old room's text leaves and the
 * new room's arrives, in the direction you travelled. Real URLs, Back works,
 * and every room can be linked to directly.
 */

import { h, reduced } from './core/util.js';

export function createRouter({ rooms, ctx, onEnter }) {
  const byPath = new Map(rooms.map((r) => [r.path, r]));
  const main = document.getElementById('room');
  const norm = (p) => (p.replace(/\/+$/, '') || '/');
  let current = null, cleanup = null, token = 0;

  const indexOf = (r) => rooms.indexOf(r);
  const match = (path) => byPath.get(norm(path)) || null;

  async function show(room, { push = true, force = false, url = room.path } = {}) {
    if (!room || (room === current && !force)) return;
    const my = ++token;
    const dir = current ? Math.sign(indexOf(room) - indexOf(current)) || 1 : 0;
    if (push && location.pathname + location.search !== url) history.pushState({ room: room.id }, '', url);
    const old = main.querySelector('.view');
    try { cleanup?.(); } catch (e) { console.error(e); }
    cleanup = null;
    current = room;
    document.documentElement.dataset.room = room.id;
    document.title = room.title;

    const view = h('section', { class: `view v-${room.id} entering`, 'aria-label': room.label });
    view.style.setProperty('--dir', String(dir));
    ctx.dir = dir;
    try { cleanup = room.mount(view, ctx) || null; } catch (e) { console.error(e); }
    onEnter?.(room, dir);

    if (old && !reduced()) {
      old.style.setProperty('--dir', String(dir));
      old.classList.add('leaving');
      old.setAttribute('aria-hidden', 'true');
      old.inert = true;
      await new Promise((res) => setTimeout(res, 260));
      if (my !== token) { old.remove(); view.remove(); return; }
    }
    old?.remove();
    main.querySelectorAll('.view').forEach((v) => v !== view && v.remove());
    main.append(view);
    requestAnimationFrame(() => requestAnimationFrame(() => view.classList.remove('entering')));
    const focusEl = view.querySelector('[data-focus]') || main;
    if (old) focusEl.focus({ preventScroll: true });
  }

  function go(path, opts = {}) {
    const url = new URL(path, location.origin);
    const room = match(url.pathname);
    if (!room) { location.href = path; return; }
    show(room, { ...opts, url: url.pathname + url.search });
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
  window.addEventListener('popstate', () => show(match(location.pathname) || rooms[0], { push: false }));

  return {
    go,
    start() {
      // links into the old one-page site (/#writing, /#contact, ...), and browsers that cached its redirects there
      const LEGACY = { work: '/work', projects: '/work', research: '/research', writing: '/writing', blog: '/writing', resume: '/resume', now: '/now', contact: '/now', guestbook: '/guestbook' };
      const old = norm(location.pathname) === '/' && LEGACY[location.hash.slice(1)];
      if (old) history.replaceState(null, '', old);
      show(match(location.pathname) || rooms[0], { push: false, url: location.pathname + location.search });
    },
    get current() { return current; },
    step(k) { const i = indexOf(current); const r = rooms[(i + k + rooms.length) % rooms.length]; show(r, { url: r.path }); },
    match,
  };
}
