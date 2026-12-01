/*
 * feed.js: publications and writing, from /api/feed (ORCID + Crossref + the
 * manual list, deduplicated server-side; homa.bio essays; LinkedIn posts).
 */

import { $, $$, h, esc, fmtDate, ago, fine, reduced } from '../core/util.js';
import { feed as loadFeed } from '../core/api.js';
import { motifForTitle } from '../content/site.js';
import { MiniSpecimen } from '../field/mini.js';

const TYPE = { 'journal-article': 'journal', 'case-report': 'case report', abstract: 'abstract', preprint: 'preprint', 'working-paper': 'preprint', presentation: 'talk' };

function authors(list) {
  if (!list || !list.length) return '';
  const me = (a) => /farjami/i.test(a);
  const fmt = (a) => { const parts = a.split(' '); const last = parts.pop(); return `${last}, ${parts.map((p) => p[0] + '.').join(' ')}`; };
  let shown = list.length > 6 ? [...list.slice(0, 3), '…', ...list.filter(me)] : list;
  shown = [...new Set(shown)];
  return shown.map((a) => (a === '…' ? '…' : me(a) ? `<b>${esc(fmt(a))}</b>` : esc(fmt(a)))).join(', ');
}

function pubItem(p) {
  const li = h('li');
  const year = p.year ? `(${esc(p.year)}${p.month ? `, ${esc(fmtDate(`${p.year}-${String(p.month).padStart(2, '0')}`, false).split(' ')[0])}` : ''})` : '';
  const au = authors(p.authors);
  const title = p.url ? `<a class="ti" href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : `<span class="ti">${esc(p.title)}</span>`;
  const tags = [];
  if (p.role) tags.push(`<span class="tag ${/first|sole/.test(p.role) ? 'red' : 'ink'}">${esc(p.role)}</span>`);
  if (p.type && TYPE[p.type]) tags.push(`<span class="tag">${TYPE[p.type]}</span>`);
  if (p.versions && p.versions.length) tags.push(`<button type="button" class="tag" data-vers aria-expanded="false">${p.versions.length + 1} versions merged</button>`);
  const doi = p.doi ? `<a class="doi" href="https://doi.org/${esc(p.doi)}" target="_blank" rel="noopener">doi:${esc(p.doi)}</a>` : '';
  li.innerHTML = `${au ? `<div class="au">${au} ${year}</div>` : `<div class="au">${year}</div>`}${title}<div class="ve"><i>${esc(p.venue || '')}</i></div><div class="meta">${tags.join('')}${doi}</div>`;
  if (p.versions && p.versions.length) {
    const v = h('div', { class: 'vers' });
    for (const x of p.versions) v.append(h('a', { href: x.url || (x.doi ? `https://doi.org/${x.doi}` : '#'), target: '_blank', rel: 'noopener' }, `↳ ${x.label || 'version'}${x.year ? ` · ${x.year}` : ''}${x.doi ? ` · doi:${x.doi}` : ''}`));
    li.append(v);
    li.querySelector('[data-vers]').addEventListener('click', (e) => { const open = li.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); });
  }
  return li;
}

function renderPubs(data) {
  const bib = $('[data-bib]'), talks = $('[data-talks]');
  if (!bib) return;
  const pubs = (data.publications || []).filter((p) => p.type !== 'presentation');
  const pres = (data.publications || []).filter((p) => p.type === 'presentation');
  bib.innerHTML = ''; talks.innerHTML = '';
  pubs.forEach((p) => bib.append(pubItem(p)));
  pres.forEach((p) => talks.append(pubItem(p)));
  const s = data.sources || {};
  const merged = (data.publications || []).reduce((a, p) => a + (p.versions?.length || 0), 0);
  $('[data-sync]').innerHTML = `<span>ORCID <b>${esc(s.orcid || '…')}</b></span><span>Crossref <b>${esc(s.crossref || '…')}</b></span><span><b>${merged}</b> duplicate versions merged</span><span>updated <b>${data.updatedAt ? ago(Date.parse(data.updatedAt)) : '…'}</b></span>`;
}

