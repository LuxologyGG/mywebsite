/*
 * work: the shelf. Seven things I have built, Homa first, each one a small
 * screen made of character cells on a rail you can drag, scroll or step with
 * the arrow keys. The screen nearest the left third is the one in focus: it
 * powers on (a line opens, the rows come up once) and its name is pinned huge
 * at the top left, inverting wherever a lit screen passes under its letters.
 * The rest stand by in grey. Click a screen for its manual.
 *
 * All seven screens are drawn on one CellCanvas that spans the rail. It sits
 * still while the DOM strip of labels slides; the canvas only shifts by the
 * part of a cell the rail has moved, and redraws its cells one column over,
 * so the pictures travel with their labels to the device pixel.
 *
 * Phones get their own shelf: a vertical stack of 16:10 screens that snap,
 * each with its own name, the manual opening in place under it.
 */

import { h, reduced } from '../core/util.js';
import { colors } from '../theme/palettes.js';
import { plate, nextRoom } from './shared.js';
import { CARDS, metaOf, pad2, cardIndex } from './work/data.js';
import { createScreens, IDLE_FPS, prewarm } from './work/screens.js';
import { Rail } from './work/rail.js';
import { slot, counter } from './work/type.js';

const DISPLAY = 120; // CellCanvas: draw every display frame
let remembered = 0; // the card in focus when you left, for when you come back

const now = () => performance.now() / 1000;
const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 180 }) : setTimeout(fn, 24));
const unidle = (id) => (window.cancelIdleCallback ? cancelIdleCallback(id) : clearTimeout(id));

/* Start the canvas a few frames in: the carry overlay judges itself by its first three frames (and
 * skips the flight if they come in slow), so a canvas starting under it must not be what makes
 * them late. Without a flight, the second frame: the first one lays out and paints the new room,
 * and the canvas should not land in the same task. */
