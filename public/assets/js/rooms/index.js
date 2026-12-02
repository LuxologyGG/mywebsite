/* rooms/index.js: the four rooms, in navigation order. Work holds the timeline (was /resume),
 * writing holds the papers (was /research), now holds the guestbook (was /guestbook). */
import home from './home.js';
import work from './work.js';
import research from './research.js';
import writing from './writing.js';
import resume from './resume.js';
import now from './now.js';
import guestbook from './guestbook.js';
import { compose, ORDER } from './shared.js';

const meta = (id) => ORDER.find((r) => r.id === id);
export const ROOMS = [
  { ...home, ...meta('home') },
  { ...compose(work, [{ room: resume, id: 'timeline', label: 'Timeline' }]), ...meta('work') },
  { ...compose(writing, [{ room: research, id: 'papers', label: 'Papers' }]), ...meta('writing') },
  { ...compose(now, [{ room: guestbook, id: 'guestbook', label: 'Guestbook' }]), ...meta('now') },
];