let posts = [], filter = 'all', showAll = false;
function renderPosts() {
  const ul = $('[data-posts]');
  if (!ul) return;
  const list = posts.filter((p) => filter === 'all' || p.source === filter);
  const max = showAll ? list.length : 8;
  ul.innerHTML = '';
  if (!list.length) {
    ul.append(h('li', { class: 'empty', text: filter === 'linkedin' ? 'Nothing from LinkedIn yet. LinkedIn does not let sites read a member\'s posts, so these get added by hand.' : 'Nothing here yet.' }));
  }
  list.slice(0, max).forEach((p) => {
    const src = p.source === 'homa' ? 'homa.bio' : p.source === 'linkedin' ? 'linkedin' : 'camr.one';
    const meta = [p.readMins ? `${p.readMins} min` : null, p.citations ? `${p.citations} refs` : null].filter(Boolean).join(' · ');
    const inner = [h('time', { datetime: p.date, text: fmtDate(p.date) }), h('div', {}, h('span', { class: 'ti', text: p.title }), p.desc ? h('span', { class: 'de', text: p.desc }) : null), h('div', { class: 'src', html: `<b>${esc(src)}</b>${esc(meta)}` })];
    const a = p.url ? h('a', { href: p.url, target: /^https?:/.test(p.url) ? '_blank' : null, rel: 'noopener', dataset: { motif: motifForTitle(p.title), cap: `${src}${meta ? ' · ' + meta : ''}` } }, ...inner) : h('a', { role: 'presentation', dataset: { motif: motifForTitle(p.title), cap: 'draft, not published yet' } }, ...inner);
    ul.append(h('li', { class: 'post' }, a));
  });
  const more = $('[data-more]');
  if (more) { more.hidden = list.length <= 8; more.textContent = showAll ? 'show fewer' : `show all ${list.length}`; }
}

function initFilters() {
  const wrap = $('[data-filters]');
  if (!wrap) return;
  const thumb = $('.thumb', wrap);
  const place = () => {
    const b = $('button[aria-pressed="true"]', wrap);
    if (!b || !thumb) return;
    const r = b.getBoundingClientRect(), p = wrap.getBoundingClientRect();
    thumb.style.width = `${r.width}px`; thumb.style.transform = `translateX(${r.left - p.left}px)`;
  };
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('button', wrap).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    filter = b.dataset.src;
    place();
    renderPosts();
  });
  window.addEventListener('resize', place);
  requestAnimationFrame(place);
  setTimeout(place, 400);
  $('[data-more]')?.addEventListener('click', () => { showAll = !showAll; renderPosts(); });
}

/* a specimen that follows the cursor over the writing list */
function initPeek() {
  const peek = $('[data-peek]'), ul = $('[data-posts]');
  if (!peek || !ul || !fine()) return;
  let mini = null, motif = null, x = 0, y = 0, tx = 0, ty = 0, raf = 0;
  const loop = () => {
    x += (tx - x) * 0.16; y += (ty - y) * 0.16;
    peek.style.transform = `translate(${x}px, ${y}px) rotate(${Math.max(-6, Math.min(6, (tx - x) * 0.05))}deg)`;
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.3 ? requestAnimationFrame(loop) : 0;
  };
  ul.addEventListener('pointermove', (e) => {
    const a = e.target.closest('a[data-motif]');
    if (!a) return;
    tx = e.clientX + 24; ty = e.clientY - 120;
    if (tx + 320 > window.innerWidth) tx = e.clientX - 330;
    if (!raf) raf = requestAnimationFrame(loop);
    if (a.dataset.motif !== motif) {
      motif = a.dataset.motif;
      mini?.destroy();
      const cv = peek.querySelector('canvas'); const fresh = cv.cloneNode(false); cv.replaceWith(fresh);
      mini = new MiniSpecimen(fresh, motif, { cellW: 6, cellH: 8, zoom: 0.9, stamps: false, fps: 40 });
    }
    $('[data-peek-cap]', peek).textContent = a.dataset.cap || '';
    peek.classList.add('on');
  }, { passive: true });
  // gone means gone: once the fade-out ends, an invisible peek stops drawing
  let stopT = 0;
  const stop = () => {
    peek.classList.remove('on');
    clearTimeout(stopT);
    stopT = setTimeout(() => { if (!peek.classList.contains('on')) { mini?.destroy(); mini = null; motif = null; } }, 400);
  };
  ul.addEventListener('pointerleave', stop);
  window.addEventListener('scroll', () => { if (peek.classList.contains('on')) stop(); }, { passive: true });
}

export async function initFeed() {
  initFilters();
  initPeek();
  let baked = null, live = null;
  const apply = (data) => {
    renderPubs(data);
    posts = (data.writing || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    renderPosts();
  };
  const onLive = (d, bakedCopy) => {
    // a source that failed live (and had no saved copy) keeps its baked posts
    const failed = Object.entries(d.sources || {}).filter(([, v]) => v === 'error').map(([k]) => k);
    if (bakedCopy && failed.length) {
      const have = new Set((d.writing || []).map((w) => w.url));
      const keep = (bakedCopy.writing || []).filter((w) => failed.includes(w.source) && !have.has(w.url));
      d = { ...d, writing: [...(d.writing || []), ...keep] };
    }
    live = d;
    apply(d);
  };
  try { baked = await loadFeed(onLive); } catch { baked = null; }
  if (live) return live;
  if (!baked) { $('[data-bib]').innerHTML = '<li class="dim">The bibliography is offline right now. <a class="link" href="https://orcid.org/0009-0007-9651-9681">ORCID has it.</a></li>'; return null; }
  apply(baked);
  return baked;
}
