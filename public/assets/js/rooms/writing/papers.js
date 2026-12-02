/*
 * writing/papers.js: the book's last part, the papers, with a gel as its
 * figure. Every paper, abstract and talk is a band on an agarose gel under
 * UV, run in lanes by the kind of work it is (writing/works.js says how a
 * work's `type` picks its lane; nothing is guessed). The ladder marks the
 * years and newer work has run further down. A band's brightness is the
 * role. Point at a band and it glows, its lane lights and it wobbles; its
 * citation comes up beside it; click and you cut it out of the gel. Poke the
 * jelly anywhere and a ring runs through it. The legend under the slab is the
 * real index, and the way in by keyboard.
 *
 * The gel's canvas starts only when the figure comes near the screen, and it
 * runs (the bands leave their wells and slow into place, once a session)
 * when you can see it.
 */

import { h, store, reduced } from '../../core/util.js';
import { LABS } from '../../content/site.js';
import { createGel, warmAtlas } from './gel.js';
import { LANES, bandsOf, rangeOf, laneLabel, authorsOf, dateOf, linkOf } from './works.js';
import { stem, key } from './book.js';

const RAN = 'camr:gel-ran';
const ORCID = 'https://orcid.org/0009-0007-9651-9681';
export const slugOf = (w) => key(w?.title).split(' ').slice(0, 6).join('-');

