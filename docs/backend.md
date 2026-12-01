# Backend

One Cloudflare Worker (`src/index.js`) serves the static site from `public/`
through the `ASSETS` binding, a handful of JSON APIs, and one global Durable
Object, `SiteRoom` (`src/room.js`), which holds everything stateful: page views,
unique visitors, the guestbook, emoji reactions and the live presence socket.
Everything fits the Workers Free plan (SQLite-backed Durable Objects, WebSocket
Hibernation, rare KV writes).

```
browser ──► Worker (src/index.js)
             ├─ routeFor(path) ─► redirects / page aliases / 404 page / static assets
             ├─ /api/feed, /api/weather, /api/repo, /api/github-contributions  (Cache API)
             ├─ /api/presence, /api/lastfm, /api/ip, /api/upload, /api/unique  (unchanged)
             └─ /api/hit, /api/stats, /api/guestbook[/:id], /api/react, /api/live
                   └─► SiteRoom Durable Object (idFromName("site"), SQLite + hibernating sockets)
```

| File | What it does |
|---|---|
| `src/index.js` | Entry point; dispatches on `routeFor()`; exports `SiteRoom` |
| `src/routes/pages.js` | `routeFor(pathname)` (pure), redirects, `/resume` and `/tools` aliases, 404 page |
| `src/routes/room.js` | Forwards room endpoints to the Durable Object (origin check, trusted headers) |
| `src/room.js` | `SiteRoom`: SQL schema, views, guestbook, reactions, presence sockets |
| `src/routes/feed.js`, `src/lib/feed.js` | `/api/feed` fetching/caching, and the pure parse + de-duplication logic |
| `src/data/*.js` | Hand-kept publications, local essays, LinkedIn posts |
| `src/routes/weather.js`, `repo.js`, `github.js` | Small cached proxies |
| `src/lib/guestbook.js`, `profanity.js`, `ratelimit.js`, `live.js`, `visitor.js` | Pure rules (validation, screening, limits, socket protocol, visitor context) |

## Configuration

### Secrets and variables

Set secrets with `npx wrangler secret put NAME` (production) or a git-ignored
`.dev.vars` file (local `wrangler dev`).

| Name | Needed for | Notes |
|---|---|---|
| `ADMIN_TOKEN` | Hiding guestbook comments | **Set this.** Without it every moderation call is refused (401). Use a long random string, e.g. `openssl rand -hex 32`. |
| `GITHUB_TOKEN` | `/api/repo` | Optional but strongly recommended. Unauthenticated GitHub API calls are limited to 60/hour **per egress IP**, and Cloudflare's egress IPs are shared, so without a token the endpoint often answers `{sha:null}`. A fine-grained token with read-only access to public repositories is enough. |
| `IP_SALT` | Visitor hashing | Optional. When unset, `SiteRoom` generates a random salt once and keeps it in its SQLite `meta` table. Decide before launch: changing it later re-identifies everyone (new visitor numbers, uniques restart). The legacy `/api/unique` still requires it and answers "Missing IP_SALT" without it. |
| `LASTFM_API_KEY` | `/api/lastfm` | Unchanged. |
| `ABUSEIPDB_KEY` | `/api/ip` abuse score | Optional, unchanged. |
| `IMAGE_HOST_URL`, `IMAGE_HOST_KEY` | `/api/upload` | Unchanged. |
| `PASTE_API_URL` | Paste Open Graph tags | Optional var; defaults to `https://camron-paste-api.onrender.com`. |
| `DISCORD_USER_ID` | `/api/presence` | Plain var in `wrangler.toml`. |

### Bindings (`wrangler.toml`)

- `SITE`: Durable Object namespace for class `SiteRoom`, created by the `v1`
  migration with `new_sqlite_classes = ["SiteRoom"]` (the Free plan only allows
  SQLite-backed Durable Objects). The migration runs on the first deploy.
- `UNIQUE_KV`: existing KV namespace; now also holds `feed:v1` (last good feed).
- `ASSETS`: `public/`. `run_worker_first` lists only the redirect and alias
  paths a stale file could shadow (plus `/api/*`). Everything else is served
  asset-first, so ordinary page and asset hits never count against the Worker
  request quota.

## Pages and redirects

