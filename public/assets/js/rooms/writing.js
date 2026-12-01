/*
 * writing: a typewriter. The essays (homa.bio), the LinkedIn posts and the
 * papers written here, as a typed index. Hover one and its first letter
 * becomes the giant drop cap, while its summary types itself out on the
 * carriage line underneath.
 */

import { h, fmtDate } from '../core/util.js';
import { onFeed, writingOf } from '../data/feed.js';
import { typewriterScene } from '../stage/scenes/typewriter.js';

const SRC = { homa: 'homa.bio', linkedin: 'linkedin', local: 'camr.one', site: 'camr.one' };

export default {
  id: 'writing', path: '/writing', label: 'writing', numeral: 'IV',
  title: 'Writing · Camron Farjami',
  mount(view, { stage }) {
    const scene = typewriterScene({ letter: '¶' });
    stage.setScene(scene);

    let posts = [], filter = 'all', typeT = 0, cur = null;
    const list = h('ol', { class: 'essays', 'aria-label': 'Essays and posts' });
    const carriage = h('p', { class: 'carriage', 'aria-hidden': 'true' }, h('span', { class: 'cr-t' }), h('span', { class: 'caret', text: '▍' }));
    const crText = carriage.firstElementChild;
    const keys = h('div', { class: 'keys', role: 'group', 'aria-label': 'Filter by where it was published', 'data-in': '', 'data-noswipe': '', style: '--i:2' },
      ...[['all', 'all'], ['homa', 'homa.bio'], ['linkedin', 'linkedin'], ['local', 'here']].map(([k, label]) =>
        h('button', { type: 'button', class: 'key', 'aria-pressed': String(k === 'all'), dataset: { k } }, label)));

    const typeOut = (text) => {
      clearInterval(typeT);
      crText.textContent = '';
      if (!text) return;
      let n = 0;
      typeT = setInterval(() => { n += 2; crText.textContent = text.slice(0, n); if (n >= text.length) clearInterval(typeT); }, 14);
    };
    const hover = (p) => {
      if (p === cur) return;
      cur = p;
      const first = (p?.title || '¶').replace(/^[^A-Za-z0-9]+/, '').charAt(0) || '¶';
      scene.setLetter(first.toUpperCase());
      typeOut(p ? (p.desc || p.title) : '');
    };

    const render = () => {
      const shown = posts.filter((p) => filter === 'all' || p.source === filter);
      list.replaceChildren(...shown.map((p, i) => {
        const inner = [h('time', { datetime: p.date, text: fmtDate(p.date, false) }), h('span', { class: 'e-t', text: p.title }), h('span', { class: 'e-s', text: SRC[p.source] || p.source })];
        const a = p.url
          ? h('a', { class: 'essay', href: p.url, target: /^https?:/.test(p.url) ? '_blank' : null, rel: 'noopener' }, ...inner)
          : h('span', { class: 'essay draft' }, ...inner);
        a.addEventListener('pointerenter', () => hover(p));
        a.addEventListener('focus', () => hover(p));
        return h('li', { style: `--j:${Math.min(i, 14)}` }, a);
      }));
      if (!shown.length) list.append(h('li', { class: 'empty', text: 'nothing here yet' }));
    };
    keys.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      [...keys.children].forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      filter = b.dataset.k;
      render();
      list.animate?.([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260 });
    });
    list.addEventListener('pointerleave', () => hover(null));

    view.append(
      h('div', { class: 'wr-col' },
        h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'IV' }), ' writing'),
        h('h1', { class: 'wr-title', tabindex: '-1', 'data-focus': '', 'data-in': '', style: '--i:1' }, 'Essays'),
        keys,
        h('div', { class: 'essays-wrap', 'data-in': '', style: '--i:3' }, list)),
      carriage);

    const off = onFeed((d) => { posts = writingOf(d); render(); });
    return () => { off(); clearInterval(typeT); };
  },
};
