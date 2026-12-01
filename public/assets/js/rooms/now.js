/*
 * now: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/now.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'now', path: '/now', label: 'now', numeral: 'VI',
  title: 'Now · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('now'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('now'));
    return null;
  },
};
