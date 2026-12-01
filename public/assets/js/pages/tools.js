/*
 * tools.js: the workbench. Paste and upload are the original scripts, kept as
 * they were and re-skinned; the IP lookup draws the location as an ASCII
 * street map behind the page.
 */

import { $, $$, h, copy, toast } from '../core/util.js';
import { getJSON, isLocalStatic } from '../core/api.js';
import { asciiCity } from '../field/map.js';
import { initThemeToggle, syncEngineTheme, setFavicon } from '../theme/palettes.js';

const AA = [42.2808, -83.743];

function tabs() {
  const wrap = $('[data-tabs]'), thumb = $('.thumb', wrap);
  const place = () => {
    const b = $('[aria-selected="true"]', wrap);
    const r = b.getBoundingClientRect(), p = wrap.getBoundingClientRect();
    thumb.style.width = `${r.width}px`; thumb.style.transform = `translateX(${r.left - p.left}px)`;
  };
  const select = (name, push = true) => {
    $$('[role="tab"]', wrap).forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
    $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
    place();
    if (push) {
      const path = name === 'paste' ? '/paste' : name === 'upload' ? '/upload' : '/tools#ip';
      if (!(location.pathname.startsWith('/paste/') && name === 'paste')) history.replaceState(null, '', path);
    }
    if (name === 'upload') window.UploadApp?.open();
  };
  wrap.addEventListener('click', (e) => { const b = e.target.closest('[role="tab"]'); if (b) select(b.dataset.tab); });
  wrap.addEventListener('keydown', (e) => {
    const list = $$('[role="tab"]', wrap);
    const i = list.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = list[(i + step + list.length) % list.length];
    next.focus(); select(next.dataset.tab);
  });
  window.addEventListener('resize', place);
  requestAnimationFrame(place);
  return select;
}

let lastLoc = null;
async function city(loc) {
  const cv = $('[data-citymap]');
  if (!cv) return;
  lastLoc = loc;
  cv.style.width = '100vw'; cv.style.height = '100vh';
  await asciiCity(cv, { center: loc, zoom: 14, pins: [{ at: loc, label: 'here, roughly', red: true }], cellW: 8, cellH: 10 });
}
// the street map is inked for one theme; redraw it for the other
window.addEventListener('themechange', () => { if (lastLoc) city(lastLoc); });

function showIp(d) {
  const out = $('[data-ip-out]');
  const rows = [['ip', d.ip], ['city', d.city], ['region', d.region], ['country', d.country], ['network', d.org], ['time zone', d.timezone], ['coordinates', d.loc]];
  if (d.abuse) rows.push(['abuse score', `${d.abuse.abuseConfidenceScore ?? 0}% · ${d.abuse.totalReports || 0} reports`], ['usage', d.abuse.usageType]);
  out.innerHTML = '';
  for (const [k, v] of rows) if (v != null && v !== '') out.append(h('div', {}, h('dt', { text: k }), h('dd', { text: String(v) })));
  out.append(h('div', {}, h('dt', { text: 'copy' }), h('dd', {}, h('button', { class: 'btn small', type: 'button', onclick: () => copy(d.ip, 'IP copied'), text: 'copy ip' }))));
}

async function lookup(ip) {
  const out = $('[data-ip-out]');
  out.innerHTML = '<div><dt>looking</dt><dd>…</dd></div>';
  try {
    const d = await getJSON(`/api/ip${ip ? `?ip=${encodeURIComponent(ip)}` : ''}`, { timeout: 8000 });
    showIp(d);
    if (d.loc) city(d.loc.split(',').map(Number));
  } catch { out.innerHTML = '<div><dt>error</dt><dd>lookup is unavailable right now</dd></div>'; }
}

function boot() {
  syncEngineTheme();
  initThemeToggle($('[data-theme-toggle]'));
  setFavicon({});
  window.showToast = (m) => toast(m);
  const select = tabs();
  window.PasteApp?.init($('[data-panel="paste"]'));
  window.UploadApp?.init($('[data-panel="upload"]'));
  const p = location.pathname;
  if (p.startsWith('/paste')) { select('paste', false); window.PasteApp?.open(p); }
  else if (p === '/upload') select('upload', false);
  else if (location.hash === '#ip') select('ip', false);
  else { select('paste', false); window.PasteApp?.open('/paste'); }
  $('[data-ip-form]').addEventListener('submit', (e) => { e.preventDefault(); lookup(e.target.elements.ip.value.trim()); });
  if (isLocalStatic()) city(AA); else lookup('');
}

boot();
