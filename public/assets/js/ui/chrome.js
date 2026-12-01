/*
 * chrome.js: everything around the rooms. The room index (numerals on
 * desktop, a dock and a picker on phones), the live "here" count with
 * everyone's local time, a cursor that changes shape per room, the command
 * palette (Cmd/Ctrl+K or /), number keys and swipes between rooms.
 */

import { $, $$, h, fine, reduced, clock, tzAbbr, toast } from '../core/util.js';
import { live } from '../data/live.js';

/* ── the room index ── */
export function initRoomsNav(rooms, router) {
  const nav = $('[data-rooms]');
  nav.replaceChildren(...rooms.map((r) => h('a', { href: r.path, class: 'rm', dataset: { room: r.id }, 'aria-label': r.label },
    h('span', { class: 'rm-n', 'aria-hidden': 'true', text: r.numeral }), h('span', { class: 'rm-l', 'aria-hidden': 'true', text: r.label }))));
  const dockN = $('[data-dock-n]'), dockL = $('[data-dock-l]');
  const picker = $('[data-picker]');
  picker.replaceChildren(
    h('p', { class: 'kicker pk-k', text: 'rooms' }),
    h('ol', { class: 'pk-list' }, ...rooms.map((r) => h('li', {}, h('a', { href: r.path, dataset: { room: r.id } }, h('span', { class: 'pk-n', text: r.numeral }), h('span', { class: 'pk-l', text: r.label }))))),
    h('button', { class: 'icon-btn pk-x', type: 'button', 'aria-label': 'Close', 'data-picker-close': '', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' }));
  let pickerFrom = null;
  const openPicker = () => { pickerFrom = document.activeElement; picker.hidden = false; (picker.querySelector('[aria-current="page"]') || picker.querySelector('a'))?.focus(); };
  const closePicker = () => { if (picker.hidden) return; picker.hidden = true; pickerFrom?.focus?.({ preventScroll: true }); };
  $('[data-dock-open]').addEventListener('click', openPicker);
  $('[data-dock-prev]').addEventListener('click', () => router.step(-1));
  $('[data-dock-next]').addEventListener('click', () => router.step(1));
  picker.addEventListener('click', (e) => { if (e.target.closest('a,[data-picker-close]') || e.target === picker) closePicker(); });
  picker.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePicker(); } });

  return (room) => {
    for (const a of $$('a[data-room]')) a.removeAttribute('aria-current');
    for (const a of $$(`a[data-room="${room.id}"]`)) a.setAttribute('aria-current', 'page');
    dockN.textContent = room.numeral; dockL.textContent = room.label;
    closePicker();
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
  live.on((type) => { if (type === 'presence' || type === 'stats' || type === 'tick') render(); });
  window.addEventListener('offline', () => btn.classList.add('lost'));
  window.addEventListener('online', () => btn.classList.remove('lost'));
  render();
}

/* ── the cursor: its shape belongs to the room ── */
export function initCursor(stage) {
  const el = $('[data-cursor]');
  if (!el || !fine() || reduced()) return;
  document.documentElement.classList.add('has-cursor');
  const pt = el.querySelector('.pt'), read = el.querySelector('.read');
  let x = -100, y = -100;
  const sel = 'a, button, [role="button"], summary, input, textarea, label, .slide, .essay, .b-row';
  window.addEventListener('pointermove', (e) => {
    x = e.clientX; y = e.clientY;
    el.classList.add('on');
    pt.style.transform = `translate(${x}px, ${y}px)`;
    read.style.transform = `translate(${x + 16}px, ${y + 14}px)`;
    const t = e.target.closest?.(sel);
    el.classList.toggle('over', !!t && !t.matches('input, textarea'));
    el.classList.toggle('text', !!t && t.matches('input, textarea'));
    // a readout of where you are on the plate, in cells
    const room = document.documentElement.dataset.room;
    if (!t && (room === 'home' || room === 'research')) read.textContent = `${String(Math.floor(x / stage.e.cellW)).padStart(3, '0')}·${String(Math.floor(y / stage.e.cellH)).padStart(3, '0')}`;
    else read.textContent = '';
  }, { passive: true });
  document.addEventListener('pointerleave', () => el.classList.remove('on'));
  window.addEventListener('pointerdown', () => el.classList.add('down'));
  window.addEventListener('pointerup', () => el.classList.remove('down'));
}

/* ── keys and swipes between rooms ── */
export function initRoomKeys(rooms, router) {
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, [contenteditable]')) return;
    if (!document.querySelector('[data-cmdk]').hidden) return;
    const n = Number(e.key);
    if (n >= 1 && n <= rooms.length) { e.preventDefault(); router.go(rooms[n - 1].path); }
  });
  // phones: swipe sideways between rooms (not on things that scroll or drag sideways)
  const scrollsSideways = (el) => {
    for (let n = el; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  };
  let sx = 0, sy = 0, st = 0, ok = false;
  window.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    ok = e.touches.length === 1 && !e.target.closest?.('[data-noswipe], input, textarea, .picker:not([hidden])') && !scrollsSideways(e.target);
    sx = t.clientX; sy = t.clientY; st = performance.now();
  }, { passive: true });
  window.addEventListener('touchend', (e) => {
    if (!ok) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy, dt = performance.now() - st;
    if (Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5 && dt < 700) {
      navigator.vibrate?.(6);
      router.step(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
}

/* ── command palette ── */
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
    view = items.map((it) => ({ it, s: Math.max(score(q, `${it.label} ${it.hint || ''} ${it.group}`), score(q, it.keys || '') * 0.6) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).map((x) => x.it).slice(0, 60);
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
    requestAnimationFrame(() => input.focus());
    $('.box', root).animate?.([{ transform: 'translateY(-12px) scale(.98)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.16,1,.3,1)' });
  };
  const close = () => {
    if (root.hidden) return;
    root.hidden = true;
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
    const typing = e.target.closest?.('input, textarea, [contenteditable]');
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); root.hidden ? open() : close(); }
  });
  return { open, close };
}

export { toast };
