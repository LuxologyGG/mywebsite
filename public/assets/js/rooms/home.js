/*
 * home: one subject, picked at random for this visit, loose on a full-screen
 * field. The name sits in the corner in Redaction and inverts wherever the
 * subject passes behind it; on your first visit it develops, like a copy
 * coming out of a fax, from its most degraded cut to the clean one. Click the
 * subject (or "read its story") for why it is here.
 */

import { h, reduced } from '../core/util.js';
import { TOPICS, TOPIC_BY_ID, figLabel } from '../content/topics.js';
import { RESUME } from '../content/site.js';
import { roamerScene } from './home/field.js';

let lastTopic = null;
let openOnMount = false; // set by the palette: open this topic's story on arrival

function pick() {
  const q = new URLSearchParams(location.search).get('t');
  if (q && TOPIC_BY_ID[q]) return TOPIC_BY_ID[q];
  if (lastTopic) return lastTopic; // coming back to the room keeps this visit's subject
  let prev = null;
  try { prev = localStorage.getItem('lastTopic'); } catch { /* private mode */ }
  const pool = TOPICS.filter((t) => t.id !== prev);
  const total = pool.reduce((a, t) => a + t.weight, 0);
  let k = Math.random() * total;
  for (const t of pool) { k -= t.weight; if (k <= 0) return t; }
  return pool[0];
}
const ROOM_OF = { '#research': '/research', '#writing': '/writing', '#work': '/work', '#resume': '/resume', '#now': '/now', '#contact': '/now', '#guestbook': '/guestbook' };

export default {
  id: 'home', path: '/', label: 'index', numeral: 'I',
  title: 'Camron Farjami',
  mount(view, { stage, small }) {
    const topic = pick();
    lastTopic = topic;
    try { localStorage.setItem('lastTopic', topic.id); } catch { /* private mode */ }

    // ── the name, the line, three ways in ──
    const name = h('h1', { class: 'h-name', 'data-plate': '', 'data-focus': '', tabindex: '-1' }, h('span', { text: 'Camron' }), ' ', h('span', { text: 'Farjami' }));
    const left = h('div', { class: 'h-left' },
      name,
      h('div', { class: 'h-sub' },
        h('p', { class: 'h-line', text: 'pre-med at Michigan, blood cancer research, building Homa' }),
        h('nav', { class: 'h-links', 'aria-label': 'Start here' },
          h('a', { class: 'primary', href: '/research' }, 'research'),
          h('a', { href: RESUME.view, target: '_blank', rel: 'noopener' }, 'cv', h('span', { 'aria-hidden': 'true', text: ' ↗' })),
          h('a', { href: '/now' }, 'say hi'))));

    // ── what is on the field today ──
    const figBtn = h('button', { class: 'h-read', type: 'button', 'aria-haspopup': 'dialog' }, 'read its story');
    const fig = h('div', { class: 'h-fig' },
      h('p', { class: 'kicker', text: `${figLabel(topic)} · ${topic.title.toLowerCase()}` }),
      h('p', { class: 'h-spec', text: topic.specimen }),
      figBtn);
    const tag = h('div', { class: 'h-tag', 'aria-hidden': 'true', text: topic.specimen });

    // ── the story ──
    const close = h('button', { class: 'icon-btn h-x', type: 'button', 'aria-label': 'Close the story', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' });
    const story = h('aside', { class: 'h-story panel', role: 'dialog', 'aria-labelledby': 'h-story-t', hidden: true },
      close,
      h('p', { class: 'kicker', text: `${figLabel(topic)} · ${topic.specimen}` }),
      h('h2', { class: 'h-story-t', id: 'h-story-t', text: topic.title }),
      h('p', { class: 'h-story-p', text: topic.story }),
      topic.links?.length ? h('p', { class: 'h-story-l' }, ...topic.links.map((l) => h('a', { class: 'link', href: ROOM_OF[l.href] || l.href, target: /^https?:/.test(l.href) ? '_blank' : null, rel: 'noopener' }, l.label))) : null);
    let opener = null;
    const openStory = () => {
      if (!story.hidden) return;
      opener = document.activeElement;
      story.hidden = false;
      story.classList.remove('swap-in'); void story.offsetWidth; story.classList.add('swap-in');
      stage.setDim(0.55);
      close.focus({ preventScroll: true });
    };
    const closeStory = () => {
      if (story.hidden) return;
      story.hidden = true;
      stage.setDim(1);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    figBtn.addEventListener('click', openStory);
    close.addEventListener('click', closeStory);
    const onKey = (e) => { if (e.key === 'Escape' && !story.hidden) { e.stopPropagation(); closeStory(); } };
    document.addEventListener('keydown', onKey);

    view.append(h('div', { class: 'h-room', 'data-field': '' }, left, fig, tag, story));

    // ── the field ──
    const scene = roamerScene(topic, {
      onOpen: openStory,
      onHover: (on) => tag.classList.toggle('on', on),
      onMove: (x, y) => { tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; },
    });
    stage.setScene(scene);

    // ── first visit this session: the name develops, 100 -> 50 -> 35 ──
    let devT = 0;
    let developed = false;
    try { developed = sessionStorage.getItem('developed') === '1'; } catch { /* private mode */ }
    if (!developed && !reduced()) {
      try { sessionStorage.setItem('developed', '1'); } catch { /* private mode */ }
      const grades = Promise.all([document.fonts.load('100px "Redaction 100"'), document.fonts.load('100px "Redaction 50"')]);
      Promise.race([grades, new Promise((r) => setTimeout(() => r('late'), 350))]).then((v) => {
        if (v === 'late' || !name.isConnected) return;
        name.classList.add('g100');
        devT = setTimeout(() => { name.classList.replace('g100', 'g50'); devT = setTimeout(() => name.classList.remove('g50'), 240); }, 260);
      });
    }

    const storyT = openOnMount || location.hash === '#story' ? setTimeout(openStory, 500) : 0;
    openOnMount = false;
    void small;

    return () => {
      clearTimeout(devT); clearTimeout(storyT);
      document.removeEventListener('keydown', onKey);
      stage.setDim(1);
    };
  },
  /* the palette lists every story */
  commands(go) {
    return TOPICS.map((t) => ({ group: 'Stories', label: t.title, hint: figLabel(t), icon: String(t.fig).padStart(2, '0'), keys: `${t.specimen} ${t.story}`, run: () => { lastTopic = t; openOnMount = true; go('/', { force: true }); } }));
  },
};
