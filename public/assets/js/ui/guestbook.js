/*
 * guestbook.js: reactions and notes. Plain text only; the Worker rejects links
 * and anything crude, and rate-limits. New notes from other visitors arrive
 * over the live socket and drop in at the top.
 */

import { $, $$, h, ago, store, toast } from '../core/util.js';
import { getJSON, postJSON, isLocalStatic } from '../core/api.js';

const EMOJI = ['🩸', '🧠', '🔥', '🫀', '✨', '☕'];
const NAMES = { '🩸': 'blood', '🧠': 'brain', '🔥': 'fire', '🫀': 'heart', '✨': 'sparkle', '☕': 'coffee' };
let counts = {}, mine = new Set(store.get('reacted', []));
const shown = new Set();

function renderReacts() {
  const wrap = $('[data-reacts]');
  if (!wrap) return;
  if (!wrap.children.length) {
    for (const e of EMOJI) {
      const b = h('button', { type: 'button', class: 'react', 'aria-pressed': 'false', 'aria-label': `React with ${NAMES[e]}`, dataset: { e } },
        h('span', { class: 'e', 'aria-hidden': 'true', text: e }), h('span', { class: 'c num', text: '0' }));
      b.addEventListener('click', () => react(e, b));
      wrap.append(b);
    }
  }
  $$('.react', wrap).forEach((b) => {
    const e = b.dataset.e;
    b.setAttribute('aria-pressed', String(mine.has(e)));
    b.querySelector('.c').textContent = counts[e] || 0;
  });
}

async function react(e, btn) {
  const had = mine.has(e);
  // optimistic
  if (had) { mine.delete(e); counts[e] = Math.max(0, (counts[e] || 1) - 1); } else { mine.add(e); counts[e] = (counts[e] || 0) + 1; }
  store.set('reacted', [...mine]);
  renderReacts();
  if (window.gsap) window.gsap.fromTo(btn.querySelector('.e'), { scale: 0.6, rotate: -20 }, { scale: 1, rotate: 0, duration: 0.6, ease: 'elastic.out(1, 0.4)' });
  if (isLocalStatic()) return;
  const r = await postJSON('/api/react', { emoji: e }).catch(() => null);
  if (r?.ok && r.data) {
    counts = r.data.reactions || counts;
    mine = new Set(r.data.mine || [...mine]);
    store.set('reacted', [...mine]);
    renderReacts();
  }
}

function noteEl(c, fresh) {
  return h('li', { class: `note glass${fresh ? ' fresh' : ''}`, dataset: { id: c.id } },
    h('div', { class: 'h' }, h('b', { text: c.name || 'anonymous' }), h('span', { text: [c.region, ago(c.created)].filter(Boolean).join(' · ') })),
    h('p', { text: c.body }));
}

function addNote(c, fresh = false, top = false) {
  if (!c || shown.has(c.id)) return;
  shown.add(c.id);
  const ul = $('[data-notes]');
  ul.querySelector('.empty')?.remove();
  const el = noteEl(c, fresh);
  if (top) ul.prepend(el); else ul.append(el);
}

async function load() {
  const ul = $('[data-notes]');
  if (isLocalStatic()) { ul.innerHTML = '<li class="empty">The guestbook opens on the live site.</li>'; renderReacts(); return; }
  try {
    const d = await getJSON('/api/guestbook?limit=40', { timeout: 8000 });
    counts = d.reactions || {};
    ul.innerHTML = '';
    if (!d.comments?.length) ul.innerHTML = '<li class="empty">No notes yet. Be the first.</li>';
    (d.comments || []).forEach((c) => addNote(c));
  } catch {
    ul.innerHTML = '<li class="empty">The guestbook is taking a break. Try again in a minute.</li>';
  }
  renderReacts();
}

function initForm() {
  const f = $('[data-gb-form]');
  if (!f) return;
  const body = f.elements.body, hint = $('[data-gb-hint]');
  const upd = () => { hint.textContent = `${body.value.length} / 400`; hint.classList.remove('err'); };
  body.addEventListener('input', upd);
  f.elements.name.value = store.get('gb-name', '') || '';
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = body.value.trim();
    if (text.length < 2) { hint.textContent = 'a little longer, please'; hint.classList.add('err'); body.focus(); return; }
    const btn = f.querySelector('button[type="submit"]');
    btn.disabled = true;
    const name = f.elements.name.value.trim();
    store.set('gb-name', name);
    if (isLocalStatic()) { toast('The guestbook works on the live site'); btn.disabled = false; return; }
    const r = await postJSON('/api/guestbook', { name, body: text, website: f.elements.website.value }).catch(() => null);
    btn.disabled = false;
    if (r?.ok) {
      body.value = ''; upd();
      if (r.data?.comment) addNote(r.data.comment, true, true);
      toast('Signed. Thank you.');
    } else {
      hint.textContent = r?.data?.error || 'could not sign right now';
      hint.classList.add('err');
    }
  });
}

export function initGuestbook() {
  renderReacts();
  initForm();
  load();
  window.addEventListener('live:comment', (e) => addNote(e.detail, true, true));
  window.addEventListener('live:react', (e) => { counts = e.detail || counts; renderReacts(); });
  window.addEventListener('live:hide', (e) => { document.querySelector(`[data-notes] [data-id="${e.detail}"]`)?.remove(); });
}
