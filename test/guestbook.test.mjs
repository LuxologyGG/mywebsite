// Pure rules behind the guestbook, reactions, rate limits and the live socket protocol.
import {
  REACTIONS,
  isAllowedEmoji,
  normalizeEmoji,
  validateComment,
  validateName,
  containsLink,
  cleanText,
  charLength,
  isPresentable,
  isFlood,
  isZalgo,
} from '../src/lib/guestbook.js';
import { isCleanText, containsProfanity } from '../src/lib/profanity.js';
import { checkCommentRate, shouldCountView, SlidingLimiter } from '../src/lib/ratelimit.js';
import { validTz, parseClientMessage, newPeerId, publicPeer, MAX_MESSAGE_BYTES } from '../src/lib/live.js';
import { normalizePage, pagePath, regionLabel, cleanCountry } from '../src/lib/visitor.js';

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };
const cp = (...codes) => String.fromCodePoint(...codes);
const fam = cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467); // a family: three people and two joiners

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
check('name over 32 chars refused', ok({ name: 'nora'.repeat(8) + 'x', body: 'hello there' }).error === 'names stop at 32 characters');
check('name of exactly 32 chars accepted', ok({ name: 'nora'.repeat(8), body: 'hello there' }).ok === true);
check('body under 2 chars refused', ok({ body: ' a ' }).error === 'a note needs a few words');
check('body over 400 chars refused', ok({ body: 'all good here. '.repeat(27) }).error === 'notes stop at 400 characters');
// 400 emoji (a run of 80 faces, five times): counted as 400 characters, not 800 UTF-16 units
const faces = (n) => Array.from({ length: n }, (_, i) => String.fromCodePoint(0x1f600 + (i % 80))).join('');
check('body of 400 emoji counts characters, not UTF-16 units', ok({ body: faces(400) }).ok === true && ok({ body: faces(401) }).status === 400);
check('whitespace collapsed and trimmed', ok({ body: '  hello\n\n   there\t friend  ' }).body === 'hello there friend');
check('control characters stripped', ok({ body: `hi${cp(0)}${cp(7)}there${cp(0x1b)}[31m` }).body === 'hi there [31m');
check('zero-width and bidi-override characters removed', ok({ body: `pay${cp(0x200b)}pal ${cp(0x202e)}olleh` }).body === 'paypal olleh');
check('ZWJ emoji sequences survive', ok({ body: `family ${cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}` }).body.includes(cp(0x200d)));
check('stacked combining marks are capped', [...cleanText(`Z${cp(0x0300).repeat(30)}`)].length === 4);
check('non-object input refused', ok(null).status === 400 && ok('hi').status === 400 && ok([1]).status === 400);
check('non-string body treated as empty', ok({ body: 12345 }).error === 'a note needs a few words');
check('a note of only punctuation says nothing', ok({ body: '!!!' }).error === 'a note needs a few words' && ok({ body: '... ?' }).error === 'a note needs a few words');
check('a note of a few emoji or a number is fine', ok({ body: '🔥🔥🔥' }).ok && ok({ body: '<3' }).ok && ok({ body: '10/10' }).ok);

const links = [
  'check out https://example.com', 'see http://x.y', 'go to www.spam.net', 'example.com is great', 'visit SPAM.COM',
  't.me/joinchat', 'bit.ly/abc', 'mail me@gmail.com', 'example[.]com', 'example (dot) org', '1.2.3.4 rules',
  'hxxps://bad.example', 'ftp://files', `${cp(0xff45, 0xff58, 0xff41, 0xff4d, 0xff50, 0xff4c, 0xff45, 0xff0e, 0xff43, 0xff4f, 0xff4d)} fullwidth`,
];
for (const body of links) check(`link refused: ${body}`, ok({ body }).error === 'no links please');
check('link in the name refused, and the error says name', ok({ name: 'spam.com', body: 'hello there' }).error === 'no links in the name');
for (const body of ['spam . com today', 'spam. com today']) check(`spelled-out link refused: ${body}`, ok({ body }).error === 'no links please');
for (const body of ['the dot com bubble burst', 'a polka dot app icon', 'je kunt het', 'Cum ești azi?', '¿qué pedo, wey?', 'Ẹ̀kọ́ ọ̀fẹ́ ọ̀rọ̀ wọ̀nyí']) check(`an everyday sentence passes: ${body}`, ok({ body }).ok);
for (const body of ['polka dot dress', 'great. compliments to you', 'ok. me too', 'Node . js rules']) check(`not a link either: ${body}`, ok({ body }).ok === true);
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
check('crude name refused, and the error says name', ok({ name: 'shithead', body: 'hello there' }).error === 'keep the name clean');

