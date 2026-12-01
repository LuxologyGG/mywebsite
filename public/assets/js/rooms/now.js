/*
 * now: a radio room. A radar over Ann Arbor with everyone on the site as a
 * blip, the clock and the sky there, what I am doing on Discord, what is
 * playing, and the counters. The way to reach me lives here too.
 */

import { h, clock, tzAbbr, copy, nf } from '../core/util.js';
import { EMAIL, SOCIALS } from '../content/site.js';
import { live } from '../data/live.js';
import { presence, lastfm, weather, whereAreYou, fromAnnArbor } from '../data/now.js';
import { signalScene } from '../stage/scenes/signal.js';

const ICON = {
  linkedin: '<path fill="currentColor" d="M4.98 3.5a2.5 2.5 0 1 1 0 5.001 2.5 2.5 0 0 1 0-5zM3 9h4v12H3zM9 9h3.8v1.64h.05c.53-.96 1.84-1.97 3.79-1.97C20.42 8.67 21 11.02 21 14.08V21h-4v-6.07c0-1.45-.03-3.31-2.02-3.31-2.03 0-2.34 1.58-2.34 3.21V21H9z"/>',
  github: '<path fill="currentColor" d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/>',
  orcid: '<path fill="currentColor" d="M8.3 19.4H6.1V8.1h2.2zm2.9-11.3h5.1c4.6 0 6.6 3.3 6.6 5.6 0 2.6-2 5.7-6.6 5.7h-5.1zm2.2 9.3h2.8c3.9 0 4.7-2.9 4.7-3.7 0-2.4-1.5-3.6-4.8-3.6h-2.7zM8.6 5.8a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 0 1 2.8 0z" transform="translate(-2 -1)"/>',
  discord: '<path fill="currentColor" d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.2a18.3 18.3 0 0 0-5.5 0L8.7 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-1.9-.9l.5-.4a14.2 14.2 0 0 0 12.1 0l.4.4c-.6.4-1.2.7-1.9.9l1.3 2a19.9 19.9 0 0 0 6-3c.5-5.2-.8-9.7-3.5-13.6zM8 15.3a2.3 2.3 0 0 1-2.2-2.4A2.3 2.3 0 0 1 8 10.5a2.3 2.3 0 0 1 2.2 2.4A2.3 2.3 0 0 1 8 15.3zm8 0a2.3 2.3 0 0 1-2.2-2.4 2.3 2.3 0 0 1 2.2-2.4 2.3 2.3 0 0 1 2.2 2.4 2.3 2.3 0 0 1-2.2 2.4z"/>',
  spotify: '<path fill="currentColor" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zm4.8 15.1a.65.65 0 0 1-.9.22c-2.47-1.5-5.57-1.85-9.23-1.02a.65.65 0 1 1-.29-1.27c4-.9 7.46-.5 10.2 1.17a.65.65 0 0 1 .22.9zm1.28-2.85a.82.82 0 0 1-1.12.27c-2.82-1.73-7.12-2.23-10.45-1.22a.82.82 0 1 1-.48-1.57c3.8-1.15 8.53-.59 11.78 1.4a.82.82 0 0 1 .27 1.12zm.11-2.97c-3.39-2-8.97-2.2-12.2-1.21a.98.98 0 1 1-.57-1.88c3.71-1.13 9.88-.91 13.78 1.4a.98.98 0 1 1-1.01 1.69z"/>',
  lastfm: '<path fill="currentColor" d="M10.58 17.2l-.88-2.38s-1.43 1.6-3.57 1.6c-1.9 0-3.24-1.65-3.24-4.29 0-3.38 1.7-4.6 3.38-4.6 2.42 0 3.19 1.57 3.85 3.58l.88 2.75c.88 2.66 2.53 4.8 7.28 4.8 3.41 0 5.72-1.04 5.72-3.79 0-2.23-1.27-3.38-3.63-3.93l-1.76-.38c-1.21-.28-1.57-.77-1.57-1.6 0-.93.74-1.48 1.95-1.48 1.32 0 2.04.5 2.15 1.68l2.75-.33c-.22-2.47-1.93-3.49-4.73-3.49-2.48 0-4.9.94-4.9 3.93 0 1.87.91 3.06 3.2 3.6l1.86.44c1.4.33 1.87.91 1.87 1.7 0 1.02-.99 1.43-2.86 1.43-2.77 0-3.93-1.46-4.59-3.46l-.9-2.75C10.68 6.66 8.84 5.33 5.18 5.33 2.14 5.33 0 7.89 0 12.23c0 4.18 2.14 6.43 5.99 6.43 3.1 0 4.59-1.46 4.59-1.46z"/>',
};

