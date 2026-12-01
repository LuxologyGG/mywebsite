/**
 * Pure helpers behind GET /api/feed.
 *
 * They turn ORCID, Crossref and homa.bio payloads (plus the hand-kept lists in
 * src/data/) into one publication list and one writing list, merge duplicates
 * across sources and pick a canonical version of each work. There is no I/O
 * here; test/feed.test.mjs runs these against real payload shapes.
 */

import { safeUrl } from "./http.js";

/** Matches the site owner in author lists. */
export const OWNER = /farjami/i;

// ------------------------------------------------------------------ types

const TYPE_RANK = {
  "journal-article": 0,
  "case-report": 1,
  abstract: 2,
  presentation: 3,
  preprint: 4,
  "working-paper": 5,
  other: 5,
};

/** Canonical preference: journal article > case report > abstract > presentation > preprint > other. */
export function typeRank(type) {
  return TYPE_RANK[type] ?? 5;
}

const TYPE_LABEL = {
  "journal-article": "Journal article",
  "case-report": "Case report",
  abstract: "Abstract",
  presentation: "Presentation",
  preprint: "Preprint",
  "working-paper": "Working paper",
  other: "Version",
};

const ORCID_TYPES = {
  "journal-article": "journal-article",
  preprint: "preprint",
  "working-paper": "working-paper",
  "conference-abstract": "abstract",
  "conference-poster": "presentation",
  "conference-presentation": "presentation",
  "lecture-speech": "presentation",
};

const CROSSREF_TYPES = {
  "journal-article": "journal-article",
  "posted-content": "preprint",
  report: "working-paper",
};

// Crossref also lists peer reviews a person wrote and sub-parts of works; neither is a publication.
const SKIP_CROSSREF_TYPES = new Set(["peer-review", "component"]);

// Versions of one work that are the same kind of output. A DOI-less entry is
// folded into a DOI'd version of the same family instead of being listed as a
// separate, link-less version.
const FAMILY = {
  "journal-article": "record",
  "case-report": "record",
  abstract: "abstract",
  presentation: "talk",
  preprint: "preprint",
  "working-paper": "preprint",
  other: "preprint",
};
const family = (type) => FAMILY[type] || "preprint";

// Two different publications of record are never versions of one another.
const RECORD_TYPES = new Set(["journal-article", "case-report"]);

// Preprint servers and repositories that leave the venue blank.
const DOI_VENUES = {
  "10.22541": "Authorea",
  "10.6084": "figshare",
  "10.20944": "Preprints.org",
  "10.1101": "bioRxiv",
  "10.21203": "Research Square",
  "10.31219": "OSF Preprints",
  "10.2139": "SSRN",
  "10.48550": "arXiv",
  "10.5281": "Zenodo",
  "10.31234": "PsyArXiv",
  "10.26434": "ChemRxiv",
  "10.36227": "TechRxiv",
};

export function venueFromDoi(doi) {
  return (doi && DOI_VENUES[doi.split("/")[0]]) || null;
}

// ------------------------------------------------------------------- text

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[e.toLowerCase()] ?? match;
  });
}

/** Plain-text title: markup (Crossref uses <i>, <sub>, MathML) and entities removed. */
export function cleanTitle(value) {
  if (typeof value !== "string") return "";
  return decodeEntities(value.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .replace(/\s+([:,.;?!])/g, "$1")
    .trim();
}

const STOPWORDS = new Set(
  (
    "a an the of in on for and or to with from by at as is are be its into via vs versus " +
    "about than after under over between among within without"
  ).split(" ")
);

/** Lowercase, accent-free, punctuation-free title words minus stopwords. */
export function titleTokens(title) {
  return cleanTitle(title)
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t));
}

export function jaccard(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const t of A) if (B.has(t)) shared++;
  return shared / (A.size + B.size - shared);
}

// Lead segments that say what kind of paper it is rather than what it is about.
const GENERIC_LEADS = new Set([
  "case report", "case series", "brief report", "research letter", "letter editor",
  "systematic review", "narrative review", "literature review", "scoping review", "review article",
  "original article", "original research", "research article", "short communication",
  "clinical image", "study protocol", "meeting abstract", "conference abstract",
]);

/**
 * Normalized words before the first ":" (the whole title when there is none),
 * when that segment has at least two meaningful words and is not generic.
 * "Living Machines: Algae-Based ..." -> "living machines".
 */
