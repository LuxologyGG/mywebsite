/*
 * api.js: the site's data layer. Every call has a timeout and a fallback, so a
 * dead API means a quieter page, never a broken one.
 */

export async function getJSON(url, { timeout = 8000, cache = 0 } = {}) {
  const key = `api:${url}`;
  if (cache) {
    try {
      const hit = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (hit && Date.now() - hit.t < cache) return hit.v;
    } catch { /* ignore */ }
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`${res.status}`);
    const v = await res.json();
    if (cache) try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* full */ }
    return v;
  } finally { clearTimeout(timer); }
}

export async function postJSON(url, body, { timeout = 8000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    return { ok: res.ok, status: res.status, data };
  } finally { clearTimeout(timer); }
}

/* a plain static server on this machine has no API; wrangler dev (ports 8787-8799) does */
export const isLocalStatic = () => /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !(+location.port >= 8787 && +location.port <= 8799);

/* The baked copy renders at once; the live feed (which can take a while on a
 * cold edge cache) replaces it when it lands. onLive receives the fresh data
 * and the baked copy. It waits for the baked copy even when the live one is
 * already sitting in this tab's cache, so it can always patch in whatever a
 * failed live source is missing. */
export async function feed(onLive) {
  const baked = getJSON('/assets/data/feed-fallback.json').catch(() => null);
  if (!isLocalStatic()) {
    getJSON('/api/feed', { timeout: 25000, cache: 5 * 60 * 1000 })
      .then(async (d) => { if (d && onLive) onLive(d, await baked); })
      .catch(() => {});
  }
  return baked;
}
