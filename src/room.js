/**
 * SiteRoom: the single Durable Object behind every stateful feature of the
 * site: page views, unique visitors, the guestbook, emoji reactions and the
 * live presence socket. One global instance (env.SITE.idFromName("site"))
 * owns a small SQLite database, and sockets use the WebSocket Hibernation API
 * so idle connections cost nothing.
 *
 * Privacy: a visitor is identified only by sha256(ip + salt). The raw IP
 * arrives in an internal header from the Worker, is hashed straight away and
 * is never stored, logged or broadcast. City is never stored or sent.
 *
 * Free-plan budget: SQL writes happen only for real (non-bot) actions, counts
 * are kept as counters instead of COUNT(*) scans, and cursor relay never
 * touches storage.
 */

import { json, timingSafeEqualHex } from "./lib/http.js";
import { sha256Hex, isBot, isoDay } from "./lib/format.js";
import {
  readVisitor,
  regionLabel,
  cleanCountry,
  cleanRegion,
  normalizePage,
  pagePath,
  MAX_ROOM_BODY_BYTES,
} from "./lib/visitor.js";
import {
  REACTIONS,
  DEFAULT_NAME,
  NAME_MAX,
  BODY_MAX,
  normalizeEmoji,
  validateComment,
  isPresentable,
  cleanText,
} from "./lib/guestbook.js";
import {
  checkCommentRate,
  shouldCountView,
  SlidingLimiter,
  COMMENT_WINDOW_MS,
} from "./lib/ratelimit.js";
import {
  BOARD_SIZE,
  KEEP,
  PER_NETWORK,
  TICKET_TTL_MS,
  isGame,
  checkScore,
  checkName,
  plausible,
  presentableName,
} from "./lib/scores.js";
import {
  parseClientMessage,
  publicPeer,
  validTz,
  newPeerId,
  MAX_SOCKETS,
  CURSOR_MIN_INTERVAL_MS,
} from "./lib/live.js";

