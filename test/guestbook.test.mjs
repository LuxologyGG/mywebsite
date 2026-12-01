// Pure rules behind the guestbook, reactions, rate limits and the live socket protocol.
import {
  REACTIONS,
  isAllowedEmoji,
  normalizeEmoji,
  validateComment,
  containsLink,
  cleanText,
  isPresentable,
} from '../src/lib/guestbook.js';
import { isCleanText, containsProfanity } from '../src/lib/profanity.js';
import { checkCommentRate, shouldCountView, SlidingLimiter } from '../src/lib/ratelimit.js';
import { validTz, parseClientMessage, newPeerId, publicPeer, MAX_MESSAGE_BYTES } from '../src/lib/live.js';
import { normalizePage, pagePath, regionLabel, cleanCountry } from '../src/lib/visitor.js';

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };
const cp = (...codes) => String.fromCodePoint(...codes);

// ---------- reactions ----------
check('reaction allow-list is exactly the six emoji', JSON.stringify(REACTIONS) === JSON.stringify(['🩸', '🧠', '🔥', '🫀', '✨', '☕']));
check('allow-list accepts each allowed emoji', REACTIONS.every(isAllowedEmoji));
check('coffee with a VS16 selector normalizes to the allowed one', isAllowedEmoji(cp(0x2615, 0xfe0f)) && normalizeEmoji(cp(0x2615, 0xfe0f)) === '☕');
check('other emoji and junk are refused', !isAllowedEmoji('👍') && !isAllowedEmoji('') && !isAllowedEmoji(null) && !isAllowedEmoji('🔥🔥'));
check('allow-list cannot be mutated', (() => { try { REACTIONS.push('💩'); } catch { /* frozen */ } return REACTIONS.length === 6; })());

// ---------- comment validation ----------
const ok = (input) => validateComment(input);
check('honeypot filled -> honeypot', ok({ name: 'x', body: 'hello there', website: 'http://spam' }).honeypot === true);
check('honeypot with whitespace only is ignored', ok({ body: 'hello there', website: '   ' }).ok === true);
check('missing name defaults to "anonymous"', ok({ body: 'hello there' }).name === 'anonymous');
check('blank name defaults to "anonymous"', ok({ name: '   ', body: 'hello there' }).name === 'anonymous');
check('name over 32 chars refused', ok({ name: 'n'.repeat(33), body: 'hello there' }).status === 400);
check('name of exactly 32 chars accepted', ok({ name: 'n'.repeat(32), body: 'hello there' }).ok === true);
check('body under 2 chars refused', ok({ body: ' a ' }).error === 'comment is too short');
check('body over 400 chars refused', ok({ body: 'a'.repeat(401) }).status === 400);
check('body of 400 emoji counts characters, not UTF-16 units', ok({ body: '🧠'.repeat(400) }).ok === true);
check('whitespace collapsed and trimmed', ok({ body: '  hello\n\n   there\t friend  ' }).body === 'hello there friend');
check('control characters stripped', ok({ body: `hi${cp(0)}${cp(7)}there${cp(0x1b)}[31m` }).body === 'hi there [31m');
check('zero-width and bidi-override characters removed', ok({ body: `pay${cp(0x200b)}pal ${cp(0x202e)}olleh` }).body === 'paypal olleh');
check('ZWJ emoji sequences survive', ok({ body: `family ${cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}` }).body.includes(cp(0x200d)));
check('stacked combining marks are capped', [...cleanText(`Z${cp(0x0300).repeat(30)}`)].length === 4);
check('non-object input refused', ok(null).status === 400 && ok('hi').status === 400 && ok([1]).status === 400);
check('non-string body treated as empty', ok({ body: 12345 }).error === 'comment is too short');

