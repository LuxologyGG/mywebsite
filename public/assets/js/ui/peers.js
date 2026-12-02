/*
 * peers.js: other people on the same room, as small marks where their pointer
 * is on their own screen, labelled with their local time. A quiet DOM layer
 * above the rooms; marks fade after a few seconds of stillness. Only people on
 * the room you are in are relayed (the server does that), and only cursors,
 * never anything typed.
 */

import { h, clock } from '../core/util.js';
import { live } from '../data/live.js';

export function initPeers() {
  const layer = h('div', { class: 'peers', 'aria-hidden': 'true' });
  document.body.append(layer);
  const marks = new Map();
  const drop = (id) => { const m = marks.get(id); if (!m) return; clearTimeout(m.t); m.el.remove(); marks.delete(id); };
  const label = (id) => { const p = live.state.peers.get(id); return p ? clock(p.tz) : ''; };
  live.on((type, data) => {
    if (type === 'cur') {
      if (!(data.x >= 0 && data.x <= 1 && data.y >= 0 && data.y <= 1)) return;
      let m = marks.get(data.id);
      if (!m) {
        m = { el: h('div', { class: 'peer' }, h('i'), h('span', { text: label(data.id) })), t: 0 };
        layer.append(m.el);
        marks.set(data.id, m);
      }
      m.el.style.transform = `translate(${Math.round(data.x * window.innerWidth)}px, ${Math.round(data.y * window.innerHeight)}px)`;
      m.el.classList.remove('gone');
      clearTimeout(m.t);
      m.t = setTimeout(() => m.el.classList.add('gone'), 6000);
    } else if (type === 'leave') drop(data);
    else if (type === 'presence') { for (const id of marks.keys()) if (!live.state.peers.has(id)) drop(id); }
    else if (type === 'tick') {
      // their clocks keep time: a label only changes when its minute turns
      for (const [id, m] of marks) { const s = m.el.lastChild, t = label(id); if (s.textContent !== t) s.textContent = t; }
    }
  });
  // marks belong to the room they were made on: a room change clears them
  return { clear() { for (const id of [...marks.keys()]) drop(id); } };
}
