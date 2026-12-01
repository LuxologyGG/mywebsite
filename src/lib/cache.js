/**
 * JSON caching on the Workers Cache API under synthetic keys such as
 * https://camr.one/__cache/feed-v1.
 *
 * Entries are stored with a long max-age (how long a stale copy may still be
 * served) plus an x-stored-at timestamp, and freshness is judged against a
 * separate TTL. That lets a failed upstream fall back to the last good copy.
 * The Cache API is per data centre and absent outside the Workers runtime;
 * every helper degrades to "no cache" there.
 */

const cacheStore = () => (typeof caches !== "undefined" && caches.default) || null;

/** Returns { data, storedAt } or null. */
export async function cacheGet(key) {
  const store = cacheStore();
  if (!store) return null;
  try {
    const res = await store.match(key);
    if (!res) return null;
    return { data: await res.json(), storedAt: Number(res.headers.get("x-stored-at")) || 0 };
  } catch {
    return null;
  }
}

export async function cachePut(key, data, keepSeconds) {
  const store = cacheStore();
  if (!store) return;
  try {
    await store.put(
      key,
      new Response(JSON.stringify(data), {
        headers: {
          "content-type": "application/json",
          "cache-control": `public, max-age=${Math.max(1, Math.floor(keepSeconds))}`,
          "x-stored-at": String(Date.now()),
        },
      })
    );
  } catch {
    /* caching is best-effort */
  }
}

/**
 * Fresh copy if younger than ttlMs; otherwise load() and cache the result;
 * if load() fails, the stale copy (kept up to keepSeconds) is served instead.
 * Throws only when there is neither fresh data nor a stale copy.
 *
 * @returns {Promise<{data: any, state: "fresh" | "live" | "stale"}>}
 */
export async function cachedJson({ key, ttlMs, keepSeconds, ctx, load }) {
  const hit = await cacheGet(key);
  if (hit && Date.now() - hit.storedAt < ttlMs) return { data: hit.data, state: "fresh" };
  try {
    const data = await load();
    const write = cachePut(key, data, keepSeconds);
    if (ctx?.waitUntil) ctx.waitUntil(write);
    else await write;
    return { data, state: "live" };
  } catch (err) {
    if (hit) return { data: hit.data, state: "stale" };
    throw err;
  }
}