const links = [
  'check out https://example.com', 'see http://x.y', 'go to www.spam.net', 'example.com is great', 'visit SPAM.COM',
  't.me/joinchat', 'bit.ly/abc', 'mail me@gmail.com', 'example[.]com', 'example (dot) org', '1.2.3.4 rules',
  'hxxps://bad.example', 'ftp://files', `${cp(0xff45, 0xff58, 0xff41, 0xff4d, 0xff50, 0xff4c, 0xff45, 0xff0e, 0xff43, 0xff4f, 0xff4d)} fullwidth`,
];
for (const body of links) check(`link refused: ${body}`, ok({ body }).error === 'no links please');
check('link in the name refused', ok({ name: 'spam.com', body: 'hello there' }).error === 'no links please');
const notLinks = [
  'e.g. this is great', 'I loved it.It was great', 'Node.js rocks', 'Dr.Smith said hi', '3.14 is pi',
  'great work.Life is good', 'see you at 5 p.m. tomorrow', 'U.S.A. visitor here', 'Ph.D/MD hopeful',
];
for (const body of notLinks) check(`not a link: ${body}`, ok({ body }).ok === true);

const crude = [
  'fuck this', 'F U C K', 'f . u . c . k', 'f.u.c.k off', 'sh1t site', 'what a bullshit page', 'a$$hole',
  'b!tch', 'kys', 'go back home you wetback', 'nice tits', 'p0rn', 'rapist', 'Fuuuck', 'fuuck',
  'biiitch', 'shiiit', 'motherfucker', 'clusterfuck',
];
for (const body of crude) check(`crude refused: ${body}`, ok({ body }).error === 'keep it clean');
check('crude name refused', ok({ name: 'shithead', body: 'hello there' }).error === 'keep it clean');
const fine = [
  'a bit chilly in Ann Arbor', 'a bit chaotic but fun', 'Scunthorpe says hi', 'spiced latte and spices',
  'Dickinson poem', 'class assignment', "Assassin's Creed", 'magna cum laude', 'Hancock and peacock',
  'Mr Yamashita', 'Sarah Van Dyke', 'my therapist recommended this', 'Pakistan and Nazir', 'grapes',
  'Passenger', 'Cocktail hour', 'Shiitake', 'I am a big fan', 'see ya',
];
for (const body of fine) check(`clean accepted: ${body}`, ok({ body }).ok === true);
check('existing containsProfanity behaviour untouched', containsProfanity('F U C K') && !containsProfanity('Scunthorpe'));
check('isCleanText: empty is clean', isCleanText('') && isCleanText(null));
check('re-screen on read hides rows that slip past older rules', !isPresentable({ name: 'a', body: 'shit' }) && !isPresentable({ name: 'x.com', body: 'hi' }) && isPresentable({ name: 'a', body: 'lovely site' }));
check('containsLink tolerates non-strings', containsLink(undefined) === false && containsLink(42) === false);

// ---------- rate limiting ----------
const now = Date.UTC(2026, 11, 1, 12);
const min = 60e3, hour = 3600e3;
check('no history -> allowed', checkCommentRate([], now).ok);
const tooSoon = checkCommentRate([now - 30e3], now);
check('second post within 60s -> limited with retryAfter 30', !tooSoon.ok && tooSoon.retryAfter === 30);
check('post after 61s -> allowed', checkCommentRate([now - 61e3], now).ok);
const ten = Array.from({ length: 10 }, (_, i) => now - (i + 1) * hour);
const daily = checkCommentRate(ten, now);
check('10 posts in 24h -> limited', !daily.ok && /daily/.test(daily.error));
check('daily retryAfter waits for the oldest to age out', daily.retryAfter === 14 * 3600);
check('posts older than 24h do not count', checkCommentRate([...ten.slice(0, 9), now - 25 * hour], now).ok);
check('rate check ignores junk timestamps', checkCommentRate([NaN, null, undefined], now).ok);
check('view counted when never seen', shouldCountView(undefined, now, 30 * min));
check('view not counted within 30 minutes', !shouldCountView(now - 29 * min, now, 30 * min));
check('view counted after 30 minutes', shouldCountView(now - 30 * min, now, 30 * min));
const limiter = new SlidingLimiter(3, 1000);
const taken = [0, 10, 20, 30].map((t) => limiter.take('k', t));
check('sliding limiter allows max then blocks', taken.join() === 'true,true,true,false');
check('sliding limiter frees up after the window', limiter.take('k', 1015) === true);
check('sliding limiter keys are independent', limiter.take('other', 30) === true);

