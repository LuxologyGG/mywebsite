import { preflight, fetchJson, SITE_USER_AGENT } from "../lib/http.js";
import { cacheGet, cachePut } from "../lib/cache.js";
import {
  parseOrcidWorks,
  parseCrossrefWorks,
  parseSitemapBlogUrls,
  parseBlogPosting,
  buildFeed,
 parseBlogIndexUrls } from "../lib/feed.js";
import { PUBLICATIONS } from "../data/publications.js";
import { WRITING } from "../data/writing.js";
import { LINKEDIN_POSTS } from "../data/linkedin.js";

/**
 * GET /api/feed: publications (ORCID + Crossref + hand-kept list) and writing
 * (homa.bio blog + local essays + LinkedIn list), merged and de-duplicated.
 *
 * Caching: the computed JSON lives in the Cache API for 6 hours and is served
 * stale while a refresh runs in the background. The last good per-source data
 * is also kept in KV (feed:v1), written at most once per refresh and only when
 * it changed, so a failing source falls back to its last good copy ("cached")
 * and a cold data centre has something to serve immediately.
 */

export const FEED_CACHE_KEY = "https://camr.one/__cache/feed-v1";
export const FEED_KV_KEY = "feed:v1";
const FRESH_MS = 6 * 60 * 60 * 1000;
const STALE_KEEP_SECONDS = 7 * 24 * 60 * 60;
const KV_REWRITE_MS = 24 * 60 * 60 * 1000;

const ORCID_ID = "0009-0007-9651-9681";
const ORCID_URL = `https://pub.orcid.org/v3.0/${ORCID_ID}/works`;
const CROSSREF_URL =
  `https://api.crossref.org/works?filter=orcid:${ORCID_ID}&rows=50` +
  `&select=DOI,title,container-title,published,type,author,URL`;
const SITEMAP_URL = "https://homa.bio/sitemap.xml";
const BLOG_INDEX_URL = "https://homa.bio/blog";
const INDEX_TIMEOUT_MS = 10000;
const MAX_POSTS = 24;
const API_TIMEOUT_MS = 10000;
const POST_TIMEOUT_MS = 8000;
// homa.bio builds its sitemap (~4k URLs, ~640 KB) per request; 6-9 s is normal.
// Sitemap + parallel post fetches still fit inside waitUntil's 30 s window.
const SITEMAP_TIMEOUT_MS = 20000;

const NETWORK_SOURCES = ["orcid", "crossref", "homa"];

export async function handleFeed(request, env, ctx, cors) {
  if (request.method === "OPTIONS") return preflight(cors);
  const headers = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=300" };
  const respond = (feed) => new Response(JSON.stringify(feed), { status: 200, headers });
  const inBackground = (promise) => {
    const quiet = promise.catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(quiet);
  };

  const cached = await cacheGet(FEED_CACHE_KEY);
  if (cached) {
    if (Date.now() - cached.storedAt > FRESH_MS) inBackground(refreshFeed(env));
    return respond(cached.data);
  }

  const last = await readLastGood(env);
  if (last?.feed) {
    inBackground(refreshFeed(env, last));
    return respond(last.feed);
  }

  try {
    return respond(await refreshFeed(env, last));
  } catch {
    return new Response(JSON.stringify({ error: "feed unavailable" }), {
      status: 503,
      headers: { ...headers, "cache-control": "no-store" },
    });
  }
}

async function readLastGood(env) {
  try {
    return (await env.UNIQUE_KV?.get(FEED_KV_KEY, "json")) || null;
  } catch {
    return null;
  }
}

let inflight = null;

/** Rebuilds the feed once per isolate at a time; concurrent callers share the result. */
export function refreshFeed(env, last) {
  if (!inflight) {
    inflight = rebuild(env, last).finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

async function rebuild(env, last) {
  if (last === undefined) last = await readLastGood(env);
  const results = await Promise.allSettled([fetchOrcid(), fetchCrossref(), fetchHoma()]);

  const raw = {};
  const sources = { linkedin: "ok" };
  NETWORK_SOURCES.forEach((name, i) => {
    const result = results[i];
    if (result.status === "fulfilled") {
      raw[name] = result.value;
      sources[name] = "ok";
    } else if (Array.isArray(last?.raw?.[name])) {
      raw[name] = last.raw[name];
      sources[name] = "cached";
    } else {
      raw[name] = [];
      sources[name] = "error";
    }
  });

  const feed = buildFeed({
    raw,
    sources,
    manual: PUBLICATIONS,
    local: WRITING,
    linkedin: LINKEDIN_POSTS,
  });
  await cachePut(FEED_CACHE_KEY, feed, STALE_KEEP_SECONDS);

  const fetchedSomething = NETWORK_SOURCES.some((name) => sources[name] === "ok");
  const changed = !last || JSON.stringify(last.raw) !== JSON.stringify(raw);
  const old = !last?.at || Date.now() - last.at > KV_REWRITE_MS;
  if (env.UNIQUE_KV && fetchedSomething && (changed || old)) {
    try {
      await env.UNIQUE_KV.put(FEED_KV_KEY, JSON.stringify({ at: Date.now(), raw, feed }));
    } catch {
      /* KV is the fallback, not the source of truth */
    }
  }
  return feed;
}

export async function fetchOrcid() {
  const works = parseOrcidWorks(await fetchJson(ORCID_URL, { timeoutMs: API_TIMEOUT_MS }));
  if (!works) throw new Error("unexpected ORCID payload");
  return works;
}

export async function fetchCrossref() {
  const works = parseCrossrefWorks(
    await fetchJson(CROSSREF_URL, { headers: { "user-agent": SITE_USER_AGENT }, timeoutMs: API_TIMEOUT_MS })
  );
  if (!works) throw new Error("unexpected Crossref payload");
  return works;
}

async function fetchText(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { accept: "text/html,application/xml;q=0.9,*/*;q=0.8", "user-agent": SITE_USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} responded ${res.status}`);
  return res.text();
}

/**
 * homa.bio blog posts: the blog index page (about 2 s, 190 KB) lists every
 * post; the sitemap (12 s, 640 KB, built per request) is only a fallback.
 * Then up to 24 post pages in parallel -> JSON-LD BlogPosting.
 */
export async function fetchHoma() {
  let urls = [];
  try { urls = parseBlogIndexUrls(await fetchText(BLOG_INDEX_URL, INDEX_TIMEOUT_MS), { limit: MAX_POSTS }); } catch { urls = []; }
  if (!urls.length) urls = parseSitemapBlogUrls(await fetchText(SITEMAP_URL, SITEMAP_TIMEOUT_MS), { limit: MAX_POSTS });
  const pages = await Promise.allSettled(urls.map((url) => fetchText(url, POST_TIMEOUT_MS).then((html) => parseBlogPosting(html, url))));
  const posts = pages.filter((p) => p.status === "fulfilled" && p.value).map((p) => p.value);
  // Listed posts but nothing readable means the site is broken, not empty.
  if (urls.length && !posts.length) throw new Error("no homa.bio posts could be read");
  return posts;
}
