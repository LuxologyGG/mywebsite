/*
 * chrome.js: everything around the content. Theme, header, the dock's sliding
 * thumb, the section rail, smooth scroll, reveals, the cursor reticle, the
 * command palette and the copy-email button.
 */

import { $, $$, h, store, fine, reduced, copy, scramble, toast } from '../core/util.js';

/* ── theme ── */
export function initTheme(onChange) {
  const btn = $('[data-theme-toggle]');
  const set = (t) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* private mode */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#ecebe5' : '#060606');
    onChange?.(t);
    // minis, the morph stage and the maps re-ink themselves from this
    window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
  };
  btn?.addEventListener('click', (e) => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    if (!document.startViewTransition || reduced()) return set(next);
    const r = btn.getBoundingClientRect();
    document.documentElement.style.setProperty('--vx', `${r.left + r.width / 2}px`);
    document.documentElement.style.setProperty('--vy', `${r.top + r.height / 2}px`);
    document.startViewTransition(() => set(next));
  });
  return set;
}

/* ── header, dock thumb, section tracking ── */
export function initNav() {
  const top = $('.top');
  const dock = $('.dock');
  const thumb = dock?.querySelector('.thumb');
  const where = $('[data-where]');
  const links = dock ? $$('a', dock) : [];
  const rail = $$('.rail-index a');
  const moveThumb = (a) => {
    if (!thumb || !a) { if (thumb) thumb.style.opacity = '0'; return; }
    const r = a.getBoundingClientRect(), p = dock.getBoundingClientRect();
    thumb.style.width = `${r.width}px`;
    thumb.style.transform = `translateX(${r.left - p.left}px)`;
    thumb.style.opacity = '1';
  };
  let current = null;
  const setActive = (id) => {
    if (id === current) return;
    current = id;
    links.forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === `#${id}` ? 'true' : 'false'));
    moveThumb(links.find((a) => a.getAttribute('href') === `#${id}`));
    rail.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${id}`));
    if (where) scramble(where, id === 'top' || !id ? 'index' : id, { duration: 500 });
  };
  const ids = ['index', 'work', 'research', 'writing', 'resume', 'guestbook', 'contact'];
  const sections = ids.map((id) => document.getElementById(id)).filter(Boolean);
  const onScroll = () => {
    top?.classList.toggle('scrolled', window.scrollY > 40);
    const mid = window.innerHeight * 0.4;
    let found = window.scrollY < window.innerHeight * 0.6 ? 'top' : null;
    if (!found) for (const s of sections) { const r = s.getBoundingClientRect(); if (r.top <= mid && r.bottom > mid) found = s.id; }
    setActive(found || current);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => moveThumb(links.find((a) => a.getAttribute('aria-current') === 'true')));
  onScroll();

  // mobile sheet
  const menu = $('[data-menu]'), sheet = $('#sheet');
  if (menu && sheet) {
    const close = () => { sheet.hidden = true; menu.setAttribute('aria-expanded', 'false'); };
    menu.addEventListener('click', () => {
      const open = sheet.hidden;
      sheet.hidden = !open;
      menu.setAttribute('aria-expanded', String(open));
      if (open && window.gsap && !reduced()) window.gsap.from(sheet.children, { y: 14, opacity: 0, stagger: 0.04, duration: 0.5, ease: 'expo.out' });
    });
    sheet.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
}

/* ── smooth scroll + reveals ── */
export function initScroll() {
  const g = window.gsap, ST = window.ScrollTrigger;
  let lenis = null;
  if (window.Lenis && !reduced()) {
    lenis = new window.Lenis({ lerp: 0.11, wheelMultiplier: 0.95, smoothWheel: true });
    if (g && ST) {
      g.registerPlugin(ST);
      lenis.on('scroll', ST.update);
      g.ticker.add((t) => lenis.raf(t * 1000));
      g.ticker.lagSmoothing(0);
    } else {
      const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
      requestAnimationFrame(raf);
    }
    // in-page anchors go through Lenis
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a) return;
      const id = a.getAttribute('href');
      let target = null;
      try { target = id === '#top' ? 0 : document.querySelector(id); } catch { return; }
      if (target == null) return;
      e.preventDefault();
      lenis.scrollTo(target, { offset: id === '#top' ? 0 : -76, duration: 1.4 });
      history.replaceState(null, '', id === '#top' ? location.pathname : id);
      // preventDefault also stops the browser moving focus to the target (the
      // skip link relies on that), so move it here
      if (target) {
        if (!target.matches('a[href], button, input, textarea, select, [tabindex]')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    });
  }
  window.__lenis = lenis;

  // reveals
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -10% 0px' });
  $$('.rv').forEach((el) => io.observe(el));

  // section headings rise line by line
  if (g && window.SplitText && !reduced()) {
    g.registerPlugin(window.SplitText);
    $$('.section .h2').forEach((el) => {
      const split = new window.SplitText(el, { type: 'lines', mask: 'lines', linesClass: 'ln' });
      g.from(split.lines, { yPercent: 105, duration: 1.15, ease: 'expo.out', stagger: 0.08, scrollTrigger: { trigger: el, start: 'top 86%' } });
    });
    $$('.section .eyebrow').forEach((el) => {
      g.from(el, { opacity: 0, y: 8, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 90%' } });
    });
  }
  return lenis;
}

/* ── pointer-driven spotlight on cards ── */
export function initSpotlights(root = document) {
  if (!fine()) return;
  root.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.spot');
    if (!card) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - r.left}px`);
    card.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
}

