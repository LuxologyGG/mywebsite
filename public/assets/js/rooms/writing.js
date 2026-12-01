/*
 * writing: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/writing.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'writing', path: '/writing', label: 'writing', numeral: 'IV',
  title: 'Writing · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('writing'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('writing'));
    return null;
  },
};
