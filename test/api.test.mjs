import { handlePresence } from '../src/routes/presence.js';
import { handleLastFm } from '../src/routes/lastfm.js';
import { handleWeather, fromOpenMeteo, fromNws, describeWeather, codeFromText } from '../src/routes/weather.js';
import { handleGithubContributions, fromContributionsApi } from '../src/routes/github.js';
import { handleRepo, fromCommits } from '../src/routes/repo.js';

const cors = {};
const ctx = { waitUntil: (p) => p };
const req = (m = 'GET') => new Request('https://camr.one/api/x', { method: m });

function makeKV(initial = null) {
  let store = initial;
  return {
    get: async () => store,
    put: async (_k, v) => { store = v; },
    delete: async () => { store = null; },
    _peek: () => store,
  };
}

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };

// ---------- presence: live profane Spotify track ----------
global.fetch = async () => new Response(JSON.stringify({
  success: true,
  data: {
    discord_user: { id: '1', username: 'camronic', discriminator: '0' },
    discord_status: 'online',
    listening_to_spotify: true,
    spotify: { song: 'Fuck Love', artist: 'XXXTENTACION', album: 'A', album_art_url: 'x', timestamps: {} },
    activities: [],
  },
}), { status: 200 });

let kv = makeKV();
let body = await (await handlePresence(req(), { UNIQUE_KV: kv }, ctx, cors)).json();
check('profane live track is not shown', body.activities.length === 0);
check('profane track is not written to KV', kv._peek() === null);

// ---------- presence: clean live track ----------
global.fetch = async () => new Response(JSON.stringify({
  success: true,
  data: {
    discord_user: { id: '1', username: 'camronic', discriminator: '0' },
    discord_status: 'online',
    listening_to_spotify: true,
    spotify: { song: 'ALLES DOPE', artist: 'Cro', album: 'A', album_art_url: 'x', timestamps: {} },
    activities: [],
  },
}), { status: 200 });

kv = makeKV();
body = await (await handlePresence(req(), { UNIQUE_KV: kv }, ctx, cors)).json();
check('clean live track is shown', body.activities[0]?.details === 'ALLES DOPE');
check('clean track is persisted to KV', JSON.parse(kv._peek()).activity.details === 'ALLES DOPE');

// ---------- presence: offline, KV holds a previously-stored profane track ----------
global.fetch = async () => new Response(JSON.stringify({
  success: true,
  data: { discord_user: { id: '1', username: 'camronic', discriminator: '0' }, discord_status: 'offline', activities: [] },
}), { status: 200 });

kv = makeKV(JSON.stringify({ activity: { name: 'Spotify', title: 'Listening to Spotify', details: 'Fuck Love', state: 'XXXTENTACION' }, time: Date.now() }));
body = await (await handlePresence(req(), { UNIQUE_KV: kv }, ctx, cors)).json();
check('stale profane KV entry is not served', body.lastActivity === null);
check('stale profane KV entry is purged', kv._peek() === null);

// ---------- presence: offline, KV holds a clean but very old entry ----------
kv = makeKV(JSON.stringify({ activity: { name: 'Moonlight', title: 'Playing Moonlight' }, time: Date.now() - 30 * 864e5 }));
body = await (await handlePresence(req(), { UNIQUE_KV: kv }, ctx, cors)).json();
check('30-day-old "last seen" is not claimed as recent', body.lastActivity === null);

// ---------- presence: offline, KV holds a clean recent entry ----------
kv = makeKV(JSON.stringify({ activity: { name: 'Moonlight', title: 'Playing Moonlight' }, time: Date.now() - 3600e3 }));
body = await (await handlePresence(req(), { UNIQUE_KV: kv }, ctx, cors)).json();
check('recent clean "last seen" is served', body.lastActivity?.title === 'Playing Moonlight');

// ---------- lastfm: every 7day track profane -> falls through, never serves a profane one ----------
const top = (names) => ({ toptracks: { track: names.map(n => ({ name: n, artist: { name: 'A' } })) } });
global.fetch = async (url) => {
  if (url.includes('period=7day'))   return new Response(JSON.stringify(top(['Fuck Love', 'Bitch Better Have My Money'])), { status: 200 });
  if (url.includes('period=1month')) return new Response(JSON.stringify(top(['Sh1t Happens'])), { status: 200 });
  if (url.includes('period=overall'))return new Response(JSON.stringify(top(['Fuck Love', 'ALLES DOPE'])), { status: 200 });
  return new Response(JSON.stringify({}), { status: 200 });
};
body = await (await handleLastFm(req(), { LASTFM_API_KEY: 'k' }, cors)).json();
check('lastfm skips profane and lands on a clean track', body.track?.name === 'ALLES DOPE');

// ---------- lastfm: nothing clean anywhere -> no track, no profane fallback ----------
global.fetch = async () => new Response(JSON.stringify(top(['Fuck Love'])), { status: 200 });
body = await (await handleLastFm(req(), { LASTFM_API_KEY: 'k' }, cors)).json();
check('lastfm returns null rather than a profane fallback', body.track === null && body.reason === 'no-clean-track');

