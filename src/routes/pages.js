import { escapeAttr, formatRelativeExpiry, shortDate } from "../lib/format.js";

/**
 * Routing for the site: one shell (index.html) with four rooms at real URLs,
 * plus the tools page, the algae paper and the 404.
 *
 * routeFor() is a pure decision function, so the routing table is testable
 * without the runtime; handlePage() carries the decision out against the
 * ASSETS binding. Paths that must beat a leftover static file (e.g. the old
 * public/mobile/index.html) are also listed under run_worker_first in
 * wrangler.toml, otherwise the asset would be served before this code runs.
 */

/** Permanent redirects from older routes. Matched with or without a trailing slash. */
export const REDIRECTS = {
  "/projects": "/work",
  "/contact": "/now",
  "/overview": "/resume",
  "/blog": "/writing",
  "/mobile": "/",
};

/**
 * The site is one shell with four rooms: /, /work, /writing and /now. /research,
 * /resume and /guestbook were rooms of their own and now live as sections of
 * writing, work and now; they still serve the shell, and the client lands on
 * the section (/writing#papers, /work#timeline, /now#guestbook). Every path
 * here serves the same index.html; the client draws the room.
 */
export const ROOMS = ["/", "/work", "/research", "/writing", "/resume", "/now", "/guestbook"];
const SHELL = "/index.html";

const API_EXACT = {
  "/api/upload": "upload",
  "/api/github-contributions": "github",
  "/api/feed": "feed",
  "/api/weather": "weather",
  "/api/repo": "repo",
  "/api/hit": "room",
  "/api/stats": "room",
  "/api/guestbook": "room",
  "/api/react": "room",
  "/api/scores": "room",
  "/api/scores/start": "room",
  "/api/live": "room",
};

// Prefix matches kept exactly as before for the pre-existing endpoints.
const API_PREFIXES = [
  ["/api/presence", "presence"],
  ["/api/lastfm", "lastfm"],
  ["/api/unique", "unique"],
  ["/api/ip", "ip"],
];

const TOOLS_PAGE = "/tools/index.html";

/** True when the last path segment has no file extension ("/Blog/algae/", "/about"). */
export function isPageLike(pathname) {
  const last = pathname.split("/").pop();
  return !/\.[A-Za-z0-9]{1,8}$/.test(last);
}

/**
 * Decides what a path is. Returns one of:
 *   { kind: "api", api }                         api is null for unknown /api paths
 *   { kind: "redirect", location, status }
 *   { kind: "page", asset }                      serve that HTML file with 200
 *   { kind: "tools", asset, pasteId }            tools page (+ paste OG tags)
 *   { kind: "asset", pageLike, fallback? }       static asset; a missing page-like
 *                                                path gets `fallback` or the 404 page
 */
export function routeFor(pathname) {
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (API_EXACT[pathname]) return { kind: "api", api: API_EXACT[pathname] };
    if (/^\/api\/guestbook\/[^/]+$/.test(pathname)) return { kind: "api", api: "room" };
    if (/^\/api\/scores\/[^/]+$/.test(pathname)) return { kind: "api", api: "room" };
    for (const [prefix, api] of API_PREFIXES) {
      if (pathname.startsWith(prefix)) return { kind: "api", api };
    }
    return { kind: "api", api: null };
  }

  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;

  if (Object.hasOwn(REDIRECTS, path)) {
    return { kind: "redirect", location: REDIRECTS[path], status: 301 };
  }
  if (path !== "/" && ROOMS.includes(path)) return { kind: "page", asset: SHELL };
  if (path === "/tools" || path === "/upload" || path === "/paste") {
    return { kind: "tools", asset: TOOLS_PAGE, pasteId: null };
  }
  const paste = path.match(/^\/paste\/([A-Fa-f0-9]+)$/);
  if (paste) return { kind: "tools", asset: TOOLS_PAGE, pasteId: paste[1] };

  // Old SPA blog links (/blog/<anything>) land on the writing room unless a
  // real file now lives there. Temporary, so adding such a file later works.
  if (path.startsWith("/blog/")) {
    return {
      kind: "asset",
      pageLike: true,
      fallback: { kind: "redirect", location: "/writing", status: 302 },
    };
  }
  return { kind: "asset", pageLike: isPageLike(pathname) };
}