export function leadSegment(title) {
  const t = cleanTitle(title);
  const colon = t.indexOf(":");
  const words = titleTokens(colon >= 0 ? t.slice(0, colon) : t);
  const key = words.join(" ");
  return words.length >= 2 && !GENERIC_LEADS.has(key) ? key : null;
}

/** Title keys used for matching, computed once per record. */
function matchKeys(c) {
  return { doi: c.doi, type: c.type, tokens: titleTokens(c.title), lead: leadSegment(c.title) };
}

function sameWorkKeys(a, b) {
  if (a.doi && b.doi && a.doi === b.doi) return true;
  if (a.doi && b.doi && RECORD_TYPES.has(a.type) && RECORD_TYPES.has(b.type)) return false;
  if (jaccard(a.tokens, b.tokens) >= 0.6) return true;
  return a.lead !== null && a.lead === b.lead;
}

/** True when two candidates are versions of the same work. */
export function sameWork(a, b) {
  return sameWorkKeys(matchKeys(a), matchKeys(b));
}

export function normalizeDoi(value) {
  if (typeof value !== "string") return null;
  const doi = value
    .trim()
    .toLowerCase()
    .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "");
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null;
}

export function slugify(value, max = 80) {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= max) return slug || "item";
  const cut = slug.slice(0, max);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 20 ? cut.slice(0, lastDash) : cut).replace(/-+$/, "");
}

