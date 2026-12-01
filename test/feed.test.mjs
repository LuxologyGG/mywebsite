// /api/feed: parsing real ORCID / Crossref / homa.bio payload shapes, de-duplication, canonical
// selection, and refresh behaviour (partial failures, KV last-good, Cache API stale-while-revalidate).
import { readFileSync } from 'node:fs';
import {
  parseOrcidWorks,
  parseCrossrefWorks,
  manualPublications,
  mergePublications,
  leadSegment,
  typeRank,
  normalizeDoi,
  parseSitemapBlogUrls,
  parseBlogPosting,
  extractJsonLd,
  writingFromList,
  mergeWriting,
  readMinutes,
} from '../src/lib/feed.js';
import { PUBLICATIONS } from '../src/data/publications.js';
import { WRITING } from '../src/data/writing.js';
import { LINKEDIN_POSTS } from '../src/data/linkedin.js';
import { handleFeed, refreshFeed, FEED_KV_KEY, FEED_CACHE_KEY } from '../src/routes/feed.js';

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const orcidJson = JSON.parse(fixture('orcid-works.json'));
const crossrefJson = JSON.parse(fixture('crossref-works.json'));
const postHtml = fixture('homa-post.html');
const sitemapXml = fixture('homa-sitemap.xml');

const ZINC_JOURNAL = '10.3390/hematolrep18040060';
const ZINC_PREPRINT = '10.20944/preprints202606.0210.v1';
const LM_2026 = '10.22541/au.176790892.25599810/v1';
const LM_FIGSHARE = '10.6084/m9.figshare.29896883';
const LM_2025 = '10.22541/au.175519282.29478875/v1';

// ---------- ORCID ----------
const orcid = parseOrcidWorks(orcidJson);
check('ORCID: one record per group (5)', orcid.length === 5);
const zincOrcid = orcid.find((w) => w.doi === ZINC_JOURNAL);
check('ORCID: group folded, most complete date wins (2026-08-21)', zincOrcid.year === 2026 && zincOrcid.month === 8 && zincOrcid.day === 21);
check('ORCID: journal-title becomes the venue', zincOrcid.venue === 'Hematology Reports' && zincOrcid.type === 'journal-article');
check('ORCID: "preprint" beats "working-paper" inside a group', orcid.find((w) => w.doi === ZINC_PREPRINT).type === 'preprint');
check('ORCID: figshare DOI read from external-ids', orcid.some((w) => w.doi === LM_FIGSHARE));
check('ORCID: summaries carry no authors (fine)', orcid.every((w) => w.authors.length === 0));
check('ORCID: non-works payload -> null', parseOrcidWorks({ 'response-code': 404 }) === null);

// ---------- Crossref ----------
const crossref = parseCrossrefWorks(crossrefJson);
check('Crossref: 4 items', crossref.length === 4);
check('Crossref: posted-content -> preprint', crossref.filter((w) => w.type === 'preprint').length === 3);
const zincCrossref = crossref.find((w) => w.doi === ZINC_JOURNAL);
check('Crossref: authors "Given Family", venue from container-title', zincCrossref.authors.length === 14 && zincCrossref.authors[4] === 'Camron Farjami' && zincCrossref.venue === 'Hematology Reports');
check('Crossref: peer reviews skipped', parseCrossrefWorks({ message: { items: [{ type: 'peer-review', title: ['Review of X'], DOI: '10.1234/x' }] } }).length === 0);
check('Crossref: markup and entities stripped from titles',
  parseCrossrefWorks({ message: { items: [{ type: 'journal-article', title: ['Iron &amp; <i>Zinc</i> in H<sub>2</sub>O'], DOI: '10.1234/y' }] } })[0].title === 'Iron & Zinc in H2O');
check('Crossref: non-list payload -> null', parseCrossrefWorks({ status: 'failed' }) === null);
check('DOI normalization (URL forms, case)', normalizeDoi('https://doi.org/10.3390/HematolRep18040060') === ZINC_JOURNAL && normalizeDoi('doi:10.1234/X') === '10.1234/x' && normalizeDoi('10.1/x') === null && normalizeDoi('nope') === null);

