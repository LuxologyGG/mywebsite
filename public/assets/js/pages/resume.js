/*
 * resume.js: the Drive PDF on top, then the timeline. The stage on the left
 * morphs into whichever entry sits at the middle of the screen.
 */

import { $, $$, h, copy, reduced } from '../core/util.js';
import { RESUME } from '../content/site.js';
import { ENTRIES, SKILLS, LANGUAGES, CERTS, SYNCED, CATS } from '../content/resume.js';
import { TOPIC_BY_MOTIF, figLabel } from '../content/topics.js';
import { MorphStage } from '../field/morph.js';
import { MiniSpecimen } from '../field/mini.js';
import { initTheme, initScroll, initCursor, initPalette, initSpotlights } from '../ui/chrome.js';

function groups() {
  const map = new Map();
  for (const e of ENTRIES) {
    const g = e.group || String(e.year);
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(e);
  }
  return map;
}

function renderTimeline() {
  const wrap = $('[data-years]');
  for (const [g, list] of groups()) {
    const sec = h('section', { class: 'ygroup', dataset: { group: g } },
      h('h3', {}, g === 'high school' ? 'High school' : g, h('span', { text: `${list.length} ${list.length === 1 ? 'entry' : 'entries'}` })));
    for (const e of list) {
      const t = TOPIC_BY_MOTIF[e.motif];
      // the role title is the real toggle; a click anywhere else on the card does the same
      const btn = h('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': `more-${e.id}` }, e.role, h('span', { class: 'chev', 'aria-hidden': 'true', text: '+' }));
      const art = h('article', { class: 'entry glass', dataset: { id: e.id, motif: e.motif, cat: e.cat, year: e.year } },
        h('div', { class: 'when' }, h('span', { text: e.when }), h('span', { class: 'c', text: `${CATS[e.cat]}${t ? ` · ${figLabel(t)}` : ''}` })),
        h('h4', { class: 'role' }, btn),
        h('div', { class: 'org' }, e.org, e.where ? h('span', { text: ` · ${e.where}` }) : null),
        h('div', { class: 'keys' }, e.keys.map((k) => h('span', { class: 'tag', text: k }))),
        h('div', { class: 'more', id: `more-${e.id}` }, h('div', {},
          h('ul', {}, e.bullets.map((b) => h('li', { text: b }))),
          e.link ? h('a', { class: 'btn small lnk', href: e.link, target: '_blank', rel: 'noopener' }, 'read it ', h('span', { class: 'arrow', 'aria-hidden': 'true', text: '↗' })) : null)));
      art.addEventListener('click', (ev) => {
        if (ev.target.closest('a')) return;
        if (ev.target.closest('.more') && String(getSelection() || '')) return; // selecting text, not toggling
        setOpen(art, !art.classList.contains('open'));
      });
      sec.append(art);
    }
    wrap.append(sec);
  }
}

function setOpen(art, open) {
  art.classList.toggle('open', open);
  art.querySelector('.role button')?.setAttribute('aria-expanded', String(open));
}

function renderFacts() {
  const roles = ENTRIES.filter((e) => ['research', 'clinical', 'building', 'teaching'].includes(e.cat)).length;
  const pubs = ENTRIES.filter((e) => /published|case report|review|presentation/i.test(e.role)).length;
  const honors = ENTRIES.filter((e) => e.cat === 'honors').length;
  $('[data-facts]').innerHTML = `<span>synced <b>${SYNCED}</b></span><span><b>${roles}</b> roles</span><span><b>${pubs}</b> papers &amp; talks</span><span><b>${honors}</b> honors</span>`;
  $('[data-synced]').textContent = SYNCED;
  const sk = $('[data-skills]'); SKILLS.forEach((s) => sk.append(h('span', { class: 'tag ink', text: s })));
  const ce = $('[data-certs]'); CERTS.forEach(([a, b]) => ce.append(h('div', {}, h('dt', { text: a }), h('dd', { text: b }))));
  const la = $('[data-langs]'); LANGUAGES.forEach(([a, b]) => la.append(h('div', {}, h('dt', { text: a }), h('dd', { text: b }))));
}

function initPdf() {
  const frame = $('[data-pdf]'), loading = $('[data-pdf-loading]');
  $('[data-drive-view]').href = RESUME.view;
  $('[data-drive-dl]').href = RESUME.download;
  $('[data-copy-link]').addEventListener('click', () => copy(RESUME.view, 'Drive link copied'));
  // an ASCII placeholder while Drive loads
  let mini = null;
  const cv = $('[data-pdf-canvas]');
  if (cv) mini = new MiniSpecimen(cv, 'terminal', { cellW: 9, cellH: 11, zoom: 0.7, stamps: true, fps: 24 });
  frame.addEventListener('load', () => { frame.classList.add('loaded'); setTimeout(() => { loading.remove(); mini?.destroy(); }, 700); });
  frame.src = RESUME.preview;
}

function initFilters(onChange) {
  const wrap = $('[data-cats]');
  const thumb = $('.thumb', wrap);
  const cats = ['all', ...Object.keys(CATS)];
  for (const c of cats) wrap.append(h('button', { type: 'button', 'aria-pressed': String(c === 'all'), dataset: { cat: c }, text: c }));
  const place = () => {
    const b = $('button[aria-pressed="true"]', wrap);
    const r = b.getBoundingClientRect(), p = wrap.getBoundingClientRect();
    thumb.style.width = `${r.width}px`; thumb.style.transform = `translateX(${r.left - p.left}px)`;
  };
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('button', wrap).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    place();
    onChange(b.dataset.cat);
  });
  window.addEventListener('resize', place);
  requestAnimationFrame(place);
}