/* ── cursor reticle: crosshair that locks onto interactive things ── */
export function initCursor(fieldReadout) {
  const el = $('[data-cursor]');
  if (!el || !fine() || reduced()) return;
  document.documentElement.classList.add('has-cursor');
  const box = el.querySelector('.box'), read = el.querySelector('[data-cursor-read]');
  let x = -100, y = -100, locked = null;
  const sel = 'a, button, .story-link, [role="button"], input, textarea, .react, .ev';
  const move = (e) => {
    x = e.clientX; y = e.clientY;
    el.classList.add('on');
    const t = e.target.closest?.(sel);
    if (t && !t.matches('input, textarea')) {
      locked = t;
      const r = t.getBoundingClientRect();
      el.classList.add('locked');
      box.style.transform = `translate(${r.left - 3}px, ${r.top - 3}px)`;
      box.style.width = `${r.width + 6}px`; box.style.height = `${r.height + 6}px`;
      el.querySelector('.cross').style.transform = `translate(${x}px, ${y}px)`;
      read.style.transform = `translate(${x}px, ${y}px)`;
      read.textContent = '';
    } else {
      locked = null;
      el.classList.remove('locked');
      el.querySelector('.cross').style.transform = `translate(${x}px, ${y}px)`;
      read.style.transform = `translate(${x}px, ${y}px)`;
      read.textContent = fieldReadout ? fieldReadout(x, y) : '';
    }
  };
  window.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', () => el.classList.remove('on'));
  window.addEventListener('scroll', () => {
    if (locked) { const r = locked.getBoundingClientRect(); box.style.transform = `translate(${r.left - 3}px, ${r.top - 3}px)`; }
  }, { passive: true });
}

/* ── command palette ── */
export function initPalette(getItems) {
  const root = $('[data-palette]');
  if (!root) return { open() {} };
  const input = $('[data-palette-input]', root), list = $('[data-palette-list]', root);
  let items = [], view = [], sel = 0, lastFocus = null;
  const score = (q, s) => {
    if (!q) return 1;
    if (s.length > 160) return s.toLowerCase().includes(q.toLowerCase()) ? 1 : 0;
    s = s.toLowerCase(); q = q.toLowerCase();
    if (s.includes(q)) return 2 + (s.startsWith(q) ? 1 : 0);
    let i = 0; for (const ch of s) if (ch === q[i]) i++;
    return i === q.length ? 0.5 : 0;
  };
  const render = () => {
    const q = input.value.trim();
    view = items.map((it) => ({ it, s: Math.max(score(q, `${it.label} ${it.hint || ''} ${it.group}`), score(q, it.keys || '') * 0.6) })).filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s).map((x) => x.it).slice(0, 60);
    sel = Math.min(sel, Math.max(0, view.length - 1));
    list.innerHTML = '';
    let group = null;
    view.forEach((it, i) => {
      if (it.group !== group && !q) { group = it.group; list.append(h('div', { class: 'grp', text: group })); }
      const row = h('div', { class: 'item', role: 'option', id: `pi-${i}`, 'aria-selected': String(i === sel) },
        h('span', { class: 'ic', text: it.icon || '·' }), h('span', { text: it.label }), it.hint ? h('span', { class: 'k', text: it.hint }) : null);
      row.addEventListener('click', () => run(i));
      row.addEventListener('pointermove', () => { if (sel !== i) { sel = i; mark(); } });
      list.append(row);
    });
    if (!view.length) list.append(h('div', { class: 'grp', text: 'nothing matches. try "myeloma", "homa" or "ski"' }));
    active();
  };
  // focus stays in the input; the highlighted row is announced through it
  const active = () => { if (view.length) input.setAttribute('aria-activedescendant', `pi-${sel}`); else input.removeAttribute('aria-activedescendant'); };
  const mark = () => { $$('.item', list).forEach((r, i) => r.setAttribute('aria-selected', String(i === sel))); $(`#pi-${sel}`, list)?.scrollIntoView({ block: 'nearest' }); active(); };
  const run = (i) => { const it = view[i]; if (!it) return; close(); setTimeout(() => it.run(), 30); };
  const open = () => {
    if (!root.hidden) return;
    items = getItems();
    lastFocus = document.activeElement;
    root.hidden = false; input.value = ''; sel = 0; render();
    window.__lenis?.stop();
    requestAnimationFrame(() => input.focus());
    if (window.gsap && !reduced()) window.gsap.from($('.box', root), { y: -12, opacity: 0, scale: 0.98, duration: 0.45, ease: 'expo.out' });
  };
  const close = () => {
    if (root.hidden) return;
    root.hidden = true;
    input.removeAttribute('aria-activedescendant');
    window.__lenis?.start();
    if (lastFocus?.isConnected) lastFocus.focus?.({ preventScroll: true });
  };
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(view.length - 1, sel + 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
  });
  // a modal: Esc closes it (and only it, not a story open underneath), Tab stays inside
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
  });
  root.addEventListener('click', (e) => { if (e.target === root) close(); });
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, [contenteditable]');
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); root.hidden ? open() : close(); }
  });
  $$('[data-palette-open]').forEach((b) => b.addEventListener('click', open));
  return { open, close };
}

/* ── copy email ── */
export function initEmail(email) {
  $$('[data-copy-email]').forEach((b) => b.addEventListener('click', () => copy(email, `${email} copied`)));
}

/* ── live clocks for places ── */
export function tickClocks(map) {
  const fmt = (tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const run = () => { for (const [sel, tz] of map) $$(sel).forEach((el) => { el.textContent = fmt(tz); }); };
  run();
  setInterval(run, 15000);
}

export { toast };
