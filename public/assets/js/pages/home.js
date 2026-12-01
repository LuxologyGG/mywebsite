/*
 * home.js: wires the home page together.
 */

import { $, $$, h, reduced, scramble } from '../core/util.js';
import { Field } from '../field/field.js';
import { MiniSpecimen } from '../field/mini.js';
import { TOPICS, TOPIC_BY_ID, figLabel } from '../content/topics.js';
import { EMAIL, SOCIALS, LABS, BUILDS, NOW, MOMENTS, RESUME } from '../content/site.js';
import { initTheme, initNav, initScroll, initSpotlights, initCursor, initPalette, initEmail, tickClocks } from '../ui/chrome.js';
import { initStories, openStory, closeStory, setHere, seenCount } from '../ui/story.js';
import { initLive } from '../ui/live.js';
import { initNow } from '../ui/now.js';
import { initFeed } from '../ui/feed.js';
import { initGuestbook } from '../ui/guestbook.js';
import { asciiWorld, project, miles } from '../field/map.js';
import { getJSON, isLocalStatic } from '../core/api.js';

const ICON = {
  linkedin: '<path fill="currentColor" d="M4.98 3.5a2.5 2.5 0 1 1 0 5.001 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.64h.05c.53-.96 1.84-1.97 3.79-1.97C20.42 8.67 21 11.02 21 14.08V21h-4v-6.07c0-1.45-.03-3.31-2.02-3.31-2.03 0-2.34 1.58-2.34 3.21V21H9z"/>',
  github: '<path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/>',
  orcid: '<path fill="currentColor" d="M8.3 19.4H6.1V8.1h2.2zm2.9-11.3h5.1c4.6 0 6.6 3.3 6.6 5.6 0 2.6-2 5.7-6.6 5.7h-5.1zm2.2 9.3h2.8c3.9 0 4.7-2.9 4.7-3.7 0-2.4-1.5-3.6-4.8-3.6h-2.7zM8.6 5.8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0z" transform="translate(-2 -1)"/>',
  discord: '<path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.2a18.3 18.3 0 0 0-5.5 0L8.7 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-1.9-.9l.5-.4a14.2 14.2 0 0 0 12.1 0l.4.4c-.6.4-1.2.7-1.9.9l1.3 2a19.9 19.9 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.6zM8 15.3a2.3 2.3 0 0 1-2.2-2.4A2.3 2.3 0 0 1 8 10.5a2.3 2.3 0 0 1 2.2 2.4A2.3 2.3 0 0 1 8 15.3zm8 0a2.3 2.3 0 0 1-2.2-2.4 2.3 2.3 0 0 1 2.2-2.4 2.3 2.3 0 0 1 2.2 2.4 2.3 2.3 0 0 1-2.2 2.4z"/>',
  spotify: '<path fill="currentColor" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zm4.8 15.1a.65.65 0 0 1-.9.22c-2.47-1.5-5.57-1.85-9.23-1.02a.65.65 0 1 1-.29-1.27c4-.9 7.46-.5 10.2 1.17a.65.65 0 0 1 .22.9zm1.28-2.85a.82.82 0 0 1-1.12.27c-2.82-1.73-7.12-2.23-10.45-1.22a.82.82 0 1 1-.48-1.57c3.8-1.15 8.53-.59 11.78 1.4a.82.82 0 0 1 .27 1.12zm.11-2.97c-3.39-2-8.97-2.2-12.2-1.21a.98.98 0 1 1-.57-1.88c3.71-1.13 9.88-.91 13.78 1.4a.98.98 0 1 1-1.01 1.69z"/>',
  lastfm: '<path fill="currentColor" d="M10.58 17.2l-.88-2.38s-1.43 1.6-3.57 1.6c-1.9 0-3.24-1.65-3.24-4.29 0-3.38 1.7-4.6 3.38-4.6 2.42 0 3.19 1.57 3.85 3.58l.88 2.75c.88 2.66 2.53 4.8 7.28 4.8 3.41 0 5.72-1.04 5.72-3.79 0-2.23-1.27-3.38-3.63-3.93l-1.76-.38c-1.21-.28-1.57-.77-1.57-1.6 0-.93.74-1.48 1.95-1.48 1.32 0 2.04.5 2.15 1.68l2.75-.33c-.22-2.47-1.93-3.49-4.73-3.49-2.48 0-4.9.94-4.9 3.93 0 1.87.91 3.06 3.2 3.6l1.86.44c1.4.33 1.87.91 1.87 1.7 0 1.02-.99 1.43-2.86 1.43-2.77 0-3.93-1.46-4.59-3.46l-.9-2.75C10.68 6.66 8.84 5.33 5.18 5.33 2.14 5.33 0 7.89 0 12.23c0 4.18 2.14 6.43 5.99 6.43 3.1 0 4.59-1.46 4.59-1.46z"/>',
};

