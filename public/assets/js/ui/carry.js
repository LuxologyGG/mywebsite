/*
 * carry.js: the room transition. Every room names itself in a title plate
 * ([data-plate]). When you move between rooms, the old name breaks into
 * character cells that fly, in reading order, to where the new name sits,
 * and land as it. Cells are paired by rank (left to right, line by line), so
 * neighbours stay neighbours and the word visibly bends into the next one.
 * Nothing is random: a cell keeps its glyph until halfway, then takes its
 * destination's glyph once. About 460 ms; skipped for reduced motion, for
 * plates scrolled out of view, and if the first frames come in slow.
 */

const RAMP = ' .:-=+*#%@';
const DUR = 460, SPREAD = 0.1, MAX_CELLS = 900;
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

export function createCarry(canvas) {
  const g = canvas.getContext('2d');
  const scratch = document.createElement('canvas');
  const sg = scratch.getContext('2d', { willReadFrequently: true });
  let raf = 0, live = null;

  /* Where a view's plate is, as word boxes in viewport coordinates. */
  function measure(view) {
    const el = view?.querySelector('[data-plate]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.bottom < 0 || r.top > window.innerHeight) return null;
    const cs = getComputedStyle(el);
    const words = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent;
      const re = /\S+/g;
      let m;
      while ((m = re.exec(text))) {
        range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
        const b = range.getBoundingClientRect();
        if (b.width > 0) {
          const ps = getComputedStyle(n.parentElement);
          words.push({ s: m[0], x: b.left, y: b.top, w: b.width, h: b.height, font: `${ps.fontStyle} ${ps.fontWeight} ${ps.fontSize} ${ps.fontFamily}`, size: parseFloat(ps.fontSize) });
        }
      }
    }
    return words.length ? { el, words, color: cs.color } : null;
  }

  /* The cells a plate's words cover, in reading order. */
  function cellsOf(plate, cw, ch) {
    const out = [];
    for (const w of plate.words) {
      const W = Math.ceil(w.w / cw) + 1, H = Math.ceil(w.h / ch) + 1;
      scratch.width = W * 3; scratch.height = H * 3; // 3x3 samples per cell
      sg.clearRect(0, 0, scratch.width, scratch.height);
      sg.save();
      sg.scale((W * 3) / (W * cw), (H * 3) / (H * ch));
      sg.font = w.font; sg.textBaseline = 'middle'; sg.fillStyle = '#fff';
      sg.fillText(w.s, 0, w.h / 2);
      sg.restore();
      const px = sg.getImageData(0, 0, scratch.width, scratch.height).data;
      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
          let cov = 0;
          for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) cov += px[(((r * 3 + sy) * scratch.width) + (c * 3 + sx)) * 4 + 3];
          cov /= 9 * 255;
          if (cov > 0.18) out.push({ x: w.x + c * cw, y: w.y + r * ch, cov });
        }
      }
    }
    return out;
  }

  function stop(land = true) {
    cancelAnimationFrame(raf); raf = 0;
    if (!live) return;
    const { to } = live;
    live = null;
    canvas.classList.remove('on');
    document.documentElement.classList.remove('carrying');
    if (land && to?.el?.isConnected) to.el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'cubic-bezier(.2,0,0,1)' });
  }

  function fly(from, to) {
    stop(false);
    const big = Math.max(from.words[0].size, to.words[0].size);
    let cw = big > 150 ? 14 : 7, ch = big > 150 ? 22 : 11;
    let A = cellsOf(from, cw, ch), B = cellsOf(to, cw, ch);
    if (Math.max(A.length, B.length) > MAX_CELLS && cw === 7) { cw = 14; ch = 22; A = cellsOf(from, cw, ch); B = cellsOf(to, cw, ch); }
    if (!A.length || !B.length) return;
    const N = Math.min(MAX_CELLS, Math.max(A.length, B.length));
    const pairs = new Array(N);
    for (let k = 0; k < N; k++) {
      const a = A[Math.floor((k * A.length) / N)], b = B[Math.floor((k * B.length) / N)];
      pairs[k] = { a, b, t0: (k / N) * SPREAD };
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr); canvas.height = Math.round(window.innerHeight * dpr);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ff4b36';
    document.documentElement.classList.add('carrying');
    canvas.classList.add('on');
    live = { to };
    const start = performance.now();
    let slow = 0, frames = 0, last = start;
    const font = `${ch}px "Departure Mono", ui-monospace, monospace`;
    const frame = (now) => {
      frames++;
      // the first frame after a room mounts may carry its setup; judge the flight by the next three
      if (frames >= 2 && frames <= 4 && now - last > 24) slow++;
      last = now;
      const p = Math.min(1, (now - start) / DUR);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.font = font; g.textBaseline = 'top'; g.fillStyle = accent;
      for (const { a, b, t0 } of pairs) {
        const q = ease(Math.min(1, Math.max(0, (p - t0) / (1 - SPREAD))));
        const dx = b.x - a.x, dy = b.y - a.y;
        const arc = Math.sin(Math.PI * q) * Math.min(48, Math.hypot(dx, dy) * 0.12);
        const x = a.x + dx * q, y = a.y + dy * q - arc;
        const cov = q < 0.5 ? a.cov : b.cov;
        g.fillText(RAMP[Math.max(1, Math.min(RAMP.length - 1, Math.round(cov * (RAMP.length - 1))))], x, y);
      }
      if (p >= 1 || slow >= 2) { stop(true); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  return { measure, fly, stop };
}