const INLINE_404 = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found · camr.one</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         font: 16px/1.5 system-ui, sans-serif; background: #fafafa; color: #111; }
  @media (prefers-color-scheme: dark) { body { background: #111; color: #eee; } }
  main { padding: 24px; text-align: center; }
  a { color: inherit; }
</style>
</head>
<body><main><h1>404</h1><p>That page doesn't exist. <a href="/">Go home</a>.</p></main></body>
</html>`;

/**
 * Fetches an HTML file from ASSETS by its served URL ("/tools/index.html" is
 * served at "/tools/", "/404.html" at "/404" under the default
 * html_handling). A redirect between the two forms is followed once. The
 * request is a plain GET, so a conditional 304 can never stand in for a page.
 */
async function fetchHtmlAsset(env, request, file) {
  const served = file.endsWith("/index.html")
    ? file.slice(0, -"index.html".length)
    : file.replace(/\.html$/, "");
  let res = await env.ASSETS.fetch(new Request(new URL(served, request.url), { method: "GET" }));
  const location = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && location) {
    res = await env.ASSETS.fetch(new Request(new URL(location, request.url), { method: "GET" }));
  }
  return res;
}

function withStatus(request, res, status) {
  const headers = new Headers(res.headers);
  return new Response(request.method === "HEAD" ? null : res.body, { status, headers });
}

export async function notFound(request, env) {
  try {
    const res = await fetchHtmlAsset(env, request, "/404.html");
    if (res.ok) return withStatus(request, res, 404);
  } catch {
    /* fall through to the inline page */
  }
  return new Response(request.method === "HEAD" ? null : INLINE_404, {
    status: 404,
    headers: { "content-type": "text/html;charset=utf-8" },
  });
}

async function servePage(request, env, file) {
  const res = await fetchHtmlAsset(env, request, file);
  return res.ok ? withStatus(request, res, 200) : notFound(request, env);
}

/** Serves the tools page, adding Open Graph tags when the route is a single paste. */
async function serveTools(request, env, pasteId) {
  const page = await fetchHtmlAsset(env, request, TOOLS_PAGE);
  if (!page.ok) return notFound(request, env);
  if (!pasteId || request.method === "HEAD") return withStatus(request, page, 200);

  let paste;
  try {
    const pasteApiUrl = env.PASTE_API_URL || "https://camron-paste-api.onrender.com";
    // The paste API sleeps on Render's free tier; never hold the page hostage to a cold start.
    const pasteRes = await fetch(`${pasteApiUrl}/paste/${pasteId}`, { signal: AbortSignal.timeout(2500) });
    if (!pasteRes.ok) return withStatus(request, page, 200);
    paste = await pasteRes.json();
  } catch {
    return withStatus(request, page, 200);
  }

  const html = await page.text();
  const created = shortDate(paste.createdAt);
  const expiry = formatRelativeExpiry(paste.expiresAt);
  const desc = created ? `Created ${created} · ${expiry}` : "A paste on camr.one";

  const ogTags =
    `<meta name="theme-color" content="#ffffff">\n` +
    `  <meta property="og:title" content="camr.one paste">\n` +
    `  <meta property="og:description" content="${escapeAttr(desc)}">\n` +
    `  <meta property="og:type" content="website">`;

  return new Response(html.replace("</head>", `  ${ogTags}\n</head>`), {
    headers: { "content-type": "text/html;charset=utf-8" },
  });
}

/** Handles every non-API request according to routeFor(). */
export async function handlePage(request, env, url, route = routeFor(url.pathname)) {
  const readable = request.method === "GET" || request.method === "HEAD";

  if (route.kind === "redirect") {
    return Response.redirect(new URL(route.location, url.origin).toString(), route.status);
  }
  if (route.kind === "page" && readable) return servePage(request, env, route.asset);
  if (route.kind === "tools" && readable) return serveTools(request, env, route.pasteId);

  const asset = await env.ASSETS.fetch(request);
  if (asset.status === 404 && readable && route.pageLike) {
    if (route.fallback?.kind === "redirect") {
      return Response.redirect(new URL(route.fallback.location, url.origin).toString(), route.fallback.status);
    }
    return notFound(request, env);
  }
  return asset;
}