/* NumberFlow (vendored, MIT) rolls a counter between values instead of snapping */
let flowing = null;
const flow = () => (flowing ||= import('/assets/vendor/number-flow/index.mjs').then(() => true, () => false));
function roll(el, v) {
  if (v == null) return;
  el._v = v;
  if (el._nf) { el._nf.update(v); return; }
  el.textContent = nf(v);
  flow().then((ok) => {
    if (!ok || !el.isConnected) return;
    if (!el._nf) {
      const f = document.createElement('number-flow');
      f.format = { useGrouping: true };
      f.transformTiming = { duration: 900, easing: 'cubic-bezier(.16,1,.3,1)' };
      el.replaceChildren(f);
      el._nf = f;
    }
    el._nf.update(el._v);
  });
}

/* a visitor's rough bearing from their time zone: east of Ann Arbor is right */
function tzBearing(tz) {
  try {
    const now = new Date();
    const local = new Date(now.toLocaleString('en-US', { timeZone: tz }));
    const aa = new Date(now.toLocaleString('en-US', { timeZone: 'America/Detroit' }));
    const hrs = (local - aa) / 3600000; // hours ahead of Ann Arbor
    return { bearing: hrs >= 0 ? -0.2 : Math.PI + 0.2, dist: Math.min(0.92, 0.18 + Math.abs(hrs) / 13) };
  } catch { return { bearing: Math.PI / 2, dist: 0.5 }; }
}

