/*
 * guestbook.js: the guestbook, the lower half of the now room (#guestbook,
 * where /guestbook lands). A pin map: every note is a pin on a world drawn in
 * characters (see guestbook/map.js), at the coarse region the Worker gave it.
 * You are a hollow pin roughly where you are; signing lifts it into the air
 * and drops it with a splash, and everyone else in the room sees your note
 * drop in with a ripple. The notes are a column beside the map; hover a note
 * and its pin hops, hover a pin and its note lights. Reactions pop.
 *
 * Signing comes first: the composer sits right under the title (#sign, where
 * /now#sign lands with the note field focused). Under it, a filter row shows
 * all the notes, the ones near you, the ones from far away, or this week's;
 * the list and the map's pins follow it, and near/far draw their distance as
 * a ring around you.
 *
 * The map is also a game: a click or tap on it anywhere that is not a pin
 * starts pin toss at once (now/toss.js), which borrows the map and hands it
 * back. A keyboard gets there through the map's play-key.
 */

import { h, ago, store, reduced, fine } from '../core/util.js';
import { getJSON, isLocalStatic } from '../core/api.js';
import { live } from '../data/live.js';
import { EMOJI, EMOJI_NAMES, mine, sign, react } from '../data/guestbook.js';
import { whereAreYou, ANN_ARBOR } from '../data/now.js';
import { fx } from '../ui/fx.js';
import { sfx } from '../ui/sfx.js';
import { kick } from '../ui/press.js';
import { createMap, aspectOf, WORLD } from './guestbook/map.js';
import { placeOf, placeOfTz, continentOf, CONTINENTS } from './guestbook/regions.js';
import { createToss, km } from './now/toss.js';

const PHONE = '(max-width: 760px)';
const PAGE = 40;
const NEAR_KM = 800, FAR_KM = 3000, WEEK_MS = 7 * 86400e3;
const HINT = 'plain words, no links. your pin lands roughly where you are.';

/* the filters: what each shows, and what an empty one says */
const FILTERS = [
  { key: 'all', label: 'all', empty: '' },
  { key: 'near', label: 'near you', short: 'near', empty: 'nobody near you yet. sign and be the first pin around here.' },
  { key: 'far', label: 'far away', short: 'far', empty: 'nobody from far away yet. tell a friend overseas.' },
  { key: 'week', label: 'this week', empty: 'a quiet week so far. be the first.' },
];

