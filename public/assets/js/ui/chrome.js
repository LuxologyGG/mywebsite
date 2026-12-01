/*
 * chrome.js: the frame every room shares. The seven rooms as words on
 * desktop; a bottom bar and an index sheet on phones; the live "here" count
 * with everyone's local time; cv and mail always one step away; the command
 * palette (Cmd/Ctrl+K); number keys 1-7 and [ ] to move between rooms.
 */

import { $, $$, h, clock, tzAbbr, toast, copy } from '../core/util.js';
import { live } from '../data/live.js';
import { EMAIL, RESUME } from '../content/site.js';

/* ── the frame: room words, phone bar, index sheet, cv + mail ── */
export function initFrame(rooms, router) {
  const nav = $('[data-rooms]');
  nav.replaceChildren(...rooms.map((r) => h('a', { href: r.path, class: 'rm', dataset: { room: r.id } }, r.label)));

  const cv = $('[data-cv]');
  if (cv && RESUME?.view) cv.href = RESUME.view;
  $('[data-mail]')?.addEventListener('click', () => copy(EMAIL, `${EMAIL} copied`));

  // the frame earns a tint once content scrolls under it
  const onScroll = () => document.documentElement.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // phones: a bottom bar (previous, this room, next) and a sheet of all seven
  const barN = $('[data-bar-n]'), barL = $('[data-bar-l]');
  const sheet = $('[data-sheet]');
  sheet.replaceChildren(
    h('p', { class: 'kicker sh-k', text: 'rooms' }),
    h('ol', { class: 'sh-list' }, ...rooms.map((r) => h('li', {}, h('a', { href: r.path, dataset: { room: r.id } }, h('span', { class: 'sh-n', text: r.numeral }), h('span', { class: 'sh-l', text: r.label }))))),
    h('div', { class: 'sh-foot' },
      h('a', { class: 'btn small', href: RESUME?.view || '#', target: '_blank', rel: 'noopener' }, 'cv ↗'),
      h('button', { class: 'btn small', type: 'button', 'data-sheet-mail': '' }, 'copy email')),
    h('button', { class: 'icon-btn sh-x', type: 'button', 'aria-label': 'Close', 'data-sheet-close': '', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' }));
  let from = null;
  const openSheet = () => { from = document.activeElement; sheet.hidden = false; (sheet.querySelector('[aria-current="page"]') || sheet.querySelector('a'))?.focus(); };
  const closeSheet = () => { if (sheet.hidden) return; sheet.hidden = true; from?.focus?.({ preventScroll: true }); };
  $('[data-bar-open]').addEventListener('click', openSheet);
  $('[data-bar-prev]').addEventListener('click', () => router.step(-1));
  $('[data-bar-next]').addEventListener('click', () => router.step(1));
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-sheet-mail]')) { copy(EMAIL, `${EMAIL} copied`); return; }
    if (e.target.closest('a,[data-sheet-close]') || e.target === sheet) closeSheet();
  });
  sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); } });

  // swipe sideways on the bar itself (rooms keep their own gestures)
  const bar = $('[data-bar]');
  let sx = 0, sy = 0, st = 0;
  bar.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = performance.now(); }, { passive: true });
  bar.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 48 && Math.abs(dy) < Math.abs(dx) * 0.6 && performance.now() - st < 900) { navigator.vibrate?.(6); router.step(dx < 0 ? 1 : -1); }
  }, { passive: true });

  return (room) => {
    for (const a of $$('a[data-room]')) a.removeAttribute('aria-current');
    for (const a of $$(`a[data-room="${room.id}"]`)) a.setAttribute('aria-current', 'page');
    barN.textContent = room.numeral; barL.textContent = room.label;
    closeSheet();
  };
}