function toInt(value) {
  const n = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** "2026-09-03" from an ISO date or datetime string, else null. */
export function isoDate(value) {
  if (typeof value !== "string") return null;
  const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function readMinutes(words) {
  return words && words > 0 ? Math.max(1, Math.ceil(words / 230)) : null;
}

const dateValue = (p) => (p.year || 0) * 10000 + (p.month || 0) * 100 + (p.day || 0);

// ------------------------------------------------------------- candidates

/** One source's view of one version of a work. */
function candidate(fields) {
  const month = toInt(fields.month);
  const authors = Array.isArray(fields.authors)
    ? fields.authors.map((a) => cleanTitle(String(a ?? ""))).filter(Boolean)
    : [];
  return {
    title: cleanTitle(fields.title),
    venue: cleanTitle(fields.venue || "") || null,
    type: TYPE_RANK[fields.type] !== undefined ? fields.type : "other",
    doi: normalizeDoi(fields.doi),
    url: safeUrl(fields.url),
    year: toInt(fields.year),
    month: month >= 1 && month <= 12 ? month : null,
    day: toInt(fields.day),
    authors,
    role: fields.role || null,
    note: fields.note || null,
    source: [fields.source],
  };
}

function doiFromExternalIds(externalIds) {
  const ids = externalIds?.["external-id"];
  if (!Array.isArray(ids)) return null;
  for (const id of ids) {
    if (id?.["external-id-type"] !== "doi") continue;
    const rel = id["external-id-relationship"];
    if (rel && rel !== "self") continue; // "version-of"/"part-of" point at other works
    const doi = normalizeDoi(id["external-id-normalized"]?.value || id["external-id-value"]);
    if (doi) return doi;
  }
  return null;
}

/**
 * ORCID /works summary -> candidates. ORCID groups the same work from several
 * sources (Crossref, the publisher, figshare...); each group is folded into one
 * record using the most complete date and the best-ranked type.
 * Returns null when the payload is not an ORCID works document.
 */
export function parseOrcidWorks(json) {
  if (!json || !Array.isArray(json.group)) return null;
  const out = [];
  for (const group of json.group) {
    const summaries = Array.isArray(group?.["work-summary"]) ? group["work-summary"] : [];
    const groupDoi = doiFromExternalIds(group?.["external-ids"]);
    const parts = summaries
      .map((s) => {
        const date = s?.["publication-date"] || {};
        return {
          title: cleanTitle(s?.title?.title?.value),
          venue: cleanTitle(s?.["journal-title"]?.value || "") || null,
          type: ORCID_TYPES[s?.type] || "other",
          doi: doiFromExternalIds(s?.["external-ids"]) || groupDoi,
          url: s?.url?.value || null,
          year: toInt(date.year?.value),
          month: toInt(date.month?.value),
          day: toInt(date.day?.value),
        };
      })
      .filter((p) => p.title);
    if (!parts.length) continue;

    const first = (field) => parts.map((p) => p[field]).find((v) => v != null && v !== "") ?? null;
    const dated = parts.filter((p) => p.year);
    const date = dated.find((p) => p.month && p.day) || dated.find((p) => p.month) || dated[0] || {};
    const type = parts.map((p) => p.type).sort((a, b) => typeRank(a) - typeRank(b))[0];
    out.push(
      candidate({
        title: parts[0].title,
        venue: first("venue"),
        type,
        doi: first("doi"),
        url: first("url"),
        year: date.year,
        month: date.month,
        day: date.day,
        source: "orcid",
      })
    );
  }
  return out;
}

function authorName(author) {
  if (!author) return null;
  const name = [author.given, author.family].filter(Boolean).join(" ").trim();
  return name || author.name || null;
}

/** Crossref /works list -> candidates; null when the payload is not a work list. */
export function parseCrossrefWorks(json) {
  const items = json?.message?.items;
  if (!Array.isArray(items)) return null;
  return items
    .filter((item) => item && !SKIP_CROSSREF_TYPES.has(item.type))
    .map((item) => {
      const parts = item.published?.["date-parts"]?.[0] || item.issued?.["date-parts"]?.[0] || [];
      return candidate({
        title: Array.isArray(item.title) ? item.title[0] : item.title,
        venue: Array.isArray(item["container-title"]) ? item["container-title"][0] : null,
        type: CROSSREF_TYPES[item.type] || "other",
        doi: item.DOI,
        url: item.URL,
        year: parts[0],
        month: parts[1],
        day: parts[2],
        authors: (item.author || []).map(authorName).filter(Boolean),
        source: "crossref",
      });
    })
    .filter((c) => c.title);
}

/** Hand-kept entries from src/data/publications.js -> candidates. */
export function manualPublications(list = []) {
  return list
    .map((item) => {
      const [year, month, day] = String(item.date || "").split("-");
      return candidate({ ...item, year, month, day, source: "manual" });
    })
    .filter((c) => c.title);
}

// ---------------------------------------------------------------- merging

const SOURCE_ORDER = ["orcid", "crossref", "manual"];
const FIELD_PRIORITY = ["manual", "crossref", "orcid"]; // curated > bibliographic > aggregated

/** Folds several sources' views of one version (same DOI) into one record. */
function mergeVersion(members) {
  const sorted = [...members].sort(
    (a, b) => FIELD_PRIORITY.indexOf(a.source[0]) - FIELD_PRIORITY.indexOf(b.source[0])
  );
  const pick = (field) => {
    for (const m of sorted) {
      const v = m[field];
      if (v != null && v !== "" && !(Array.isArray(v) && v.length === 0)) return v;
    }
    return null;
  };
  const manual = sorted.find((m) => m.source[0] === "manual");
  // A hand-kept type ("case-report") is more specific than the registry's
  // ("journal-article"), so curated entries decide; otherwise the best-ranked wins.
  const typePool = manual ? sorted.filter((m) => m.source[0] === "manual") : sorted;
  const type = [...typePool].sort((a, b) => typeRank(a.type) - typeRank(b.type))[0].type;
  const dated = sorted.filter((m) => m.year);
  const date = dated.find((m) => m.month && m.day) || dated.find((m) => m.month) || dated[0] || {};
  const doi = pick("doi");
  return {
    title: pick("title"),
    venue: pick("venue") || venueFromDoi(doi),
    type,
    doi,
    url: manual?.url || (doi ? `https://doi.org/${doi}` : pick("url")),
    year: date.year ?? null,
    month: date.month ?? null,
    day: date.day ?? null,
    authors: pick("authors") || [],
    role: pick("role"),
    note: pick("note"),
  };
}

const canonicalOrder = (a, b) => typeRank(a.type) - typeRank(b.type) || dateValue(b) - dateValue(a);

/** "first author" / "co-author" from an author list, or null when the owner is not in it. */
export function roleFromAuthors(authors) {
  const index = (authors || []).findIndex((name) => OWNER.test(name));
  if (index < 0) return null;
  return index === 0 ? "first author" : "co-author";
}

function toPublication(cluster) {
  // Same DOI = same version. DOI-less entries join a DOI'd version of the same
  // family (a résumé entry later published with a DOI), else stand alone.
  const byDoi = new Map();
  for (const m of cluster) {
    if (!m.doi) continue;
    if (!byDoi.has(m.doi)) byDoi.set(m.doi, []);
    byDoi.get(m.doi).push(m);
  }
  const loose = new Map();
  for (const m of cluster) {
    if (m.doi) continue;
    const home = [...byDoi.values()].find((g) => g.some((x) => family(x.type) === family(m.type)));
    if (home) {
      home.push(m);
      continue;
    }
    const key = `${family(m.type)}:${titleTokens(m.title).join(" ")}`;
    if (!loose.has(key)) loose.set(key, []);
    loose.get(key).push(m);
  }

  const versions = [...byDoi.values(), ...loose.values()].map(mergeVersion).sort(canonicalOrder);
  const [canon, ...rest] = versions;
  const authors = canon.authors.length
    ? canon.authors
    : rest.map((v) => v.authors).sort((a, b) => b.length - a.length)[0] || [];

  return {
    id: slugify(canon.title),
    title: canon.title,
    venue: canon.venue,
    year: canon.year,
    month: canon.month,
    type: canon.type,
    doi: canon.doi,
    url: canon.url,
    authors,
    role: canon.role || rest.find((v) => v.role)?.role || roleFromAuthors(authors),
    note: canon.note,
    versions: rest
      .sort((a, b) => dateValue(b) - dateValue(a))
      .map((v) => ({
        label: `${TYPE_LABEL[v.type] || "Version"}${v.venue ? ` · ${v.venue}` : ""}`,
        doi: v.doi,
        url: v.url,
        year: v.year,
      })),
    source: SOURCE_ORDER.filter((s) => cluster.some((m) => m.source.includes(s))),
    _date: dateValue(canon),
  };
}

/**
 * Clusters candidates from every source into works (same DOI, title Jaccard
 * >= 0.6, or an identical non-generic lead segment), picks the canonical
 * version of each, and returns them newest first.
 */
export function mergePublications(candidates) {
  const list = (candidates || []).filter((c) => c && c.title);
  const keys = list.map(matchKeys);
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (sameWorkKeys(keys[i], keys[j])) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map();
  list.forEach((item, i) => {
    const root = find(i);
    if (!clusters.has(root)) clusters.set(root, []);
    clusters.get(root).push(item);
  });

  const used = new Map();
  return [...clusters.values()]
    .map(toPublication)
    .sort((a, b) => b._date - a._date || a.title.localeCompare(b.title))
    .map(({ _date, ...pub }) => {
      const n = (used.get(pub.id) || 0) + 1;
      used.set(pub.id, n);
      return n > 1 ? { ...pub, id: `${pub.id}-${n}` } : pub;
    });
}

// ---------------------------------------------------------------- writing

/** URLs of homa.bio blog posts listed in a sitemap, in sitemap order. */
export function parseSitemapBlogUrls(xml, { host = "homa.bio", limit = 24 } = {}) {
  if (typeof xml !== "string") return [];
  const out = [];
  const re = /<loc>\s*(https?:\/\/[^<\s/]+\/blog\/[^<\s]+?)\s*<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) && out.length < limit) {
    let url;
    try {
      url = new URL(decodeEntities(m[1]));
    } catch {
      continue;
    }
    if (url.hostname.replace(/^www\./, "") !== host) continue;
    if (!/^\/blog\/[^/]+\/?$/.test(url.pathname)) continue;
    const clean = `https://${url.hostname}${url.pathname.replace(/\/$/, "")}`;
    if (!out.includes(clean)) out.push(clean);
  }
  return out;
}

