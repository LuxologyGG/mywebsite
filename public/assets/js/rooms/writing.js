/*
 * writing: one book. Its contents page lists the essays in parts (I On
 * suffering, II On living longer, III On minds), each title run out to its
 * date on a line of leader dots, and its last part is the papers, with a gel
 * as the figure (writing/papers.js; /research lands there, on #papers).
 *
 * Point at a title and its dots ink in, and its first line comes up in the
 * margin beside the essay's mark. The mark is a toy (writing/emblem.js): its
 * glyphs shy away from the pointer and scatter when poked. Click it and the
 * page folds into a paper plane (writing/plane.js); there is no play button
 * (a keyboard has a play key, unseen until focused). On
 * a phone the note opens under its title (a second tap opens the essay) and
 * a parked plane by the title is the way into the game.
 *
 * Palette: every essay, every paper (/writing?paper=…#papers), and the game
 * (/writing?play=plane opens it).
 */

import { h, fmtDate, reduced } from '../core/util.js';
import { onFeed, writingOf, papersOf } from '../data/feed.js';
import { fx } from '../ui/fx.js';
import { sfx } from '../ui/sfx.js';
import { plate, nextRoom, ORDER } from './shared.js';
import { arrange, splitTitle, firstLine, SOURCES, sourceLabel, essaysOf, wordsOf, roman, key } from './writing/book.js';
import { createEmblem } from './writing/emblem.js';
import { markFor } from './writing/marks.js';
import { glyphs } from './writing/glyphs.js';
import { mountPapers, slugOf } from './writing/papers.js';
import { kindOf } from './writing/works.js';
import { createPlane } from './writing/plane.js';

const EPIGRAPH = 'natural is not an argument'; // the margin's line before you point at anything
const HOMA = 'https://homa.bio/blog';

const metaOf = (p) => [p.readMins ? `${p.readMins} min` : '', sourceLabel(p.source)].filter(Boolean).join(' · ');
const isExternal = (url) => /^https?:/i.test(url || '') && !url.startsWith(location.origin);
/* a short name for an essay, for the signs in the game: the title proper, lower case, at most five words */
const shortOf = (t) => key(splitTitle(t).main).split(' ').slice(0, 5).join(' ');

let latest = null, watching = false; // the feed, for the palette, once anyone has asked
let live = null; // the mounted room, while it is mounted

