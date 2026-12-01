/**
 * camr.one Cloudflare Worker.
 *
 * Dispatches the JSON APIs, forwards the live/stateful ones (views, guestbook,
 * reactions, presence socket) to the SiteRoom Durable Object, and handles page
 * routing for the multi-page site: redirects from old routes, a few page
 * aliases, and a real 404 page. Everything else falls through to static assets.
 */

import { corsHeaders, json, preflight, liveJsonHeaders } from "./lib/http.js";
import { handlePresence } from "./routes/presence.js";
import { handleLastFm } from "./routes/lastfm.js";
import { handleUnique } from "./routes/unique.js";
import { handleIp } from "./routes/ip.js";
import { handleUpload } from "./routes/upload.js";
import { handleGithubContributions } from "./routes/github.js";
import { handleFeed } from "./routes/feed.js";
import { handleWeather } from "./routes/weather.js";
import { handleRepo } from "./routes/repo.js";
import { handleRoom } from "./routes/room.js";
import { routeFor, handlePage } from "./routes/pages.js";

export { SiteRoom } from "./room.js";

function handleApi(api, request, env, ctx, url, cors) {
  switch (api) {
    case "presence":
      return handlePresence(request, env, ctx, cors);
    case "lastfm":
      return handleLastFm(request, env, cors);
    case "unique":
      return handleUnique(request, env, url, cors);
    case "ip":
      return handleIp(request, env, url, cors);
    case "upload":
      return handleUpload(request, env, cors);
    case "github":
      return handleGithubContributions(request, cors, ctx);
    case "feed":
      return handleFeed(request, env, ctx, cors);
    case "weather":
      return handleWeather(request, ctx, cors);
    case "repo":
      return handleRepo(request, env, ctx, cors);
    case "room":
      return handleRoom(request, env, cors);
    default:
      if (request.method === "OPTIONS") return preflight(cors);
      return json({ error: "not found" }, 404, liveJsonHeaders(cors));
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const route = routeFor(url.pathname);
    if (route.kind !== "api") return handlePage(request, env, url, route);

    const cors = corsHeaders(request.headers.get("Origin"));
    try {
      return await handleApi(route.api, request, env, ctx, url, cors);
    } catch (err) {
      console.error(`${url.pathname}:`, err?.message || err);
      return json({ error: "internal error" }, 500, liveJsonHeaders(cors));
    }
  },
};