/** Post URLs linked from the homa.bio blog index page (much lighter than the sitemap). */
export function parseBlogIndexUrls(html, { host = "homa.bio", limit = 24 } = {}) {
  if (typeof html !== "string") return [];
  const out = [];
  const re = /href=["'](?:https?:\/\/(?:www\.)?homa\.bio)?(\/blog\/[a-z0-9][a-z0-9-]*)\/?["'#?]/gi;
  let m;
  while ((m = re.exec(html)) && out.length < limit) {
    const clean = `https://${host}${m[1].toLowerCase()}`;
    if (!out.includes(clean)) out.push(clean);
  }
  return out;
}

/** Every parseable <script type="application/ld+json"> document in a page. */
export function extractJsonLd(html) {
  const out = [];
  if (typeof html !== "string") return out;
  const re = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch {
      /* skip malformed blocks */
    }
  }
  return out;
}

function* jsonLdNodes(value) {
  if (Array.isArray(value)) {
    for (const v of value) yield* jsonLdNodes(v);
  } else if (value && typeof value === "object") {
    yield value;
    if (value["@graph"]) yield* jsonLdNodes(value["@graph"]);
  }
}

function imageUrl(image) {
  if (!image) return null;
  if (typeof image === "string") return safeUrl(image);
  if (Array.isArray(image)) return imageUrl(image[0]);
  return safeUrl(image.url || image.contentUrl || null);
}

