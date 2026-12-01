/*
 * research: a microscope. Every paper and talk is a slide in the box on the
 * left; pick one and the lens racks out and back into focus on it. The papers
 * come live from ORCID and Crossref (de-duplicated by the Worker).
 */

import { h, esc } from '../core/util.js';
import { LABS } from '../content/site.js';
import { onFeed, papersOf } from '../data/feed.js';
import { microscopeScene } from '../stage/scenes/microscope.js';

const RULES = [
  [/myeloma|daratumumab|cd38|antibod|inotuzumab|calicheamicin|ozogamicin|monoclonal/i, 'antibody'],
  [/algae|microrobot|living machine/i, 'algae'],
  [/neuro|brain|cognit|memory|nootrop/i, 'neuron'],
  [/protein|alzheimer|amyloid|\bcte\b|tau\b/i, 'helix'],
  [/zinc|anemia|erythro|blood|bpdcn|leuk|aml|cmml|mastocytosis|transplant|lymph/i, 'rbc'],
];
const motifFor = (p) => (RULES.find(([re]) => re.test(`${p.title} ${p.venue || ''}`)) || [, 'rbc'])[1];
const TYPE = { 'journal-article': 'journal', 'case-report': 'case report', abstract: 'abstract', preprint: 'preprint', 'working-paper': 'preprint', presentation: 'talk' };

function authors(list) {
  if (!list || !list.length) return '';
  const me = (a) => /farjami/i.test(a);
  const fmt = (a) => { const parts = a.split(' '); const last = parts.pop(); return `${last} ${parts.map((p) => p[0]).join('')}`; };
  let shown = list.length > 5 ? [...list.slice(0, 2), '…', ...list.filter(me)] : list;
  shown = [...new Set(shown)];
  return shown.map((a) => (a === '…' ? '…' : me(a) ? `<b>${esc(fmt(a))}</b>` : esc(fmt(a)))).join(', ');
}

export default {
  id: 'research', path: '/research', label: 'research', numeral: 'III',
  title: 'Research · Camron Farjami',
  mount(view, { stage }) {
    const scene = microscopeScene({ motif: 'rbc', key: 'start' });
    stage.setScene(scene);

    const list = h('ol', { class: 'slides', 'aria-label': 'Papers and talks' });
    const cap = h('figure', { class: 'r-cap', 'data-in': '', style: '--i:5', 'aria-live': 'polite' });
    const labs = h('p', { class: 'r-labs', 'data-in': '', style: '--i:4' }, h('span', { class: 'kicker', text: 'benches' }), ...LABS.map((l) => h('span', { text: l.what.replace(', University of Michigan', '') })));
    view.append(
      h('div', { class: 'r-col' },
        h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'III' }), ' research'),
        h('h1', { class: 'r-title', tabindex: '-1', 'data-focus': '', 'data-in': '', style: '--i:1' }, 'Slides'),
        h('div', { class: 'slides-wrap', 'data-in': '', style: '--i:2' }, list),
        labs),
      cap);

    let papers = [], active = -1, hoverT = 0;
    const select = (i, pin = false) => {
      const p = papers[i];
      if (!p) return;
      if (i !== active) {
        active = i;
        scene.setSlide(motifFor(p), p.doi || p.title);
        [...list.children].forEach((li, k) => li.firstElementChild.setAttribute('aria-pressed', String(k === i)));
        const link = p.url || (p.doi ? `https://doi.org/${p.doi}` : '');
        cap.innerHTML = `<p class="c-k">${esc(`S-${String(i + 1).padStart(2, '0')}`)} · ${esc(TYPE[p.type] || 'paper')}${p.role ? ` · <span class="accent">${esc(p.role)}</span>` : ''}</p>
          <p class="c-t">${esc(p.title)}</p>
          ${p.authors?.length ? `<p class="c-a">${authors(p.authors)}</p>` : ''}
          <p class="c-v"><i>${esc(p.venue || '')}</i>${p.year ? ` · ${esc(p.year)}` : ''}</p>
          ${link ? `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">read it <span class="arrow" aria-hidden="true">↗</span></a>` : ''}`;
        cap.animate?.([{ opacity: 0, filter: 'blur(4px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 420, easing: 'ease-out' });
      }
      if (pin) list.children[i]?.firstElementChild.focus({ preventScroll: true });
    };

    const render = (d) => {
      papers = papersOf(d);
      list.replaceChildren(...papers.map((p, i) => {
        const b = h('button', { class: 'slide', type: 'button', 'aria-pressed': 'false' },
          h('span', { class: 's-n', text: `S-${String(i + 1).padStart(2, '0')}` }),
          h('span', { class: 's-y', text: p.year ? String(p.year) : '' }),
          h('span', { class: 's-v', text: TYPE[p.type] || 'paper' }),
          h('span', { class: 's-t', text: p.title }));
        b.addEventListener('pointerenter', () => { clearTimeout(hoverT); hoverT = setTimeout(() => select(i), 140); });
        b.addEventListener('focus', () => select(i));
        b.addEventListener('click', () => select(i, true));
        b.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const k = Math.max(0, Math.min(papers.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); list.children[k]?.firstElementChild.focus(); }
        });
        return h('li', {}, b);
      }));
      if (!papers.length) list.append(h('li', { class: 'empty', html: 'The slide box is empty right now. <a class="link" href="https://orcid.org/0009-0007-9651-9681" target="_blank" rel="noopener">ORCID has them.</a>' }));
      else { const keep = active; active = -1; select(Math.max(0, Math.min(papers.length - 1, keep < 0 ? 0 : keep))); }
    };
    const off = onFeed(render);
    return () => { off(); clearTimeout(hoverT); };
  },
};