// ---------- de-duplication on the real data ----------
const pubs = mergePublications([...orcid, ...crossref, ...manualPublications(PUBLICATIONS)]);
const zinc = pubs.filter((p) => /zinc deficiency/i.test(p.title));
check('zinc review: 4 records across ORCID+Crossref (journal + preprint) -> ONE item', zinc.length === 1);
check('zinc review: journal version is canonical', zinc[0].type === 'journal-article' && zinc[0].doi === ZINC_JOURNAL && zinc[0].title === 'A Narrative Review of Zinc Deficiency-Associated Anemia');
check('zinc review: preprint is listed under versions', same(zinc[0].versions, [{ label: 'Preprint · Preprints.org', doi: ZINC_PREPRINT, url: `https://doi.org/${ZINC_PREPRINT}`, year: 2026 }]));
check('zinc review: sources, venue, url, date', same(zinc[0].source, ['orcid', 'crossref']) && zinc[0].venue === 'Hematology Reports' && zinc[0].url === `https://doi.org/${ZINC_JOURNAL}` && zinc[0].year === 2026 && zinc[0].month === 8);
check('zinc review: authors from Crossref, role co-author', zinc[0].authors.length === 14 && zinc[0].role === 'co-author');

const living = pubs.filter((p) => /living machines/i.test(p.title));
check('three "Living Machines" preprints -> ONE item', living.length === 1);
check('Living Machines: most recent preprint (Authorea 2026-01) is canonical',
  living[0].doi === LM_2026 && living[0].title === 'Living Machines: The Potential of ABBMs for Precision Oncology' && living[0].year === 2026 && living[0].month === 1);
check('Living Machines: figshare 2025-10 and Authorea 2025-08 are versions, newest first', same(living[0].versions.map((v) => v.doi), [LM_FIGSHARE, LM_2025]));
check('Living Machines: venues inferred from DOI prefixes', living[0].venue === 'Authorea' && living[0].versions[0].label === 'Preprint · figshare' && living[0].versions[1].label === 'Preprint · Authorea');
check('Living Machines: first author (from Crossref byline)', living[0].role === 'first author' && living[0].authors[0] === 'Camron Farjami');

check('7 works in total (2 merged + 5 hand-kept)', pubs.length === 7);
check('hand-kept items present', ['Post-Transplant Lineage', 'Altered Mental Status', 'More than a Trace', 'Dexamethasone Potentiates', 'Intensive Combination'].every((t) => pubs.some((p) => p.title.startsWith(t))));
check('sorted newest first', pubs.every((p, i) => i === 0 || (pubs[i - 1].year * 100 + (pubs[i - 1].month || 0)) >= p.year * 100 + (p.month || 0)));
check('first item is the 2027-01 presentation', pubs[0].title.startsWith('Dexamethasone') && pubs[0].type === 'presentation' && pubs[0].note === 'Accepted oral presentation' && pubs[0].role === 'co-author');
const amp = pubs.find((p) => p.title.startsWith('Altered Mental Status'));
check('hand-kept abstract keeps DOI, venue, role', amp.type === 'abstract' && amp.doi === '10.53876/001a.129757' && amp.url === 'https://doi.org/10.53876/001a.129757' && amp.role === 'first author' && same(amp.source, ['manual']));
const trace = pubs.find((p) => p.title.startsWith('More than a Trace'));
check('DOI-less item: url null, year only', trace.doi === null && trace.url === null && trace.year === 2025 && trace.month === null);
check('every Pub has the documented shape', pubs.every((p) =>
  same(Object.keys(p), ['id', 'title', 'venue', 'year', 'month', 'type', 'doi', 'url', 'authors', 'role', 'note', 'versions', 'source']) &&
  Array.isArray(p.versions) && Array.isArray(p.source) && Array.isArray(p.authors)));
check('ids are unique slugs', new Set(pubs.map((p) => p.id)).size === pubs.length && pubs.every((p) => /^[a-z0-9-]+$/.test(p.id)));

// ---------- canonical selection and guards ----------
check('type rank: journal > case report > abstract > presentation > preprint > working paper/other',
  ['journal-article', 'case-report', 'abstract', 'presentation', 'preprint'].every((t, i, a) => i === 0 || typeRank(a[i - 1]) < typeRank(t)) &&
  typeRank('preprint') < typeRank('working-paper') && typeRank('working-paper') === typeRank('other') && typeRank('mystery') === typeRank('other'));
