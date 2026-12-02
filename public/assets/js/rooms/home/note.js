/*
 * home/note.js: the newest guestbook note, one line ("maya in MI: love the
 * site"), linking to the sign form on /now. It stays live: a note signed while
 * you are here slides in, and a hidden one goes.
 *
 *   const n = newestNote(el)   el: the link to fill;  n.destroy()
 */

import { getJSON, isLocalStatic } from '../../core/api.js';
import { live } from '../../data/live.js';

let names = null;
/* "MI, US" -> "MI"; "BE, DE" -> "Germany"; nothing -> '' */
function place(region) {
  if (!region) return '';
  const [a, b] = String(region).split(/\s*,\s*/);
  const country = b || a, state = b ? a : '';
  if (country === 'US') return state || 'the US';
  try { names = names || new Intl.DisplayNames(['en'], { type: 'region' }); return names.of(country) || country; } catch { return country; }
}

export function newestNote(el, { onShow } = {}) {
  let dead = false, shown = null, swapT = 0;
  const who = el.querySelector('.h-note-w'), body = el.querySelector('.h-note-b');

  function set(c, fresh = false) {
    if (dead) return;
    if (!c || !c.body) { shown = null; el.classList.remove('on'); el.hidden = true; return; }
    if (shown && c.id === shown.id) return;
    const put = () => {
      shown = c;
      const where = place(c.region);
      who.textContent = `${(c.name || '').trim() || 'someone'}${where ? ` in ${where}` : ''}`;
      body.textContent = String(c.body).replace(/\s+/g, ' ').trim();
      el.setAttribute('aria-label', `Newest guestbook note, from ${who.textContent}: ${body.textContent}. Sign it yourself on the now page.`);
      if (el.hidden) { el.hidden = false; void el.offsetWidth; }
      el.classList.add('on');
      onShow?.(fresh);
    };
    // a note that comes in while you are here swaps in as a whole line, never letter by letter
    if (fresh && shown) {
      el.classList.add('swap-out');
      clearTimeout(swapT);
      swapT = setTimeout(() => { if (dead) return; el.classList.remove('swap-out'); put(); el.classList.remove('swap-in'); void el.offsetWidth; el.classList.add('swap-in'); }, 130);
    } else put();
  }

  async function load() {
    if (isLocalStatic()) return;
    try {
      const d = await getJSON('/api/guestbook?limit=1', { timeout: 7000 });
      set(d?.comments?.[0] || null);
    } catch { /* the line just stays empty */ }
  }
  const off = live.on((type, data) => {
    if (type === 'comment' && data) set(data, true);
    else if (type === 'hide' && shown && data === shown.id) load();
  });
  load();
  return { destroy() { dead = true; clearTimeout(swapT); off(); } };
}
