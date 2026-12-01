import { json, preflight, fetchJson, SITE_USER_AGENT } from "../lib/http.js";
import { cachedJson } from "../lib/cache.js";

const GITHUB_USERNAME = "LuxologyGG";

export const CONTRIBUTIONS_CACHE_KEY = "https://camr.one/__cache/github-contributions-v1";
const CONTRIBUTIONS_API = `https://github-contributions-api.jogruber.de/v4/${GITHUB_USERNAME}?y=last`;
const FRESH_MS = 6 * 60 * 60 * 1000;
const STALE_KEEP_SECONDS = 7 * 24 * 60 * 60;

/**
 * GET /api/github-contributions -> { total, contributions: [{date, level, count}] }.
 *
 * GitHub now answers the unauthenticated contributions-calendar scrape with
 * 403, so a public JSON mirror of the calendar is the primary source and the
 * scrape is kept as a fallback. Results are cached for 6 hours (stale copies
 * up to a week are served if both sources fail); a total failure still
 * degrades to an empty graph rather than an error the page has to handle.
 */
export async function handleGithubContributions(request, cors, ctx) {
  if (request.method === "OPTIONS") return preflight(cors);

  const headers = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=3600" };
  try {
    const { data } = await cachedJson({
      key: CONTRIBUTIONS_CACHE_KEY,
      ttlMs: FRESH_MS,
      keepSeconds: STALE_KEEP_SECONDS,
      ctx,
      load: loadContributions,
    });
    return json(data, 200, headers);
  } catch {
    return json({ total: 0, contributions: [] }, 200, { ...cors, "cache-control": "no-store" });
  }
}

async function loadContributions() {
  try {
    const mirrored = fromContributionsApi(await fetchJson(CONTRIBUTIONS_API));
    if (mirrored?.contributions.length) return mirrored;
  } catch {
    /* fall back to the scrape */
  }
  const res = await fetch(`https://github.com/users/${GITHUB_USERNAME}/contributions`, {
    headers: { "user-agent": SITE_USER_AGENT, accept: "text/html" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`GitHub responded ${res.status}`);
  const scraped = parseContributionsHtml(await res.text());
  if (!scraped.contributions.length) throw new Error("empty contributions calendar");
  return scraped;
}

/** github-contributions-api.jogruber.de v4 payload -> response shape; null if unusable. */
export function fromContributionsApi(data) {
  if (!data || !Array.isArray(data.contributions)) return null;
  const contributions = data.contributions
    .filter((c) => typeof c?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.date))
    .map((c) => ({
      date: c.date,
      level: Math.min(4, Math.max(0, Number.parseInt(c.level, 10) || 0)),
      count: Math.max(0, Number.parseInt(c.count, 10) || 0),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const reported = data.total?.lastYear;
  const total = Number.isFinite(reported) ? reported : contributions.reduce((sum, c) => sum + c.count, 0);
  return { total, contributions };
}

/**
 * Parses GitHub's contributions-calendar HTML: each day is a
 * <td data-date=...>, and its count lives in a matching <tool-tip>.
 */
export function parseContributionsHtml(html) {
  const totalMatch = html.match(/([\d,]+)\s+contributions?\s+in the last year/i);
  const total = totalMatch ? parseInt(totalMatch[1].replace(/,/g, ""), 10) : 0;

  const cells = {};
  const tdTags = html.match(/<td[^>]+data-date[^>]+>/gi) || [];
  for (const tag of tdTags) {
    const idMatch = tag.match(/id="(contribution-day-component-[\d]+-[\d]+)"/);
    const dateMatch = tag.match(/data-date="(\d{4}-\d{2}-\d{2})"/);
    const levelMatch = tag.match(/data-level="(\d)"/);
    if (dateMatch) {
      const id = idMatch ? idMatch[1] : dateMatch[1];
      cells[id] = {
        date: dateMatch[1],
        level: levelMatch ? parseInt(levelMatch[1], 10) : 0,
        count: 0,
      };
    }
  }

  const tipRegex =
    /<tool-tip[^>]+for="(contribution-day-component-[\d]+-[\d]+)"[^>]*>([^<]+)<\/tool-tip>/gi;
  let m;
  while ((m = tipRegex.exec(html)) !== null) {
    const countMatch = m[2].match(/^(\d+)\s+contribution/);
    if (countMatch && cells[m[1]]) cells[m[1]].count = parseInt(countMatch[1], 10);
  }

  const contributions = Object.values(cells).sort((a, b) => a.date.localeCompare(b.date));
  return { total, contributions };
}
