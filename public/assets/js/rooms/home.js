/*
 * home: a room of toys. One subject, picked at random for this visit, lives
 * on the field as a pet: it notices you, likes being petted, can be picked up
 * and thrown, and a plain click on it starts keepy-uppy with it as the ball
 * (no button: the poke is the start). Camron himself watches from the corner
 * in glyphs, wearing whatever he is really up to (his Discord presence), and
 * a small glass pill under him says it; when he is playing music, its cover
 * takes over the hero for a moment and the page wears its colours. The name
 * is in Redaction and inverts wherever the pet passes behind it; its letters
 * bob when you run over them and jump when you click them. On your first
 * visit the name develops, like a copy coming out of a fax.
 */

import { h, reduced } from '../core/util.js';
import { TOPICS, TOPIC_BY_ID, figLabel } from '../content/topics.js';
import { RESUME } from '../content/site.js';
import { fx } from '../ui/fx.js';
import { petScene } from './home/field.js';
import { keepy } from './home/keepy.js';
import { createFace } from './home/face.js';
import { physicalName } from './home/name.js';
import { nowThing } from './home/now.js';
import { newestNote } from './home/note.js';

let lastTopic = null;
let openOnMount = false; // set by the palette: open this topic's story on arrival

function pick() {
  const q = new URLSearchParams(location.search).get('t');
  if (q && TOPIC_BY_ID[q]) return TOPIC_BY_ID[q];
  if (lastTopic) return lastTopic; // coming back to the room keeps this visit's subject
  let prev = null;
  try { prev = localStorage.getItem('lastTopic'); } catch { /* private mode */ }
  const pool = TOPICS.filter((t) => t.id !== prev);
  const total = pool.reduce((a, t) => a + t.weight, 0);
  let k = Math.random() * total;
  for (const t of pool) { k -= t.weight; if (k <= 0) return t; }
  return pool[0];
}
/* the stories link into rooms by their old one-page anchors */
const ROOM_OF = { '#research': '/writing#papers', '#writing': '/writing', '#work': '/work', '#resume': '/work#timeline', '#now': '/now', '#contact': '/now', '#guestbook': '/now#sign' };

/* a word as letters that can move on their own (the screen reader gets the h1's label) */
const word = (w) => h('span', { class: 'h-w', 'aria-hidden': 'true' }, ...[...w].map((ch) => h('span', { class: 'h-l', text: ch })));
/* two copies of one glyph in a little window: the first leaves, the second arrives */
const swap = (ch, kind) => h('span', { class: `h-ic ${kind}`, 'aria-hidden': 'true' }, h('i', { text: ch }), h('i', { text: ch }));