// slurs, sexual terms and harassment the first lists did not have
const worse = [
  'you dumb spic', 'japs go home', 'filthy kraut', 'what a dyke', 'stupid libtard', 'hi from the squaw',
  'pornstar vibes', 'send creampie', 'cum on me', 'he is a pedo', 'molested', 'masturbating rn', 'nice clit',
  'stfu', 'gtfo loser', 'wtf is this', 'biatch', 'fuk this', 'fck you', 'phuck', 'niqqa', 'nibba',
  'kill yourself', 'kill urself', 'go kill your self', 'neck yourself', 'go die', 'die in a fire', 'drink bleach',
  "i'll kill you", 'i will rape you', 'im gonna stab you', 'white power', 'sieg heil', '1488', '14/88',
  'gas the jews', 'kill all gays',
];
for (const body of worse) check(`refused: ${body}`, ok({ body }).error === 'keep it clean');
// the usual disguises
const disguised = [
  'sh*t', 'wh*re', 'a**hole', 'b*tch', 'f#ck', 'fu ck', 'ѕһіт', 'аss', 'fυck', 'fück', 'ꜰᴜᴄᴋ', 'ⓕⓤⓒⓚ', '🇫🇺🇨🇰',
  `f${cp(0x0336)}u${cp(0x0336)}c${cp(0x0336)}k${cp(0x0336)}`, `sh${cp(0x200b)}it`, 'k1ll y0urself', 'f_u_c_k',
];
for (const body of disguised) check(`disguise refused: ${JSON.stringify(body)}`, ok({ body }).error === 'keep it clean');
// and no false alarms on ordinary words that contain the bad ones
const ordinary = [
  'Scunthorpe', 'Dickinson', 'cocktail', 'assassin', 'therapist', 'grape', 'drapes', 'skyscraper', 'rapeseed oil',
  'a bit chic', 'buenas tardes', 'spiced chai', 'japes and jokes', 'Moby Dick', 'Dick Van Dyke', 'magna cum laude',
  'summa cum laude', 'a kitchen-cum-dining room', 'cum hoc ergo propter hoc', 'document', 'cucumber', 'circumstance',
  'fire retardant', 'Wankel engine', 'pussy willow', 'shitake risotto', 'Clitheroe', 'Penistone', 'Phuket',
  'Fukuoka', 'Arsenal', 'Pakistan', 'Nazir', 'Hitchcock', 'peacock', 'cockpit', 'Essex and Sussex', 'Matsushita',
  'Coon Rapids', 'homo sapiens', 'a niggling doubt', 'Niger and Nigeria', 'kill your self-doubt',
  'I could just die of happiness', "i'll shoot you an email", 'shoot yourself in the foot', 'go die-hard fans',
  'take the weight off yourself', 'Pho for lunch', 'Phúc says hi', 'Привет из Москвы', 'Γεια σας από την Αθήνα',
  'नमस्ते, पढ़ें', 'Xin chào từ Việt Nam', 'Ẹ kú àárọ̀', 'grüße aus Köln', 'olá from são paulo', 'pedometer',
  'spick and span', 'class of 2029', 'born in 2014, 88 days early',
];
for (const body of ordinary) check(`ordinary accepted: ${body}`, ok({ body }).ok === true);

// keyboard mashing
const mashing = [
  'aaaaaaaaaa', '!!!!!!!!!!', '🔥'.repeat(30), '🔥'.repeat(10), 'great site ' + '!'.repeat(12), 'hahahahahahahahahaha',
  'lol lol lol lol lol lol lol lol lol lol', 'a a a a a a a a a a', '!!!!! !!!!!', 'asdfasdfasdfasdfasdfasdfasdfasdfasdfasdf',
  cp(0x2764, 0xfe0f).repeat(12), fam.repeat(10), cp(0x1f525, 0x2764, 0xfe0f, 0x1f602).repeat(10), 'ahahahahahhahahahahahhahahah', '!?!?!?!??!?!?!?!!??!?!?!?!',
];
for (const body of mashing) check(`mashing refused: ${body.slice(0, 24)}`, ok({ body }).error === 'easy on the repeat key');
const notMashing = [
  'sooooo good', 'yesssssss', 'nooooooooo way', 'hahahaha love it', 'wow!!!', '🔥🔥🔥🔥🔥 love it', '10000000 views soon',
  'lol lol lol', 'no no no no no', 'so so good', '!!! ??? ... ok', 'aaaaaaaaa (nine)', 'zzz',
];
for (const body of notMashing) check(`not mashing: ${body}`, ok({ body }).ok === true);
check('isFlood counts graphemes, not code points', isFlood('🇺🇸'.repeat(10)) && !isFlood('🇺🇸'.repeat(5)));
check('mashing in the name refused', ok({ name: 'aaaaaaaaaaaa', body: 'hello there' }).error === 'easy on the repeat key in the name' && ok({ name: 'xXxXxXxXxXxXxXxXxXxX', body: 'hi there' }).error === 'easy on the repeat key in the name');

