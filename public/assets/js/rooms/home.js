/*
 * home: one specimen, chosen at random from the 31 (weighted), large and
 * alive. The name, one line, and a caption that says which figure it is.
 * Click the specimen for its story.
 *
 * Hidden: type the name of any topic ("ski", "piano", "homa") and the
 * specimen pours itself into that one.
 */

import { h, $, scramble } from '../core/util.js';
import { TOPICS, TOPIC_BY_ID, figLabel } from '../content/topics.js';
import { specimenScene } from '../stage/scenes/specimen.js';

let lastTopic = null;
let openOnMount = false; // set by the palette: summon a story and open it

function pick() {
  const q = new URLSearchParams(location.search).get('t');
  if (q && TOPIC_BY_ID[q]) return TOPIC_BY_ID[q];
  if (lastTopic) return lastTopic; // coming back to the room keeps this visit's specimen
  const total = TOPICS.reduce((a, t) => a + t.weight, 0);
  let k = Math.random() * total;
  for (const t of TOPICS) { k -= t.weight; if (k <= 0) return t; }
  return TOPICS[0];
}

/* words that summon a topic when typed on the home room */
const SUMMON = TOPICS.map((t) => ({ t, words: [t.id, t.motif, ...t.title.toLowerCase().split(/[^a-z]+/)].filter((w) => w && w.length >= 3) }));

export default {
  id: 'home', path: '/', label: 'index', numeral: 'I',
  title: 'Camron Farjami',
  mount(view, { stage }) {
    let topic = pick();
    lastTopic = topic;

    const name = h('h1', { class: 'hn', tabindex: '-1', 'data-focus': '', 'aria-label': 'Camron Farjami' },
      h('span', { class: 'hn-a', 'aria-hidden': 'true' }, ...[...'Camron'].map((ch, i) => h('span', { class: 'ch', style: `--k:${i}`, text: ch }))),
      h('span', { class: 'hn-b', 'aria-hidden': 'true' }, ...[...'Farjami'].map((ch, i) => h('span', { class: 'ch', style: `--k:${i + 7}`, text: ch }))));
    const line = h('p', { class: 'hl', 'data-in': '', style: '--i:2' },
      'pre-med at michigan', h('i', { 'aria-hidden': 'true', text: '/' }), 'blood cancer research', h('i', { 'aria-hidden': 'true', text: '/' }), 'building ', h('a', { href: 'https://homa.bio', target: '_blank', rel: 'noopener', text: 'homa' }));
    const figN = h('span', { class: 'f-n' }), figT = h('span', { class: 'f-t' });
    const fig = h('button', { class: 'fig', type: 'button', 'data-in': '', style: '--i:3', 'aria-haspopup': 'dialog' }, figN, figT, h('span', { class: 'f-go', 'aria-hidden': 'true', text: 'read' }));

    const stK = h('p', { class: 'st-k' }), stT = h('h2', { class: 'st-t', id: 'st-title' }), stP = h('p', { class: 'st-p' }), stL = h('div', { class: 'st-l' });
    const stX = h('button', { class: 'icon-btn st-x', type: 'button', 'aria-label': 'Close the story', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' });
    const story = h('aside', { class: 'story glass', role: 'dialog', 'aria-labelledby': 'st-title', hidden: true }, stX, stK, stT, stP, stL);
    view.append(h('div', { class: 'h-name', 'data-in': '', style: '--i:1' }, name), line, fig, story);

    let opener = null;
    const setCaption = () => {
      figN.textContent = figLabel(topic);
      figT.textContent = topic.specimen;
      fig.setAttribute('aria-label', `${figLabel(topic)}, ${topic.title}: read its story`);
    };
    const openStory = () => {
      stK.textContent = `${figLabel(topic)} · ${topic.specimen}`;
      stT.textContent = topic.title;
      stP.textContent = topic.story;
      stL.replaceChildren(...(topic.links || []).filter((l) => !l.href.startsWith('#')).map((l) => {
        const ext = /^https?:/.test(l.href);
        return h('a', { class: 'btn small', href: l.href, target: ext ? '_blank' : null, rel: ext ? 'noopener' : null, 'data-link': ext ? null : '' }, l.label, h('span', { class: 'arrow', 'aria-hidden': 'true', text: ext ? '↗' : '→' }));
      }));
      if (story.hidden) opener = document.activeElement;
      story.hidden = false;
      story.animate?.([{ opacity: 0, transform: 'translateY(10px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 520, easing: 'cubic-bezier(.16,1,.3,1)' });
      stage.setDim(0.55);
      stX.focus({ preventScroll: true });
    };
    const closeStory = () => {
      if (story.hidden) return;
      story.hidden = true;
      stage.setDim(1);
      (opener && opener.isConnected ? opener : fig).focus({ preventScroll: true });
    };

    const scene = (t) => specimenScene(t, { onOpen: openStory, onHover: (on) => fig.classList.toggle('lit', on) });
    stage.setScene(scene(topic));
    setCaption();

    fig.addEventListener('click', openStory);
    stX.addEventListener('click', closeStory);

    // double-click the name: it shatters into glyphs and settles back
    name.addEventListener('dblclick', () => { $$name().forEach((el, i) => scramble(el, el.textContent, { duration: 700, delay: i * 25 })); });
    const $$name = () => [...name.querySelectorAll('.ch')];

    // type a topic's name to summon it
    let typed = '', typedAt = 0;
    const onKey = (e) => {
      if (e.key === 'Escape') { closeStory(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input,textarea,[contenteditable]')) return;
      if (!/^[a-z]$/i.test(e.key)) return;
      const now = performance.now();
      typed = (now - typedAt > 1500 ? '' : typed) + e.key.toLowerCase();
      typedAt = now;
      const hit = SUMMON.find((s) => s.t !== topic && s.words.some((w) => typed.endsWith(w)));
      if (hit) {
        typed = '';
        topic = hit.t; lastTopic = topic;
        closeStory();
        stage.setScene(scene(topic));
        setCaption();
        scramble(figT, topic.specimen, { duration: 600 });
      }
    };
    document.addEventListener('keydown', onKey);
    const storyT = openOnMount || (new URLSearchParams(location.search).get('t') && location.hash === '#story') ? setTimeout(openStory, 650) : 0;
    openOnMount = false;

    return () => { clearTimeout(storyT); document.removeEventListener('keydown', onKey); stage.setDim(1); };
  },
  /* the palette lists every story */
  commands(go) {
    return TOPICS.map((t) => ({ group: 'Stories', label: t.title, hint: figLabel(t), icon: String(t.fig).padStart(2, '0'), keys: `${t.specimen} ${t.story}`, run: () => { lastTopic = t; openOnMount = true; go('/', { force: true }); } }));
  },
};