export default {
  id: 'home', path: '/', label: 'index', numeral: 'I',
  title: 'Camron Farjami',
  mount(view, { stage, small }) {
    const topic = pick();
    lastTopic = topic;
    try { localStorage.setItem('lastTopic', topic.id); } catch { /* private mode */ }

    // ── the name, the line, three ways in ──
    const name = h('h1', { class: 'h-name', 'data-plate': '', 'data-focus': '', tabindex: '-1', 'aria-label': 'Camron Farjami' }, word('Camron'), ' ', word('Farjami'));
    const links = h('nav', { class: 'h-links', 'aria-label': 'Start here' },
      h('a', { class: 'primary', href: '/writing#papers', 'data-press': '', 'data-magnet': '' }, h('span', { text: 'research' }), swap('→', 'slide')),
      h('a', { href: RESUME.view, target: '_blank', rel: 'noopener', 'data-press': '', 'data-magnet': '' }, h('span', { text: 'cv' }), swap('↗', 'hop'), h('span', { class: 'sr-only', text: ' (PDF on Google Drive)' })),
      h('a', { href: '/now#sign', 'data-press': '', 'data-magnet': '' }, h('span', { text: 'say hi' }), h('span', { class: 'h-ic wave', 'aria-hidden': 'true' }, h('i', { text: 'o' }), h('b', { text: '/' })), h('span', { class: 'sr-only', text: ': sign the guestbook' })));

    // ── what he is up to right now, and the newest note (under his face; on a phone, under the links) ──
    const note = h('a', { class: 'h-note', href: '/now#sign', hidden: true }, h('span', { class: 'h-note-k', 'aria-hidden': 'true', text: 'newest note' }), h('span', { class: 'h-note-l', 'aria-hidden': 'true' }, h('b', { class: 'h-note-w' }), ': ', h('span', { class: 'h-note-b' })));
    const nowBox = h('div', { class: 'h-now' }, note);
    const left = h('div', { class: 'h-left' },
      name,
      h('div', { class: 'h-sub' },
        h('p', { class: 'h-line', text: 'pre-med at Michigan, blood cancer research, building Homa' }),
        links,
        nowBox));

    // ── what is on the field today; and the keyboard's way into the game (seen only when it is focused) ──
    const figBtn = h('button', { class: 'h-read', type: 'button', 'aria-haspopup': 'dialog' }, 'read its story');
    const playKey = h('button', { class: 'play-key', type: 'button', 'aria-label': `Play keepy-uppy with the ${topic.specimen.split(',')[0]}` }, 'play keepy-uppy');
    const fig = h('div', { class: 'h-fig' },
      h('p', { class: 'kicker', text: `${figLabel(topic)} · ${topic.title.toLowerCase()}` }),
      h('p', { class: 'h-spec', text: topic.specimen }),
      figBtn,
      playKey);

    // ── the game lives in the space between the frame and the bottom bar ──
    const arena = h('div', { class: 'h-arena', tabindex: '-1', 'aria-label': 'keepy-uppy: space or the up arrow bumps it, escape leaves' });

    // ── the story ──
    const close = h('button', { class: 'icon-btn h-x', type: 'button', 'aria-label': 'Close the story', html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' });
    const story = h('aside', { class: 'h-story glass', role: 'dialog', 'aria-labelledby': 'h-story-t', hidden: true },
      close,
      h('p', { class: 'kicker', text: `${figLabel(topic)} · ${topic.specimen}` }),
      h('h2', { class: 'h-story-t', id: 'h-story-t', text: topic.title }),
      h('p', { class: 'h-story-p', text: topic.story }),
      topic.links?.length ? h('p', { class: 'h-story-l' }, ...topic.links.map((l) => h('a', { class: 'link', href: ROOM_OF[l.href] || l.href, target: /^https?:/.test(l.href) ? '_blank' : null, rel: 'noopener' }, l.label))) : null);
    let opener = null;
    const openStory = () => {
      if (!story.hidden) return;
      nowT?.hush();
      opener = document.activeElement;
      story.hidden = false;
      story.classList.remove('swap-in'); void story.offsetWidth; story.classList.add('swap-in');
      stage.setDim(0.55);
      close.focus({ preventScroll: true });
    };
    const closeStory = () => {
      if (story.hidden) return;
      story.hidden = true;
      stage.setDim(1);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    figBtn.addEventListener('click', openStory);
    close.addEventListener('click', closeStory);
    const onKey = (e) => { if (e.key === 'Escape' && !story.hidden) { e.stopPropagation(); closeStory(); } };
    document.addEventListener('keydown', onKey);

    const room = h('div', { class: 'h-room', 'data-field': '' }, left, fig, arena, story);
    view.append(room);

    // ── the toys ──
    // his face sits top right; the pill and the note line up under it
    const face = small ? null : createFace(room, {
      onLayout: (b) => { if (b) room.style.setProperty('--face-b', `${Math.round(b.top + b.height + 16)}px`); else room.style.removeProperty('--face-b'); },
    });
    const nm = physicalName(name, { onHot: (on) => room.classList.toggle('on-name', on) });
    const obstacles = () => { const c = face?.collider(); return c ? [c] : []; };

    let lastPtr = 0, ptrIn = false, lastDown = -1e9, bestT = 0;
    let kp = null; // the game, made once the pet exists
    let nowT = null; // what he is up to (made once the game exists)
    let storyT = 0, playT = 0; // a story or a game the URL asked for, about to open
    const now = () => performance.now() / 1000;

    const scene = petScene(topic, {
      onHover: (on) => { if (on) nm.leave(); },
      onGrab: (on) => { room.classList.toggle('grabbing', on); if (on) face?.react('wide'); },
      onMove: (x, y, r) => {
        // he watches the pet when you are not moving
        const t = now();
        if (face && !kp?.active && (!ptrIn || t - lastPtr > 2.5)) face.look(x, y, 'pet');
        nm.touch(x, y, r, Math.hypot(scene.body.vx, scene.body.vy));
      },
      onPlay: (e) => { closeStory(); kp?.open(e); },
      onTap: (x, y) => nm.tap(x, y),
      onHoverPoint: (x, y) => nm.hover(x, y),
      obstacles,
      onBonk: (v) => { if (v > 220) face?.react('ko'); },
    });
    stage.setScene(scene);

    // faded out during a round (see .h-room.playing): out of the tab order too
    const faded = [left.querySelector('.h-sub'), fig].filter(Boolean);
    kp = keepy(arena, scene, {
      stage,
      on: {
        obstacles,
        open: () => { nowT?.hush(); room.classList.add('playing'); for (const el of faded) el.inert = true; },
        start: () => face?.react('wide'),
        ball: (b) => { face?.look(b.x, b.y, 'ball'); nm.touch(b.x, b.y, b.r, Math.hypot(b.vx, b.vy)); },
        bump: ({ bumps, streak }) => {
          if (streak === 3) face?.react('cheer');
          else if (streak === 5 || (streak >= 8 && streak % 4 === 0)) face?.react('star');
          else if (bumps === 10 || bumps === 25 || bumps === 50) face?.react('cheer');
        },
        bonk: (v) => { if (v > 150) face?.react('ko'); },
        lose: () => face?.react('wince'),
        best: () => { clearTimeout(bestT); bestT = setTimeout(() => face?.react('star'), 450); },
        close: () => { room.classList.remove('playing'); for (const el of faded) el.inert = false; },
      },
    });
    // the keyboard's way in: the game takes the keys (Space, up), so focus moves off the button
    playKey.addEventListener('click', () => { closeStory(); kp.open(); if (kp.active) arena.focus({ preventScroll: true }); });

    // ── now: the pill, the music, the face's mood; the newest note ──
    // (a game or a story the URL asked for is about to open: the record does not take over the room first)
    nowT = nowThing(nowBox, {
      room, face,
      busy: () => kp.active || !story.hidden || !!playT || !!storyT || scene.mode !== 'roam' || performance.now() - lastDown < 1500,
    });
    const nt = newestNote(note);

    // ── the pointer, for his eyes ──
    const onPtr = (e) => {
      ptrIn = true;
      lastPtr = now();
      if (e.type === 'pointerdown') lastDown = performance.now();
      if (face && !kp?.active && (e.pointerType === 'mouse' || e.buttons)) face.look(e.clientX, e.clientY, 'ptr');
    };
    const onOut = () => { ptrIn = false; nm.leave(); scene.cancel(); };
    window.addEventListener('pointermove', onPtr, { passive: true });
    window.addEventListener('pointerdown', onPtr, { passive: true });
    document.addEventListener('pointerleave', onOut);
    window.addEventListener('blur', onOut);

    // ── links: a few glyphs come off them when you arrive ──
    const sparkle = (e) => {
      if (e.pointerType !== 'mouse') return;
      const a = e.currentTarget, t = now();
      if (t - (a._sp || 0) < 0.7) return;
      a._sp = t;
      const r = a.getBoundingClientRect();
      fx.burst(r.right - 12, r.top + 6, { n: 3, chars: '·✦+', color: a.classList.contains('primary') ? 'accent' : 'ink', speed: 60, grav: -90 });
    };
    for (const a of links.querySelectorAll('a')) a.addEventListener('pointerenter', sparkle);

    // ── first visit this session: the name develops, 100 -> 50 -> 35 ──
    let devT = 0;
    let developed = false;
    try { developed = sessionStorage.getItem('developed') === '1'; } catch { /* private mode */ }
    if (!developed && !reduced()) {
      try { sessionStorage.setItem('developed', '1'); } catch { /* private mode */ }
      const grades = Promise.all([document.fonts.load('100px "Redaction 100"'), document.fonts.load('100px "Redaction 50"')]);
      Promise.race([grades, new Promise((r) => setTimeout(() => r('late'), 350))]).then((v) => {
        if (v === 'late' || !name.isConnected) return;
        name.classList.add('g100');
        devT = setTimeout(() => {
          name.classList.replace('g100', 'g50');
          devT = setTimeout(() => { name.classList.remove('g50'); nm.invalidate(); }, 240);
        }, 260);
      });
    }

    storyT = openOnMount || location.hash === '#story' ? setTimeout(() => { storyT = 0; openStory(); }, 500) : 0;
    openOnMount = false;
    // the palette's "keepy-uppy" lands here with ?play=keepy: the round starts as the room settles
    playT = new URLSearchParams(location.search).get('play') === 'keepy' ? setTimeout(() => { playT = 0; closeStory(); kp.open(); }, 600) : 0;

    return () => {
      clearTimeout(devT); clearTimeout(storyT); clearTimeout(playT); clearTimeout(bestT);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('pointermove', onPtr);
      window.removeEventListener('pointerdown', onPtr);
      document.removeEventListener('pointerleave', onOut);
      window.removeEventListener('blur', onOut);
      kp.destroy();
      scene.kill();
      face?.destroy(); // before the palette comes back, so he is not redrawn on the way out
      nt.destroy();
      nowT.destroy();
      nm.destroy();
      stage.setHot(false);
      stage.setDim(1);
    };
  },
  /* the palette lists every story, and the game */
  commands(go) {
    return [
      { group: 'Play', label: 'keepy-uppy', hint: 'home', icon: '▶', keys: 'game keepy uppy juggle pet ball', run: () => go('/?play=keepy', { force: true }) },
      ...TOPICS.map((t) => ({ group: 'Stories', label: t.title, hint: figLabel(t), icon: String(t.fig).padStart(2, '0'), keys: `${t.specimen} ${t.story}`, run: () => { lastTopic = t; openOnMount = true; go('/', { force: true }); } })),
    ];
  },
};
