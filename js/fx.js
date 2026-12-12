// Juice: synthesized sounds, shakes, confetti, haptics.
import { state } from './store.js';

let ctx = null;
function ac() {
  if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, { dur = 0.12, type = 'sine', vol = 0.25, at = 0, slide = 0, attack = 0.005 } = {}) {
  const a = ac(); if (!a) return;
  const t0 = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  const v = vol * state.settings.volume;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noise(dur = 0.06, vol = 0.12, freq = 2500) {
  const a = ac(); if (!a) return;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol * state.settings.volume;
  src.connect(f).connect(g).connect(a.destination); src.start();
}

const on = () => state.settings.sound;

export const sfx = {
  tap() { if (on()) tone(660, { dur: 0.05, type: 'triangle', vol: 0.12 }); },
  flip() { if (on()) noise(0.08, 0.18, 1800); },
  correct(combo = 0) {
    if (!on()) return;
    const base = 523.25 * Math.pow(2, Math.min(combo, 12) / 12);
    tone(base, { dur: 0.12, type: 'triangle', vol: 0.22 });
    tone(base * 1.5, { dur: 0.18, type: 'triangle', vol: 0.2, at: 0.08 });
  },
  wrong() {
    if (!on()) return;
    tone(196, { dur: 0.22, type: 'sawtooth', vol: 0.12, slide: -80 });
    tone(185, { dur: 0.22, type: 'square', vol: 0.06, slide: -70 });
  },
  hint() { if (on()) tone(880, { dur: 0.09, type: 'sine', vol: 0.12, slide: 200 }); },
  place() { if (on()) tone(440 + Math.random() * 60, { dur: 0.06, type: 'triangle', vol: 0.15 }); },
  whoosh() { if (on()) noise(0.15, 0.1, 900); },
  done() {
    if (!on()) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { dur: 0.22, type: 'triangle', vol: 0.2, at: i * 0.09 }));
  },
  heart() { if (on()) tone(330, { dur: 0.3, type: 'sine', vol: 0.18, slide: -150 }); },
};

export function haptic(pattern = 30) {
  if (state.settings.haptics && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) {
    try { navigator.vibrate(pattern); } catch {}
  }
}

const motionOK = () => state.settings.motion && !matchMedia('(prefers-reduced-motion: reduce)').matches;

export function shake(el, big = false) {
  if (!el || !motionOK()) return;
  const cls = big ? 'shake-big' : 'shake';
  el.classList.remove('shake', 'shake-big'); void el.offsetWidth; el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 500);
}

export function pop(el) {
  if (!el || !motionOK()) return;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  setTimeout(() => el.classList.remove('pop'), 400);
}

export function wrongFx(el) { sfx.wrong(); haptic([40, 40, 60]); shake(el, true); flash('bad'); }
export function rightFx(el, combo = 0) { sfx.correct(combo); haptic(15); pop(el); flash('good'); if (combo && combo % 5 === 0) burst(18); }

function flash(kind) {
  if (!motionOK()) return;
  const v = document.getElementById('view');
  v.classList.remove('flash-good', 'flash-bad'); void v.offsetWidth; v.classList.add('flash-' + kind);
  setTimeout(() => v.classList.remove('flash-' + kind), 450);
}

// ---------- confetti ----------
let parts = [], raf = null;
export function burst(n = 80, x = null, y = null) {
  if (!motionOK()) return;
  const c = document.getElementById('fx');
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  const cx = (x ?? innerWidth / 2) * devicePixelRatio, cy = (y ?? innerHeight / 3) * devicePixelRatio;
  const colors = ['#E2557F', '#F4A6BD', '#2E9E6B', '#8FD1B0', '#F7D8E2'];
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = (Math.random() * 9 + 4) * devicePixelRatio;
    parts.push({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6 * devicePixelRatio, r: (Math.random() * 4 + 3) * devicePixelRatio,
      c: colors[i % colors.length], rot: Math.random() * 6, vr: Math.random() * 0.3 - 0.15, life: 1 });
  }
  if (!raf) loop();
}
function loop() {
  const c = document.getElementById('fx'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  parts.forEach((p) => {
    p.vy += 0.35 * devicePixelRatio; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= 0.012;
    g.save(); g.globalAlpha = Math.max(0, p.life); g.translate(p.x, p.y); g.rotate(p.rot);
    g.fillStyle = p.c; g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore();
  });
  parts = parts.filter((p) => p.life > 0 && p.y < c.height + 50);
  raf = parts.length ? requestAnimationFrame(loop) : (g.clearRect(0, 0, c.width, c.height), null);
}