function afterCarry(fn) {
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

/* QA only: a test that sets window.__workPerf = { frames: [] } before load gets every canvas frame
 * timed, split into this room's own drawing and the engine's render. Inert otherwise. */
function probe(draw) {
  const P = window.__workPerf;
  if (!P) return { draw, attach() {} };
  return {
    draw: (e, t, dt) => { const t0 = performance.now(); draw(e, t, dt); P.frames.push({ d: performance.now() - t0, r: 0 }); if (P.frames.length > 6000) P.frames.shift(); },
    attach(cv) {
      P.cv = cv;
      const r = cv.e.render.bind(cv.e);
      cv.e.render = () => { const t0 = performance.now(); r(); const f = P.frames[P.frames.length - 1]; if (f) f.r = performance.now() - t0; };
    },
  };
}

/* the canvas grid, for the CSS panels under it: cell size and gutter in CSS px, exactly as the
 * engine draws them (whole device pixels; the gutter is three quarters of one, at least one) */
function grid(el, g) {
  el.style.setProperty('--cw', `${g.cellW}px`);
  el.style.setProperty('--ch', `${g.cellH}px`);
  el.style.setProperty('--gap', `${Math.max(1, Math.round(g.dpr * 0.75)) / g.dpr}px`);
}

/* listeners that leave together */
function bag() {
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

export default {
  id: 'work', path: '/work', label: 'work', numeral: 'II',
  title: 'Work · Camron Farjami',
  // ⌘K finds every build by name or stack and opens the shelf on it
  commands: (go) => CARDS.map((c) => ({ group: 'Work', label: c.title, hint: metaOf(c), icon: 'II', keys: `${c.tags.join(' ')} ${c.motif || 'homa'}`, run: () => go(`/work?b=${c.id}`, { force: true }) })),

  mount(view, ctx) {
    // the room's width without asking the page to lay itself out mid-click; the first frame checks
    // it against the real one (a classic scrollbar takes a few pixels)
    let viewW = window.innerWidth;
    const room = bag();
    const asked = cardIndex(new URLSearchParams(location.search).get('b') || '');
    let focus = asked >= 0 ? asked : remembered;
    const still = () => reduced();

    // ── a heading for the outline, the pinned name, the stage everything sits on ──
    const heading = h('h1', { class: 'sr-only', 'data-focus': '', tabindex: '-1' }, 'Work');
    const name = plate(CARDS[focus].title, { tag: 'div', className: 'w-name' });
    name.removeAttribute('data-focus'); name.removeAttribute('tabindex');
    name.setAttribute('aria-hidden', 'true');
    const nameSlot = slot(name, CARDS[focus].title);
    const kick = h('p', { class: 'kicker w-kick' }, h('span', {}, h('b', { text: 'II' }), ' · seven builds'), h('span', { text: 'tap a screen' }));
    const head = h('div', { class: 'w-head' }, name, kick);
    const stage = h('div', { class: 'w-stage' }, head);
    view.append(heading, stage);

    const setDif = () => stage.style.setProperty('--w-dif', difference());
    setDif();

    const screens = createScreens(CARDS, { blank: true });
    let layout = null; // the desktop or the phone controller
    let pumpId = 0;

    /* build screen pictures one per idle slice, the focused one first */
    const pump = () => {
      pumpId = 0;
      const i = screens.pending(focus);
      if (i < 0) return;
      screens.build(i);
      layout?.built(i);
      pumpId = idle(pump);
    };
    const schedule = () => { if (!pumpId) pumpId = idle(pump); };

    room.on(window, 'themechange', (ev) => {
      setDif();
      screens.retheme(ev.detail);
      schedule();
      layout?.redraw();
    });

    // ════════════════════════ desktop: the rail ════════════════════════
    function desk() {
      const L = bag();
      const rail = new Rail();
      const railEl = h('div', { class: 'w-rail', role: 'region', 'aria-roledescription': 'carousel', 'aria-label': 'Seven builds, one screen each. Left and right arrows move along the shelf.' });
      const host = h('div', { class: 'w-cells' });
      const strip = h('ol', { class: 'w-strip' });
      const cards = CARDS.map((card, i) => {
        const btn = h('button', { class: 'w-hit', type: 'button', tabindex: i === focus ? '0' : '-1', 'aria-expanded': 'false', 'aria-controls': 'w-manual' },
          h('span', { class: 'w-scr', 'aria-hidden': 'true' }),
          h('span', { class: 'w-lab' },
            h('span', { class: 'w-num', 'aria-hidden': 'true', text: pad2(i + 1) }),
            h('span', { class: 'w-t', text: card.title }),
            h('span', { class: 'w-m' }, h('span', { text: metaOf(card) }), h('span', { class: 'w-go', 'aria-hidden': 'true', text: 'manual ↓' }))));
        const li = h('li', { class: 'w-card', 'aria-roledescription': 'slide', 'aria-label': `${i + 1} of ${CARDS.length}` }, btn);
        return { li, btn, card };
      });
      strip.append(...cards.map((c) => c.li));
      railEl.append(host, strip);

      const countEl = h('span', { class: 'w-count', 'aria-hidden': 'true' });
      const count = counter(countEl, CARDS.length, focus + 1);
      const win = h('i', { class: 'w-win' });
      const segs = CARDS.map((c, i) => h('span', { class: 'w-seg', dataset: { i } }, h('i')));
      const ruler = h('div', { class: 'w-ruler', 'aria-hidden': 'true' }, ...segs, win);
      const openBtn = h('button', { class: 'w-open', type: 'button', 'aria-controls': 'w-manual', 'aria-expanded': 'false' }, 'manual', h('span', { class: 'kbd', 'aria-hidden': 'true', text: '↵' }));
      const hint = h('p', { class: 'w-hint', 'aria-hidden': 'true' }, 'drag, scroll or ', h('span', { class: 'kbd', text: '←' }), ' ', h('span', { class: 'kbd', text: '→' }));
      const foot = h('div', { class: 'w-foot' }, countEl, ruler, hint, openBtn);
      stage.append(railEl, foot);

      const manual = h('section', { class: 'w-manual', id: 'w-manual', 'aria-label': 'Manual', hidden: true });
      stage.after(manual);

      let g = null, cv = null, colOff = 0, lastDev = NaN, cand = -1, candAt = 0, open = false, manualFor = -1, manualTok = 0, rulerW = 1, winW = -1;
      let hover = null, press = null, dragEnded = false, wheelAt = -1, resizeRaf = 0, scrub = null;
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
        const boxes = CARDS.map((card) => { const n = card.wide ? 2 * C + G : C; const b = { col, row: 0, C: n, R }; col += n + G; return b; });
        const total = (col - G) * cellW;
        const gutter = Math.min(44, Math.max(16, W * 0.032));
        // a card rests with its centre on the left third (never closer to the edge than the gutter)
        const snaps = boxes.map((b) => b.col * cellW - Math.max(gutter, W / 3 - (b.C * cellW) / 2));
        // and after the last one, the empty slot for whatever comes next
        boxes.push({ col, row: 0, C, R });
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
        host.style.width = `${g.W + 2 * g.cellW}px`;
        host.style.height = `${scrH}px`;
        cards.forEach(({ li }, i) => { const b = g.boxes[i]; li.style.left = `${b.col * g.cellW}px`; li.style.width = `${b.C * g.cellW}px`; });
        segs.forEach((s, i) => { s.style.flexGrow = String(g.boxes[i].C + (i < segs.length - 1 ? 4 : 0)); });
        rulerW = 0; winW = -1; // measured on the first frame, when the page is laid out anyway
        lastDev = NaN;
        place();
        schedule();
        cv?.invalidate();
      }

      /* the strip slides by whole device pixels; the canvas by the leftover part of a cell */
      function place(inFrame = false) {
        if (!g) return;
        const dev = Math.round(rail.pos * g.dpr);
        if (inFrame && !rulerW) { rulerW = ruler.clientWidth; lastDev = NaN; }
        if (dev === lastDev) return;
        lastDev = dev;
        colOff = Math.floor(dev / g.cw);
        const frac = dev - colOff * g.cw;
        strip.style.transform = `translate3d(${-dev / g.dpr}px,0,0)`;
        if (cv) cv.canvas.style.transform = `translate3d(${-frac / g.dpr}px,0,0)`;
        // the ruler's window: the part of the shelf on screen right now
        if (!rulerW) return;
        const a = Math.max(0, Math.min(g.total, rail.pos)), b = Math.max(a, Math.min(g.total, rail.pos + g.W));
        const k = rulerW / g.total, w = Math.round(Math.max(10, (b - a) * k));
        if (w !== winW) { winW = w; win.style.width = `${w}px`; }
        win.style.transform = `translate3d(${Math.min(rulerW - w, a * k)}px,0,0)`;
      }

      function wake() { if (!cv) return; cv.fps = still() ? 0 : DISPLAY; cv.invalidate(); }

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
        setHover(hover);
        if (open && manualFor !== i) swapManual(i);
        wake();
      }

      function goTo(i, { keepFocus = false } = {}) {
        i = Math.max(0, Math.min(CARDS.length - 1, i));
        if (still()) { rail.jump(i); commit(i, { instant: true }); place(); cv?.invalidate(); }
        else { rail.goTo(i); wake(); }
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

      // ── pointer: hover lights a screen, drag moves the shelf, a click opens a manual ──
      function hitTest(x, y) {
        if (!g) return null;
        const r = railEl.getBoundingClientRect();
        const cx = x - r.left + rail.pos, cy = y - r.top;
        for (let i = 0; i < g.boxes.length; i++) {
          const b = g.boxes[i], x0 = b.col * g.cellW;
          if (cx >= x0 && cx < x0 + b.C * g.cellW) return { i, c: Math.floor((cx - x0) / g.cellW), r: Math.floor(cy / g.cellH), inScr: cy >= 0 && cy < b.R * g.cellH };
        }
        return null;
      }
      function setHover(hit) {
        hover = hit;
        let changed = false;
        screens.screens.forEach((s, k) => {
          const ptr = hit && hit.i === k && hit.inScr && k === focus ? { c: hit.c, r: hit.r } : null;
          const peek = !!(hit && hit.i === k && k !== focus);
          if (peek !== s.peek) { s.peek = peek; changed = true; }
          if (!!ptr !== !!s.ptr || (ptr && (ptr.c !== s.ptr.c || ptr.r !== s.ptr.r))) {
            s.ptr = ptr;
            if (still()) { screens.touch(k); changed = true; }
          }
        });
        if (changed) cv?.invalidate();
      }

      L.on(railEl, 'pointerdown', (ev) => {
        if (ev.button !== 0 || press) return;
        press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: false };
      });
      L.on(railEl, 'pointermove', (ev) => {
        if (press && ev.pointerId === press.id) {
          const dx = ev.clientX - press.x, dy = ev.clientY - press.y;
          if (!press.moved) {
            if (Math.abs(dx) < 5 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 10) press = null; return; }
            press.moved = true;
            try { railEl.setPointerCapture(ev.pointerId); } catch { /* the pointer is gone */ }
            railEl.classList.add('dragging');
            rail.grab(press.x, now());
            setHover(null);
            wake();
          }
          rail.drag(ev.clientX, now());
          if (still()) { place(); cv?.invalidate(); }
          return;
        }
        if (ev.pointerType === 'mouse') setHover(hitTest(ev.clientX, ev.clientY));
      });
      L.on(railEl, 'pointerleave', () => { if (!press) setHover(null); });
      const endPress = (ev) => {
        if (!press || ev.pointerId !== press.id) return;
        if (press.moved) {
          railEl.classList.remove('dragging');
          rail.release(now());
          if (still()) { rail.jump(rail.target); commit(rail.target, { instant: true }); place(); }
          dragEnded = true;
          setTimeout(() => { dragEnded = false; }, 0);
          wake();
        }
        press = null;
      };
      L.on(railEl, 'pointerup', endPress);
      L.on(railEl, 'pointercancel', endPress);
      // a drag that ends over a card is not a click on it
      L.on(railEl, 'click', (ev) => { if (dragEnded) { ev.preventDefault(); ev.stopPropagation(); } }, true);
      // pressing on a card should not move focus to it before we know it is a click
      L.on(strip, 'mousedown', (ev) => { if (ev.target.closest('.w-hit')) ev.preventDefault(); });
      cards.forEach(({ btn }, i) => {
        L.on(btn, 'click', () => {
          if (i !== focus) { goTo(i); openManual(i); } else toggleManual(i);
          btn.focus({ preventScroll: true });
        });
        // Tab, or a screen reader landing on a card, brings it into focus
        L.on(btn, 'focus', () => { if (i !== focus && !press) goTo(i); });
      });

      L.on(railEl, 'wheel', (ev) => {
        if (ev.ctrlKey || !g) return; // pinch zoom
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
        wake();
      }, { passive: false });

      // the ruler under the shelf: click a segment, or drag along it to scrub
      const scrubTo = (x) => {
        const r = ruler.getBoundingClientRect();
        return Math.max(rail.lo, Math.min(rail.hi, ((x - r.left) / r.width) * g.total - g.W / 3));
      };
      L.on(ruler, 'pointerdown', (ev) => {
        if (ev.button !== 0 || !g) return;
        scrub = { id: ev.pointerId, moved: false, x: ev.clientX };
        try { ruler.setPointerCapture(ev.pointerId); } catch { /* */ }
      });
      L.on(ruler, 'pointermove', (ev) => {
        if (!scrub || ev.pointerId !== scrub.id) return;
        if (!scrub.moved && Math.abs(ev.clientX - scrub.x) < 4) return;
        scrub.moved = true;
        rail.mode = 'drag'; rail.vel = 0;
        rail.pos = scrubTo(ev.clientX);
        if (still()) { place(); cv?.invalidate(); } else wake();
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

      // keys: left and right along the shelf, enter for the manual, escape to close it
      L.on(document, 'keydown', (ev) => {
        if (ev.defaultPrevented || ev.metaKey || ev.ctrlKey || ev.altKey) return;
        const tg = ev.target;
        if (tg.closest?.('input, textarea, select, [contenteditable]')) return;
        if (document.querySelector('[data-cmdk]')?.hidden === false || document.querySelector('[data-sheet]')?.hidden === false) return;
        if (ev.key === 'Escape') { if (open) { ev.preventDefault(); closeManual(true); } return; }
        const inRoom = view.contains(tg) || tg === document.body || tg === document.documentElement || tg.id === 'room';
        if (!inRoom) return;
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

      // ── drawing: physics, focus, then every visible screen copied into the cells ──
      function draw(e, t, dt) {
        if (!g || e.cw !== g.cw) return;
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
        screens.idle(t, dt, still());
        screens.draw(e, t, colOff, 0);
        const busy = moving || screens.powering(t) || !!press || !!scrub;
        const want = still() ? 0 : busy ? DISPLAY : IDLE_FPS;
        if (cv && cv.fps !== want) cv.fps = want;
      }

      relayout();
      cards[focus].li.classList.add('is-on');
      segs[focus].classList.add('is-on');
      // the canvas starts after the room has been laid out once and its title has landed
      const unwait = afterCarry(() => {
        const w = view.clientWidth;
        if (w && w !== viewW) { viewW = w; relayout(); }
        const pr = probe(draw);
        cv = ctx.cells(host, { cellW: 7, cellH: 11, fps: 0, draw: pr.draw });
        pr.attach(cv);
        cv.canvas.classList.add('w-canvas');
        lastDev = NaN; place(true);
        // a picture kept from an earlier visit is already built: switch it on now
        if (screens.screens[focus].ready && screens.focus !== focus) screens.setFocus(focus, Math.max(now(), powerAt), { instant: still() });
        wake();
      });

      return {
        built(i) {
          if (i === focus && screens.focus !== i) screens.setFocus(i, Math.max(now(), powerAt), { instant: still() });
          if (i === focus) wake(); else cv?.invalidate();
        },
        redraw() { cv?.invalidate(); },
        destroy() {
          L.clear();
          manualTok++; // a manual swap still waiting on its timer does nothing now
          unwait(); cancelAnimationFrame(resizeRaf);
          cv?.destroy(); cv = null;
          railEl.remove(); foot.remove(); manual.remove();
        },
      };
    }

    // ════════════════════════ phones: a stack of screens ════════════════════════
    function phone() {
      const L = bag();
      const list = h('div', { class: 'w-list' });
      const host = h('div', { class: 'w-cells' });
      list.append(host);
      const cards = CARDS.map((card, i) => {
        const id = `w-man-${card.id}`;
        const scr = h('span', { class: 'w-scr', 'aria-hidden': 'true' });
        const hit = h('button', { class: 'w-hit', type: 'button', 'aria-expanded': 'false', 'aria-controls': id }, scr, h('span', { class: 'sr-only', text: `${card.title}: open the manual` }));
        const tog = h('button', { class: 'w-tog', type: 'button', 'aria-expanded': 'false', 'aria-controls': id }, 'manual', h('i', { 'aria-hidden': 'true' }));
        const man = h('div', { class: 'w-pman', id, hidden: true }, h('div', { class: 'w-man panel' }, manualBody(card, i)));
        const el = h('article', { class: 'w-pcard', 'aria-label': `${i + 1} of ${CARDS.length}: ${card.title}` },
          h('p', { class: 'w-plab' }, h('span', { class: 'w-num', 'aria-hidden': 'true', text: pad2(i + 1) }), h('span', { class: 'w-pm', text: metaOf(card) })),
          h('h2', { class: 'w-pt', text: card.title }),
          hit,
          h('div', { class: 'w-pfoot' }, tog, card.href ? h('a', { class: 'w-plink', href: card.href, target: '_blank', rel: 'noopener' }, card.link, h('span', { 'aria-hidden': 'true', text: ' ↗' })) : null),
          man);
        return { el, scr, hit, tog, man, card };
      });
      list.append(...cards.map((c) => c.el));
      stage.append(list);

      let cv = null, resizeRaf = 0, g = null, rows = -1, cols = -1, scrollRaf = 0, scrollTimer = 0, hostW = 0;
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
        cards.forEach(({ scr }) => { scr.style.width = `${g.C * g.cellW}px`; scr.style.height = `${g.R * g.cellH}px`; });
      }
      /* where each screen is, in the canvas's cells */
      function measure() {
        const hr = host.getBoundingClientRect();
        screens.layout(cards.map((c) => {
          const r = c.scr.getBoundingClientRect();
          // where it is laid out (without the nudge from last time), then nudge it onto the grid
          const x = r.left - hr.left - (c.dx || 0), y = r.top - hr.top - (c.dy || 0);
          const col = Math.round(x / g.cellW), row = Math.round(y / g.cellH);
          const dx = col * g.cellW - x, dy = row * g.cellH - y;
          if (Math.abs(dx - (c.dx || 0)) > 0.01 || Math.abs(dy - (c.dy || 0)) > 0.01) { c.dx = dx; c.dy = dy; c.scr.style.transform = `translate(${dx}px,${dy}px)`; }
          return { col, row, C: g.C, R: g.R };
        }), g.ch / g.cw);
        schedule();
      }

      function wake() { if (!cv) return; cv.fps = still() ? 0 : DISPLAY; cv.invalidate(); }
      function commit(i) {
        if (i === focus && screens.focus === i) return;
        focus = i; remembered = i;
        cards.forEach((c, k) => c.el.classList.toggle('is-on', k === i));
        screens.setFocus(i, Math.max(now(), powerAt), { instant: still() });
        wake();
      }

      function toggle(i) {
        const c = cards[i];
        const opening = c.man.hidden;
        c.man.hidden = !opening;
        c.hit.setAttribute('aria-expanded', String(opening));
        c.tog.setAttribute('aria-expanded', String(opening));
        c.el.classList.toggle('is-open', opening);
        // the same entrance as every content swap on the site: 180 ms, no more than 3 px of travel
        if (opening && !still()) c.man.firstElementChild.animate([{ opacity: 0, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.2,0,0,1)' });
        if (i !== focus) commit(i);
      }
      cards.forEach((c, i) => { L.on(c.hit, 'click', () => toggle(i)); L.on(c.tog, 'click', () => toggle(i)); });
      L.on(document, 'keydown', (ev) => {
        if (ev.key !== 'Escape') return;
        const c = cards.find((x) => !x.man.hidden && x.el.contains(document.activeElement));
        if (c) { ev.preventDefault(); toggle(cards.indexOf(c)); c.tog.focus({ preventScroll: true }); }
      });

      /* only the screens within a screenful of the viewport are drawn; the set changes as you scroll */
      let near = '';
      const nearRows = () => {
        const top = -host.getBoundingClientRect().top, vh = window.innerHeight;
        return [Math.floor((top - vh) / g.cellH), Math.ceil((top + 2 * vh) / g.cellH)];
      };
      /* the screen nearest the upper part of the viewport is the one in focus, once scrolling rests */
      const pick = () => {
        scrollRaf = 0;
        if (g && cv) {
          const [a, z] = nearRows(), k = screens.screens.filter((s) => s.C && s.row + s.R > a && s.row < z).map((s) => s.idx).join();
          if (k !== near) { near = k; cv.invalidate(); }
        }
        const y = window.innerHeight * 0.4;
        let best = focus, bd = Infinity;
        cards.forEach(({ scr }, i) => { const r = scr.getBoundingClientRect(); const d = Math.abs(r.top + r.height / 2 - y); if (d < bd) { bd = d; best = i; } });
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => commit(best), 120);
      };
      L.on(window, 'scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(pick); }, { passive: true });
      L.on(window, 'resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(() => { hostW = host.clientWidth; size(); rows = -1; cv?.invalidate(); }); });

      function draw(e, t, dt) {
        if (!g || e.cw !== g.cw) return;
        // the stack moved (a manual opened, the type arrived): find the screens again, same frame
        if (e.rows !== rows || e.cols !== cols) { rows = e.rows; cols = e.cols; measure(); }
        screens.idle(t, dt, still());
        const [a, z] = nearRows();
        screens.draw(e, t, 0, 0, a, z);
        const want = still() ? 0 : screens.powering(t) ? DISPLAY : IDLE_FPS;
        if (cv && cv.fps !== want) cv.fps = want;
      }

      size();
      const unwait = afterCarry(() => {
        const w = host.clientWidth;
        if (w && w !== hostW) { hostW = w; size(); }
        const pr = probe(draw);
        cv = ctx.cells(host, { cellW: 7, cellH: 11, fps: 0, draw: pr.draw });
        pr.attach(cv);
        cv.canvas.classList.add('w-canvas');
        if (screens.screens[focus].ready && screens.focus !== focus) commit(focus);
        pick();
        cv.invalidate();
      });

      return {
        built(i) {
          if (i === focus && screens.focus !== i) commit(i);
          cv?.invalidate();
        },
        redraw() { cv?.invalidate(); },
        destroy() {
          L.clear();
          unwait(); cancelAnimationFrame(scrollRaf); cancelAnimationFrame(resizeRaf); clearTimeout(scrollTimer);
          cv?.destroy(); cv = null;
          list.remove();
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

    view.append(nextRoom('work'));

    return () => {
      unidle(pumpId); pumpId = 0;
      screens.stop();
      layout?.destroy(); layout = null;
      nameSlot.settle();
      room.clear();
    };
  },
};