/* ── the "here" count, and who those people are ── */
export function initHere() {
  const btn = $('[data-here-btn]'), num = $('[data-here]'), pop = $('[data-here-pop]');
  let last = 0;
  const render = () => {
    const n = live.count();
    if (n !== last) {
      num.textContent = n;
      if (last && n > last) { btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump'); }
      last = n;
    }
    btn.classList.toggle('many', n > 1);
    if (!pop.hidden) fill();
  };
  const fill = () => {
    const people = live.people();
    pop.replaceChildren(
      h('p', { class: 'kicker', text: people.length === 1 ? 'just you, right now' : `${people.length} here right now` }),
      h('ul', {}, ...people.slice(0, 10).map((p) => h('li', { class: p.self ? 'you' : '' },
        h('span', { class: 'hp-t', text: clock(p.tz || live.tz) }),
        h('span', { class: 'hp-w', text: p.self ? 'you' : p.region || tzAbbr(p.tz) || 'somewhere' }),
        h('span', { class: 'hp-r', text: (p.page || '/').replace(/^\//, '') || 'index' })))));
  };
  btn.addEventListener('click', () => {
    const open = pop.hidden;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) fill();
  });
  document.addEventListener('click', (e) => { if (!pop.hidden && !e.target.closest('[data-here-pop],[data-here-btn]')) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); } });
  live.on((type) => { if (type === 'presence' || type === 'stats' || type === 'tick') render(); });
  window.addEventListener('offline', () => btn.classList.add('lost'));
  window.addEventListener('online', () => btn.classList.remove('lost'));
  render();
}

/* ── keys between rooms: 1-7, and [ ] for previous / next ── */
export function initRoomKeys(rooms, router) {
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (!document.querySelector('[data-cmdk]').hidden) return;
    const n = Number(e.key);
    if (n >= 1 && n <= rooms.length) { e.preventDefault(); router.go(rooms[n - 1].path); }
    else if (e.key === '[') { e.preventDefault(); router.step(-1); }
    else if (e.key === ']') { e.preventDefault(); router.step(1); }
  });
}

/* ── command palette (Cmd/Ctrl+K) ── */
export function initPalette(getItems) {
  const root = $('[data-cmdk]');
  const input = $('[data-cmdk-input]', root), list = $('[data-cmdk-list]', root);
  let items = [], view = [], sel = 0, lastFocus = null;
  const score = (q, s) => {
    if (!q) return 1;
    if (s.length > 160) return s.toLowerCase().includes(q.toLowerCase()) ? 1 : 0;
    s = s.toLowerCase(); q = q.toLowerCase();
    if (s.includes(q)) return 2 + (s.startsWith(q) ? 1 : 0);
    let i = 0; for (const ch of s) if (ch === q[i]) i++;
    return i === q.length ? 0.5 : 0;
  };
  const render = () => {
    const q = input.value.trim();
    // without a query, a short list (rooms + actions); typing searches everything
    const pool = q ? items : items.filter((it) => it.top);
    view = pool.map((it) => ({ it, s: Math.max(score(q, `${it.label} ${it.hint || ''} ${it.group}`), score(q, it.keys || '') * 0.6) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).map((x) => x.it).slice(0, q ? 40 : 12);
    sel = Math.min(sel, Math.max(0, view.length - 1));
    list.innerHTML = '';
    let group = null;
    view.forEach((it, i) => {
      if (it.group !== group && !q) { group = it.group; list.append(h('div', { class: 'grp', text: group })); }
      const row = h('div', { class: 'item', role: 'option', id: `pi-${i}`, 'aria-selected': String(i === sel) },
        h('span', { class: 'ic', text: it.icon || '·' }), h('span', { text: it.label }), it.hint ? h('span', { class: 'k', text: it.hint }) : null);
      row.addEventListener('click', () => run(i));
      row.addEventListener('pointermove', () => { if (sel !== i) { sel = i; mark(); } });
      list.append(row);
    });
    if (!view.length) list.append(h('div', { class: 'grp', text: 'nothing matches. try "myeloma", "homa" or "ski"' }));
    active();
  };
  const active = () => { if (view.length) input.setAttribute('aria-activedescendant', `pi-${sel}`); else input.removeAttribute('aria-activedescendant'); };
  const mark = () => { $$('.item', list).forEach((r, i) => r.setAttribute('aria-selected', String(i === sel))); $(`#pi-${sel}`, list)?.scrollIntoView({ block: 'nearest' }); active(); };
  const run = (i) => { const it = view[i]; if (!it) return; close(); setTimeout(() => it.run(), 30); };
  const open = () => {
    if (!root.hidden) return;
    items = getItems();
    lastFocus = document.activeElement;
    root.hidden = false; input.value = ''; sel = 0; render();
    document.documentElement.classList.add('overlay-open');
    requestAnimationFrame(() => input.focus());
  };
  const close = () => {
    if (root.hidden) return;
    root.hidden = true;
    document.documentElement.classList.remove('overlay-open');
    input.removeAttribute('aria-activedescendant');
    if (lastFocus?.isConnected) lastFocus.focus?.({ preventScroll: true });
  };
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(view.length - 1, sel + 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
  });
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'k' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); root.hidden ? open() : close(); }
  });
  return { open, close };
}

export { toast };
