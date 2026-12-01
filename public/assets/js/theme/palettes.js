/*
 * palettes.js: a new tint on every visit.
 *
 * The page head picks the palette before first paint (so nothing flashes) and
 * the colours live in CSS as custom properties. This module reads them back
 * for the canvas engine, handles the visitor's light/dark switch, and paints
 * the favicon in whatever the current palette and room are.
 */

import { registerTheme } from '../field/engine.js';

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
  const m = mode();
  const c = colors();
  const name = registerTheme(`${paletteName()}-${m}`, {
    mode: m, bg: c.bg, lit: c.lit, fg: c.ink, red: c.accent,
    grid: m === 'light' ? 0.11 : 0.075, shadow: m === 'light' ? '#b9b8b1' : '#000000',
  });
  root.dataset.engineTheme = name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', c.bg);
  return name;
}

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