// zalgo: stacked diacritics refused; ordinary accents, scripts and keycap emoji are fine
const zalgo = (str, per = 3, mark = 0x0336) => [...str].map((c) => c + String.fromCodePoint(...Array.from({ length: per }, (_, k) => mark + k))).join('');
check('zalgo body refused', ok({ body: zalgo('hello there') }).error === 'that note looks haunted');
check('30 marks on one letter refused (cleanText keeps 3, still haunted)', ok({ body: `hel${cp(0x0300).repeat(30)}lo there` }).error === 'that note looks haunted');
check('one mark on every letter refused', ok({ body: zalgo('hello there friend', 1, 0x0334) }).error === 'that note looks haunted');
check('zalgo hidden behind zero-width spaces refused', ok({ body: `he${cp(0x0300, 0x200b, 0x0301, 0x200b, 0x0302, 0x200b, 0x0303, 0x200b, 0x0304, 0x200b, 0x0305)}llo there` }).error === 'that note looks haunted');
check('zalgo name refused', ok({ name: zalgo('maya'), body: 'hello there' }).error === 'that name looks haunted');
check('isZalgo: real writing is not', ['Crème brûlée', 'Việt Nam', 'Ẹ kú àárọ̀ o', 'पढ़ें और लिखें', 'שָׁלוֹם', 'ภาษาไทย', 'Ελληνικά', 'keycaps 1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣'].every((t) => !isZalgo(t)));

// invisible characters: dropped, so an invisible name is anonymous and an invisible note is empty
const inv = [0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180e, 0x200b, 0x200e, 0x200f, 0x202e, 0x2060, 0x2064, 0x2066, 0x206a, 0x3164, 0xfe00, 0xfeff, 0xffa0, 0xfff9, 0x1d173, 0xe0001, 0xe0041, 0xe0100];
check('every invisible character is dropped', inv.every((c) => cleanText(`a${cp(c)}b`) === 'ab'));
check('a name of Hangul fillers and blank braille is anonymous', ok({ name: `${cp(0x3164).repeat(5)}${cp(0x2800)}`, body: 'hello there' }).name === 'anonymous');
check('a note of invisible characters is empty', ok({ body: `${cp(0x200b)}${cp(0x3164)}${cp(0x2060)}${cp(0x00ad)}` }).error === 'a note needs a few words');
check('a run of joiners is one, and joiners at the edges go', cleanText(`hi${cp(0x200d).repeat(40)}there`) === `hi${cp(0x200d)}there` && cleanText(`${cp(0x200d)}hi ${cp(0x200c)}there${cp(0x200d)}`) === 'hi there');
check('emoji joiners, skin tones, keycaps and flags survive', [fam, cp(0x1f44d, 0x1f3fd), cp(0x31, 0xfe0f, 0x20e3), cp(0x1f1ef, 0x1f1f5), cp(0x1f3f3, 0xfe0f, 0x200d, 0x1f308)].every((e) => cleanText(`x ${e}`) === `x ${e}`));
check('a flag alone is a note', ok({ body: cp(0x1f1ef, 0x1f1f5) }).ok === true);
check("subdivision flags keep their tags (Scotland's)", cleanText(`go ${cp(0x1f3f4, 0xe0067, 0xe0062, 0xe0073, 0xe0063, 0xe0074, 0xe007f)}`) === `go ${cp(0x1f3f4, 0xe0067, 0xe0062, 0xe0073, 0xe0063, 0xe0074, 0xe007f)}`);
check('a run of variation selectors is one', cleanText(`❤${cp(0xfe0f).repeat(20)}`) === `❤${cp(0xfe0f)}`);
check('invisible padding does not count toward the length', charLength(cleanText(`hi${cp(0x200b).repeat(500)}`)) === 2);

// names: the same rules (validateName, also for anywhere else a visitor names themselves), and names only the owner should use
check('validateName: blank is the fallback', validateName('').name === 'anonymous' && validateName('   ', { fallback: 'player' }).name === 'player' && validateName(undefined).ok);
check('validateName: cleaned', validateName('  Ada  Lovelace ').name === 'Ada Lovelace');
check('validateName: errors say name', ['x.com', 'shithead', 'aaaaaaaaaaaa', zalgo('maya'), 'n'.repeat(33)].every((n) => /name/.test(validateName(n).error || '')));
check('reserved names are taken', ['camron', 'Camron Farjami', 'c.a.m.r.o.n', 'admin', 'Moderator', 'CAMR'].every((n) => validateName(n).error === 'that name is taken'));
check('names near the reserved ones are fine', ['Cameron', 'Camron S', 'Camila', 'Admiral', 'modest mouse'].every((n) => validateName(n).ok));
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
check('re-screen on read hides older mashing and zalgo rows', !isPresentable({ name: 'a', body: '!!!!!!!!!!!!' }) && !isPresentable({ name: 'a', body: zalgo('hello') }) && !isPresentable({ name: 'zzzzzzzzzzzz', body: 'hi there' }));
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
