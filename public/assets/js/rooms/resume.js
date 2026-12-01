/*
 * resume: placeholder while v3 is built (see the v3 spec). The real room
 * replaces this file and css/rooms/resume.css.
 */

import { h } from '../core/util.js';
import { plate, nextRoom } from './shared.js';

export default {
  id: 'resume', path: '/resume', label: 'resume', numeral: 'V',
  title: 'Resume · Camron Farjami',
  mount(view) {
    view.append(h('div', { class: 'ph' }, plate('resume'), h('p', { class: 'kicker', text: 'being rebuilt' })), nextRoom('resume'));
    return null;
  },
};
