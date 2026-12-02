/*
 * work/shelf.js: the shelf. Seven things I have built, Homa first, each one a
 * small screen made of character cells on a rail you can drag, scroll or step
 * with the arrow keys. The screen nearest the left third is the one in focus:
 * it powers on (a line opens, the rows come up once) and its name is pinned
 * huge at the top left, inverting wherever a lit screen passes under its
 * letters. The rest stand by in grey.
 *
 * Every screen is a toy. Point at one and it leans toward you, a lit screen
 * glows under the pointer and a dark one lights up in a circle. Press it and
 * it squishes; let go and a ring runs through its cells and its glyphs fly.
 * Clicking the lit screen opens the arcade (TOWER); clicking a dark one brings
 * it into focus, and the shelf lands on it with a bounce and a hop. Each
 * screen's own button is its label: that opens the manual.
 *
 * Each screen draws on its own CellCanvas inside its card, so the cards slide
 * as plain layers (the strip moves by whole device pixels and nothing is
 * redrawn) and a screen can lean or wobble as one object.
 *
 * Phones get their own shelf: a vertical stack of 16:10 screens, each with
 * its own name; tap a screen to play, "manual" opens the manual in place.
 */

import { h } from '../../core/util.js';
import { colors } from '../../theme/palettes.js';
import { addSurface } from '../../field/loop.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';
import { kick } from '../../ui/press.js';
import { plate } from '../shared.js';
import { CARDS, metaOf, pad2, cardIndex } from './data.js';
import { createScreens, IDLE_FPS, prewarm } from './screens.js';
import { Rail } from './rail.js';
import { slot, counter } from './type.js';
import { springBank, reduced } from './spring.js';

const DISPLAY = 120; // CellCanvas: draw every display frame
let remembered = 0; // the card in focus when you left, for when you come back

const now = () => performance.now() / 1000;
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 180 }) : setTimeout(fn, 24));
const unidle = (id) => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));

/* Start the canvases a few frames in: the carry overlay judges itself by its first three frames
 * (and skips the flight if they come in slow), so a canvas starting under it must not be what
 * makes them late. Without a flight, the second frame: the first one lays out and paints the new
 * room, and the canvas should not land in the same task. */