export default {
  id: 'writing', path: '/writing', label: 'writing', numeral: 'III',
  title: 'Writing · Camron Farjami',
  mount(view, ctx) {
    const offs = [];
    const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    const touchy = window.matchMedia('(hover: none)');
    const G = glyphs();
    on(window, 'themechange', () => G.refresh());

    /* ── the head: the title, a parked plane where there is no margin, where it was published, a way down to the papers ── */
    const filterBtns = SOURCES.map((s) => h('button', { type: 'button', class: 'wr-src', 'aria-pressed': String(s.id === 'all'), dataset: { src: s.id } },
      h('span', { class: 'wr-src-l', text: s.label }), h('span', { class: 'wr-src-n', text: '' })));
    const filterEl = h('div', { class: 'wr-filter', role: 'group', 'aria-label': 'Where it was published' }, ...filterBtns);
    const jumpN = h('span', { class: 'wr-jump-n', text: '' });
    const jump = h('a', { class: 'wr-jump', href: '/writing#papers' }, h('span', { text: 'papers' }), jumpN, h('span', { class: 'wr-jump-a', 'aria-hidden': 'true', text: '↓' }));
    const headEmb = h('div', { class: 'wr-emb wr-emb-head' });
    const headChip = h('button', { type: 'button', class: 'play-key wr-key', 'aria-label': 'Play paper plane' }, 'paper plane');
    const headToy = h('div', { class: 'wr-toy wr-toy-head' }, headEmb, headChip);
    const head = h('header', { class: 'wr-head' },
      h('div', { class: 'wr-top' }, plate('Writing', { className: 'wr-plate' }), headToy),
      h('div', { class: 'wr-bar' }, filterEl, jump));

    /* ── the margin: the mark (a toy that is the game's way in), and one note per essay, shown one at a time ── */
    const marginEmb = h('div', { class: 'wr-emb' });
    const marginChip = h('button', { type: 'button', class: 'play-key wr-key', 'aria-label': 'Play paper plane' }, 'paper plane');
    const notesEl = h('div', { class: 'wr-notes', 'aria-hidden': 'true' });
    const note = h('div', { class: 'wr-note' }, h('div', { class: 'wr-toy' }, marginEmb, h('span', { class: 'wr-chip-at' }, marginChip)), notesEl);
    const margin = h('aside', { class: 'wr-margin', 'aria-label': 'Margin' }, note);
    const toc = h('div', { class: 'wr-toc' }, h('p', { class: 'wr-wait', text: 'setting the type…' }));
    const page = h('article', { class: 'wr-page' }, head, toc);
    const wr = h('div', { class: 'wr' }, margin, page);
    const papersSec = h('section', { class: 'wr-papers', id: 'papers', 'aria-labelledby': 'papers-h' });
    const folio = h('p', { class: 'wr-folio', 'aria-hidden': 'true', text: (ORDER.find((r) => r.id === 'writing')?.numeral || 'iii').toLowerCase() });
    view.append(wr, papersSec, folio, nextRoom('writing'));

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
    const notes = new Map(); // post -> its margin note

    /* ── the toys ── */
    const emblem = createEmblem(marginEmb, G);
    const parked = createEmblem(headEmb, G, { align: 'center', size: 2, pad: 22 });
    parked.mark('plane');
    let plane = null, back = null;
    /* while the game is up, the page under it can't be tabbed into or clicked; it is left exactly as it was */
    const behind = () => [wr, papersSec, folio, view.querySelector('.next-room')].filter(Boolean);
    const game = () => (plane ||= createPlane(ctx, {
      glyphs: G,
      words: () => wordsOf(posts),
      signs: () => posts.filter((p) => markFor(p.title) !== 'asterism').map((p) => ({ id: markFor(p.title), title: shortOf(p.title) })),
      onClose: (leaving) => {
        behind().forEach((el) => { el.inert = false; });
        if (!leaving && back?.isConnected) back.focus({ preventScroll: true });
        back = null;
        // the game was the URL's (?play=plane): it is over now, so a reload shows the page
        const q = new URLSearchParams(location.search);
        if (q.get('play') === 'plane') { q.delete('play'); const s = q.toString(); history.replaceState(history.state, '', `${location.pathname}${s ? `?${s}` : ''}${location.hash}`); }
      },
    }));
    function play(src) {
      game();
      if (plane.isOpen) return;
      if (src) kickToy(src);
      back = src || (document.activeElement !== document.body ? document.activeElement : null);
      plane.open({ from: sheet() });
      // the page goes inert a frame later, so its style work never lands in the frame that opens the game
      requestAnimationFrame(() => { if (plane?.isOpen) behind().forEach((el) => { el.inert = true; }); });
    }
    function kickToy(el) {
      const r = el.getBoundingClientRect();
      fx.burst(r.left + r.width / 2, r.top + r.height / 2, { n: 10, chars: '✦*·+', speed: 190 });
    }
    // the mark's glyphs: hover scatters them (emblem.js); a press pokes them; a click opens the game
    for (const [box, em] of [[marginEmb, emblem], [headEmb, parked]]) {
      on(box, 'pointerdown', (e) => { em.poke(e.clientX, e.clientY, e.pointerType === 'mouse' ? 1 : 1.3); sfx.play('pop', { pitch: 1.4 }); });
      on(box, 'click', () => play(null));
    }
    for (const chip of [marginChip, headChip]) on(chip, 'click', () => play(chip));

    /* ── the margin note: out 120 ms, in 180 ms; the mark re-sets itself ── */
    let noteFor = null, noteWant = null, noteBusy = false, intent = 0;
    // the margin exists only where there is room for it; below that the note opens under its title
    const wide = window.matchMedia('(min-width: 1025px)');
    const marginOn = () => wide.matches;
    const fitMargin = () => { wr.classList.toggle('no-margin', !wide.matches); papersSec.classList.toggle('no-margin', !wide.matches); };
    fitMargin();
    function wantNote(p, wait = 0) {
      clearTimeout(intent);
      if (!marginOn()) return;
      if (wait) { intent = later(() => wantNote(p), wait); return; }
      noteWant = p;
      if (noteBusy || !p || noteWant === noteFor) return;
      const old = noteFor && notes.get(noteFor);
      if (!old || reduced()) { fillNote(p); return; }
      noteBusy = true;
      old.classList.remove('swap-in');
      old.classList.add('swap-out');
      later(() => { noteBusy = false; old.classList.remove('swap-out'); old.hidden = true; fillNote(noteWant); }, 120);
    }
    function fillNote(p) {
      const was = noteFor && notes.get(noteFor);
      if (was) was.hidden = true;
      noteFor = p;
      const el = notes.get(p);
      if (el) { el.hidden = false; el.classList.remove('swap-in'); void el.offsetWidth; el.classList.add('swap-in'); }
      emblem.show(p);
      if (noteWant && noteWant !== noteFor) wantNote(noteWant);
    }
    const epigraph = () => posts.find((p) => splitTitle(p.title).main.toLowerCase().startsWith(EPIGRAPH)) || posts[0] || null;

    /* ── phones: the note opens under its title ── */
    let open = null;
    function openInline(li, p) {
      closeInline();
      const emb = h('div', { class: 'wr-emb' });
      const chip = h('button', { type: 'button', class: 'play-key wr-key', 'aria-label': 'Play paper plane' }, 'paper plane');
      const link = p.url ? h('a', { class: 'wr-read', href: p.url, target: isExternal(p.url) ? '_blank' : null, rel: 'noopener' }, 'read', h('span', { 'aria-hidden': 'true', text: ' ↗' })) : h('span', { class: 'wr-soon', text: 'not online yet' });
      const box = h('div', { class: 'wr-inl' }, h('div', { class: 'wr-inl-in' },
        h('div', { class: 'wr-toy' }, emb, h('span', { class: 'wr-chip-at' }, chip)),
        h('p', { class: 'wr-line', text: firstLine(p.desc) || splitTitle(p.title).main }),
        h('p', { class: 'wr-meta' }, h('span', { text: metaOf(p) }), link)));
      li.append(box);
      const em = createEmblem(emb, G);
      em.show(p);
      emb.addEventListener('pointerdown', (e) => em.poke(e.clientX, e.clientY, 1.3));
      emb.addEventListener('click', () => play(null));
      chip.addEventListener('click', () => play(chip));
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
      later(() => o.box.remove(), reduced() ? 0 : 260);
    }

    /* ── the contents ── */
    let partsN = 0;
    function render() {
      select(null);
      rows.clear();
      const book = arrange(posts);
      partsN = book.length;
      toc.replaceChildren(...book.map(({ part, n, posts: list }) => h('section', { class: 'wr-part', dataset: { part: part.id } },
        h('h2', { class: 'wr-ph' }, h('span', { class: 'wr-pn', text: n }), ' ', h('span', { class: 'wr-pt', text: part.name })),
        h('ol', { class: 'wr-rows' }, ...list.map((p) => {
          const { main, rest } = splitTitle(p.title);
          const inner = [
            h('span', { class: 'wr-mk', 'aria-hidden': 'true' }),
            h('span', { class: 'wr-t' }, main, rest ? h('span', { class: 'sr-only', text: rest }) : ''),
            h('span', { class: 'wr-ld', 'aria-hidden': 'true' }),
            h('time', { class: 'wr-d', datetime: p.date || '', text: fmtDate(p.date, false) }),
          ];
          const line = firstLine(p.desc);
          const desc = line ? h('span', { class: 'sr-only', text: `. ${line}` }) : '';
          const a = p.url
            ? h('a', { class: 'wr-a', href: p.url, target: isExternal(p.url) ? '_blank' : null, rel: 'noopener' }, ...inner, desc)
            : h('button', { class: 'wr-a is-draft', type: 'button', 'aria-expanded': 'false', 'data-press': 'off' }, ...inner, desc, h('span', { class: 'sr-only', text: ', not online yet' }));
          const li = h('li', { class: 'wr-row', dataset: { src: p.source || '' } }, a);
          rows.set(li, p);
          return li;
        })))));
      if (!posts.length) toc.append(h('p', { class: 'wr-empty' }, 'Nothing here yet. ', h('a', { class: 'link', href: HOMA, target: '_blank', rel: 'noopener', text: 'homa.bio has the essays.' })));
      // the margin's notes, one per essay, made now so pointing never rewrites text
      notes.clear();
      notesEl.replaceChildren(...posts.map((p) => {
        const epi = p === epigraph();
        const el = h('div', { class: 'wr-nt', hidden: true },
          h('p', { class: 'wr-line', text: firstLine(p.desc) || splitTitle(p.title).main }),
          h('p', { class: 'wr-meta', text: epi ? `from ${splitTitle(p.title).main}` : metaOf(p) }));
        notes.set(p, el);
        return el;
      }));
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
        if (!a) { el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 90, easing: 'cubic-bezier(.3,1.3,.5,1)', fill: 'backwards' }); continue; }
        const dx = a.left - b.left, dy = a.top - b.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,1.2,.5,1)' });
      }
    }
    on(filterEl, 'click', (e) => { const b = e.target.closest('.wr-src'); if (b && !b.disabled) setFilter(b.dataset.src); });

    /* the way down to the papers */
    on(jump, 'click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      papersSec.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
      history.replaceState(history.state, '', `${location.pathname}${location.search}#papers`);
    });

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
    /* opening an essay: the title springs forward and a few glyphs fly from where you clicked */
    function launchRow(a, e) {
      a.classList.remove('is-going'); void a.offsetWidth; a.classList.add('is-going');
      later(() => a.classList.remove('is-going'), 650);
      if (e.clientX || e.clientY) fx.burst(e.clientX, e.clientY, { n: 9, chars: '·*+✦', speed: 170 });
      sfx.play('pop', { pitch: 1.15 });
    }
    function nope(a) {
      a.classList.remove('is-nope'); void a.offsetWidth; a.classList.add('is-nope');
      later(() => a.classList.remove('is-nope'), 500);
      sfx.play('hit', { pitch: 1.3, gain: 0.6 });
    }
    on(toc, 'click', (e) => {
      const a = e.target.closest('.wr-a');
      if (!a || e.target.closest('.wr-read, .wr-inl')) return;
      const li = rowOf(a), p = rows.get(li);
      if (!p) return;
      if (!touchy.matches && p.url) { launchRow(a, e); return; } // a pointer that can hover just follows the link
      if (!p.url && !touchy.matches) { e.preventDefault(); nope(a); select(li, p); return; }
      if (sel !== li) { e.preventDefault(); select(li, p); }
      else if (!p.url) { e.preventDefault(); nope(a); }
      else launchRow(a, e);
    });
    on(document, 'keydown', (e) => {
      if (e.key !== 'Escape' || !sel || plane?.isOpen) return;
      const a = sel.querySelector('.wr-a');
      select(null);
      a?.focus();
    });

    /* ── the papers: the book's last part ── */
    const papers = mountPapers(papersSec, ctx, { onPlay: (chip) => play(chip) });

    /* ── landed on the papers (/research, #papers, ?paper=): the contents set above them after the router has
       scrolled, so put the papers back under the frame once they have, unless the reader has moved since ── */
    let anchored = location.hash === '#papers' || new URLSearchParams(location.search).has('paper');
    const letGo = () => { anchored = false; };
    for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) on(window, ev, letGo, { passive: true, once: true });
    const reanchor = () => { if (anchored) requestAnimationFrame(() => { if (anchored) papersSec.scrollIntoView({ block: 'start' }); }); };

    /* ── the feed: essays and papers come in together ── */
    let arrived = false;
    const off = onFeed((d) => {
      arrived = true;
      latest = d;
      const pubs = papersOf(d);
      const { essays, here } = essaysOf(writingOf(d), pubs);
      const s = JSON.stringify(essays.map((p) => [p.id, p.title, p.date, p.url, p.source, p.desc, p.readMins]));
      if (s !== sig) {
        sig = s;
        posts = essays;
        render();
        if (!noteFor || !posts.includes(noteFor)) { noteFor = null; seedNote(); }
        reanchor();
      }
      papers.setData(pubs, here);
      papers.setNumeral(roman(partsN));
      jumpN.textContent = String(pubs.length);
    });
    // nothing at all after a while (offline, and no copy baked in): say so, and point to where the essays live
    later(() => { if (!arrived) toc.replaceChildren(h('p', { class: 'wr-empty' }, 'The contents are not loading right now. ', h('a', { class: 'link', href: HOMA, target: '_blank', rel: 'noopener', text: 'homa.bio has the essays.' }))); }, 8000);
    // the margin opens on the epigraph, whenever there is a margin to open
    function seedNote() { const ep = epigraph(); if (ep && marginOn() && !noteFor) fillNote(ep); }
    on(wide, 'change', () => { fitMargin(); select(null); seedNote(); });

    /* ── what the page looks like right now, for the plane to fold: the visible text and the column it sits in ── */
    const TONE = [['.wr-plate', 'ink', 2], ['.wr-ph', 'ink', 1], ['.wr-t', 'ink-2', 1], ['.wr-d', 'ink-3', 1], ['.wr-src', 'ink-3', 1], ['.wr-jump', 'ink-3', 1],
      ['.wr-nt:not([hidden]) .wr-line', 'ink', 1], ['.wr-nt:not([hidden]) .wr-meta', 'ink-3', 1], ['.rs-lede', 'ink-2', 1], ['.rs-tape', 'ink-3', 1],
      ['.rs-t', 'ink-2', 1], ['.rs-y', 'ink-3', 1], ['.rs-k', 'ink-3', 1], ['.rs-cap-line', 'ink-2', 1], ['.rs-bench-list', 'ink-3', 1], ['.wr-folio', 'ink-4', 1]];
    function sheet() {
      const vh = window.innerHeight, texts = [];
      let L = Infinity, T = Infinity, R = -Infinity, B = -Infinity;
      const range = document.createRange();
      for (const [q, tone, size] of TONE) {
        for (const el of view.querySelectorAll(q)) {
          const r = el.getBoundingClientRect();
          if (r.bottom < 0 || r.top > vh || r.width < 2 || el.closest('[hidden]')) continue;
          const text = el.textContent.replace(/\s+/g, ' ').trim();
          if (!text) continue;
          // one entry per line box, the characters shared out by width
          range.selectNodeContents(el);
          const lines = [...range.getClientRects()].filter((x) => x.width > 1);
          const total = lines.reduce((s, x) => s + x.width, 0) || r.width;
          let at = 0;
          for (const ln of (lines.length ? lines : [r])) {
            const n = Math.round((text.length * ln.width) / total);
            const part = text.slice(at, at + n);
            at += n;
            if (part.trim()) texts.push({ text: part, left: ln.left, top: ln.top, width: ln.width, height: ln.height, tone, size });
          }
          L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom);
        }
      }
      if (!texts.length) return null;
      const pad = 22;
      return { texts, rect: { left: L - pad, top: Math.max(0, T - pad), right: R + pad, bottom: Math.min(vh, B + pad) } };
    }

    /* ── asked for by the URL: the game (?play=plane), a paper (?paper=…) ── */
    const q = new URLSearchParams(location.search);
    if (q.get('paper')) papers.focus(q.get('paper'));
    if (q.get('play') === 'plane') later(() => play(null), reduced() ? 120 : 650);

    live = { play: () => play(null) };
    // the game's glyphs are made while the reader reads; its stage when a hand goes towards a way in (a pointer
    // over a toy or a chip, a finger on one, a chip focused), so the fold's first frame only has to show it
    let unwarm = () => {}, prep = 0;
    const ric = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
    const cic = window.cancelIdleCallback || clearTimeout;
    later(() => { unwarm = G.warm([['ink', 1], ['ink-2', 1], ['ink-3', 1], ['ink-4', 1], ['accent', 1], ['ink', 2], ['ink-2', 2]]); }, 1500);
    const prime = (e) => {
      if (plane || prep) return;
      if (e.type === 'pointerdown') { game().prepare(); return; }
      prep = ric(() => { prep = 0; game().prepare(); }, { timeout: 150 });
    };
    for (const el of [margin, headToy, papersSec.querySelector('.rs-play')].filter(Boolean)) {
      on(el, 'pointerenter', prime);
      on(el, 'pointerdown', prime);
      on(el, 'focusin', prime);
    }
    on(toc, 'pointerdown', (e) => { if (e.target.closest('.wr-inl .wr-toy')) prime(e); });

    return () => {
      live = null;
      unwarm();
      if (prep) cic(prep);
      off();
      offs.forEach((f) => f());
      timers.forEach((t) => clearTimeout(t));
      clearTimeout(intent);
      plane?.destroy();
      emblem.destroy();
      parked.destroy();
      open?.em.destroy();
      papers.destroy();
    };
  },
  commands(go) {
    if (!watching) { watching = true; onFeed((d) => { latest = d; }); }
    const out = [{ group: 'Play', label: 'paper plane', hint: 'writing', icon: '▶', keys: 'game plane paper fly throw glide', run: () => (live ? live.play() : go('/writing?play=plane')) }];
    if (!latest) return out;
    const pubs = papersOf(latest);
    const { essays } = essaysOf(writingOf(latest), pubs);
    for (const p of essays) {
      out.push({
        group: 'Writing', label: splitTitle(p.title).main, hint: [fmtDate(p.date, false), sourceLabel(p.source)].filter(Boolean).join(' · '), icon: 'III', keys: p.desc || '',
        run: () => { if (!p.url) go('/writing'); else if (isExternal(p.url)) window.open(p.url, '_blank', 'noopener'); else location.href = p.url; },
      });
    }
    for (const w of pubs) {
      out.push({
        group: 'Papers', label: w.title, hint: `${kindOf(w)} · ${w.year || ''}`.trim(), icon: '¶', keys: `${w.venue || ''} ${(w.authors || []).join(' ')}`,
        run: () => go(`/writing?paper=${slugOf(w)}#papers`, { force: true }),
      });
    }
    return out;
  },
};
