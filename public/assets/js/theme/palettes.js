/*
 * palettes.js: a new tint on every visit.
 *
 * The page head picks the palette before first paint (so nothing flashes) and
 * the colours live in CSS as custom properties. This module reads them back
 * for the canvas engine, handles the visitor's light/dark switch, and paints
 * the favicon in whatever the current palette and room are.
 */

import { registerTheme, resetAtlases } from '../field/engine.js';
import { addSurface } from '../field/loop.js';

export const PALETTES = ['hemoglobin', 'phosphor', 'cobalt', 'amber', 'orchid', 'glacier', 'coral'];

const root = document.documentElement;
const cssVar = (name) => getComputedStyle(root).getPropertyValue(name).trim();

/* Normalise whatever the browser hands back (#abc, #aabbcc, rgb()) to #rrggbb. */
function hex(v) {
  v = String(v || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`.toLowerCase();
  const m = v.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('')}`;
  return '#888888';
}

export const mode = () => (root.dataset.theme === 'light' ? 'light' : 'dark');
export const paletteName = () => root.dataset.palette || 'hemoglobin';

export function colors() {
  return { bg: hex(cssVar('--bg')), lit: hex(cssVar('--lit')), ink: hex(cssVar('--ink')), ink3: hex(cssVar('--ink-3')), accent: hex(cssVar('--accent')) };
}

/* Register the current palette with the canvas engine and return its name. */
export function syncEngineTheme() {
  if (T) follow(); // a light/dark switch or a new palette under a borrowed one: borrow again for it
  const m = mode();
  const c = colors();
  // a borrowed palette registers under a fresh name every time, so no canvas reuses a stale glyph atlas
  const name = registerTheme(`${paletteName()}-${m}${T ? `~${(T.n = ++tintN)}` : ''}`, {
    mode: m, bg: c.bg, lit: c.lit, fg: c.ink, red: c.accent,
    grid: m === 'light' ? 0.11 : 0.075, shadow: m === 'light' ? '#b9b8b1' : '#000000',
  });
  root.dataset.engineTheme = name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.bg);
  return name;
}

/* ── a borrowed palette: for a while the page wears colours taken from a picture ──
 * Home does it with the cover of whatever is playing.
 *
 *   tint({ accent, accents, wash, flat }, { ms })   ease this visit's palette toward the picture's:
 *       accents are its loudest colours, loudest first (the one that needs the least pushing lighter
 *       or darker to read on this background becomes the accent; accent alone works too), wash its
 *       biggest (a little of it goes into the background, the panels and the light); flat: a grey
 *       picture, which keeps the palette's own accent. Called again, it eases on to the new one.
 *   untint({ ms, now })   ease back, then take every trace away (the inline properties, the engine
 *       theme), so this visit's own palette is back exactly; now: true does it at once.
 *   tinted()   whether a borrowed palette is on (or on its way out)
 *
 * CSS follows every frame (inline custom properties on <html>); the canvases follow in a few steps,
 * each in an idle moment (each is a new glyph atlas; the in-between ones are thrown away at the end). */
const BORROWED = ['--bg', '--bg-2', '--lit', '--accent', '--accent-ink'];
const STEPS = 5;
let T = null, tintN = 0, tintSurf = null;

const rgbOf = (x) => { const n = parseInt(x.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const mixHex = (a, b, t) => { const A = rgbOf(a), B = rgbOf(b); return toHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); };
function toHsl(x) {
  const [r, g, b] = rgbOf(x).map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, hp = (((h % 360) + 360) % 360) / 60, x = c * (1 - Math.abs((hp % 2) - 1)), m = l - c / 2;
  const [r, g, b] = hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x];
  return toHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}