const pick = (items) => mergePublications(manualPublications(items));
let merged = pick([
  { title: 'Iron Overload in Thalassemia: A Review', type: 'preprint', date: '2026-05', doi: '10.20944/a.v1' },
  { title: 'Iron Overload in Thalassemia: A Review', type: 'case-report', date: '2025-01', doi: '10.1234/b' },
]);
check('canonical: case report beats a newer preprint', merged.length === 1 && merged[0].type === 'case-report' && merged[0].versions[0].doi === '10.20944/a.v1');
merged = pick([
  { title: 'Zinc deficiency anemia: a case report', type: 'case-report', doi: '10.1234/a' },
  { title: 'Copper deficiency anemia: a case report', type: 'case-report', doi: '10.1234/b' },
]);
check('two different case reports with similar titles stay separate', merged.length === 2);
check('generic lead segments never merge works', leadSegment('Case Report: Zinc') === null && leadSegment('Living Machines: X') === 'living machines' && leadSegment('Zinc: x') === null);
merged = pick([
  { title: 'Some Work', type: 'preprint', doi: '10.1234/ABC', date: '2026' },
  { title: 'A Different Title Entirely', type: 'journal-article', doi: 'https://doi.org/10.1234/abc', date: '2026' },
]);
check('same DOI (any case) -> one work, journal canonical', merged.length === 1 && merged[0].type === 'journal-article');
merged = mergePublications([
  ...manualPublications([{ title: 'More than a Trace: Manganese Deficiency as an Under-Recognized Cause of Chronic Anemia', date: '2025', type: 'case-report', role: 'first author' }]),
  ...parseCrossrefWorks({ message: { items: [{ type: 'journal-article', DOI: '10.5555/mn', title: ['More Than a Trace: Manganese Deficiency as an Under-recognized Cause of Chronic Anemia'], 'container-title': ['Hematology Reports'], published: { 'date-parts': [[2026, 3]] }, author: [{ given: 'Camron', family: 'Farjami' }] }] } }),
]);
check('résumé entry folds into its later DOI\'d journal version (no link-less duplicate)', merged.length === 1 && merged[0].doi === '10.5555/mn' && merged[0].versions.length === 0 && merged[0].role === 'first author' && same(merged[0].source, ['crossref', 'manual']));

// ---------- homa.bio ----------
const urls = parseSitemapBlogUrls(sitemapXml);
check('sitemap: 11 posts; /blog index, compounds and changelog skipped', urls.length === 11 && urls.every((u) => /^https:\/\/homa\.bio\/blog\/[a-z0-9-]+$/.test(u)));
check('sitemap: cap respected', parseSitemapBlogUrls(sitemapXml, { limit: 3 }).length === 3);
check('sitemap: other hosts ignored', parseSitemapBlogUrls('<loc>https://evil.example/blog/x</loc>').length === 0);
check('JSON-LD: only the two real blocks parse (framework payload strings ignored)', extractJsonLd(postHtml).length === 2);
const post = parseBlogPosting(postHtml, 'https://homa.bio/blog/the-120-year-old-freshman');
check('JSON-LD: BlogPosting found next to an @graph block', post?.title === 'The 120-Year-Old Freshman' && post.source === 'homa');
check('JSON-LD: date, words, readMins, citations, image, desc',
  post.date === '2026-09-03' && post.words === 1110 && post.readMins === 5 && post.citations === 5 &&
  post.image === 'https://homa.bio/blog/the-120-year-old-freshman/og.jpg' && post.desc.startsWith('The most interesting thing') &&
  post.url === 'https://homa.bio/blog/the-120-year-old-freshman' && post.id === 'homa-the-120-year-old-freshman');
check('JSON-LD: Post has the documented shape', same(Object.keys(post), ['id', 'title', 'desc', 'date', 'url', 'source', 'words', 'readMins', 'citations', 'image']));
check('JSON-LD: posts credited to someone else are skipped', parseBlogPosting(postHtml.replace('Camron Farjami', 'Someone Else'), 'https://homa.bio/blog/x') === null);
check('JSON-LD: page without a BlogPosting -> null', parseBlogPosting('<html><script type="application/ld+json">{"@type":"WebSite"}</script></html>', 'https://homa.bio/blog/x') === null);
check('JSON-LD: malformed block ignored', parseBlogPosting('<script type="application/ld+json">{oops</script>', 'https://homa.bio/blog/x') === null);
check('readMins = ceil(words / 230)', readMinutes(230) === 1 && readMinutes(231) === 2 && readMinutes(1110) === 5 && readMinutes(null) === null);