export function mountPapers(sec, ctx, { onPlay } = {}) {
  const offs = [];
  const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const small = () => ctx.small;

  /* ── the part ── */
  const num = h('span', { class: 'wr-pn', text: 'IV' });
  const samples = h('span', { text: '' });
  const tape = h('p', { class: 'rs-tape', 'aria-hidden': 'true' }, h('span', { text: 'gel 01' }), h('span', { text: '1% agarose' }), samples);
  const lightBtns = [];
  const lightSw = h('div', { class: 'rs-light', role: 'group', 'aria-label': 'Light source' },
    ...[['uv', 'UV'], ['wl', 'white light']].map(([k, label]) => { const b = h('button', { type: 'button', class: 'rs-lt', 'aria-pressed': 'false', 'data-press': 'off', dataset: { light: k } }, label); lightBtns.push(b); return b; }));
  const chip = h('button', { type: 'button', class: 'play-key rs-play', 'aria-label': 'Play paper plane' }, 'paper plane');
  const head = h('header', { class: 'rs-head' },
    h('h2', { class: 'wr-ph', id: 'papers-h' }, num, ' ', h('span', { class: 'wr-pt', text: 'Papers' })),
    h('p', { class: 'rs-lede', text: 'Every paper, abstract and talk, run on a gel by kind. Newer work has run further down, and the bright bands are the ones I led.' }),
    h('div', { class: 'rs-tools' }, tape, lightSw, chip));

  const glass = h('div', { class: 'rs-glass' });
  const cite = h('aside', { class: 'rs-cite panel', hidden: true, 'aria-label': 'Citation' });
  const slab = h('div', { class: 'rs-slab' }, glass, cite);
  const lanesEl = h('div', { class: 'rs-lanes', 'aria-hidden': 'true' });
  const capText = h('span', { class: 'rs-cap-t' });
  const legend = h('ol', { class: 'rs-legend', 'aria-label': 'Works, newest first' });
  const benches = h('p', { class: 'rs-benches' }, h('span', { class: 'kicker', text: 'benches' }),
    h('span', { class: 'rs-bench-list' }, ...LABS.map((l, i) => [i ? h('i', { 'aria-hidden': 'true', text: ' · ' }) : null, h('span', { text: l.what.replace(', University of Michigan', '') })]).flat()));
  const fig = h('figure', { class: 'rs-fig' },
    slab, lanesEl,
    h('figcaption', { class: 'rs-cap' },
      h('p', { class: 'rs-cap-line' }, h('span', { class: 'rs-fig-n', text: 'Fig. 1' }), capText, h('a', { class: 'rs-orcid', href: ORCID, target: '_blank', rel: 'noopener' }, 'orcid', h('span', { 'aria-hidden': 'true', text: ' ↗' }))),
      legend,
      benches));
  sec.append(head, fig);
  on(chip, 'click', () => onPlay?.(chip));

  /* ── the gel ── */
  let bands = [], sig = '', here = new Map();
  const lanesFor = (isSmall) => (isSmall ? LANES.slice(1) : LANES).map((l) => l.id);
  const gel = createGel(glass, ctx, { lanesFor, onLayout: (L, e) => requestAnimationFrame(() => placeLabels(L, e)) });

  const laneEls = new Map();
  function placeLabels(L, e) {
    if (!L || !e) return;
    // centred on the lane, left edge on a whole pixel (the mono advances 7 px a character);
    // when neighbours would touch, they stagger over two rows, the way a crowded figure is labelled
    const items = L.lanes.map((ln, k) => ({ id: ln.id, text: laneLabel(ln.id, bands).label, mid: ((ln.c0 + ln.c1) / 2) * e.cellW, cls: `${ln.id === 'ladder' ? ' is-ladder' : ''}${k % 2 ? ' is-odd' : ''}` }));
    if (L.p0 >= 0) items.push({ id: 'profile', text: 'profile', mid: ((L.p0 + L.p1) / 2) * e.cellW, cls: ' is-prof' });
    let tight = false;
    items.forEach((it, k) => { it.w = it.text.length * 7; it.x = Math.round(it.mid - it.w / 2); if (k && it.x < items[k - 1].x + items[k - 1].w + 10) tight = true; });
    lanesEl.classList.toggle('is-tight', tight);
    laneEls.clear();
    lanesEl.replaceChildren(...items.map((it) => { const s = h('span', { class: `rs-ln${it.cls}`, style: `left:${it.x}px;--mid:${Math.round(it.w / 2)}px`, text: it.text }); laneEls.set(it.id, s); return s; }));
  }
  /* the lane under the pointer lights its label too */
  let laneOn = null;
  function setLane(id) {
    if (id === laneOn) return;
    laneEls.get(laneOn)?.classList.remove('is-on');
    laneOn = id;
    laneEls.get(id)?.classList.add('is-on');
    gel.setLane(id);
  }

  /* ── light: UV or white, remembered ── */
  const setLight = (m) => {
    gel.setLight(m);
    fig.dataset.light = m;
    lightBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.light === m)));
    store.set('gel-light', m);
  };
  setLight(store.get('gel-light', 'uv') === 'wl' ? 'wl' : 'uv');
  on(lightSw, 'click', (e) => { const b = e.target.closest('[data-light]'); if (b) setLight(b.dataset.light); });
  on(window, 'themechange', () => gel.retheme());

  /* ── citations: one plate per band, made once per data change, shown one at a time (never rewritten) ── */
  const plates = [];
  function makePlates() {
    plates.length = 0;
    cite.replaceChildren(...bands.map((b, i) => {
      const w = b.w, link = linkOf(w), mine = here.get(stem(w.title));
      const au = authorsOf(w.authors);
      const venue = w.venue && w.venue.toLowerCase() !== b.kind ? w.venue : '';
      const el = h('div', { class: 'ct', hidden: true, dataset: { i: String(i) } },
        h('p', { class: 'ct-k' }, h('span', { text: `${b.kind} · ${dateOf(w)}` }), b.role ? h('span', { class: 'ct-role', text: b.role }) : ''),
        h('h3', { class: 'ct-t', text: w.title }),
        venue ? h('p', { class: 'ct-v', text: venue }) : '',
        au ? h('p', { class: 'ct-a' }, ...au.names.map((n, k) => [k ? (n.gap ? ' … ' : ', ') : '', n.me ? h('b', { text: n.s }) : n.s]).flat(), au.rest > 0 ? ` … +${au.rest}` : '') : '',
        h('div', { class: 'ct-foot' },
          h('span', { class: 'ct-links' },
            link ? h('a', { class: 'ct-read', href: link, target: '_blank', rel: 'noopener' }, 'read', h('span', { 'aria-hidden': 'true', text: ' ↗' })) : h('span', { class: 'ct-none', text: 'no link yet' }),
            mine ? h('a', { class: 'ct-read', href: mine }, 'on this site', h('span', { 'aria-hidden': 'true', text: ' →' })) : ''),
          h('button', { type: 'button', class: 'ct-x', 'aria-label': 'Close' }, h('span', { 'aria-hidden': 'true', text: '×' }))));
      plates.push(el);
      return el;
    }));
  }
  function placeCite(i) {
    if (small()) { cite.style.left = ''; cite.style.top = ''; return; }
    const r = gel.rectOf(i);
    if (!r) return;
    const Wd = slab.clientWidth, Ht = slab.clientHeight, cw = Math.min(380, Wd * 0.42);
    cite.style.width = `${cw}px`;
    const right = r.x + r.w + 18;
    const left = right + cw <= Wd - 8;
    const x = left ? right : Math.max(8, r.x - cw - 18);
    cite.style.left = `${Math.round(x)}px`;
    cite.style.transformOrigin = left ? '0 40px' : '100% 40px';
    const chh = cite.offsetHeight || 200;
    cite.style.top = `${Math.round(Math.max(10, Math.min(Ht - chh - 10, r.y + r.h / 2 - 34)))}px`;
  }
  /* phones: the sheet must not hide the band it is about, so nudge the page up just enough */
  function keepClear(i) {
    const r = gel.rectOf(i);
    if (!r) return;
    const bandBottom = glass.getBoundingClientRect().top + r.y + r.h + 14;
    const sheetTop = cite.getBoundingClientRect().top;
    if (bandBottom > sheetTop) window.scrollBy({ top: bandBottom - sheetTop, behavior: reduced() ? 'auto' : 'smooth' });
  }
  let plateFor = -1, plateWant = -1, swapping = false;
  function syncCite() {
    const st = gel.state;
    plateWant = st.cut >= 0 ? st.cut : st.hover;
    if (swapping || plateWant === plateFor) return;
    if (plateFor >= 0 && !cite.hidden && !reduced()) {
      // the old one out (120 ms), then the new one in, with a little spring
      swapping = true;
      cite.classList.remove('swap-in', 'pop-in');
      cite.classList.add('swap-out');
      later(() => { swapping = false; cite.classList.remove('swap-out'); show(plateWant); }, 120);
    } else show(plateWant);
  }
  function show(i) {
    plateFor = i;
    if (i < 0 || !bands[i]) {
      cite.hidden = true; cite.classList.remove('swap-in', 'pop-in');
      plates.forEach((p) => { p.hidden = true; });
      if (plateWant !== plateFor && plateWant >= 0) syncCite();
      return;
    }
    plates.forEach((p, k) => { p.hidden = k !== i; });
    cite.hidden = false;
    const pinned = gel.state.cut === i;
    cite.classList.toggle('is-pinned', pinned);
    placeCite(i);
    cite.classList.remove('swap-in', 'pop-in'); void cite.offsetWidth; cite.classList.add(pinned ? 'pop-in' : 'swap-in');
    if (small()) keepClear(i);
    if (plateWant !== plateFor) syncCite();
  }

  /* ── state: hover (pointer on a band), lit (a legend row), cut (pinned) ── */
  const rows = [];
  function mark() {
    const { hover, lit, cut } = gel.state;
    rows.forEach((li, k) => {
      li.classList.toggle('is-lit', k === hover || k === lit || k === cut);
      li.querySelector('.rs-pick')?.setAttribute('aria-pressed', String(k === cut));
    });
  }
  function set(which, i) { gel.set(which, i); mark(); syncCite(); }
  function cutBand(i) {
    const st = gel.state;
    const opening = st.cut !== i;
    set('cut', opening ? i : -1);
    if (opening) gel.wobble(i, 1);
  }

  /* pointer over the slab; the slab's place on the page is measured on resize, never per move */
  let hideT = 0, raf = 0, px = 0, py = 0, gx = 0, gy = 0;
  const measureGlass = () => { const r = glass.getBoundingClientRect(); gx = r.left + window.scrollX; gy = r.top + window.scrollY; };
  const glassRo = new ResizeObserver(measureGlass);
  glassRo.observe(glass);
  offs.push(() => glassRo.disconnect());
  const at = () => ({ left: gx - window.scrollX, top: gy - window.scrollY });
  const pick = () => {
    raf = 0;
    const a = at();
    setLane(gel.running ? null : gel.laneAt(px, py, a));
    setHover(gel.running ? -1 : gel.bandAt(px, py, 0.6, a));
  };
  const setHover = (i) => {
    clearTimeout(hideT);
    glass.style.cursor = i >= 0 ? 'pointer' : '';
    if (i >= 0) { if (gel.state.hover !== i) gel.wobble(i, 0.55); set('hover', i); return; }
    // a short grace so the pointer can cross to the plate
    if (gel.state.hover >= 0) hideT = later(() => set('hover', -1), 160);
  };
  on(glass, 'pointerenter', measureGlass);
  on(glass, 'pointermove', (e) => { if (e.pointerType !== 'mouse') return; px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(pick); });
  on(glass, 'pointerleave', (e) => { if (e.pointerType === 'mouse') { setLane(null); setHover(-1); } });
  on(glass, 'pointerdown', (e) => { if (!gel.running) gel.poke(e.clientX, e.clientY); });
  on(cite, 'pointerenter', () => clearTimeout(hideT));
  on(cite, 'pointerleave', (e) => { if (e.pointerType === 'mouse' && gel.state.hover >= 0) hideT = later(() => set('hover', -1), 120); });
  on(glass, 'click', (e) => {
    const i = gel.bandAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 0.6 : 2.4);
    if (i >= 0) cutBand(i);
    else if (gel.state.cut >= 0) set('cut', -1);
  });
  on(cite, 'click', (e) => { if (e.target.closest('.ct-x')) { set('hover', -1); set('cut', -1); } });
  on(document, 'keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('.gs:not([hidden])')) return;
    const st = gel.state;
    if (st.cut < 0 && st.hover < 0) return;
    const back = st.cut >= 0 ? rows[st.cut]?.querySelector('.rs-pick') : null;
    set('hover', -1); set('cut', -1);
    if (back && cite.contains(document.activeElement)) back.focus();
  });
  // a tap outside the sheet closes it on phones
  on(document, 'pointerdown', (e) => {
    if (!small() || gel.state.cut < 0) return;
    if (e.target.closest('.rs-cite, .rs-glass, .rs-pick, .bar-m')) return;
    set('cut', -1);
  });

  /* the legend: one row per work, the keyboard's way into the gel */
  on(legend, 'pointerover', (e) => { const li = e.target.closest('.rs-row'); if (li) set('lit', Number(li.dataset.i)); });
  on(legend, 'pointerleave', () => set('lit', -1));
  on(legend, 'focusin', (e) => { const li = e.target.closest('.rs-row'); if (li) set('lit', Number(li.dataset.i)); });
  on(legend, 'focusout', (e) => { if (!legend.contains(e.relatedTarget)) set('lit', -1); });
  on(legend, 'click', (e) => { const b = e.target.closest('.rs-pick'); if (b) cutBand(Number(b.closest('.rs-row').dataset.i)); });

  function renderLegend() {
    rows.length = 0;
    legend.replaceChildren(...bands.map((b, k) => {
      const w = b.w, link = linkOf(w);
      const li = h('li', { class: 'rs-row', dataset: { i: String(k) }, style: `--tone:${b.tone}` },
        h('button', { type: 'button', class: 'rs-pick', 'aria-pressed': 'false', 'data-press': 'off' },
          h('i', { class: `rs-sw${b.exact ? '' : ' is-smear'}`, 'aria-hidden': 'true' }),
          h('span', { class: 'rs-m' }, h('span', { class: 'rs-y', text: String(w.year) }), h('span', { class: 'rs-k', text: b.kind }), b.role ? h('span', { class: 'rs-r', text: b.role }) : ''),
          h('span', { class: 'rs-t', text: w.title })),
        link ? h('a', { class: 'rs-go', href: link, target: '_blank', rel: 'noopener', 'aria-label': `Read: ${w.title}` }, h('span', { 'aria-hidden': 'true', text: '↗' })) : h('span', { class: 'rs-go is-none', 'aria-hidden': 'true' }));
      rows.push(li);
      return li;
    }));
    if (!bands.length) legend.append(h('li', { class: 'rs-empty' }, 'The gel is empty right now. ', h('a', { class: 'link', href: ORCID, target: '_blank', rel: 'noopener', text: 'ORCID has them.' })));
    mark();
  }

  let wantFocus = '';
  function setData(works, essayHere = new Map()) {
    const next = bandsOf(works);
    const s = JSON.stringify([next.map((b) => [b.key, b.lane, b.t, b.tone, b.w.title, b.w.url, b.w.venue, (b.w.authors || []).length]), [...essayHere]]);
    if (s === sig) return; // nothing that shows has changed
    const first = !sig;
    sig = s;
    here = essayHere;
    // the pinned band and the focused row, by their paper: the baked list and the live one key a work differently
    const keep = gel.state.cut >= 0 ? bands[gel.state.cut] : null;
    const fi = rows.findIndex((li) => li.contains(document.activeElement));
    const focusW = fi >= 0 ? bands[fi]?.w : null;
    bands = next;
    const range = rangeOf(bands);
    gel.setData(bands, range);
    capText.textContent = `Works by kind, ${range.years[0]}-${range.years[range.years.length - 1]}.`;
    samples.textContent = `${bands.length} samples`;
    renderLegend();
    makePlates();
    const find = (old) => { if (!old) return -1; const k = bands.findIndex((b) => b.key === old.key); return k >= 0 ? k : bands.findIndex((b) => slugOf(b.w) === slugOf(old.w)); };
    const at2 = find(keep);
    gel.set('hover', -1); gel.set('lit', -1); gel.set('cut', at2); mark();
    plateFor = -2; syncCite();
    if (focusW) rows[find({ key: null, w: focusW })]?.querySelector('.rs-pick')?.focus({ preventScroll: true });
    if (first) { hold(); maybeRun(); if (wantFocus) focus(wantFocus); }
  }

  /* ── starting: the canvas near the screen, the run once you can see it ── */
  let started = false, starting = false, runPending = false, seen = false;
  const ric = window.requestIdleCallback || ((fn) => setTimeout(fn, 16));
  const cic = window.cancelIdleCallback || clearTimeout;
  let idle = 0;
  function startGel() {
    if (started || starting) return;
    starting = true;
    // two small idle steps after the room's DOM is in: the glyph atlas first, then the gel, so neither
    // lands in a frame of the title's flight or of a scroll
    idle = ric(() => {
      try { warmAtlas(gel.themes[gel.light]); } catch { /* the gel's first frame will do it */ }
      idle = ric(() => {
        idle = 0; started = true;
        gel.start();
        maybeRun();
      }, { timeout: 140 });
    }, { timeout: 100 });
  }
  /* the run: once a session, the bands wait in their wells and leave them when the gel is in view */
  function hold() {
    let ran = false;
    try { ran = sessionStorage.getItem(RAN) === '1'; } catch { /* private mode */ }
    if (ran || reduced()) return;
    runPending = true;
    gel.hold();
  }
  function maybeRun() {
    if (!runPending || !started || !seen || !bands.length) return;
    runPending = false;
    try { sessionStorage.setItem(RAN, '1'); } catch { /* private mode */ }
    later(() => gel.run(), 140);
  }
  const near = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { near.disconnect(); startGel(); } }, { rootMargin: '400px 0px' });
  near.observe(slab);
  const seenIo = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seen = true; seenIo.disconnect(); maybeRun(); } }, { threshold: 0.35 });
  seenIo.observe(slab);
  offs.push(() => { near.disconnect(); seenIo.disconnect(); });

  const onResize = () => { measureGlass(); if (plateFor >= 0 && !cite.hidden) placeCite(plateFor); };
  on(window, 'resize', onResize);

  /* a paper asked for by the URL (?paper=slug): cut its band and bring it into view */
  function focus(slug) {
    wantFocus = slug;
    if (!bands.length) return;
    const i = bands.findIndex((b) => slugOf(b.w) === slug);
    wantFocus = '';
    if (i < 0) return;
    set('cut', i);
    rows[i]?.querySelector('.rs-pick')?.focus({ preventScroll: true });
  }

  return {
    setData,
    focus,
    setNumeral(n) { if (num.textContent !== n) num.textContent = n; },
    get bands() { return bands; },
    destroy() {
      offs.forEach((f) => f());
      timers.forEach((t) => clearTimeout(t));
      clearTimeout(hideT);
      if (idle) cic(idle);
      cancelAnimationFrame(raf);
      gel.destroy();
    },
  };
}