const lum = (x) => { const [r, g, b] = rgbOf(x).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

/* the stylesheet's own colours for this palette and mode (an inline tint is lifted for a moment to read them) */
function stylesheetColors() {
  const st = root.style, held = BORROWED.map((p) => st.getPropertyValue(p));
  for (const p of BORROWED) st.removeProperty(p);
  const cs = getComputedStyle(root), out = {};
  for (const p of BORROWED) out[p] = hex(cs.getPropertyValue(p));
  BORROWED.forEach((p, i) => { if (held[i]) st.setProperty(p, held[i]); });
  return out;
}

/* what a picture's colours become on this palette: the grounds keep about the palette's own darkness
 * (or lightness) and take the picture's hue; the accent keeps its hue and finds its contrast */
function borrow(sw, base, m) {
  const dark = m !== 'light';
  const [wh, ws] = toHsl(sw.wash);
  const wsat = Math.min(0.62, ws);
  // a colourful picture takes the grounds to a deep (or pale) version of its hue; a grey one only tints them
  const lift = Math.min(1, ws * 2.5);
  const ground = (x, s, l, k) => { const bl = toHsl(x)[2]; return mixHex(x, fromHsl(wh, wsat * s, bl + (l - bl) * lift), k); };
  const out = dark
    ? { '--bg': ground(base['--bg'], 0.75, 0.065, 0.85), '--bg-2': ground(base['--bg-2'], 0.7, 0.095, 0.85), '--lit': ground(base['--lit'], 0.65, 0.13, 0.85) }
    : { '--bg': ground(base['--bg'], 0.5, 0.895, 0.75), '--bg-2': ground(base['--bg-2'], 0.5, 0.855, 0.75), '--lit': ground(base['--lit'], 0.4, 0.955, 0.75) };
  if (sw.flat) { out['--accent'] = base['--accent']; out['--accent-ink'] = base['--accent-ink']; }
  else {
    // of the picture's loud colours, the one that needs the least pushing to read here (the loudest wins a tie)
    let best = null;
    (sw.accents?.length ? sw.accents : [sw.accent]).forEach((c, rank) => {
      const [ah, as0, al0] = toHsl(c);
      const as = Math.min(0.9, Math.max(as0, 0.55));
      let al = dark ? Math.min(0.74, Math.max(al0, 0.56)) : Math.min(0.42, Math.max(al0, 0.26));
      let acc = fromHsl(ah, as, al);
      for (let i = 0; i < 30 && contrast(acc, out['--bg']) < (dark ? 5.6 : 4.9); i++) { al += dark ? 0.012 : -0.012; acc = fromHsl(ah, as, al); }
      const cost = Math.abs(al - al0) + Math.abs(as - as0) * 0.5 + rank * 0.12;
      if (!best || cost < best.cost) best = { acc, ah, cost };
    });
    out['--accent'] = best.acc;
    out['--accent-ink'] = lum(best.acc) > 0.18 ? fromHsl(best.ah, 0.55, 0.045) : fromHsl(best.ah, 0.7, 0.975);
  }
  return out;
}

const applyTint = (cur) => { for (const p of BORROWED) root.style.setProperty(p, cur[p]); };
const easeTint = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/* the palette or the mode changed under the tint: borrow again for the new one, and land on it */
function follow() {
  const key = `${paletteName()}-${mode()}`;
  if (key === T.key) return;
  T.key = key;
  T.base = stylesheetColors();
  T.to = T.sw ? borrow(T.sw, T.base, mode()) : { ...T.base };
  T.from = { ...T.to };
  T.cur = { ...T.to };
  applyTint(T.cur);
}

function retheme(final) {
  if (final) resetAtlases(); // the in-between atlases go; every canvas makes the one it needs next
  const name = syncEngineTheme();
  window.dispatchEvent(new CustomEvent('themechange', { detail: name }));
  if (final) setFavicon({});
}
/* a canvas step costs a glyph atlas and a redraw of every canvas (~10 ms): it waits for an idle moment
 * (never long), so it never lands in the middle of a frame. Steps that pile up go as one. */
let stepH = 0, stepFinal = false;
const idleCb = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 120 }) : setTimeout(fn, 16));
const idleCancel = (h) => (window.cancelIdleCallback ? window.cancelIdleCallback(h) : clearTimeout(h));
function stepSoon(final) {
  stepFinal = stepFinal || final;
  if (stepH) return;
  stepH = idleCb(() => { stepH = 0; const f = stepFinal; stepFinal = false; retheme(f); });
}
function stepCancel() { if (stepH) idleCancel(stepH); stepH = 0; stepFinal = false; }

function tintFrame() {
  if (!T) { tintSurf?.pause(); return; }
  const p = Math.min(1, (performance.now() - T.t0) / Math.max(1, T.ms));
  const k = easeTint(p);
  for (const prop of BORROWED) T.cur[prop] = mixHex(T.from[prop], T.to[prop], k);
  applyTint(T.cur);
  const want = p >= 1 ? STEPS : Math.floor(p * STEPS);
  if (want <= T.step) return;
  T.step = want;
  if (p < 1) { stepSoon(false); return; }
  tintSurf.pause();
  if (T.sw) stepSoon(true); else clearTint(false);
}

/* every trace of the tint goes; the visit's palette is what the stylesheet says again (at once, or with
 * the canvases' last step in the next idle moment, when the colours have already eased back) */
