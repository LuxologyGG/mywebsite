/*
 * research: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/research.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'research', path: '/research', label: 'research', numeral: 'III',
  title: 'Research · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('research'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('research'));
    return null;
  },
};
