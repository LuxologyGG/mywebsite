/*
 * rooms/shared.js: small pieces every room uses. The room order lives here
 * too (rooms/index.js imports the rooms, so rooms cannot import it back).
 * Four rooms: home, work (with the timeline), writing (with the papers), now
 * (with the guestbook).
 */

import { h } from '../core/util.js';

export const ORDER = [
  { id: 'home', path: '/', label: 'home', numeral: 'I' },
  { id: 'work', path: '/work', label: 'work', numeral: 'II' },
  { id: 'writing', path: '/writing', label: 'writing', numeral: 'III' },
  { id: 'now', path: '/now', label: 'now', numeral: 'IV' },
];

/* The room's name, set as its title plate: the carry transition flies it to the next room. */
export function plate(text, { tag = 'h1', className = '' } = {}) {
  return h(tag, { class: `plate-title ${className}`.trim(), 'data-plate': '', 'data-focus': '', tabindex: '-1' }, text);
}

/* Every room ends by pointing at the next one. */
const MERGED = { research: 'writing', resume: 'work', guestbook: 'now' };
export function nextRoom(id) {
  const i = ORDER.findIndex((r) => r.id === (MERGED[id] || id));
  const next = ORDER[(i + 1) % ORDER.length];
  return h('nav', { class: 'next-room', 'aria-label': 'Next room' },
    h('span', { class: 'kicker', text: `next · ${next.numeral}` }),
    h('a', { href: next.path }, next.label, h('span', { 'aria-hidden': 'true', text: '→' })));
}

/* One room made of several: the first room's mount, then each part as a section with an id
 * (the #part old links land on). Only the last "next room" link stays. Cleanups run in reverse. */
export function compose(main, parts) {
  return {
    ...main,
    mount(view, ctx) {
      const offs = [];
      try { offs.push(main.mount(view, ctx)); } catch (e) { console.error(e); }
      for (const { room, id, label } of parts) {
        const sec = h('section', { class: `part part-${id}`, id, 'aria-label': label || id });
        view.append(sec);
        try { offs.push(room.mount(sec, ctx)); } catch (e) { console.error(e); }
      }
      const nexts = view.querySelectorAll('.next-room');
      nexts.forEach((n, i) => { if (i < nexts.length - 1) n.remove(); });
      if (nexts.length) view.append(nexts[nexts.length - 1]);
      return () => { for (const off of offs.reverse()) { try { off?.(); } catch (e) { console.error(e); } } };
    },
    commands(go) { return [main, ...parts.map((p) => p.room)].flatMap((r) => (r.commands ? r.commands(go) : [])); },
  };
}
