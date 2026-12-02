/*
 * router.js: rooms, not one long page. Each path is a room with a real URL.
 * Moving between rooms is one quick beat: the room you leave is pinned where
 * it was and fades out in 120 ms, the new one fades in, and its name flies
 * from the old title to the new one on the carry canvas. Each room keeps its
 * own scroll position, and Back works.
 */

import { h, reduced } from './core/util.js';

/* rooms that were merged into others: their old paths land on the part of the room that holds them */
const ALIASES = { '/research': '/writing#papers', '/resume': '/work#timeline', '/guestbook': '/now#guestbook', '/index': '/' };

export function createRouter({ rooms, ctx, onEnter, carry }) {
  const byPath = new Map(rooms.map((r) => [r.path, r]));
  const main = document.getElementById('room');
  const norm = (p) => (p.replace(/\/+$/, '') || '/');
  const scrolls = new Map();
  let current = null, cleanup = null, token = 0, shownSearch = location.search;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  const indexOf = (r) => rooms.indexOf(r);
  /* the room's state in a query (?b=, ?paper=...): ?play= only opens a game, and a closed game takes it away */
  const stateOf = (search) => { const q = new URLSearchParams(search); q.delete('play'); q.sort(); return q.toString(); };
  const match = (path) => byPath.get(norm(path)) || null;
  /* an old path (and its query) as the merged room's URL, or null */
  const alias = (pathname, search = '') => {
    const to = ALIASES[norm(pathname)];
    if (!to) return null;
    const [p, hash] = to.split('#');
    return { path: p, url: `${p}${search}${hash ? `#${hash}` : ''}` };
  };
  /* after a room mounts: the part of it a #hash names, if it has one */
  // a part named by a link that a room may not draw (yet): land on the part that holds it
  const PART_OF = { sign: 'guestbook' };
  const target = (view, hash) => {
    if (!view || !hash || hash.length < 2) return null;
    try {
      const id = decodeURIComponent(hash.slice(1));
      return view.querySelector(`#${CSS.escape(id)}`) || (PART_OF[id] ? view.querySelector(`#${PART_OF[id]}`) : null);
    } catch { return null; }
  };

  function show(room, { push = true, force = false, url = room.path } = {}) {
    if (!room || (room === current && !force)) return;
    const my = ++token;
    const dir = current ? Math.sign(indexOf(room) - indexOf(current)) || 1 : 0;
    if (push && location.pathname + location.search + location.hash !== url) history.pushState({ room: room.id }, '', url);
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
    const hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
    const land = () => {
      const t = target(view, hash);
      if (t) t.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, scrolls.get(room.id) || 0);
    };
    if (!old) { requestAnimationFrame(() => { if (my === token) land(); }); return; }

    // the new room's first layout happens on the next frame, not inside the click: restore its
    // scroll (or go to the part the URL names), find its title plate, start the carry, fade it in
    requestAnimationFrame(() => {
      if (my !== token) return;
      land();
      const to = carry ? carry.measure(view) : null;
      // focus first: the flight hides the plate, and the plate is usually what takes focus
      (view.querySelector('[data-focus]') || main).focus({ preventScroll: true });
      if (from && to && !reduced()) carry.fly(from, to);
      requestAnimationFrame(() => { if (my === token) view.classList.remove('entering'); });
    });
  }

  function go(path, opts = {}) {
    const url = new URL(path, location.origin);
    const a = alias(url.pathname, url.search);
    if (a) { show(match(a.path), { ...opts, force: true, url: a.url }); return; }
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
    const al = alias(url.pathname, url.search);
    const room = al ? match(al.path) : match(url.pathname);
    if (!room) return;
    const dest = al ? al.url : url.pathname + url.search + url.hash;
    const [dPath, dHash = ''] = dest.split('#');
    // a #part of the room you are in: scroll there (the skip link stays the browser's job)
    if (room === current && dHash && dPath === location.pathname + location.search) {
      if (a.classList.contains('skip')) return;
      const t = target(document.querySelector('.view:not(.leaving)'), `#${dHash}`);
      if (t) {
        e.preventDefault();
        history.pushState({ room: room.id }, '', dest);
        t.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
      }
      return;
    }
    e.preventDefault();
    show(room, { url: dest, force: room === current && dPath !== location.pathname + location.search });
  });
  window.addEventListener('popstate', () => {
    const al = alias(location.pathname, location.search);
    if (al) history.replaceState(null, '', al.url);
    const room = match(location.pathname) || rooms[0];
    if (room === current && stateOf(location.search) === stateOf(shownSearch)) {
      // another part of the same room (/now <-> /now#guestbook): go to it
      shownSearch = location.search;
      const t = target(main.querySelector('.view:not(.leaving)'), location.hash);
      const behavior = reduced() ? 'auto' : 'smooth';
      if (t) t.scrollIntoView({ block: 'start', behavior }); else window.scrollTo({ top: 0, behavior });
      return;
    }
    // Back between two states of one room (/work?b=a, /work?b=b) shows the other state
    show(room, { push: false, force: room === current, url: location.pathname + location.search + location.hash });
  });

  return {
    go,
    start() {
      // links into the old one-page site (/#writing, /#contact, ...), and browsers that cached its redirects there
      const LEGACY = { work: '/work', projects: '/work', research: '/writing#papers', writing: '/writing', blog: '/writing', resume: '/work#timeline', now: '/now', contact: '/now', guestbook: '/now#guestbook' };
      const legacy = norm(location.pathname) === '/' && LEGACY[location.hash.slice(1)];
      if (legacy) history.replaceState(null, '', legacy);
      const al = alias(location.pathname, location.search);
      if (al) history.replaceState(null, '', al.url);
      show(match(location.pathname) || rooms[0], { push: false, url: location.pathname + location.search + location.hash });
    },
    get current() { return current; },
    step(k) { const i = indexOf(current); const r = rooms[(i + k + rooms.length) % rooms.length]; show(r, { url: r.path }); },
    match,
  };
}
