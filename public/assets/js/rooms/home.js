/*
 * index: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/home.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'home', path: '/', label: 'index', numeral: 'I',
  title: 'Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('index'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('home'));
    return null;
  },
};
