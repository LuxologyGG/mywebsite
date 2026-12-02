// SiteRoom Durable Object, run in-process: the real class on a node:sqlite database behind a fake
// DurableObjectState, driven through the real Worker entry so header stripping, the origin check
// and CORS are exercised too. Sockets are fakes implementing the hibernation API surface we use.
let DatabaseSync;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  console.log('SKIP — room tests need node:sqlite (Node >= 22.13)');
  process.exit(0);
}
const { default: worker } = await import('../src/index.js');
const { SiteRoom } = await import('../src/room.js');
const { sha256Hex } = await import('../src/lib/format.js');

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- controllable clock ----------
const realNow = Date.now;
let clock = Date.UTC(2026, 11, 1, 12, 0, 0);
Date.now = () => clock;
const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;

// ---------- fake DurableObjectState backed by node:sqlite ----------
function makeState() {
  const db = new DatabaseSync(':memory:');
  const sockets = [];
  return {
    db,
    sockets,
    storage: {
      sql: {
        exec(query, ...bindings) {
          const rows = db.prepare(query).all(...bindings);
          return {
            toArray: () => rows,
            one: () => { if (rows.length !== 1) throw new Error('expected one row'); return rows[0]; },
            [Symbol.iterator]: () => rows[Symbol.iterator](),
          };
        },
      },
      transactionSync(fn) {
        db.exec('BEGIN');
        try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
      },
    },
    acceptWebSocket(ws) { ws.hibernatable = true; sockets.push(ws); },
    getWebSockets() { return sockets.filter((ws) => !ws.closed); },
    setWebSocketAutoResponse() {},
  };
}

class FakeSocket {
  constructor() { this.sent = []; this.attachment = null; this.closed = null; }
  send(data) { if (this.closed) throw new Error('closed'); this.sent.push(JSON.parse(data)); }
  close(code, reason) { this.closed = { code, reason }; }
  accept() { this.accepted = true; }
  serializeAttachment(v) { this.attachment = structuredClone(v); }
  deserializeAttachment() { return this.attachment === null ? null : structuredClone(this.attachment); }
  of(t) { return this.sent.filter((m) => m.t === t); }
  last(t) { return this.of(t).at(-1); }
  clear() { this.sent.length = 0; }
}

const state = makeState();
let room = new SiteRoom(state, { ADMIN_TOKEN: 's3cret-token' });
const env = {
  SITE: { idFromName: (name) => ({ name }), get: () => ({ fetch: (req) => room.fetch(req) }) },
  ADMIN_TOKEN: 's3cret-token',
};
const ctx = { waitUntil() {} };

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15';
const GEO = { city: 'Ann Arbor', region: 'Michigan', regionCode: 'MI', country: 'US', timezone: 'America/Detroit' };
const IP_A = '203.0.113.7', IP_B = '198.51.100.23', IP_C = '192.0.2.99';