// ---------- writing ----------
const writing = mergeWriting([...writingFromList(WRITING, 'local'), post, ...writingFromList(LINKEDIN_POSTS, 'linkedin')]);
check('writing: local essays + homa post, newest first', same(writing.map((w) => w.source), ['homa', 'local', 'local']) && writing[0].date === '2026-09-03');
const essay = writing.find((w) => w.title.startsWith('Living Machines'));
check('writing: local essay keeps its relative URL', essay.url === '/Blog/algae/' && essay.source === 'local' && essay.words === null);
check('writing: essay with no link has url null', writing.find((w) => w.title.includes('Heideggerian')).url === null);
check('linkedin list is an empty array by default', Array.isArray(LINKEDIN_POSTS) && LINKEDIN_POSTS.length === 0);
const withLinkedin = mergeWriting([...writingFromList(WRITING, 'local'), ...writingFromList([{ title: 'Presenting at WMRC', date: '2027-01-30', url: 'https://www.linkedin.com/posts/x' }], 'linkedin')]);
check('writing: LinkedIn entries merge in as source "linkedin"', withLinkedin[0].source === 'linkedin' && withLinkedin[0].url === 'https://www.linkedin.com/posts/x');
check('writing: duplicate titles across sources collapse, gaps filled', mergeWriting([
  { title: 'Same Essay', source: 'local', url: '/a/', date: '2026-01-01', words: null },
  { title: 'Same essay!', source: 'homa', url: 'https://homa.bio/blog/same', date: '2026-01-01', words: 900 },
]).length === 1);
check('writing: unsafe URLs dropped', writingFromList([{ title: 'x', url: 'javascript:alert(1)' }], 'linkedin')[0].url === null);

// ---------- refresh: partial failures, KV last-good, cache ----------
function makeKV() {
  const store = new Map();
  let puts = 0;
  return {
    async get(key, type) { const v = store.get(key); return v == null ? null : type === 'json' ? JSON.parse(v) : v; },
    async put(key, value) { puts++; store.set(key, value); },
    get puts() { return puts; },
  };
}
function makeFetch({ orcid = true, crossref = true, homa = true } = {}) {
  const calls = [];
  const fn = async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: init?.headers || {} });
    if (url.startsWith('https://pub.orcid.org/')) return orcid ? Response.json(orcidJson) : new Response('down', { status: 503 });
    if (url.startsWith('https://api.crossref.org/')) return crossref ? Response.json(crossrefJson) : new Response('down', { status: 500 });
    if (url === 'https://homa.bio/sitemap.xml') return homa ? new Response(sitemapXml) : new Response('down', { status: 502 });
    if (url.startsWith('https://homa.bio/blog/')) {
      const slug = url.split('/').pop();
      return new Response(postHtml.replaceAll('The 120-Year-Old Freshman', `Post ${slug}`));
    }
    return new Response('not found', { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

const kv = makeKV();
const env = { UNIQUE_KV: kv };
globalThis.fetch = makeFetch({ crossref: false });
let feed = await refreshFeed(env);
check('refresh: Crossref down, nothing cached -> "error"; others "ok"', same(feed.sources, { orcid: 'ok', crossref: 'error', homa: 'ok', linkedin: 'ok' }));
check('refresh: ORCID alone still yields the merged items', feed.publications.filter((p) => /zinc|living machines/i.test(p.title)).length === 2);
check('refresh: 11 homa posts + 2 local essays', feed.writing.filter((w) => w.source === 'homa').length === 11 && feed.writing.filter((w) => w.source === 'local').length === 2);
check('refresh: last-good written to KV once', kv.puts === 1 && (await kv.get(FEED_KV_KEY, 'json')).raw.orcid.length === 5);
check('refresh: Crossref asked with the identifying User-Agent', globalThis.fetch.calls.some((c) => c.url.startsWith('https://api.crossref.org/') && c.headers['user-agent'] === 'camr.one-site (mailto:camron@camr.one)'));
check('refresh: ORCID asked for JSON', globalThis.fetch.calls.some((c) => c.url.startsWith('https://pub.orcid.org/') && c.headers.accept === 'application/json'));
check('refresh: updatedAt is an ISO timestamp', !Number.isNaN(Date.parse(feed.updatedAt)));

globalThis.fetch = makeFetch({ orcid: false });
feed = await refreshFeed(env);
check('refresh: ORCID down -> last-good ORCID data used, marked "cached"', feed.sources.orcid === 'cached' && feed.sources.crossref === 'ok');
check('refresh: merged output unchanged with cached ORCID + live Crossref', feed.publications.length === 7 && feed.publications.find((p) => /zinc/i.test(p.title)).authors.length === 14);
check('refresh: changed data -> one more KV write', kv.puts === 2);

globalThis.fetch = makeFetch();
feed = await refreshFeed(env);
check('refresh: all sources "ok"', same(feed.sources, { orcid: 'ok', crossref: 'ok', homa: 'ok', linkedin: 'ok' }));
check('refresh: same data as the last-good copy -> no KV write', kv.puts === 2);
await refreshFeed(env);
check('refresh: identical data again -> still no KV write', kv.puts === 2);

globalThis.fetch = makeFetch({ homa: false });
feed = await refreshFeed(env);
check('refresh: homa down -> cached posts kept', feed.sources.homa === 'cached' && feed.writing.filter((w) => w.source === 'homa').length === 11);
globalThis.fetch = async (url) => (String(url).startsWith('https://homa.bio/blog/') ? new Response('gone', { status: 404 }) : makeFetch()(url));
feed = await refreshFeed(env);
check('refresh: sitemap lists posts but none readable -> treated as a failure ("cached")', feed.sources.homa === 'cached');

const cold = { UNIQUE_KV: makeKV() };
globalThis.fetch = async () => { throw new Error('offline'); };
feed = await refreshFeed(cold);
check('refresh: everything offline -> hand-kept data still served, sources "error"', feed.sources.orcid === 'error' && feed.sources.homa === 'error' && feed.publications.length === 5 && cold.UNIQUE_KV.puts === 0);

// ---------- handleFeed with the Cache API (stale-while-revalidate) ----------
const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(key) { const e = cacheStore.get(String(key)); return e ? new Response(e.body, { headers: e.headers }) : undefined; },
    async put(key, res) { cacheStore.set(String(key), { body: await res.text(), headers: Object.fromEntries(res.headers) }); },
  },
};
const waits = [];
const ctx = { waitUntil: (p) => waits.push(p) };
const req = () => new Request('https://camr.one/api/feed');
const fetchCount = () => globalThis.fetch.calls.length;

