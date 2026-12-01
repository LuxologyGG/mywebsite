/*
 * live.js: who is here. One WebSocket to the site's Durable Object carries
 * presence (with each visitor's local time), view counts, other people's
 * cursors (drawn into the field as small red reticles), and guestbook events.
 * If the socket can't open, it falls back to polling the stats endpoint.
 */

import { $, $$, h, nf, clock, tzAbbr, throttle } from '../core/util.js';
import { getJSON, postJSON, isLocalStatic } from '../core/api.js';

const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })();
const state = { you: null, peers: new Map(), stats: {}, visitor: null, ws: null, field: null };

const shortRegion = (p) => (p.region ? `${p.region}${p.country && p.country !== 'US' ? `, ${p.country}` : ''}` : p.country || '');

function renderPresence() {
  const peers = [...state.peers.values()];
  const others = peers.filter((p) => p.id !== state.you).length;
  // you plus everyone else on a socket; the room's own count wins if it knows more
  const n = Math.max(1, others + 1, state.ws ? 0 : state.stats.here || 0);
  // only touch the live-region count when it changes, so screen readers hear arrivals, not the clock
  $$('[data-here]').forEach((el) => { if (el.textContent !== String(n)) el.textContent = n; });
  const big = $('[data-here-big]'); if (big) big.innerHTML = `${n}<small>${n === 1 ? 'visitor' : 'visitors'}</small>`;
  const ih = $('[data-i-here]'); if (ih) ih.textContent = n;
  const ihs = $('[data-i-here-s]'); if (ihs) ihs.textContent = n === 1 ? 'just you, for now' : `you and ${n - 1} other${n === 2 ? '' : 's'}`;
  // chips: your clock first, then others in their own time zones
  const chips = $('[data-chips]');
  const who = $('[data-who]');
  const mine = { id: state.you || 'you', tz: TZ, self: true };
  const list = [mine, ...peers.filter((p) => p.id !== state.you)];
  if (chips) {
    chips.innerHTML = '';
    list.slice(0, 4).forEach((p) => chips.append(h('span', { class: `chip${p.self ? ' you' : ''}${p.enter ? ' enter' : ''}`, title: p.self ? 'Your local time' : `A visitor${shortRegion(p) ? ` in ${shortRegion(p)}` : ''}, their local time` }, clock(p.tz || TZ))));
    if (list.length > 4) chips.append(h('span', { class: 'chip', text: `+${list.length - 4}` }));
  }
  if (who) {
    who.innerHTML = '';
    list.slice(0, 8).forEach((p) => who.append(h('span', { class: `chip${p.self ? ' you' : ''}` }, `${clock(p.tz || TZ)} ${p.self ? 'you' : shortRegion(p) || tzAbbr(p.tz)}`)));
  }
  for (const p of peers) p.enter = false;
}

function renderStats(s) {
  Object.assign(state.stats, s || {});
  const st = state.stats;
  const set = (sel, v) => $$(sel).forEach((el) => {
    if (el.tagName === 'NUMBER-FLOW') {
      el.textContent = nf(v); // shown until the element upgrades
      customElements.whenDefined('number-flow').then(() => el.update?.(v));
    } else el.textContent = nf(v);
  });
  if (st.views != null) { set('[data-views]', st.views); set('[data-i-views]', st.views); }
  if (st.uniques != null) { set('[data-uniques]', st.uniques); set('[data-i-uniques]', st.uniques); }
  if (st.today != null) set('[data-today]', st.today);
  renderPresence();
}

function renderYou(n) {
  if (!n) return;
  state.visitor = n;
  const you = $('[data-you]'); if (you) you.innerHTML = `You are visitor <b>#${nf(n)}</b>`;
  const iy = $('[data-i-you]'); if (iy) iy.textContent = `#${nf(n)}`;
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws;
  try { ws = new WebSocket(`${proto}//${location.host}/api/live`); } catch { return poll(); }
  state.ws = ws;
  const wsState = $('[data-ws-state]');
  let pingT = 0;
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'hello', tz: TZ, page: location.pathname }));
    pingT = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"ping"}'); }, 25000);
    wsState?.classList.add('on');
  });
  ws.addEventListener('message', (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'welcome') {
      state.backoff = 0;
      state.you = m.you?.id;
      state.peers.clear();
      for (const p of m.peers || []) state.peers.set(p.id, p);
      renderStats(m.stats);
    } else if (m.t === 'join' && m.peer) { m.peer.enter = true; state.peers.set(m.peer.id, m.peer); renderPresence(); }
    else if (m.t === 'leave') { state.peers.delete(m.id); state.field?.dropPeer(m.id); renderPresence(); }
    else if (m.t === 'stats') renderStats(m);
    else if (m.t === 'cur' && state.field) {
      const p = state.peers.get(m.id);
      const docH = document.documentElement.scrollHeight;
      const vy = (m.y * docH - window.scrollY) / window.innerHeight;
      if (vy > -0.1 && vy < 1.1) state.field.setPeer(m.id, m.x, vy, p ? clock(p.tz) : '');
    } else if (m.t === 'comment') window.dispatchEvent(new CustomEvent('live:comment', { detail: m.comment }));
    else if (m.t === 'react') window.dispatchEvent(new CustomEvent('live:react', { detail: m.reactions }));
    else if (m.t === 'hide') window.dispatchEvent(new CustomEvent('live:hide', { detail: m.id })); // a note was moderated away
  });
  const retry = (ev) => {
    clearInterval(pingT);
    wsState?.classList.remove('on');
    state.ws = null;
    if (ev && ev.code === 1008) { poll(); return; } // refused (e.g. looks like a bot): don't hammer it
    state.backoff = Math.min(60000, (state.backoff || 3000) * 1.6);
    setTimeout(connect, state.backoff + Math.random() * 2000);
  };
  ws.addEventListener('close', retry, { once: true });
  ws.addEventListener('error', () => { try { ws.close(); } catch { /* closed */ } }, { once: true });
}

/* Your cursor, as a fraction of the page, to whichever socket is open. One
 * listener for the page's lifetime (not one per reconnect), and the layout
 * read happens at the throttled rate, not on every pointer event. */
const sendCursor = throttle((cx, cy) => {
  const ws = state.ws;
  if (!ws || ws.readyState !== 1) return;
  const docH = document.documentElement.scrollHeight || 1;
  ws.send(JSON.stringify({ t: 'cur', x: +(cx / window.innerWidth).toFixed(4), y: +((cy + window.scrollY) / docH).toFixed(4) }));
}, 90);
function watchCursor() {
  window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') sendCursor(e.clientX, e.clientY); }, { passive: true });
}

let pollT = 0;
function poll() {
  clearInterval(pollT);
  const run = async () => { try { renderStats(await getJSON('/api/stats', { timeout: 6000 })); } catch { /* offline */ } };
  run();
  pollT = setInterval(run, 45000);
}

export async function initLive(field) {
  state.field = field;
  renderPresence();
  setInterval(renderPresence, 20000); // keep the clocks honest
  if (isLocalStatic()) return;
  try {
    const r = await postJSON('/api/hit', { page: location.pathname });
    if (r.ok && r.data) { renderStats(r.data); renderYou(r.data.visitor); }
  } catch { /* counting is best-effort */ }
  if ('WebSocket' in window) { watchCursor(); connect(); } else poll();
}
