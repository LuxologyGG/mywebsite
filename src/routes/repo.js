import { json, preflight, fetchJson, safeUrl, SITE_USER_AGENT } from "../lib/http.js";
import { cachedJson } from "../lib/cache.js";
import { isCleanText } from "../lib/profanity.js";

export const REPO_CACHE_KEY = "https://camr.one/__cache/repo-v1";
const COMMITS_URL = "https://api.github.com/repos/LuxologyGG/mywebsite/commits?per_page=1";
const FRESH_MS = 60 * 60 * 1000;
const STALE_KEEP_SECONDS = 7 * 24 * 60 * 60;

/** Latest commit on the default branch -> { sha, message, date, url }; null if unusable. */
export function fromCommits(data) {
  const commit = Array.isArray(data) ? data[0] : null;
  if (typeof commit?.sha !== "string") return null;
  const firstLine = String(commit.commit?.message || "").split("\n")[0].trim().slice(0, 160);
  return {
    sha: commit.sha.slice(0, 7),
    message: firstLine && isCleanText(firstLine) ? firstLine : null,
    date: commit.commit?.committer?.date || commit.commit?.author?.date || null,
    url: safeUrl(commit.html_url),
  };
}

/**
 * GET /api/repo: the site's latest commit ("last updated" footer).
 * Unauthenticated GitHub API calls are limited per egress IP (shared on
 * Cloudflare), so results are cached for an hour and an optional GITHUB_TOKEN
 * secret is used when set. Failures answer { sha: null }.
 */
export async function handleRepo(request, env, ctx, cors) {
  if (request.method === "OPTIONS") return preflight(cors);
  const headers = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=600" };
  try {
    const { data } = await cachedJson({
      key: REPO_CACHE_KEY,
      ttlMs: FRESH_MS,
      keepSeconds: STALE_KEEP_SECONDS,
      ctx,
      load: async () => {
        const auth = env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {};
        const latest = fromCommits(
          await fetchJson(COMMITS_URL, {
            headers: {
              accept: "application/vnd.github+json",
              "x-github-api-version": "2022-11-28",
              "user-agent": SITE_USER_AGENT,
              ...auth,
            },
          })
        );
        if (!latest) throw new Error("no commits");
        return latest;
      },
    });
    return json(data, 200, headers);
  } catch {
    return json({ sha: null }, 200, { ...headers, "cache-control": "no-store" });
  }
}
