/*
 * rooms/shared.js: small pieces every room uses. The room order lives here
 * too (rooms/index.js imports the rooms, so rooms cannot import it back).
 */

import { h } from '../core/util.js';

export const ORDER = [
  { id: 'home', path: '/', label: 'index', numeral: 'I' },
  { id: 'work', path: '/work', label: 'work', numeral: 'II' },
  { id: 'research', path: '/research', label: 'research', numeral: 'III' },
  { id: 'writing', path: '/writing', label: 'writing', numeral: 'IV' },
  { id: 'resume', path: '/resume', label: 'resume', numeral: 'V' },
  { id: 'now', path: '/now', label: 'now', numeral: 'VI' },
  { id: 'guestbook', path: '/guestbook', label: 'guestbook', numeral: 'VII' },
];

/* The room's name, set as its title plate: the carry transition flies it to the next room. */
export function plate(text, { tag = 'h1', className = '' } = {}) {
  return h(tag, { class: `plate-title ${className}`.trim(), 'data-plate': '', 'data-focus': '', tabindex: '-1' }, text);
}

/* Every room ends by pointing at the next one. */
export function nextRoom(id) {
  const i = ORDER.findIndex((r) => r.id === id);
  const next = ORDER[(i + 1) % ORDER.length];
  return h('nav', { class: 'next-room', 'aria-label': 'Next room' },
    h('span', { class: 'kicker', text: `next · ${next.numeral}` }),
    h('a', { href: next.path }, next.label, h('span', { 'aria-hidden': 'true', text: '→' })));
}
