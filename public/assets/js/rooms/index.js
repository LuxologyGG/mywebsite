/* rooms/index.js: the four rooms, in navigation order. Work holds the timeline (was /resume),
 * writing holds the papers (was /research), now holds the guestbook (was /guestbook). */
import home from './home.js';
import work from './work.js';
import writing from './writing.js';
import now from './now.js';
import { ORDER } from './shared.js';

const meta = (id) => ORDER.find((r) => r.id === id);
export const ROOMS = [
  { ...home, ...meta('home') },
  { ...work, ...meta('work') },
  { ...writing, ...meta('writing') },
  { ...now, ...meta('now') },
];
