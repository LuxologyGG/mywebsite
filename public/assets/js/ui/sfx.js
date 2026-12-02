/*
 * sfx.js: tiny synthesized sounds, no files. Off until the visitor turns them
 * on (the speaker in the frame); the choice is remembered. Calling play() while
 * sound is off does nothing, so games and buttons can always call it.
 *
 *   sfx.play('bounce', { pitch: 1.2, gain: 0.8 })
 *   names: tap, pop, hit, bounce, coin, whoosh, thud, win, lose, tick, flap, blip
 */

let ac = null, on = false, master = null, gm = 1;
try { on = localStorage.getItem('sound') === '1'; } catch { /* private mode */ }
const subs = new Set();

function ctx() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.6;
    master.connect(ac.destination);
  }
  if (ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
  return ac;
}

function tone(type, f0, f1, dur, gain, delay = 0, pitch = 1) {
  const a = ctx(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), v = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * pitch), t + dur);
  v.gain.setValueAtTime(0.0001, t);
  v.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * gm), t + 0.008);
  v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(v).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

let noiseBuf = null;
function noise(dur, gain, freq, delay = 0, pitch = 1) {
  const a = ctx(); if (!a) return;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + delay;
  const s = a.createBufferSource(), f = a.createBiquadFilter(), v = a.createGain();
  s.buffer = noiseBuf;
  f.type = 'bandpass'; f.frequency.value = freq * pitch; f.Q.value = 0.8;
  v.gain.setValueAtTime(Math.max(0.0002, gain * gm), t);
  v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(v).connect(master);
  s.start(t); s.stop(t + dur + 0.02);
}

const SOUNDS = {
  tap: (p) => tone('sine', 720, 540, 0.045, 0.07, 0, p),
  blip: (p) => tone('square', 880, 880, 0.03, 0.025, 0, p),
  pop: (p) => tone('triangle', 380, 920, 0.07, 0.09, 0, p),
  hit: (p) => tone('square', 240, 120, 0.06, 0.04, 0, p),
  bounce: (p) => tone('sine', 280, 640, 0.1, 0.12, 0, p),
  coin: (p) => { tone('square', 988, 988, 0.06, 0.035, 0, p); tone('square', 1319, 1319, 0.14, 0.035, 0.06, p); },
  whoosh: (p) => noise(0.28, 0.12, 900, 0, p),
  thud: (p) => tone('sine', 150, 48, 0.2, 0.22, 0, p),
  win: (p) => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.13, 0.07, i * 0.075, p)),
  lose: (p) => tone('sawtooth', 380, 110, 0.42, 0.045, 0, p),
  tick: (p) => tone('square', 1800, 1800, 0.014, 0.025, 0, p),
  flap: (p) => noise(0.035, 0.06, 2400, 0, p),
};

export const sfx = {
  play(name, { pitch = 1, gain = 1 } = {}) {
    if (!on) return;
    const fn = SOUNDS[name];
    if (!fn) return;
    gm = Math.max(0, Math.min(2, gain));
    try { fn(pitch); } catch { /* audio unavailable */ } finally { gm = 1; }
  },
  get on() { return on; },
  set(v) {
    on = !!v;
    try { localStorage.setItem('sound', on ? '1' : '0'); } catch { /* private mode */ }
    if (on) { ctx(); SOUNDS.pop(1.2); }
    for (const fn of subs) fn(on);
  },
  toggle() { sfx.set(!on); },
  onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
};