| Path | Result |
|---|---|
| `/` | `public/index.html` (the shell) |
| `/work`, `/research`, `/writing`, `/resume`, `/now`, `/guestbook` | `public/index.html`; the client draws the room from the path |
| `/projects` | 301 `/work` |
| `/contact` | 301 `/now` |
| `/overview` | 301 `/resume` |
| `/blog`, `/blog/` | 301 `/writing` |
| `/mobile`, `/mobile/` | 301 `/` |
| `/blog/<anything>` | the file if one exists, else 302 `/writing` (old links) |
| `/tools`, `/upload`, `/paste` | `public/tools/index.html` |
| `/paste/<hex id>` | `public/tools/index.html` plus Open Graph tags for that paste (paste API given 2.5 s) |
| other extension-less paths with no file | `public/404.html` with status 404 (a small inline page if that file is missing) |
| missing files with an extension | the plain asset 404 |
| unknown `/api/...` | JSON 404 |

Redirects match with or without a trailing slash and are case-sensitive
(`/Blog/algae/` is a real page; `/blog` redirects). Pages served under an alias
URL must use root-absolute asset paths (`/assets/...`), which the current pages do.

## API

All responses are JSON with CORS headers; `OPTIONS` preflights are answered by
the Worker. Room endpoints (`/api/hit`, `/stats`, `/guestbook`, `/react`,
`/live`) send `cache-control: no-store`. Browser writes and socket upgrades
from other sites are refused with **403** `{error:"forbidden origin"}`; requests
without an `Origin` header (curl, servers) and same-site or `localhost` origins
are allowed. Request bodies over 8 KB get **413**.

Bot user agents (`isBot` in `src/lib/format.js`) never count as views,
visitors, votes or presence.

### `POST /api/hit`

Body `{page}`. Counts a view unless this visitor hit the same page in the last
30 minutes (query string, `#section` and trailing slash are ignored), records
today's unique visitor, and assigns each new visitor a permanent number.

```json
{ "views": 1234, "uniques": 321, "today": 17, "here": 3, "visitor": 42 }
```

`visitor` is this visitor's 1-based number, or `null` for bots. Bursts over 60
hits a minute from one visitor are answered but not recorded.

### `GET /api/stats`

```json
{ "views": 1234, "uniques": 321, "today": 17, "here": 3, "comments": 12 }
```

`today` counts unique visitors since 00:00 UTC; `here` is the number of joined
live sockets; `comments` is the number of visible guestbook comments.

### `GET /api/guestbook?limit=40&before=<id>`

Newest first; `limit` is clamped to 1..100 (default 40); `before` pages back.

```json
{
  "comments": [{ "id": 12, "name": "Ada", "body": "Lovely site.", "created": 1796148611133, "region": "MI, US" }],
  "reactions": { "🩸": 0, "🧠": 4, "🔥": 2, "🫀": 0, "✨": 1, "☕": 3 },
  "total": 12
}
```

`created` is milliseconds since the epoch. `region` is a coarse label:
"regionCode, country" when the region code is alphabetic, otherwise just the
country, or `null`. A city is never stored or returned.

### `POST /api/guestbook`

Body `{name, body, website}`. `website` is a honeypot: keep it in a visually
hidden field and send it empty.

| Rule | Response |
|---|---|
| success | **201** `{comment}`, broadcast to sockets as `{t:"comment", comment}` |
| `website` filled, or a bot user agent | **201** with a decoy comment; nothing stored or broadcast |
| name over 32 characters (blank becomes "anonymous") | 400 `{error}` |
| body under 2 or over 400 characters (after cleaning) | 400 `{error}` |
| URL, `www.`, domain-like text, IP or email in name or body | 400 `{error:"no links please"}` |
| crude content in name or body | 400 `{error:"keep it clean"}` |
| more than 1 post a minute or 10 per rolling 24 h, per visitor | **429** `{error, retryAfter}` plus a `Retry-After` header (seconds) |

Cleaning: Unicode NFKC, control and zero-width/bidi-override characters
removed, whitespace collapsed, stacked combining marks capped. Screening uses
`isCleanText` from `src/lib/profanity.js`. Stored comments are screened again
on every read, so tightening the rules later also hides older comments.

### `DELETE /api/guestbook/:id`

Requires `Authorization: Bearer <ADMIN_TOKEN>`. Sets `hidden = 1` and
broadcasts `{t:"hide", id}`. Responses: 204 (also when already hidden), 401
(no token, wrong token, or `ADMIN_TOKEN` unset), 400 (bad id), 404 (no such
comment). Hidden rows stay in the database and keep counting toward the
poster's rate limit.

### `GET /api/react` and `POST /api/react`

Allowed emoji, exported as `REACTIONS` from `src/lib/guestbook.js`:
`["🩸","🧠","🔥","🫀","✨","☕"]` (an emoji sent with variation selector U+FE0F is
accepted too). `POST {emoji}` toggles this visitor's vote and broadcasts
`{t:"react", reactions}`.

