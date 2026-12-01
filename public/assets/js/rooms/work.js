/*
 * work: a drafting table. Homa, drawn as a blueprint (the real bird from
 * homa.bio, in characters), and everything else I have built as a short
 * schedule. Hover a line and the drawing's title block fills in.
 */

import { h, scramble } from '../core/util.js';
import { HOMA, BUILDS } from '../content/site.js';
import { blueprintScene } from '../stage/scenes/blueprint.js';

const HOMA_ROW = { title: 'Homa', year: '2026', role: 'founder', desc: 'Every supplement mapped to the pathway it acts on, the evidence graded, the interactions checked. Mechanism, not marketing.', href: HOMA.url };

export default {
  id: 'work', path: '/work', label: 'work', numeral: 'II',
  title: 'Work · Camron Farjami',
  mount(view, { stage }) {
    const birdHint = h('span', { class: 'w-hint', 'aria-hidden': 'true', text: 'open homa.bio ↗' });
    const scene = blueprintScene({
      onBird: () => window.open(HOMA.url, '_blank', 'noopener'),
      onHover: (on) => birdHint.classList.toggle('on', on),
    });
    stage.setScene(scene);

    const head = h('header', { class: 'w-head' },
      h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'II' }), ' work'),
      h('h1', { class: 'w-title', tabindex: '-1', 'data-focus': '', 'data-in': '', style: '--i:1' }, 'Homa'),
      h('p', { class: 'w-line', 'data-in': '', style: '--i:2', text: 'Mechanism, not marketing.' }),
      h('p', { class: 'w-stats', 'data-in': '', style: '--i:3' },
        h('span', {}, h('b', { text: `${HOMA.compounds.toLocaleString('en-US')}+` }), ' compounds'),
        h('span', {}, h('b', { text: `${HOMA.interactions.toLocaleString('en-US')}+` }), ' interactions'),
        h('a', { class: 'w-go', href: HOMA.url, target: '_blank', rel: 'noopener' }, 'homa.bio', h('span', { 'aria-hidden': 'true', text: ' ↗' }))),
      birdHint);

    // the schedule of builds
    const tb = {
      p: h('dd', { class: 'tb-p' }), r: h('dd'), y: h('dd'), n: h('dd', { class: 'tb-n' }),
    };
    // a drawing's title block: project, role, year, sheet on one line; the note under it
    const block = h('dl', { class: 'titleblock', 'data-in': '', style: '--i:6', 'aria-live': 'polite' },
      h('div', { class: 'tb-row tb-4' },
        h('div', {}, h('dt', { text: 'project' }), tb.p),
        h('div', {}, h('dt', { text: 'role' }), tb.r),
        h('div', {}, h('dt', { text: 'year' }), tb.y),
        h('div', {}, h('dt', { text: 'sheet' }), h('dd', { text: 'II / VII' }))),
      h('div', { class: 'tb-row' }, h('dt', { text: 'note' }), tb.n));
    const show = (b, i) => {
      scramble(tb.p, b.title.toLowerCase(), { duration: 380 });
      tb.r.textContent = b.role; tb.y.textContent = b.year; tb.n.textContent = b.desc;
      scene.setHatch(i + 1);
    };
    const rows = BUILDS.map((b, i) => {
      const inner = [h('span', { class: 'b-n', text: String(i + 1).padStart(2, '0') }), h('span', { class: 'b-t', text: b.title }), h('span', { class: 'b-y', text: b.year }), h('span', { class: 'b-r', text: b.role })];
      const el = b.href
        ? h('a', { class: 'b-row', href: b.href, target: '_blank', rel: 'noopener' }, ...inner, h('span', { class: 'b-go', 'aria-hidden': 'true', text: '↗' }))
        : h('button', { class: 'b-row', type: 'button' }, ...inner);
      el.addEventListener('pointerenter', () => show(b, i));
      el.addEventListener('focus', () => show(b, i));
      return h('li', { 'data-in': '', style: `--i:${4 + i * 0.5}` }, el);
    });
    const list = h('ol', { class: 'builds', 'aria-label': 'Other things I have built' }, ...rows);
    list.addEventListener('pointerleave', () => { show(HOMA_ROW, -1); scene.setHatch(0); });
    view.append(h('div', { class: 'w-col' }, head, h('p', { class: 'kicker w-also', 'data-in': '', style: '--i:4', text: 'also' }), list), block);
    show(HOMA_ROW, -1); scene.setHatch(0);
    return null;
  },
};