export default {
  id: 'now', path: '/now', label: 'now', numeral: 'VI',
  title: 'Now · Camron Farjami',
  mount(view, { stage }) {
    const scene = signalScene();
    stage.setScene(scene);
    let you = null;

    const time = h('span', { class: 'n-time pixel' }), tz = h('span', { class: 'n-tz' }), wx = h('span', { class: 'n-wx' });
    const dot = h('i', { class: 'n-dot' }), st = h('span', { class: 'n-st' }), act = h('span', { class: 'n-act' }), actSub = h('span', { class: 'n-sub' });
    const art = h('img', { class: 'n-art', alt: '', width: '56', height: '56', loading: 'lazy' }), vinyl = h('div', { class: 'vinyl' }, art);
    const song = h('span', { class: 'n-song' }), artist = h('span', { class: 'n-artist' }), musicK = h('span', { class: 'n-k' });
    const bar = h('div', { class: 'n-bar', hidden: true }, h('i'));
    const here = h('b', { class: 'num' }), views = h('b', { class: 'num' }), uniq = h('b', { class: 'num' }), you$ = h('span', { class: 'n-you' }), dist = h('span', { class: 'n-dist' });
    const who = h('div', { class: 'n-who' });

    const email = h('button', { class: 'n-email', type: 'button', 'aria-label': `Copy ${EMAIL}` }, h('span', { class: 'e-a', text: 'camron' }), h('span', { class: 'e-at', text: '@' }), h('span', { class: 'e-b', text: 'camr.one' }), h('span', { class: 'e-hint', 'aria-hidden': 'true', text: 'copy' }));
    email.addEventListener('click', async () => {
      if (await copy(EMAIL, 'email copied')) { email.classList.remove('stamped'); void email.offsetWidth; email.classList.add('stamped'); }
    });

    view.append(
      h('div', { class: 'n-col' },
        h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'VI' }), ' now'),
        h('h1', { class: 'sr-only', tabindex: '-1', 'data-focus': '' }, 'Now'),
        h('div', { class: 'n-row n-clock', 'data-in': '', style: '--i:1' }, h('span', { class: 'n-k', text: 'ann arbor' }), h('span', { class: 'n-tline' }, time, tz), wx),
        h('div', { class: 'n-row n-discord', 'data-in': '', style: '--i:2' }, h('span', { class: 'n-k' }, dot, st), act, actSub),
        h('div', { class: 'n-row n-music', 'data-in': '', style: '--i:3' }, vinyl, h('div', {}, musicK, song, artist, bar)),
        h('div', { class: 'n-row n-count', 'data-in': '', style: '--i:4' },
          h('span', {}, here, h('span', { text: ' here' })), h('span', {}, views, h('span', { text: ' views' })), h('span', {}, uniq, h('span', { text: ' visitors' })), you$),
        h('div', { class: 'n-row n-reach', 'data-in': '', style: '--i:5' }, email,
          h('div', { class: 'n-so' }, ...SOCIALS.map((s) => h('a', { href: s.href, target: '_blank', rel: 'noopener', 'aria-label': s.label, title: s.label, html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[s.id] || ''}</svg>` }))))),
      h('div', { class: 'n-radar-cap', 'data-in': '', style: '--i:6' }, dist, who));

    // the clock
    tz.textContent = ` ${tzAbbr('America/Detroit')}`;
    const tick = () => { time.textContent = clock('America/Detroit', { hour: '2-digit', minute: '2-digit', hour12: false }); };
    tick();
    const clockT = setInterval(tick, 5000);

    // sky
    weather().then((w) => { wx.textContent = w ? `${w.f}°F · ${w.c}°C${w.desc ? ` · ${w.desc}` : ''}${w.dark ? ' · dark out' : ''}` : 'the sky is not answering'; });

    // discord + music
    const setMusic = (m, label) => {
      musicK.textContent = m ? label : 'quiet';
      song.textContent = m?.title || 'nothing playing';
      artist.textContent = m?.artist || 'the room is quiet';
      if (m?.art) { art.src = m.art; vinyl.classList.add('has-art'); } else vinyl.classList.remove('has-art');
      vinyl.classList.toggle('spin', !!m?.live);
      scene.setMusic(!!m?.live);
      if (m?.live && m.start && m.end && m.end > m.start) {
        bar.hidden = false;
        bar.firstElementChild.style.width = `${Math.min(100, ((Date.now() - m.start) / (m.end - m.start)) * 100)}%`;
      } else bar.hidden = true;
    };
    const refresh = async () => {
      const p = await presence();
      dot.className = `n-dot ${p?.status || 'offline'}`;
      st.textContent = p ? p.label : 'status unavailable';
      act.textContent = p ? p.line : '';
      actSub.textContent = p?.sub || '';
      if (p?.music) setMusic(p.music, 'listening now');
      else { const lf = await lastfm(); setMusic(lf, lf?.live ? 'listening now' : 'on repeat'); }
    };
    refresh();
    const presT = setInterval(refresh, 30000);

    // the radar and the counters
    const blips = () => {
      const list = live.people().map((p) => {
        if (p.self && you) return { bearing: you.bearing, dist: Math.min(0.92, 0.12 + Math.log10(1 + you.miles) / 4.2), label: 'you', you: true };
        const b = tzBearing(p.tz);
        return { ...b, label: clock(p.tz || live.tz), you: !!p.self };
      });
      scene.setBlips(list);
    };
    const counts = () => {
      const s = live.state.stats;
      roll(here, live.count());
      if (s.views != null) roll(views, s.views); else if (views._v == null) views.textContent = '…';
      if (s.uniques != null) roll(uniq, s.uniques); else if (uniq._v == null) uniq.textContent = '…';
      you$.textContent = live.state.visitor ? `you are #${nf(live.state.visitor)}` : '';
      who.replaceChildren(...live.people().slice(0, 6).map((p) => h('span', { class: `chip${p.self ? ' you' : ''}`, text: `${clock(p.tz || live.tz)} ${p.self ? 'you' : (p.region || tzAbbr(p.tz))}` })));
    };
    whereAreYou().then((w) => {
      if (w) {
        you = fromAnnArbor(w.lat, w.lng);
        dist.textContent = you.miles < 30 ? 'you are in ann arbor' : `you are ~${Math.round(you.miles).toLocaleString('en-US')} mi from ann arbor`;
      }
      blips();
    });
    blips(); counts();
    const off = live.on((type) => { if (type === 'presence' || type === 'tick') { blips(); counts(); } else if (type === 'stats' || type === 'you') counts(); });

    return () => { off(); clearInterval(clockT); clearInterval(presT); };
  },
};
