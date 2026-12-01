import { preflight, fetchJson, SITE_USER_AGENT } from "../lib/http.js";
import { cachedJson } from "../lib/cache.js";

/**
 * GET /api/weather: current conditions in Ann Arbor.
 *
 * Open-Meteo is the primary source. Its free tier rate-limits per egress IP,
 * and Cloudflare egress IPs are shared, so a 429 is a real possibility; the
 * keyless National Weather Service observation for KARB (Ann Arbor airport)
 * is the fallback, and a cached copy up to 6 hours old is the last resort.
 * Fresh results are cached for 20 minutes.
 */

export const WEATHER_CACHE_KEY = "https://camr.one/__cache/weather-v1";
const OPEN_METEO_URL =
  "https://api.open-meteo.com/v1/forecast?latitude=42.2808&longitude=-83.7430" +
  "&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,precipitation" +
  "&timezone=America/Detroit";
const NWS_URL = "https://api.weather.gov/stations/KARB/observations/latest";
const FRESH_MS = 20 * 60 * 1000;
const STALE_KEEP_SECONDS = 6 * 60 * 60;

/** WMO weather interpretation codes -> short lowercase descriptions. */
export const WMO_CODES = {
  0: "clear",
  1: "mostly clear",
  2: "partly cloudy",
  3: "overcast",
  45: "fog",
  48: "freezing fog",
  51: "light drizzle",
  53: "drizzle",
  55: "heavy drizzle",
  56: "freezing drizzle",
  57: "freezing drizzle",
  61: "light rain",
  63: "rain",
  65: "heavy rain",
  66: "freezing rain",
  67: "freezing rain",
  71: "light snow",
  73: "snow",
  75: "heavy snow",
  77: "snow grains",
  80: "light showers",
  81: "showers",
  82: "heavy showers",
  85: "snow showers",
  86: "heavy snow showers",
  95: "thunderstorm",
  96: "thunderstorm with hail",
  99: "thunderstorm with hail",
};

export function describeWeather(code) {
  return WMO_CODES[code] ?? "unknown";
}

const round1 = (n) => Math.round(n * 10) / 10;
const toF = (c) => (c * 9) / 5 + 32;
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function reading({ tempC, feelsC, code, desc, isDay, windKph, precip, updated, source }) {
  return {
    tempC: round1(tempC),
    tempF: Math.round(toF(tempC)),
    feelsC: round1(feelsC),
    feelsF: Math.round(toF(feelsC)),
    code,
    desc,
    isDay,
    windKph: round1(windKph),
    precip: round1(precip),
    updated,
    source,
  };
}

/** Open-Meteo `current` block -> reading; null when the payload is unusable. */
export function fromOpenMeteo(data) {
  const c = data?.current;
  const tempC = num(c?.temperature_2m);
  if (tempC === null) return null;
  const code = Number.isInteger(c.weather_code) ? c.weather_code : null;
  // `time` is local wall-clock time; utc_offset_seconds converts it to UTC.
  const local = typeof c.time === "string" ? Date.parse(`${c.time}Z`) : NaN;
  const offset = num(data.utc_offset_seconds) ?? 0;
  return reading({
    tempC,
    feelsC: num(c.apparent_temperature) ?? tempC,
    code,
    desc: describeWeather(code),
    isDay: c.is_day === 1,
    windKph: num(c.wind_speed_10m) ?? 0,
    precip: num(c.precipitation) ?? 0,
    updated: Number.isFinite(local) ? new Date(local - offset * 1000).toISOString() : null,
    source: "open-meteo",
  });
}

// NWS describes conditions in words; map them onto the nearest WMO code so
// icon logic keyed on `code` keeps working when the fallback is in use.
const NWS_TEXT_CODES = [
  [/thunder|t-storm/, 95],
  [/freezing drizzle/, 56],
  [/freezing rain|sleet|ice pellets/, 66],
  [/snow showers?/, 85],
  [/heavy snow|blizzard/, 75],
  [/light snow|flurr/, 71],
  [/snow/, 73],
  [/drizzle/, 53],
  [/showers?/, 81],
  [/heavy rain/, 65],
  [/light rain/, 61],
  [/rain/, 63],
  [/fog|mist|haze|smoke/, 45],
  [/overcast|mostly cloudy|^cloudy/, 3],
  [/partly (?:cloudy|sunny)/, 2],
  [/mostly (?:clear|sunny)/, 1],
  [/clear|sunny|fair/, 0],
];

export function codeFromText(text) {
  const t = String(text || "").toLowerCase();
  for (const [re, code] of NWS_TEXT_CODES) if (re.test(t)) return code;
  return null;
}

/** NWS latest observation -> reading; null when the payload is unusable. */
export function fromNws(data) {
  const p = data?.properties;
  const tempC = num(p?.temperature?.value);
  if (tempC === null) return null;
  const text = String(p.textDescription || "").trim().toLowerCase();
  const code = codeFromText(text);
  return reading({
    tempC,
    feelsC: num(p.windChill?.value) ?? num(p.heatIndex?.value) ?? tempC,
    code,
    desc: text || describeWeather(code),
    isDay: /\/day\//.test(String(p.icon || "")),
    windKph: num(p.windSpeed?.value) ?? 0,
    precip: num(p.precipitationLastHour?.value) ?? 0,
    updated: p.timestamp ? new Date(p.timestamp).toISOString() : null,
    source: "nws",
  });
}

async function loadWeather() {
  try {
    const primary = fromOpenMeteo(await fetchJson(OPEN_METEO_URL));
    if (primary) return primary;
  } catch {
    /* fall through to NWS */
  }
  const fallback = fromNws(
    await fetchJson(NWS_URL, {
      headers: { accept: "application/geo+json", "user-agent": SITE_USER_AGENT },
    })
  );
  if (!fallback) throw new Error("no weather source answered");
  return fallback;
}

export async function handleWeather(request, ctx, cors) {
  if (request.method === "OPTIONS") return preflight(cors);
  const headers = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=300" };
  try {
    const { data } = await cachedJson({
      key: WEATHER_CACHE_KEY,
      ttlMs: FRESH_MS,
      keepSeconds: STALE_KEEP_SECONDS,
      ctx,
      load: loadWeather,
    });
    return new Response(JSON.stringify(data), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ error: "weather unavailable" }), {
      status: 503,
      headers: { ...headers, "cache-control": "no-store" },
    });
  }
}
