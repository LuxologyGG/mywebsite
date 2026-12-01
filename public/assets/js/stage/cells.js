/*
 * cells.js: a character-cell canvas that lives inside a room's layout, sized
 * to its box. Rooms draw ASCII where it belongs (a gel, a shelf of screens, a
 * map, a figure) instead of on one canvas behind everything.
 *
 *   const cv = cells(el, { cellW: 7, cellH: 11, fps: 30, draw(e, t, dt, cv) {...} })
 *
 * fps: 30 for ambient motion, 120 for "every display frame" while something is
 * being dragged or followed, 0 for event-driven (draws only after invalidate()).
 * It pauses offscreen and in hidden tabs, follows the theme, and redraws when
 * its box resizes. Canvas 2D, so any number of them can exist at once.
 * The engine API is the same as the stage's: e.put(i, tile, tileA, glyph,
 * colour, alpha), e.text(col, row, str, colour, alpha), e.cols / e.rows /
 * e.aspect, gi() / grey() / red() from field/engine.js.
 */

import { AsciiCanvas } from '../field/engine.js';
import { addSurface, kick } from '../field/loop.js';

export const CELL_FONT = '"Departure Mono", ui-monospace, Menlo, monospace';

export function cells(el, { cellW = 7, cellH = 11, fps = 30, draw, transparent = true, grid = false, className = '' } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = `cells ${className}`.trim();
  canvas.setAttribute('aria-hidden', 'true');
  el.append(canvas);
  const e = new AsciiCanvas(canvas, { cellW, cellH, transparent, grid, webgl: false, font: CELL_FONT });
  let t = 0, dirty = true, alive = true, rate = fps;

  const render = (time, dt) => {
    if (!alive || !e.n) return;
    e.begin(time);
    draw?.(e, time, dt, api);
    e.render();
    dirty = false;
  };
  const surface = addSurface(canvas, (time, dt) => {
    t = time;
    // draw() may switch the rate (an event-driven canvas starting an animation): only pause if it is still 0
    if (rate === 0) { if (dirty) render(time, dt); if (rate === 0) surface.pause(); return; }
    render(time, dt);
  }, { fps: rate || 60 });

  const resize = () => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    e.resize(r.width, r.height);
    dirty = true;
    render(t, 0);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  const onTheme = (ev) => { e.setTheme(ev.detail); api.invalidate(); };
  window.addEventListener('themechange', onTheme);

  const api = {
    e, canvas, el,
    /* ask for a redraw (event-driven canvases draw nothing until asked) */
    invalidate() { dirty = true; if (rate === 0) { surface.resume(); kick(); } },
    /* change the rate: 0 event-driven, 30 ambient, 120 every frame */
    set fps(v) { rate = v; surface.fps = v || 60; if (v) surface.resume(); else api.invalidate(); },
    get fps() { return rate; },
    get cost() { return surface.cost; },
    /* where a client point lands, in cells (or null) */
    cellAt(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      const c = Math.floor((clientX - r.left) / e.cellW), row = Math.floor((clientY - r.top) / e.cellH);
      return c < 0 || row < 0 || c >= e.cols || row >= e.rows ? null : { c, r: row, i: row * e.cols + c };
    },
    resize,
    destroy() {
      alive = false;
      surface.remove();
      ro.disconnect();
      window.removeEventListener('themechange', onTheme);
      canvas.remove();
    },
  };
  resize();
  if (rate === 0) surface.pause();
  return api;
}