```json
{ "reactions": { "🩸": 0, "🧠": 4, "🔥": 2, "🫀": 0, "✨": 1, "☕": 3 }, "mine": ["🧠"] }
```

Unknown emoji: 400 `{error, allowed}`. More than 30 toggles a minute: 429.

### `GET /api/live` (WebSocket)

Client to server (JSON text frames of at most 512 bytes; anything else is ignored):

| Message | Meaning |
|---|---|
| `{t:"hello", tz, page}` | Join. Send it right after the socket opens. `tz` is an IANA name (falls back to Cloudflare's guess); `page` is the path plus an optional `#section`. |
| `{t:"cur", x, y}` | Cursor in page-normalised 0..1 coordinates; relayed only to peers on the same document. The server drops messages under 80 ms apart. |
| `{t:"page", page}` | Moved to another page or section. |
| `{t:"ping"}` | Answered with `{t:"pong"}`. The exact text `{"t":"ping"}` is answered without waking the object. |

Server to client:

| Message | When |
|---|---|
| `{t:"welcome", you, peers, stats}` | Reply to `hello`. `you` and every peer are `{id, tz, region, country, page}`; `stats` is `{views, uniques, today, here}`. |
| `{t:"join", peer}`, `{t:"leave", id}` | Another visitor joined or left. |
| `{t:"page", id, page}` | A peer moved page. |
| `{t:"cur", id, x, y}` | A peer's cursor (same page only). |
| `{t:"stats", views, uniques, today, here}` | Whenever `here` changes. |
| `{t:"comment", comment}`, `{t:"hide", id}`, `{t:"react", reactions}` | Guestbook and reaction updates. |

Peer ids are random 8-character strings, unrelated to the visitor hash.
`region` is the region name (for example "Michigan") and `country` the
two-letter code; a city is never sent. Bots are closed with code 1008. Beyond
200 sockets new ones are closed with 1013; reconnect with backoff. Paste URLs
are reported as `/paste` so unlisted paste links are never broadcast.

Client tips: send cursors only on movement and no more than about every
80-100 ms (each incoming message counts toward the Durable Object request quota
at 20 messages per billed request), and send a `{"t":"ping"}` every 30-45
seconds if idle connections get dropped.

### `GET /api/feed`

```json
{
  "updatedAt": "2026-12-01T18:12:07.776Z",
  "publications": [Pub],
  "writing": [Post],
  "sources": { "orcid": "ok", "crossref": "ok", "homa": "ok", "linkedin": "ok" }
}
```

`Pub` is `{id, title, venue, year, month, type, doi, url, authors, role, note,
versions:[{label, doi, url, year}], source:["orcid"|"crossref"|"manual"]}`,
newest first. `type` is one of `journal-article`, `case-report`, `abstract`,
`presentation`, `preprint`, `working-paper` or `other`; `role` is
`"first author"`, `"co-author"` or `null`; `note` is a short qualifier such as
"Poster".

`Post` is `{id, title, desc, date, url, source:"homa"|"local"|"linkedin",
words, readMins, citations, image}`, newest first. `citations` is a count, and
`url` may be root-relative for essays on this site, or `null`.

A source status is `"ok"` (fetched now), `"cached"` (fetch failed, so its last
good data was used) or `"error"` (failed with no saved copy).

Sources: ORCID works for 0009-0007-9651-9681, Crossref works filtered by that
ORCID, `src/data/publications.js`, the homa.bio sitemap (up to 24 `/blog/<slug>`
pages read through their `BlogPosting` JSON-LD, posts credited to someone else
skipped), `src/data/writing.js` and `src/data/linkedin.js`.

De-duplication: two records are the same work when their DOIs match
(case-insensitive), when their titles' token Jaccard similarity is at least 0.6
(after lower-casing and removing punctuation and stopwords), or when they share
a lead segment before ":" of at least two words that is not a generic label
such as "Case report". Two different journal articles or case reports with
different DOIs are never merged. The canonical version is chosen by type
(journal article > case report > abstract > presentation > preprint > working
paper/other), then most recent; the others become `versions`. Today this folds
the zinc review's journal article and its Preprints.org preprint into one item,
and the three "Living Machines" preprints (Authorea 2025-08, figshare 2025-10,
Authorea 2026-01) into one.

Caching: the computed JSON is kept in the Cache API (`https://camr.one/__cache/feed-v1`)
for 6 hours, served stale while a refresh runs through `ctx.waitUntil`. The last
good per-source data is stored in KV `feed:v1`, written at most once per refresh
and only when it changed (or is a day old), and it is what a data centre with a
cold cache serves first. Downstream caching: `cache-control: public, max-age=300`.
The homa.bio sitemap is generated per request and takes 6-9 s, so a cold
refresh takes about 10 s; it normally runs in the background.

### `GET /api/weather`

```json
{ "tempC": 4.3, "tempF": 40, "feelsC": 0.3, "feelsF": 33, "code": 3, "desc": "overcast",
  "isDay": true, "windKph": 12.1, "precip": 0, "updated": "2026-12-01T18:00:00.000Z", "source": "open-meteo" }
```

Ann Arbor via Open-Meteo, cached 20 minutes. `code` is the WMO weather code and
`desc` a short lowercase description. Open-Meteo rate-limits per egress IP, so
when it fails the National Weather Service observation for KARB is used
(`source:"nws"`), and after that a cached copy up to 6 hours old. If nothing is
available: 503 `{error}`.

### `GET /api/github-contributions`

`{total, contributions:[{date, level, count}]}` (shape unchanged). The primary
source is `github-contributions-api.jogruber.de` (GitHub now refuses the
unauthenticated calendar scrape with 403); the scrape remains as a fallback.
Cached 6 hours, with a cached copy up to a week old served if both fail;
otherwise `{total:0, contributions:[]}`.

### `GET /api/repo`

`{sha, message, date, url}` for the latest commit on the default branch of
`LuxologyGG/mywebsite` (`sha` is 7 characters, `message` the first line), cached
for 1 hour, with a cached copy up to a week old served if GitHub fails. Otherwise
`{sha:null}`. See `GITHUB_TOKEN` above.

## Moderating the guestbook

```sh
SITE=https://camr.one
TOKEN=...   # the ADMIN_TOKEN secret

# Latest comments (ids are in the response)
curl -s "$SITE/api/guestbook?limit=20"

# Older comments, 20 at a time, before id 120
curl -s "$SITE/api/guestbook?limit=20&before=120"

# Hide comment 42 (204 on success, 401 bad token, 404 no such id)
curl -i -X DELETE -H "Authorization: Bearer $TOKEN" "$SITE/api/guestbook/42"
```

Hiding is a soft delete: the row stays in the Durable Object's SQLite with
`hidden = 1`, so a mistaken hide can be reversed by setting it back to 0. There
is no endpoint for un-hiding yet.

## Privacy

- A visitor is `sha256(ip + salt)`. Raw IPs exist only in flight from the
  Worker to the Durable Object (internal `x-site-*` headers, from which any
  client-supplied copies are removed first), and are never stored, logged or
  broadcast.
- Stored per visitor: the hash, first-seen day and visitor number; the hash
  per UTC day (pruned after 8 days); the last view per page for 30 minutes;
  reaction votes; guestbook comments with a coarse region label.
- Sockets carry no hashes, IPs or cities.

## Free plan budget

- Durable Object SQL writes happen only for real (non-bot) actions: a few rows
  per page view (more on a visitor's first view of the day; index entries count
  as written rows too), and a few per comment or reaction toggle, against a
  free allowance of 100,000 rows a day. Totals come from counters, not
  `COUNT(*)` scans.
- Socket messages wake the object; hibernation keeps idle sockets free and
  cursor relay never touches storage.
- KV writes: `feed:v1` at most once per feed refresh (about every 6 hours per
  data centre, and only when the data changed), plus the existing presence
  "last activity" writes.

## Editing content

- `src/data/publications.js`: résumé-only publications and presentations
  (fields documented at the top). When a work later appears in ORCID or
  Crossref with the same DOI or a near-identical title it is merged
  automatically, so entries do not need deleting.
- `src/data/writing.js`: essays hosted here (`url` root-relative, or `null`).
- `src/data/linkedin.js`: LinkedIn posts, added by hand (LinkedIn has no
  public API for reading a member's posts; the schema is in the file).

Changes reach `/api/feed` on the next refresh (within 6 hours per data centre).

## Tests and local development

`npm test` runs plain Node scripts (`test/*.test.mjs`): profanity, the existing
API handlers plus weather/contributions/repo, guestbook and socket-protocol
rules, feed parsing and de-duplication against real ORCID/Crossref/homa.bio
payload shapes (`test/fixtures/`), routing, and `SiteRoom` itself running
in-process on `node:sqlite` (Node 22.13 or newer; skipped on older Node).

`npx wrangler dev` runs everything locally, including the Durable Object.
`.wrangler/state` is currently tracked by git, so run it with
`--persist-to <somewhere outside the repo>` (or untrack `.wrangler/`) to keep
local state out of commits. Put `ADMIN_TOKEN=...` in `.dev.vars` to test
moderation.
