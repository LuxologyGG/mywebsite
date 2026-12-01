/** Small HTTP helpers shared by every route. */

/** Sent to upstream APIs that ask callers to identify themselves (Crossref, NWS, GitHub). */
export const SITE_USER_AGENT = "camr.one-site (mailto:camron@camr.one)";

export function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin || "*",
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    // The allowed origin is reflected, so caches must key on it.
    vary: "Origin",
  };
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

/** Standard preflight response. */
export function preflight(cors) {
  return new Response(null, { status: 204, headers: cors });
}

/** JSON headers that also defeat any intermediary caching. */
export function liveJsonHeaders(cors) {
  return { ...cors, "content-type": "application/json", "cache-control": "no-store" };
}

/** GET a JSON document with a timeout; throws on network errors and non-2xx. */
export async function fetchJson(url, { headers = {}, timeoutMs = 8000 } = {}) {
  const res = await fetch(url, {
    headers: { accept: "application/json", ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
  return res.json();
}

/**
 * CSRF guard for state-changing browser requests. Browsers always send Origin
 * on POSTs and WebSocket upgrades, so a missing header means a non-browser
 * client (curl, a server), which cannot be driven by a third-party page.
 * Allowed: the site's own host (covers previews served by this Worker),
 * camr.one and its subdomains, and localhost for development.
 */
export function isAllowedOrigin(origin, requestUrl) {
  if (!origin) return true;
  let o;
  try {
    o = new URL(origin);
  } catch {
    return false; // includes the opaque "null" origin
  }
  if (o.host === new URL(requestUrl).host) return true;
  const host = o.hostname;
  return (
    host === "camr.one" ||
    host.endsWith(".camr.one") ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]"
  );
}

/** Constant-time comparison of two equal-length hex digests. */
export function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Keeps only absolute http(s) URLs or root-relative paths; anything else becomes null. */
export function safeUrl(value) {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (v.startsWith("/") && !v.startsWith("//")) return v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