function call(path, { method = 'GET', ip = IP_A, ua = UA, body, headers = {}, geo = GEO, target = env } = {}) {
  const init = { method, headers: { 'CF-Connecting-IP': ip, 'User-Agent': ua, ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  const req = new Request(`https://camr.one${path}`, init);
  if (geo) Object.defineProperty(req, 'cf', { value: geo });
  return worker.fetch(req, target, ctx);
}
const hit = async (page, opts = {}) => (await call('/api/hit', { method: 'POST', body: { page }, ...opts })).json();

// ---------- page views, uniques, visitor ordinal ----------
let res = await call('/api/hit', { method: 'POST', body: { page: '/' } });
let j = await res.json();
check('first hit: views 1, uniques 1, today 1, visitor #1, here 0', j.views === 1 && j.uniques === 1 && j.today === 1 && j.visitor === 1 && j.here === 0);
check('hit response: no-store + CORS', res.headers.get('cache-control') === 'no-store' && res.headers.get('access-control-allow-origin') === '*' && res.headers.get('content-type') === 'application/json');
j = await hit('/');
check('same visitor, same page within 30 min: view not counted', j.views === 1 && j.visitor === 1);
j = await hit('/resume/');
check('same visitor, another page: counted', j.views === 2 && j.uniques === 1);
j = await hit('/resume#top');
j = await hit('/resume?utm=x');
check('query, section and trailing slash are the same page', j.views === 2);
j = await hit('/', { ip: IP_B });
check('second visitor: views 3, uniques 2, today 2, visitor #2', j.views === 3 && j.uniques === 2 && j.today === 2 && j.visitor === 2);
j = await hit('/', { ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', ip: '66.249.66.1' });
check('bot: counts returned, nothing written, visitor null', j.views === 3 && j.uniques === 2 && j.visitor === null);
j = await hit('/', { ip: IP_C, headers: { 'x-site-ip': IP_B } });
check('client-supplied x-site-ip is ignored (counted as a new visitor #3)', j.visitor === 3 && j.views === 4);
// Spoofed headers with no trusted value to overwrite them must still be dropped.
const bare = new Request('https://camr.one/api/hit', {
  method: 'POST',
  body: '{"page":"/spoof"}',
  headers: { 'CF-Connecting-IP': IP_C, 'x-site-ua': 'Googlebot', 'X-Site-Country': 'KP', 'x-site-region-code': 'PY' },
});
j = await (await worker.fetch(bare, env, ctx)).json();
check('a spoofed x-site-ua cannot make a visitor look like a bot', j.visitor === 3 && j.views === 5);
const spoofedPost = new Request('https://camr.one/api/guestbook', {
  method: 'POST',
  body: JSON.stringify({ body: 'checking the region label' }),
  headers: { 'CF-Connecting-IP': '192.0.2.250', 'User-Agent': UA, 'x-site-country': 'KP', 'x-site-region-code': 'PY' },
});
j = await (await worker.fetch(spoofedPost, env, ctx)).json();
check('a spoofed x-site-country never reaches the stored region', j.comment?.region === null);
// Reset so the guestbook section below starts from an empty book (ids from 1).
state.db.prepare('DELETE FROM comments').run();
state.db.prepare("DELETE FROM sqlite_sequence WHERE name = 'comments'").run();
state.db.prepare("DELETE FROM counters WHERE key = 'comments'").run();
clock += 31 * MIN;
j = await hit('/');
check('same page after 30 minutes: counted again', j.views === 6 && j.visitor === 1);
clock += DAY;
j = await hit('/');
check('next UTC day: today resets, all-time uniques and ordinal stay', j.today === 1 && j.uniques === 3 && j.visitor === 1);
res = await call('/api/stats');
j = await res.json();
check('GET /api/stats', same(Object.keys(j).sort(), ['comments', 'here', 'today', 'uniques', 'views']) && j.views === 7 && j.comments === 0 && res.headers.get('cache-control') === 'no-store');
res = await call('/api/hit');
check('GET /api/hit -> 405', res.status === 405);
res = await call('/api/hit', { method: 'POST', body: '{not json' });
check('malformed hit body still counts as "/"', res.status === 200);

// ---------- privacy ----------
const dump = JSON.stringify(['counters', 'uniques', 'visitors', 'comments', 'reactions', 'votes', 'meta', 'cooldown']
  .map((t) => state.db.prepare(`SELECT * FROM ${t}`).all()));
check('no raw IP stored anywhere', ![IP_A, IP_B, IP_C].some((ip) => dump.includes(ip)));
check('no city stored anywhere', !dump.includes('Ann Arbor'));
const salt = state.db.prepare("SELECT value FROM meta WHERE key = 'salt'").get()?.value;
check('without IP_SALT a random salt is generated once and persisted', /^[0-9a-f]{64}$/.test(salt));
const hashA = await sha256Hex(IP_A + salt);
check('visitors are sha256(ip + salt)', state.db.prepare('SELECT n FROM visitors WHERE h = ?').get(hashA)?.n === 1);
const salted = makeState();
const saltedRoom = new SiteRoom(salted, { IP_SALT: 'pepper' });
await saltedRoom.fetch(new Request('https://camr.one/api/hit', { method: 'POST', headers: { 'x-site-ip': IP_A, 'x-site-ua': 'Mozilla' }, body: '{}' }));
check('with IP_SALT set, that salt is used and none is generated',
  salted.db.prepare('SELECT h FROM visitors').get().h === await sha256Hex(IP_A + 'pepper') &&
  !salted.db.prepare("SELECT value FROM meta WHERE key = 'salt'").get());

clock += 9 * DAY;
await hit('/', { ip: IP_B });
const oldUniques = state.db.prepare('SELECT COUNT(*) AS n FROM uniques WHERE day < ?').get(new Date(clock - 8 * DAY).toISOString().slice(0, 10)).n;
const oldCooldown = state.db.prepare('SELECT COUNT(*) AS n FROM cooldown WHERE at < ?').get(clock - 30 * MIN).n;
check('uniques older than 8 days and expired cooldowns are pruned', oldUniques === 0 && oldCooldown === 0);
check('per-day totals survive pruning', state.db.prepare("SELECT value FROM counters WHERE key = 'day:2026-12-01'").get().value === 3);

// ---------- live sockets ----------
const visitorA = { ip: IP_A, ua: UA, region: 'Michigan', country: 'US', tz: 'America/Detroit' };
const visitorB = { ip: IP_B, ua: UA, region: 'England', country: 'GB', tz: 'Europe/London' };
const say = (ws, msg) => room.webSocketMessage(ws, typeof msg === 'string' ? msg : JSON.stringify(msg));

const bot = new FakeSocket();
check('bot sockets are closed (1008) and never tracked', room.admit(bot, { ...visitorA, ua: 'AhrefsBot/7.0' }) === 'bot' && bot.closed?.code === 1008 && !state.sockets.includes(bot));

const A = new FakeSocket(), B = new FakeSocket(), C = new FakeSocket(), lurker = new FakeSocket();
check('sockets accepted for hibernation', room.admit(A, visitorA) === 'accepted' && room.admit(B, visitorB) === 'accepted' && A.hibernatable);
await say(A, { t: 'cur', x: 0.5, y: 0.5 });
check('cursor before hello is ignored', B.sent.length === 0);
await say(A, { t: 'hello', tz: 'America/Detroit', page: '/' });
let welcome = A.last('welcome');
check('welcome: you.id, no peers yet, stats with here 1',
  /^[a-z2-9]{8}$/.test(welcome?.you?.id) && same(welcome.peers, []) && welcome.stats.here === 1 && typeof welcome.stats.views === 'number');
const idA = welcome.you.id;
await say(B, { t: 'hello', tz: '<script>', page: '/resume' });
welcome = B.last('welcome');
const idB = welcome.you.id;
check('second peer sees the first in welcome.peers', same(welcome.peers, [{ id: idA, tz: 'America/Detroit', region: 'Michigan', country: 'US', page: '/' }]));
check('invalid tz falls back to the CF timezone', welcome.you.tz === 'Europe/London');
check('first peer is told about the join', same(A.last('join')?.peer, { id: idB, tz: 'Europe/London', region: 'England', country: 'GB', page: '/resume' }));
check('stats broadcast when "here" changes', A.last('stats')?.here === 2 && !B.of('stats').length);
check('peer ids are short random strings, not visitor hashes', idA !== idB && idA.length === 8 && !hashA.includes(idA));

room.admit(C, { ...visitorA, ip: IP_C });
await say(C, { t: 'hello', page: '/#writing' });
room.admit(lurker, visitorA);
A.clear(); B.clear(); C.clear();
await say(A, { t: 'cur', x: 0.1234567, y: 0.75 });
check('cursor relayed to peers on the same document only', same(C.last('cur'), { t: 'cur', id: idA, x: 0.1235, y: 0.75 }) && !B.of('cur').length);
check('cursor never echoed to the sender or sent to un-joined sockets', !A.of('cur').length && !lurker.sent.length);
await say(A, { t: 'cur', x: 0.2, y: 0.2 });
check('cursor messages faster than 80 ms are dropped', C.of('cur').length === 1);
clock += 80;
await say(A, { t: 'cur', x: 0.3, y: 0.3 });
check('...and resume after 80 ms', C.of('cur').length === 2);
await say(B, { t: 'page', page: '/' });
check('page change announced to others', same(A.last('page'), { t: 'page', id: idB, page: '/' }) && same(C.last('page'), { t: 'page', id: idB, page: '/' }));
clock += 100;
await say(A, { t: 'cur', x: 0.4, y: 0.4 });
check('after moving to the same page, cursors reach the peer', B.last('cur')?.id === idA);
await say(A, { t: 'ping' });
check('ping -> pong', same(A.sent.at(-1), { t: 'pong' }));
const before = [A, B, C].map((s) => s.sent.length).join();
await say(A, '{"t":"cur","x":');
await say(A, JSON.stringify({ t: 'page', page: '/' + 'x'.repeat(600) }));
await say(A, { t: 'cur', x: 'left', y: 0 });
await room.webSocketMessage(A, new ArrayBuffer(4));
check('malformed, oversized, invalid and binary messages are ignored', [A, B, C].map((s) => s.sent.length).join() === before);

// broadcasts from the HTTP side
A.clear(); B.clear(); lurker.clear();
res = await call('/api/guestbook', { method: 'POST', body: { name: 'Prof. Lee', body: 'Lovely work on the zinc review.' } });
j = await res.json();
check('guestbook post: 201 with the stored comment', res.status === 201 && j.comment.id === 1 && j.comment.name === 'Prof. Lee' && j.comment.region === 'MI, US' && j.comment.created === clock);
check('new comment broadcast to joined sockets only', same(A.last('comment')?.comment, j.comment) && same(B.last('comment')?.comment, j.comment) && !lurker.sent.length);
check('comment exposes no city and no hash', same(Object.keys(j.comment), ['id', 'name', 'body', 'created', 'region']) && !JSON.stringify(j).includes('Ann Arbor'));

// ---------- leaving, hibernation ----------
A.clear(); C.clear();
await room.webSocketClose(B, 1001, 'going away', true);
check('leave + stats sent to the remaining peers', same(A.last('leave'), { t: 'leave', id: idB }) && C.last('stats')?.here === 2);
check('closing handshake completed', B.closed?.code === 1000);
check('everything sent over sockets is free of IPs and cities', ![A, B, C].some((s) => /203\.0\.113|198\.51\.100|192\.0\.2|Ann Arbor/.test(JSON.stringify(s.sent))));

room = new SiteRoom(state, { ADMIN_TOKEN: 's3cret-token' }); // simulated wake-up: fresh instance, same sockets
const D = new FakeSocket();
room.admit(D, visitorB);
await say(D, { t: 'hello', page: '/' });
welcome = D.last('welcome');
check('after waking from hibernation, peers are rebuilt from attachments', same(welcome.peers.map((p) => p.id).sort(), [idA, C.deserializeAttachment().id].sort()) && welcome.stats.here === 3);
A.clear();
await say(D, { t: 'cur', x: 0.9, y: 0.1 });
check('cursor relay works after waking', A.last('cur')?.id === D.deserializeAttachment().id);
await room.webSocketError(C);
check('socket errors are treated as a leave', A.last('leave')?.id === C.deserializeAttachment().id && A.last('stats')?.here === 2);

const crowd = makeState();
const crowded = new SiteRoom(crowd, {});
for (let i = 0; i < 200; i++) crowded.admit(new FakeSocket(), visitorA);
const extra = new FakeSocket();
check('201st socket is closed with 1013', crowded.admit(extra, visitorA) === 'full' && extra.closed?.code === 1013 && crowd.sockets.length === 200);

res = await call('/api/live');
check('GET /api/live without Upgrade -> 426', res.status === 426);
res = await call('/api/live', { headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } });
check('cross-site socket upgrade refused (403)', res.status === 403);

// ---------- guestbook ----------
const post = (body, opts = {}) => call('/api/guestbook', { method: 'POST', body, ...opts });
const IP_G = '203.0.113.50';
clock += HOUR;
res = await post({ name: 'x', body: 'see https://spam.example' }, { ip: IP_G });
check('links refused with 400 "no links please"', res.status === 400 && (await res.json()).error === 'no links please');
res = await post({ body: 'this is fucking great' }, { ip: IP_G });
check('profanity refused with 400 "keep it clean"', res.status === 400 && (await res.json()).error === 'keep it clean');
res = await post({ body: 'x'.repeat(401) }, { ip: IP_G });
check('over-long body refused', res.status === 400);
res = await post('{"body":', { ip: IP_G });
check('malformed JSON -> 400', res.status === 400);
res = await post({ body: 'a'.repeat(9000) }, { ip: IP_G });
check('oversized request -> 413 before reaching the room', res.status === 413);
const total = async () => (await (await call('/api/guestbook')).json()).total;
const totalBefore = await total();
A.clear();
res = await post({ name: 'bot', body: 'great site, visit us', website: 'https://spam.example' }, { ip: IP_G });
check('honeypot: pretends success (201)...', res.status === 201 && (await res.json()).comment.id === 0);
check('...but stores and broadcasts nothing', (await total()) === totalBefore && !A.of('comment').length);
res = await post({ body: 'hello from a crawler' }, { ip: IP_G, ua: 'SomeCrawler/1.0 (+bot)' });
check('bot user agents: same silent treatment', res.status === 201 && (await total()) === totalBefore);
res = await post({ body: 'cross-site' }, { ip: IP_G, headers: { Origin: 'https://evil.example' } });
check('cross-site POST refused (403)', res.status === 403);
res = await post({ name: '  Ada  ', body: '  First   visit!  ' }, { ip: IP_G, headers: { Origin: 'https://camr.one' } });
j = await res.json();
check('same-origin post accepted, text cleaned', res.status === 201 && j.comment.name === 'Ada' && j.comment.body === 'First visit!');
res = await post({ body: 'Second thought' }, { ip: IP_G, headers: { Origin: 'http://localhost:8787' } });
j = await res.json();
check('second post within a minute -> 429 with retryAfter', res.status === 429 && j.retryAfter === 60 && res.headers.get('retry-after') === '60' && typeof j.error === 'string');
for (let i = 0; i < 9; i++) {
  clock += 61e3;
  res = await post({ body: `note number ${i + 2}` }, { ip: IP_G });
  if (res.status !== 201) break;
}
check('up to 10 posts a day are accepted', res.status === 201);
clock += 61e3;
res = await post({ body: 'one too many' }, { ip: IP_G });
j = await res.json();
check('11th post in 24 h -> 429 daily limit', res.status === 429 && j.retryAfter > 23 * 3600 && /daily/.test(j.error));
res = await post({ body: 'a different visitor is fine' }, { ip: '198.51.100.200', geo: { country: 'DE', regionCode: 'BE', city: 'Berlin' } });
j = await res.json();
check('limits are per visitor; region label without city', res.status === 201 && j.comment.region === 'BE, DE');

res = await call('/api/guestbook');
j = await res.json();
check('GET guestbook: newest first, shape, total', j.comments[0].body === 'a different visitor is fine' && j.total === 12 && j.comments.length === 12 &&
  same(Object.keys(j), ['comments', 'reactions', 'total']) && j.comments.every((c, i, a) => i === 0 || a[i - 1].id > c.id));
j = await (await call('/api/guestbook?limit=3')).json();
const page2 = await (await call(`/api/guestbook?limit=3&before=${j.comments.at(-1).id}`)).json();
check('pagination with limit and before', j.comments.length === 3 && page2.comments.length === 3 && page2.comments[0].id === j.comments[2].id - 1);
check('limit is clamped', (await (await call('/api/guestbook?limit=999')).json()).comments.length === 12);

const del = (id, token, opts = {}) => call(`/api/guestbook/${id}`, { method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {}, ...opts });
check('DELETE without a token -> 401', (await del(1)).status === 401);
check('DELETE with a wrong token -> 401', (await del(1, 'nope')).status === 401);
const noTokenEnv = { ...env, SITE: { idFromName: () => ({}), get: () => ({ fetch: (req) => new SiteRoom(makeState(), {}).fetch(req) }) } };
check('DELETE when ADMIN_TOKEN is unset -> 401', (await del(1, 'anything', { target: noTokenEnv })).status === 401);
A.clear();
res = await del(1, 's3cret-token');
check('DELETE with the token -> 204', res.status === 204 && (await res.text()) === '');
check('hidden comment broadcast as {t:"hide"}', same(A.last('hide'), { t: 'hide', id: 1 }));
j = await (await call('/api/guestbook')).json();
check('hidden comment excluded; total decremented', !j.comments.some((c) => c.id === 1) && j.total === 11);
check('DELETE again is idempotent (204), total unchanged', (await del(1, 's3cret-token')).status === 204 && (await total()) === 11);
check('DELETE unknown id -> 404', (await del(9999, 's3cret-token')).status === 404);
check('DELETE bad id -> 400', (await del('abc', 's3cret-token')).status === 400);
check('stats count visible comments', (await (await call('/api/stats')).json()).comments === 11);

// ---------- reactions ----------
const react = (emoji, opts = {}) => call('/api/react', { method: 'POST', body: { emoji }, ...opts });
j = await (await call('/api/react', { ip: '192.0.2.200' })).json();
check('GET /api/react: all six at their counts, mine empty for a new visitor', same(Object.keys(j.reactions), ['🩸', '🧠', '🔥', '🫀', '✨', '☕']) && same(j.mine, []));
A.clear();
j = await (await react('🔥')).json();
check('POST toggles a vote on', j.reactions['🔥'] === 1 && same(j.mine, ['🔥']));
check('reaction change broadcast', A.last('react')?.reactions['🔥'] === 1);
j = await (await react('🔥')).json();
check('POST again toggles it off', j.reactions['🔥'] === 0 && same(j.mine, []));
await react('🧠');
j = await (await react('🧠', { ip: IP_B })).json();
check('votes from different visitors add up; mine is per visitor', j.reactions['🧠'] === 2 && same(j.mine, ['🧠']));
j = await (await react(String.fromCodePoint(0x2615, 0xfe0f))).json();
check('coffee with VS16 accepted as ☕', j.reactions['☕'] === 1 && same(j.mine, ['🧠', '☕']));
res = await react('👍');
check('emoji outside the allow-list -> 400', res.status === 400 && same((await res.json()).allowed, ['🩸', '🧠', '🔥', '🫀', '✨', '☕']));
j = await (await react('✨', { ua: 'Googlebot/2.1' })).json();
check('bots cannot vote', j.reactions['✨'] === 0);
j = await (await call('/api/guestbook')).json();
check('guestbook GET includes reaction counts', j.reactions['🧠'] === 2);
let limited = false;
for (let i = 0; i < 32 && !limited; i++) limited = (await react('🫀', { ip: '192.0.2.201' })).status === 429;
check('reaction toggling is rate-limited per visitor', limited);

// ---------- leaderboards ----------
const startRound = async (game, opts = {}) => (await call('/api/scores/start', { method: 'POST', body: { game }, ...opts })).json();
const postScore = (body, opts = {}) => call('/api/scores', { method: 'POST', body, ...opts });
let tk = await startRound('keepy');
check('a round gets a ticket', typeof tk.ticket === 'string' && tk.ticket.length >= 32);
check('an unknown game gets no ticket', (await call('/api/scores/start', { method: 'POST', body: { game: 'chess' } })).status === 400);
clock += 500;
res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 12, name: 'maya' });
check('a score quicker than the game allows is refused', res.status === 400 && (await res.json()).error === 'that was quicker than the game allows');
clock += 10e3;
res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 12, name: 'maya' });
check('...and its ticket is spent', res.status === 400 && (await res.json()).error === 'that round has no ticket');
tk = await startRound('keepy');
clock += 5e3;
res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 12, name: 'maya' });
j = await res.json();
check('a fair score goes on the board', res.status === 201 && j.top.length === 1 && j.top[0].name === 'maya' && j.top[0].score === 12 && j.top[0].rank === 1 && j.top[0].you === true && j.you.rank === 1);
res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 12, name: 'maya' });
check('one ticket, one score', res.status === 400);
let tkB = await startRound('keepy', { ip: IP_B });
clock += 20e3;
j = await (await postScore({ game: 'keepy', ticket: tkB.ticket, score: 30, name: 'sam' }, { ip: IP_B })).json();
check('a higher score goes above (and is the poster\'s)', j.top[0].name === 'sam' && j.top[0].you && j.top[1].name === 'maya' && !j.top[1].you && j.you.rank === 1);
j = await (await call('/api/scores?game=keepy')).json();
check('GET the board: where you stand (names and scores only, no regions)', j.size === 10 && j.top.length === 2 && j.you.rank === 2 && j.you.score === 12 && j.top[1].you && !j.top[0].you && !('region' in j.top[0]) && !('created' in j.top[0]));
let tkC = await startRound('keepy');
clock += 10e3;
check("someone else's ticket is refused", (await postScore({ game: 'keepy', ticket: tkC.ticket, score: 40, name: 'thief' }, { ip: IP_C })).status === 400);
const tkT = await startRound('tower');
clock += 10e3;
check("another game's ticket is refused", (await postScore({ game: 'keepy', ticket: tkT.ticket, score: 3, name: 'maya' })).status === 400);
tk = await startRound('keepy');
clock += 5e3;
j = await (await postScore({ game: 'keepy', ticket: tk.ticket, score: 5, name: 'maya r' })).json();
const mine = j.top.find((r) => r.you);
check('a lower score keeps your best and takes the new name', j.top.length === 2 && mine.score === 12 && mine.name === 'maya r');
for (const [name, err, label] of [['fuck off', 'keep the name clean', 'a profane name'], ['see evil.com', 'no links in the name', 'a link'], ['', 'a name, please', 'no name'], ['abcdefghijklmnopq', '16 characters at most', 'a long name']]) {
  tk = await startRound('keepy');
  clock += 5e3;
  res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 13, name });
  check(`${label} is refused`, res.status === 400 && (await res.json()).error === err);
}
for (const score of [0, -1, 2.5, '12', 6000]) {
  res = await postScore({ game: 'keepy', ticket: 'x', score, name: 'maya' });
  check(`score ${JSON.stringify(score)} is refused`, res.status === 400);
}
tk = await startRound('keepy', { ua: 'Googlebot/2.1' });
clock += 5e3;
res = await postScore({ game: 'keepy', ticket: tk.ticket, score: 99, name: 'bot' }, { ua: 'Googlebot/2.1' });
j = await res.json();
check('bots are told yes and nothing is stored', res.status === 201 && !j.top.some((r) => r.name === 'bot'));
res = await call('/api/scores?game=chess');
check('an unknown game has no board (400)', res.status === 400 && (await res.json()).error === 'unknown game');
const samId = (await (await call('/api/scores?game=keepy')).json()).top[0].id;
check('hiding a row needs the admin token', (await call(`/api/scores/${samId}`, { method: 'DELETE' })).status === 401);
res = await call(`/api/scores/${samId}`, { method: 'DELETE', headers: { authorization: 'Bearer s3cret-token' } });
j = await (await call('/api/scores?game=keepy')).json();
check('the admin can hide a row', res.status === 204 && j.top.length === 1 && j.top[0].name === 'maya r' && j.top[0].rank === 1);
check('GET /api/scores/start -> 405', (await call('/api/scores/start')).status === 405);
// people sharing one network keep their own rows (a player id per browser); one id is one row anywhere
const P1 = 'a'.repeat(32), P2 = 'b'.repeat(32);
for (const [p, sc, nm] of [[P1, 20, 'flatmate one'], [P2, 25, 'flatmate two']]) {
  const tkP = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'tower', pid: p }, ip: '192.0.2.77' })).json()).ticket;
  clock += 20e3;
  await call('/api/scores', { method: 'POST', body: { game: 'tower', ticket: tkP, score: sc, name: nm, pid: p }, ip: '192.0.2.77' });
}
j = await (await call(`/api/scores?game=tower&pid=${P1}`, { ip: '192.0.2.77' })).json();
check('two players behind one IP keep their own rows', j.top.length === 2 && j.top[0].name === 'flatmate two' && j.top[1].name === 'flatmate one' && j.top[1].you && !j.top[0].you);
const tkQ = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'tower', pid: P1 }, ip: '198.51.100.99' })).json()).ticket;
clock += 30e3;
j = await (await call('/api/scores', { method: 'POST', body: { game: 'tower', ticket: tkQ, score: 30, name: 'flatmate one', pid: P1 }, ip: '198.51.100.99' })).json();
check('the same player id from another network is the same row', j.top.length === 2 && j.top[0].name === 'flatmate one' && j.top[0].score === 30 && j.top[0].you);
check("a ticket taken under one player id can't be spent by another", await (async () => {
  const tkR = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'tower', pid: P1 }, ip: '192.0.2.77' })).json()).ticket;
  clock += 30e3;
  return (await call('/api/scores', { method: 'POST', body: { game: 'tower', ticket: tkR, score: 31, name: 'not me', pid: P2 }, ip: '192.0.2.77' })).status === 400;
})());

