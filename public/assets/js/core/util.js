/* util.js: small shared helpers. */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

/* Each media query list is made once and stays live (the browser keeps .matches current),
 * so these are cheap enough to ask many times a frame. */
const mql = (q) => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(q) : null);
const FINE = mql('(hover: hover) and (pointer: fine)');
const REDUCE = mql('(prefers-reduced-motion: reduce)');
export const fine = () => !!FINE?.matches;
export const reduced = () => !!REDUCE?.matches || document.documentElement.dataset.motion === 'off';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(iso, withDay = true) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!m) return String(y);
  return withDay && d ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${y}`;
}
export function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`;
  return fmtDate(new Date(ts).toISOString(), true);
}
export function clock(tz, opts = {}) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: opts.h12 ?? false, ...opts }).format(new Date());
  } catch { return '--:--'; }
}
export function tzAbbr(tz) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
  } catch { return ''; }
}
export const nf = (n) => (n == null || Number.isNaN(n) ? '…' : Number(n).toLocaleString('en-US'));

let toastTimer = 0;
export function toast(msg) {
  const el = document.querySelector('[data-toast]');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

export async function copy(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); return true; }
  catch {
    const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); return true; } catch { toast(text); return false; } finally { ta.remove(); }
  }
}

export const throttle = (fn, ms) => {
  let last = 0, t = 0;
  return (...a) => {
    const now = performance.now();
    if (now - last >= ms) { last = now; fn(...a); }
    else { clearTimeout(t); t = setTimeout(() => { last = performance.now(); fn(...a); }, ms - (now - last)); }
  };
};

/* Scramble text into place (glyph noise that settles left to right). */
const GLYPHS = '.:-=+*#%@/\\|_<>01';
export function scramble(el, to, { duration = 900, delay = 0 } = {}) {
  if (reduced()) { el.textContent = to; return Promise.resolve(); }
  return new Promise((resolve) => {
    const from = el.textContent;
    const len = Math.max(from.length, to.length);
    const start = performance.now() + delay;
    const tick = (now) => {
      const p = Math.min(1, Math.max(0, (now - start) / duration));
      let out = '';
      for (let i = 0; i < len; i++) {
        const settle = i / len;
        if (p >= settle + 0.15 || p === 1) out += to[i] || '';
        else if (p > settle - 0.25) out += to[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
        else out += from[i] || '';
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
}
