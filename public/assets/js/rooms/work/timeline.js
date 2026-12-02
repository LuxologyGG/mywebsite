/*
 * work/timeline.js: the long version, under the shelf (it was /resume, and
 * /resume still lands here, on #timeline). A swimlane graph, like `git log
 * --graph` or a metro map: six lanes (research, clinical, building, teaching,
 * school, honors) run down the page and every entry is a node on its own
 * lane. The rows are set once and never change. The entry crossing the
 * reading line lights up, and the figure beside the list turns into that
 * entry's specimen as you scroll: the scroll position is the morph, so it
 * plays backwards when you scroll back.
 *
 * The details beside the figure wait until the page stops moving, then swap
 * once: text never changes under your eyes while you scroll.
 *
 * Toys: a row you point at wiggles its node and lights its lanes; the figure
 * parts around the pointer and rings when you poke it. The PDF is one button;
 * the source of truth stays on Google Drive.
 */

import { h } from '../../core/util.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { ENTRIES, SKILLS, LANGUAGES, CERTS } from '../../content/resume.js';
import { RESUME } from '../../content/site.js';
import { createFigure } from './figure.js';
import { reduced } from './spring.js';
import { bag, afterCarry } from './shelf.js';

export const LANES = ['research', 'clinical', 'building', 'teaching', 'school', 'honors'];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SETTLE_MS = 200; // the details swap this long after the last scroll

export function yearsOf() {
  const ys = ENTRIES.map((e) => e.year).filter((y) => typeof y === 'number');
  return [Math.min(...ys), Math.max(...ys)];
}

