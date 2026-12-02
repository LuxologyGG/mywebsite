import { json, preflight, liveJsonHeaders, isAllowedOrigin } from "../lib/http.js";
import { roomRequest } from "../lib/visitor.js";

/**
 * Forwards /api/hit, /api/stats, /api/guestbook[/:id], /api/react,
 * /api/scores[/start|/:id] and /api/live to the single SiteRoom Durable Object.
 *
 * The Worker answers preflights itself (no DO wake-up), refuses cross-site
 * writes and socket upgrades, strips client-supplied x-site-* headers and adds
 * the trusted visitor context. JSON responses get CORS and no-store here;
 * WebSocket upgrades (101) are passed through untouched.
 */
export async function handleRoom(request, env, cors) {
  if (request.method === "OPTIONS") return preflight(cors);
  const headers = liveJsonHeaders(cors);

  const upgrade = (request.headers.get("upgrade") || "").toLowerCase() === "websocket";
  const writes = request.method !== "GET" && request.method !== "HEAD";
  if ((writes || upgrade) && !isAllowedOrigin(request.headers.get("Origin"), request.url)) {
    return json({ error: "forbidden origin" }, 403, headers);
  }
  if (!env.SITE) return json({ error: "live features are not configured" }, 503, headers);

  const forwarded = await roomRequest(request);
  if (!forwarded) return json({ error: "body too large" }, 413, headers);

  let res;
  try {
    res = await env.SITE.get(env.SITE.idFromName("site")).fetch(forwarded);
  } catch {
    return json({ error: "room unavailable" }, 503, headers);
  }
  if (res.status === 101 || res.webSocket) return res;

  const out = new Response(res.body, res);
  for (const [key, value] of Object.entries(headers)) out.headers.set(key, value);
  return out;
}