// ---------- weather ----------
const openMeteo = {
  utc_offset_seconds: -18000,
  current: { time: '2026-12-01T12:30', interval: 900, temperature_2m: 1.3, apparent_temperature: -2.9, weather_code: 3, is_day: 1, wind_speed_10m: 12.4, precipitation: 0 },
};
const nws = {
  properties: {
    timestamp: '2026-12-01T17:10:00+00:00', textDescription: 'Clear', icon: 'https://api.weather.gov/icons/land/day/skc?size=medium',
    temperature: { value: 5 }, windChill: { value: 2.099406875286667 }, heatIndex: { value: null }, windSpeed: { value: 12.96 }, precipitationLastHour: null,
  },
};
check('WMO codes -> short descriptions', describeWeather(0) === 'clear' && describeWeather(85) === 'snow showers' && describeWeather(95) === 'thunderstorm' && describeWeather(999) === 'unknown');
let w = fromOpenMeteo(openMeteo);
check('Open-Meteo mapped', w.tempC === 1.3 && w.tempF === 34 && w.feelsC === -2.9 && w.code === 3 && w.desc === 'overcast' &&
  w.isDay === true && w.windKph === 12.4 && w.precip === 0 && w.source === 'open-meteo');
check('Open-Meteo local time converted to UTC', w.updated === '2026-12-01T17:30:00.000Z');
w = fromNws(nws);
check('NWS fallback mapped onto the same shape', w.tempC === 5 && w.tempF === 41 && w.feelsC === 2.1 && w.code === 0 && w.desc === 'clear' && w.isDay && w.windKph === 13 && w.source === 'nws');
check('NWS text -> nearest WMO code', codeFromText('Light Rain and Fog/Mist') === 61 && codeFromText('Partly Cloudy') === 2 && codeFromText('Mostly Cloudy') === 3 && codeFromText('Snow Showers') === 85 && codeFromText('???') === null);
check('unusable payloads -> null', fromOpenMeteo({ error: true }) === null && fromNws({ properties: { temperature: { value: null } } }) === null);

let weatherCalls = [];
global.fetch = async (url, init) => {
  weatherCalls.push({ url: String(url), headers: init?.headers || {} });
  if (String(url).includes('open-meteo')) return new Response(JSON.stringify(openMeteo), { status: 200 });
  return new Response('{}', { status: 500 });
};
let res = await handleWeather(req(), ctx, cors);
body = await res.json();
check('weather: Open-Meteo answer served, cached 5 min downstream', res.status === 200 && body.source === 'open-meteo' && res.headers.get('cache-control') === 'public, max-age=300');
check('weather: Ann Arbor coordinates, requested fields, Detroit timezone', weatherCalls[0].url.includes('latitude=42.2808') && weatherCalls[0].url.includes('longitude=-83.7430') &&
  weatherCalls[0].url.includes('current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,precipitation') && weatherCalls[0].url.includes('timezone=America/Detroit'));
weatherCalls = [];
global.fetch = async (url, init) => {
  weatherCalls.push({ url: String(url), headers: init?.headers || {} });
  if (String(url).includes('open-meteo')) return new Response('{"reason":"Daily API request limit exceeded"}', { status: 429 });
  if (String(url).includes('api.weather.gov')) return new Response(JSON.stringify(nws), { status: 200 });
  return new Response('{}', { status: 404 });
};
body = await (await handleWeather(req(), ctx, cors)).json();
check('weather: Open-Meteo 429 -> NWS fallback', body.source === 'nws' && body.desc === 'clear');
check('weather: NWS asked with an identifying User-Agent', weatherCalls.some((c) => c.url.includes('api.weather.gov') && /camr\.one/.test(c.headers['user-agent'])));
global.fetch = async () => new Response('nope', { status: 503 });
res = await handleWeather(req(), ctx, cors);
check('weather: every source down and nothing cached -> 503 no-store', res.status === 503 && res.headers.get('cache-control') === 'no-store');

// Cache API: fresh for 20 minutes, stale copy served when upstream fails.
const realNow = Date.now;
let now = Date.UTC(2026, 11, 1, 17);
Date.now = () => now;
const cacheStore = new Map();
globalThis.caches = { default: {
  async match(k) { const e = cacheStore.get(k); return e ? new Response(e.body, { headers: e.headers }) : undefined; },
  async put(k, r) { cacheStore.set(k, { body: await r.text(), headers: Object.fromEntries(r.headers) }); },
} };
const waits = [];
const cacheCtx = { waitUntil: (p) => waits.push(p) };
let upstream = 0;
global.fetch = async (url) => { upstream++; return new Response(JSON.stringify(openMeteo), { status: 200 }); };
await handleWeather(req(), cacheCtx, cors);
await Promise.all(waits);
await handleWeather(req(), cacheCtx, cors);
check('weather: second request within 20 min served from cache', upstream === 1);
now += 21 * 60e3;
await handleWeather(req(), cacheCtx, cors);
await Promise.all(waits);
check('weather: refreshed after 20 min', upstream === 2);
now += 21 * 60e3;
global.fetch = async () => new Response('down', { status: 500 });
res = await handleWeather(req(), cacheCtx, cors);
check('weather: upstream down -> last cached reading served', res.status === 200 && (await res.json()).tempC === 1.3);
delete globalThis.caches;
Date.now = realNow;

