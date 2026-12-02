/*
 * board.js: the split-flap board. Every character is a tile (a span in
 * Departure Mono), every row is a full run of tiles like a station board, and
 * blank tiles stay on the board as empty cards.
 *
 * Rows are set as text. Only tiles whose character changes flap, and a flap
 * is three frames: old -> ▀ -> ▄ -> new, 40 ms each, every changed tile 18 ms
 * after the one before it. Rows that change together start a beat apart, so
 * news runs down the board in reading order. Reduced motion swaps the
 * character without the frames.
 *
 * A tile is also a toy: poke one and it spins through a few letters of its
 * drum and lands back on its own character, and its neighbours spin a little
 * after it, like a hand run along the board. A poke never changes what a row
 * says: it always lands where it started (or on the row's new text, if news
 * arrives mid-spin).
 *
 * Layout: on desktop a row is one line, label (12 tiles) then value. On phones
 * a row is a block: the label on its own line, the value wrapped below it.
 */

import { h, reduced } from '../../core/util.js';

const FRAME = 40, STAGGER = 18, ROW_GAP = 90, LABEL = 12;
const TOP = '▀', BOTTOM = '▄';
const FLAP = [TOP, BOTTOM];
/* the order of the letters on a flap's drum (a poke spins forward through it) */
const DRUM = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:-+/@#&';

/* A tile holds one character. Fancy letters fold to plain ones (NFKC: 𝓗𝓲 -> Hi, ＡＢ -> AB), and
 * whatever has no one-tile form goes: emoji and anything else outside the basic plane, joiners,
 * variation selectors, combining marks. Statuses and song titles arrive with all of these. */
const ODD = /[\u200B-\u200F\u2060-\u2064\uFE00-\uFE0F\p{M}]|[\u{10000}-\u{10FFFF}]/gu;
const tileText = (s) => String(s ?? '').normalize('NFKC').replace(ODD, '').replace(/\s+/g, ' ').trim();

/* Pack text segments into lines of `cols` tiles. Segments never split unless a
 * single one is wider than a line; whatever does not fit becomes "+N" (when
 * the row allows it) or is cut with an ellipsis. */
export function pack(segs, cols, maxLines, { sep = ' · ', firstSep = sep, more = false } = {}) {
  const lines = [''];
  const at = () => lines.length - 1;
  let k = 0, cut = false;
  for (; k < segs.length && !cut; k++) {
    const s = segs[k];
    const cur = lines[at()];
    const join = cur ? (k === 1 ? firstSep : sep) : '';
    if (cur.length + join.length + s.length <= cols) { lines[at()] = cur + join + s; continue; }
    if (cur && lines.length < maxLines && s.length <= cols) { lines.push(s); continue; }
    if (more && k > 0) break; // what is left becomes "+N"
    // flow it word by word (from a fresh line when there is one); out of
    // lines, the last one ends in an ellipsis, at a word when it can
    let rest = join + s;
    if (cur && lines.length < maxLines) { lines.push(''); rest = s; }
    while (rest) {
      const line = lines[at()];
      const room = cols - line.length;
      if (rest.length <= room) { lines[at()] = line + rest; break; }
      if (lines.length >= maxLines) {
        const full = line + rest;
        let end = cols - 1;
        const sp = full.lastIndexOf(' ', end);
        if (sp > cols * 0.6) end = sp;
        lines[at()] = `${full.slice(0, end).replace(/[\s·-]+$/, '')}…`;
        cut = true; break;
      }
      let br = rest.lastIndexOf(' ', room);
      if (br <= 0) br = room;
      lines[at()] = (line + rest.slice(0, br)).trimEnd();
      rest = rest.slice(br).trimStart();
      lines.push('');
    }
  }
  if (!cut && k < segs.length) {
    const tag = `+${segs.length - k}`;
    if (lines[at()].length + 1 + tag.length <= cols) lines[at()] += ` ${tag}`;
    else if (lines.length < maxLines) lines.push(tag);
  }
  return lines;
}

