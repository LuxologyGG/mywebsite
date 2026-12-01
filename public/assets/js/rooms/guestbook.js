/*
 * guestbook: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/guestbook.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'guestbook', path: '/guestbook', label: 'guestbook', numeral: 'VII',
  title: 'Guestbook · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('guestbook'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('guestbook'));
    return null;
  },
};