/* mountTimeline(sec, ctx) fills the #timeline section; returns { reveal(id), destroy() } */
export function mountTimeline(sec, ctx) {
  const L = bag();
  const list = ENTRIES; // newest first
  const span = Object.fromEntries(LANES.map((l) => [l, [Infinity, -Infinity]]));
  list.forEach((en, i) => { const s = span[en.cat]; if (s) { s[0] = Math.min(s[0], i); s[1] = Math.max(s[1], i); } });
  const [y0, y1] = yearsOf();
  const still = () => reduced();

  // ── header: the title, the PDF, the lanes as switches ──
  let solo = null;
  const keys = h('div', { class: 'tl-keys', role: 'group', 'aria-label': 'Show one lane' },
    ...LANES.map((l) => h('button', { type: 'button', class: 'tl-key', 'aria-pressed': 'false', dataset: { lane: l } },
      h('i', { 'aria-hidden': 'true' }), h('span', { class: 'tl-key-l', text: l }), h('span', { class: 'tl-key-s', 'aria-hidden': 'true', text: l[0].toUpperCase() }))));
  const head = h('header', { class: 'tl-head' },
    h('div', { class: 'tl-h-l' },
      h('p', { class: 'kicker tl-k' }, h('b', { text: 'II' }), ' · timeline'),
      h('h2', { class: 'tl-title', text: 'the long version' }),
      h('p', { class: 'tl-meta', text: `${list.length} entries · ${y0} to ${y1}` })),
    h('div', { class: 'tl-h-r' },
      h('a', { class: 'btn tl-pdf', href: RESUME.view, target: '_blank', rel: 'noopener' }, 'the pdf', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '↗' }), h('span', { class: 'sr-only', text: ' (opens Google Drive)' })),
      keys));

  // ── the rows: date, the six lanes, what it was ──
  const rows = list.map((en, i) => {
    const lanes = h('span', { class: 'tl-lanes', 'aria-hidden': 'true' }, ...LANES.map((l) => {
      const [a, b] = span[l];
      const on = i >= a && i <= b;
      return h('i', { class: `ln${on ? ' on' : ''}${i === a ? ' top' : ''}${i === b ? ' end' : ''}${en.cat === l ? ' node' : ''}` });
    }));
    const more = h('div', { class: 'tl-more' },
      h('ul', {}, ...en.bullets.map((b) => h('li', { text: b }))),
      en.keys?.length ? h('p', { class: 'tl-tags' }, ...en.keys.map((k) => h('span', { class: 'tag', text: k }))) : null);
    return h('li', { class: 'tl-row', dataset: { i: String(i), cat: en.cat } },
      h('button', { type: 'button', class: 'tl-hit', 'aria-expanded': 'false', 'data-press': 'off' },
        h('span', { class: 'tl-when', text: en.when }),
        lanes,
        h('span', { class: 'tl-what' },
          h('span', { class: 'tl-role', text: en.role }),
          h('span', { class: 'tl-org', text: [en.org, en.where].filter(Boolean).join(' · ') }))),
      more);
  });
  const ol = h('ol', { class: 'tl-rows', 'aria-label': 'Timeline, newest first' }, ...rows);

  // ── the figure and the active entry's details ──
  const canvasBox = h('div', { class: 'tl-canvas', 'aria-hidden': 'true' });
  const dWhen = h('p', { class: 'kicker' }), dRole = h('h3', { class: 'tl-d-role' }), dOrg = h('p', { class: 'tl-d-org' });
  const dList = h('ul', { class: 'tl-d-list' }), dTags = h('p', { class: 'tl-tags' });
  const detail = h('div', { class: 'tl-detail', 'aria-live': 'polite' }, dWhen, dRole, dOrg, dList, dTags);
  const fig = h('aside', { class: 'tl-fig', 'aria-label': 'Selected entry' }, canvasBox, detail);

  // ── after the list: the rest of the page ──
  const rest = h('section', { class: 'tl-rest', 'aria-label': 'Skills, languages, certifications' },
    h('div', {}, h('p', { class: 'kicker', text: 'skills' }), h('p', { class: 'tl-rest-l', text: SKILLS.join(', ') })),
    h('div', {}, h('p', { class: 'kicker', text: 'languages' }), h('ul', {}, ...LANGUAGES.map(([l, lvl]) => h('li', {}, h('span', { text: l }), h('span', { class: 'dim', text: ` ${lvl}` }))))),
    h('div', {}, h('p', { class: 'kicker', text: 'certifications' }), h('ul', {}, ...CERTS.map(([c, y]) => h('li', {}, h('span', { text: c }), h('span', { class: 'dim', text: ` ${y}` }))))));

  sec.append(h('div', { class: 'tl' }, head, h('div', { class: 'tl-body' }, ol, fig), rest));

  // ── the figure is drawn when the scroll moves it, or while you play with it ──
  const figure = createFigure(list);
  let cv = null;
  const draw = (e, t, dt) => {
    figure.step(dt, still());
    figure.draw(e, t);
    const want = !still() && figure.busy(t) ? 60 : 0;
    if (cv && cv.fps !== want) cv.fps = want;
  };
  cv = ctx.cells(canvasBox, { cellW: 7, cellH: 11, fps: 0, draw });

  // every entry's pose, drawn ahead in idle time (one per slice, once the room has settled), so a
  // scroll never waits for a specimen to be drawn for the first time
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 40));
  const unidle = (id) => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));
  let warmId = 0;
  const warm = () => {
    warmId = 0;
    const e = cv?.e;
    if (!e?.n) return;
    const k = list.findIndex((en, i) => !figure.has(e, i));
    if (k < 0) return;
    figure.prepare(e, k);
    warmId = idle(warm);
  };
  const unwait = afterCarry(() => { warmId = idle(warm); });

  // ── the reading line decides which entry is active ──
  let active = -1, shown = -1, settleT = 0, swapT = 0, raf = 0;
  const show = (k) => {
    if (k === shown) return;
    shown = k;
    const en = list[k];
    const fill = () => {
      dWhen.textContent = `${en.when} · ${en.cat}`;
      dRole.textContent = en.role;
      dOrg.textContent = [en.org, en.where].filter(Boolean).join(' · ');
      dList.replaceChildren(...en.bullets.map((b) => h('li', { text: b })));
      dTags.replaceChildren(...(en.keys || []).map((t) => h('span', { class: 'tag', text: t })));
    };
    if (!dRole.textContent || still()) { fill(); return; }
    detail.classList.remove('swap-in');
    detail.classList.add('swap-out');
    clearTimeout(swapT);
    swapT = setTimeout(() => { fill(); detail.classList.remove('swap-out'); void detail.offsetWidth; detail.classList.add('swap-in'); }, 120);
  };
  // the reading line rests at 46% of the screen (phones: a third of the way under the figure), but at
  // the top of the page it starts on the first row and eases down, so the newest entry is the one you see first
  let top0 = 0;
  const measureTop = () => { top0 = rows[0].getBoundingClientRect().top + window.scrollY; };
  const line = () => {
    const rest = ctx.small ? (() => { const b = canvasBox.getBoundingClientRect().bottom; return b + (window.innerHeight - b) * 0.32; })() : window.innerHeight * 0.46;
    return Math.max(rest, top0 - window.scrollY + 2);
  };
  measureTop();
  const offs = [];
  const update = () => {
    raf = 0;
    const y = line();
    let k = 0;
    for (let i = 0; i < rows.length; i++) { offs[i] = rows[i].getBoundingClientRect().top; if (offs[i] <= y) k = i; }
    let t = 0;
    if (k < rows.length - 1 && offs[k] <= y) t = smooth(0.25, 0.85, (y - offs[k]) / Math.max(1, offs[k + 1] - offs[k]));
    if (still()) t = t < 0.5 ? 0 : 1;
    figure.set(k, Math.min(rows.length - 1, k + 1), t);
    cv.invalidate();
    const now = t < 0.5 ? k : Math.min(rows.length - 1, k + 1);
    if (now !== active) {
      rows[active]?.classList.remove('on');
      rows[now].classList.add('on');
      active = now;
    }
  };
  // the details wait until the page has been still for a moment, so a scroll never flickers them
  const settle = () => { clearTimeout(settleT); settleT = setTimeout(() => { if (active >= 0) show(active); }, SETTLE_MS); };
  L.on(window, 'scroll', () => { if (!raf) raf = requestAnimationFrame(update); settle(); }, { passive: true });
  L.on(window, 'resize', () => { measureTop(); if (!raf) raf = requestAnimationFrame(update); settle(); });
  raf = requestAnimationFrame(update);
  show(0);

  // ── rows: click brings an entry to the reading line (phones: opens it in place) ──
  L.on(ol, 'click', (e) => {
    const btn = e.target.closest('.tl-hit'); if (!btn) return;
    const row = btn.parentElement, i = +row.dataset.i;
    const node = row.querySelector('.ln.node');
    if (node) { const r = node.getBoundingClientRect(); fx.burst(r.left + r.width / 2, r.top + r.height / 2, { n: 8, chars: '·+*', speed: 140 }); }
    sfx.play('tap', { pitch: 0.8 + (i % 6) * 0.07 });
    if (ctx.small) {
      const open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      row.classList.toggle('open', open);
      if (open && !still()) row.querySelector('.tl-more').animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.3,1.3,.5,1)' });
    }
    const top = rows[i].getBoundingClientRect().top + window.scrollY - line() + 2;
    window.scrollTo({ top, behavior: still() ? 'auto' : 'smooth' });
  });

  // ── lanes: show one, dim the rest ──
  L.on(keys, 'click', (e) => {
    const b = e.target.closest('.tl-key'); if (!b) return;
    solo = solo === b.dataset.lane ? null : b.dataset.lane;
    for (const k of keys.children) k.setAttribute('aria-pressed', String(k.dataset.lane === solo));
    sec.classList.toggle('soloing', !!solo);
    for (const r of rows) r.classList.toggle('dim', !!solo && r.dataset.cat !== solo);
  });

  // ── the figure is a toy: it parts around the pointer, and rings when you poke it ──
  const cellAt = (ev) => {
    const r = cv.canvas.getBoundingClientRect();
    return { c: (ev.clientX - r.left) / cv.e.cellW, r: (ev.clientY - r.top) / cv.e.cellH };
  };
  const wakeFig = () => { if (still()) cv.invalidate(); else cv.fps = 60; };
  L.on(canvasBox, 'pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') return;
    const { c, r } = cellAt(ev);
    figure.pointer(c, r);
    wakeFig();
  });
  L.on(canvasBox, 'pointerleave', () => { figure.leave(); wakeFig(); });
  L.on(canvasBox, 'click', (ev) => {
    const { c, r } = cellAt(ev);
    if (!still()) figure.poke(c, r, performance.now() / 1000);
    fx.burst(ev.clientX, ev.clientY, { n: 9, chars: '·:+*#', speed: 180 });
    sfx.play('bounce', { pitch: 0.9 + Math.random() * 0.3 });
    wakeFig();
  });

  return {
    /* bring an entry to the reading line (the palette's resume lines use it) */
    reveal(id) {
      if (location.hash !== '#timeline') history.replaceState(history.state, '', `${location.pathname}${location.search}#timeline`);
      const i = list.findIndex((en) => en.id === id);
      if (i < 0) { sec.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' }); return; }
      const top = rows[i].getBoundingClientRect().top + window.scrollY - (ctx.small ? window.innerHeight * 0.45 : window.innerHeight * 0.46) + 2;
      window.scrollTo({ top, behavior: still() ? 'auto' : 'smooth' });
      rows[i].classList.remove('ping'); void rows[i].offsetWidth; rows[i].classList.add('ping');
    },
    destroy() {
      L.clear();
      unwait(); unidle(warmId);
      cancelAnimationFrame(raf);
      clearTimeout(settleT); clearTimeout(swapT);
      cv.destroy();
    },
  };
}
