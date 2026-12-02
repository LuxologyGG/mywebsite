/*
 * home/presence.js: what Camron is doing right now, in a few words, from his
 * Discord presence (data/now.js) and whatever is playing.
 *
 *   describe(p, music) -> { status, act, music, text } or null (no presence: we don't know)
 *     status: online | idle | dnd | offline
 *     act:    coding | playing | watching | null
 *     text:   one short line: "coding camr.one in vs code", "offline · last seen ..."
 *   const w = watchPresence((d) => ...)   polls about every 30 s while the tab is visible (sooner
 *     when the track playing is about to end), and once more when the tab comes back
 *   w.destroy()
 */

import { presence, lastfm } from '../../data/now.js';
import { ago } from '../../core/util.js';

const EDITOR = /^code$|\b(?:visual studio code|vs ?code|vscodium|cursor|windsurf|zed|neovim|nvim|vim|sublime text|sublime|intellij idea|intellij|webstorm|pycharm|android studio|xcode|rider|goland|clion|phpstorm|rubymine|emacs|fleet)\b/i;
const editorName = (n) => (/visual studio code|^code$|vs ?code/i.test(n) ? 'vs code' : n.toLowerCase());

/* "Playing Visual Studio Code" -> { verb: 'playing', name: 'Visual Studio Code' } */
function parse(title) {
  const t = String(title || '').trim();
  if (!t) return null;
  const m = t.match(/^(playing|streaming|listening to|watching|competing in)\s+(.+)$/i);
  return m ? { verb: m[1].toLowerCase(), name: m[2].trim() } : { verb: '', name: t };
}

/* the project an editor names in its details ("Workspace: camr.one", "In camr.one"; never a file) */
const FILE = /\.(js|mjs|ts|tsx|jsx|py|css|scss|html|md|json|rs|go|java|c|cc|cpp|h|rb|swift|kt|vue|svelte|sh|ya?ml|toml|txt|lua|php|sql)$/i;
function project(sub) {
  for (const part of String(sub || '').split('·').map((s) => s.trim())) {
    const m = part.match(/^(workspace|project|in|working on)[:\s]+(.+)$/i);
    const name = m?.[2]?.trim();
    if (!name || name.length > 32) continue;
    if (/^in$/i.test(m[1]) && FILE.test(name)) continue;
    return name;
  }
  return '';
}

/* what an activity is, and how to say it */
function phrase(a, sub = '') {
  if (!a) return null;
  if (EDITOR.test(a.name)) {
    const p = project(sub), ed = editorName(a.name);
    return { act: 'coding', text: p ? `coding ${p} in ${ed}` : `coding in ${ed}` };
  }
  if (a.verb === 'watching' || a.verb === 'streaming') return { act: 'watching', text: `${a.verb} ${a.name}` };
  if (a.verb === 'listening to') return { act: null, text: `listening to ${a.name}` };
  if (a.verb === 'competing in') return { act: 'playing', text: `competing in ${a.name}` };
  if (a.verb === 'playing') return { act: 'playing', text: `playing ${a.name}` };
  return { act: null, text: `in ${a.name}` };
}

/* the hour in Ann Arbor, for "probably asleep" */
function aaHour() {
  try { return +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', hour: 'numeric', hourCycle: 'h23' }).format(new Date()); } catch { return 12; }
}

export function describe(p, music = null) {
  if (!p) return null;
  const status = ['online', 'idle', 'dnd', 'offline'].includes(p.status) ? p.status : 'offline';
  const line = String(p.line || '');
  if (status === 'offline') {
    const last = line.match(/^last seen in (.+)$/i);
    const ph = last ? phrase(parse(last[1])) : null;
    const when = p.since ? ago(p.since) : '';
    const h = aaHour();
    const text = ph ? `offline · was ${ph.text}${when ? ` ${when}` : ''}` : h >= 1 && h < 7 ? 'offline · probably asleep' : 'offline · away from the keyboard';
    return { status, act: null, music: null, text };
  }
  // the activity itself when data/now.js passes it on (p.activity: { name, type, details, state }),
  // else what its line says ("Playing Visual Studio Code")
  const VERB = { 0: 'playing', 1: 'streaming', 2: 'listening to', 3: 'watching', 5: 'competing in' };
  const a = p.activity?.name ? { verb: VERB[p.activity.type] || '', name: p.activity.name } : null;
  const busy = a || (line && !/^(not doing much|away from the keyboard)$/i.test(line));
  const ph = a ? phrase(a, [p.activity.details, p.activity.state].filter(Boolean).join(' · ')) : busy ? phrase(parse(line), p.sub) : null;
  if (ph) return { status, act: ph.act, music, text: ph.text };
  if (music) return { status, act: null, music, text: `listening to ${music.title}${music.artist ? `, ${music.artist}` : ''}` };
  const custom = p.sub ? ` · ${p.sub}` : '';
  const text = status === 'idle' ? `idle${custom || ' · stepped away'}` : status === 'dnd' ? `heads down${custom}` : `online${custom || ' now'}`;
  return { status, act: null, music: null, text };
}

export function watchPresence(onChange) {
  let dead = false, timer = 0, lastAt = 0, waiting = false, busy = false, known = false, misses = 0;
  async function poll() {
    clearTimeout(timer); timer = 0;
    if (dead || busy) return;
    // a hidden tab asks nothing; it asks again when it is back
    if (document.hidden) { waiting = true; return; }
    waiting = false;
    busy = true;
    lastAt = Date.now();
    let p = null, music = null;
    try {
      p = await presence();
      if (!dead && p) {
        music = p.music?.title ? p.music : null;
        if (!music) { const lf = await lastfm(); if (lf?.live && lf.title) music = lf; }
      }
    } catch { /* quiet: we just don't know */ }
    busy = false;
    if (dead) return;
    // a poll that failed says nothing new: what was known stands (the record keeps playing) and it
    // asks again soon; only a few misses in a row mean we no longer know
    if (!p && known && misses < 3) { misses++; timer = setTimeout(poll, 4000 * 2 ** misses); return; }
    misses = 0;
    known = !!p;
    try { onChange(describe(p, music), p); } catch (err) { console.error(err); }
    let ms = 30000;
    // (a track that should have ended and still shows: the usual 30 s, not a poll every few seconds)
    if (music?.end > Date.now()) ms = Math.min(ms, Math.max(5000, music.end - Date.now() + 1500));
    timer = setTimeout(poll, ms);
  }
  const onVis = () => { if (!document.hidden && (waiting || Date.now() - lastAt > 30000)) poll(); };
  document.addEventListener('visibilitychange', onVis);
  poll();
  return {
    destroy() { dead = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); },
  };
}
