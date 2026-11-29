// Ring Sort Rescue — portrait Canvas client. All visuals procedural; sound via Web Audio synth.
import * as L from './logic.js';

const ORIENTATION = 'portrait';
const STRINGS = {
  en: { title: 'Ring Sort Rescue', goal: 'Sort every color onto its own pole. Tap a pole, then tap a target pole. A ring can only land on an empty pole or a matching color.', start: 'Tap to play', win: 'All sorted!', loss: 'Time up!', again: 'Play again', level: 'Level', moves: 'Moves', sorted: 'Sorted' },
  'zh-CN': { title: '彩环救援 Ring Sort Rescue', goal: '把每种颜色的圆环归到同一根柱子上。点一根柱子选中顶环，再点目标柱放下；圆环只能落在空柱或同色环上。', start: '点击开始', win: '全部归位！', loss: '时间到！', again: '再来一局', level: '关卡', moves: '步数', sorted: '已归位' },
};
const T = STRINGS[navigator.language?.startsWith('zh') ? 'zh-CN' : 'en'];
const PALETTE = { bg: '#1d2129', bg2: '#262b36', pole: '#8b95a7', base: '#3a4152', text: '#eef0f3', dim: '#9aa3af', glow: '#ffd166' };

const canvas = document.getElementById('game'), g = canvas.getContext('2d');
const ui = { card: document.getElementById('card'), title: document.getElementById('card-title'), sub: document.getElementById('card-sub'), btn: document.getElementById('start'), hud: document.getElementById('hud'), mute: document.getElementById('mute'), undo: document.getElementById('undo'), restart: document.getElementById('restart') };
const debug = new URLSearchParams(location.search).has('debug');
const STORE = 'om-best:' + location.pathname;
const ctx = { tick: 0, now: 0 };
let state = L.setup(ctx, ['player-1']), running = false, paused = false, lastEvent = 0;
try { state.best = +localStorage.getItem(STORE) || 0; } catch {}

let scale = 1, ox = 0, oy = 0, dpr = 1;
function resize() {
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  scale = Math.min(canvas.width / L.config.W, canvas.height / L.config.H);
  ox = (canvas.width - L.config.W * scale) / 2; oy = (canvas.height - L.config.H * scale) / 2;
}
addEventListener('resize', resize); resize();
const sx = x => ox + x * scale, sz = z => oy + z * scale;

// Pole layout: <=5 poles one row, more in two rows. Returns [{x, baseZ}] in world units.
function poleLayout(n) {
  const rows = n > 5 ? [Math.ceil(n / 2), n - Math.ceil(n / 2)] : [n];
  const out = [];
  rows.forEach((count, r) => {
    const baseZ = rows.length === 1 ? 13.4 : (r === 0 ? 7.6 : 14.2);
    for (let i = 0; i < count; i++) out.push({ x: (i + 0.5) * (L.config.W / count), baseZ });
  });
  return out;
}
const RING_H = 0.72;

function begin() { audio.unlock(); if (!running) { running = true; ui.card.hidden = true; } else if (state.result) send({ type: 'restart' }); }
function send(action) { ctx.now = ctx.tick * 1000 / L.meta.tickRate; if (L.validateAction(state, state.selfId, action, ctx)) state = L.applyAction(state, state.selfId, action, ctx); else if (action.type === 'select' || action.type === 'move') audio.blip(160, 0.06, 'square', 0.04); }

