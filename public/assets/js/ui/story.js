/*
 * story.js: every specimen has a story. This module owns the story card, the
 * specimen index rail, the inline story links in the prose, the hero's
 * catalogue dots, and which specimens you have already found (kept in
 * localStorage, nowhere else).
 */

import { $, $$, h, store, reduced, scramble, fine } from '../core/util.js';
import { TOPICS, TOPIC_BY_ID, figLabel } from '../content/topics.js';
import { MiniSpecimen } from '../field/mini.js';

const seen = new Set(store.get('seen', []));
let field = null;
let card, mini, current = null;
const listeners = new Set();

export const seenCount = () => seen.size;
export const onSeen = (fn) => listeners.add(fn);

function markSeen(id) {
  if (seen.has(id)) return false;
  seen.add(id);
  store.set('seen', [...seen]);
  listeners.forEach((fn) => fn(seen.size, id));
  return true;
}

function renderLinks(t) {
  const wrap = $('[data-story-links]', card);
  wrap.innerHTML = '';
  for (const l of t.links || []) {
    const ext = /^https?:/.test(l.href);
    wrap.append(h('a', { class: 'btn small', href: l.href, target: ext ? '_blank' : null, rel: ext ? 'noopener' : null }, l.label, h('span', { class: 'arrow', 'aria-hidden': 'true', text: ext ? '↗' : '→' })));
  }
}

export function openStory(id, opts = {}) {
  const t = TOPIC_BY_ID[id];
  if (!t || !card) return;
  current = id;
  const fresh = markSeen(id);
  card.hidden = false;
  $('[data-story-fig]', card).textContent = `${figLabel(t)} · ${t.motif}`;
  $('[data-story-topic]', card).textContent = t.title;
  scramble($('[data-story-title]', card), t.title, { duration: 520 });
  $('[data-story-spec]', card).textContent = t.specimen;
  $('[data-story-text]', card).textContent = t.story;
  $('[data-story-count]', card).innerHTML = `catalogued <b>${seen.size}</b>/${TOPICS.length}${fresh ? ' · new' : ''}`;
  renderLinks(t);
  const cv = $('[data-story-canvas]', card);
  mini?.destroy();
  const fresh2 = cv.cloneNode(false);
  cv.replaceWith(fresh2);
  requestAnimationFrame(() => { mini = new MiniSpecimen(fresh2, t.motif, { cellW: 7, cellH: 9, zoom: 0.95, fps: 45 }); });
  if (window.gsap && !reduced()) {
    window.gsap.fromTo(card, { opacity: 0, y: 16, filter: 'blur(6px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.6, ease: 'expo.out', clearProps: 'filter' });
  }
  if (!opts.silent) $('[data-story-close]', card).focus({ preventScroll: true });
  field?.setDim?.(0.55);
  syncLists();
}

export function closeStory() {
  if (!card || card.hidden) return;
  const done = () => { card.hidden = true; mini?.destroy(); mini = null; };
  field?.setDim?.(window.scrollY > window.innerHeight * 0.5 ? 0.36 : 1);
  if (window.gsap && !reduced()) window.gsap.to(card, { opacity: 0, y: 10, duration: 0.3, ease: 'power2.in', onComplete: done });
  else done();
  current = null;
}

function step(dir) {
  const i = TOPICS.findIndex((t) => t.id === current);
  const next = TOPICS[(i + dir + TOPICS.length) % TOPICS.length];
  openStory(next.id, { silent: true });
}

/* lists: rail index, hero dots, prose links */
let hereIds = new Set();
function syncLists() {
  $$('[data-spec-list] button').forEach((b) => {
    b.classList.toggle('seen', seen.has(b.dataset.topic));
    b.classList.toggle('here', hereIds.has(b.dataset.topic));
    const st = b.querySelector('.st');
    st.textContent = hereIds.has(b.dataset.topic) ? 'in field' : seen.has(b.dataset.topic) ? 'read' : '';
  });
  $$('[data-dots] i').forEach((d) => { d.classList.toggle('seen', seen.has(d.dataset.topic)); d.classList.toggle('here', hereIds.has(d.dataset.topic)); });
  $$('.story-link').forEach((a) => a.classList.toggle('seen', seen.has(a.dataset.topic)));
  const c = $('[data-seen-count]'); if (c) c.textContent = `${seen.size}/${TOPICS.length}`;
  const i = $('[data-i-seen]'); if (i) i.innerHTML = `${seen.size}<small>/${TOPICS.length}</small>`;
}

export function setHere(topics) {
  hereIds = new Set(topics.map((t) => t.id));
  syncLists();
}

/* hover a story link: a small glass card with the living specimen and the first line */
function initPeeks() {
  if (!fine()) return;
  const pop = h('div', { class: 'peek-story glass', 'aria-hidden': 'true' },
    h('canvas'), h('div', { class: 'ps-body' }, h('div', { class: 'eyebrow ps-fig' }), h('div', { class: 'ps-title' }), h('p', { class: 'ps-line' })));
  document.body.append(pop);
  let mini = null, timer = 0, cur = null;
  const hide = () => { clearTimeout(timer); pop.classList.remove('on'); cur = null; setTimeout(() => { if (!cur) { mini?.destroy(); mini = null; } }, 300); };
  const show = (a) => {
    const t = TOPIC_BY_ID[a.dataset.topic];
    if (!t) return;
    cur = a;
    $('.ps-fig', pop).textContent = `${figLabel(t)} · ${t.specimen}`;
    $('.ps-title', pop).textContent = t.title;
    $('.ps-line', pop).textContent = `${t.story.split(/(?<=[.!?])\s/)[0]} Click to read the rest.`;
    const r = a.getBoundingClientRect();
    const w = 300, hgt = 260;
    let x = Math.min(window.innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2));
    let y = r.top - hgt - 12;
    if (y < 70) y = r.bottom + 12;
    pop.style.transform = `translate(${x}px, ${y}px)`;
    mini?.destroy();
    const cv = pop.querySelector('canvas'); const fresh = cv.cloneNode(false); cv.replaceWith(fresh);
    mini = new MiniSpecimen(fresh, t.motif, { cellW: 6, cellH: 8, zoom: 0.92, stamps: false, fps: 40 });
    pop.classList.add('on');
  };
  document.addEventListener('pointerover', (e) => {
    const a = e.target.closest?.('.story-link');
    if (!a || a === cur) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(a), 220);
  });
  document.addEventListener('pointerout', (e) => {
    const a = e.target.closest?.('.story-link');
    if (a && !a.contains(e.relatedTarget)) hide();
  });
  window.addEventListener('scroll', hide, { passive: true });
  document.addEventListener('click', hide);
}

