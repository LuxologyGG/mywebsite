/*
 * guestbook.js: notes and reactions. Plain text only; the Worker rejects links
 * and anything crude, and rate-limits. Live events arrive through data/live.js.
 */

import { getJSON, postJSON, isLocalStatic } from '../core/api.js';
import { store } from '../core/util.js';

export const EMOJI = ['🩸', '🧠', '🔥', '🫀', '✨', '☕'];
export const EMOJI_NAMES = { '🩸': 'blood', '🧠': 'brain', '🔥': 'fire', '🫀': 'heart', '✨': 'sparkle', '☕': 'coffee' };

export const mine = new Set(store.get('reacted', []));

export async function loadBook() {
  if (isLocalStatic()) return { comments: [], reactions: {}, offline: true };
  const d = await getJSON('/api/guestbook?limit=40', { timeout: 8000 });
  return { comments: d.comments || [], reactions: d.reactions || {} };
}

export async function sign(name, body, website) {
  if (isLocalStatic()) return { ok: false, error: 'The guestbook works on the live site.' };
  const r = await postJSON('/api/guestbook', { name, body, website }).catch(() => null);
  if (r?.ok) return { ok: true, comment: r.data?.comment };
  return { ok: false, error: r?.data?.error || 'could not sign right now' };
}

export async function react(e) {
  if (isLocalStatic()) return null;
  const r = await postJSON('/api/react', { emoji: e }).catch(() => null);
  if (r?.ok && r.data) {
    mine.clear(); (r.data.mine || []).forEach((x) => mine.add(x));
    store.set('reacted', [...mine]);
    return r.data.reactions || null;
  }
  return null;
}