// ---------- leaderboards: networks, hidden rows, hibernation, names ----------
{
  const NET = '192.0.2.150';
  for (let i = 0; i < 7; i++) {
    const pid = String(i).repeat(32).slice(0, 32).replace(/[^a-f0-9]/g, 'a');
    const pidI = (i.toString(16) + 'f'.repeat(31));
    const tkN = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'plane', pid: pidI }, ip: NET })).json()).ticket;
    clock += 20e3;
    await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: tkN, score: 100 + i, name: `net ${i}`, pid: pidI }, ip: NET });
  }
  j = await (await call('/api/scores?game=plane', { ip: NET })).json();
  const fromNet = j.top.filter((r) => /^net /.test(r.name));
  check('one network holds at most five places (its best five)', fromNet.length === 5 && fromNet[0].name === 'net 6' && fromNet[4].name === 'net 2');
  // hide every shown row, then a fair score still makes the board
  const ids = state.db.prepare("SELECT rowid AS id FROM scores WHERE game = 'plane' AND hidden = 0").all().map((r) => r.id);
  for (const id of ids) await call(`/api/scores/${id}`, { method: 'DELETE', headers: { authorization: 'Bearer s3cret-token' } });
  const tkH = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'plane' }, ip: '198.51.100.140' })).json()).ticket;
  clock += 20e3;
  j = await (await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: tkH, score: 50, name: 'after the purge' }, ip: '198.51.100.140' })).json();
  check('hidden rows take no place: a fair score still lands', j.top.length === 1 && j.top[0].name === 'after the purge');
  // limits outlive hibernation: a fresh object on the same storage remembers them
  let slowed = false;
  for (let i = 0; i < 62 && !slowed; i++) slowed = (await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: 'nope', score: 5, name: 'spam' }, ip: '198.51.100.141' })).status === 429;
  check('posting scores is rate-limited per network', slowed);
  room = new SiteRoom(state, { ADMIN_TOKEN: 's3cret-token' });
  check('...and the limit holds after hibernation', (await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: 'nope', score: 5, name: 'spam' }, ip: '198.51.100.141' })).status === 429);
  // lookalike letters do not get round the reserved names
  for (const name of ['Cаmron', 'Camrοn', 'ᴄᴀᴍʀᴏɴ', 'аdmin', 'c4mr0n']) {
    const tkL = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'plane' }, ip: '198.51.100.142' })).json()).ticket;
    clock += 20e3;
    const r = await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: tkL, score: 9, name }, ip: '198.51.100.142' });
    check(`a reserved name in disguise is refused: ${name}`, r.status === 400 && (await r.json()).error === 'that name is taken');
  }
  // an old round says so
  const tkO = (await (await call('/api/scores/start', { method: 'POST', body: { game: 'plane' }, ip: '198.51.100.143' })).json()).ticket;
  clock += 3 * HOUR;
  const ro = await call('/api/scores', { method: 'POST', body: { game: 'plane', ticket: tkO, score: 9, name: 'late' }, ip: '198.51.100.143' });
  check('a round past its time says it is too old (or was pruned)', ro.status === 400 && /too old|no ticket/.test((await ro.json()).error));
}

// ---------- misc ----------
check('no SITE binding -> 503', (await call('/api/stats', { target: {} })).status === 503);
res = await call('/api/guestbook', { method: 'OPTIONS', headers: { Origin: 'https://camr.one' } });
check('preflight answered by the Worker', res.status === 204 && res.headers.get('access-control-allow-origin') === 'https://camr.one');
check('unknown room path -> 404 JSON', (await room.fetch(new Request('https://camr.one/api/nope'))).status === 404);

Date.now = realNow;
console.log(fail === 0 ? '\nPASS — SiteRoom' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);
