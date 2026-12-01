/*
 * now.js: the live rail. Discord status and whatever is playing, Ann Arbor's
 * clock and sky, commits as a barcode, and the last deploy.
 */

import { $, $$, h, nf, ago, fmtDate, tzAbbr, esc } from '../core/util.js';
import { getJSON, isLocalStatic } from '../core/api.js';
import { HOMA } from '../content/site.js';

const STATUS = { online: 'online', idle: 'idle', dnd: 'heads down', offline: 'offline' };
let progT = 0;

function fmtMs(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

function setMusic({ title, artist, art, start, end, live, label }) {
  const card = $('[data-music-card]');
  if (!card) return;
  $('[data-music-title]').textContent = title || 'Nothing playing';
  $('[data-music-artist]').textContent = artist || 'the room is quiet';
  $('[data-music-k]').textContent = label || (live ? 'listening now' : 'on repeat');
  const img = $('[data-music-art]');
  if (art) { img.src = art; img.alt = ''; }
  $('[data-vinyl]').classList.toggle('spin', !!live);
  $('[data-music-live]').classList.toggle('on', !!live);
  const bar = $('[data-music-bar]'), times = $('[data-music-times]');
  clearInterval(progT);
  if (live && start && end && end > start) {
    bar.hidden = false; times.hidden = false;
    const tick = () => {
      const el = Math.min(end - start, Math.max(0, Date.now() - start));
      bar.firstElementChild.style.width = `${(el / (end - start)) * 100}%`;
      times.children[0].textContent = fmtMs(el); times.children[1].textContent = fmtMs(end - start);
    };
    tick(); progT = setInterval(tick, 1000);
  } else { bar.hidden = true; times.hidden = true; }
}

async function presence() {
  try {
    const p = await getJSON('/api/presence', { timeout: 7000 });
    const st = p.status || 'offline';
    const dot = $('[data-discord-dot]'); if (dot) dot.className = st;
    const live = $('[data-discord-live]'); live?.classList.toggle('on', st !== 'offline');
    const stateEl = $('[data-discord-state]'); if (stateEl) stateEl.textContent = STATUS[st] || st;
    if (p.pfp) $('[data-discord-avatar]').src = p.pfp;
    const act = (p.activities || []).find((a) => a.name !== 'Spotify') || null;
    const spot = (p.activities || []).find((a) => a.name === 'Spotify' || a.type === '2') || null;
    let l1 = 'Not doing much', l2 = p.customStatus?.name ? `“${p.customStatus.name}”` : '';
    if (act) { l1 = act.title || act.name; l2 = [act.details, act.state].filter(Boolean).join(' · ') || l2; }
    else if (spot) { l1 = 'Listening to music'; }
    else if (st === 'offline' && p.lastActivity) { l1 = 'Last seen'; l2 = `${p.lastActivity.title || p.lastActivity.name}${p.lastActivityTime ? ` · ${ago(p.lastActivityTime)}` : ''}`; }
    else if (st === 'offline') { l1 = 'Away from the keyboard'; }
    $('[data-discord-line1]').textContent = l1;
    $('[data-discord-line2]').textContent = l2 || ' ';
    if (spot) {
      setMusic({ title: spot.details, artist: spot.state, art: spot.assets?.largeImage, start: spot.timestamps?.start, end: spot.timestamps?.end, live: true, label: 'listening now' });
      return true;
    }
  } catch {
    $('[data-discord-line1]').textContent = 'Status unavailable';
  }
  return false;
}

async function lastfm() {
  try {
    const d = await getJSON('/api/lastfm', { timeout: 7000, cache: 10 * 60 * 1000 });
    const t = d.track;
    if (!t) return;
    const art = (t.image || []).map((i) => i['#text']).filter(Boolean).pop();
    setMusic({ title: t.name, artist: t.artist?.name, art, live: false, label: 'on repeat this week' });
  } catch { /* keep the quiet default */ }
}

async function weather() {
  const el = $('[data-aa-weather]');
  try {
    const w = await getJSON('/api/weather', { timeout: 7000, cache: 15 * 60 * 1000 });
    if (w && w.tempC != null) {
      el.innerHTML = `<b>${Math.round(+w.tempF)}°F</b> · ${Math.round(+w.tempC)}°C, ${esc(w.desc || '')}${w.isDay === 0 || w.isDay === false ? ', dark out' : ''}`;
      return;
    }
  } catch { /* try direct */ }
  try {
    const d = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=42.2808&longitude=-83.743&current=temperature_2m,weather_code,is_day&temperature_unit=fahrenheit&timezone=America%2FDetroit', { timeout: 7000, cache: 15 * 60 * 1000 });
    const c = d.current;
    el.innerHTML = `<b>${Math.round(c.temperature_2m)}°F</b> · ${Math.round((c.temperature_2m - 32) / 1.8)}°C${c.is_day ? '' : ', dark out'}`;
  } catch { el.textContent = 'the sky is not answering'; }
}

async function commits() {
  const bc = $('[data-barcode]');
  if (!bc) return;
  try {
    const d = await getJSON('/api/github-contributions', { timeout: 9000, cache: 60 * 60 * 1000 });
    const days = d.contributions || [];
    if (!days.length) throw new Error('empty');
    // weeks, as a barcode: one bar per week
    const weeks = [];
    for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7).reduce((a, b) => a + (b.count || 0), 0));
    const max = Math.max(1, ...weeks);
    bc.innerHTML = '';
    weeks.forEach((w, i) => bc.append(h('i', { class: `${w ? '' : 'z'}${i === weeks.length - 1 ? ' today' : ''}`, style: `height:${Math.max(4, (w / max) * 100)}%`, title: `${w} commits, week of ${fmtDate(days[i * 7]?.date)}` })));
    $('[data-commits-total]').textContent = nf(typeof d.total === 'object' ? d.total.lastYear : d.total);
  } catch {
    bc.innerHTML = '<span class="sub">GitHub is not answering</span>';
  }
  try {
    const r = await getJSON('/api/repo', { timeout: 8000, cache: 30 * 60 * 1000 });
    if (r.sha) {
      $('[data-repo]').innerHTML = `last deploy <b>${esc(r.sha)}</b> · ${esc(ago(new Date(r.date).getTime()))}`;
      const dep = $('[data-i-deploy]'); if (dep) dep.textContent = r.sha;
      const deps = $('[data-i-deploy-s]'); if (deps) deps.textContent = `${r.message} · ${fmtDate(r.date)}`;
    }
  } catch { /* fine */ }
}

function homaDays() {
  const el = $('[data-homa-days]');
  if (!el) return;
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(HOMA.started)) / 86400000));
  el.textContent = nf(days);
}

export function initNow() {
  homaDays();
  const tz = $('[data-aa-tz]'); if (tz) tz.textContent = tzAbbr('America/Detroit');
  const aa = () => { const el = $('[data-aa-time]'); if (el) el.textContent = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()); };
  aa(); setInterval(aa, 10000);
  if (isLocalStatic()) { weather(); return; }
  presence().then((playing) => { if (!playing) lastfm(); });
  setInterval(() => presence().then((playing) => { if (!playing) lastfm(); }), 30000);
  weather();
  commits();
}
