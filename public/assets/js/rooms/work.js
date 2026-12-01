/*
 * work: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/work.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'work', path: '/work', label: 'work', numeral: 'II',
  title: 'Work · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('work'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('work'));
    return null;
  },
};