function initStage() {
  const stage = new MorphStage($('[data-stage]'), { cellW: 8, cellH: 10, zoom: 0.9, theme: document.documentElement.dataset.theme });
  const fig = $('[data-stage-fig]'), count = $('[data-stage-count]'), roleEl = $('[data-stage-role]');
  const ruler = $('[data-ruler]'), mark = $('[data-mark]');
  const y0 = 2020.6, y1 = 2027.4, pct = (y) => ((y - y0) / (y1 - y0)) * 100;
  for (let y = 2021; y <= 2027; y++) {
    ruler.append(h('span', { class: 'tick', style: `left:${pct(y)}%` }));
    const b = h('button', { type: 'button', class: 'yr', style: `left:${pct(y)}%`, text: String(y), 'aria-label': `Jump to ${y}`, dataset: { y } });
    b.addEventListener('click', () => {
      const target = $(`.entry[data-year="${y}"]:not([hidden])`) || $$('.entry:not([hidden])').find((e) => +e.dataset.year <= y);
      if (!target) return;
      if (window.__lenis) window.__lenis.scrollTo(target, { offset: -window.innerHeight * 0.4 }); else target.scrollIntoView({ block: 'center' });
      target.querySelector('.role button')?.focus({ preventScroll: true });
    });
    ruler.append(b);
  }
  const entries = $$('.entry');
  let active = null;
  const setActive = (el) => {
    if (!el || el === active) return;
    active?.classList.remove('on');
    active = el;
    el.classList.add('on');
    const e = ENTRIES.find((x) => x.id === el.dataset.id);
    const t = TOPIC_BY_MOTIF[e.motif];
    stage.show(e.motif, e.id);
    fig.innerHTML = `<b>${t ? figLabel(t) : 'fig.'}</b> · ${t ? t.specimen : e.motif}`;
    count.textContent = `${entries.indexOf(el) + 1} / ${entries.length}`;
    roleEl.textContent = `${e.role}, ${e.org}`;
    const [yy, mm] = (e.start || `${e.year}-06`).split('-').map(Number);
    mark.style.left = `${pct(yy + ((mm || 6) - 1) / 12)}%`;
    $$('.yr', ruler).forEach((b) => b.classList.toggle('on', +b.dataset.y === yy));
  };
  // whichever entry crosses the middle of the viewport drives the stage
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting) setActive(en.target);
  }, { rootMargin: '-46% 0px -46% 0px' });
  entries.forEach((el) => io.observe(el));
  entries.forEach((el) => el.addEventListener('pointerenter', () => setActive(el)));
  setActive(entries[0]);
  return stage;
}

function boot() {
  renderFacts();
  renderTimeline();
  initPdf();
  initStage();
  initTheme(); // the stage and the minis follow the themechange event
  initFilters((cat) => {
    $$('.entry').forEach((el) => { el.hidden = cat !== 'all' && el.dataset.cat !== cat; });
    $$('.ygroup').forEach((g) => { g.hidden = !$$('.entry:not([hidden])', g).length; });
    window.ScrollTrigger?.refresh();
  });
  initScroll();
  initSpotlights();
  initCursor();
  initPalette(() => [
    { group: 'Go to', label: 'Home', hint: '/', icon: '→', run: () => { location.href = '/'; } },
    { group: 'Go to', label: 'The PDF', icon: '↑', run: () => window.__lenis ? window.__lenis.scrollTo(0) : scrollTo(0, 0) },
    { group: 'Do', label: 'Open in Google Drive', icon: '↗', run: () => window.open(RESUME.view, '_blank', 'noopener') },
    { group: 'Do', label: 'Download the PDF', icon: '↓', run: () => { location.href = RESUME.download; } },
    { group: 'Do', label: 'Switch theme', icon: '◐', run: () => $('[data-theme-toggle]').click() },
    ...ENTRIES.map((e) => ({ group: 'Timeline', label: `${e.role}, ${e.org}`, hint: e.when, icon: '·', run: () => {
      const el = $(`.entry[data-id="${e.id}"]`);
      if (!el) return;
      if (el.hidden) $('[data-cats] button[data-cat="all"]')?.click();
      setOpen(el, true);
      if (window.__lenis) window.__lenis.scrollTo(el, { offset: -window.innerHeight * 0.35 }); else el.scrollIntoView({ block: 'center' });
      el.querySelector('.role button')?.focus({ preventScroll: true });
    } })),
  ]);
  if (window.gsap && !reduced()) {
    window.gsap.from('.r-hero .display, .r-hero .eyebrow, .r-hero .row', { opacity: 0, y: 18, duration: 1.1, ease: 'expo.out', stagger: 0.08 });
    window.gsap.from('.pdf', { opacity: 0, y: 30, duration: 1.2, ease: 'expo.out', delay: 0.2 });
  }
  // dock thumb on the current page
  const dock = $('.dock'), here = $('[data-here]', dock), thumb = $('.thumb', dock);
  const place = () => { const r = here.getBoundingClientRect(), p = dock.getBoundingClientRect(); thumb.style.width = `${r.width}px`; thumb.style.transform = `translateX(${r.left - p.left}px)`; thumb.style.opacity = '1'; };
  requestAnimationFrame(place); window.addEventListener('resize', place);
  window.addEventListener('scroll', () => $('.top').classList.toggle('scrolled', window.scrollY > 40), { passive: true });
}

(async () => {
  try { await Promise.race([document.fonts.load('12px "Geist Mono"'), new Promise((r) => setTimeout(r, 1200))]); } catch { /* */ }
  boot();
})();