export const VIEW_COOLDOWN_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const UNIQUES_KEEP_DAYS = 8;
const PRUNE_EVERY_MS = 60 * 60 * 1000;
const PONG = JSON.stringify({ t: "pong" });

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS uniques (day TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, h))`,
  `CREATE TABLE IF NOT EXISTS visitors (h TEXT PRIMARY KEY, n INTEGER NOT NULL, first TEXT)`,
  `CREATE TABLE IF NOT EXISTS comments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     body TEXT NOT NULL,
     created INTEGER NOT NULL,
     h TEXT NOT NULL,
     region TEXT,
     hidden INTEGER NOT NULL DEFAULT 0
   )`,
  `CREATE INDEX IF NOT EXISTS comments_by_visitor ON comments (h, created)`,
  `CREATE TABLE IF NOT EXISTS reactions (emoji TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS votes (h TEXT NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (h, emoji))`,
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
  // Last hit per (visitor, page), for the 30-minute view cooldown. Kept in SQL
  // because hibernation evicts in-memory state within seconds.
  `CREATE TABLE IF NOT EXISTS cooldown (h TEXT NOT NULL, page TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (h, page))`,
  // Leaderboards: one row per (game, visitor), their best under the name they last left.
  `CREATE TABLE IF NOT EXISTS scores (
     game TEXT NOT NULL,
     h TEXT NOT NULL,
     name TEXT NOT NULL,
     score INTEGER NOT NULL,
     created INTEGER NOT NULL,
     region TEXT,
     hidden INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (game, h)
   )`,
  `CREATE INDEX IF NOT EXISTS scores_by_game ON scores (game, hidden, score DESC, created)`,
  // A round's ticket: a score can be posted once per ticket, and only if the round lasted long enough.
  `CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, game TEXT NOT NULL, h TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tickets_by_time ON tickets (at)`,
  // Rate limits that must outlive hibernation (the in-memory limiters reset whenever the object sleeps).
  `CREATE TABLE IF NOT EXISTS limits (kind TEXT NOT NULL, h TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS limits_by_key ON limits (kind, h, at)`,
];

export class SiteRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env || {};
    this.sql = ctx.storage.sql;
    for (const statement of SCHEMA) this.sql.exec(statement);
    // a board row remembers its network, so one IP cannot hold every place (added after the table was)
    try { this.sql.exec("ALTER TABLE scores ADD COLUMN ip TEXT"); } catch { /* already there */ }

    this.salt = null;
    this.prunedAt = 0;
    // Live peers keyed by peer id. Rebuilt lazily from socket attachments after
    // the object wakes from hibernation; never keyed by socket object identity.
    this.peerState = new Map();
    this.socketIds = new WeakMap();
    this.goneIds = new Set();
    this.lastCursorAt = new Map();
    this.hitLimiter = new SlidingLimiter(60, 60 * 1000);
    this.reactLimiter = new SlidingLimiter(30, 60 * 1000);

    // Answer the client's keep-alive without waking the object.
    if (typeof WebSocketRequestResponsePair === "function") {
      try {
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', PONG));
      } catch {
        /* webSocketMessage answers pings as well */
      }
    }
  }

  // ------------------------------------------------------------------ HTTP

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method;
    const visitor = readVisitor(request);

    try {
      if (path === "/api/live") return this.live(request, visitor);
      if (path === "/api/hit") {
        return method === "POST" ? await this.hit(request, visitor) : notAllowed("POST");
      }
      if (path === "/api/stats") {
        return method === "GET" ? json({ ...this.stats(), comments: this.counter("comments") }) : notAllowed("GET");
      }
      if (path === "/api/guestbook") {
        if (method === "GET") return json(this.guestbook(url));
        if (method === "POST") return await this.postComment(request, visitor);
        return notAllowed("GET, POST");
      }
      const one = path.match(/^\/api\/guestbook\/([^/]+)$/);
      if (one) return method === "DELETE" ? await this.hideComment(request, one[1]) : notAllowed("DELETE");
      if (path === "/api/scores") {
        if (method === "GET") {
          const b = await this.board(url.searchParams.get("game"), visitor, url.searchParams.get("pid"));
          return json(b, b.error ? 400 : 200);
        }
        if (method === "POST") return await this.postScore(request, visitor);
        return notAllowed("GET, POST");
      }
      if (path === "/api/scores/start") {
        return method === "POST" ? await this.startRound(request, visitor) : notAllowed("POST");
      }
      const row = path.match(/^\/api\/scores\/([^/]+)$/);
      if (row) return method === "DELETE" ? await this.hideScore(request, row[1]) : notAllowed("DELETE");
      if (path === "/api/react") {
        if (method === "GET") {
          return json({ reactions: this.reactions(), mine: this.mine(await this.hash(visitor)) });
        }
        if (method === "POST") return await this.react(request, visitor);
        return notAllowed("GET, POST");
      }
      return json({ error: "not found" }, 404);
    } catch (err) {
      console.error("SiteRoom:", err?.message || err);
      return json({ error: "internal error" }, 500);
    }
  }

  // -------------------------------------------------------------- visitors

  saltValue() {
    if (this.env.IP_SALT) return this.env.IP_SALT;
    if (this.salt) return this.salt;
    const row = this.sql.exec("SELECT value FROM meta WHERE key = 'salt'").toArray()[0];
    if (row?.value) return (this.salt = row.value);
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const salt = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    this.sql.exec("INSERT INTO meta (key, value) VALUES ('salt', ?)", salt);
    return (this.salt = salt);
  }

  hash(visitor) {
    return sha256Hex(visitor.ip + this.saltValue());
  }

  ordinal(h) {
    return this.sql.exec("SELECT n FROM visitors WHERE h = ?", h).toArray()[0]?.n ?? null;
  }

  counter(key) {
    return this.sql.exec("SELECT value FROM counters WHERE key = ?", key).toArray()[0]?.value ?? 0;
  }

  /** Adds `by` to a counter (never below zero) and returns the new value. */
  bump(key, by = 1) {
    return this.sql
      .exec(
        `INSERT INTO counters (key, value) VALUES (?, MAX(0, ?))
         ON CONFLICT(key) DO UPDATE SET value = MAX(0, value + ?) RETURNING value`,
        key,
        by,
        by
      )
      .toArray()[0].value;
  }

  stats() {
    const today = `day:${isoDay()}`;
    const rows = this.sql
      .exec("SELECT key, value FROM counters WHERE key IN ('views', 'uniques', ?)", today)
      .toArray();
    const get = (k) => rows.find((r) => r.key === k)?.value ?? 0;
    return { views: get("views"), uniques: get("uniques"), today: get(today), here: this.peers().length };
  }

  async hit(request, visitor) {
    const body = await readJson(request);
    const page = pagePath(normalizePage(body.ok ? body.value?.page : undefined));
    if (isBot(visitor.ua)) return json({ ...this.stats(), visitor: null });

    const h = await this.hash(visitor);
    const now = Date.now();
    // Bursts beyond 60 hits a minute are answered but not recorded.
    if (!this.hitLimiter.take(h, now)) return json({ ...this.stats(), visitor: this.ordinal(h) });

    const day = isoDay(now);
    const visitorNumber = this.ctx.storage.transactionSync(() => {
      const last = this.sql
        .exec("SELECT at FROM cooldown WHERE h = ? AND page = ?", h, page)
        .toArray()[0]?.at;
      this.sql.exec(
        `INSERT INTO cooldown (h, page, at) VALUES (?, ?, ?)
         ON CONFLICT(h, page) DO UPDATE SET at = excluded.at`,
        h,
        page,
        now
      );
      if (shouldCountView(last, now, VIEW_COOLDOWN_MS)) this.bump("views");

      const newToday =
        this.sql
          .exec("INSERT INTO uniques (day, h) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING h", day, h)
          .toArray().length > 0;
      if (newToday) this.bump(`day:${day}`);

      let n = this.ordinal(h);
      if (n === null) {
        n = this.bump("uniques");
        this.sql.exec("INSERT INTO visitors (h, n, first) VALUES (?, ?, ?)", h, n, day);
      }
      return n;
    });

    this.maybePrune(now);
    return json({ ...this.stats(), visitor: visitorNumber });
  }

  /** Drops expired uniques/cooldown rows at most once an hour. */
  maybePrune(now) {
    if (!this.prunedAt) {
      const row = this.sql.exec("SELECT value FROM meta WHERE key = 'pruned_at'").toArray()[0];
      this.prunedAt = Number(row?.value) || 1;
    }
    if (now - this.prunedAt < PRUNE_EVERY_MS) return;
    this.prunedAt = now;
    this.sql.exec("DELETE FROM uniques WHERE day < ?", isoDay(now - UNIQUES_KEEP_DAYS * DAY_MS));
    this.sql.exec("DELETE FROM cooldown WHERE at < ?", now - VIEW_COOLDOWN_MS);
    this.sql.exec("DELETE FROM tickets WHERE at < ?", now - TICKET_TTL_MS);
    this.sql.exec("DELETE FROM limits WHERE at < ?", now - 60 * 60 * 1000);
    this.sql.exec(
      "INSERT INTO meta (key, value) VALUES ('pruned_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      String(now)
    );
  }

  // ------------------------------------------------------------- guestbook

  guestbook(url) {
    const limit = clampInt(url.searchParams.get("limit"), 1, 100, 40);
    const before = Number.parseInt(url.searchParams.get("before") || "", 10);
    const columns = "SELECT id, name, body, created, region FROM comments";
    const rows =
      Number.isSafeInteger(before) && before > 0
        ? this.sql
            .exec(`${columns} WHERE hidden = 0 AND id < ? ORDER BY id DESC LIMIT ?`, before, limit)
            .toArray()
        : this.sql.exec(`${columns} WHERE hidden = 0 ORDER BY id DESC LIMIT ?`, limit).toArray();
    return {
      comments: rows.filter(isPresentable).map(publicComment),
      reactions: this.reactions(),
      total: this.counter("comments"),
    };
  }

  async postComment(request, visitor) {
    const body = await readJson(request);
    if (!body.ok) return json({ error: body.error }, body.status);

    const result = validateComment(body.value);
    if (result.honeypot || isBot(visitor.ua)) {
      // Pretend it worked so form-filling bots learn nothing. Nothing is stored or broadcast.
      return json({ comment: decoyComment(body.value) }, 201);
    }
    if (!result.ok) return json({ error: result.error }, result.status);

    const h = await this.hash(visitor);
    const now = Date.now();
    const recent = this.sql
      .exec("SELECT created FROM comments WHERE h = ? AND created > ?", h, now - COMMENT_WINDOW_MS)
      .toArray()
      .map((r) => r.created);
    const rate = checkCommentRate(recent, now);
    if (!rate.ok) {
      return json({ error: rate.error, retryAfter: rate.retryAfter }, 429, {
        "retry-after": String(rate.retryAfter),
      });
    }

    const comment = this.ctx.storage.transactionSync(() => {
      const row = this.sql
        .exec(
          `INSERT INTO comments (name, body, created, h, region) VALUES (?, ?, ?, ?, ?)
           RETURNING id, name, body, created, region`,
          result.name,
          result.body,
          now,
          h,
          regionLabel(visitor)
        )
        .toArray()[0];
      this.bump("comments");
      return publicComment(row);
    });

    this.broadcast({ t: "comment", comment });
    return json({ comment }, 201);
  }

  async hideComment(request, rawId) {
    if (!(await this.isAdmin(request))) {
      return json({ error: "unauthorized" }, 401, { "www-authenticate": "Bearer" });
    }
    if (!/^\d{1,15}$/.test(rawId)) return json({ error: "invalid id" }, 400);
    const id = Number(rawId);
    const row = this.sql.exec("SELECT hidden FROM comments WHERE id = ?", id).toArray()[0];
    if (!row) return json({ error: "not found" }, 404);
    if (!row.hidden) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("UPDATE comments SET hidden = 1 WHERE id = ?", id);
        this.bump("comments", -1);
      });
      this.broadcast({ t: "hide", id });
    }
    return new Response(null, { status: 204 });
  }

  // ---------------------------------------------------------- leaderboards

  /** A sliding-window limit kept in SQL, so it holds across hibernation. */
  takeLimit(kind, key, max, windowMs, now) {
    const n = this.sql.exec("SELECT COUNT(*) AS n FROM limits WHERE kind = ? AND h = ? AND at > ?", kind, key, now - windowMs).toArray()[0]?.n ?? 0;
    if (n >= max) return false;
    this.sql.exec("INSERT INTO limits (kind, h, at) VALUES (?, ?, ?)", kind, key, now);
    return true;
  }

  /**
   * Who a score belongs to: the player id the browser keeps (so people sharing a network, a campus
   * or a house, each keep their own row), hashed with the salt; without one, the visitor's hash.
   * Rate limits stay on the visitor's hash, so new ids buy nothing.
   */
  async player(visitor, pid) {
    if (typeof pid === "string" && /^[a-f0-9]{16,64}$/.test(pid)) return sha256Hex(`pid:${pid}:${this.saltValue()}`);
    return this.hash(visitor);
  }

  /** A round begins: a ticket its score can be posted with, once. */
  async startRound(request, visitor) {
    const body = await readJson(request);
    if (!body.ok) return json({ error: body.error }, body.status);
    const game = body.value?.game;
    if (!isGame(game)) return json({ error: "unknown game" }, 400);
    const ticket = crypto.randomUUID();
    if (isBot(visitor.ua)) return json({ ticket }); // a ticket nothing will honour
    const now = Date.now();
    if (!this.takeLimit("ticket", await this.hash(visitor), 600, 60 * 60 * 1000, now)) return json({ error: "slow down" }, 429, { "retry-after": "60" });
    const who = await this.player(visitor, body.value?.pid);
    this.sql.exec("INSERT INTO tickets (id, game, h, at) VALUES (?, ?, ?, ?)", ticket, game, who, now);
    this.maybePrune(now);
    return json({ ticket });
  }

  /** A score with its round's ticket, and a name for the board. */
  async postScore(request, visitor) {
    const body = await readJson(request);
    if (!body.ok) return json({ error: body.error }, body.status);
    const { game, ticket, score, name: rawName, pid } = body.value || {};
    const okScore = checkScore(game, score);
    if (!okScore.ok) return json({ error: okScore.error }, okScore.status);
    const okName = checkName(rawName);
    if (!okName.ok) return json({ error: okName.error }, okName.status);
    if (isBot(visitor.ua)) return json(await this.board(game, null), 201);

    const now = Date.now();
    const ip = await this.hash(visitor);
    if (!this.takeLimit("score", ip, 60, 10 * 60 * 1000, now)) return json({ error: "slow down" }, 429, { "retry-after": "60" });
    const h = await this.player(visitor, pid);
    const t = typeof ticket === "string" && ticket.length <= 64
      ? this.sql.exec("SELECT game, h, at FROM tickets WHERE id = ?", ticket).toArray()[0]
      : null;
    if (!t || t.game !== game || t.h !== h) return json({ error: "that round has no ticket" }, 400);
    if (now - t.at > TICKET_TTL_MS) {
      this.sql.exec("DELETE FROM tickets WHERE id = ?", ticket);
      return json({ error: "that round is too old" }, 400);
    }
    if (!plausible(game, score, t.at, now)) {
      this.sql.exec("DELETE FROM tickets WHERE id = ?", ticket);
      return json({ error: "that was quicker than the game allows" }, 400);
    }

    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM tickets WHERE id = ?", ticket);
      this.sql.exec(
        `INSERT INTO scores (game, h, name, score, created, region, ip) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (game, h) DO UPDATE SET
           name = excluded.name,
           created = CASE WHEN excluded.score > scores.score THEN excluded.created ELSE scores.created END,
           score = MAX(scores.score, excluded.score),
           region = excluded.region,
           ip = excluded.ip`,
        game,
        h,
        okName.name,
        score,
        now,
        regionLabel(visitor),
        ip
      );
      // one network holds at most PER_NETWORK places on a board: its lowest rows go first
      this.sql.exec(
        `DELETE FROM scores WHERE game = ? AND ip = ? AND hidden = 0 AND h NOT IN
           (SELECT h FROM scores WHERE game = ? AND ip = ? AND hidden = 0 ORDER BY score DESC, created ASC LIMIT ?)`,
        game,
        ip,
        game,
        ip,
        PER_NETWORK
      );
      // only the best KEEP shown rows per game are kept (hidden rows stay hidden, and take no place)
      this.sql.exec(
        `DELETE FROM scores WHERE game = ? AND hidden = 0 AND h NOT IN
           (SELECT h FROM scores WHERE game = ? AND hidden = 0 ORDER BY score DESC, created ASC LIMIT ?)`,
        game,
        game,
        KEEP
      );
    });
    return json(await this.board(game, visitor, pid), 201);
  }

  /** A game's board: the best BOARD_SIZE (names re-screened), and where the asking visitor stands. */
  async board(game, visitor, pid) {
    if (!isGame(game)) return { error: "unknown game", top: [] };
    const h = visitor ? await this.player(visitor, pid) : null;
    const rows = this.sql
      .exec(
        "SELECT rowid AS id, h, name, score, created FROM scores WHERE game = ? AND hidden = 0 ORDER BY score DESC, created ASC",
        game
      )
      .toArray()
      .filter((r) => presentableName(r.name));
    // (a board shows names and scores only: no regions or times of players)
    const top = rows.slice(0, BOARD_SIZE).map((r, i) => ({
      id: r.id,
      rank: i + 1,
      name: r.name,
      score: r.score,
      you: !!h && r.h === h,
    }));
    const at = h ? rows.findIndex((r) => r.h === h) : -1;
    const you = at >= 0 ? { rank: at + 1, score: rows[at].score, name: rows[at].name } : null;
    return { game, size: BOARD_SIZE, top, you };
  }

  async hideScore(request, rawId) {
    if (!(await this.isAdmin(request))) {
      return json({ error: "unauthorized" }, 401, { "www-authenticate": "Bearer" });
    }
    if (!/^\d{1,15}$/.test(rawId)) return json({ error: "invalid id" }, 400);
    this.sql.exec("UPDATE scores SET hidden = 1 WHERE rowid = ?", Number(rawId));
    return new Response(null, { status: 204 });
  }

  async isAdmin(request) {
    const token = this.env.ADMIN_TOKEN;
    if (!token) return false;
    const m = (request.headers.get("authorization") || "").match(/^Bearer\s+(\S+)\s*$/i);
    if (!m) return false;
    return timingSafeEqualHex(await sha256Hex(m[1]), await sha256Hex(token));
  }

  // ------------------------------------------------------------- reactions

  reactions() {
    const counts = Object.fromEntries(REACTIONS.map((e) => [e, 0]));
    for (const row of this.sql.exec("SELECT emoji, count FROM reactions").toArray()) {
      if (row.emoji in counts) counts[row.emoji] = Math.max(0, row.count);
    }
    return counts;
  }

  mine(h) {
    const voted = new Set(
      this.sql.exec("SELECT emoji FROM votes WHERE h = ?", h).toArray().map((r) => r.emoji)
    );
    return REACTIONS.filter((e) => voted.has(e));
  }

  async react(request, visitor) {
    const body = await readJson(request);
    if (!body.ok) return json({ error: body.error }, body.status);
    const emoji = normalizeEmoji(body.value?.emoji);
    if (!REACTIONS.includes(emoji)) {
      return json({ error: "unknown reaction", allowed: REACTIONS }, 400);
    }

    const h = await this.hash(visitor);
    if (isBot(visitor.ua)) return json({ reactions: this.reactions(), mine: this.mine(h) });
    if (!this.reactLimiter.take(h)) {
      return json({ error: "slow down", retryAfter: 60 }, 429, { "retry-after": "60" });
    }

    this.ctx.storage.transactionSync(() => {
      const removed =
        this.sql
          .exec("DELETE FROM votes WHERE h = ? AND emoji = ? RETURNING emoji", h, emoji)
          .toArray().length > 0;
      if (removed) {
        this.sql.exec("UPDATE reactions SET count = MAX(0, count - 1) WHERE emoji = ?", emoji);
      } else {
        this.sql.exec("INSERT INTO votes (h, emoji) VALUES (?, ?)", h, emoji);
        this.sql.exec(
          "INSERT INTO reactions (emoji, count) VALUES (?, 1) ON CONFLICT(emoji) DO UPDATE SET count = count + 1",
          emoji
        );
      }
    });

    const reactions = this.reactions();
    this.broadcast({ t: "react", reactions });
    return json({ reactions, mine: this.mine(h) });
  }

  // ------------------------------------------------------------ live socket

  live(request, visitor) {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return json({ error: "expected a WebSocket upgrade" }, 426, { upgrade: "websocket" });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.admit(server, visitor);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Accepts a socket for hibernation, or closes it (bots, full room). Returns the verdict. */
  admit(server, visitor) {
    if (isBot(visitor.ua)) {
      server.accept();
      server.close(1008, "bots are not counted");
      return "bot";
    }
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) {
      server.accept();
      server.close(1013, "room is full, try again later");
      return "full";
    }
    this.ctx.acceptWebSocket(server);
    this.setPeer(server, {
      id: newPeerId(),
      tz: validTz(visitor.tz),
      region: cleanRegion(visitor.region),
      country: cleanCountry(visitor.country),
      page: "/",
      joined: false,
    });
    return "accepted";
  }

  async webSocketMessage(ws, raw) {
    const msg = parseClientMessage(raw);
    if (!msg) return;
    if (msg.t === "ping") return send(ws, PONG);
    const peer = this.getPeer(ws);
    if (!peer) return;
    if (msg.t === "hello") return this.hello(ws, peer, msg);
    if (!peer.joined) return;
    if (msg.t === "cur") return this.cursor(peer, msg);
    if (msg.t === "page") return this.movePage(ws, peer, msg.page);
  }

  async webSocketClose(ws) {
    this.leave(ws);
    // Completes the closing handshake (compatibility dates before 2026-04-07
    // do not auto-reply to Close frames).
    try {
      ws.close(1000, "bye");
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws) {
    this.leave(ws);
    try {
      ws.close(1011, "error");
    } catch {
      /* already closed */
    }
  }

  hello(ws, peer, msg) {
    const joined = { ...peer, tz: msg.tz ?? peer.tz, page: msg.page, joined: true };
    this.setPeer(ws, joined);
    const stats = this.stats();
    send(ws, {
      t: "welcome",
      you: publicPeer(joined),
      peers: this.peers(joined.id).map(({ peer: p }) => publicPeer(p)),
      stats,
    });
    if (!peer.joined) {
      this.broadcast({ t: "join", peer: publicPeer(joined) }, joined.id);
      this.broadcast({ t: "stats", ...stats }, joined.id);
    } else if (peer.page !== joined.page) {
      this.broadcast({ t: "page", id: joined.id, page: joined.page }, joined.id);
    }
  }

  cursor(peer, msg) {
    const now = Date.now();
    if (now - (this.lastCursorAt.get(peer.id) || 0) < CURSOR_MIN_INTERVAL_MS) return;
    this.lastCursorAt.set(peer.id, now);
    const doc = pagePath(peer.page);
    this.broadcast(
      { t: "cur", id: peer.id, x: msg.x, y: msg.y },
      peer.id,
      (other) => pagePath(other.page) === doc
    );
  }

  movePage(ws, peer, page) {
    if (page === peer.page) return;
    this.setPeer(ws, { ...peer, page });
    this.broadcast({ t: "page", id: peer.id, page }, peer.id);
  }

  leave(ws) {
    const peer = this.getPeer(ws);
    if (!peer) return;
    this.goneIds.add(peer.id);
    this.peerState.delete(peer.id);
    this.lastCursorAt.delete(peer.id);
    if (peer.joined) {
      this.broadcast({ t: "leave", id: peer.id }, peer.id);
      this.broadcast({ t: "stats", ...this.stats() }, peer.id);
    }
    if (this.goneIds.size > 500) this.forgetGone();
  }

  setPeer(ws, peer) {
    ws.serializeAttachment(peer);
    this.socketIds.set(ws, peer.id);
    this.peerState.set(peer.id, peer);
  }

  getPeer(ws) {
    const known = this.socketIds.get(ws);
    if (known) {
      if (this.goneIds.has(known)) return null;
      const cached = this.peerState.get(known);
      if (cached) return cached;
    }
    let attachment = null;
    try {
      attachment = ws.deserializeAttachment();
    } catch {
      return null;
    }
    if (!attachment?.id || this.goneIds.has(attachment.id)) return null;
    this.socketIds.set(ws, attachment.id);
    if (!this.peerState.has(attachment.id)) this.peerState.set(attachment.id, attachment);
    return this.peerState.get(attachment.id);
  }

  /** Joined peers, optionally excluding one peer id. */
  peers(excludeId = null) {
    const out = [];
    for (const ws of this.ctx.getWebSockets()) {
      const peer = this.getPeer(ws);
      if (peer?.joined && peer.id !== excludeId) out.push({ ws, peer });
    }
    return out;
  }

  broadcast(message, excludeId = null, filter = null) {
    const data = JSON.stringify(message);
    for (const { ws, peer } of this.peers(excludeId)) {
      if (filter && !filter(peer)) continue;
      send(ws, data);
    }
  }

  /** Keeps the closed-socket set small once those sockets are gone for good. */
  forgetGone() {
    const present = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const a = ws.deserializeAttachment();
        if (a?.id) present.add(a.id);
      } catch {
        /* closed */
      }
    }
    for (const id of this.goneIds) if (!present.has(id)) this.goneIds.delete(id);
  }
}

// ---------------------------------------------------------------- helpers

function send(ws, message) {
  try {
    ws.send(typeof message === "string" ? message : JSON.stringify(message));
  } catch {
    /* socket closing */
  }
}

function notAllowed(allow) {
  return json({ error: "method not allowed" }, 405, { allow });
}

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

async function readJson(request) {
  let text;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, error: "unreadable body" };
  }
  if (text.length > MAX_ROOM_BODY_BYTES) return { ok: false, status: 413, error: "body too large" };
  if (!text.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "invalid json" };
  }
}

function publicComment(row) {
  return {
    id: row.id,
    name: row.name,
    body: row.body,
    created: row.created,
    region: row.region ?? null,
  };
}

function decoyComment(input) {
  const name = cleanText(typeof input?.name === "string" ? input.name : "");
  const body = cleanText(typeof input?.body === "string" ? input.body : "");
  return {
    id: 0,
    name: [...(name || DEFAULT_NAME)].slice(0, NAME_MAX).join(""),
    body: [...body].slice(0, BODY_MAX).join(""),
    created: Date.now(),
    region: null,
  };
}