globalThis.fetch = makeFetch();
let res = await handleFeed(req(), { UNIQUE_KV: makeKV() }, ctx, { 'access-control-allow-origin': '*' });
check('feed: cold start (no cache, no KV) answers 200 synchronously', res.status === 200 && (await res.json()).publications.length === 7);
check('feed: public, max-age=300', res.headers.get('cache-control') === 'public, max-age=300' && res.headers.get('content-type') === 'application/json');
check('feed: result stored under the synthetic cache key', cacheStore.has(FEED_CACHE_KEY));
let before = fetchCount();
res = await handleFeed(req(), { UNIQUE_KV: makeKV() }, ctx, {});
check('feed: fresh cache hit makes no upstream calls', res.status === 200 && fetchCount() === before && waits.length === 0);
cacheStore.get(FEED_CACHE_KEY).headers['x-stored-at'] = String(Date.now() - 7 * 3600e3);
before = fetchCount();
res = await handleFeed(req(), { UNIQUE_KV: makeKV() }, ctx, {});
check('feed: stale cache served immediately...', res.status === 200);
check('feed: ...and refreshed in the background via waitUntil', waits.length === 1);
await Promise.all(waits);
check('feed: background refresh re-fetched and re-cached', fetchCount() > before && Date.now() - Number(cacheStore.get(FEED_CACHE_KEY).headers['x-stored-at']) < 60e3);

cacheStore.clear();
waits.length = 0;
const warmKv = makeKV();
await warmKv.put(FEED_KV_KEY, JSON.stringify({ at: Date.now(), raw: { orcid: [], crossref: [], homa: [] }, feed: { updatedAt: 'then', publications: [], writing: [], sources: {} } }));
res = await handleFeed(req(), { UNIQUE_KV: warmKv }, ctx, {});
check('feed: cache miss in a new data centre serves KV last-good at once', (await res.json()).updatedAt === 'then' && waits.length === 1);
await Promise.all(waits);

// ---------- blog index parsing (homa.bio /blog) ----------
{
  const { parseBlogIndexUrls } = await import('../src/lib/feed.js');
  const html = '<a href="/blog/the-wireheading-problem">x</a><a href="/blog/natural-is-not-an-argument">y</a><a href="/blog/the-wireheading-problem">dup</a><a href="https://homa.bio/blog/was-consciousness-a-misstep">z</a><a href="/blogger">no</a><a href="/blog">index</a>';
  const urls = parseBlogIndexUrls(html);
  check('blog index: unique absolute post urls, index and look-alikes skipped', urls.length === 3 && urls[0] === 'https://homa.bio/blog/the-wireheading-problem' && urls[2] === 'https://homa.bio/blog/was-consciousness-a-misstep');
}

delete globalThis.caches;
console.log(fail === 0 ? '\nPASS — feed' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);

function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