export function initStories(f) {
  field = f;
  card = $('[data-story]');
  if (!card) return;
  $('[data-story-close]', card).addEventListener('click', closeStory);
  $('[data-story-prev]', card).addEventListener('click', () => step(-1));
  $('[data-story-next]', card).addEventListener('click', () => step(1));
  document.addEventListener('keydown', (e) => {
    if (card.hidden) return;
    if (e.key === 'Escape') closeStory();
    if (e.key === 'ArrowRight' && !e.target.closest('input,textarea')) step(1);
    if (e.key === 'ArrowLeft' && !e.target.closest('input,textarea')) step(-1);
  });

  // rail index
  const list = $('[data-spec-list]');
  if (list) {
    for (const t of TOPICS) {
      list.append(h('li', {}, h('button', { type: 'button', dataset: { topic: t.id }, onclick: () => openStory(t.id) },
        h('span', { class: 'n', text: String(t.fig).padStart(2, '0') }), h('span', { text: t.title }), h('span', { class: 'st' }))));
    }
  }
  // hero dots
  const dots = $('[data-dots]');
  if (dots) for (const t of TOPICS) dots.append(h('i', { dataset: { topic: t.id }, title: t.title }));

  // inline story links: click opens, hover previews in the caption
  $$('.story-link').forEach((a) => {
    const t = TOPIC_BY_ID[a.dataset.topic];
    if (!t) return;
    a.setAttribute('role', 'button');
    a.setAttribute('tabindex', '0');
    a.setAttribute('aria-label', `${a.textContent}: read the story`);
    a.append(h('sup', { text: String(t.fig).padStart(2, '0') }));
    a.addEventListener('click', (e) => { e.preventDefault(); openStory(t.id); });
    a.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openStory(t.id); } });
  });

  initPeeks();

  onSeen((n, id) => {
    const dot = $(`[data-dots] i[data-topic="${id}"]`);
    if (dot) { dot.classList.add('pop'); setTimeout(() => dot.classList.remove('pop'), 700); }
  });
  syncLists();
}
