// Page routing for the multi-page site: routeFor() decisions and handlePage() against a fake ASSETS binding.
import worker from '../src/index.js';
import { routeFor, isPageLike, REDIRECTS } from '../src/routes/pages.js';

let fail = 0;
const check = (name, cond) => { console.log((cond ? 'ok   ' : 'FAIL ') + name); if (!cond) fail++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- routeFor: pure decisions ----------
const redirects = {
  '/projects': '/work', '/contact': '/now', '/overview': '/resume', '/blog': '/writing',
  '/blog/': '/writing', '/mobile': '/', '/mobile/': '/', '/projects/': '/work',
};
for (const [path, location] of Object.entries(redirects)) {
  check(`301 ${path} -> ${location}`, same(routeFor(path), { kind: 'redirect', location, status: 301 }));
}
check('redirect table has exactly the five old routes', Object.keys(REDIRECTS).length === 5);
for (const path of ['/work', '/work/', '/research', '/writing', '/resume', '/resume/', '/now', '/guestbook']) {
  check(`room ${path} serves the shell`, same(routeFor(path), { kind: 'page', asset: '/index.html' }));
}
check('/ is a plain asset (the shell itself)', same(routeFor('/'), { kind: 'asset', pageLike: true }));
for (const path of ['/tools', '/tools/', '/upload', '/paste', '/paste/']) {
  check(`${path} serves the tools page`, same(routeFor(path), { kind: 'tools', asset: '/tools/index.html', pasteId: null }));
}
check('/paste/<hex> serves tools with the paste id', routeFor('/paste/64f0c2a1b2c3d4e5f6a7b8c9').pasteId === '64f0c2a1b2c3d4e5f6a7b8c9');
check('/paste/<not hex> is an ordinary page-like path', same(routeFor('/paste/zzz'), { kind: 'asset', pageLike: true }));
check('old /blog/<slug> links fall back to /writing (302)', routeFor('/blog/algae').fallback?.location === '/writing' && routeFor('/blog/algae').fallback?.status === 302);
check('/Blog/algae/ (real asset) passes through', same(routeFor('/Blog/algae/'), { kind: 'asset', pageLike: true }));
check('/dadtest/ passes through', same(routeFor('/dadtest/'), { kind: 'asset', pageLike: true }));
check('/photos/x.jpg is an asset, not page-like', same(routeFor('/photos/x.jpg'), { kind: 'asset', pageLike: false }));
check('isPageLike', isPageLike('/about') && isPageLike('/a/b/') && !isPageLike('/a/b.css') && !isPageLike('/favicon.ico'));

const apis = {
  '/api/presence': 'presence', '/api/lastfm': 'lastfm', '/api/unique': 'unique', '/api/ip': 'ip',
  '/api/upload': 'upload', '/api/github-contributions': 'github', '/api/feed': 'feed',
  '/api/weather': 'weather', '/api/repo': 'repo', '/api/hit': 'room', '/api/stats': 'room',
  '/api/guestbook': 'room', '/api/guestbook/42': 'room', '/api/react': 'room', '/api/live': 'room',
  '/api/nope': null, '/api': null,
};
for (const [path, api] of Object.entries(apis)) check(`${path} -> api ${api}`, same(routeFor(path), { kind: 'api', api }));

// ---------- handlePage against a fake ASSETS binding (auto-trailing-slash) ----------
const html = (title) => `<!doctype html><html><head><title>${title}</title></head><body>${title}</body></html>`;
function makeAssets(files) {
  const calls = [];
  return {
    calls,
    async fetch(input) {
      const path = new URL(typeof input === 'string' ? input : input.url).pathname;
      calls.push(path);
      if (path.endsWith('/index.html')) {
        return new Response(null, { status: 307, headers: { location: path.slice(0, -'index.html'.length) } });
      }
      if (path.endsWith('.html')) return new Response(null, { status: 307, headers: { location: path.slice(0, -5) } });
      const file = files[path] ?? (path.endsWith('/') ? files[path + 'index.html'] : files[path + '.html']);
      if (file === undefined) return new Response('Not Found', { status: 404 });
      return new Response(file, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', etag: '"abc"' } });
    },
  };
}

const files = {
  '/index.html': html('home'),
  '/resume/index.html': html('resume'),
  '/tools/index.html': html('tools'),
  '/404.html': html('custom 404'),
  '/Blog/algae/index.html': html('algae'),
  '/blog/kept/index.html': html('kept'),
  '/css/site.css': 'body{}',
};
const env = { ASSETS: makeAssets(files) };
const ctx = { waitUntil() {} };
const get = (path, init) => worker.fetch(new Request(`https://camr.one${path}`, init), env, ctx);

let res = await get('/projects');
check('redirect is absolute and 301', res.status === 301 && res.headers.get('location') === 'https://camr.one/work');
res = await get('/overview/');
check('/overview/ -> /resume', res.status === 301 && res.headers.get('location') === 'https://camr.one/resume');

for (const path of ['/resume', '/resume/', '/work', '/research', '/writing', '/now', '/guestbook']) {
  res = await get(path);
  check(`${path} -> 200 with the shell`, res.status === 200 && (await res.text()).includes('home'));
}
for (const path of ['/tools', '/upload', '/paste']) {
  res = await get(path);
  check(`${path} -> 200 tools page`, res.status === 200 && (await res.text()).includes('tools'));
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (String(url).includes('/paste/abc123')) {
    return new Response(JSON.stringify({ createdAt: '2026-11-30T12:00:00Z', expiresAt: null }), { status: 200 });
  }
  return new Response('{}', { status: 404 });
};
res = await get('/paste/abc123');
let body = await res.text();
check('/paste/<hex> -> tools page with Open Graph tags', res.status === 200 && body.includes('og:title') && body.includes('Created Nov 30, 2026'));
res = await get('/paste/def456');
body = await res.text();
check('paste API miss -> tools page without OG tags', res.status === 200 && body.includes('tools') && !body.includes('og:title'));
globalThis.fetch = async () => { throw new Error('offline'); };
res = await get('/paste/def456');
check('paste API down -> tools page still served', res.status === 200 && (await res.text()).includes('tools'));
globalThis.fetch = realFetch;

res = await get('/no-such-page');
check('unknown page -> 404 status with /404.html content', res.status === 404 && (await res.text()).includes('custom 404'));
res = await get('/deep/missing/page/');
check('unknown nested page -> 404 page', res.status === 404 && (await res.text()).includes('custom 404'));
res = await get('/missing.png');
check('missing file with an extension -> plain asset 404', res.status === 404 && (await res.text()) === 'Not Found');
res = await get('/Blog/algae/');
check('real asset (/Blog/algae/) still served', res.status === 200 && (await res.text()).includes('algae'));
res = await get('/css/site.css');
check('real static file still served', res.status === 200);
res = await get('/blog/old-post');
check('old /blog/<slug> link -> 302 /writing', res.status === 302 && res.headers.get('location') === 'https://camr.one/writing');
res = await get('/blog/kept/');
check('/blog/<slug> with a real file is served', res.status === 200 && (await res.text()).includes('kept'));
res = await get('/resume', { method: 'HEAD' });
check('HEAD /resume -> 200 without a body', res.status === 200 && (await res.text()) === '');

const bare = { ASSETS: makeAssets({ '/index.html': html('home') }) };
res = await worker.fetch(new Request('https://camr.one/nothing-here'), bare, ctx);
body = await res.text();
check('no /404.html -> inline 404 page', res.status === 404 && body.includes('404') && res.headers.get('content-type').includes('text/html'));
res = await worker.fetch(new Request('https://camr.one/resume'), { ASSETS: makeAssets({}) }, ctx);
check('room whose shell is missing -> 404, not a broken 200', res.status === 404);

res = await get('/api/nope');
check('unknown API path -> JSON 404', res.status === 404 && (await res.json()).error === 'not found');
res = await get('/api/nope', { method: 'OPTIONS', headers: { Origin: 'https://camr.one' } });
check('API preflight -> 204 with DELETE + Authorization allowed', res.status === 204 &&
  res.headers.get('access-control-allow-methods').includes('DELETE') &&
  res.headers.get('access-control-allow-headers').includes('authorization'));

console.log(fail === 0 ? '\nPASS — routing' : `\nFAIL — ${fail} case(s)`);
process.exit(fail ? 1 : 0);
