/*
 * play/board.js: the leaderboards, one per game. A round takes a ticket as it
 * starts (a score can be posted once per ticket, and only if the round lasted
 * long enough for it: src/lib/scores.js), and the result shows the board and,
 * if you made it, a box for your name. A dead API means no board, never a
 * broken result.
 */

import { getJSON, postJSON, isLocalStatic } from '../core/api.js';

const NAME_KEY = 'board-name';
// this browser's player id: people on one network (a campus, a house) each keep their own row
let pidV = null;
function pid() {
  if (pidV) return pidV;
  try { pidV = localStorage.getItem('board-pid'); } catch { /* private mode */ }
  if (!pidV || !/^[a-f0-9]{32}$/.test(pidV)) {
    pidV = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try { localStorage.setItem('board-pid', pidV); } catch { /* private mode: one id for this visit */ }
  }
  return pidV;
}
const cache = new Map(); // game -> { t, data }
const FRESH_MS = 30e3;

/* a round begins: its ticket (or null, quietly) */
export async function ticketFor(game) {
  if (isLocalStatic()) return null;
  try {
    const r = await postJSON('/api/scores/start', { game, pid: pid() }, { timeout: 6000 });
    return r.ok ? r.data?.ticket || null : null;
  } catch { return null; }
}

/* a game's board: { top: [{ rank, name, score, you }], you, size } or null */
export async function boardFor(game, { fresh = false } = {}) {
  if (isLocalStatic()) return null;
  const hit = cache.get(game);
  if (!fresh && hit && Date.now() - hit.t < FRESH_MS) return hit.data;
  try {
    const data = await getJSON(`/api/scores?game=${encodeURIComponent(game)}&pid=${pid()}`, { timeout: 6000 });
    if (!data || !Array.isArray(data.top)) return null;
    cache.set(game, { t: Date.now(), data });
    return data;
  } catch { return hit?.data || null; }
}

/* sign the board: { ok, board } or { ok: false, error } */
export async function sign(game, ticket, score, name) {
  try {
    const r = await postJSON('/api/scores', { game, ticket, score, name, pid: pid() }, { timeout: 8000 });
    if (r.ok && r.data && Array.isArray(r.data.top)) {
      cache.set(game, { t: Date.now(), data: r.data });
      return { ok: true, board: r.data };
    }
    return { ok: false, error: r.data?.error || (r.status === 429 ? 'slow down' : 'that did not save') };
  } catch { return { ok: false, error: 'no connection' }; }
}

/* would this score make the board? (best first, size rows) */
export function makes(board, score) {
  if (!board || !(score > 0)) return false;
  const rows = board.top || [];
  return rows.length < (board.size || 10) || score > rows[rows.length - 1].score;
}

export const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
export const saveName = (name) => { try { localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ } };
