/*
 * guestbook: a pin map. Every note is a pin on a world drawn in characters
 * (see guestbook/map.js), at the coarse region the Worker gave it. You are a
 * hollow pin roughly where you are; signing fills it and sends one ripple
 * across the land, and everyone else in the room sees your note drop in with
 * the same ripple. The notes themselves are a column beside the map; hover a
 * note and its pin lights, hover a pin and its note does.
 */

import { h, ago, store, reduced } from '../core/util.js';
import { getJSON, isLocalStatic } from '../core/api.js';
import { live } from '../data/live.js';
import { EMOJI, EMOJI_NAMES, mine, sign, react } from '../data/guestbook.js';
import { whereAreYou } from '../data/now.js';
import { plate, nextRoom } from './shared.js';
import { createMap, aspectOf, WORLD } from './guestbook/map.js';
import { placeOf, placeOfTz, continentOf, CONTINENTS } from './guestbook/regions.js';

const PHONE = '(max-width: 760px)';
const PAGE = 40;

/* NumberFlow (vendored) rolls a counter between values instead of snapping */
let flowing = null;
const flow = () => (flowing ||= import('/assets/vendor/number-flow/index.mjs').then(() => true, () => false));
function roll(el, v) {
  if (v == null || el._v === v) return;
  el._v = v;
  if (el._nf) { el._nf.update(v); return; }
  el.textContent = String(v);
  flow().then((ok) => {
    if (!ok || !el.isConnected || el._nf) return;
    const f = document.createElement('number-flow');
    f.transformTiming = { duration: 500, easing: 'cubic-bezier(.2,0,0,1)' };
    f.spinTiming = { duration: 500, easing: 'cubic-bezier(.2,0,0,1)' };
    f.opacityTiming = { duration: 250, easing: 'ease-out' };
    f.animated = !reduced();
    el.replaceChildren(f);
    el._nf = f;
    f.update(el._v);
  });
}

const regionText = (r) => (r ? r.replace(/\s*,\s*/, ', ') : 'somewhere');

