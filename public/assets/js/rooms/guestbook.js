/*
 * guestbook: a wall. Notes are pinned up at an angle and can be pushed around;
 * the names of the people who signed are written large across the plaster
 * behind them. Sign while someone else is here and they watch your name write
 * itself onto their wall.
 */

import { h, ago, store, toast } from '../core/util.js';
import { rng, seedFrom } from '../field/sdf.js';
import { live } from '../data/live.js';
import { EMOJI, EMOJI_NAMES, mine, loadBook, sign, react } from '../data/guestbook.js';
import { wallScene } from '../stage/scenes/wall.js';

const PAGE = 8;

export default {
  id: 'guestbook', path: '/guestbook', label: 'guestbook', numeral: 'VII',
  title: 'Guestbook · Camron Farjami',
  mount(view, { stage, small }) {
    const scene = wallScene();
    stage.setScene(scene);

    let comments = [], counts = {}, page = 0;
    const board = h('ol', { class: 'notes', 'aria-label': 'Notes on the wall' });
    const reacts = h('div', { class: 'g-reacts', role: 'group', 'aria-label': 'Reactions', 'data-in': '', 'data-noswipe': '', style: '--i:2' });
    const pager = h('button', { class: 'g-more', type: 'button', hidden: true, 'data-in': '', style: '--i:5' });
    const name = h('input', { class: 'g-name', name: 'name', maxlength: '32', autocomplete: 'nickname', placeholder: 'name', 'aria-label': 'Your name (optional)' });
    const body = h('input', { class: 'g-body', name: 'body', maxlength: '400', autocomplete: 'off', placeholder: 'leave a note on the wall', 'aria-label': 'Your note', required: true });
    const hp = h('input', { class: 'g-hp', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const meter = h('i', { class: 'g-meter', 'aria-hidden': 'true' });
    const btn = h('button', { class: 'g-sign', type: 'submit' }, 'sign');
    const form = h('form', { class: 'g-form glass', 'data-in': '', style: '--i:4', 'aria-label': 'Sign the guestbook' }, name, body, hp, btn, meter);
    name.value = store.get('gb-name', '') || '';

    view.append(
      h('div', { class: 'g-head' },
        h('p', { class: 'kicker', 'data-in': '', style: '--i:0' }, h('b', { text: 'VII' }), ' guestbook'),
        h('h1', { class: 'g-title', tabindex: '-1', 'data-focus': '', 'data-in': '', style: '--i:1' }, 'Sign the wall'),
        reacts),
      board, pager, form);

    // ── notes, pinned at an angle; drag them around ──
    const place = (el, c, k) => {
      const r = rng(seedFrom(`note:${c.id}`));
      const cols = small ? 1 : 4, rowH = small ? 0 : 30;
      const col = k % cols, row = Math.floor(k / cols);
      const x = small ? 0 : 3 + col * 23.5 + r.range(-2, 2);
      const y = small ? 0 : 6 + row * rowH + r.range(-3, 4);
      el.style.setProperty('--x', `${x}%`); el.style.setProperty('--y', `${y}%`);
      el.style.setProperty('--rot', `${r.range(-3.2, 3.2).toFixed(2)}deg`);
    };
    const noteEl = (c, k, fresh) => {
      const el = h('li', { class: `note${fresh ? ' fresh' : ''}`, dataset: { id: c.id } },
        h('p', { class: 'nt-b', text: c.body }),
        h('p', { class: 'nt-m' }, h('b', { text: c.name || 'anonymous' }), h('span', { text: [c.region, ago(c.created)].filter(Boolean).join(' · ') })));
      place(el, c, k);
      if (!small) drag(el);
      return el;
    };
    let top = 10;
    const drag = (el) => {
      let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
      el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        on = true; sx = e.clientX; sy = e.clientY;
        const m = (el.style.translate || '0px 0px').split(' ').map(parseFloat);
        ox = m[0] || 0; oy = m[1] || 0;
        el.style.zIndex = String(++top); // last moved sits on top; moving it in the DOM would drop the capture
        el.setPointerCapture(e.pointerId); el.classList.add('held');
      });
      el.addEventListener('pointermove', (e) => { if (on) el.style.translate = `${ox + e.clientX - sx}px ${oy + e.clientY - sy}px`; });
      const up = () => { on = false; el.classList.remove('held'); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    };
    const render = () => {
      const start = page * PAGE;
      const shown = comments.slice(start, start + PAGE);
      board.replaceChildren(...shown.map((c, k) => noteEl(c, k)));
      if (!comments.length) board.append(h('li', { class: 'note empty' }, h('p', { class: 'nt-b', text: 'Nobody has signed yet. Be the first name on the wall.' })));
      pager.hidden = comments.length <= PAGE;
      pager.textContent = start + PAGE < comments.length ? `older notes (${comments.length - start - PAGE})` : 'back to the newest';
      scene.setNames(comments.slice(0, 7).map((c) => ({ id: c.id, name: c.name })));
    };
    pager.addEventListener('click', () => { page = (page + 1) * PAGE < comments.length ? page + 1 : 0; render(); });

    // ── reactions ──
    const renderReacts = () => {
      if (!reacts.children.length) {
        for (const e of EMOJI) {
          const b = h('button', { type: 'button', class: 'react', 'aria-pressed': 'false', 'aria-label': `React with ${EMOJI_NAMES[e]}`, dataset: { e } }, h('span', { class: 'e', 'aria-hidden': 'true', text: e }), h('span', { class: 'c num', text: '0' }));
          b.addEventListener('click', () => onReact(e, b));
          reacts.append(b);
        }
      }
      for (const b of reacts.children) { const e = b.dataset.e; b.setAttribute('aria-pressed', String(mine.has(e))); b.querySelector('.c').textContent = counts[e] || 0; }
    };
    const onReact = async (e, b) => {
      const had = mine.has(e);
      if (had) { mine.delete(e); counts[e] = Math.max(0, (counts[e] || 1) - 1); } else { mine.add(e); counts[e] = (counts[e] || 0) + 1; }
      store.set('reacted', [...mine]);
      renderReacts();
      b.querySelector('.e').animate?.([{ transform: 'scale(.55) rotate(-18deg)' }, { transform: 'scale(1.18) rotate(6deg)', offset: 0.6 }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.3,1.3,.5,1)' });
      if (!had) burst(b, e);
      const fresh = await react(e);
      if (fresh) { counts = fresh; renderReacts(); }
    };
    const burst = (b, e) => {
      const r = b.getBoundingClientRect();
      for (let k = 0; k < 6; k++) {
        const p = h('span', { class: 'spark', 'aria-hidden': 'true', text: e, style: `left:${r.left + r.width / 2}px;top:${r.top}px` });
        document.body.append(p);
        const a = -Math.PI / 2 + (k - 2.5) * 0.32;
        p.animate([{ transform: 'translate(-50%,0) scale(.6)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * 46}px), ${Math.sin(a) * 60}px) scale(.9)`, opacity: 0 }], { duration: 700 + k * 40, easing: 'cubic-bezier(.16,1,.3,1)' }).onfinish = () => p.remove();
      }
    };

    // ── signing ──
    body.addEventListener('input', () => { meter.style.width = `${(body.value.length / 400) * 100}%`; form.classList.remove('err'); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = body.value.trim();
      if (text.length < 2) { form.classList.add('err'); body.focus(); return; }
      btn.disabled = true;
      store.set('gb-name', name.value.trim());
      const r = await sign(name.value.trim(), text, hp.value);
      btn.disabled = false;
      if (r.ok) {
        body.value = ''; meter.style.width = '0';
        if (r.comment) addFresh(r.comment);
        toast('signed. thank you');
      } else { toast(r.error); form.classList.add('err'); }
    });
    const addFresh = (c) => {
      if (!c || comments.some((x) => x.id === c.id)) return;
      comments.unshift(c);
      page = 0;
      render();
      board.firstElementChild?.classList.add('fresh');
      scene.setNames(comments.slice(0, 7).map((x, k) => ({ id: x.id, name: x.name, fresh: k === 0 })));
    };

    renderReacts();
    loadBook().then((d) => {
      comments = d.comments; counts = d.reactions; render(); renderReacts();
      if (d.offline) board.replaceChildren(h('li', { class: 'note empty' }, h('p', { class: 'nt-b', text: 'The wall opens on the live site.' })));
    }).catch(() => { board.replaceChildren(h('li', { class: 'note empty' }, h('p', { class: 'nt-b', text: 'The wall is taking a break. Try again in a minute.' }))); });

    const off = live.on((type, data) => {
      if (type === 'comment') addFresh(data);
      else if (type === 'react') { counts = data || counts; renderReacts(); }
      else if (type === 'hide') { comments = comments.filter((c) => String(c.id) !== String(data)); render(); }
    });
    return () => off();
  },
};