canvas.addEventListener('pointerdown', e => {
  if (!running || state.result) return begin();
  const x = (e.clientX * dpr - ox) / scale, z = (e.clientY * dpr - oy) / scale;
  const layout = poleLayout(state.poles.length);
  let best = -1, bestD = 1e9;
  layout.forEach((p, i) => { const d = Math.abs(x - p.x) + Math.abs(z - p.baseZ) * 0.35; if (d < bestD) { bestD = d; best = i; } });
  if (best >= 0 && bestD < 1.6) send({ type: 'select', pole: best });
});
addEventListener('keydown', e => {
  if (e.code === 'Enter' || (e.code === 'Space' && (!running || state.result))) { e.preventDefault(); return begin(); }
  if (/^Digit[1-9]$/.test(e.code)) { const i = +e.code.slice(5) - 1; if (i < state.poles.length) send({ type: 'select', pole: i }); }
  if (e.code === 'KeyU') send({ type: 'undo' });
  if (e.code === 'KeyR') send({ type: 'restart' });
  if (e.code === 'KeyP') paused = !paused;
});
addEventListener('blur', () => { if (running && !state.result) paused = true; });
ui.card.addEventListener('click', begin);
ui.undo.addEventListener('click', () => send({ type: 'undo' }));
ui.restart.addEventListener('click', () => send({ type: 'restart' }));
ui.mute.addEventListener('click', () => { audio.muted = !audio.muted; ui.mute.textContent = audio.muted ? '🔇' : '🔊'; });

const audio = { ctx: null, muted: false,
  unlock() { try { this.ctx ??= new (window.AudioContext || window.webkitAudioContext)(); if (this.ctx.state === 'suspended') this.ctx.resume(); } catch {} },
  blip(freq, dur = 0.08, type = 'triangle', gain = 0.06, slide = 0) { if (!this.ctx || this.muted) return; if (this.ctx.state === 'suspended') this.ctx.resume(); const t = this.ctx.currentTime + 0.01, o = this.ctx.createOscillator(), v = this.ctx.createGain(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur); v.gain.setValueAtTime(gain, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(v).connect(this.ctx.destination); o.start(t); o.stop(t + dur); } };
// Mobile browsers suspend the AudioContext on interruptions (tab switch, screen lock,
// incoming call) and it never auto-resumes — re-unlock on every touch and on return.
addEventListener('pointerdown', () => audio.unlock());
document.addEventListener('visibilitychange', () => { if (!document.hidden) audio.unlock(); });
function onEvent(e) {
  if (e.kind === 'select') audio.blip(520, 0.05);
  if (e.kind === 'move') audio.blip(700, 0.06);
  if (e.kind === 'complete') { audio.blip(880, 0.12); setTimeout(() => audio.blip(1174, 0.14), 70); }
  if (e.kind === 'level') { audio.blip(784, 0.12); setTimeout(() => audio.blip(1046, 0.16), 80); }
  if (e.kind === 'undo') audio.blip(340, 0.06);
  if (e.kind === 'win' || e.kind === 'timeout') { audio.blip(e.kind === 'win' ? 880 : 180, 0.4, 'triangle', 0.08, e.kind === 'win' ? 400 : -100); showEnd(); }
}
function showEnd() {
  state.best = Math.max(state.best, state.score); try { localStorage.setItem(STORE, state.best); } catch {}
  ui.title.textContent = state.result === 'win' ? T.win : T.loss;
  ui.sub.textContent = `${T.moves} ${state.moves} · Score ${state.score} · Best ${state.best}`;
  ui.btn.textContent = T.again; ui.card.hidden = false;
}

const step = 1000 / L.meta.tickRate; let acc = 0, last = performance.now(), frames = 0, fps = 0, fpsT = last;
function frame(now) {
  const dt = Math.min(100, now - last); last = now; frames++; if (now - fpsT > 1000) { fps = frames; frames = 0; fpsT = now; }
  if (running && !paused && !state.result) {
    acc += dt;
    while (acc >= step) { acc -= step; ctx.tick++; ctx.now = ctx.tick * 1000 / L.meta.tickRate; state = L.applyAction(state, null, { type: 'tick' }, ctx); }
    for (const e of state.events) if (e.id > lastEvent) { lastEvent = e.id; onEvent(e); }
  } else if (state.result && ui.card.hidden) showEnd();
  draw(); requestAnimationFrame(frame);
}

function draw() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = PALETTE.bg; g.fillRect(0, 0, canvas.width, canvas.height);
  const grad = g.createLinearGradient(0, oy, 0, oy + L.config.H * scale); grad.addColorStop(0, PALETTE.bg2); grad.addColorStop(1, PALETTE.bg); g.fillStyle = grad; g.fillRect(ox, oy, L.config.W * scale, L.config.H * scale);
  const layout = poleLayout(state.poles.length);
  const ringW = 1.45;
  state.poles.forEach((pole, i) => {
    const { x, baseZ } = layout[i];
    const poleTop = baseZ - L.config.capacity * RING_H - 0.5;
    g.strokeStyle = state.selected === i ? PALETTE.glow : PALETTE.pole; g.lineWidth = 0.14 * scale; g.lineCap = 'round';
    g.beginPath(); g.moveTo(sx(x), sz(baseZ)); g.lineTo(sx(x), sz(poleTop)); g.stroke();
    g.fillStyle = PALETTE.base; g.beginPath(); g.roundRect(sx(x) - 0.85 * scale, sz(baseZ), 1.7 * scale, 0.22 * scale, 0.1 * scale); g.fill();
    pole.forEach((c, j) => {
      const z = baseZ - (j + 1) * RING_H + 0.1;
      const lift = (state.selected === i && j === pole.length - 1) ? 1.05 : 0;
      g.fillStyle = L.config.colors[c];
      g.beginPath(); g.roundRect(sx(x) - ringW / 2 * scale, sz(z - lift) , ringW * scale, (RING_H - 0.14) * scale, 0.26 * scale); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.beginPath(); g.roundRect(sx(x) - 0.3 * scale, sz(z - lift) + 0.13 * scale, 0.6 * scale, (RING_H - 0.4) * scale, 0.2 * scale); g.fill();
    });
  });
  const left = Math.max(0, Math.ceil((L.config.levelTicks - (state.tick - state.levelStartTick)) / L.meta.tickRate));
  const done = state.poles.filter(p => p.length === L.config.capacity && p.every(c => c === p[0])).length;
  const totalColors = new Set(state.poles.flat()).size;
  ui.hud.textContent = `${T.level} ${state.level + 1}/${L.config.levels.length} · ${T.moves} ${state.moves} · ${T.sorted} ${done}/${totalColors} · ⏱ ${left}s`;
  if (debug) { g.fillStyle = '#0f0'; g.font = `${12 * dpr}px monospace`; g.textAlign = 'left'; g.fillText(`fps ${fps} tick ${state.tick} level ${state.level}`, 8 * dpr, canvas.height - 8 * dpr); }
}

