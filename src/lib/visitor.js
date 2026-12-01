/**
 * Visitor context passed from the Worker to the SiteRoom Durable Object.
 *
 * The Worker is the only thing that sees the real request (CF-Connecting-IP,
 * request.cf geo, User-Agent). It forwards those to the DO in internal
 * `x-site-*` headers after deleting any copies a client tried to supply, so a
 * visitor cannot spoof their hash, location or bot status. Values are
 * URI-encoded because header values must be Latin-1 and city/region names
 * often are not ("Łódź").
 */

const PREFIX = "x-site-";

export const VISITOR_HEADERS = {
  ip: "x-site-ip",
  ua: "x-site-ua",
  city: "x-site-city",
  region: "x-site-region",
  regionCode: "x-site-region-code",
  country: "x-site-country",
  tz: "x-site-tz",
};

/** Largest request body forwarded to the DO; every room payload is tiny JSON. */
export const MAX_ROOM_BODY_BYTES = 8 * 1024;

/**
 * Builds the request sent to the Durable Object: same URL, method, headers and
 * body, minus client-supplied internal headers, plus trusted visitor context.
 * Returns null when the body is larger than MAX_ROOM_BODY_BYTES.
 */
export async function roomRequest(request) {
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) {
    if (key.toLowerCase().startsWith(PREFIX)) headers.delete(key);
  }

  const cf = request.cf || {};
  const ip =
    request.headers.get("CF-Connecting-IP") ||
    (request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
    "0.0.0.0";
  const put = (name, value) => {
    if (value == null || value === "") return;
    headers.set(name, encodeURIComponent(String(value).slice(0, 512)));
  };
  put(VISITOR_HEADERS.ip, ip);
  put(VISITOR_HEADERS.ua, request.headers.get("User-Agent"));
  put(VISITOR_HEADERS.city, cf.city);
  put(VISITOR_HEADERS.region, cf.region);
  put(VISITOR_HEADERS.regionCode, cf.regionCode);
  put(VISITOR_HEADERS.country, cf.country);
  put(VISITOR_HEADERS.tz, cf.timezone);

  const init = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_ROOM_BODY_BYTES) return null;
    init.body = body;
  }
  return new Request(request.url, init);
}

/** Reads the trusted visitor context inside the DO. City is read but never stored or sent. */
export function readVisitor(request) {
  const get = (name) => {
    const v = request.headers.get(name);
    if (!v) return null;
    try {
      return decodeURIComponent(v);
    } catch {
      return null;
    }
  };
  return {
    ip: get(VISITOR_HEADERS.ip) || "0.0.0.0",
    ua: get(VISITOR_HEADERS.ua) || "",
    city: get(VISITOR_HEADERS.city),
    region: get(VISITOR_HEADERS.region),
    regionCode: get(VISITOR_HEADERS.regionCode),
    country: get(VISITOR_HEADERS.country),
    tz: get(VISITOR_HEADERS.tz),
  };
}

/** Two-letter country code, or null for unknown/Tor/anything malformed. */
export function cleanCountry(country) {
  return typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX"
    ? country
    : null;
}

/** Region name for presence ("Michigan"); short, printable, never a city. */
export function cleanRegion(region) {
  if (typeof region !== "string") return null;
  const r = region.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return r && r.length <= 48 ? r : null;
}

/**
 * Coarse location label stored with guestbook comments: "MI, US" when the
 * region code is a short alphabetic code, otherwise just the country.
 * Never includes the city.
 */
export function regionLabel({ regionCode, country } = {}) {
  const c = cleanCountry(country);
  if (!c) return null;
  const r = typeof regionCode === "string" && /^[A-Z]{1,3}$/.test(regionCode) ? regionCode : null;
  return r ? `${r}, ${c}` : c;
}

/**
 * Canonical page identifier: path plus an optional "#section", no query
 * string, no trailing slash, at most 100 characters. Paste URLs collapse to
 * "/paste" and long hex segments are dropped, so unlisted paste links are
 * never broadcast to other visitors through presence.
 */
export function normalizePage(value) {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  const hashAt = value.indexOf("#");
  let path = (hashAt >= 0 ? value.slice(0, hashAt) : value).split("?")[0];
  const hash = hashAt >= 0 ? value.slice(hashAt + 1) : "";

  path = path.replace(/\/{2,}/g, "/");
  if (/^\/paste(?:\/|$)/i.test(path)) path = "/paste";
  path =
    path
      .split("/")
      .filter((seg) => !/^[0-9a-f]{12,}$/i.test(seg))
      .join("/") || "/";
  if (!path.startsWith("/")) path = "/" + path;
  if (!/^[A-Za-z0-9/_\-.~%]*$/.test(path)) return "/";
  if (path.length > 1) path = path.replace(/\/+$/, "") || "/";

  const section = /^[A-Za-z0-9_-]{1,40}$/.test(hash) ? hash : "";
  const page = section ? `${path}#${section}` : path;
  return page.length <= 100 ? page : "/";
}

/** The document part of a normalized page ("/#writing" -> "/"). */
export function pagePath(page) {
  return String(page || "/").split("#")[0] || "/";
}
