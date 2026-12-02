/*
 * home/name.js: the name is made of letters you can knock about. Run the
 * pointer over it and a wave goes through the letters from where you came in;
 * each letter you pass bobs. Click (or tap) a letter and it jumps, spins a
 * little and lands with a squash, nudging its neighbours and kicking up dust.
 * With sound on, every letter is a note, so the name plays like a xylophone.
 * Anything flying behind the name (the pet, the ball) knocks the letters it
 * touches.
 *
 * Transforms only (translate, scale, rotate on each letter), so the name is
 * never re-laid-out or re-rendered, and the difference blend on the whole
 * name keeps working. The letters never change.
 */

import { addSurface } from '../../field/loop.js';
import { still as reduced } from './motion.js';
import { fx } from '../../ui/fx.js';
import { sfx } from '../../ui/sfx.js';

/* two octaves of a pentatonic scale: any run of letters sounds fine */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28];

/* Letters in boxes of their own lose the font's kerning; put it back, measured pair by pair
 * on a canvas (which kerns), as a margin on the first letter of each pair. Set once. */
function kern(h1, letters) {
  const cs = getComputedStyle(h1);
  const font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
  const apply = () => {
    const g = document.createElement('canvas').getContext('2d');
    g.font = font;
    const w = (s) => g.measureText(s).width;
    for (let i = 0; i + 1 < letters.length; i++) {
      const a = letters[i], b = letters[i + 1];
      if (a.parentElement !== b.parentElement) continue;
      const k = w(a.textContent + b.textContent) - w(a.textContent) - w(b.textContent);
      if (Math.abs(k) > 0.05) a.style.marginRight = `${(k / 100).toFixed(4)}em`;
    }
  };
  if (document.fonts?.check?.(font)) apply();
  else document.fonts?.load?.(font).then(() => { if (h1.isConnected) apply(); }, () => {});
}