export function afterCarry(fn) {
  let id = 0, n = 0;
  const tick = () => {
    n++;
    if (n < 2 || (document.documentElement.classList.contains('carrying') && n < 5)) { id = requestAnimationFrame(tick); return; }
    id = 0; fn();
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

// the shelf's glyph atlas and its name's colour, ready before you arrive
prewarm(() => difference());

/* the canvas grid, for the CSS panels under it: cell size and gutter in CSS px, exactly as the
 * engine draws them (whole device pixels; the gutter is three quarters of one, at least one) */
function grid(el, g) {
  el.style.setProperty('--cw', `${g.cellW}px`);
  el.style.setProperty('--ch', `${g.cellH}px`);
  el.style.setProperty('--gap', `${Math.max(1, Math.round(g.dpr * 0.75)) / g.dpr}px`);
}

/* listeners that leave together */
export function bag() {
  const fns = [];
  return {
    on(el, type, fn, opts) { el.addEventListener(type, fn, opts); fns.push(() => el.removeEventListener(type, fn, opts)); },
    add(fn) { fns.push(fn); },
    clear() { fns.splice(0).forEach((f) => f()); },
  };
}

/* The colour that lands exactly on --ink after a difference blend with --bg:
 * the pinned name is ink on the paper and inverts over lit cells, in both themes. */
const difs = new Map(); // per palette and theme: computing it reads the page's styles
function difference() {
  const key = document.documentElement.dataset.engineTheme || '';
  if (difs.has(key)) return difs.get(key);
  const c = colors();
  const n = (hx) => [1, 3, 5].map((k) => parseInt(hx.slice(k, k + 2), 16));
  const a = n(c.bg), b = n(c.ink);
  const v = `rgb(${a.map((x, k) => Math.min(255, x + b[k])).join(',')})`;
  difs.set(key, v);
  return v;
}

/* The manual: what it is, my part in it, what it is built with, where it lives. */
function manualBody(card, i, { onClose } = {}) {
  // a build with no year on record ("project") gets no year row rather than an invented one
  const dated = /\d/.test(card.year) || card.year === 'ongoing';
  const spec = [['role', card.role], ...(dated ? [['year', card.year]] : []), ...card.facts];
  return h('div', { class: 'w-man-body' },
    h('div', { class: 'w-man-h' },
      h('p', { class: 'kicker w-man-k' }, h('b', { text: 'manual' }), ` · ${pad2(i + 1)} / ${pad2(CARDS.length)}`),
      onClose ? h('button', { class: 'w-man-x', type: 'button', 'aria-label': 'Close the manual', onclick: onClose }, h('span', { 'aria-hidden': 'true', text: 'esc' }), h('i', { 'aria-hidden': 'true' })) : null),
    h('div', { class: 'w-man-l' },
      h('h2', { class: 'w-man-t', text: card.title }),
      h('p', { class: 'w-man-d', text: card.desc })),
    h('dl', { class: 'w-man-spec' },
      ...spec.map(([k, v]) => h('div', { class: 'w-sp' }, h('dt', { class: 'kicker', text: k }), h('dd', { text: v }))),
      h('div', { class: 'w-sp' }, h('dt', { class: 'kicker', text: 'built with' }), h('dd', { class: 'w-tags' }, ...card.tags.map((t) => h('span', { class: 'tag', text: t })))),
      h('div', { class: 'w-sp' }, h('dt', { class: 'kicker', text: 'visit' }),
        card.href
          ? h('dd', {}, h('a', { class: 'link', href: card.href, target: '_blank', rel: 'noopener' }, card.link, h('span', { 'aria-hidden': 'true', text: ' ↗' })))
          : h('dd', { class: 'w-none', text: 'not public yet' }))));
}

/* the arcade's way in: a chip that says so */
const playChip = (extra = '') => h('button', { class: `play-chip w-chip ${extra}`.trim(), type: 'button', 'data-burst': 'big', 'aria-label': 'Play tower: stack the builds' }, 'play tower');

/* Where a client point lands on a screen box, in its cells (the box may be leaning a few px:
 * close enough for a glow). */
function cellIn(box, g, x, y) {
  const r = box.getBoundingClientRect();
  return { c: Math.floor((x - r.left) / g.cellW), r: Math.floor((y - r.top) / g.cellH), rect: r };
}

/*
 * mountShelf(view, ctx, { onPlay }) puts the heading, the pinned name and the shelf at the top of
 * the room. onPlay({ x, y }) is called when a lit screen, the cabinet or a chip asks for the game.
 * Returns { pause(on), destroy() }: pause stops every screen while the arcade covers them.
 */
export function mountShelf(view, ctx, { onPlay }) {
  // the room's width without asking the page to lay itself out mid-click; the first frame checks
  // it against the real one (a classic scrollbar takes a few pixels)
  let viewW = window.innerWidth;
  const room = bag();
  const asked = cardIndex(new URLSearchParams(location.search).get('b') || '');
  let focus = asked >= 0 ? asked : remembered;
  const still = () => reduced();
  let paused = false;
  let playT = 0; // a poke's beat before the arcade opens
  const playSoon = (at) => { clearTimeout(playT); playT = setTimeout(() => { if (!paused) onPlay?.(at); }, reduced() ? 0 : 170); };

  // ── the page's heading, the pinned name, the stage everything sits on ──
  const heading = h('h1', { class: 'sr-only', 'data-focus': '', tabindex: '-1' }, 'Work');
  const name = plate(CARDS[focus].title, { tag: 'div', className: 'w-name' });
  name.removeAttribute('data-focus'); name.removeAttribute('tabindex');
  name.setAttribute('aria-hidden', 'true');
  const nameSlot = slot(name, CARDS[focus].title);
  const head = h('div', { class: 'w-head' }, name);
  const stage = h('div', { class: 'w-stage' }, head);
  view.append(heading, stage);

  const setDif = () => stage.style.setProperty('--w-dif', difference());
  setDif();

  const screens = createScreens(CARDS, { blank: true });
  const springs = springBank(stage);
  let layout = null; // the desktop or the phone controller
  let pumpId = 0;

  /* one small job per idle slice, nearest the focused card first: its picture, then its canvas */
  const pump = () => {
    pumpId = 0;
    if (!layout || paused) return;
    for (const k of layout.order()) {
      if (screens.needs(k)) { screens.build(k); layout.built(k); pumpId = idle(pump); return; }
      if (layout.needsCanvas(k)) { layout.makeCv(k); pumpId = idle(pump); return; }
    }
  };
  const schedule = () => { if (!pumpId) pumpId = idle(pump); };

  room.on(window, 'themechange', (ev) => {
    setDif();
    screens.retheme(ev.detail);
    schedule();
    layout?.redraw();
  });

  /* a poke on screen k at a client point: the ring, the glyphs, a sound */
  function poke(k, box, g, x, y) {
    const { c, r } = cellIn(box, g, x, y);
    if (!still()) screens.poke(k, c, r, now());
    fx.burst(x, y, { n: 10, chars: screens.glyphsOf(k), speed: 210, size: 12 });
    sfx.play('pop', { pitch: 0.9 + Math.random() * 0.25 });
  }

  // ════════════════════════ desktop: the rail ════════════════════════
  function desk() {
    const L = bag();
    const rail = new Rail();
    const railEl = h('div', { class: 'w-rail', role: 'region', 'aria-roledescription': 'carousel', 'aria-label': 'Seven builds, one screen each. Left and right arrows move along the shelf.' });
    const strip = h('ol', { class: 'w-strip' });
    const slots = CARDS.map((card, i) => {
      const box = h('div', { class: 'w-scrbox', 'aria-hidden': 'true', dataset: { k: String(i) } },
        h('span', { class: 'w-scr' }), h('span', { class: 'w-tip', text: 'play' }));
      const title = h('span', { class: 'w-t', text: card.title });
      const btn = h('button', { class: 'w-hit', type: 'button', 'data-press': 'off', tabindex: i === focus ? '0' : '-1', 'aria-expanded': 'false', 'aria-controls': 'w-manual' },
        h('span', { class: 'w-num', 'aria-hidden': 'true', text: pad2(i + 1) }),
        title,
        h('span', { class: 'w-m' }, h('span', { text: metaOf(card) }), h('span', { class: 'w-go', 'aria-hidden': 'true', text: 'manual ↓' })));
      const li = h('li', { class: 'w-card', 'aria-roledescription': 'slide', 'aria-label': `${i + 1} of ${CARDS.length}` }, box, btn);
      return { li, btn, box, title, card, cv: null };
    });
    // after the last build, the empty slot: the arcade's cabinet
    const cabBox = h('div', { class: 'w-scrbox w-cab', 'aria-hidden': 'true', dataset: { k: String(CARDS.length) } },
      h('span', { class: 'w-scr' }), h('span', { class: 'w-tip', text: 'play' }));
    slots.push({ li: h('li', { class: 'w-card w-blank', 'aria-hidden': 'true' }, cabBox), box: cabBox, cv: null, blank: true });
    strip.append(...slots.map((s) => s.li));
    railEl.append(strip);
    const cards = slots.slice(0, CARDS.length);

    const countEl = h('span', { class: 'w-count', 'aria-hidden': 'true' });
    const count = counter(countEl, CARDS.length, focus + 1);
    const win = h('i', { class: 'w-win' });
    const segs = CARDS.map((c, i) => h('span', { class: 'w-seg', dataset: { i } }, h('i')));
    const ruler = h('div', { class: 'w-ruler', 'aria-hidden': 'true' }, ...segs, win);
    const openBtn = h('button', { class: 'w-open', type: 'button', 'aria-controls': 'w-manual', 'aria-expanded': 'false' }, 'manual', h('span', { class: 'kbd', 'aria-hidden': 'true', text: '↵' }));
    const hint = h('p', { class: 'w-hint', 'aria-hidden': 'true' }, 'drag, scroll or ', h('span', { class: 'kbd', text: '←' }), ' ', h('span', { class: 'kbd', text: '→' }));
    const chip = playChip();
    const foot = h('div', { class: 'w-foot' }, countEl, ruler, hint, chip, openBtn);
    stage.append(railEl, foot);

    const manual = h('section', { class: 'w-manual', id: 'w-manual', 'aria-label': 'Manual', hidden: true });
    stage.after(manual);

    let g = null, lastDev = NaN, cand = -1, candAt = 0, open = false, manualFor = -1, manualTok = 0, rulerW = 1, winW = -1;
    let hover = -1, press = null, dragEnded = false, wheelAt = -1, resizeRaf = 0, scrub = null, started = false;
    const powerAt = now() + 0.22; // the first screen powers on just after the room appears

    function geom() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.round(7 * dpr), ch = Math.round(11 * dpr);
      const cellW = cw / dpr, cellH = ch / dpr;
      const W = viewW;
      // screens about two fifths of the window tall, so the shelf, its labels and the ruler fit one view
      const R = Math.max(20, Math.min(54, Math.round(Math.max(236, Math.min(600, window.innerHeight * 0.39)) / cellH)));
      const C = Math.max(30, Math.min(Math.round((R * cellH * 1.24) / cellW), Math.floor((W * 0.36) / cellW)));
      const G = 4;
      let col = 0;
      const boxes = CARDS.map((card) => { const n = card.wide ? 2 * C + G : C; const b = { col, C: n, R }; col += n + G; return b; });
      const total = (col - G) * cellW;
      const gutter = Math.min(44, Math.max(16, W * 0.032));
      // a card rests with its centre on the left third (never closer to the edge than the gutter)
      const snaps = boxes.map((b) => b.col * cellW - Math.max(gutter, W / 3 - (b.C * cellW) / 2));
      // and after the last one, the empty slot for whatever comes next
      boxes.push({ col, C, R });
      return { dpr, cw, ch, cellW, cellH, W, R, C, boxes, total, snaps };
    }

    function relayout() {
      g = geom();
      screens.layout(g.boxes, g.ch / g.cw);
      rail.setSnaps(g.snaps, Math.max(30, g.C * g.cellW * 0.12));
      rail.jump(focus);
      const scrH = g.R * g.cellH;
      railEl.style.setProperty('--scr-h', `${scrH}px`);
      grid(railEl, g);
      slots.forEach(({ li }, i) => { const b = g.boxes[i]; li.style.left = `${b.col * g.cellW}px`; li.style.width = `${b.C * g.cellW}px`; });
      segs.forEach((s, i) => { s.style.flexGrow = String(g.boxes[i].C + (i < segs.length - 1 ? 4 : 0)); });
      rulerW = 0; winW = -1; // measured on the first frame, when the page is laid out anyway
      lastDev = NaN;
      place();
      schedule();
      slots.forEach((s) => s.cv?.invalidate());
    }

    /* the strip slides by whole device pixels: the screens on it stay crisp */
    function place(inFrame = false) {
      if (!g) return;
      const dev = Math.round(rail.pos * g.dpr);
      if (inFrame && !rulerW) { rulerW = ruler.clientWidth; lastDev = NaN; }
      if (dev === lastDev) return;
      lastDev = dev;
      strip.style.transform = `translate3d(${-dev / g.dpr}px,0,0)`;
      // the ruler's window: the part of the shelf on screen right now
      if (!rulerW) return;
      const a = Math.max(0, Math.min(g.total, rail.pos)), b = Math.max(a, Math.min(g.total, rail.pos + g.W));
      const k = rulerW / g.total, w = Math.round(Math.max(10, (b - a) * k));
      if (w !== winW) { winW = w; win.style.width = `${w}px`; }
      win.style.transform = `translate3d(${Math.min(rulerW - w, a * k)}px,0,0)`;
    }

    // ── the rail's own clock: it runs while the shelf moves and stops when it rests ──
    const drive = addSurface(railEl, (t, dt) => tickRail(t, dt), { fps: DISPLAY });
    drive.pause();
    const wakeRail = () => { if (!paused) drive.resume(); };

    function tickRail(t, dt) {
      const moving = rail.step(dt, t);
      // the card in focus: the one it is settling on, or (while dragged or thrown) the nearest one
      // once it has stayed nearest for a moment, so a fast throw does not flash every name
      if (rail.mode === 'idle' || rail.mode === 'settle' || (rail.mode === 'free' && rail.wheelAt < 0)) {
        if (rail.target !== focus) commit(rail.target);
      } else {
        const n = rail.nearest(rail.pos);
        if (n !== cand) { cand = n; candAt = t; }
        if (n !== focus && (t - candAt > 0.14 || rail.speed < 300)) commit(n);
      }
      place(true);
      if (!moving && !press && !scrub) drive.pause();
    }

    /* a screen's canvas: it draws only itself, at 12 fps while it idles in focus, every frame while
     * it powers on or something is happening to it, and not at all otherwise */
    function makeCv(k) {
      const sl = slots[k];
      if (sl.cv || !g) return false;
      sl.cv = ctx.cells(sl.box, { cellW: 7, cellH: 11, fps: 0, draw: (e, t, dt) => drawSlot(k, e, t, dt) });
      sl.cv.canvas.classList.add('w-canvas');
      return true;
    }
    function drawSlot(k, e, t, dt) {
      const sl = slots[k];
      if (!g || e.cw !== g.cw) return;
      const s = screens.screens[k];
      if (still()) s.lens = s.lensT; else screens.step(k, dt);
      if (k === focus && !paused) screens.idle(t, dt, still());
      screens.paint(k, e, t);
      const want = paused || still() ? 0
        : (k === focus && screens.powering(k, t)) || screens.busy(k, t) || s.lensT ? DISPLAY
          : k === focus ? IDLE_FPS : 0;
      if (sl.cv && sl.cv.fps !== want) sl.cv.fps = want;
    }
    const wake = (k) => { const cv = slots[k]?.cv; if (!cv) return; if (still() || paused) cv.invalidate(); else cv.fps = DISPLAY; };

    function commit(i, { instant = false } = {}) {
      if (i === focus && screens.focus === i) return;
      // only the card being left and the one arriving change
      const was = focus;
      for (const [k, on] of [[was, false], [i, true]]) {
        const c = cards[k];
        if (!c) continue;
        c.li.classList.toggle('is-on', on);
        c.btn.tabIndex = on ? 0 : -1;
        c.btn.setAttribute('aria-expanded', String(open && on));
        segs[k].classList.toggle('is-on', on);
      }
      focus = i; remembered = i;
      nameSlot.set(CARDS[i].title);
      count.set(i + 1);
      screens.setFocus(i, Math.max(now(), powerAt), { instant: instant || still() });
      // the screen under the pointer may have just switched on or off: its glow changes with it
      if (hover >= 0) screens.point(hover, screens.screens[hover].lp?.c, screens.screens[hover].lp?.r);
      if (started && was !== i) springs.hop(cards[i].box, { up: 7 });
      if (open && manualFor !== i) swapManual(i);
      wake(was); wake(i);
    }

    function goTo(i, { keepFocus = false } = {}) {
      const want = Math.max(0, Math.min(CARDS.length - 1, i));
      if (want !== i && !still()) { rail.bonk(Math.sign(i - want)); springs.shake(cards[focus].box, Math.sign(i - want)); wakeRail(); sfx.play('thud', { gain: 0.5 }); return; }
      i = want;
      if (still()) { rail.jump(i); commit(i, { instant: true }); place(); }
      else { rail.goTo(i); wakeRail(); }
      if (keepFocus) cards[i].btn.focus({ preventScroll: true });
    }

    function step(k) {
      const from = rail.mode === 'settle' ? rail.target : focus;
      goTo(from + k, { keepFocus: cards.some((c) => c.btn === document.activeElement) });
    }

    // ── the manual, under the shelf ──
    function openManual(i) {
      open = true; manualFor = i;
      const tok = ++manualTok;
      manual.replaceChildren(h('div', { class: 'w-man panel swap-in' }, manualBody(CARDS[i], i, { onClose: () => closeManual(true) })));
      manual.hidden = false;
      manual.setAttribute('aria-label', `Manual: ${CARDS[i].title}`);
      cards.forEach((c, k) => c.btn.setAttribute('aria-expanded', String(k === i)));
      openBtn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => {
        if (tok !== manualTok || !open) return;
        const r = manual.getBoundingClientRect();
        const over = r.bottom - window.innerHeight + 32;
        if (over > 0) window.scrollBy({ top: Math.min(over, Math.max(0, r.top - 72)), behavior: still() ? 'auto' : 'smooth' });
      });
    }
    function swapManual(i) {
      const box = manual.firstElementChild;
      if (!box) return;
      manualFor = i;
      const tok = ++manualTok;
      box.firstElementChild?.classList.add('swap-out');
      manual.setAttribute('aria-label', `Manual: ${CARDS[i].title}`);
      setTimeout(() => {
        if (tok !== manualTok || !open) return;
        const had = box.contains(document.activeElement);
        const body = manualBody(CARDS[i], i, { onClose: () => closeManual(true) });
        body.classList.add('swap-in');
        box.replaceChildren(body);
        // reading the manual with the keyboard: stay in it as it turns to the next build
        if (had) body.querySelector('.w-man-x')?.focus({ preventScroll: true });
      }, still() ? 0 : 120);
    }
    function closeManual(restore) {
      if (!open) return;
      open = false; manualFor = -1; manualTok++;
      const had = manual.contains(document.activeElement);
      manual.hidden = true;
      manual.replaceChildren();
      cards.forEach((c) => c.btn.setAttribute('aria-expanded', 'false'));
      openBtn.setAttribute('aria-expanded', 'false');
      if (restore || had) cards[focus].btn.focus({ preventScroll: true });
    }
    const toggleManual = (i = focus) => (open && i === focus ? closeManual(false) : openManual(i));

    // ── pointer: a screen notices you, drag moves the shelf, a click pokes ──
    const boxAt = (ev) => {
      const b = ev.target.closest?.('.w-scrbox');
      return b && railEl.contains(b) ? Number(b.dataset.k) : -1;
    };
    function setHover(k, ev) {
      if (k !== hover && hover >= 0) {
        screens.point(hover, null);
        springs.lean(slots[hover].box, 0, 0);
        wake(hover);
      }
      hover = k;
      if (k < 0 || !g) return;
      const sl = slots[k];
      const { c, r, rect } = cellIn(sl.box, g, ev.clientX, ev.clientY);
      screens.point(k, c, r);
      // lean toward the pointer, a few px at most
      const nx = Math.max(-1, Math.min(1, (ev.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)));
      const ny = Math.max(-1, Math.min(1, (ev.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)));
      springs.lean(sl.box, nx * 6, ny * 4);
      if (still()) screens.touch(k);
      wake(k);
    }

    L.on(railEl, 'pointerdown', (ev) => {
      if (ev.button !== 0 || press || paused) return;
      const k = boxAt(ev);
      press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false, k };
      if (k >= 0) springs.press(slots[k].box);
    });
    L.on(railEl, 'pointermove', (ev) => {
      if (paused) return;
      // the button came up somewhere we did not hear it (off the rail, outside the window)
      if (press && ev.pointerId === press.id && ev.pointerType === 'mouse' && !(ev.buttons & 1)) { endPress(ev, false); return; }
      if (press && ev.pointerId === press.id) {
        const dx = ev.clientX - press.x, dy = ev.clientY - press.y;
        if (!press.moved) {
          if (Math.abs(dx) < 5 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 10) { if (press.k >= 0) springs.release(slots[press.k].box, { wobble: 0, pop: 0 }); press = null; } return; }
          press.moved = true;
          if (press.k >= 0) springs.release(slots[press.k].box, { wobble: 0.4, pop: 0.4 });
          try { railEl.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ }
          railEl.classList.add('dragging');
          rail.grab(press.x, now());
          setHover(-1);
          wakeRail();
        }
        rail.drag(ev.clientX, now());
        if (still()) place();
        return;
      }
      if (ev.pointerType === 'mouse') setHover(boxAt(ev), ev);
    });
    L.on(railEl, 'pointerleave', () => { if (!press) setHover(-1); });
    const endPress = (ev, ok) => {
      if (!press || ev.pointerId !== press.id) return;
      if (press.moved) {
        railEl.classList.remove('dragging');
        rail.release(now());
        if (still()) { rail.jump(rail.target); commit(rail.target, { instant: true }); place(); }
        dragEnded = true;
        setTimeout(() => { dragEnded = false; }, 0);
        wakeRail();
      } else if (press.k >= 0) springs.release(slots[press.k].box, ok ? {} : { wobble: 0, pop: 0 });
      press = null;
    };
    L.on(railEl, 'pointerup', (ev) => endPress(ev, true));
    L.on(railEl, 'pointercancel', (ev) => endPress(ev, false));
    // let go off the rail: the rail's own handler has run first if it was on it
    L.on(window, 'pointerup', (ev) => endPress(ev, false));
    L.on(window, 'pointercancel', (ev) => endPress(ev, false));
    // a drag that ends over a card is not a click on it
    L.on(railEl, 'click', (ev) => { if (dragEnded) { ev.preventDefault(); ev.stopPropagation(); } }, true);
    // pressing on a card should not move focus to it before we know it is a click
    L.on(strip, 'mousedown', (ev) => { if (ev.target.closest('.w-hit')) ev.preventDefault(); });

    // a screen: poke it. The lit one (and the cabinet) open the arcade; a dark one comes into focus
    L.on(strip, 'click', (ev) => {
      const k = boxAt(ev);
      if (k < 0 || paused) return;
      const sl = slots[k];
      poke(k, sl.box, g, ev.clientX, ev.clientY);
      if (sl.blank || k === focus) playSoon({ x: ev.clientX, y: ev.clientY });
      else goTo(k);
    });
    cards.forEach(({ btn, title }, i) => {
      L.on(btn, 'click', () => {
        kick(title, { s: 1.06, y: -3 });
        if (i !== focus) { goTo(i); openManual(i); } else toggleManual(i);
        btn.focus({ preventScroll: true });
      });
      // Tab, or a screen reader landing on a card, brings it into focus
      L.on(btn, 'focus', () => { if (i !== focus && !press) goTo(i); });
    });

    L.on(railEl, 'wheel', (ev) => {
      if (ev.ctrlKey || !g || paused) return; // pinch zoom
      const k = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? window.innerHeight : 1;
      const dx = ev.deltaX * k, dy = ev.deltaY * k;
      const horiz = Math.abs(dx) > Math.abs(dy);
      const d = horiz ? dx : dy;
      if (!d) return;
      const t = now();
      const inGesture = wheelAt >= 0 && t - wheelAt < 0.2;
      if (!horiz && !inGesture) {
        // a vertical wheel turns the shelf only while its screens are fully in view,
        // and hands the page back at either end
        const r = railEl.getBoundingClientRect();
        const inView = r.top >= 40 && r.top + g.R * g.cellH <= window.innerHeight;
        const atStart = d < 0 && focus === 0 && rail.pos <= rail.lo + 2;
        const atEnd = d > 0 && focus === CARDS.length - 1 && rail.pos >= rail.hi - 2;
        if (!inView || atStart || atEnd) return;
      }
      ev.preventDefault();
      const fresh = !inGesture;
      wheelAt = t;
      if (still()) { if (fresh) step(Math.sign(d)); return; }
      rail.wheel(d, t);
      wakeRail();
    }, { passive: false });

    // the ruler under the shelf: click a segment, or drag along it to scrub
    const scrubTo = (x) => {
      const r = ruler.getBoundingClientRect();
      return Math.max(rail.lo, Math.min(rail.hi, ((x - r.left) / r.width) * g.total - g.W / 3));
    };
    L.on(ruler, 'pointerdown', (ev) => {
      if (ev.button !== 0 || !g || paused) return;
      scrub = { id: ev.pointerId, moved: false, x: ev.clientX };
      try { ruler.setPointerCapture(ev.pointerId); } catch { /* */ }
    });
    L.on(ruler, 'pointermove', (ev) => {
      if (!scrub || ev.pointerId !== scrub.id) return;
      if (!scrub.moved && Math.abs(ev.clientX - scrub.x) < 4) return;
      scrub.moved = true;
      rail.mode = 'drag'; rail.vel = 0;
      rail.pos = scrubTo(ev.clientX);
      if (still()) place(); else wakeRail();
    });
    const endScrub = (ev) => {
      if (!scrub || ev.pointerId !== scrub.id) return;
      const seg = !scrub.moved && document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.w-seg');
      const i = seg ? Number(seg.dataset.i) : rail.nearest(rail.pos);
      scrub = null;
      rail.mode = 'idle';
      goTo(i);
    };
    L.on(ruler, 'pointerup', endScrub);
    L.on(ruler, 'pointercancel', endScrub);
    L.on(openBtn, 'click', () => toggleManual(focus));
    L.on(chip, 'click', () => { const r = chip.getBoundingClientRect(); onPlay?.({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); });

    // keys: left and right along the shelf, enter for the manual, escape to close it
    L.on(document, 'keydown', (ev) => {
      if (paused || ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const tg = ev.target;
      if (tg.closest?.('input, textarea, select, [contenteditable]')) return;
      if (document.querySelector('[data-cmdk]')?.hidden === false || document.querySelector('[data-sheet]')?.hidden === false) return;
      if (ev.key === 'Escape') { if (open) { ev.preventDefault(); closeManual(true); } return; }
      const inRoom = view.contains(tg) || tg === document.body || tg === document.documentElement || tg.id === 'room';
      if (!inRoom || tg.closest?.('#timeline')) return;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); step(ev.key === 'ArrowRight' ? 1 : -1); }
      else if ((ev.key === 'Home' || ev.key === 'End') && tg.closest?.('.w-hit')) { ev.preventDefault(); goTo(ev.key === 'Home' ? 0 : CARDS.length - 1, { keepFocus: true }); }
      else if (ev.key === 'Enter' && !tg.closest?.('a, button')) { ev.preventDefault(); toggleManual(focus); }
    });
    // a click anywhere else closes the manual
    L.on(document, 'click', (ev) => {
      if (!open) return;
      const tg = ev.target;
      if (!tg.isConnected || manual.contains(tg) || railEl.contains(tg) || foot.contains(tg)) return;
      closeManual(false);
    });
    L.on(window, 'resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { viewW = view.clientWidth || window.innerWidth; relayout(); }); });

    relayout();
    cards[focus].li.classList.add('is-on');
    segs[focus].classList.add('is-on');
    // the canvases start after the room has been laid out once and its title has landed
    const unwait = afterCarry(() => {
      const w = view.clientWidth;
      if (w && w !== viewW) { viewW = w; relayout(); }
      started = true;
      lastDev = NaN; place(true);
      makeCv(focus);
      // switch it on: a picture kept from an earlier visit shows at once, a new one when it is built
      if (screens.focus !== focus) screens.setFocus(focus, Math.max(now(), powerAt), { instant: still() });
      wake(focus);
      schedule();
    });

    return {
      order: () => slots.map((s, k) => k).sort((a, b) => Math.abs(a - focus) - Math.abs(b - focus)),
      needsCanvas(k) { return started && !!slots[k] && !slots[k].cv; },
      makeCv,
      built(i) {
        if (i === focus && screens.focus !== i) screens.setFocus(i, Math.max(now(), powerAt), { instant: still() });
        if (i === focus) wake(i); else slots[i]?.cv?.invalidate();
      },
      redraw() { slots.forEach((s) => s.cv?.invalidate()); },
      pause(on) {
        if (on) { setHover(-1); press = null; drive.pause(); }
        slots.forEach((s, k) => { if (on) { if (s.cv) s.cv.fps = 0; } else wake(k); });
      },
      destroy() {
        L.clear();
        manualTok++; // a manual swap still waiting on its timer does nothing now
        unwait(); cancelAnimationFrame(resizeRaf);
        drive.remove();
        slots.forEach((s) => { s.cv?.destroy(); s.cv = null; springs.reset(s.box); });
        railEl.remove(); foot.remove(); manual.remove();
      },
    };
  }

  // ════════════════════════ phones: a stack of screens ════════════════════════
  function phone() {
    const L = bag();
    const chip = playChip();
    const kicker = h('div', { class: 'w-kick' }, h('p', { class: 'kicker' }, h('b', { text: 'II' }), ' · seven builds'), chip);
    head.append(kicker);
    const list = h('div', { class: 'w-list' });
    const cards = CARDS.map((card, i) => {
      const id = `w-man-${card.id}`;
      const box = h('div', { class: 'w-scrbox', 'aria-hidden': 'true', dataset: { k: String(i) } }, h('span', { class: 'w-scr' }), h('span', { class: 'w-tip', text: 'tap to play' }));
      const tog = h('button', { class: 'w-tog', type: 'button', 'aria-expanded': 'false', 'aria-controls': id }, 'manual', h('i', { 'aria-hidden': 'true' }));
      const man = h('div', { class: 'w-pman', id, hidden: true }, h('div', { class: 'w-man panel' }, manualBody(card, i)));
      const el = h('article', { class: 'w-pcard', 'aria-label': `${i + 1} of ${CARDS.length}: ${card.title}` },
        h('p', { class: 'w-plab' }, h('span', { class: 'w-num', 'aria-hidden': 'true', text: pad2(i + 1) }), h('span', { class: 'w-pm', text: metaOf(card) })),
        h('h2', { class: 'w-pt', text: card.title }),
        box,
        h('div', { class: 'w-pfoot' }, tog, card.href ? h('a', { class: 'w-plink', href: card.href, target: '_blank', rel: 'noopener' }, card.link, h('span', { 'aria-hidden': 'true', text: ' ↗' })) : null),
        man);
      return { el, box, tog, man, card, cv: null };
    });
    list.append(...cards.map((c) => c.el));
    stage.append(list);

    let resizeRaf = 0, g = null, scrollRaf = 0, scrollTimer = 0, hostW = 0, started = false, press = null;
    const powerAt = now() + 0.22;

    function geom() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.round(7 * dpr), ch = Math.round(11 * dpr);
      const cellW = cw / dpr, cellH = ch / dpr;
      const C = Math.max(24, Math.floor((hostW || window.innerWidth - 36) / cellW));
      const R = Math.max(12, Math.round((C * cellW * 10) / 16 / cellH));
      return { dpr, cw, ch, cellW, cellH, C, R };
    }
    function size() {
      g = geom();
      grid(list, g);
      screens.layout(cards.map(() => ({ C: g.C, R: g.R })), g.ch / g.cw);
      cards.forEach(({ box }) => { box.style.width = `${g.C * g.cellW}px`; box.style.height = `${g.R * g.cellH}px`; });
      schedule();
    }

    function makeCv(k) {
      const c = cards[k];
      if (!c || c.cv || !g) return false;
      c.cv = ctx.cells(c.box, { cellW: 7, cellH: 11, fps: 0, draw: (e, t, dt) => drawCard(k, e, t, dt) });
      c.cv.canvas.classList.add('w-canvas');
      return true;
    }
    function drawCard(k, e, t, dt) {
      const c = cards[k];
      if (!g || e.cw !== g.cw) return;
      if (still()) screens.screens[k].lens = screens.screens[k].lensT; else screens.step(k, dt);
      if (k === focus && !paused) screens.idle(t, dt, still());
      screens.paint(k, e, t);
      const want = paused || still() ? 0 : (k === focus && screens.powering(k, t)) || screens.busy(k, t) ? DISPLAY : k === focus ? IDLE_FPS : 0;
      if (c.cv && c.cv.fps !== want) c.cv.fps = want;
    }
    const wake = (k) => { const cv = cards[k]?.cv; if (!cv) return; if (still() || paused) cv.invalidate(); else cv.fps = DISPLAY; };

    function commit(i) {
      if (i === focus && screens.focus === i) return;
      const was = focus;
      focus = i; remembered = i;
      cards.forEach((c, k) => c.el.classList.toggle('is-on', k === i));
      screens.setFocus(i, Math.max(now(), powerAt), { instant: still() });
      wake(was); wake(i);
    }

    function toggle(i) {
      const c = cards[i];
      const opening = c.man.hidden;
      c.man.hidden = !opening;
      c.tog.setAttribute('aria-expanded', String(opening));
      c.el.classList.toggle('is-open', opening);
      if (opening && !still()) c.man.firstElementChild.animate([{ opacity: 0, transform: 'translateY(4px) scale(.985)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3,1.3,.5,1)' });
      if (i !== focus) commit(i);
    }
    cards.forEach((c, i) => L.on(c.tog, 'click', () => toggle(i)));
    L.on(document, 'keydown', (ev) => {
      if (ev.key !== 'Escape' || paused) return;
      const c = cards.find((x) => !x.man.hidden && x.el.contains(document.activeElement));
      if (c) { ev.preventDefault(); toggle(cards.indexOf(c)); c.tog.focus({ preventScroll: true }); }
    });

    // a screen: press squishes it, a tap pokes it and opens the arcade
    const boxAt = (ev) => { const b = ev.target.closest?.('.w-scrbox'); return b && list.contains(b) ? Number(b.dataset.k) : -1; };
    L.on(list, 'pointerdown', (ev) => {
      if (paused || (ev.button && ev.pointerType === 'mouse')) return;
      const k = boxAt(ev);
      if (k < 0) return;
      press = { k, id: ev.pointerId };
      springs.press(cards[k].box, 0.955);
    });
    const endPress = (ev, ok) => {
      if (!press || ev.pointerId !== press.id) return;
      springs.release(cards[press.k].box, ok ? {} : { wobble: 0, pop: 0 });
      press = null;
    };
    L.on(list, 'pointerup', (ev) => endPress(ev, true));
    L.on(list, 'pointercancel', (ev) => endPress(ev, false));
    L.on(list, 'click', (ev) => {
      const k = boxAt(ev);
      if (k < 0 || paused) return;
      poke(k, cards[k].box, g, ev.clientX, ev.clientY);
      wake(k);
      playSoon({ x: ev.clientX, y: ev.clientY });
    });
    L.on(chip, 'click', () => { const r = chip.getBoundingClientRect(); onPlay?.({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); });

    /* the screen nearest the upper part of the viewport is the one in focus, once scrolling rests */
    const pick = () => {
      scrollRaf = 0;
      if (paused) return;
      const y = window.innerHeight * 0.4;
      let best = focus, bd = Infinity;
      cards.forEach(({ box }, i) => { const r = box.getBoundingClientRect(); const d = Math.abs(r.top + r.height / 2 - y); if (d < bd) { bd = d; best = i; } });
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => commit(best), 120);
    };
    L.on(window, 'scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(pick); }, { passive: true });
    L.on(window, 'resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { hostW = list.clientWidth - 2 * parseFloat(getComputedStyle(list).paddingLeft || 0); size(); cards.forEach((c) => c.cv?.invalidate()); }); });

    size();
    const unwait = afterCarry(() => {
      const w = list.clientWidth - 2 * parseFloat(getComputedStyle(list).paddingLeft || 0);
      if (w && w !== hostW) { hostW = w; size(); }
      started = true;
      makeCv(focus);
      commit(focus);
      pick();
      wake(focus);
      schedule();
    });

    return {
      order: () => cards.map((c, k) => k).sort((a, b) => Math.abs(a - focus) - Math.abs(b - focus)),
      needsCanvas(k) { return started && !!cards[k] && !cards[k].cv; },
      makeCv,
      built(i) {
        if (i === focus && screens.focus !== i) commit(i);
        if (i === focus) wake(i); else cards[i]?.cv?.invalidate();
      },
      redraw() { cards.forEach((c) => c.cv?.invalidate()); },
      pause(on) {
        press = null;
        cards.forEach((c, k) => { if (on) { if (c.cv) c.cv.fps = 0; } else wake(k); });
      },
      destroy() {
        L.clear();
        unwait(); cancelAnimationFrame(scrollRaf); cancelAnimationFrame(resizeRaf); clearTimeout(scrollTimer);
        cards.forEach((c) => { c.cv?.destroy(); c.cv = null; springs.reset(c.box); });
        list.remove(); kicker.remove();
      },
    };
  }

  // ── one layout at a time; crossing the phone breakpoint swaps them ──
  const mq = window.matchMedia('(max-width: 760px)');
  const start = () => {
    layout?.destroy();
    screens.setSmall(mq.matches);
    screens.setFocus(-1, 0);
    nameSlot.reset(mq.matches ? 'work' : CARDS[focus].title);
    layout = mq.matches ? phone() : desk();
    schedule();
  };
  room.on(mq, 'change', () => { screens.screens.forEach((s) => { s.ready = false; }); start(); });
  start();

  return {
    /* the arcade is over the shelf: everything holds still under it */
    pause(on) {
      if (paused === on) return;
      paused = on;
      layout?.pause(on);
      if (!on) schedule();
    },
    destroy() {
      unidle(pumpId); pumpId = 0;
      clearTimeout(playT);
      screens.stop();
      layout?.destroy(); layout = null;
      springs.destroy();
      nameSlot.settle();
      room.clear();
    },
  };
}
