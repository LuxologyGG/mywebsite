/*
 * resume: a lifeline. Every line of the resume is a heartbeat on one trace,
 * oldest on the left. Drag it, scroll it, click a beat, or use the arrow keys;
 * the specimen for that chapter pours itself out of the last one. The PDF in
 * Google Drive stays the source of truth: one button away, never hosted here.
 */

import { h, scramble } from '../core/util.js';
import { RESUME } from '../content/site.js';
import { ENTRIES, SKILLS, LANGUAGES, CERTS, CATS } from '../content/resume.js';
import { lifelineScene } from '../stage/scenes/lifeline.js';

const LIST = ENTRIES.slice().reverse(); // oldest first, left to right
let remembered = LIST.length - 1;

export default {
  id: 'resume', path: '/resume', label: 'resume', numeral: 'V',
  title: 'Resume · Camron Farjami',
  mount(view, { stage }) {
    let A = remembered;
    const scene = lifelineScene({ entries: LIST, active: A, onPick: (i) => set(i) });
    stage.setScene(scene);

    const when = h('p', { class: 'cv-when' }), role = h('h1', { class: 'cv-role', tabindex: '-1', 'data-focus': '' }), org = h('p', { class: 'cv-org' });
    const bullets = h('ul', { class: 'cv-b' }), link = h('p', { class: 'cv-l' });
    const entry = h('article', { class: 'cv-entry', 'data-in': '', style: '--i:1', 'aria-live': 'polite' }, when, role, org, bullets, link);
    const count = h('span', { class: 'cv-count num' });
    const prev = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Earlier', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>' });
    const next = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Later', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>' });
    const range = h('input', { class: 'sr-only', type: 'range', min: '0', max: String(LIST.length - 1), step: '1', 'aria-label': 'Move through the resume, oldest to newest' });
    const strip = h('div', { class: 'cv-strip', 'data-plate': '', 'data-wheel': '', 'data-noswipe': '', 'aria-hidden': 'true' });
    const more = h('details', { class: 'cv-more', 'data-in': '', style: '--i:4' },
      h('summary', {}, h('span', { text: 'skills, languages, certifications' })),
      h('div', { class: 'cv-more-in glass' },
        h('div', {}, h('p', { class: 'kicker', text: 'skills' }), h('p', { text: SKILLS.join(' · ') })),
        h('div', {}, h('p', { class: 'kicker', text: 'languages' }), h('p', { text: LANGUAGES.map(([a, b]) => `${a} (${b})`).join(' · ') })),
        h('div', {}, h('p', { class: 'kicker', text: 'certifications' }), h('p', { text: CERTS.map(([a]) => a).join(' · ') }))));

    view.append(
      h('div', { class: 'cv-top' },
        h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'V' }), ' resume'),
        h('a', { class: 'btn small cv-pdf', href: RESUME.view, target: '_blank', rel: 'noopener', 'data-in': '', style: '--i:0' }, 'the pdf', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '↗' }))),
      entry,
      h('div', { class: 'cv-nav', 'data-in': '', style: '--i:3' }, prev, count, next, range),
      strip, more);

    function render(first = false) {
      const e = LIST[A];
      when.textContent = `${e.when} · ${CATS[e.cat] || e.cat}`;
      if (first) role.textContent = e.role; else scramble(role, e.role, { duration: 420 });
      org.replaceChildren(e.org, e.where ? h('span', { text: ` · ${e.where}` }) : '');
      bullets.replaceChildren(...e.bullets.slice(0, 2).map((b) => h('li', { text: b })));
      link.replaceChildren(...(e.link ? [h('a', { class: 'link', href: e.link, target: '_blank', rel: 'noopener' }, 'read it ↗')] : []));
      count.textContent = `${String(A + 1).padStart(2, '0')} / ${LIST.length}`;
      range.value = String(A);
      prev.disabled = A === 0; next.disabled = A === LIST.length - 1;
      if (!first) entry.animate?.([{ opacity: 0.25, transform: 'translateX(var(--sh, 0px))' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
    function set(i) {
      i = Math.max(0, Math.min(LIST.length - 1, i));
      if (i === A) { scene.setActive(i); return; }
      entry.style.setProperty('--sh', `${i > A ? 18 : -18}px`);
      A = i; remembered = i;
      scene.setActive(i);
      render();
    }
    render(true);

    prev.addEventListener('click', () => set(A - 1));
    next.addEventListener('click', () => set(A + 1));
    range.addEventListener('input', () => set(+range.value));

    // drag the trace
    let dragX = null;
    strip.addEventListener('pointerdown', (e) => { dragX = e.clientX; strip.setPointerCapture(e.pointerId); strip.classList.add('grab'); });
    strip.addEventListener('pointermove', (e) => {
      if (dragX == null) return;
      scene.nudge(-(e.clientX - dragX) / stage.e.cellW);
      dragX = e.clientX;
    });
    const end = () => { if (dragX == null) return; dragX = null; strip.classList.remove('grab'); scene.release(); };
    strip.addEventListener('pointerup', end);
    strip.addEventListener('pointercancel', end);

    const onKey = (e) => {
      if (e.target.closest?.('input,textarea,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); set(A + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); set(A - 1); }
      else if (e.key === 'Home') { e.preventDefault(); set(0); }
      else if (e.key === 'End') { e.preventDefault(); set(LIST.length - 1); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  },
  commands(go) {
    return LIST.map((e, i) => ({ group: 'Resume', label: `${e.role}, ${e.org}`, hint: e.when, icon: '·', run: () => { remembered = i; go('/resume', { force: true }); } }));
  },
};