// ---------- live protocol ----------
check('tz: IANA names accepted', ['America/Detroit', 'America/Argentina/Buenos_Aires', 'Etc/GMT+5', 'UTC', 'America/Port-au-Prince'].every((tz) => validTz(tz) === tz));
check('tz: junk refused', [null, 5, '', '<script>', '../etc/passwd', 'a'.repeat(41), 'America/New York', 'Europe//Paris'].every((tz) => validTz(tz) === null));
const hello = parseClientMessage(JSON.stringify({ t: 'hello', tz: 'America/Detroit', page: '/resume/?ref=x#top' }));
check('hello parsed, page normalized (query dropped, slash trimmed)', hello.t === 'hello' && hello.tz === 'America/Detroit' && hello.page === '/resume#top');
check('hello with bad tz keeps going with tz null', parseClientMessage('{"t":"hello","tz":"<b>","page":"/"}').tz === null);
check('cursor parsed and rounded', JSON.stringify(parseClientMessage('{"t":"cur","x":0.123456,"y":1}')) === '{"t":"cur","x":0.1235,"y":1}');
check('cursor float overshoot clamped', parseClientMessage('{"t":"cur","x":1.005,"y":-0.004}').x === 1);
check('cursor out of range refused', parseClientMessage('{"t":"cur","x":5,"y":0.5}') === null);
check('cursor with non-numbers refused', parseClientMessage('{"t":"cur","x":"0.5","y":0.5}') === null);
check('ping parsed', parseClientMessage('{"t":"ping"}').t === 'ping');
check('malformed JSON ignored', parseClientMessage('{"t":') === null);
check('unknown type ignored', parseClientMessage('{"t":"admin"}') === null);
check('arrays and primitives ignored', parseClientMessage('[1,2]') === null && parseClientMessage('3') === null);
check('binary frames ignored', parseClientMessage(new ArrayBuffer(8)) === null);
check('messages over 512 bytes ignored', parseClientMessage(JSON.stringify({ t: 'page', page: '/' + 'a'.repeat(MAX_MESSAGE_BYTES) })) === null);
check('512-byte limit counts bytes, not characters', parseClientMessage(JSON.stringify({ t: 'page', page: '/' + 'é'.repeat(250) })) === null);
check('page: paste ids never broadcast', normalizePage('/paste/64f0c2a1b2c3d4e5f6a7b8c9') === '/paste');
check('page: long hex segments dropped', normalizePage('/x/0123456789abcdef/y') === '/x/y');
check('page: junk -> "/"', normalizePage('javascript:alert(1)') === '/' && normalizePage(42) === '/' && normalizePage('/<script>') === '/');
check('page: bad section dropped', normalizePage('/#<img>') === '/');
check('pagePath strips the section', pagePath('/#writing') === '/' && pagePath('/resume') === '/resume');
const ids = new Set(Array.from({ length: 200 }, () => newPeerId()));
check('peer ids: short, random, url-safe', ids.size === 200 && [...ids].every((id) => /^[a-z2-9]{8}$/.test(id)));
check('public peer exposes only id/tz/region/country/page',
  JSON.stringify(Object.keys(publicPeer({ id: 'a', tz: null, region: 'Michigan', country: 'US', page: '/', joined: true, h: 'secret' }))) === '["id","tz","region","country","page"]');

// ---------- coarse location ----------
check('region label "MI, US"', regionLabel({ regionCode: 'MI', country: 'US', city: 'Ann Arbor' }) === 'MI, US');
check('region label falls back to country for numeric codes', regionLabel({ regionCode: '13', country: 'JP' }) === 'JP');
check('region label null for unknown/Tor', regionLabel({ country: 'XX' }) === null && regionLabel({ country: 'T1' }) === null && regionLabel({}) === null);
check('country codes validated', cleanCountry('US') === 'US' && cleanCountry('usa') === null);

console.log(fail === 0 ? '\nPASS — guestbook, reactions, rate limits, live protocol' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);
