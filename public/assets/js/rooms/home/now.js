/*
 * home/now.js: what Camron is doing right now, on the home page.
 *
 * A small glass pill says it: a status dot and one line ("coding camr.one in
 * vs code"), linking to /now. His face (home/face.js) wears the same mood.
 * When music is playing, it pops up: the cover, drawn in cells, takes over the
 * hero for a moment (it prints in a row at a time, with the track beside it),
 * then flies into a glass now-playing card (track, artist, a progress line),
 * and the whole page wears the cover's colours while it plays
 * (theme/palettes.js tint). Nothing playing: just the pill.
 *
 *   const now = nowThing(slot, { room, face, busy })   slot: the .h-now box (the pill and the card go
 *     in first); busy(): a game, a story, a drag, a fresh poke (then the cover skips the takeover)
 *   now.destroy()   everything stops, and the visit's palette is back at once
 */

import { h, reduced } from '../../core/util.js';
import { clamp } from '../../field/sdf.js';
import { tint, untint } from '../../theme/palettes.js';
import { sfx } from '../../ui/sfx.js';
import { watchPresence } from './presence.js';
import { loadCover, readCover, coverCells, vinyl } from './cover.js';

const HOLD_MS = 2300; // how long the cover holds the hero once it has printed
let tookOver = ''; // the track whose cover already took over this visit: coming back home doesn't replay it
let release = 0; // the palette going back after a home closed: a home that mounts again at once keeps it

const carrying = () => document.documentElement.classList.contains('carrying');
/* the room transition (ui/carry.js) lands first: about half a second, never more than 1.5 s */
const afterCarry = () => new Promise((res) => {
  if (!carrying()) { res(); return; }
  const t0 = performance.now();
  const tick = () => (!carrying() || performance.now() - t0 > 1500 ? res() : requestAnimationFrame(tick));
  requestAnimationFrame(tick);
});

const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 700 }) : setTimeout(fn, 60));
const cancelIdle = (id) => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : clearTimeout(id));
const len = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const keyOf = (m) => (m ? `${m.title}·${m.artist || ''}` : '');

