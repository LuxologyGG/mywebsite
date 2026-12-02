/*
 * now: a split-flap departure board under Ann Arbor's real sky.
 *
 * Six rows: the town (clock and weather), me (Discord status), the record on
 * the deck, who is here with their own clocks, the counters, and how to write
 * to me. Only characters that change ever move, and when they do they flap
 * (see now/board.js): the minute turns over once a minute, a visitor joining
 * flaps the HERE row, a new song flaps the PLAYING row and flips the album
 * tile. Behind the board the weather falls and settles on its top edge.
 */

import { h, tzAbbr, nf } from '../core/util.js';
import { EMAIL, SOCIALS } from '../content/site.js';
import { live } from '../data/live.js';
import { presence, lastfm, weather, ANN_ARBOR } from '../data/now.js';
import { plate, nextRoom } from './shared.js';
import { createBoard } from './now/board.js';
import { createSky } from './now/sky.js';
import { createArt } from './now/art.js';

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

export default {
  id: 'now', path: '/now', label: 'now', numeral: 'VI',
  title: 'Now · Camron Farjami',
  mount(view, ctx) {
    const phone = window.matchMedia(PHONE);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
    let dead = false;

    // ── the board: header (the room's plate, the place, the record) and six rows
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
    const stage = h('div', { class: 'nw-stage' }, sky, board, so);
    view.append(stage, nextRoom('now'));

    const B = createBoard(list);
    let copied = false;
    // [COPY] sits three tiles after the address, so it needs EMAIL + 9 tiles; narrower boards keep just the link
    const valueAt = () => (B.stacked ? 0 : 12);
    const copyFits = () => B.cols - valueAt() >= EMAIL.length + 9;
    const mailSegs = () => (copied ? ['Copied. See you in your inbox'] : copyFits() ? [EMAIL, '[copy]'] : [EMAIL]);

    B.row('town', { label: 'Ann Arbor', lines: 1, opts: { sep: '   ' } });
    B.row('me', { label: 'Camron', lines: 2, opts: { firstSep: '  ' } });
    B.row('play', { label: 'Playing', lines: 2 });
    B.row('here', { label: 'Here now', lines: 2, opts: { firstSep: '   ', more: true } });
    B.row('sofar', { label: 'So far', lines: 2 });
    B.row('write', {
      label: 'Write', lines: 1, opts: { sep: '   ' },
      // the address is a mailto link and [COPY] a button, both made of tiles
      decorate(row) {
        const line = row.lineEls[B.stacked ? 1 : 0], ts = row.tiles[B.stacked ? 1 : 0];
        const at = valueAt();
        if (!line || !ts || ts.length <= at) return;
        const wrap = (el, from, to) => { line.insertBefore(el, ts[from].el); for (let i = from; i < to; i++) el.append(ts[i].el); return el; };
        // the link covers the address, or as much of the line as there is; [COPY] only where mailSegs put it
        wrap(h('a', { class: 'nb-mail', href: `mailto:${EMAIL}`, 'aria-label': `Email ${EMAIL}` }), at, Math.min(ts.length, at + EMAIL.length));
        if (!copyFits()) return;
        const btn = wrap(h('button', { class: `nb-copy${copied ? ' done' : ''}`, type: 'button', 'aria-label': 'Copy the email address' }), at + EMAIL.length + 3, at + EMAIL.length + 9);
        btn.addEventListener('click', onCopy);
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

    const restore = () => {
      // after a rebuild every row is laid out again at once, without flapping
      for (const [key, fn] of [['town', town], ['me', mine], ['play', playing], ['here', here], ['sofar', sofar]]) {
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

    // ── a click on the open sky is an event in the world
    const onClick = (e) => {
      if (!sk || e.target.closest('a, button, .nw-board')) return;
      const r = sky.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x >= 0 && y >= 0 && x <= r.width && y <= r.height) sk.poke(x, y);
    };
    stage.addEventListener('click', onClick);
    const onMotion = () => { sk?.setStill(motion.matches); setProgress(record); };
    motion.addEventListener('change', onMotion);

    return () => {
      dead = true;
      if (idle) cancelIdle(idle);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      clearInterval(wxT); clearInterval(presT);
      off();
      ro.disconnect();
      phone.removeEventListener('change', onPhone);
      motion.removeEventListener('change', onMotion);
      stage.removeEventListener('click', onClick);
      prog.getAnimations().forEach((a) => a.cancel());
      B.destroy();
      sk?.destroy(); art?.destroy();
    };
  },
};
