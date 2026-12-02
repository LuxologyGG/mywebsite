/*
 * now: a split-flap departure board under Ann Arbor's real sky, and under
 * that, the guestbook (#guestbook, where /guestbook lands).
 *
 * Seven rows: the town (clock and weather), me (Discord status), the record
 * on the deck, who is here with their own clocks, the counters, how to write
 * to me, and the guestbook's latest arrival with a [SIGN] that takes you to
 * the sign form (#sign; on phones a sign tab hangs over the board too, since
 * the row is further down there). Only characters that change ever
 * move, and when they do they flap (see now/board.js): the minute turns over
 * once a minute, a visitor joining flaps the HERE row, a new song flaps the
 * PLAYING row and flips the album tile, a new note flaps the GUESTBOOK row.
 * Behind the board the weather falls and settles on its top edge.
 *
 * Everything here is a toy: poke a tile and it spins and lands back, poke the
 * record and it flips over, click the sky and the weather bursts from there.
 * Below, the guestbook's map is pin toss (now/toss.js): click it anywhere that
 * is not a pin.
 */

import { h, tzAbbr, nf } from '../core/util.js';
import { EMAIL, SOCIALS } from '../content/site.js';
import { live } from '../data/live.js';
import { presence, lastfm, weather, ANN_ARBOR } from '../data/now.js';
import { fx } from '../ui/fx.js';
import { sfx } from '../ui/sfx.js';
import { plate, nextRoom } from './shared.js';
import { createBoard, pack } from './now/board.js';
import { createSky, BURST_GLYPHS } from './now/sky.js';
import { createArt } from './now/art.js';
import { mountGuestbook } from './guestbook.js';

const AA = 'America/Detroit';
const PHONE = '(max-width: 760px)';

/* The board's tile run, worked out from the viewport so mount never forces a
 * layout (mirrors now.css: --gutter = clamp(16px, 3.2vw, 44px), the board at
 * most 1100 px with 36 px padding and a 1 px border; on phones 12 px stage and
 * board padding). The page scrollbar is learned at the first layout and the
 * ResizeObserver corrects the count if this was off. */
let scrollbar = 0;
function boardWidth(small) {
  const vw = window.innerWidth;
  if (small) return vw - scrollbar - 24 - 24 - 2;
  const gutter = Math.min(44, Math.max(16, vw * 0.032));
  return Math.min(1100, vw - scrollbar - 2 * gutter) - 72 - 2;
}

const hhmm = (tz) => {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()); } catch { return '--:--'; }
};
const today = () => {
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: AA, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date()).replace(/,/g, ''); } catch { return ''; }
};
/* a visitor's clock label: the city in their time zone ("Asia/Tokyo" -> TOKYO) */
const city = (p) => {
  const tz = p.tz || '';
  const tail = tz.split('/').pop().replace(/_/g, ' ');
  if (tail && !/^(GMT|UTC|Etc)/i.test(tz)) return tail;
  return p.region || tail || 'somewhere';
};

/* copy without the global toast: the board itself answers */
async function quietCopy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' });
    ta.value = text; document.body.append(ta); ta.select();
    try { return document.execCommand('copy'); } catch { return false; } finally { ta.remove(); }
  }
}

/* the room on screen right now (the palette's commands talk to it instead of navigating) */
let active = null;