/* NumberFlow (vendored) rolls a counter between values instead of snapping */
let flowing = null;
const flow = () => (flowing ||= import('/assets/vendor/number-flow/index.mjs').then(() => true, () => false));
function roll(el, v) {
  if (v == null || el._v === v) return;
  el._v = v;
  if (el._nf) { el._nf.update(v); return; }
  el.textContent = String(v);
  flow().then((ok) => {
    if (!ok || !el.isConnected || el._nf || el._v == null) return;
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

/* a count we don't know (yet): a dot, not a number */
function blank(el) {
  if (el._v === null && !el._nf) return;
  el._v = null;
  el._nf = null;
  el.textContent = '·';
}
/* aria-invalid="true" (an empty aria-invalid reads as false) */
const invalid = (el, on) => (on ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid'));

const regionText = (r) => (r ? r.replace(/\s*,\s*/, ', ') : 'somewhere');
/* a name the map's cells can set (plain letters), for the game's target */
const plain = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9 .'-]/gi, '').trim().toLowerCase().slice(0, 14);

/*
 * Mount the guestbook into `sec` (the room's #guestbook section).
 * onBook({ total, latest }) hears about the book (the board's GUESTBOOK row).
 * Returns { play(), focusNote(), cleanup() }.
 */
export function mountGuestbook(sec, ctx, { onBook } = {}) {
  const phone = window.matchMedia(PHONE);
  let dead = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  // ── the head: the section's name, the count, and the reactions ──
  const title = h('h2', { class: 'gb-h', id: 'gb-title', text: 'guestbook' });
  const nNotes = h('b', { class: 'gb-n', text: '…' }), nPlaces = h('b', { class: 'gb-n', text: '…' });
  const sum = h('p', { class: 'gb-sum' }, nNotes, h('span', { class: 'gb-sum-w', text: ' notes' }), ' from ', nPlaces, h('span', { class: 'gb-sum-p', text: ' places' }));
  const reacts = h('div', { class: 'gb-reacts', role: 'group', 'aria-label': 'Reactions' });
  const head = h('header', { class: 'gb-head' }, h('div', { class: 'gb-titles' }, title, sum), reacts);

  // ── the composer, first thing under the title (#sign) ──
  const name = h('input', { class: 'gb-in gb-name', name: 'name', maxlength: '32', autocomplete: 'nickname', placeholder: 'name (optional)', 'aria-label': 'Your name, optional' });
  const body = h('input', { class: 'gb-in gb-body', name: 'body', maxlength: '400', autocomplete: 'off', placeholder: 'leave a note on the map', 'aria-label': 'Your note', 'aria-describedby': 'gb-hint', required: true, enterkeyhint: 'send' });
  const hp = h('input', { class: 'gb-hp', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
  const left = h('span', { class: 'gb-left', 'aria-hidden': 'true' });
  const btn = h('button', { class: 'gb-sign', type: 'submit', 'data-burst': 'big' }, 'sign');
  const bodyWrap = h('span', { class: 'gb-bodywrap' }, body, left);
  const form = h('form', { class: 'gb-form', 'aria-label': 'Sign the guestbook', novalidate: true }, name, bodyWrap, hp, btn);
  // one line under it: the rules, until there is something to say (an error, a thank-you) in their place
  const hint = h('span', { class: 'gm-hint', id: 'gb-hint', text: HINT });
  const status = h('span', { class: 'gm-say', role: 'status', 'aria-live': 'polite' });
  const msg = h('p', { class: 'gb-msg' }, hint, status);
  const signBox = h('div', { id: 'sign', class: 'gb-signbox' }, form, msg);
  name.value = store.get('gb-name', '') || '';

  // ── the filters: the list and the map's pins follow them ──
  const fbtns = FILTERS.map((f, i) => {
    const n = h('span', { class: 'gf-n', text: '·' });
    const b = h('button', { class: 'gb-f', type: 'button', role: 'radio', 'aria-checked': String(i === 0), tabindex: i === 0 ? '0' : '-1', dataset: { f: f.key } },
      // (phones show the short half of a long label; the whole one is the radio's name)
      f.short ? h('span', { class: 'gf-l', 'aria-label': f.label }, f.short, h('span', { class: 'gf-x', 'aria-hidden': 'true', text: f.label.slice(f.short.length) })) : h('span', { class: 'gf-l', text: f.label }), n);
    return { ...f, b, n };
  });
  const filters = h('div', { class: 'gb-filters', role: 'radiogroup', 'aria-label': 'Show notes' }, ...fbtns.map((x) => x.b));

  // ── the map ──
  const tip = h('div', { class: 'gb-tip', 'aria-hidden': 'true' });
  const place = h('p', { class: 'gb-place', 'aria-hidden': 'true' });
  // a keyboard's way into the game (a pointer just clicks the map)
  const playKey = h('button', { class: 'play-key', type: 'button' }, 'play pin toss');
  const mapBox = h('div', { class: 'gb-map' }, tip, place, playKey);
  const gameKey = h('li', { class: 'gk-game' }, h('i', { class: 'gk-pin', 'aria-hidden': 'true', text: '~' }), fine() ? 'click the map: pin toss' : 'tap the map: pin toss');
  const key = h('ul', { class: 'gb-key', 'aria-label': 'Map key' },
    h('li', {}, h('i', { class: 'gk-pin', 'aria-hidden': 'true', text: '▼' }), 'a note'),
    h('li', {}, h('i', { class: 'gk-pin', 'aria-hidden': 'true', text: '▽' }), 'you, roughly'),
    h('li', {}, h('i', { class: 'gk-many', 'aria-hidden': 'true', text: '3' }), 'a few, close'),
    gameKey);
  const atlas = h('figure', { class: 'gb-atlas' }, mapBox, h('figcaption', { class: 'gb-foot' }, key));

  // ── the notes ──
  const list = h('ol', { class: 'gb-list', 'aria-label': 'Notes, newest first' });
  const more = h('button', { class: 'gb-more', type: 'button', hidden: true }, 'older notes');
  const quiet = h('p', { class: 'gb-quiet', text: 'Reading the book…' });
  const emptyText = h('span');
  const emptySign = h('a', { class: 'gb-empty-a', href: '#sign' }, 'sign it', h('span', { 'aria-hidden': 'true', text: ' ↑' }));
  const empty = h('p', { class: 'gb-empty', hidden: true }, emptyText, ' ', emptySign);
  const scroller = h('div', { class: 'gb-scroll' }, quiet, empty, list, more);
  const notesCol = h('section', { class: 'gb-notes', 'aria-label': 'Notes' }, scroller);

  sec.classList.add('gb');
  sec.setAttribute('aria-labelledby', 'gb-title');
  sec.append(head, signBox, filters, h('div', { class: 'gb-main' }, atlas, notesCol));

  // ── state ──
  let notes = [], total = 0, counts = {}, youAt = null, youSigned = false;
  let selected = null, lighted = null, pending = null, filter = 'all';
  // while the book loads: notes the socket took down, and whether reaction counts moved
  let booting = true, reactedLive = false;
  // complete: the last page came back short (the whole book is in); failed: the book never opened;
  // located: the location lookup has answered (youAt can still be null: we can't tell where you are)
  let complete = false, failed = false, located = false, resting = null;
  const gone = new Set();
  const mineIds = new Set();
  const cards = new Map();

  // desktop: the whole populated world at its own proportions; phones: your continent, 40vh
  let continent = null;
  const setAspect = () => { mapBox.style.aspectRatio = phone.matches ? '' : String(aspectOf(WORLD)); };
  setAspect();

  let map = null, toss = null, wantPlay = false;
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
    const who = nt ? (nt.name || 'anonymous') : (youSigned ? (name.value.trim() || 'you') : 'you, roughly');
    const meta = nt ? `${regionText(nt.region)} · ${ago(nt.created)}` : (youSigned ? 'signed just now' : 'click to sign. your note lands here');
    const text = nt ? (nt.body.length > 110 ? `${nt.body.slice(0, 108).trimEnd()}…` : nt.body) : '';
    tip.replaceChildren(h('b', { text: who }), h('span', { class: 'gt-m', text: meta }), text ? h('span', { class: 'gt-b', text }) : '');
    const bw = mapBox.clientWidth;
    const right = hit.x > bw - 260;
    tip.style.setProperty('--x', `${Math.round(hit.x)}px`);
    tip.style.setProperty('--y', `${Math.round(hit.y)}px`);
    tip.classList.toggle('flip', right);
    tip.classList.toggle('below', hit.y < 120);
    tip.classList.add('on');
  }

  // ── which notes the filter shows ──
  const placeOfNote = (n) => (mineIds.has(n.id) && youAt ? youAt : placeOf(n.region));
  const away = (n) => { const at = placeOfNote(n); return at && youAt ? km(at, youAt) : null; };
  const SHOWS = {
    all: () => true,
    near: (n) => { const d = away(n); return d != null && d <= NEAR_KM; },
    far: (n) => { const d = away(n); return d != null && d >= FAR_KM; },
    week: (n) => Date.now() - n.created < WEEK_MS,
  };
  const shows = (n) => SHOWS[filter](n);

  // ── cards ──
  const card = (c, fresh = false) => {
    const el = h('li', { class: `gb-card${fresh ? ' swap-in' : ''}${mineIds.has(c.id) ? ' mine' : ''}`, tabindex: '-1', dataset: { id: String(c.id) } },
      h('p', { class: 'gc-who' },
        h('b', { class: 'gc-name', text: c.name || 'anonymous' }),
        h('span', { class: 'gc-meta' }, h('span', { text: regionText(c.region) }), ' · ', h('time', { datetime: new Date(c.created).toISOString(), title: new Date(c.created).toLocaleString(), text: ago(c.created) }))),
      h('p', { class: 'gc-body', text: c.body }));
    el.hidden = !shows(c);
    el.addEventListener('mouseenter', () => { map?.light(c.id); });
    el.addEventListener('mouseleave', () => { if (lighted == null || lighted === c.id) map?.light(null); });
    el.addEventListener('focus', () => { rove(el); map?.light(c.id); });
    el.addEventListener('blur', () => map?.light(null));
    el.addEventListener('click', () => select(c.id, { from: 'list' }));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(c.id, { from: 'list' }); } });
    cards.set(c.id, el);
    return el;
  };

  // the list is one stop in the Tab order; the arrow keys move within it (past the cards a filter hides)
  let rover = null;
  function rove(el) {
    if (rover === el) return;
    if (rover?.isConnected) rover.tabIndex = -1;
    rover = el; el.tabIndex = 0;
  }
  const visible = () => [...list.children].filter((el) => !el.hidden);
  const firstStop = () => {
    if (rover && rover.isConnected && !rover.hidden) return;
    if (rover?.isConnected) rover.tabIndex = -1;
    rover = null;
    const f = visible()[0];
    if (f) rove(f);
  };
  list.addEventListener('keydown', (e) => {
    const cur = e.target.closest?.('.gb-card');
    if (!cur) return;
    const vis = visible(), i = vis.indexOf(cur);
    const go = { ArrowDown: vis[i + 1] || null, ArrowUp: vis[i - 1] || null, Home: vis[0], End: vis[vis.length - 1] }[e.key];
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
      const at = nt && placeOfNote(nt);
      const k = at ? continentOf(at[0], at[1]) : null;
      if (k && k !== continent) moveTo(k);
    }
    map?.select(selected);
    if (el && from === 'map') el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
  }

  // ── the filter row: a radio group (arrows move and choose), each with its count ──
  // (a count from part of the book would be wrong: until the whole book is in, a filter shows a dot)
  const whole = () => !booting && !failed && (complete || total <= notes.length);
  const paintCounts = () => {
    for (const x of fbtns) {
      const v = x.key === 'all' ? (booting || failed ? null : Math.max(total, notes.length))
        : !whole() || ((x.key === 'near' || x.key === 'far') && !youAt) ? null
        : notes.filter(SHOWS[x.key]).length;
      if (v == null) blank(x.n); else roll(x.n, v);
    }
  };
  /* what an empty filter says: why there is nothing, and (when signing would change that) a link up */
  const emptyLine = () => {
    if (resting) return { text: 'reading the rest of the book…', sign: false };
    if ((filter === 'near' || filter === 'far') && !youAt) {
      return located ? { text: "can't tell where you are, so nothing is near or far.", sign: false } : { text: 'finding where you are…', sign: false };
    }
    return { text: FILTERS.find((x) => x.key === filter).empty, sign: true };
  };
  function setFilter(k, { focus = false } = {}) {
    if (!SHOWS[k]) return;
    const moved = k !== filter;
    filter = k;
    for (const x of fbtns) { const on = x.key === k; x.b.setAttribute('aria-checked', String(on)); x.b.tabIndex = on ? 0 : -1; }
    if (focus) fbtns.find((x) => x.key === k)?.b.focus();
    if (!moved) return;
    sec.classList.toggle('filtered', k !== 'all');
    applyFilter({ moved: true });
    if (k !== 'all') loadRest();
  }
  fbtns.forEach((x) => x.b.addEventListener('click', () => {
    setFilter(x.key);
    kick(x.n, { s: 1.25 });
    sfx.play('tick', { pitch: 0.9 + FILTERS.indexOf(x) * 0.1 });
  }));
  filters.addEventListener('keydown', (e) => {
    const i = fbtns.findIndex((x) => x.key === filter);
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: fbtns.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setFilter(fbtns[(to + fbtns.length) % fbtns.length].key, { focus: true });
  });

  /* show the cards the filter keeps, tell the map, and keep the place you were reading */
  function applyFilter({ moved = false, quiet: hush = false } = {}) {
    let n = 0;
    for (const nt of notes) { const el = cards.get(nt.id); if (!el) continue; const ok = shows(nt); if (el.hidden === ok) el.hidden = !ok; if (ok) n++; }
    const none = filter !== 'all' && !n && !booting;
    const line = none ? emptyLine() : null;
    if (line) {
      if (emptyText.textContent !== line.text) emptyText.textContent = line.text;
      emptySign.hidden = !line.sign;
    }
    empty.hidden = !line;
    firstStop();
    paintCounts();
    syncMap({ quiet: hush });
    if (!moved) return;
    // a new filter starts at its top: in the notes column (desktop), or under the filter bar (phones)
    if (phone.matches) {
      const bar = filters.getBoundingClientRect(), top = notesCol.getBoundingClientRect().top;
      if (top < bar.bottom) window.scrollBy(0, top - bar.bottom - 8);
    } else scroller.scrollTop = 0;
    if (phone.matches && map && filter !== 'all') {
      // the map goes to the continent with the most of the filter's pins, if yours has none
      const tally2 = new Map();
      for (const nt of notes) { if (!shows(nt)) continue; const at = placeOfNote(nt); const k = at && continentOf(at[0], at[1]); if (k) tally2.set(k, (tally2.get(k) || 0) + 1); }
      if (!tally2.get(continent) && tally2.size) moveTo([...tally2].sort((a, b) => b[1] - a[1])[0][0]);
    }
  }
  function syncMap({ quiet: hush = false } = {}) {
    if (!map) return;
    map.setShown(filter === 'all' ? null : notes.filter(shows).map((x) => x.id), { quiet: hush });
    map.setRing(youAt && (filter === 'near' || filter === 'far') ? { at: youAt, km: filter === 'near' ? NEAR_KM : FAR_KM } : null);
  }

  const tally = () => {
    const n = Math.max(total, notes.length);
    const places = new Set(notes.map((x) => x.region || '?'));
    roll(nNotes, n);
    roll(nPlaces, places.size);
    sum.querySelector('.gb-sum-w').textContent = n === 1 ? ' note' : ' notes';
    sum.querySelector('.gb-sum-p').textContent = places.size === 1 ? ' place' : ' places';
    paintCounts();
    onBook?.({ total: n, latest: notes[0] || null });
  };

  const render = () => {
    cards.clear();
    list.replaceChildren(...notes.map((c) => card(c)));
    quiet.hidden = notes.length > 0;
    rover = null;
    if (!notes.length) quiet.textContent = 'Nobody has signed yet. Be the first pin on the map.';
    more.hidden = !(total > notes.length);
    applyFilter({ quiet: true });
    tally();
  };

  // a note that just arrived: on top of the list, without moving what you are reading
  const addNote = (c, { at = null, drop = true, quiet: hush = false } = {}) => {
    if (!c || notes.some((n) => n.id === c.id)) return false;
    notes.unshift(c);
    total = Math.max(total + 1, notes.length);
    const before = scroller.scrollHeight, top = scroller.scrollTop;
    const el = card(c, true);
    list.prepend(el);
    if (top > 4) scroller.scrollTop = top + (scroller.scrollHeight - before);
    quiet.hidden = true;
    map?.add(c, { drop, at, quiet: hush });
    applyFilter({ quiet: true });
    tally();
    return true;
  };

  // ── reactions: they pop, and throw a few of themselves ──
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
    const em = b.querySelector('.gr-e');
    if (!had) {
      kick(b, { s: 1.2, y: -0.6 });
      if (!reduced()) em.animate([{ transform: 'scale(1) rotate(0deg)' }, { transform: 'scale(1.45) rotate(-12deg)', offset: 0.4 }, { transform: 'scale(1) rotate(0deg)' }], { duration: 420, easing: 'cubic-bezier(.3,1.3,.5,1)' });
      const r = em.getBoundingClientRect();
      fx.burst(r.left + r.width / 2, r.top + r.height / 2, { chars: [e], n: 7, size: 15, speed: 190, grav: 380 });
      fx.pop(r.left + r.width / 2, r.top - 8, '+1', { size: 14 });
      sfx.play('pop', { pitch: 0.9 + EMOJI.indexOf(e) * 0.08 });
    } else {
      kick(b, { s: 0.9 });
      sfx.play('tap', { pitch: 0.8 });
    }
    const fresh = await react(e);
    if (dead) return;
    if (fresh) { counts = fresh; paintReacts(); }
  }

  // ── signing ──
  let sayT = 0;
  const say = (text, bad = false, field = body) => {
    clearTimeout(sayT); timers.delete(sayT);
    status.textContent = text;
    msg.classList.toggle('has', !!text);
    msg.classList.toggle('bad', !!text && bad);
    invalid(name, bad && field === name);
    invalid(body, bad && field === body);
    if (text && !bad) sayT = later(() => say(''), 3600);
  };
  const onName = () => {
    if (!youSigned) map?.setYou(undefined, { label: name.value.trim() || 'you' });
    if (name.hasAttribute('aria-invalid')) say('');
  };
  const onBody = () => {
    const rest = 400 - body.value.length;
    left.textContent = rest < 60 ? String(rest) : '';
    if (body.hasAttribute('aria-invalid')) say('');
  };
  name.addEventListener('input', onName);
  body.addEventListener('input', onBody);
  const shake = (el) => {
    if (!reduced()) el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }], { duration: 320, easing: 'ease-out' });
  };

  // the moment: your pin goes up from where you are and comes down with a splash
  function landYourPin(id) {
    const splash = (p) => {
      if (dead) return;
      let at = p;
      if (!at) { const r = btn.getBoundingClientRect(); at = { x: r.left + r.width / 2, y: r.top }; }
      fx.confetti(at.x, at.y, { n: 60 });
      fx.burst(at.x, at.y, { n: 12, chars: '~·°', color: 'ink', speed: 160 });
      fx.pop(at.x, at.y - 30, 'signed!', { size: 18 });
      sfx.play('thud'); sfx.play('win', { gain: 0.8 });
      kick(nNotes, { s: 1.3 });
    };
    if (!map) { splash(null); return; }
    const r = mapBox.getBoundingClientRect();
    const seen = r.top >= 40 && r.bottom <= window.innerHeight - (phone.matches ? 64 : 0);
    if (seen || reduced()) { map.sign({ id, onLand: splash }); return; }
    mapBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
    later(() => map?.sign({ id, onLand: splash }), 600);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = body.value.trim();
    if (text.length < 2) {
      say('a note needs a few words', true); body.focus();
      shake(bodyWrap);
      return;
    }
    btn.disabled = true; btn.textContent = 'signing';
    const who = name.value.trim();
    store.set('gb-name', who);
    // notes that arrive while this POST is out wait for its answer: the one with its id is ours
    // (the server normalises text, so the body we sent is no way to recognise it)
    pending = { held: [] };
    const r = await sign(who, text, hp.value);
    if (dead) return;
    btn.disabled = false; btn.textContent = 'sign';
    // (a click on sign lost the focus when the button went quiet: it comes back to the button)
    if (document.activeElement === document.body || !document.activeElement) btn.focus({ preventScroll: true });
    const held = pending?.held || [];
    pending = null;
    const c = r.ok ? r.comment : null;
    if (c?.id != null) mineIds.add(c.id);
    for (const d of held) if (!mineIds.has(d.id)) addNote(d, { drop: true });
    if (!r.ok) {
      // the server's own words, in place; a problem with the name points at the name
      const field = /\bname\b/i.test(r.error || '') ? name : body;
      say(r.error || 'could not sign right now', true, field);
      field.focus();
      shake(field === name ? name : bodyWrap);
      sfx.play('tap', { pitch: 0.6 });
      return;
    }
    body.value = ''; onBody();
    if (phone.matches) body.blur(); // the keyboard goes, so you can watch your pin land
    // a filter that would hide your note gives way to all of them
    if (c && filter !== 'all' && !SHOWS[filter](c)) setFilter('all');
    if (c?.id != null) addNote(c, { at: youAt, drop: false, quiet: true });
    youSigned = true;
    map?.setYou(undefined, { label: who || 'you' });
    say('signed. your pin is on the map');
    scroller.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    if (c?.id != null) cards.get(c.id)?.classList.add('mine');
    landYourPin(c?.id ?? null);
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
      applyFilter({ quiet: true });
      tally();
    }
  });

  // ── load the book ──
  const load = async (before, limit = PAGE) => {
    if (isLocalStatic()) return { comments: [], reactions: {}, total: 0, offline: true };
    return getJSON(`/api/guestbook?limit=${limit}${before ? `&before=${before}` : ''}`, { timeout: 8000 });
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
    complete = all.length < PAGE;
    map?.setNotes(notes);
    render(); paintReacts();
    // the rest of the book comes in behind the first page, so the filters count all of it
    loadRest();
    if (phone.matches && !youAt && notes.length) pickContinent();
    if (d.offline) { quiet.hidden = false; quiet.textContent = 'The book opens on the live site.'; btn.disabled = true; }
  }).catch(() => {
    if (dead) return;
    booting = false;
    failed = true;
    paintCounts();
    quiet.hidden = false;
    quiet.textContent = 'The book is resting. Try again in a minute.';
  });
  const older = async (limit) => {
    const last = notes[notes.length - 1];
    if (!last) return [];
    const d = await load(last.id, limit);
    if (dead) return [];
    if ((d.comments || []).length < limit) complete = true; // a short page: that was the end of the book
    const got = (d.comments || []).filter((c) => !notes.some((n) => n.id === c.id));
    notes.push(...got);
    for (const c of got) list.append(card(c));
    return got;
  };
  more.addEventListener('click', async () => {
    more.disabled = true;
    try {
      const got = await older(PAGE);
      if (dead) return;
      more.hidden = !(total > notes.length) || got.length === 0;
      map?.setNotes(notes);
      applyFilter({ quiet: true });
      tally();
    } catch { /* try again later */ }
    more.disabled = false;
  });
  // a filter counts the whole book, not just the first page: the rest comes in behind it (a few pages at most)
  function loadRest() {
    if (resting || dead || booting || failed || whole()) return;
    resting = (async () => {
      for (let k = 0; k < 4 && !whole() && !dead; k++) if (!(await older(100)).length) break;
    })().catch(() => {}).finally(() => {
      resting = null;
      if (dead) return;
      more.hidden = !(total > notes.length) || complete;
      map?.setNotes(notes);
      applyFilter({ quiet: true });
      tally();
    });
    more.hidden = true; // (it is coming in anyway: no second reader of the same pages)
    applyFilter({ quiet: true }); // (an empty filter says the rest is on its way)
  }

  // ── where you are: the Worker's rough location, or your clock's ──
  const pickContinent = () => {
    const at = youAt || (notes[0] && placeOf(notes[0].region));
    moveTo((at && continentOf(at[0], at[1])) || 'na', true);
  };
  function moveTo(k, first = false) {
    if (!CONTINENTS[k] || !map || toss?.state !== 'idle') return;
    continent = k;
    const [n, s, w, e] = CONTINENTS[k].box;
    place.textContent = CONTINENTS[k].name.toLowerCase();
    if (first || reduced()) { map.setView({ n, s, w, e }); return; }
    mapBox.classList.add('swap-out');
    later(() => { map.setView({ n, s, w, e }); mapBox.classList.remove('swap-out'); mapBox.classList.add('swap-in'); later(() => mapBox.classList.remove('swap-in'), 200); }, 130);
  }

  // ── the game: the newest pin with a place is the target, Ann Arbor when there is none ──
  const target = () => {
    for (const n of notes) {
      const ours = mineIds.has(n.id);
      const at = ours && youAt ? youAt : placeOf(n.region);
      if (!at) continue;
      const who = plain(n.name);
      return { at, short: ours ? 'your pin' : who ? `${who}'s pin` : 'the newest pin' };
    }
    return { at: ANN_ARBOR, short: 'ann arbor' };
  };
  function play() {
    if (dead) return;
    if (!map || !toss) { wantPlay = true; return; }
    map.ready.then(() => {
      if (dead) return;
      if (toss.state === 'idle') {
        // the whole map on screen first
        const r = mapBox.getBoundingClientRect();
        const top = phone.matches ? 60 : 64, bottom = window.innerHeight - (phone.matches ? 70 : 8);
        if (r.top < top || r.bottom > bottom) mapBox.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
      }
      toss.open();
    });
  }
  playKey.addEventListener('click', () => play());
  // the map's key answers when the pointer finds open map: that is the game
  let keyKick = 0;
  const onSeaHover = () => {
    const now = performance.now();
    if (now - keyKick < 2600) return;
    keyKick = now;
    kick(gameKey, { s: 1.08 });
  };

  // /now#sign (and any link there) leaves you in the note, ready to type
  const toSign = () => location.pathname.replace(/\/+$/, '') === '/now' && location.hash === '#sign';
  const focusBody = () => { if (!dead) body.focus({ preventScroll: true }); };
  const onDocClick = (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || !sec.isConnected) return;
    let url;
    try { url = new URL(a.href, location.href); } catch { return; }
    if (url.hash === '#sign' && url.pathname.replace(/\/+$/, '') === '/now' && url.origin === location.origin) focusBody();
  };
  document.addEventListener('click', onDocClick);
  // (the router lands on #sign in the frame after the room mounts; the focus follows a frame later)
  // (only when the form is on screen: Back to /now#sign after scrolling away does not jump to an input)
  const onScreen = (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; };
  let signRaf = toSign() ? requestAnimationFrame(() => { signRaf = requestAnimationFrame(() => { signRaf = 0; if (onScreen(signBox)) focusBody(); }); }) : 0;

  // canvases start on the next frame, after the room has laid out
  let raf = requestAnimationFrame(() => {
    raf = 0;
    if (dead || !ctx.cells) return;
    map = createMap(mapBox, { cells: ctx.cells, onHover: onPin, onSelect: onPick, onSea: () => play(), onSeaHover, onYou: () => api.focusNote() });
    map.setNotes(notes);
    map.setYou(undefined, { label: name.value.trim() || 'you' });
    syncMap({ quiet: true });
    toss = createToss({ box: mapBox, map, target, onOpen: () => { tip.classList.remove('on'); } });
    if (phone.matches) pickContinent();
    whereAreYou().then((w) => {
      if (dead) return;
      located = true;
      youAt = w && Number.isFinite(w.lat) ? [w.lat, w.lng] : placeOfTz(live.tz);
      map.setYou(youAt || null, {});
      if (phone.matches) pickContinent();
      applyFilter({ quiet: true }); // near and far can count now
    });
    if (wantPlay) { wantPlay = false; play(); }
  });

  const onPhone = () => {
    setAspect();
    if (!map || toss?.state !== 'idle') return;
    if (phone.matches) pickContinent();
    else { continent = null; place.textContent = ''; map.setView(WORLD); }
  };
  phone.addEventListener('change', onPhone);
  const onKey = (e) => {
    if (e.key !== 'Escape' || selected == null || toss?.state !== 'idle') return;
    if (e.target.closest?.('input, textarea')) return;
    select(selected, { from: 'list' });
  };
  document.addEventListener('keydown', onKey);

  const api = {
    play,
    /* to the composer, ready to type (the focus first, inside the tap, so a phone's keyboard comes up) */
    focusNote() {
      focusBody();
      signBox.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
    },
    cleanup() {
      dead = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(signRaf);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      off();
      phone.removeEventListener('change', onPhone);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onDocClick);
      toss?.destroy();
      map?.destroy();
    },
  };
  return api;
}

/* still mountable on its own (rooms/index.js imports it); the now room mounts it as its #guestbook */
export default {
  id: 'guestbook', label: 'Guestbook',
  mount(sec, ctx) { return mountGuestbook(sec, ctx).cleanup; },
};
