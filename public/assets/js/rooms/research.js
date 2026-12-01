/*
 * research: the gel. Every paper, abstract and talk is a band on an agarose
 * gel under UV, run in lanes by the kind of work it is (see research/works.js
 * for how a work's `type` picks its lane; nothing is guessed). The ladder
 * marks the years and newer work has run further down the slab. A band's
 * brightness is the role. Hover one and it glows and its citation comes up
 * beside it; click and you cut it out of the gel. The figure legend under
 * the slab is the real index, and the way in by keyboard.
 */

import { h, store, reduced } from '../core/util.js';
import { LABS } from '../content/site.js';
import { onFeed, papersOf } from '../data/feed.js';
import { plate, nextRoom } from './shared.js';
import { createGel, warmAtlas } from './research/gel.js';
import { LANES, bandsOf, rangeOf, laneLabel, authorsOf, dateOf, linkOf } from './research/works.js';

const RAN = 'camr:gel-ran';
const ORCID = 'https://orcid.org/0009-0007-9651-9681';

export default {
  id: 'research', path: '/research', label: 'research', numeral: 'III',
  title: 'Research · Camron Farjami',
  mount(view, ctx) {
    const offs = [];
    const on = (el, ev, fn, opt) => { el.addEventListener(ev, fn, opt); offs.push(() => el.removeEventListener(ev, fn, opt)); };
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    const small = () => ctx.small;

    /* ── the room ── */
    const tape = h('p', { class: 'rs-tape', 'aria-hidden': 'true' }, h('span', { text: 'gel 01' }), h('span', { text: '1% agarose' }), h('span', { 'data-samples': '' }));
    // the light switch sits by the label on desktop and under the gel on phones (one is display:none)
    const lightBtns = [];
    const lightSwitch = (where) => h('div', { class: `rs-light rs-light-${where}`, role: 'group', 'aria-label': 'Light source' },
      ...[['uv', 'UV'], ['wl', 'white light']].map(([k, label]) => { const b = h('button', { type: 'button', class: 'rs-lt', 'aria-pressed': 'false', dataset: { light: k } }, label); lightBtns.push(b); return b; }));
    const lightTop = lightSwitch('top'), lightLow = lightSwitch('low');
    const head = h('header', { class: 'rs-head' },
      h('div', { class: 'rs-label' }, plate('Research', { className: 'rs-plate' }), tape),
      lightTop);

    const glass = h('div', { class: 'rs-glass' });
    const cite = h('aside', { class: 'rs-cite panel', hidden: true, 'aria-label': 'Citation' });
    const slab = h('div', { class: 'rs-slab' }, glass, cite);
    const lanesEl = h('div', { class: 'rs-lanes', 'aria-hidden': 'true' });
    const capText = h('span', { class: 'rs-cap-t' }); // set once, from the data
    const legend = h('ol', { class: 'rs-legend', 'aria-label': 'Works, newest first' });
    const benches = h('p', { class: 'rs-benches' }, h('span', { class: 'kicker', text: 'benches' }),
      h('span', { class: 'rs-bench-list' }, ...LABS.map((l, i) => [i ? h('i', { 'aria-hidden': 'true', text: ' · ' }) : null, h('span', { text: l.what.replace(', University of Michigan', '') })]).flat()));
    const fig = h('figure', { class: 'rs-fig' },
      slab, lanesEl, lightLow,
      h('figcaption', { class: 'rs-cap' },
        h('p', { class: 'rs-cap-line' }, h('span', { class: 'rs-fig-n', text: 'Fig. 1' }), capText, h('a', { class: 'rs-orcid', href: ORCID, target: '_blank', rel: 'noopener' }, 'orcid', h('span', { 'aria-hidden': 'true', text: ' ↗' }))),
        legend,
        benches));
    view.append(h('div', { class: 'rs' }, head, fig), nextRoom('research'));
    // the citation's title is set in Redaction, which the site does not load up front: fetch it now,
    // so the first plate never shows a stand-in face
    document.fonts.load('400 24px Redaction').catch(() => {});

    /* ── the gel ── */
    let bands = [], sig = '';
    const lanesFor = (isSmall) => (isSmall ? LANES.slice(1) : LANES).map((l) => l.id);
    const gel = createGel(glass, ctx, {
      lanesFor,
      onLayout: (L, e) => requestAnimationFrame(() => placeLabels(L, e)),
    });

    function placeLabels(L, e) {
      if (!L || !e) return;
      // centred on the lane, left edge on a whole pixel (the mono advances 7 px a character);
      // when neighbours would touch, they stagger over two rows, the way a crowded figure is labelled
      const items = L.lanes.map((ln, k) => ({ text: laneLabel(ln.id, bands).label, mid: ((ln.c0 + ln.c1) / 2) * e.cellW, cls: `${ln.id === 'ladder' ? ' is-ladder' : ''}${k % 2 ? ' is-odd' : ''}` }));
      if (L.p0 >= 0) items.push({ text: 'profile', mid: ((L.p0 + L.p1) / 2) * e.cellW, cls: ' is-prof' });
      let tight = false;
      items.forEach((it, k) => { it.w = it.text.length * 7; it.x = Math.round(it.mid - it.w / 2); if (k && it.x < items[k - 1].x + items[k - 1].w + 10) tight = true; });
      lanesEl.classList.toggle('is-tight', tight);
      lanesEl.replaceChildren(...items.map((it) => h('span', { class: `rs-ln${it.cls}`, style: `left:${it.x}px;--mid:${Math.round(it.w / 2)}px`, text: it.text })));
    }

    /* ── light: UV or white, remembered ── */
    const setLight = (m) => {
      gel.setLight(m);
      fig.dataset.light = m;
      lightBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.light === m)));
      store.set('gel-light', m);
    };
    setLight(store.get('gel-light', 'uv') === 'wl' ? 'wl' : 'uv');
    for (const sw of [lightTop, lightLow]) on(sw, 'click', (e) => { const b = e.target.closest('[data-light]'); if (b) setLight(b.dataset.light); });
    const onTheme = () => gel.retheme();
    on(window, 'themechange', onTheme);

    /* ── the citation: a plate beside the band (desktop), a sheet over the bar (phone) ── */
    let plateFor = -1, plateWant = -1, swapping = false;
    function fillCite(i) {
      const b = bands[i];
      if (!b) return;
      const w = b.w, link = linkOf(w);
      const au = authorsOf(w.authors);
      const venue = w.venue && w.venue.toLowerCase() !== b.kind ? w.venue : '';
      cite.replaceChildren(
        h('p', { class: 'ct-k' }, h('span', { text: `${b.kind} · ${dateOf(w)}` }), b.role ? h('span', { class: 'ct-role', text: b.role }) : ''),
        h('h2', { class: 'ct-t', text: w.title }),
        venue ? h('p', { class: 'ct-v', text: venue }) : '',
        au ? h('p', { class: 'ct-a' }, ...au.names.map((n, k) => [k ? (n.gap ? ' … ' : ', ') : '', n.me ? h('b', { text: n.s }) : n.s]).flat(), au.rest > 0 ? ` … +${au.rest}` : '') : '',
        h('div', { class: 'ct-foot' },
          link ? h('a', { class: 'ct-read', href: link, target: '_blank', rel: 'noopener' }, 'read', h('span', { 'aria-hidden': 'true', text: ' ↗' })) : h('span', { class: 'ct-none', text: 'no link yet' }),
          h('button', { type: 'button', class: 'ct-x', 'aria-label': 'Close' }, h('span', { 'aria-hidden': 'true', text: '×' }))));
      cite.dataset.band = String(i);
    }
    function placeCite(i) {
      if (small()) { cite.style.left = ''; cite.style.top = ''; return; }
      const r = gel.rectOf(i);
      if (!r) return;
      const W = slab.clientWidth, H = slab.clientHeight, cw = Math.min(380, W * 0.42);
      cite.style.width = `${cw}px`;
      const right = r.x + r.w + 18;
      const x = right + cw <= W - 8 ? right : Math.max(8, r.x - cw - 18);
      cite.style.left = `${Math.round(x)}px`;
      const ch = cite.offsetHeight || 200;
      cite.style.top = `${Math.round(Math.max(10, Math.min(H - ch - 10, r.y + r.h / 2 - 34)))}px`;
    }
    /* phones: the sheet must not hide the band it is about, so nudge the page up just enough */
    function keepClear(i) {
      const r = gel.rectOf(i);
      if (!r) return;
      const bandBottom = glass.getBoundingClientRect().top + r.y + r.h + 14;
      const sheetTop = cite.getBoundingClientRect().top;
      if (bandBottom > sheetTop) window.scrollBy({ top: bandBottom - sheetTop, behavior: reduced() ? 'auto' : 'smooth' });
    }
    function syncCite() {
      const st = gel.state;
      plateWant = st.cut >= 0 ? st.cut : st.hover;
      if (swapping || plateWant === plateFor) return;
      if (plateFor >= 0 && !cite.hidden) {
        // the old one out (120 ms), then the new one in (180 ms)
        swapping = true;
        cite.classList.remove('swap-in');
        cite.classList.add('swap-out');
        later(() => { swapping = false; cite.classList.remove('swap-out'); show(plateWant); }, 120);
      } else show(plateWant);
    }
    function show(i) {
      plateFor = i;
      if (i < 0 || !bands[i]) {
        cite.hidden = true; cite.classList.remove('swap-in');
        if (plateWant !== plateFor && plateWant >= 0) syncCite();
        return;
      }
      fillCite(i);
      cite.hidden = false;
      cite.classList.toggle('is-pinned', gel.state.cut === i);
      placeCite(i);
      cite.classList.remove('swap-in'); void cite.offsetWidth; cite.classList.add('swap-in');
      if (small()) keepClear(i);
      if (plateWant !== plateFor) syncCite(); // something changed while the old one faded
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
      set('cut', st.cut === i ? -1 : i);
    }

    /* pointer over the slab; the slab's place on the page is measured on resize, never per move */
    let hideT = 0, raf = 0, px = 0, py = 0, gx = 0, gy = 0;
    const measureGlass = () => { const r = glass.getBoundingClientRect(); gx = r.left + window.scrollX; gy = r.top + window.scrollY; };
    const glassRo = new ResizeObserver(measureGlass);
    glassRo.observe(glass);
    offs.push(() => glassRo.disconnect());
    const pick = () => { raf = 0; setHover(gel.running ? -1 : gel.bandAt(px, py, 0.6, { left: gx - window.scrollX, top: gy - window.scrollY })); };
    const setHover = (i) => {
      clearTimeout(hideT);
      glass.style.cursor = i >= 0 ? 'pointer' : '';
      if (i >= 0) { set('hover', i); return; }
      // a short grace so the pointer can cross to the plate
      if (gel.state.hover >= 0) hideT = later(() => set('hover', -1), 160);
    };
    on(glass, 'pointerenter', measureGlass);
    on(glass, 'pointermove', (e) => { if (e.pointerType !== 'mouse') return; px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(pick); });
    on(glass, 'pointerleave', (e) => { if (e.pointerType === 'mouse') setHover(-1); });
    on(cite, 'pointerenter', () => clearTimeout(hideT));
    on(cite, 'pointerleave', (e) => { if (e.pointerType === 'mouse' && gel.state.hover >= 0) hideT = later(() => set('hover', -1), 120); });
    on(glass, 'click', (e) => {
      const i = gel.bandAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 0.6 : 2.4);
      if (i >= 0) cutBand(i);
      else if (gel.state.cut >= 0) set('cut', -1);
    });
    on(cite, 'click', (e) => { if (e.target.closest('.ct-x')) { set('hover', -1); set('cut', -1); } });
    on(document, 'keydown', (e) => {
      if (e.key !== 'Escape') return;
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
          h('button', { type: 'button', class: 'rs-pick', 'aria-pressed': 'false' },
            h('i', { class: `rs-sw${b.exact ? '' : ' is-smear'}`, 'aria-hidden': 'true' }),
            h('span', { class: 'rs-y', text: String(w.year) }),
            h('span', { class: 'rs-k', text: b.kind }),
            h('span', { class: 'rs-t', text: w.title }),
            h('span', { class: 'rs-r', text: b.role || '' })),
          link ? h('a', { class: 'rs-go', href: link, target: '_blank', rel: 'noopener', 'aria-label': `Read: ${w.title}` }, h('span', { 'aria-hidden': 'true', text: '↗' })) : h('span', { class: 'rs-go is-none', 'aria-hidden': 'true' }));
        rows.push(li);
        return li;
      }));
      if (!bands.length) legend.append(h('li', { class: 'rs-empty' }, 'The gel is empty right now. ', h('a', { class: 'link', href: ORCID, target: '_blank', rel: 'noopener', text: 'ORCID has them.' })));
      mark();
    }

    function render(d) {
      const works = papersOf(d);
      const next = bandsOf(works);
      const s = JSON.stringify(next.map((b) => [b.key, b.lane, b.t, b.tone, b.w.title, b.w.url, b.w.venue, (b.w.authors || []).length]));
      if (s === sig) return; // nothing that shows has changed
      const first = !sig;
      sig = s;
      const keep = gel.state.cut >= 0 ? bands[gel.state.cut]?.key : null;
      bands = next;
      const range = rangeOf(bands);
      gel.setData(bands, range);
      capText.textContent = `Works by kind, ${range.years[0]}-${range.years[range.years.length - 1]}.`;
      tape.querySelector('[data-samples]').textContent = `${bands.length} samples`;
      renderLegend();
      const at = keep ? bands.findIndex((b) => b.key === keep) : -1;
      gel.set('hover', -1); gel.set('lit', -1); gel.set('cut', at);
      plateFor = -2; syncCite();
      if (first) maybeRun();
    }

    /* the run: once a session, the bands leave the wells and slow into place */
    let started = false, pendingRun = false;
    function maybeRun() {
      let ran = false;
      try { ran = sessionStorage.getItem(RAN) === '1'; sessionStorage.setItem(RAN, '1'); } catch { /* private mode */ }
      if (ran) return;
      gel.hold();
      if (started) later(() => gel.run(), 160); else pendingRun = true;
    }

    // The canvas starts in two small idle steps after the room's DOM is in: first its glyph atlas is
    // built and snapshotted off-screen, then the gel itself, so neither lands in a frame of the title's flight.
    const ric = window.requestIdleCallback || ((fn) => setTimeout(fn, 16));
    const cic = window.cancelIdleCallback || clearTimeout;
    let startIdle = ric(() => {
      try { warmAtlas(gel.themes[gel.light]); } catch { /* the gel's own first frame will do it */ }
      startIdle = ric(() => {
        startIdle = 0;
        gel.start();
        started = true;
        if (pendingRun) later(() => gel.run(), 120);
      }, { timeout: 120 });
    }, { timeout: 90 });

    const onResize = () => { measureGlass(); if (plateFor >= 0 && !cite.hidden) placeCite(plateFor); };
    on(window, 'resize', onResize);
    const off = onFeed(render);

    return () => {
      off();
      offs.forEach((f) => f());
      timers.forEach((t) => clearTimeout(t));
      clearTimeout(hideT);
      if (startIdle) cic(startIdle);
      cancelAnimationFrame(raf);
      gel.destroy();
    };
  },
};