export function physicalName(h1, { onHot } = {}) {
  const els = [...h1.querySelectorAll('.h-l')];
  kern(h1, els);
  const L = els.map((el, i) => ({
    el, i, word: el.parentElement, y: 0, vy: 0, air: false, s: 0, vs: 0, r: 0, vr: 0, last: -9, moving: false,
  }));
  let rects = null, fs = 100, clock = 0, inside = false, hoverI = -1, dead = false, hot = false;
  const pending = [];
  const surf = addSurface(h1, tick, { fps: 60 });
  surf.pause();
  const go = () => { if (!dead) surf.resume(); };

  const G = () => 7.5 * fs;
  const V0 = () => Math.sqrt(2 * G() * 0.3 * fs);

  function measure() {
    fs = parseFloat(getComputedStyle(h1).fontSize) || 100;
    rects = L.map((l) => {
      const b = l.el.getBoundingClientRect();
      return { x0: b.left, x1: b.right, y0: b.top - l.y, y1: b.bottom - l.y, cx: (b.left + b.right) / 2 };
    });
  }
  const ro = new ResizeObserver(() => { rects = null; });
  ro.observe(h1);
  const onScroll = () => { rects = null; };
  window.addEventListener('resize', onScroll);

  function at(x, y) {
    if (!rects) measure();
    for (let i = 0; i < L.length; i++) {
      const b = rects[i], l = L[i];
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 + l.y && y <= b.y1 + l.y) return i;
    }
    return -1;
  }

  function bob(i, amp = 1) {
    const l = L[i];
    if (!l || reduced() || l.air) return;
    if (clock - l.last < 0.12 && amp <= 1) return;
    l.last = clock;
    l.vy -= 0.05 * fs * 17 * amp;
    l.vr += (Math.random() - 0.5) * 30 * amp;
    go();
  }

  function jump(i) {
    const l = L[i];
    if (!l) return;
    sfx.play('pop', { pitch: 0.72 * Math.pow(2, SCALE[i % SCALE.length] / 12), gain: 0.85 });
    if (reduced()) {
      l.el.animate?.([{ translate: '0 0' }, { translate: '0 -0.07em' }, { translate: '0 0' }], { duration: 240, easing: 'ease-out' });
      return;
    }
    const v0 = V0();
    l.vy = l.air ? Math.min(l.vy - v0 * 0.55, -v0 * 0.7) : -v0;
    l.air = true;
    l.vr += (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 18);
    l.vs -= 1.5; // stretches as it leaves the ground
    go();
  }

  function land(l, v) {
    const v0 = V0();
    l.y = 0; l.vy = 0; l.air = false;
    l.vs += Math.min(1.6, v / v0) * 4.4; // squash
    l.vr *= 0.25;
    if (!rects) measure();
    const b = rects[l.i];
    fx.burst(b.cx, b.y1 - fs * 0.1, { n: 5, chars: '·.·', color: 'dim', speed: 80, grav: 140 });
    sfx.play('tap', { pitch: 0.6, gain: 0.45 });
    for (const j of [l.i - 1, l.i + 1]) if (L[j] && L[j].word === l.word) bob(j, 0.55);
  }

  function tick(t, dt) {
    if (dead) return;
    dt = Math.min(dt, 0.04);
    clock += dt;
    for (let k = pending.length - 1; k >= 0; k--) {
      if (clock >= pending[k].at) { bob(pending[k].i, pending[k].amp); pending.splice(k, 1); }
    }
    let any = pending.length > 0;
    const g = G();
    for (const l of L) {
      for (let n = 0; n < 2; n++) {
        const h = dt / 2;
        if (l.air) {
          l.vy += g * h; l.y += l.vy * h;
          if (l.y >= 0 && l.vy > 0) land(l, l.vy);
        } else {
          l.vy += (-l.y * 300 - l.vy * 13) * h; l.y += l.vy * h;
        }
        l.vs += (-l.s * 520 - l.vs * 15) * h; l.s += l.vs * h;
        if (!l.air) { l.vr += (-l.r * 240 - l.vr * 13) * h; }
        else l.vr *= Math.exp(-h * 0.6);
        l.r += l.vr * h;
      }
      const rest = !l.air && Math.abs(l.y) < 0.05 && Math.abs(l.vy) < 1 && Math.abs(l.s) < 0.002 && Math.abs(l.vs) < 0.02 && Math.abs(l.r) < 0.05 && Math.abs(l.vr) < 0.5;
      if (rest) {
        if (l.moving) { l.y = l.vy = l.s = l.vs = l.r = l.vr = 0; l.el.style.translate = ''; l.el.style.scale = ''; l.el.style.rotate = ''; l.moving = false; }
        continue;
      }
      any = true;
      l.moving = true;
      const s = Math.max(-0.3, Math.min(0.35, l.s));
      l.el.style.translate = `0 ${l.y.toFixed(2)}px`;
      l.el.style.scale = `${(1 + s).toFixed(4)} ${(1 - s).toFixed(4)}`;
      l.el.style.rotate = `${l.r.toFixed(2)}deg`;
    }
    if (!any) surf.pause();
  }

  function setHot(v) { if (v !== hot) { hot = v; onHot?.(v); } }

  return {
    /* the pointer moved over the field (not over the pet) */
    hover(x, y) {
      const i = at(x, y);
      setHot(i >= 0);
      if (i < 0) { inside = false; hoverI = -1; return; }
      if (!inside) {
        // came in from outside: a wave runs out from here through every letter
        inside = true;
        if (!rects) measure();
        for (let j = 0; j < L.length; j++) {
          if (j === i) continue;
          const b = rects[j], d = Math.hypot(b.cx - x, (b.y0 + b.y1) / 2 - y);
          pending.push({ i: j, at: clock + d / 1500, amp: 0.85 * Math.exp(-d / 700) });
        }
      }
      if (i !== hoverI) { hoverI = i; bob(i, 1); }
      go();
    },
    leave() { inside = false; hoverI = -1; setHot(false); },
    /* a click or tap on the field: a letter jumps if it was one */
    tap(x, y) {
      const i = at(x, y);
      if (i < 0) return false;
      jump(i);
      return true;
    },
    /* something round flew behind the name: knock the letters it touches */
    touch(cx, cy, r, speed) {
      if (speed < 120 || reduced()) return;
      if (!rects) measure();
      for (let i = 0; i < L.length; i++) {
        const b = rects[i], l = L[i];
        const nx = Math.max(b.x0, Math.min(cx, b.x1)), ny = Math.max(b.y0, Math.min(cy, b.y1));
        if ((nx - cx) ** 2 + (ny - cy) ** 2 > r * r * 0.6) continue;
        if (clock - l.last < 0.35) continue;
        bob(i, Math.min(1.6, speed / 700));
      }
    },
    invalidate() { rects = null; },
    destroy() {
      dead = true;
      surf.remove();
      ro.disconnect();
      window.removeEventListener('resize', onScroll);
      for (const l of L) { l.el.style.translate = ''; l.el.style.scale = ''; l.el.style.rotate = ''; }
    },
  };
}