function clearTint(now = true) {
  tintSurf?.pause();
  for (const p of BORROWED) root.style.removeProperty(p);
  T = null;
  if (now) { stepCancel(); retheme(true); } else stepSoon(true);
}

export function tint(sw, { ms = 1300 } = {}) {
  if (!sw?.accent || !sw?.wash) return;
  const key = `${paletteName()}-${mode()}`;
  const base = T && T.key === key ? T.base : stylesheetColors();
  const from = T ? { ...T.cur } : { ...base };
  T = { sw, key, base, from, cur: { ...from }, to: borrow(sw, base, mode()), t0: performance.now(), ms, step: 0, n: T?.n || 0 };
  if (!tintSurf) tintSurf = addSurface(null, tintFrame, { fps: 60 });
  else tintSurf.resume();
}

export function untint({ ms = 900, now = false } = {}) {
  // already back, with the canvases' last step still waiting for an idle moment: now means now
  if (!T) { if (now && stepH) { stepCancel(); retheme(true); } return; }
  if (now || ms <= 0) { clearTint(true); return; }
  T.sw = null;
  T.from = { ...T.cur };
  T.to = { ...T.base };
  T.t0 = performance.now();
  T.ms = ms;
  T.step = 0;
  tintSurf.resume();
}

export const tinted = () => !!T;

/* ── favicon: a pixel mark in the palette's colours, one per room ── */
// 5x5 bitmaps, read row by row; 'c' is the house mark
const MARKS = {
  c: ['.###.', '#....', '#....', '#....', '.###.'],
  work: ['.#.#.', '#####', '.#.#.', '#####', '.#.#.'],
  research: ['.###.', '#...#', '#.#.#', '#...#', '.###.'],
  writing: ['#####', '..#..', '..#..', '..#..', '.###.'],
  resume: ['.....', '..#..', '#.#.#', '...#.', '.....'],
  now: ['..#..', '.#.#.', '#.#.#', '.#.#.', '..#..'],
  guestbook: ['###..', '#..#.', '#...#', '#..#.', '###..'],
};
let favRoom = 'c', favAway = false, favPing = false;
export function setFavicon(opts = {}) {
  if ('room' in opts) favRoom = MARKS[opts.room] ? opts.room : 'c';
  if ('away' in opts) favAway = !!opts.away;
  if ('ping' in opts) favPing = !!opts.ping;
  const c = colors();
  const S = 64, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rr = (x, y, w, hh, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, hh, r) : g.rect(x, y, w, hh); g.fill(); };
  g.fillStyle = mode() === 'light' ? c.ink : c.bg; // the tile stays dark in both themes, so it reads in any tab strip
  rr(0, 0, S, S, 14);
  const bm = MARKS[favRoom], cell = 9.2, pad = (S - cell * 5) / 2;
  g.fillStyle = favAway ? c.ink3 : c.accent;
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) if (bm[y][x] === '#') rr(pad + x * cell + 0.8, pad + y * cell + 0.8, cell - 1.6, cell - 1.6, 2.2);
  if (favPing) { g.fillStyle = '#ffffff'; g.beginPath(); g.arc(S - 11, 11, 8, 0, Math.PI * 2); g.fill(); g.fillStyle = c.accent; g.beginPath(); g.arc(S - 11, 11, 5.5, 0, Math.PI * 2); g.fill(); }
  let link = document.querySelector('link[rel="icon"][data-live]');
  if (!link) {
    // the static svg is the no-js fallback; once this takes over it goes, or browsers keep showing it
    document.querySelectorAll('link[rel~="icon"]').forEach((l) => l.remove());
    link = document.createElement('link');
    link.rel = 'icon'; link.type = 'image/png'; link.dataset.live = '';
    document.head.append(link);
  }
  link.href = cv.toDataURL('image/png');
}

/* ── light / dark ── */
export function initThemeToggle(btn) {
  const set = (m) => {
    root.dataset.theme = m;
    try { localStorage.setItem('theme', m); } catch { /* private mode */ }
    const name = syncEngineTheme();
    setFavicon({});
    window.dispatchEvent(new CustomEvent('themechange', { detail: name }));
  };
  btn?.addEventListener('click', () => {
    const next = mode() === 'light' ? 'dark' : 'light';
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduce) { set(next); return; }
    const r = btn.getBoundingClientRect();
    root.style.setProperty('--vx', `${r.left + r.width / 2}px`);
    root.style.setProperty('--vy', `${r.top + r.height / 2}px`);
    document.startViewTransition(() => set(next));
  });
  return set;
}