function runSelfTests() {
  const checks = [];
  const countsOk = L.config.levels.every(lv => { const counts = {}; lv.poles.flat().forEach(c => counts[c] = (counts[c] || 0) + 1); return Object.values(counts).every(n => n === L.config.capacity); });
  checks.push({ name: 'each color appears exactly capacity times per level', pass: countsOk });
  checks.push({ name: 'solver finds a plan for level 1', pass: (L.solve(L.config.levels[0].poles) || []).length > 0 });
  checks.push({ name: 'solver finds plans for all levels', pass: L.config.levels.every(lv => !!L.solve(lv.poles)) });
  checks.push({ name: 'solved layout detected', pass: L.isSolved([[0, 0, 0, 0], [1, 1, 1, 1], [], []]) === true });
  checks.push({ name: 'illegal move rejected (different color on top)', pass: L.isLegalMove([[0], [1]], 0, 1) === false });
  checks.push({ name: 'legal move accepted (empty pole)', pass: L.isLegalMove([[0], []], 0, 1) === true });
  return { pass: checks.every(c => c.pass), checks };
}

window.__omGame = { getState: () => ({ ...state, rules: L.config }), getStats: () => ({ fps, tick: state.tick, entities: state.poles.reduce((n, p) => n + p.length, 0) }), sendAction: a => { if (!running) begin(); send(a); }, runSelfTests };
ui.title.textContent = T.title; ui.sub.textContent = T.goal; ui.btn.textContent = T.start; document.title = T.title;
document.documentElement.dataset.orientation = ORIENTATION;
if (new URLSearchParams(location.search).has('autostart')) begin();
requestAnimationFrame(frame);