export default {
  id: 'guestbook', path: '/guestbook', label: 'guestbook', numeral: 'VII',
  title: 'Guestbook · Camron Farjami',
  mount(view, ctx) {
    const phone = window.matchMedia(PHONE);
    let dead = false;
    const timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

    // ── the legend: the room's plate, what the marks mean, and the reactions ──
    const title = plate('guestbook');
    const nNotes = h('b', { class: 'gb-n', text: '…' }), nPlaces = h('b', { class: 'gb-n', text: '…' });
    const sum = h('p', { class: 'gb-sum' }, nNotes, h('span', { class: 'gb-sum-w', text: ' notes' }), ' from ', nPlaces, h('span', { class: 'gb-sum-p', text: ' places' }));
    const key = h('ul', { class: 'gb-key', 'aria-label': 'Map key' },
      h('li', {}, h('i', { class: 'gk-pin', 'aria-hidden': 'true', text: '▼' }), 'a note'),
      h('li', {}, h('i', { class: 'gk-pin', 'aria-hidden': 'true', text: '▽' }), 'you, roughly'),
      h('li', {}, h('i', { class: 'gk-many', 'aria-hidden': 'true', text: '3' }), 'a few, close'));
    const reacts = h('div', { class: 'gb-reacts', role: 'group', 'aria-label': 'Reactions' });
    const legend = h('div', { class: 'gb-legend' }, h('div', { class: 'gb-titles' }, title, sum), h('div', { class: 'gb-side' }, key, reacts));

    // ── the map ──
    const tip = h('div', { class: 'gb-tip', 'aria-hidden': 'true' });
    const place = h('p', { class: 'gb-place', 'aria-hidden': 'true' });
    const mapBox = h('div', { class: 'gb-map' }, tip, place);
    const atlas = h('figure', { class: 'gb-atlas' }, legend, mapBox);

    // ── the notes ──
    const list = h('ol', { class: 'gb-list', 'aria-label': 'Notes, newest first' });
    const more = h('button', { class: 'gb-more', type: 'button', hidden: true }, 'older notes');
    const quiet = h('p', { class: 'gb-quiet', text: 'Reading the book…' });
    const notesCol = h('section', { class: 'gb-notes', 'aria-label': 'Notes' }, h('div', { class: 'gb-scroll' }, quiet, list, more));

    // ── the composer, docked at the bottom ──
    const name = h('input', { class: 'gb-in gb-name', name: 'name', maxlength: '32', autocomplete: 'nickname', placeholder: 'name (optional)', 'aria-label': 'Your name, optional' });
    const body = h('input', { class: 'gb-in gb-body', name: 'body', maxlength: '400', autocomplete: 'off', placeholder: 'leave a note on the map', 'aria-label': 'Your note', required: true });
    const hp = h('input', { class: 'gb-hp', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const left = h('span', { class: 'gb-left', 'aria-hidden': 'true' });
    const btn = h('button', { class: 'gb-sign', type: 'submit' }, 'sign');
    const msg = h('p', { class: 'gb-msg', role: 'status', 'aria-live': 'polite' });
    const form = h('form', { class: 'gb-form', 'aria-label': 'Sign the guestbook', novalidate: true }, name, h('span', { class: 'gb-bodywrap' }, body, left), hp, btn, msg);
    name.value = store.get('gb-name', '') || '';

    const wrap = h('div', { class: 'gb' }, atlas, notesCol, form);
    view.append(wrap, nextRoom('guestbook'));

    // ── state ──
    let notes = [], total = 0, counts = {}, youAt = null, youSigned = false;
    let selected = null, lighted = null, pending = null;
    // while the book loads: notes the socket took down, and whether reaction counts moved
    let booting = true, reactedLive = false;
    const gone = new Set();
    const mineIds = new Set();
    const cards = new Map();

    // desktop: the whole populated world at its own proportions; phones: your continent, 40vh
    let continent = null;
    const setAspect = () => { mapBox.style.aspectRatio = phone.matches ? '' : String(aspectOf(WORLD)); };
    setAspect();

    let map = null;
    const onPin = (hit) => {
      const id = hit?.note?.id ?? null;
      if (lighted !== id) {
        if (lighted != null) cards.get(lighted)?.classList.remove('lit');
        lighted = id;
        if (id != null) cards.get(id)?.classList.add('lit');
      }
      showTip(hit);
    };
    const onPick = (id) => select(id, { from: 'map' });

    // the tooltip over a pin: who, where, when, and the start of what they wrote
    function showTip(hit) {
      if (!hit) { tip.classList.remove('on'); return; }
      const nt = hit.note;
      const head = nt ? (nt.name || 'anonymous') : (youSigned ? (name.value.trim() || 'you') : 'you, roughly');
      const meta = nt ? `${regionText(nt.region)} · ${ago(nt.created)}` : (youSigned ? 'signed just now' : 'sign below to pin a note here');
      const text = nt ? (nt.body.length > 110 ? `${nt.body.slice(0, 108).trimEnd()}…` : nt.body) : '';
      tip.replaceChildren(h('b', { text: head }), h('span', { class: 'gt-m', text: meta }), text ? h('span', { class: 'gt-b', text }) : '');
      const bw = mapBox.clientWidth;
      const right = hit.x > bw - 260;
      tip.style.setProperty('--x', `${Math.round(hit.x)}px`);
      tip.style.setProperty('--y', `${Math.round(hit.y)}px`);
      tip.classList.toggle('flip', right);
      tip.classList.toggle('below', hit.y < 120);
      tip.classList.add('on');
    }

    // ── cards ──
    const card = (c, fresh = false) => {
      const el = h('li', { class: `gb-card${fresh ? ' swap-in' : ''}${mineIds.has(c.id) ? ' mine' : ''}`, tabindex: '-1', dataset: { id: String(c.id) } },
        h('p', { class: 'gc-who' },
          h('b', { class: 'gc-name', text: c.name || 'anonymous' }),
          h('span', { class: 'gc-meta' }, h('span', { text: regionText(c.region) }), ' · ', h('time', { datetime: new Date(c.created).toISOString(), title: new Date(c.created).toLocaleString(), text: ago(c.created) }))),
        h('p', { class: 'gc-body', text: c.body }));
      el.addEventListener('mouseenter', () => { map?.light(c.id); });
      el.addEventListener('mouseleave', () => { if (lighted == null || lighted === c.id) map?.light(null); });
      el.addEventListener('focus', () => { rove(el); map?.light(c.id); });
      el.addEventListener('blur', () => map?.light(null));
      el.addEventListener('click', () => select(c.id, { from: 'list' }));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c.id, { from: 'list' }); } });
      cards.set(c.id, el);
      return el;
    };

    // the list is one stop in the Tab order; the arrow keys move within it
    let rover = null;
    function rove(el) {
      if (rover === el) return;
      if (rover?.isConnected) rover.tabIndex = -1;
      rover = el; el.tabIndex = 0;
    }
    const firstStop = () => { if (!rover || !rover.isConnected) { const f = list.firstElementChild; if (f) rove(f); } };
    list.addEventListener('keydown', (e) => {
      const cur = e.target.closest?.('.gb-card');
      if (!cur) return;
      const go = { ArrowDown: cur.nextElementSibling, ArrowUp: cur.previousElementSibling, Home: list.firstElementChild, End: list.lastElementChild }[e.key];
      if (go === undefined) return;
      e.preventDefault();
      if (go) { rove(go); go.focus(); go.scrollIntoView({ block: 'nearest' }); }
    });

    function select(id, { from } = {}) {
      if (selected != null) cards.get(selected)?.classList.remove('on');
      selected = selected === id && from === 'list' ? null : id;
      const el = selected != null ? cards.get(selected) : null;
      el?.classList.add('on');
      // phones: if that pin is on another continent, the map moves there
      if (phone.matches && selected != null && map) {
        const nt = notes.find((n) => n.id === selected);
        const at = nt && (mineIds.has(nt.id) && youAt ? youAt : placeOf(nt.region));
        const k = at ? continentOf(at[0], at[1]) : null;
        if (k && k !== continent) moveTo(k);
      }
      map?.select(selected);
      if (el && from === 'map') el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    }

    const tally = () => {
      const places = new Set(notes.map((n) => n.region || '?'));
      roll(nNotes, Math.max(total, notes.length));
      roll(nPlaces, places.size);
      sum.querySelector('.gb-sum-w').textContent = Math.max(total, notes.length) === 1 ? ' note' : ' notes';
      sum.querySelector('.gb-sum-p').textContent = places.size === 1 ? ' place' : ' places';
    };

    const render = () => {
      cards.clear();
      list.replaceChildren(...notes.map((c) => card(c)));
      quiet.hidden = notes.length > 0;
      rover = null; firstStop();
      if (!notes.length) quiet.textContent = 'Nobody has signed yet. Be the first pin on the map.';
      more.hidden = !(total > notes.length);
      tally();
    };

    // a note that just arrived: on top of the list, without moving what you are reading
    const addNote = (c, { at = null, drop = true } = {}) => {
      if (!c || notes.some((n) => n.id === c.id)) return false;
      notes.unshift(c);
      total = Math.max(total + 1, notes.length);
      const scroller = notesCol.querySelector('.gb-scroll');
      const before = scroller.scrollHeight, top = scroller.scrollTop;
      const el = card(c, true);
      list.prepend(el);
      firstStop();
      if (top > 4) scroller.scrollTop = top + (scroller.scrollHeight - before);
      quiet.hidden = true;
      map?.add(c, { drop, at });
      tally();
      return true;
    };

    // ── reactions ──
    const rbtns = EMOJI.map((e) => {
      const n = h('span', { class: 'gr-n' });
      const b = h('button', { class: 'gb-r', type: 'button', 'aria-pressed': String(mine.has(e)), 'aria-label': `React with ${EMOJI_NAMES[e]}`, dataset: { e } }, h('span', { class: 'gr-e', 'aria-hidden': 'true', text: e }), n);
      b.addEventListener('click', () => onReact(e, b));
      reacts.append(b);
      return { e, b, n };
    });
    const paintReacts = () => {
      for (const { e, b, n } of rbtns) { b.setAttribute('aria-pressed', String(mine.has(e))); roll(n, counts[e] || 0); }
    };
    async function onReact(e, b) {
      const had = mine.has(e);
      if (had) { mine.delete(e); counts[e] = Math.max(0, (counts[e] || 1) - 1); } else { mine.add(e); counts[e] = (counts[e] || 0) + 1; }
      store.set('reacted', [...mine]);
      paintReacts();
      if (!had && !reduced()) b.querySelector('.gr-e').animate([{ transform: 'scale(1)' }, { transform: 'scale(1.32)', offset: 0.45 }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(.2,0,0,1)' });
      const fresh = await react(e);
      if (dead) return;
      if (fresh) { counts = fresh; paintReacts(); }
    }

    // ── signing ──
    const say = (text, bad = false) => {
      msg.textContent = text;
      msg.classList.toggle('bad', bad);
      body.toggleAttribute('aria-invalid', bad);
      if (text && !bad) later(() => { if (msg.textContent === text) msg.textContent = ''; }, 3200);
    };
    const onName = () => { if (!youSigned) map?.setYou(undefined, { label: name.value.trim() || 'you' }); };
    const onBody = () => {
      const rest = 400 - body.value.length;
      left.textContent = rest < 60 ? String(rest) : '';
      if (msg.classList.contains('bad')) say('');
    };
    name.addEventListener('input', onName);
    body.addEventListener('input', onBody);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = body.value.trim();
      if (text.length < 2) { say('a note needs a few words', true); body.focus(); return; }
      btn.disabled = true; btn.textContent = 'signing';
      const who = name.value.trim();
      store.set('gb-name', who);
      // notes that arrive while this POST is out wait for its answer: the one with its id is ours
      // (the server normalises text, so the body we sent is no way to recognise it)
      pending = { held: [] };
      const r = await sign(who, text, hp.value);
      if (dead) return;
      btn.disabled = false; btn.textContent = 'sign';
      const held = pending?.held || [];
      pending = null;
      const c = r.ok ? r.comment : null;
      if (c?.id != null) mineIds.add(c.id);
      for (const d of held) if (!mineIds.has(d.id)) addNote(d, { drop: true });
      if (!r.ok) { say(r.error || 'could not sign right now', true); return; }
      body.value = ''; onBody();
      if (c?.id != null) addNote(c, { at: youAt, drop: false });
      youSigned = true;
      map?.setYou(undefined, { label: who || 'you', filled: true });
      map?.sign();
      say('signed. your pin is on the map');
      const top = notesCol.querySelector('.gb-scroll');
      top.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
      if (c?.id != null) { cards.get(c.id)?.classList.add('mine'); }
    });

    // ── live: notes from other people drop in, reactions, removals ──
    const off = live.on((type, data) => {
      if (type === 'comment' && data) {
        // our own note can come back over the socket before the POST answers
        if (pending) { pending.held.push(data); return; }
        if (mineIds.has(data.id)) return;
        addNote(data, { drop: true });
      } else if (type === 'react' && data) { counts = data; reactedLive = true; paintReacts(); }
      else if (type === 'hide') {
        const id = data;
        if (booting) gone.add(String(id));
        const el = cards.get(id) || cards.get(Number(id));
        notes = notes.filter((n) => String(n.id) !== String(id));
        total = Math.max(0, total - 1);
        if (el) { el.classList.add('swap-out'); later(() => { el.remove(); firstStop(); }, 130); }
        map?.remove(id);
        tally();
      }
    });

    // ── load the book ──
    const load = async (before) => {
      if (isLocalStatic()) return { comments: [], reactions: {}, total: 0, offline: true };
      return getJSON(`/api/guestbook?limit=${PAGE}${before ? `&before=${before}` : ''}`, { timeout: 8000 });
    };
    load().then((d) => {
      if (dead) return;
      booting = false;
      // the snapshot can predate what the socket delivered while it loaded: notes that dropped in
      // stay on top, notes taken down stay gone, and newer reaction counts stand
      const all = d.comments || [];
      const got = all.filter((c) => !gone.has(String(c.id)));
      const ids = new Set(got.map((c) => String(c.id)));
      const fresh = notes.filter((n) => !ids.has(String(n.id)));
      notes = [...fresh, ...got];
      if (!reactedLive) counts = d.reactions || {};
      total = Math.max((d.total ?? all.length) + fresh.length - (all.length - got.length), notes.length);
      render(); paintReacts();
      map?.setNotes(notes);
      if (phone.matches && !youAt && notes.length) pickContinent();
      if (d.offline) { quiet.hidden = false; quiet.textContent = 'The book opens on the live site.'; btn.disabled = true; }
    }).catch(() => {
      if (dead) return;
      booting = false;
      quiet.hidden = false;
      quiet.textContent = 'The book is resting. Try again in a minute.';
    });
    more.addEventListener('click', async () => {
      const last = notes[notes.length - 1];
      if (!last) return;
      more.disabled = true;
      try {
        const d = await load(last.id);
        if (dead) return;
        const older = (d.comments || []).filter((c) => !notes.some((n) => n.id === c.id));
        notes.push(...older);
        for (const c of older) list.append(card(c));
        firstStop();
        more.hidden = !(total > notes.length) || older.length === 0;
        map?.setNotes(notes);
        tally();
      } catch { /* try again later */ }
      more.disabled = false;
    });

    // ── where you are: the Worker's rough location, or your clock's ──
    const pickContinent = () => {
      const at = youAt || (notes[0] && placeOf(notes[0].region));
      moveTo((at && continentOf(at[0], at[1])) || 'na', true);
    };
    function moveTo(k, first = false) {
      if (!CONTINENTS[k] || !map) return;
      continent = k;
      const [n, s, w, e] = CONTINENTS[k].box;
      place.textContent = CONTINENTS[k].name.toLowerCase();
      if (first || reduced()) { map.setView({ n, s, w, e }); return; }
      mapBox.classList.add('swap-out');
      later(() => { map.setView({ n, s, w, e }); mapBox.classList.remove('swap-out'); mapBox.classList.add('swap-in'); later(() => mapBox.classList.remove('swap-in'), 200); }, 130);
    }

    // canvases start on the next frame, after the room has laid out
    let raf = requestAnimationFrame(() => {
      raf = 0;
      if (dead || !ctx.cells) return;
      map = createMap(mapBox, { cells: ctx.cells, onHover: onPin, onSelect: onPick });
      map.setNotes(notes);
      map.setYou(undefined, { label: name.value.trim() || 'you' });
      if (phone.matches) pickContinent();
      whereAreYou().then((w) => {
        if (dead) return;
        youAt = w && Number.isFinite(w.lat) ? [w.lat, w.lng] : placeOfTz(live.tz);
        map.setYou(youAt || null, {});
        if (phone.matches) pickContinent();
      });
    });

    const onPhone = () => {
      setAspect();
      if (!map) return;
      if (phone.matches) pickContinent();
      else { continent = null; place.textContent = ''; map.setView(WORLD); }
    };
    phone.addEventListener('change', onPhone);
    const onKey = (e) => {
      if (e.key !== 'Escape' || selected == null) return;
      if (e.target.closest?.('input, textarea')) return;
      select(selected, { from: 'list' });
    };
    document.addEventListener('keydown', onKey);

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      off();
      phone.removeEventListener('change', onPhone);
      document.removeEventListener('keydown', onKey);
      map?.destroy();
    };
  },
};