export function nowThing(slot, { room, face = null, busy = () => false } = {}) {
  let dead = false, token = 0, last = null, music = null, curKey = '', idleH = 0;
  // the same home again at once (a forced remount): the cover's palette stays on until the first poll says
  let kept = !!release;
  if (release) { clearTimeout(release); release = 0; }
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!dead) fn(); }, ms); timers.add(t); return t; };

  // ── the pill ──
  const pillDot = h('i', { class: 'h-dot', 'aria-hidden': 'true' });
  const pillText = h('span', { class: 'h-pill-t' });
  const pill = h('a', { class: 'h-pill glass', href: '/now', 'data-press': '', hidden: true }, pillDot, pillText);

  // ── the card ──
  const artBox = h('span', { class: 'h-card-art', 'aria-hidden': 'true' });
  const cardDot = h('i', { class: 'h-dot', 'aria-hidden': 'true' });
  const cardLen = h('span', { class: 'h-card-len' });
  const cardT = h('b', { class: 'h-card-t' });
  const cardA = h('span', { class: 'h-card-a' });
  const bar = h('i');
  const prog = h('span', { class: 'h-card-p', 'aria-hidden': 'true' }, bar);
  const words = h('span', { class: 'h-card-w' }, cardT, cardA);
  const card = h('a', { class: 'h-card glass', href: '/now', 'data-press': '', hidden: true },
    artBox,
    h('span', { class: 'h-card-x' }, h('span', { class: 'h-card-k' }, cardDot, h('span', { text: 'listening now' }), cardLen), words, prog));
  slot.prepend(pill, card);
  let small = null; // the card's cover, made the first time there is one

  /* ── the pill: one line, swapped whole when it changes ── */
  function setPill(d) {
    const show = !!d && !(d.music && !d.act);
    const text = d?.text || '';
    pillDot.dataset.s = d?.status || 'offline';
    if (d) pill.setAttribute('aria-label', `Camron right now: ${text}. More on the now page.`);
    if (!show) { fade(pill, false); return; }
    if (pillText.textContent && pillText.textContent !== text && !pill.hidden) {
      pillText.classList.add('swap-out');
      later(() => { pillText.textContent = text; pillText.classList.remove('swap-out'); pillText.classList.remove('swap-in'); void pillText.offsetWidth; pillText.classList.add('swap-in'); }, 130);
    } else pillText.textContent = text;
    fade(pill, true);
  }
  /* show or hide a panel with a fade (hidden once it is out, so it leaves the tab order) */
  function fade(el, on) {
    if (on) {
      if (!el.hidden && el.classList.contains('on')) return;
      clearTimeout(el._ft);
      el.hidden = false;
      void el.offsetWidth;
      el.classList.add('on');
    } else {
      if (el.hidden) return;
      el.classList.remove('on');
      clearTimeout(el._ft);
      el._ft = later(() => { if (!el.classList.contains('on')) el.hidden = true; }, 380);
    }
  }

  /* ── the card ── */
  function fillCard(m) {
    cardDot.dataset.s = last?.status || 'online';
    cardT.textContent = m.title || '';
    cardA.textContent = m.artist || '';
    cardLen.textContent = m.start && m.end && m.end > m.start ? len(m.end - m.start) : '';
    card.setAttribute('aria-label', `Camron is listening to ${m.title}${m.artist ? ` by ${m.artist}` : ''}. More on the now page.`);
    progress(m);
  }
  function progress(m) {
    bar.getAnimations?.().forEach((a) => a.cancel());
    if (!m?.start || !m?.end || m.end <= m.start) { prog.classList.remove('on'); return; }
    prog.classList.add('on');
    const p0 = clamp((Date.now() - m.start) / (m.end - m.start), 0, 1);
    bar.style.transform = `scaleX(${p0.toFixed(4)})`;
    if (reduced() || !bar.animate) return;
    bar.animate([{ transform: `scaleX(${p0})` }, { transform: 'scaleX(1)' }], { duration: Math.max(1, m.end - Date.now()), easing: 'linear', fill: 'forwards' });
  }
  /* a new track on a card already up: its cover prints over the old one, its words swap whole */
  function swapCard(m, art) {
    small?.show(art.small, { print: true });
    words.classList.add('swap-out');
    later(() => { fillCard(m); words.classList.remove('swap-out'); words.classList.remove('swap-in'); void words.offsetWidth; words.classList.add('swap-in'); }, 130);
  }
  function ensureSmall() {
    if (!small) small = coverCells(artBox, { n: 12, cell: window.matchMedia('(max-width: 760px)').matches ? 4 : 5, glyphs: false });
    return small;
  }

  /* ── the takeover: the cover prints big over the hero, holds, then flies into the card ── */
  let take = null;
  function takeover(m, art) {
    const W = window.innerWidth, H = window.innerHeight;
    const phone = W <= 760;
    const css = getComputedStyle(document.documentElement);
    const frame = parseFloat(css.getPropertyValue('--frame-h')) || 56;
    const barH = phone ? (document.querySelector('.bar-m')?.getBoundingClientRect().height || 60) : 0;
    const avail = H - frame - barH;
    const S = phone ? Math.min(W * 0.74, avail * 0.44) : Math.min(avail * 0.58, W * 0.36);
    const cell = Math.max(6, Math.floor(S / 32));
    const tArt = h('div', { class: 'h-take-art' });
    const tx = h('div', { class: 'h-take-x' },
      h('p', { class: 'kicker h-take-k' }, h('i', { class: 'h-dot', 'data-s': last?.status || 'online', 'aria-hidden': 'true' }), h('span', { text: 'now playing' })),
      h('p', { class: 'h-take-t', text: m.title || '' }),
      m.artist ? h('p', { class: 'h-take-a', text: m.artist }) : null);
    const el = h('div', { class: 'h-take', 'aria-hidden': 'true' }, h('div', { class: 'h-take-bg' }), h('div', { class: 'h-take-in' }, tArt, tx));
    room.append(el);
    const big = coverCells(tArt, { n: 32, cell, glyphs: true });
    take = { el, big, settled: false, anims: [], m, art };
    room.classList.add('taking');
    sfx.play('whoosh', { pitch: 0.7, gain: 0.6 });
    requestAnimationFrame(() => { if (take?.el === el) el.classList.add('on'); });
    big.show(art.big, { print: true, onDone: () => { if (take?.el === el) take.hold = later(() => settle(m, art), HOLD_MS); } });
    // a tap or a key and it gets out of the way at once
    const skip = (ev) => { ev.stopPropagation(); settle(m, art, true); };
    el.addEventListener('pointerdown', skip);
    el.addEventListener('click', (ev) => ev.stopPropagation());
    take.onKey = (ev) => { if (ev.key === 'Escape') ev.preventDefault(); settle(m, art, true); };
    document.addEventListener('keydown', take.onKey, true);
  }
  function settle(m, art, quick = false) {
    const t = take;
    if (!t || t.settled) return;
    t.settled = true;
    clearTimeout(t.hold);
    document.removeEventListener('keydown', t.onKey, true);
    // the card is laid out (still see-through) so the cover knows where to land
    fillCard(m);
    ensureSmall().show(art.small);
    artBox.classList.add('wait');
    card.hidden = false;
    card.classList.remove('on');
    const to = artBox.getBoundingClientRect(), from = t.big.canvas.getBoundingClientRect();
    t.el.classList.add('out');
    const done = () => {
      if (take !== t) return;
      take = null;
      artBox.classList.remove('wait');
      t.big.destroy();
      t.el.remove();
      room.classList.remove('taking');
    };
    later(() => fade(card, true), quick ? 60 : 260);
    if (!to.width || !from.width || !t.big.canvas.animate) { later(done, 380); return; }
    const sx = to.width / from.width, dx = to.left - from.left, dy = to.top - from.top;
    const a = t.big.canvas.animate([
      { transform: 'translate(0, 0) scale(1)' },
      { transform: `translate(${dx}px, ${dy}px) scale(${sx})` },
    ], { duration: quick ? 420 : 720, easing: 'cubic-bezier(.3, .9, .25, 1)', fill: 'forwards' });
    t.anims.push(a);
    a.onfinish = done;
    a.oncancel = done;
  }
  function dropTakeover() {
    if (!take) return;
    const t = take;
    take = null;
    clearTimeout(t.hold);
    document.removeEventListener('keydown', t.onKey, true);
    t.anims.forEach((a) => { a.onfinish = a.oncancel = null; a.cancel(); });
    t.big.destroy();
    t.el.remove();
    room.classList.remove('taking');
    artBox.classList.remove('wait');
  }

  /* ── music: on, changed, or gone ── */
  async function setMusic(m) {
    const key = keyOf(m);
    if (kept) { kept = false; if (!m) untint({ ms: reduced() ? 300 : 1100 }); }
    if (key === curKey) { if (m) { music = m; progress(m); cardDot.dataset.s = last?.status || 'online'; } return; }
    const first = !curKey;
    curKey = key;
    music = m;
    const my = ++token;
    if (!m) {
      dropTakeover();
      fade(card, false);
      untint({ ms: reduced() ? 300 : 1100 });
      return;
    }
    // the cover: loaded, then read small in an idle moment (never in the frame that shows the room)
    let art = null;
    if (m.art) {
      try {
        const img = await loadCover(m.art);
        if (my !== token || dead) return;
        art = await new Promise((res) => { idleH = idle(() => { idleH = 0; const big = readCover(img, 32); res(big ? { big, small: readCover(img, 12), swatch: big.swatch } : null); }); });
      } catch { art = null; }
    }
    if (my !== token || dead) return;
    const shown = art || { big: vinyl(32), small: vinyl(12), swatch: null };
    if (art?.swatch) tint(art.swatch, { ms: reduced() ? 400 : 1500 });
    else untint({ ms: reduced() ? 300 : 900 });
    const upNow = !card.hidden && card.classList.contains('on');
    // (the record never takes over mid-flight: it waits for the room's title to land)
    if (first && art && !reduced() && tookOver !== key && !take && carrying()) {
      await afterCarry();
      if (my !== token || dead) return;
    }
    if (first && art && !reduced() && !busy() && !carrying() && tookOver !== key && !take) {
      tookOver = key;
      takeover(m, shown);
      return;
    }
    if (take) { dropTakeover(); }
    if (upNow) { swapCard(m, shown); return; }
    fillCard(m);
    ensureSmall().show(shown.small, { print: !reduced() });
    fade(card, true);
  }

  /* ── presence: the pill, the face, the music ── */
  const watch = watchPresence((d) => {
    last = d;
    face?.mood(d ? { status: d.status, act: d.act, music: !!d.music } : { status: 'online' });
    setPill(d);
    setMusic(d?.music || null);
  });

  return {
    get music() { return music; },
    get taking() { return !!take; },
    /* something else wants the room (a game, a story): the record gets out of the way at once */
    hush() { if (take && !take.settled) settle(take.m, take.art, true); },
    destroy() {
      dead = true;
      token++;
      watch.destroy();
      if (idleH) cancelIdle(idleH);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      dropTakeover();
      bar.getAnimations?.().forEach((a) => a.cancel());
      small?.destroy();
      pill.remove(); card.remove();
      // the visit's palette is back in a moment (a home mounted again at once keeps the cover's)
      clearTimeout(release);
      release = setTimeout(() => { release = 0; untint({ now: true }); }, 0);
    },
  };
}
