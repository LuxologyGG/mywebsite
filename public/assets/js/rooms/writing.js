/*
 * writing: the contents page of a book of essays. One typeset page, the
 * parts in reading order, each title run out to its date on a line of
 * leader dots. Point at a title and its dots ink in, and its first line
 * appears in the margin with a small mark beside it. On a phone the note
 * opens under the title; a second tap opens the essay. The quiet room: no
 * canvas on the page but those small marks, drawn once each.
 */

import { h, fmtDate, reduced } from '../core/util.js';
import { onFeed, writingOf } from '../data/feed.js';
import { plate, nextRoom } from './shared.js';
import { arrange, splitTitle, firstLine, SOURCES, sourceLabel } from './writing/book.js';
import { createEmblem } from './writing/emblem.js';

const EPIGRAPH = 'natural is not an argument'; // the margin's line before you point at anything

const metaOf = (p) => [p.readMins ? `${p.readMins} min` : '', sourceLabel(p.source)].filter(Boolean).join(' · ');
const isExternal = (url) => /^https?:/i.test(url || '') && !url.startsWith(location.origin);

export default {
  id: 'writing', path: '/writing', label: 'writing', numeral: 'IV',
  title: 'Writing · Camron Farjami',
  mount(view, ctx) {
    const offs = [];
    const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    const touchy = window.matchMedia('(hover: none)');

    /* ── the page ── */
    const filterBtns = SOURCES.map((s) => h('button', { type: 'button', class: 'wr-src', 'aria-pressed': String(s.id === 'all'), dataset: { src: s.id } },
      h('span', { class: 'wr-src-l', text: s.label }), h('span', { class: 'wr-src-n', text: '' })));
    const filterEl = h('div', { class: 'wr-filter', role: 'group', 'aria-label': 'Where it was published' }, ...filterBtns);
    const toc = h('div', { class: 'wr-toc' });
    const noteEmb = h('div', { class: 'wr-emb', 'aria-hidden': 'true' });
    const noteLine = h('p', { class: 'wr-line' });
    const noteMeta = h('p', { class: 'wr-meta' });
    const note = h('div', { class: 'wr-note' }, noteEmb, noteLine, noteMeta);
    const margin = h('aside', { class: 'wr-margin', 'aria-hidden': 'true' }, note);
    const page = h('article', { class: 'wr-page' },
      h('header', { class: 'wr-head' }, plate('Essays', { className: 'wr-plate' }), filterEl),
      toc,
      h('p', { class: 'wr-folio', 'aria-hidden': 'true', text: 'iv' }));
    const wr = h('div', { class: 'wr' }, margin, page);
    view.append(wr, nextRoom('writing'));

    // The page is set in Redaction and its italic, which the site does not load up front. Hold the
    // contents (not the title) until they are in, at most 600 ms, so it is never set twice in two faces.
    const FACES = ['italic 400 22px Redaction', '400 22px Redaction'];
    if (!FACES.every((f) => document.fonts.check(f))) {
      wr.classList.add('is-setting');
      Promise.race([Promise.all(FACES.map((f) => document.fonts.load(f))), new Promise((r) => later(r, 600))])
        .catch(() => {}).then(() => wr.classList.remove('is-setting'));
    }

    let posts = [], sig = '', filter = 'all';
    const rows = new Map(); // li -> post

    /* ── the margin note: out 120 ms, in 180 ms ── */
    let emblem = null, noteFor = null, noteWant = null, noteBusy = false, intent = 0;
    // the margin exists only where there is room for it; below that the note opens under its title
    const wide = window.matchMedia('(min-width: 1025px)');
    const marginOn = () => wide.matches;
    const fitMargin = () => wr.classList.toggle('no-margin', !wide.matches);
    fitMargin();
    function wantNote(p, wait = 0) {
      clearTimeout(intent);
      if (!marginOn()) return;
      if (wait) { intent = later(() => wantNote(p), wait); return; }
      noteWant = p;
      if (noteBusy || !p || noteWant === noteFor) return;
      if (!noteFor || reduced()) { fillNote(p); return; }
      noteBusy = true;
      note.classList.remove('swap-in');
      note.classList.add('swap-out');
      later(() => { noteBusy = false; note.classList.remove('swap-out'); fillNote(noteWant); }, 120);
    }
    const setText = (el, s) => { if (el.textContent !== s) el.textContent = s; };
    function fillNote(p) {
      noteFor = p;
      const epi = p === epigraph();
      setText(noteLine, firstLine(p.desc) || splitTitle(p.title).main);
      setText(noteMeta, epi ? `from ${splitTitle(p.title).main}` : metaOf(p));
      emblem ||= createEmblem(noteEmb, ctx);
      emblem.show(p);
      note.classList.remove('swap-in'); void note.offsetWidth; note.classList.add('swap-in');
      if (noteWant && noteWant !== noteFor) wantNote(noteWant);
    }
    const epigraph = () => posts.find((p) => splitTitle(p.title).main.toLowerCase().startsWith(EPIGRAPH)) || posts[0] || null;

    /* ── phones: the note opens under its title ── */
    let open = null;
    function openInline(li, p) {
      closeInline();
      const emb = h('div', { class: 'wr-emb', 'aria-hidden': 'true' });
      const link = p.url ? h('a', { class: 'wr-read', href: p.url, target: isExternal(p.url) ? '_blank' : null, rel: 'noopener' }, 'read', h('span', { 'aria-hidden': 'true', text: ' ↗' })) : null;
      const box = h('div', { class: 'wr-inl' }, h('div', { class: 'wr-inl-in' },
        emb, h('p', { class: 'wr-line', text: firstLine(p.desc) || splitTitle(p.title).main }),
        h('p', { class: 'wr-meta' }, h('span', { text: metaOf(p) }), link)));
      li.append(box);
      const em = createEmblem(emb, ctx);
      em.show(p);
      li.querySelector('.wr-a')?.setAttribute('aria-expanded', 'true');
      open = { li, p, box, em };
      requestAnimationFrame(() => box.classList.add('is-open'));
    }
    function closeInline() {
      if (!open) return;
      const o = open;
      open = null;
      o.li.querySelector('.wr-a')?.setAttribute('aria-expanded', 'false');
      o.box.classList.remove('is-open');
      // the mark goes now (its canvas, observer and loop surface with it); only the box waits to fold
      o.em.destroy();
      later(() => o.box.remove(), reduced() ? 0 : 220);
    }

    /* ── the contents ── */
    function render() {
      select(null);
      rows.clear();
      const book = arrange(posts);
      toc.replaceChildren(...book.map(({ part, posts: list }) => h('section', { class: 'wr-part', dataset: { part: part.id } },
        h('h2', { class: 'wr-ph' }, h('span', { class: 'wr-pn', text: part.n }), h('span', { class: 'wr-pt', text: part.name })),
        h('ol', { class: 'wr-rows' }, ...list.map((p) => {
          const { main, rest } = splitTitle(p.title);
          const inner = [
            h('span', { class: 'wr-t' }, main, rest ? h('span', { class: 'sr-only', text: rest }) : ''),
            h('span', { class: 'wr-ld', 'aria-hidden': 'true' }),
            h('time', { class: 'wr-d', datetime: p.date || '', text: fmtDate(p.date, false) }),
          ];
          const line = firstLine(p.desc);
          const desc = line ? h('span', { class: 'sr-only', text: `. ${line}` }) : '';
          const a = p.url
            ? h('a', { class: 'wr-a', href: p.url, target: isExternal(p.url) ? '_blank' : null, rel: 'noopener' }, ...inner, desc)
            : h('button', { class: 'wr-a is-draft', type: 'button', 'aria-expanded': 'false' }, ...inner, desc, h('span', { class: 'sr-only', text: ', not online yet' }));
          const li = h('li', { class: 'wr-row', dataset: { src: p.source || '' } }, a);
          rows.set(li, p);
          return li;
        })))));
      if (!posts.length) toc.append(h('p', { class: 'wr-empty', text: 'Nothing here yet.' }));
      counts();
      applyFilter();
    }

    function counts() {
      for (const b of filterBtns) {
        const k = b.dataset.src;
        const n = k === 'all' ? posts.length : posts.filter((p) => p.source === k).length;
        b.querySelector('.wr-src-n').textContent = String(n);
        b.disabled = n === 0;
      }
    }

    function applyFilter() {
      for (const [li, p] of rows) li.hidden = !(filter === 'all' || p.source === filter);
      for (const sec of toc.querySelectorAll('.wr-part')) sec.hidden = !sec.querySelector('.wr-row:not([hidden])');
    }

    /* Filtering reorders with FLIP: everything that stays slides to its new place, never a fade of the whole list. */
    function setFilter(src) {
      if (src === filter) return;
      select(null);
      const items = [...toc.querySelectorAll('.wr-ph, .wr-row')];
      const before = new Map();
      if (!reduced()) for (const el of items) if (el.offsetParent) before.set(el, el.getBoundingClientRect());
      filter = src;
      filterBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === src)));
      applyFilter();
      if (reduced()) return;
      for (const el of items) {
        if (!el.offsetParent) continue;
        const a = before.get(el), b = el.getBoundingClientRect();
        if (!a) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 90, easing: 'cubic-bezier(.2,0,0,1)', fill: 'backwards' }); continue; }
        const dx = a.left - b.left, dy = a.top - b.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,0,0,1)' });
      }
    }
    on(filterEl, 'click', (e) => { const b = e.target.closest('.wr-src'); if (b && !b.disabled) setFilter(b.dataset.src); });

    /* pointing and focusing */
    const rowOf = (el) => el?.closest?.('.wr-row');
    on(toc, 'pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const li = rowOf(e.target);
      if (li && rows.has(li)) wantNote(rows.get(li), 90); // a beat of intent, so a sweep down the page doesn't flicker the margin
    });
    on(toc, 'pointerleave', () => clearTimeout(intent));
    on(toc, 'focusin', (e) => { const li = rowOf(e.target); if (li && rows.has(li)) wantNote(rows.get(li)); });
    // no hover (phones, tablets): the first tap shows the note, the second opens the essay
    let sel = null;
    function select(li, p) {
      closeInline();
      sel?.classList.remove('is-sel');
      sel = li;
      if (!li) return;
      li.classList.add('is-sel');
      if (marginOn()) wantNote(p); else openInline(li, p);
    }
    on(toc, 'click', (e) => {
      const a = e.target.closest('.wr-a');
      if (!a || e.target.closest('.wr-read')) return;
      const li = rowOf(a), p = rows.get(li);
      if (!p || !(touchy.matches || !p.url)) return; // a pointer that can hover just follows the link
      if (sel !== li) { e.preventDefault(); select(li, p); }
      else if (!p.url) { e.preventDefault(); select(null); }
    });
    on(document, 'keydown', (e) => {
      if (e.key !== 'Escape' || !sel) return;
      const a = sel.querySelector('.wr-a');
      select(null);
      a?.focus();
    });

    const off = onFeed((d) => {
      const next = writingOf(d);
      const s = JSON.stringify(next.map((p) => [p.id, p.title, p.date, p.url, p.source, p.desc, p.readMins]));
      if (s === sig) return; // nothing that shows has changed
      sig = s;
      posts = next;
      render();
      if (!noteFor || !posts.includes(noteFor)) { noteFor = null; seedNote(); }
    });
    // the margin opens on the epigraph, whenever there is a margin to open
    function seedNote() { const ep = epigraph(); if (ep && marginOn() && !noteFor) fillNote(ep); }
    on(wide, 'change', () => { fitMargin(); select(null); seedNote(); });

    return () => {
      off();
      offs.forEach((f) => f());
      timers.forEach((t) => clearTimeout(t));
      clearTimeout(intent);
      emblem?.destroy();
      open?.em.destroy();
    };
  },
};
