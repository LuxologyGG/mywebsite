/*
 * resume: a swimlane graph, like `git log --graph` or a metro map. Six lanes
 * (research, clinical, building, teaching, school, honors) run down the page
 * and every entry is a node on its own lane. The rows are set once and never
 * change. The entry crossing the reading line lights up, and the figure beside
 * the list turns into that entry's specimen as you scroll: the scroll position
 * is the morph, so it plays backwards when you scroll back. The PDF is one
 * button; the source of truth stays on Google Drive.
 */

import { h, reduced } from '../core/util.js';
import { plate, nextRoom } from './shared.js';
import { ENTRIES, SKILLS, LANGUAGES, CERTS } from '../content/resume.js';
import { RESUME } from '../content/site.js';
import { createFigure } from './resume/figure.js';

const LANES = ['research', 'clinical', 'building', 'teaching', 'school', 'honors'];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const yearsOf = () => {
  const ys = ENTRIES.map((e) => e.year).filter((y) => typeof y === 'number');
  return [Math.min(...ys), Math.max(...ys)];
};

export default {
  id: 'resume', path: '/resume', label: 'resume', numeral: 'V',
  title: 'Resume · Camron Farjami',
  mount(view, ctx) {
    const list = ENTRIES; // newest first
    const offs = [];
    const span = Object.fromEntries(LANES.map((l) => [l, [Infinity, -Infinity]]));
    list.forEach((en, i) => { const s = span[en.cat]; if (s) { s[0] = Math.min(s[0], i); s[1] = Math.max(s[1], i); } });
    const [y0, y1] = yearsOf();

    // ── header: the plate, the PDF, the lanes as switches ──
    let solo = null;
    const keys = h('div', { class: 'cv-keys', role: 'group', 'aria-label': 'Show one lane' },
      ...LANES.map((l) => h('button', { type: 'button', class: 'cv-key', 'aria-pressed': 'false', dataset: { lane: l } },
        h('i', { 'aria-hidden': 'true' }), h('span', { class: 'cv-key-l', text: l }), h('span', { class: 'cv-key-s', 'aria-hidden': 'true', text: l[0].toUpperCase() }))));
    const head = h('header', { class: 'cv-head' },
      h('div', { class: 'cv-h-l' }, plate('Resume'), h('p', { class: 'cv-meta', text: `${list.length} entries · ${y0} to ${y1}` })),
      h('div', { class: 'cv-h-r' },
        h('a', { class: 'btn cv-pdf', href: RESUME.view, target: '_blank', rel: 'noopener' }, 'the pdf', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '↗' })),
        keys));

    // ── the rows: date, the six lanes, what it was ──
    const rows = list.map((en, i) => {
      const lanes = h('span', { class: 'cv-lanes', 'aria-hidden': 'true' }, ...LANES.map((l) => {
        const [a, b] = span[l];
        const on = i >= a && i <= b;
        return h('i', { class: `ln${on ? ' on' : ''}${i === a ? ' top' : ''}${i === b ? ' end' : ''}${en.cat === l ? ' node' : ''}` });
      }));
      const more = h('div', { class: 'cv-more' },
        h('ul', {}, ...en.bullets.map((b) => h('li', { text: b }))),
        en.keys?.length ? h('p', { class: 'cv-tags' }, ...en.keys.map((k) => h('span', { class: 'tag', text: k }))) : null);
      const row = h('li', { class: 'cv-row', dataset: { i: String(i), cat: en.cat } },
        h('button', { type: 'button', class: 'cv-hit', 'aria-expanded': 'false' },
          h('span', { class: 'cv-when', text: en.when }),
          lanes,
          h('span', { class: 'cv-what' },
            h('span', { class: 'cv-role', text: en.role }),
            h('span', { class: 'cv-org', text: [en.org, en.where].filter(Boolean).join(' · ') }))),
        more);
      return row;
    });
    const ol = h('ol', { class: 'cv-rows', 'aria-label': 'Resume, newest first' }, ...rows);

    // ── the figure and the active entry's details ──
    const canvasBox = h('div', { class: 'cv-canvas' });
    const dWhen = h('p', { class: 'kicker' }), dRole = h('h2', { class: 'cv-d-role' }), dOrg = h('p', { class: 'cv-d-org' });
    const dList = h('ul', { class: 'cv-d-list' }), dTags = h('p', { class: 'cv-tags' });
    const detail = h('div', { class: 'cv-detail', 'aria-live': 'polite' }, dWhen, dRole, dOrg, dList, dTags);
    const fig = h('aside', { class: 'cv-fig', 'aria-label': 'Selected entry' }, canvasBox, detail);

    // ── after the list: the rest of the page ──
    const rest = h('section', { class: 'cv-rest', 'aria-label': 'Skills, languages, certifications' },
      h('div', {}, h('p', { class: 'kicker', text: 'skills' }), h('p', { class: 'cv-rest-l', text: SKILLS.join(', ') })),
      h('div', {}, h('p', { class: 'kicker', text: 'languages' }), h('ul', {}, ...LANGUAGES.map(([l, lvl]) => h('li', {}, h('span', { text: l }), h('span', { class: 'dim', text: ` ${lvl}` }))))),
      h('div', {}, h('p', { class: 'kicker', text: 'certifications' }), h('ul', {}, ...CERTS.map(([c, y]) => h('li', {}, h('span', { text: c }), h('span', { class: 'dim', text: ` ${y}` }))))));

    view.append(h('div', { class: 'cv' }, head, h('div', { class: 'cv-body' }, ol, fig), rest), nextRoom('resume'));

    // ── the figure is drawn only when the scroll moves it ──
    const figure = createFigure(list);
    const cv = ctx.cells(canvasBox, { cellW: 7, cellH: 11, fps: 0, draw: (e) => figure.draw(e) });

    // ── the reading line decides which entry is active ──
    let active = -1, settleT = 0, swapT = 0, raf = 0;
    const show = (k) => {
      const en = list[k];
      const fill = () => {
        dWhen.textContent = `${en.when} · ${en.cat}`;
        dRole.textContent = en.role;
        dOrg.textContent = [en.org, en.where].filter(Boolean).join(' · ');
        dList.replaceChildren(...en.bullets.map((b) => h('li', { text: b })));
        dTags.replaceChildren(...(en.keys || []).map((t) => h('span', { class: 'tag', text: t })));
      };
      if (!dRole.textContent || reduced()) { fill(); return; }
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
      return Math.min(rest, top0 + 2);
    };
    measureTop();
    const update = () => {
      raf = 0;
      const y = line();
      let k = 0;
      for (let i = 0; i < rows.length; i++) { offs[i] = rows[i].getBoundingClientRect().top; if (offs[i] <= y) k = i; }
      let t = 0;
      if (k < rows.length - 1 && offs[k] <= y) t = smooth(0.25, 0.85, (y - offs[k]) / Math.max(1, offs[k + 1] - offs[k]));
      if (reduced()) t = t < 0.5 ? 0 : 1;
      figure.set(k, Math.min(rows.length - 1, k + 1), t);
      cv.invalidate();
      const now = t < 0.5 ? k : Math.min(rows.length - 1, k + 1);
      if (now !== active) {
        rows[active]?.classList.remove('on');
        rows[now].classList.add('on');
        active = now;
        clearTimeout(settleT);
        // the details wait until the list stops moving, so a fast scroll doesn't flicker them
        settleT = setTimeout(() => show(active), 150);
      }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    const onResize = () => { measureTop(); onScroll(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    raf = requestAnimationFrame(update);
    show(0);

    // ── rows: click brings an entry to the reading line (phones: opens it in place) ──
    ol.addEventListener('click', (e) => {
      const btn = e.target.closest('.cv-hit'); if (!btn) return;
      const row = btn.parentElement, i = +row.dataset.i;
      if (ctx.small) {
        const open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', String(open));
        row.classList.toggle('open', open);
      }
      const top = rows[i].getBoundingClientRect().top + window.scrollY - line() + 2;
      window.scrollTo({ top, behavior: reduced() ? 'auto' : 'smooth' });
    });

    // ── lanes: show one, dim the rest ──
    keys.addEventListener('click', (e) => {
      const b = e.target.closest('.cv-key'); if (!b) return;
      solo = solo === b.dataset.lane ? null : b.dataset.lane;
      for (const k of keys.children) k.setAttribute('aria-pressed', String(k.dataset.lane === solo));
      view.classList.toggle('soloing', !!solo);
      for (const r of rows) r.classList.toggle('dim', !!solo && r.dataset.cat !== solo);
    });

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(raf);
      clearTimeout(settleT); clearTimeout(swapT);
      cv.destroy();
    };
  },
  commands(go) {
    return ENTRIES.map((e) => ({ group: 'Resume', label: `${e.role}, ${e.org}`, hint: e.when, icon: '·', run: () => go('/resume') }));
  },
};
