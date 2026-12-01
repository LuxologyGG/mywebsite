/** Rate limiting, as pure functions plus a tiny in-memory limiter. */

export const COMMENT_MIN_GAP_MS = 60 * 1000;
export const COMMENT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const COMMENT_DAILY_MAX = 10;

/**
 * Guestbook limit: one post per minute and ten per rolling 24 hours.
 *
 * @param {number[]} recent creation times (ms) of this visitor's earlier posts
 * @param {number} now current time (ms)
 * @returns {{ok: true} | {ok: false, error: string, retryAfter: number}} retryAfter in seconds
 */
export function checkCommentRate(
  recent,
  now,
  { minGapMs = COMMENT_MIN_GAP_MS, windowMs = COMMENT_WINDOW_MS, max = COMMENT_DAILY_MAX } = {}
) {
  const inWindow = (recent || [])
    .filter((t) => Number.isFinite(t) && now - t < windowMs)
    .sort((a, b) => a - b);

  const last = inWindow[inWindow.length - 1];
  if (last !== undefined && now - last < minGapMs) {
    return {
      ok: false,
      error: "one comment a minute, please",
      retryAfter: Math.max(1, Math.ceil((minGapMs - (now - last)) / 1000)),
    };
  }
  if (inWindow.length >= max) {
    // The post that has to age out before another one is allowed.
    const oldest = inWindow[inWindow.length - max];
    return {
      ok: false,
      error: "that's the daily limit, come back tomorrow",
      retryAfter: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }
  return { ok: true };
}

/** True when a page view should count: no earlier hit on that page within the cooldown. */
export function shouldCountView(lastHitAt, now, cooldownMs) {
  return lastHitAt == null || now - lastHitAt >= cooldownMs;
}

/**
 * Sliding-window limiter held in memory. It resets when the Durable Object is
 * evicted, which is fine for its job: capping bursts from one visitor so a
 * script cannot burn the free plan's daily SQL write allowance.
 */
export class SlidingLimiter {
  constructor(max, windowMs, maxKeys = 2000) {
    this.max = max;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
    this.hits = new Map();
  }

  /** Records an attempt; returns false when the key is over its limit. */
  take(key, now = Date.now()) {
    const recent = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.delete(key); // re-insert so Map order tracks recency
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value);
    return true;
  }
}