// ---------- GitHub contributions ----------
const contribApi = { total: { lastYear: 2660 }, contributions: [
  { date: '2026-12-01', count: 3, level: 2 }, { date: '2025-11-30', count: 0, level: 0 }, { date: '2026-06-01', count: 40, level: 9 }, { date: 'junk', count: 1, level: 1 },
] };
const mapped = fromContributionsApi(contribApi);
check('contributions API mapped: total, sorted, junk dropped, level clamped',
  mapped.total === 2660 && mapped.contributions.map((c) => c.date).join() === '2025-11-30,2026-06-01,2026-12-01' && mapped.contributions[1].level === 4 &&
  JSON.stringify(Object.keys(mapped.contributions[0])) === '["date","level","count"]');
let ghCalls = [];
global.fetch = async (url) => {
  ghCalls.push(String(url));
  return String(url).includes('jogruber') ? new Response(JSON.stringify(contribApi), { status: 200 }) : new Response('no', { status: 403 });
};
res = await handleGithubContributions(req(), cors, ctx);
body = await res.json();
check('contributions: mirror API is primary (?y=last)', ghCalls[0] === 'https://github-contributions-api.jogruber.de/v4/LuxologyGG?y=last' && body.total === 2660 && body.contributions.length === 3);
check('contributions: 1h downstream cache header kept', res.headers.get('cache-control') === 'public, max-age=3600');
const calendarHtml = `<h2>1,234 contributions in the last year</h2>
  <td data-date="2026-11-30" id="contribution-day-component-0-1" data-level="1"></td>
  <td data-date="2026-12-01" id="contribution-day-component-0-2" data-level="3"></td>
  <tool-tip for="contribution-day-component-0-1">2 contributions on November 30th.</tool-tip>
  <tool-tip for="contribution-day-component-0-2">9 contributions on December 1st.</tool-tip>`;
global.fetch = async (url) => String(url).includes('jogruber') ? new Response('down', { status: 502 }) : new Response(calendarHtml, { status: 200 });
body = await (await handleGithubContributions(req(), cors, ctx)).json();
check('contributions: scrape is the fallback', body.total === 1234 && body.contributions.length === 2 && body.contributions[1].count === 9 && body.contributions[1].level === 3);
global.fetch = async () => new Response('forbidden', { status: 403 });
res = await handleGithubContributions(req(), cors, ctx);
body = await res.json();
check('contributions: both down -> empty graph, 200', res.status === 200 && body.total === 0 && body.contributions.length === 0);

// ---------- latest commit ----------
const commits = [{
  sha: '4a4e5978179391f625c85912130a820bdcb5b099',
  html_url: 'https://github.com/LuxologyGG/mywebsite/commit/4a4e5978179391f625c85912130a820bdcb5b099',
  commit: { message: 'Merge pull request #11 from LuxologyGG/claude/website-refactor-lastfm-jbrfix\n\nSync /mobile, drop CBSC', author: { date: '2026-08-03T23:20:00Z' }, committer: { date: '2026-08-03T23:24:46Z' } },
}];
check('commit mapped: 7-char sha, first line, committer date, url', JSON.stringify(fromCommits(commits)) === JSON.stringify({
  sha: '4a4e597', message: 'Merge pull request #11 from LuxologyGG/claude/website-refactor-lastfm-jbrfix', date: '2026-08-03T23:24:46Z',
  url: 'https://github.com/LuxologyGG/mywebsite/commit/4a4e5978179391f625c85912130a820bdcb5b099' }));
check('crude commit message is not surfaced', fromCommits([{ ...commits[0], commit: { ...commits[0].commit, message: 'fix this shit' } }]).message === null);
let repoCalls = [];
global.fetch = async (url, init) => { repoCalls.push({ url: String(url), headers: init?.headers || {} }); return new Response(JSON.stringify(commits), { status: 200 }); };
body = await (await handleRepo(req(), { GITHUB_TOKEN: 'ghp_test' }, ctx, cors)).json();
check('repo: latest commit on the default branch', repoCalls[0].url === 'https://api.github.com/repos/LuxologyGG/mywebsite/commits?per_page=1' && body.sha === '4a4e597');
check('repo: optional GITHUB_TOKEN sent, User-Agent present', repoCalls[0].headers.authorization === 'Bearer ghp_test' && !!repoCalls[0].headers['user-agent']);
global.fetch = async () => new Response('{"message":"API rate limit exceeded"}', { status: 403 });
res = await handleRepo(req(), {}, ctx, cors);
body = await res.json();
check('repo: failure -> {sha:null}', res.status === 200 && body.sha === null);

console.log(fail === 0 ? '\nPASS — all API cases' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);