function renderStatic() {
  // now list
  const now = $('[data-now]');
  if (now) for (const n of NOW) now.append(h('li', {}, h('time', { text: n.when }), h('span', { html: n.html })));
  // labs
  const labs = $('[data-labs]');
  if (labs) for (const l of LABS) labs.append(h('div', { class: 'lab' }, h('span', { class: 'when', text: `${l.when} · ${l.role}` }), h('span', { class: 'what', text: l.what }), h('span', { class: 'who', html: l.who })));
  // builds
  const builds = $('[data-builds]');
  if (builds) {
    for (const b of BUILDS) {
      const inner = [
        h('span', { class: 'spot-border', 'aria-hidden': 'true' }),
        h('div', { class: 'top-line' }, h('span', { class: 'eyebrow', text: `${b.year} · ${b.role}` }), b.href ? h('span', { class: 'go', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7M8 7h9v9"/></svg>' }) : null),
        h('h3', { class: 'h3', text: b.title }),
        h('p', { text: b.desc }),
        h('div', { class: 'tags' }, b.tags.map((t) => h('span', { class: 'tag', text: t }))),
      ];
      builds.append(b.href ? h('a', { class: 'build glass spot rv', href: b.href, target: '_blank', rel: 'noopener' }, ...inner) : h('div', { class: 'build glass spot rv' }, ...inner));
    }
  }
  // socials
  const so = $('[data-socials]');
  if (so) for (const s of SOCIALS) so.append(h('a', { class: 'btn small', href: s.href, target: '_blank', rel: 'noopener', html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[s.id] || ''}</svg>${s.label}` }));
  // resume moments
  const m = $('[data-moments]');
  if (m) {
    const axis = $('.axis', m), label = $('[data-moment-label]', m);
    const y0 = 2020.8, y1 = 2027.3, pct = (y) => ((y - y0) / (y1 - y0)) * 100;
    for (let y = 2021; y <= 2027; y++) axis.append(h('span', { class: 'yr', style: `left:${pct(y)}%`, text: String(y) }));
    MOMENTS.forEach((mo) => {
      const dot = h('button', { type: 'button', class: `ev ${mo.pos}`, style: `left:${pct(mo.y)}%`, 'aria-label': mo.label }, h('i'));
      const show = () => { $$('.ev', axis).forEach((d) => d.classList.toggle('on', d === dot)); label.innerHTML = `<b>${Math.floor(mo.y)}</b> · ${mo.label}`; };
      dot.addEventListener('pointerenter', show); dot.addEventListener('focus', show);
      dot.addEventListener('click', () => { location.href = '/resume'; });
      axis.append(dot);
    });
  }
  $$('[data-resume-pdf]').forEach((a) => { a.href = RESUME.view; });
}

function initMinis() {
  $$('[data-mini]').forEach((wrap) => {
    const cv = wrap.querySelector('canvas');
    if (cv) new MiniSpecimen(cv, wrap.dataset.mini, { cellW: 8, cellH: 10, zoom: +(wrap.dataset.zoom || 1), fps: 45 });
  });
}

function initCounters() {
  // count up the big numbers once when they scroll into view
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const el = e.target, to = +el.dataset.count, suf = el.dataset.suffix || '';
      if (reduced() || !window.gsap) { el.textContent = to.toLocaleString('en-US') + suf; continue; }
      const o = { v: 0 };
      window.gsap.to(o, { v: to, duration: 1.8, ease: 'expo.out', onUpdate: () => { el.textContent = Math.round(o.v).toLocaleString('en-US') + suf; } });
    }
  }, { threshold: 0.6 });
  $$('[data-count]').forEach((el) => io.observe(el));
}

function initMap() {
  const cv = $('[data-map]');
  if (!cv) return;
  const AA = [42.2808, -83.743], PV = [33.7445, -118.387];
  const draw = async () => {
    let you = null;
    if (!isLocalStatic()) {
      try { const ip = await getJSON('/api/ip', { timeout: 5000, cache: 30 * 60 * 1000 }); if (ip?.loc) you = ip.loc.split(',').map(Number); } catch { /* no pin */ }
    }
    const pts = [AA, PV, ...(you ? [you] : [])];
    const W = cv.clientWidth, H = cv.clientHeight;
    let z = 6;
    for (; z > 1; z--) {
      const xy = pts.map((p) => project(p[0], p[1], z));
      const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
      if (Math.max(...xs) - Math.min(...xs) < W * 0.72 && Math.max(...ys) - Math.min(...ys) < H * 0.6) break;
    }
    const mid = [(Math.max(...pts.map((p) => p[0])) + Math.min(...pts.map((p) => p[0]))) / 2, (Math.max(...pts.map((p) => p[1])) + Math.min(...pts.map((p) => p[1]))) / 2];
    const pins = [{ at: AA, label: 'ann arbor', glyph: '█' }, { at: PV, label: 'palos verdes', glyph: '▲' }];
    if (you) pins.push({ at: you, label: 'you', red: true });
    await asciiWorld(cv, { center: mid, zoom: z, pins, line: you ? [2, 0] : [1, 0], cellW: 7, cellH: 9 });
    const d = $('[data-dist]');
    if (d) d.textContent = you ? `you are ~${Math.round(miles(you, AA)).toLocaleString('en-US')} mi from Ann Arbor` : `${Math.round(miles(PV, AA)).toLocaleString('en-US')} mi between school and home`;
  };
  let drawn = false;
  const io = new IntersectionObserver((ents) => { if (ents.some((x) => x.isIntersecting)) { io.disconnect(); drawn = true; draw(); } }, { rootMargin: '400px' });
  io.observe(cv);
  // the map is inked for one theme; once it exists, redraw it for the other
  window.addEventListener('themechange', () => { if (drawn) draw(); });
}

async function boot() {
  try { await Promise.race([document.fonts.load('12px "Geist Mono"'), document.fonts.load('italic 100px "Instrument Serif"'), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fallback fonts */ }
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);

  const line = $('[data-hero-line]'), ctl = $('[data-hero-ctl]'), cap = $('[data-caption]');
  const seedEl = $('[data-seed]');
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed') || Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  const small = window.innerWidth < 720;
  const hero = $('.hero');

  // What the specimens steer around. Measured only when layout can have moved
  // (scroll, resize, a new name box), not on every frame.
  const koEls = [line, ctl, cap?.parentElement, $('.plate-title'), $('.top-inner')].filter(Boolean);
  let ko = null;
  const dropKO = () => { ko = null; };
  window.addEventListener('scroll', dropKO, { passive: true });
  window.addEventListener('resize', dropKO);

  const field = new Field($('#field'), {
    seed,
    theme: document.documentElement.dataset.theme,
    name: small ? [[{ text: 'Camron' }], [{ text: 'Farjami', italic: true }]] : [[{ text: 'Camron ' }, { text: 'Farjami', italic: true }]],
    nameArea: () => (small ? { left: 0.06, top: 0.24, width: 0.7, maxHeight: 0.3 } : { left: 0.055, top: 0.33, width: 0.74, maxHeight: 0.34 }),
    keepOut: () => (ko ||= koEls.map((el) => el.getBoundingClientRect())).slice(),
    onNameBox: (box) => {
      // Tuck the hero line just under the drawn name, but never under the
      // controls. The field is pinned to the viewport and the hero starts at
      // the top of the page, so field px are hero px; the controls get
      // measured in hero px too, or a restored scroll position would push the
      // line off the hero.
      const heroTop = hero ? hero.getBoundingClientRect().top : 0;
      const ctlTop = ctl ? ctl.getBoundingClientRect().top - heroTop : (hero?.clientHeight || window.innerHeight);
      const lineH = line.offsetHeight || 60;
      line.style.top = `${Math.max(0, Math.min(box.bottom + 18, ctlTop - lineH - 16))}px`;
      line.style.left = `${Math.max(16, box.left + 4)}px`;
      dropKO();
    },
    onPopulate: (topics, s) => {
      if (seedEl) scramble(seedEl, String(s), { duration: 600 });
      setHere(topics);
    },
    onHover: (t) => {
      if (!cap) return;
      if (t) cap.innerHTML = `<b>${figLabel(t)}</b> · ${t.specimen} · ${t.title.toLowerCase()} · click to read`;
      else cap.textContent = `${seenCount()} of ${TOPICS.length} specimens catalogued · click any of them`;
    },
    onOpen: (t) => openStory(t.id),
  });
  field.hitTest = (e) => e.clientY < window.innerHeight && window.scrollY < window.innerHeight * 0.9;
  window.__field = field;

  const setTheme = initTheme((t) => { field.setTheme(t); });
  void setTheme;
  initNav();
  renderStatic();
  initStories(field);
  initSpotlights();
  initEmail(EMAIL);
  tickClocks([['[data-foot-aa]', 'America/Detroit'], ['[data-foot-pv]', 'America/Los_Angeles']]);
  initCursor((x, y) => (window.scrollY < window.innerHeight * 0.8 ? `x ${String(Math.floor(x / field.engine.cellW)).padStart(3, '0')} y ${String(Math.floor(y / field.engine.cellH)).padStart(3, '0')}` : ''));
  initMinis();
  initCounters();

  // hero controls
  $('[data-reroll]')?.addEventListener('click', () => {
    const s = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
    field.reroll(s);
    const u = new URL(location.href); u.searchParams.set('seed', s); history.replaceState(null, '', u);
  });
  const mt = $('[data-motion-toggle]');
  // one toggle button, labelled "Pause motion"; aria-pressed says whether it is paused
  const setMotionUI = (on) => {
    mt?.setAttribute('aria-pressed', String(!on));
    if (mt) mt.innerHTML = on ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  };
  setMotionUI(!field.still);
  mt?.addEventListener('click', () => {
    const on = field.still;
    document.documentElement.dataset.motion = on ? '' : 'off';
    try { localStorage.setItem('motion', on ? 'on' : 'off'); } catch { /* private mode */ }
    field.setMotion(on);
    setMotionUI(on);
    // the minis (Homa figure, story card, peeks) follow along
    window.dispatchEvent(new CustomEvent('motionchange', { detail: on }));
  });

  // scroll: dim the field, dissolve the name
  const root = document.documentElement;
  const onScroll = () => {
    const p = Math.min(1, window.scrollY / (window.innerHeight * 0.85));
    field.setNameLift(p);
    // a slow focus pull: the plate dims and drifts out of focus behind the content
    if ($('[data-story]').hidden) field.setDim(1 - p * 0.72);
    root.style.setProperty('--fblur', `${(p * 2.6).toFixed(2)}px`);
    root.style.setProperty('--fscale', (1 + p * 0.03).toFixed(4));
    field.surface.fps = window.scrollY > window.innerHeight * 1.2 ? 30 : 60;
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const lenis = initScroll();
  void lenis;

  // palette items
  initPalette(() => {
    const go = (hash) => () => { const el = document.querySelector(hash); if (window.__lenis && el) window.__lenis.scrollTo(el, { offset: -76 }); else el?.scrollIntoView(); };
    return [
      ...[['index', '§01'], ['work', '§02'], ['research', '§03'], ['writing', '§04'], ['resume', '§05'], ['guestbook', '§06'], ['contact', '§07']].map(([id, k]) => ({ group: 'Go to', label: id[0].toUpperCase() + id.slice(1), hint: k, icon: '→', run: go(`#${id}`) })),
      { group: 'Go to', label: 'Interactive resume', hint: '/resume', icon: '→', run: () => { location.href = '/resume'; } },
      { group: 'Go to', label: 'Tools: paste, upload, IP', hint: '/tools', icon: '→', run: () => { location.href = '/tools'; } },
      { group: 'Do', label: 'Draw new specimens', hint: 'reroll', icon: '⟳', run: () => $('[data-reroll]').click() },
      { group: 'Do', label: 'Switch theme', hint: 'noir / day', icon: '◐', run: () => $('[data-theme-toggle]').click() },
      { group: 'Do', label: 'Pause or resume motion', icon: '‖', run: () => $('[data-motion-toggle]').click() },
      { group: 'Do', label: 'Copy email', hint: EMAIL, icon: '@', run: () => $('[data-copy-email]').click() },
      { group: 'Do', label: 'Open the resume PDF', hint: 'Google Drive', icon: '↗', run: () => window.open(RESUME.view, '_blank', 'noopener') },
      { group: 'Do', label: 'Read a random story', icon: '?', run: () => openStory(TOPICS[Math.floor(Math.random() * TOPICS.length)].id) },
      ...TOPICS.map((t) => ({ group: 'Specimens', label: `${t.title}`, hint: figLabel(t), icon: String(t.fig).padStart(2, '0'), keys: `${t.specimen} ${t.story}`, run: () => openStory(t.id) })),
      ...$$('[data-posts] a[href]').map((a) => ({ group: 'Writing', label: a.querySelector('.ti')?.textContent || '', hint: 'essay', icon: '¶', run: () => a.click() })),
      ...SOCIALS.map((s) => ({ group: 'Elsewhere', label: s.label, icon: '↗', run: () => window.open(s.href, '_blank', 'noopener') })),
    ];
  });

  // time here
  const t0 = Date.now();
  const ti = $('[data-i-time]');
  setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); if (ti) ti.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);

  // the map, drawn once it is near the viewport
  initMap();

  // NumberFlow rolls the live counters between values (vendored, MIT)
  import('/assets/vendor/number-flow/index.mjs').then(() => {
    document.querySelectorAll('number-flow').forEach((el) => {
      el.format = { useGrouping: true };
      el.transformTiming = { duration: 900, easing: 'cubic-bezier(.16,1,.3,1)' };
    });
  }).catch(() => {});

  // live things (non-blocking)
  initLive(field);
  initNow();
  initFeed();
  initGuestbook();

  // hero entrance
  if (window.gsap && !reduced()) {
    window.gsap.from([$('.plate-title'), line, ctl, $('.catalog'), $('.scroll-cue')].filter(Boolean), { opacity: 0, y: 14, duration: 1.2, ease: 'expo.out', stagger: 0.09, delay: 0.25 });
    window.gsap.from('.top-inner > *', { opacity: 0, y: -10, duration: 1, ease: 'expo.out', stagger: 0.07, delay: 0.1 });
  }
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'r' && window.scrollY < window.innerHeight) $('[data-reroll]').click();
  });
  if (location.hash === '#story' && params.get('t')) openStory(params.get('t'));
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
