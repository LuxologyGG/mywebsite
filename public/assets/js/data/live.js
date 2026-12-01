/*
 * live.js: who is here. One WebSocket to the site's Durable Object carries
 * presence (each visitor's local time and which room they are in), view
 * counts, cursors and guestbook events. Rooms subscribe to what they need.
 * If the socket can't open, it falls back to polling the stats endpoint.
 */

import { getJSON, postJSON, isLocalStatic } from '../core/api.js';
import { throttle } from '../core/util.js';

const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return null; } })();
const state = { you: null, peers: new Map(), stats: {}, visitor: null, ws: null, page: '/', backoff: 0 };
const subs = new Set();
const emit = (type, data) => { for (const fn of subs) { try { fn(type, data, state); } catch (e) { console.error(e); } } };

export const live = {
  state,
  tz: TZ,
  on(fn) { subs.add(fn); return () => subs.delete(fn); },
  /* everyone, you first, each with their own clock */
  people() {
    const me = { id: state.you || 'you', tz: TZ, page: state.page, self: true };
    return [me, ...[...state.peers.values()].filter((p) => p.id !== state.you)];
  },
  count() {
    const others = [...state.peers.values()].filter((p) => p.id !== state.you).length;
    return Math.max(1, others + 1, state.ws ? 0 : state.stats.here || 0);
  },
  /* tell the room which page we are on (it relays it, so cursors stay per room) */
  setPage(path) {
    state.page = path;
    const ws = state.ws;
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'page', page: path }));
  },
};

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let ws;
  try { ws = new WebSocket(`${proto}//${location.host}/api/live`); } catch { poll(); return; }
  state.ws = ws;
  let pingT = 0;
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'hello', tz: TZ, page: state.page }));
    pingT = setInterval(() => { if (ws.readyState === 1) ws.send('{"t":"ping"}'); }, 25000);
  });
  ws.addEventListener('message', (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t === 'welcome') {
      state.backoff = 0;
      state.you = m.you?.id;
      state.peers.clear();
      for (const p of m.peers || []) state.peers.set(p.id, p);
      Object.assign(state.stats, m.stats || {});
      emit('presence'); emit('stats');
    } else if (m.t === 'join' && m.peer) { state.peers.set(m.peer.id, m.peer); emit('presence'); emit('join', m.peer); }
    else if (m.t === 'leave') { state.peers.delete(m.id); emit('presence'); emit('leave', m.id); }
    else if (m.t === 'page') { const p = state.peers.get(m.id); if (p) { p.page = m.page; emit('presence'); emit('leave', m.id); } }
    else if (m.t === 'stats') { Object.assign(state.stats, m); delete state.stats.t; emit('stats'); }
    else if (m.t === 'cur') emit('cur', m);
    else if (m.t === 'comment') emit('comment', m.comment);
    else if (m.t === 'react') emit('react', m.reactions);
    else if (m.t === 'hide') emit('hide', m.id);
  });
  const retry = (ev) => {
    clearInterval(pingT);
    state.ws = null;
    emit('presence');
    if (ev && ev.code === 1008) { poll(); return; } // refused (looks like a bot): don't hammer it
    state.backoff = Math.min(60000, (state.backoff || 3000) * 1.6);
    setTimeout(connect, state.backoff + Math.random() * 2000);
  };
  ws.addEventListener('close', retry, { once: true });
  ws.addEventListener('error', () => { try { ws.close(); } catch { /* closed */ } }, { once: true });
}

/* your cursor, as a fraction of the viewport, at most every 90ms */
const sendCursor = throttle((cx, cy) => {
  const ws = state.ws;
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ t: 'cur', x: +(cx / window.innerWidth).toFixed(4), y: +(cy / window.innerHeight).toFixed(4) }));
}, 90);

let pollT = 0;
function poll() {
  clearInterval(pollT);
  const run = async () => { try { Object.assign(state.stats, await getJSON('/api/stats', { timeout: 6000 })); emit('stats'); emit('presence'); } catch { /* offline */ } };
  run();
  pollT = setInterval(run, 45000);
}

export async function initLive(page) {
  state.page = page;
  setInterval(() => emit('tick'), 20000); // keep clocks honest
  if (isLocalStatic()) { emit('presence'); return; }
  try {
    const r = await postJSON('/api/hit', { page: '/' });
    if (r.ok && r.data) { Object.assign(state.stats, r.data); state.visitor = r.data.visitor ?? null; emit('stats'); emit('you'); }
  } catch { /* counting is best-effort */ }
  if ('WebSocket' in window) {
    window.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') sendCursor(e.clientX, e.clientY); }, { passive: true });
    connect();
  } else poll();
}