/**
 * The BlogPosting described by a page's JSON-LD, as a writing Post, or null.
 * Posts credited to someone other than the site owner are skipped.
 */
export function parseBlogPosting(html, pageUrl, { owner = OWNER } = {}) {
  for (const doc of extractJsonLd(html)) {
    for (const node of jsonLdNodes(doc)) {
      if (![].concat(node["@type"] || []).includes("BlogPosting")) continue;
      const title = cleanTitle(node.headline || node.name || "");
      if (!title) continue;
      const authors = []
        .concat(node.author || [])
        .map((a) => (typeof a === "string" ? a : a?.name))
        .filter(Boolean);
      if (owner && authors.length && !authors.some((name) => owner.test(name))) return null;

      const url = safeUrl(pageUrl) || safeUrl(typeof node.url === "string" ? node.url : null);
      const words = toInt(node.wordCount);
      const slug = url ? url.replace(/\/+$/, "").split("/").pop() : "";
      return {
        id: `homa-${slugify(slug || title)}`,
        title,
        desc: cleanTitle(node.description || "") || null,
        date: isoDate(node.datePublished),
        url,
        source: "homa",
        words: words && words > 0 ? words : null,
        readMins: readMinutes(words),
        citations: Array.isArray(node.citation) ? node.citation.length : node.citation ? 1 : null,
        image: imageUrl(node.image),
      };
    }
  }
  return null;
}

/** Hand-kept writing (src/data/writing.js, src/data/linkedin.js) -> Posts. */
export function writingFromList(list, source) {
  return (list || [])
    .map((item) => {
      const title = cleanTitle(item?.title || "");
      if (!title) return null;
      const words = toInt(item.words);
      return {
        id: `${source}-${slugify(item.id || title)}`,
        title,
        desc: cleanTitle(item.desc || "") || null,
        date: isoDate(item.date),
        url: safeUrl(item.url),
        source,
        words: words && words > 0 ? words : null,
        readMins: readMinutes(words),
        citations: toInt(item.citations),
        image: safeUrl(item.image),
      };
    })
    .filter(Boolean);
}

function sameTitle(a, b) {
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  return ta.join(" ") === tb.join(" ") || jaccard(ta, tb) >= 0.6;
}

/**
 * De-duplicates posts (same URL or near-identical title), keeping the first
 * one seen and filling its gaps from the others, then sorts newest first.
 * Pass sources in priority order: local, homa, linkedin.
 */
export function mergeWriting(posts) {
  const out = [];
  for (const post of posts || []) {
    if (!post?.title) continue;
    const dup = out.find((p) => (p.url && post.url && p.url === post.url) || sameTitle(p.title, post.title));
    if (!dup) {
      out.push({ ...post });
      continue;
    }
    for (const [key, value] of Object.entries(post)) {
      if (dup[key] == null && value != null) dup[key] = value;
    }
  }
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.title.localeCompare(b.title));
}

// ------------------------------------------------------------------- feed

/**
 * Assembles the /api/feed document.
 * raw: { orcid, crossref, homa } candidate/post arrays (fresh or last-good)
 * sources: { orcid, crossref, homa, linkedin } status strings
 */
export function buildFeed({ raw = {}, sources = {}, manual = [], local = [], linkedin = [], now = new Date() } = {}) {
  return {
    updatedAt: now.toISOString(),
    publications: mergePublications([
      ...(raw.orcid || []),
      ...(raw.crossref || []),
      ...manualPublications(manual),
    ]),
    writing: mergeWriting([
      ...writingFromList(local, "local"),
      ...(raw.homa || []),
      ...writingFromList(linkedin, "linkedin"),
    ]),
    sources: {
      orcid: sources.orcid || "error",
      crossref: sources.crossref || "error",
      homa: sources.homa || "error",
      linkedin: sources.linkedin || "ok",
    },
  };
}