export default {
  id: 'now', path: '/now', label: 'now', numeral: 'IV',
  title: 'Now · Camron Farjami',
  commands(go) {
    return [
      { group: 'Play', label: 'pin toss', hint: 'now', icon: '▶', keys: 'game map pins throw darts guestbook', run: () => (active ? active.play() : go('/now?play=pins')) },
      { group: 'Do', label: 'Sign the guestbook', hint: 'now', icon: '▼', keys: 'guestbook note pin map say hi', run: () => (active ? active.sign() : go('/now#sign')) },
      { group: 'Do', label: 'Read the guestbook', hint: 'now', icon: '▤', keys: 'guestbook notes map pins', run: () => (active ? active.book() : go('/now#guestbook')) },
    ];
  },
  mount(view, ctx) {
    const phone = window.matchMedia(PHONE);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    let dead = false;

    // ── the board: header (the room's plate, the place, the record) and seven rows
    const title = plate('now');
    const date = h('span', { class: 'nb-date', text: today() });
    const artBox = h('div', { class: 'nw-art', role: 'img', 'aria-label': 'Album art of what is playing' });
    const list = h('ul', { class: 'nb-rows', 'aria-label': 'Now, live' });
    const prog = h('i', { class: 'nb-prog', 'aria-hidden': 'true' });
    const said = h('p', { class: 'sr-only', 'aria-live': 'polite' });
    const board = h('section', { class: 'nw-board', 'aria-labelledby': 'nw-title' },
      h('header', { class: 'nb-head' },
        title,
        h('div', { class: 'nb-meta' },
          h('span', { text: 'Ann Arbor, Michigan' }),
          h('span', { text: `${ANN_ARBOR[0].toFixed(2)}° N  ${Math.abs(ANN_ARBOR[1]).toFixed(2)}° W` }),
          date),
        artBox),
      list, said);
    title.id = 'nw-title';
    const sky = h('div', { class: 'nw-sky', 'aria-hidden': 'true' });
    const so = h('nav', { class: 'nw-so', 'aria-label': 'Elsewhere' },
      ...SOCIALS.map((s) => h('a', { href: s.href, target: '_blank', rel: 'noopener' }, s.label)));
    // below the fold there is more: a small way down to it (to the sign form, the guestbook's first thing)
    const down = h('a', { class: 'nw-down', href: '#sign' }, h('span', { text: 'sign the guestbook' }), h('i', { 'aria-hidden': 'true', text: '↓' }));
    // phones see only the top of the board at first: the way to sign hangs off its corner
    const tab = h('a', { class: 'nw-sign glass', href: '#sign', 'data-press': '' }, h('span', { text: 'sign the guestbook' }), h('i', { 'aria-hidden': 'true', text: '↓' }));
    board.append(tab);
    const stage = h('div', { class: 'nw-stage' }, sky, board, so, down);
    const bookSec = h('section', { id: 'guestbook', class: 'part part-guestbook' });
    view.append(stage, bookSec, nextRoom('now'));

    const B = createBoard(list);
    let copied = false;
    // [COPY] sits three tiles after the address, so it needs EMAIL + 9 tiles; narrower boards keep just the link
    const valueAt = () => (B.stacked ? 0 : 12);
    const copyFits = () => B.cols - valueAt() >= EMAIL.length + 9;
    const mailSegs = () => (copied ? ['Copied. See you in your inbox'] : copyFits() ? [EMAIL, '[copy]'] : [EMAIL]);
    // a link made of tiles: wraps the tiles of one line from `from` for `n` tiles
    const wrapTiles = (row, el, from, n) => {
      const line = row.lineEls[B.stacked ? 1 : 0], ts = row.tiles[B.stacked ? 1 : 0];
      if (!line || !ts || ts.length <= from) return null;
      const to = Math.min(ts.length, from + n);
      line.insertBefore(el, ts[from].el);
      for (let i = from; i < to; i++) el.append(ts[i].el);
      return el;
    };

    B.row('town', { label: 'Ann Arbor', lines: 1, opts: { sep: '   ' } });
    B.row('me', { label: 'Camron', lines: 2, opts: { firstSep: '  ' } });
    B.row('play', { label: 'Playing', lines: 2 });
    B.row('here', { label: 'Here now', lines: 2, opts: { firstSep: '   ', more: true } });
    B.row('sofar', { label: 'So far', lines: 2 });
    B.row('write', {
      label: 'Write', lines: 1, opts: { sep: '   ' },
      // the address is a mailto link and [COPY] a button, both made of tiles
      decorate(row) {
        const at = valueAt();
        // the link covers the address, or as much of the line as there is; [COPY] only where mailSegs put it
        if (!wrapTiles(row, h('a', { class: 'nb-mail', href: `mailto:${EMAIL}`, 'aria-label': `Email ${EMAIL}` }), at, EMAIL.length)) return;
        if (!copyFits()) return;
        const btn = wrapTiles(row, h('button', { class: `nb-copy${copied ? ' done' : ''}`, type: 'button', 'aria-label': 'Copy the email address' }), at + EMAIL.length + 3, 6);
        btn?.addEventListener('click', onCopy);
      },
    });
    // the guestbook's newest arrival, a link down to it, and [SIGN], a link to the sign form, holding
    // the row's last six tiles (on phones, the end of its first line) whatever the news says
    let book = null;
    const bookSegs = () => {
      if (!book) return [];
      if (!book.total) return ['Nobody yet. Be the first'];
      const l = book.latest;
      const who = l ? `last from ${l.name || 'someone'}${l.region ? ` in ${l.region}` : ''}` : '';
      return [`${nf(book.total)} ${book.total === 1 ? 'note' : 'notes'}`, who];
    };
    const SIGN = '[SIGN]';
    const signFits = (c) => c >= SIGN.length + 10;
    const bookRow = B.row('book', {
      label: 'Guestbook', lines: 2,
      fmt(c, lines) {
        const segs = bookRow.segs, opts = { sep: '   ' };
        if (!signFits(c)) return pack(segs, c, lines, opts);
        if (lines === 1) return [`${(pack(segs, c - SIGN.length - 3, 1, opts)[0] || '').padEnd(c - SIGN.length)}${SIGN}`];
        // stacked: the count and [SIGN] on the first line, who came last on the next (a first line
        // too long for the room beside [SIGN] breaks at a word, and its rest leads the next line)
        const w0 = c - SIGN.length - 3, head = segs[0] || '';
        let first = head, rest = segs.slice(1);
        if (head.length > w0) {
          let br = head.lastIndexOf(' ', w0);
          if (br <= 0) br = w0;
          first = head.slice(0, br).trimEnd();
          rest = [head.slice(br).trim(), ...rest];
        }
        return [`${first.padEnd(c - SIGN.length)}${SIGN}`, ...pack(rest.filter(Boolean), c, lines - 1, opts)];
      },
      // what it says links down to the notes; [SIGN] goes to the form
      decorate(row) {
        const ts = row.tiles[B.stacked ? 1 : 0];
        if (!ts) return;
        const at = valueAt(), sign = signFits(ts.length - at) ? ts.length - SIGN.length : ts.length;
        const end = ts.slice(0, sign).map((t) => t.ch).join('').trimEnd().length;
        if (end > at) wrapTiles(row, h('a', { class: 'nb-mail nb-book', href: '#guestbook', 'aria-label': 'Down to the guestbook' }), at, end - at);
        if (sign < ts.length) wrapTiles(row, h('a', { class: 'nb-sign', href: '#sign', 'aria-label': 'Sign the guestbook', 'data-press': '' }), sign, SIGN.length);
      },
    });
    B.get('play').el.append(prog);

    // ── fitting the board to its width, and the sky to the board
    let sk = null, art = null;
    const fit = () => {
      if (dead) return;
      const small = phone.matches;
      const tw = small ? 11 : 14;
      scrollbar = Math.max(0, window.innerWidth - document.documentElement.clientWidth);
      const width = list.clientWidth;
      if (width > 0 && B.fit(width, small, tw)) restore();
      // the sky ends a few rows below the board's top edge (on phones, at it): what falls past the
      // board's shoulders fades out there. It is offset so the top edge falls on a cell boundary.
      const bt = board.offsetTop;
      const top = bt % 11;
      sky.style.top = `${top}px`;
      sky.style.height = `${Math.max(0, bt - top + (small ? 0 : 66))}px`;
      sk?.ground(bt - top, board.offsetLeft, board.offsetLeft + board.offsetWidth);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    ro.observe(list);
    const onPhone = () => fit();
    phone.addEventListener('change', onPhone);

    // the sky, then the record, each in its own idle moment after the room is on screen
    // (each builds a glyph atlas the first time, which is too much for the entering frame)
    const idleCb = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
    const cancelIdle = window.cancelIdleCallback || clearTimeout;
    let idle = idleCb(() => {
      idle = 0;
      if (dead || !ctx.cells) return;
      sk = createSky(sky, { cells: ctx.cells, small: phone.matches });
      fit();
      if (wx) sk.set(wx);
      idle = idleCb(() => {
        idle = 0;
        if (dead) return;
        art = createArt(artBox, { cells: ctx.cells });
        if (record !== undefined) showRecord(record);
      }, { timeout: 400 });
    }, { timeout: 250 });

    // ── state, and the text each row shows
    let wx = null, me = null, record, stats = live.state.stats;
    const town = () => {
      const t = `${hhmm(AA)} ${tzAbbr(AA)}`;
      const segs = wx ? [t, `${wx.f}°F ${wx.desc}`.trim()] : [t];
      return { segs, say: `Ann Arbor, ${t}${wx ? `, ${wx.f} degrees Fahrenheit, ${wx.desc}` : ''}` };
    };
    let asked = false;
    const mine = () => {
      if (!me) return { segs: asked ? ['Status unavailable'] : [], say: 'Camron: status unavailable' };
      // "last seen in Listening to Spotify" reads better on a board as "last seen listening to Spotify"
      const line = String(me.line || '').replace(/^last seen in (listening to|playing|watching|streaming|competing in)\b/i, (m, v) => `last seen ${v.toLowerCase()}`);
      const segs = [`▪ ${me.label}`, line];
      if (me.sub) segs.push(me.sub);
      return { segs, say: `Camron is ${me.label}. ${line}${me.sub ? `, ${me.sub}` : ''}` };
    };
    const playing = () => {
      const m = record;
      if (!m || !m.title) return { label: 'Playing', segs: ['Nothing right now'], say: 'Nothing playing right now' };
      const segs = [m.title, m.artist].filter(Boolean);
      return { label: m.live ? 'Playing' : 'On repeat', segs, say: `${m.live ? 'Playing' : 'On repeat'}: ${m.title}${m.artist ? ` by ${m.artist}` : ''}` };
    };
    const here = () => {
      const people = live.people();
      const n = live.count();
      const mineTz = live.tz;
      const segs = [String(n), `you ${hhmm(mineTz)}`];
      const seen = new Map();
      for (const p of people) {
        if (p.self) continue;
        const k = p.tz || p.region || p.id;
        const c = seen.get(k);
        if (c) c.n++; else seen.set(k, { p, n: 1 });
      }
      for (const { p, n: count } of seen.values()) segs.push(`${city(p)} ${hhmm(p.tz)}${count > 1 ? ` ×${count}` : ''}`);
      return { segs, say: `${n} ${n === 1 ? 'person' : 'people'} here now, including you` };
    };
    const sofar = () => {
      const s = stats || {};
      if (s.views == null && s.uniques == null) return { segs: [], say: 'Counting visits' };
      const n = (v, one, many) => `${nf(v)} ${v === 1 ? one : many}`;
      const segs = [n(s.views, 'view', 'views'), n(s.uniques, 'visitor', 'visitors')];
      if (live.state.visitor) segs.push(`you are #${nf(live.state.visitor)}`);
      return { segs, say: `${nf(s.views)} views and ${nf(s.uniques)} visitors so far${live.state.visitor ? `; you are visitor ${nf(live.state.visitor)}` : ''}` };
    };
    const guest = () => {
      const segs = bookSegs();
      const l = book?.latest;
      return { segs, say: !book ? 'Opening the guestbook' : !book.total ? 'Nobody has signed the guestbook yet' : `${book.total} guestbook notes${l ? `, the last from ${l.name || 'someone'}${l.region ? ` in ${l.region}` : ''}` : ''}` };
    };

    const restore = () => {
      // after a rebuild every row is laid out again at once, without flapping
      for (const [key, fn] of [['town', town], ['me', mine], ['play', playing], ['here', here], ['sofar', sofar], ['book', guest]]) {
        const r = fn(); B.set(key, r.segs, { say: r.say, label: r.label, instant: true });
      }
      B.set('write', mailSegs(), { say: `Write to ${EMAIL}`, instant: true });
    };
    const put = (key, fn) => { const r = fn(); B.set(key, r.segs, { say: r.say, label: r.label }); };

    // the tiles go in now, from the viewport's width; the ResizeObserver checks the count after layout
    B.fit(boardWidth(phone.matches), phone.matches, phone.matches ? 11 : 14);
    restore();

    // ── the clock: the minute turns over on the minute
    const minute = () => {
      if (dead) return;
      put('town', town);
      put('here', here);
      const d = today();
      if (d !== date.textContent) date.textContent = d;
      later(minute, 60000 - (Date.now() % 60000) + 40);
    };
    later(minute, 60000 - (Date.now() % 60000) + 40);

    // ── the sky
    const sky$ = () => weather().then((w) => {
      if (dead) return;
      if (w) { wx = { f: w.f, desc: w.desc || '', dark: w.dark }; put('town', town); sk?.set(wx); }
      else sk?.set(null);
    });
    sky$();
    const wxT = setInterval(sky$, 15 * 60 * 1000);

    // ── me and the record
    const showRecord = (m) => {
      artBox.setAttribute('aria-label', m?.title ? `Album art: ${m.title}${m.artist ? ` by ${m.artist}` : ''}` : 'A record at rest: nothing is playing');
      art?.show(m?.art || '', m ? `${m.title}·${m.artist}` : '');
    };
    const setProgress = (m) => {
      prog.getAnimations().forEach((a) => a.cancel());
      if (!m?.live || !m.start || !m.end || m.end <= m.start) { prog.classList.remove('on'); prog.style.transform = 'scaleX(0)'; return; }
      const span = m.end - m.start, p0 = Math.min(1, Math.max(0, (Date.now() - m.start) / span));
      prog.classList.add('on');
      if (motion.matches) { prog.style.transform = `scaleX(${p0})`; return; }
      prog.animate([{ transform: `scaleX(${p0})` }, { transform: 'scaleX(1)' }], { duration: Math.max(1, m.end - Date.now()), easing: 'linear', fill: 'forwards' });
    };
    const refresh = async () => {
      const p = await presence();
      if (dead) return;
      me = p; asked = true;
      put('me', mine);
      let m = p?.music || null;
      if (!m) { const lf = await lastfm(); if (dead) return; m = lf; }
      const changed = !record || !m || record.title !== m.title || record.artist !== m.artist || record.live !== m.live;
      record = m;
      if (changed) { put('play', playing); showRecord(m); }
      setProgress(m);
    };
    refresh();
    const presT = setInterval(refresh, 30000);

    // ── who is here, and the counters
    const off = live.on((type) => {
      if (type === 'presence' || type === 'tick') put('here', here);
      if (type === 'stats' || type === 'you') { stats = live.state.stats; put('sofar', sofar); }
    });
    put('sofar', sofar);

    // ── write: [COPY] flaps the row to a thank-you, and back after 2.4 s
    let backT = 0;
    async function onCopy(e) {
      e.preventDefault();
      e.stopPropagation();
      if (!(await quietCopy(EMAIL)) || dead) return;
      copied = true;
      list.querySelector('.nb-copy')?.classList.add('done');
      B.set('write', mailSegs(), { say: `Write to ${EMAIL}` });
      said.textContent = `${EMAIL} copied`;
      clearTimeout(backT); timers.delete(backT);
      backT = later(() => {
        copied = false;
        list.querySelector('.nb-copy')?.classList.remove('done');
        B.set('write', mailSegs(), { say: `Write to ${EMAIL}` });
        said.textContent = '';
      }, 2400);
    }

    // ── the guestbook, below; its newest arrival flaps the GUESTBOOK row
    let bookKey = '';
    const gb = mountGuestbook(bookSec, ctx, {
      onBook(b) {
        const k = `${b.total}|${b.latest?.id ?? ''}`;
        if (k === bookKey) return;
        bookKey = k; book = b;
        const r = guest();
        // the row flaps to the news, and its links are laid again over the new text
        B.set('book', r.segs, { say: r.say });
        const row = B.get('book');
        if (row) { row.el.querySelectorAll('.nb-book, .nb-sign').forEach((a) => { a.replaceWith(...a.childNodes); }); row.decorate?.(row); }
      },
    });

    // ── toys: a tile spins when you poke it (with a mouse, drag along a row to spin each one you
    // cross; a finger pokes on the tap, so scrolling over the board leaves it alone)
    let dragging = false, lastType = 'mouse';
    const tileOf = (e) => { const el = e.target.closest?.('.t'); return el && !el.closest('a, button') ? el : null; };
    const onTileDown = (e) => {
      lastType = e.pointerType;
      if (e.pointerType !== 'mouse' || e.button) return;
      const el = tileOf(e);
      if (!el) return;
      if (B.poke(el)) sfx.play('flap', { pitch: 0.9 + Math.random() * 0.3 });
      dragging = true;
    };
    const onTileTap = (e) => {
      if (lastType === 'mouse') return;
      const el = tileOf(e);
      if (el && B.poke(el)) sfx.play('flap', { pitch: 0.9 + Math.random() * 0.3 });
    };
    const onTileOver = (e) => {
      if (!dragging) return;
      const el = e.target.closest?.('.t');
      if (!el || el.closest('a, button')) return;
      if (B.poke(el, { spread: 0, spins: 2 })) sfx.play('flap', { pitch: 1 + Math.random() * 0.3, gain: 0.7 });
    };
    const stopDrag = () => { dragging = false; };
    list.addEventListener('pointerdown', onTileDown);
    list.addEventListener('pointerover', onTileOver);
    // [SIGN] notices a mouse: its tiles flap over once, like a hand run along the board
    let signFlap = 0;
    const onSignOver = (e) => {
      if (e.pointerType !== 'mouse') return;
      const a = e.target.closest?.('.nb-sign');
      if (!a || a.contains(e.relatedTarget)) return;
      const now = performance.now();
      if (now - signFlap < 1400) return;
      signFlap = now;
      if (B.poke(a.children[a.children.length >> 1], { spread: 3, spins: 2 })) sfx.play('flap', { pitch: 1.15, gain: 0.6 });
    };
    list.addEventListener('pointerover', onSignOver);
    list.addEventListener('click', onTileTap);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);

    // the record flips over again
    const onArt = (e) => {
      if (!art?.poke()) return;
      fx.burst(e.clientX, e.clientY, { chars: '♪♫·', n: 7, color: 'ink', speed: 150 });
      sfx.play('flap', { pitch: 0.7 });
    };
    artBox.addEventListener('click', onArt);

    // ── a click on the open sky bursts the weather from there; the weather shies from the pointer
    const inSky = (e) => {
      const r = sky.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      return x >= 0 && y >= 0 && x <= r.width && y <= r.height ? { x, y } : null;
    };
    const onClick = (e) => {
      if (!sk || e.target.closest('a, button, .nw-board')) return;
      const p = inSky(e);
      if (!p) return;
      sk.poke(p.x, p.y);
      fx.burst(e.clientX, e.clientY, { chars: BURST_GLYPHS[sk.kind] || BURST_GLYPHS.clear, color: 'ink', n: 10, speed: 200 });
      sfx.play(sk.kind === 'rain' || sk.kind === 'cloud' ? 'whoosh' : 'pop', { pitch: 0.8 + Math.random() * 0.4 });
    };
    const onMove = (e) => {
      if (!sk || e.pointerType !== 'mouse') return;
      const p = e.target.closest('.nw-board, .nw-so, .nw-down') ? null : inSky(e);
      sk.hover(p?.x ?? null, p?.y);
      stage.classList.toggle('sky-on', !!p);
    };
    const onOut = () => { sk?.hover(null); stage.classList.remove('sky-on'); };
    stage.addEventListener('click', onClick);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerleave', onOut);
    const onMotion = () => { sk?.setStill(motion.matches); setProgress(record); };
    motion.addEventListener('change', onMotion);

    // ── what the palette can ask of this room while it is on screen, and ?play=pins
    const api = {
      play: () => gb.play(),
      sign: () => gb.focusNote(),
      book: () => bookSec.scrollIntoView({ block: 'start', behavior: motion.matches ? 'auto' : 'smooth' }),
    };
    active = api;
    if (new URLSearchParams(location.search).get('play') === 'pins') gb.play();

    return () => {
      dead = true;
      if (active === api) active = null;
      if (idle) cancelIdle(idle);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      clearInterval(wxT); clearInterval(presT);
      off();
      ro.disconnect();
      phone.removeEventListener('change', onPhone);
      motion.removeEventListener('change', onMotion);
      stage.removeEventListener('click', onClick);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onOut);
      list.removeEventListener('pointerdown', onTileDown);
      list.removeEventListener('pointerover', onTileOver);
      list.removeEventListener('pointerover', onSignOver);
      list.removeEventListener('click', onTileTap);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      artBox.removeEventListener('click', onArt);
      prog.getAnimations().forEach((a) => a.cancel());
      gb.cleanup();
      B.destroy();
      sk?.destroy(); art?.destroy();
    };
  },
};
