/*
 * now.js: the live bits for the now room. Discord status and whatever is
 * playing, Ann Arbor's sky, and the visitor's own location (for the radar).
 * Every call has a timeout and a quiet fallback.
 */

import { getJSON, isLocalStatic } from '../core/api.js';

const STATUS = { online: 'online', idle: 'idle', dnd: 'heads down', offline: 'offline' };

export async function presence() {
  if (isLocalStatic()) return null;
  try {
    const p = await getJSON('/api/presence', { timeout: 7000 });
    const st = p.status || 'offline';
    const acts = p.activities || [];
    const act = acts.find((a) => a.name !== 'Spotify') || null;
    const spot = acts.find((a) => a.name === 'Spotify' || a.type === '2') || null;
    let line = 'not doing much', sub = p.customStatus?.name || '';
    if (act) { line = act.title || act.name; sub = [act.details, act.state].filter(Boolean).join(' · ') || sub; }
    else if (st === 'offline' && p.lastActivity) { line = `last seen in ${p.lastActivity.title || p.lastActivity.name}`; sub = ''; }
    else if (st === 'offline') line = 'away from the keyboard';
    const music = spot ? { title: spot.details, artist: spot.state, art: spot.assets?.largeImage, start: spot.timestamps?.start, end: spot.timestamps?.end, live: true } : null;
    const activity = act ? { name: act.name, type: act.type, details: act.details, state: act.state } : null;
    return { status: st, label: STATUS[st] || st, line, sub, pfp: p.pfp, since: p.lastActivityTime || null, music, activity };
  } catch { return null; }
}

export async function lastfm() {
  if (isLocalStatic()) return null;
  try {
    const d = await getJSON('/api/lastfm', { timeout: 7000, cache: 10 * 60 * 1000 });
    const t = d.track;
    if (!t) return null;
    const art = (t.image || []).map((i) => i['#text']).filter(Boolean).pop();
    return { title: t.name, artist: t.artist?.name || t.artist?.['#text'], art, live: !!t['@attr']?.nowplaying };
  } catch { return null; }
}

const WX = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 61: 'rain', 63: 'rain', 65: 'heavy rain', 71: 'snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'snow showers', 95: 'thunderstorms' };
export async function weather() {
  try {
    if (!isLocalStatic()) {
      const w = await getJSON('/api/weather', { timeout: 7000, cache: 15 * 60 * 1000 });
      if (w && w.tempF != null) return { f: Math.round(+w.tempF), c: Math.round(+w.tempC), desc: w.desc || '', dark: w.isDay === 0 || w.isDay === false };
    }
  } catch { /* try direct */ }
  try {
    const d = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=42.2808&longitude=-83.743&current=temperature_2m,weather_code,is_day&temperature_unit=fahrenheit&timezone=America%2FDetroit', { timeout: 7000, cache: 15 * 60 * 1000 });
    const c = d.current;
    return { f: Math.round(c.temperature_2m), c: Math.round((c.temperature_2m - 32) / 1.8), desc: WX[c.weather_code] || '', dark: !c.is_day };
  } catch { return null; }
}

/* where the visitor roughly is (city-level, from the Worker), for the radar */
export async function whereAreYou() {
  if (isLocalStatic()) return null;
  try {
    const ip = await getJSON('/api/ip', { timeout: 5000, cache: 30 * 60 * 1000 });
    if (!ip?.loc) return null;
    const [lat, lng] = ip.loc.split(',').map(Number);
    return { lat, lng, city: ip.city || '', region: ip.region || '' };
  } catch { return null; }
}

export const ANN_ARBOR = [42.2808, -83.743];

/* bearing (radians, 0 = east, clockwise on screen) and great-circle miles from Ann Arbor */
export function fromAnnArbor(lat, lng) {
  const toR = (d) => (d * Math.PI) / 180;
  const [la1, lo1] = ANN_ARBOR.map(toR), la2 = toR(lat), lo2 = toR(lng);
  const y = Math.sin(lo2 - lo1) * Math.cos(la2);
  const x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(lo2 - lo1);
  const brg = Math.atan2(y, x); // 0 = north, clockwise
  const a = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
  const miles = 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return { bearing: brg - Math.PI / 2, miles };
}