export function createBoard(list, { label = LABEL } = {}) {
  const rows = [];
  const byKey = new Map();
  const jobs = new Set();
  let raf = 0, nextRowAt = 0, stack = false, cols = 0, dead = false;

  const tile = (cls) => {
    const el = h('span', { class: `${cls} b`, 'aria-hidden': 'true' });
    const t = { el, ch: ' ', shown: ' ', job: null, row: null, li: 0, i: 0 };
    el._t = t;
    return t;
  };
  // an empty card is quieter than a lettered one; it lights as a character lands on it
  const show = (t, ch) => {
    if (t.shown === ch) return;
    if ((t.shown === ' ') !== (ch === ' ')) t.el.classList.toggle('b', ch === ' ');
    t.shown = ch;
    t.el.textContent = ch === ' ' ? '' : ch;
  };

  /* a job plays a run of frames (the flap halves, and on a poke a few letters between them),
   * then shows the tile's real character, whatever it is by then */
  function tick(now) {
    raf = 0;
    if (dead) return;
    for (const j of jobs) {
      const f = Math.floor((now - j.at) / FRAME);
      if (f < 0) continue;
      const seq = j.seq || FLAP;
      if (f >= seq.length) { show(j.t, j.t.ch); j.t.el.classList.remove('fl'); j.t.job = null; jobs.delete(j); continue; }
      const g = seq[f];
      j.t.el.classList.toggle('fl', g === TOP || g === BOTTOM);
      show(j.t, g);
    }
    if (jobs.size) raf = requestAnimationFrame(tick);
  }

  /* lay one row's text out as lines of exactly `cols` characters */
  function layout(row) {
    const c = stack ? cols : cols - label;
    const vals = row.fmt ? row.fmt(c, stack ? row.lines : 1) : pack(row.segs, c, stack ? row.lines : 1, row.opts);
    const out = [];
    if (stack) {
      out.push(row.label.padEnd(cols).slice(0, cols));
      for (let i = 0; i < row.lines; i++) out.push((vals[i] || '').padEnd(cols).slice(0, cols));
    } else {
      out.push(row.label.padEnd(label).slice(0, label) + (vals[0] || '').padEnd(c).slice(0, c));
    }
    return out;
  }

  /* (re)build the tiles of every row for the current width, without flapping */
  function build() {
    for (const row of rows) {
      const text = layout(row);
      row.lineEls = [];
      row.tiles = [];
      const kids = text.map((s, li) => {
        const isLabel = stack ? li === 0 : false;
        const line = h('span', { class: `nb-line${isLabel ? ' nb-lab' : ''}` });
        const ts = [];
        for (let i = 0; i < s.length; i++) {
          const t = tile(`t${!stack && i < label ? ' l' : ''}${isLabel ? ' l' : ''}`);
          t.ch = s[i]; show(t, s[i]);
          t.row = row; t.li = li; t.i = i;
          ts.push(t);
          line.append(t.el);
        }
        row.lineEls.push(line);
        row.tiles.push(ts);
        return line;
      });
      for (const ts of row.tiles) for (const t of ts) if (t.job) { jobs.delete(t.job); t.job = null; }
      row.body.replaceChildren(...kids);
      row.decorate?.(row);
    }
  }

  /* change a row: only tiles whose character differs flap */
  function apply(row, instant) {
    if (!cols) return;
    const text = layout(row);
    const now = performance.now();
    const still = instant || reduced();
    let start = Math.max(now, nextRowAt), k = 0;
    text.forEach((s, li) => {
      const ts = row.tiles[li];
      if (!ts) return;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i], ch = s[i] ?? ' ';
        if (t.ch === ch) continue;
        t.ch = ch;
        if (still) { if (t.job) { jobs.delete(t.job); t.job = null; t.el.classList.remove('fl'); } show(t, ch); continue; }
        if (t.job) continue; // already flapping; it lands on the new character
        const j = { t, at: start + k * STAGGER };
        t.job = j; jobs.add(j); k++;
      }
    });
    if (k) { nextRowAt = start + ROW_GAP; if (!raf) raf = requestAnimationFrame(tick); }
  }

  return {
    /* add a row: label, how many value lines it gets when stacked, and how to format it */
    row(key, { label: lab, lines = 1, segs = [], opts = {}, fmt = null, decorate = null, say = '' }) {
      const sr = h('span', { class: 'sr-only', text: say });
      const body = h('span', { class: 'nb-body' });
      // a row keeps its height before its tiles exist, so nothing moves when they arrive
      const el = h('li', { class: 'nb-row', dataset: { row: key }, style: `--lines:${lines}` }, body, sr);
      const row = { key, label: tileText(lab).toUpperCase(), lines, segs: segs.map((x) => tileText(x).toUpperCase()).filter(Boolean), opts, fmt, decorate, el, body, sr, tiles: [], lineEls: [] };
      rows.push(row); byKey.set(key, row);
      list.append(el);
      return row;
    },
    /* new text for a row; segs is an array of pieces joined by the row's separators */
    set(key, segs, { say, label: lab, instant = false } = {}) {
      const row = byKey.get(key);
      if (!row) return;
      row.segs = (Array.isArray(segs) ? segs : [segs]).map((s) => tileText(s).toUpperCase()).filter(Boolean);
      if (lab != null) row.label = tileText(lab).toUpperCase();
      if (say != null && row.sr.textContent !== say) row.sr.textContent = say;
      apply(row, instant);
    },
    get(key) { return byKey.get(key); },
    /* poke a tile (its element): it spins through a few letters and lands back; so do its
     * neighbours, a little later and a little less. Returns how many tiles moved. */
    poke(el, { spread = 2, spins = 3 } = {}) {
      const t0 = el?._t;
      if (!t0 || !t0.row || reduced()) return 0;
      const ts = t0.row.tiles[t0.li];
      if (!ts || ts[t0.i] !== t0) return 0;
      const now = performance.now();
      let moved = 0;
      for (let d = -spread; d <= spread; d++) {
        const t = ts[t0.i + d];
        const n = spins - Math.abs(d);
        if (!t || n <= 0 || t.job) continue;
        const seq = [];
        let k = Math.max(0, DRUM.indexOf(t.ch));
        for (let s2 = 0; s2 < n; s2++) {
          k = (k + 1 + ((Math.random() * 3) | 0)) % DRUM.length;
          seq.push(TOP, BOTTOM, DRUM[k], DRUM[k]);
        }
        seq.push(TOP, BOTTOM);
        const j = { t, at: now + Math.abs(d) * 55, seq };
        t.job = j; jobs.add(j); moved++;
      }
      if (moved && !raf) raf = requestAnimationFrame(tick);
      return moved;
    },
    /* fit the board to its width; rebuilds tiles only when the column count changes */
    fit(width, isStack, tileW) {
      const c = Math.max(isStack ? 12 : label + 8, Math.floor(width / tileW));
      if (c === cols && isStack === stack) return false;
      cols = c; stack = isStack;
      build();
      return true;
    },
    get cols() { return cols; },
    get stacked() { return stack; },
    get busy() { return jobs.size > 0; },
    destroy() { dead = true; cancelAnimationFrame(raf); jobs.clear(); },
  };
}
