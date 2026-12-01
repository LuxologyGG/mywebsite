/*
 * feed.js: publications and writing. The baked copy renders at once; the live
 * feed (ORCID + Crossref + the hand-kept list, de-duplicated by the Worker,
 * plus homa.bio essays and LinkedIn posts) replaces it when it lands. A
 * source that fails live keeps its baked entries. Loaded once per visit and
 * shared by every room that asks.
 */

import { getJSON, isLocalStatic } from '../core/api.js';

let started = false, latest = null;
const subs = new Set();
const notify = () => { for (const fn of subs) { try { fn(latest); } catch (e) { console.error(e); } } };

function merge(live, baked) {
  const failed = Object.entries(live.sources || {}).filter(([, v]) => v === 'error').map(([k]) => k);
  if (!baked || !failed.length) return live;
  const have = new Set((live.writing || []).map((w) => w.url));
  const keep = (baked.writing || []).filter((w) => failed.includes(w.source) && !have.has(w.url));
  return { ...live, writing: [...(live.writing || []), ...keep] };
}

export function onFeed(fn) {
  subs.add(fn);
  if (latest) fn(latest);
  if (!started) {
    started = true;
    const baked = getJSON('/assets/data/feed-fallback.json').catch(() => null);
    baked.then((b) => { if (b && !latest) { latest = b; notify(); } });
    if (!isLocalStatic()) {
      getJSON('/api/feed', { timeout: 25000, cache: 5 * 60 * 1000 })
        .then(async (d) => { if (!d) return; latest = merge(d, await baked); notify(); })
        .catch(() => {});
    }
  }
  return () => subs.delete(fn);
}

export const writingOf = (d) => (d?.writing || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
export const papersOf = (d) => (d?.publications || []).slice().sort((a, b) => (b.year || 0) - (a.year || 0) || (b.month || 0) - (a.month || 0));
