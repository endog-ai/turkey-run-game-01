// Gobble Dash — Tilly's Great Disguise
// A Thanksgiving sunset turkey escape runner. Plain Canvas 2D, no libraries,
// no network requests, no external files. Tilly runs 1500 m to the forest
// gate, chased by Farmer Bram. She can grab disguises (pumpkin, scarecrow,
// chef hat) to cool the farmer's suspicion, spend golden feathers to fly
// over the hot oven, chain near-miss bonuses, and survive the dog at
// 1000 m and the tractor at 1300 m. A FEAST RUSH at 700 m rains food.
'use strict';

const W = 1280;
const H = 720;
const GROUND_Y = 620;
const GOAL_M = 1500;
const PX_PER_M = 14;
const GRAVITY = 1900;
const JUMP_V = -880;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------------------------------------------------------------- utils
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function overlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

// ---------------------------------------------------------------- audio
// All sound is synthesized with WebAudio: a little bass-and-melody loop
// whose tempo rises as the farmer closes in, plus one-shot effects.
const AudioEngine = {
  ctx: null,
  muted: false,
  musicTimer: 0,
  step: 0,
  ensure() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    } catch (e) { this.ctx = null; }
  },
  resume() {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  tone(freq, dur, type, vol, when, slideTo) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime + (when || 0);
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    } catch (e) { /* audio is decoration; never break the game */ }
  },
  noise(dur, vol, when) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime + (when || 0);
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      const g = this.ctx.createGain();
      src.buffer = buf;
      g.gain.setValueAtTime(vol || 0.1, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(g).connect(this.ctx.destination);
      src.start(t0);
    } catch (e) { /* ignore */ }
  },
  jump() { this.tone(320, 0.16, 'square', 0.06, 0, 720); },
  coin() { this.tone(880, 0.09, 'sine', 0.09); this.tone(1320, 0.14, 'sine', 0.07, 0.07); },
  feather() { this.tone(1040, 0.1, 'triangle', 0.09); this.tone(1560, 0.12, 'triangle', 0.07, 0.08); this.tone(2080, 0.16, 'triangle', 0.05, 0.16); },
  stumble() { this.noise(0.22, 0.16); this.tone(140, 0.25, 'sawtooth', 0.1, 0, 60); },
  gobble() { this.tone(220, 0.09, 'square', 0.09); this.tone(180, 0.09, 'square', 0.09, 0.1); this.tone(240, 0.12, 'square', 0.09, 0.2); },
  nearMiss() { this.tone(500, 0.18, 'sine', 0.07, 0, 1400); },
  disguise() { this.tone(523, 0.1, 'triangle', 0.08); this.tone(659, 0.1, 'triangle', 0.08, 0.09); this.tone(784, 0.16, 'triangle', 0.08, 0.18); },
  feast() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.08, i * 0.07)); },
  trip() { this.tone(700, 0.5, 'sine', 0.09, 0, 120); this.noise(0.3, 0.08, 0.1); },
  bark() { this.tone(300, 0.08, 'square', 0.1); this.tone(280, 0.08, 'square', 0.1, 0.12); },
  fly() { this.noise(0.3, 0.06); this.tone(600, 0.3, 'sine', 0.05, 0, 1200); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.09, i * 0.12)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.25, 'sawtooth', 0.07, i * 0.16)); },
  // Music: a bouncy bassline + pentatonic sparkle. The step interval
  // shrinks (music gets faster) as suspicion rises.
  music(dt, suspicion) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const interval = lerp(0.24, 0.13, clamp(suspicion / 100, 0, 1));
    this.musicTimer += dt;
    if (this.musicTimer < interval) return;
    this.musicTimer = 0;
    const bass = [131, 131, 165, 196, 131, 131, 220, 175];
    const mel = [523, 0, 587, 659, 0, 784, 659, 587, 523, 0, 440, 494, 523, 0, 659, 0];
    const i = this.step % 16;
    const b = bass[Math.floor(i / 2) % bass.length];
    if (b) this.tone(b, 0.2, 'triangle', 0.05);
    const m = mel[i];
    if (m && i % 2 === 0) this.tone(m, 0.14, 'sine', 0.028);
    this.step++;
  },
};

// ---------------------------------------------------------------- state
const Game = {
  state: 'title', // title | playing | escaped | caught | paused
  prevState: 'playing',
  time: 0,
  distanceM: 0,
  speed: 430,
  score: 0,
  best: 0,
  hearts: 3,
  combo: 0,
  bestCombo: 0,
  corn: 0,
  feathersGot: 0,
  nearMisses: 0,
  feastGot: 0,
  shake: 0,
  flash: 0,
  spawnX: 0,
  lastOvenAt: -1000,
  nextDisguiseAt: 240,
  nextPowerAt: 430,
  rush: { active: false, t: 0, done: false, spawnT: 0 },
  seed: 1,
};

const Player = {
  x: 230,
  y: GROUND_Y - 62,
  vy: 0,
  w: 46,
  h: 62,
  ducking: false,
  flying: false,
  flyT: 0,
  feathers: 1,
  onGround: true,
  invT: 0,
  shield: false,
  sauceT: 0,
  disguise: null, // { kind: 'pumpkin' | 'scarecrow' | 'chef', t: seconds }
  wingPhase: 0,
  tauntT: 0,
};

const Farmer = {
  gapM: 26, // metres behind Tilly; 0 means caught up
  suspicion: 12,
  anger: 0,
  dog: false,
  tractor: false,
  tripT: 0,
  lungeT: 0,
  bubbleT: 0,
  bubbleText: '',
};

let obstacles = [];   // { type, x, w, h, passed, minClear, phase, tripRolled }
let pickups = [];     // { kind, x, y, taken, bob }
let foods = [];       // falling feast food { x, y, vy, kind, got, rest }
let particles = [];   // { x, y, vx, vy, life, maxLife, size, color, kind, sway }
let popups = [];      // { x, y, text, life, color, size }
let leaves = [];      // ambient falling leaves { x, y, vx, vy, size, color, rot, vr }
const SpawnStats = {};  // obstacles spawned, by type (test/debug)
const PickupStats = {}; // pickups collected, by kind (test/debug)

const DISGUISE_KINDS = ['pumpkin', 'scarecrow', 'chef'];
const DISGUISE_LABEL = { pumpkin: 'SAMARAN LABU', scarecrow: 'SAMARAN ORANG-ORANGAN', chef: 'TOPI KOKI' };

try { Game.best = Number(localStorage.getItem('gobbleDashV2Best') || 0) || 0; } catch (e) { Game.best = 0; }
function saveBest() {
  try { localStorage.setItem('gobbleDashV2Best', String(Game.best)); } catch (e) { /* ignore */ }
}

function resetGame(seed) {
  Game.state = 'playing';
  Game.time = 0;
  Game.distanceM = 0;
  Game.speed = 430;
  Game.score = 0;
  Game.hearts = 3;
  Game.combo = 0;
  Game.bestCombo = 0;
  Game.corn = 0;
  Game.feathersGot = 0;
  Game.nearMisses = 0;
  Game.feastGot = 0;
  Game.shake = 0;
  Game.flash = 0;
  Game.spawnX = W + 200;
  Game.lastOvenAt = -1000;
  Game.nextDisguiseAt = 240;
  Game.nextPowerAt = 430;
  Game.rush = { active: false, t: 0, done: false, spawnT: 0 };
  Game.seed = seed || 1;
  Player.y = GROUND_Y - 62;
  Player.vy = 0;
  Player.ducking = false;
  Player.flying = false;
  Player.flyT = 0;
  Player.feathers = 1;
  Player.onGround = true;
  Player.invT = 0;
  Player.shield = false;
  Player.sauceT = 0;
  Player.disguise = null;
  Player.tauntT = 0;
  Farmer.gapM = 26;
  Farmer.suspicion = 12;
  Farmer.anger = 0;
  Farmer.dog = false;
  Farmer.tractor = false;
  Farmer.tripT = 0;
  Farmer.lungeT = 0;
  Farmer.bubbleT = 0;
  obstacles = [];
  pickups = [];
  foods = [];
  particles = [];
  popups = [];
  spawnInitialObstacles();
}

function startGame(seed) {
  AudioEngine.resume();
  resetGame(seed);
}

// ---------------------------------------------------------------- input
const keys = {};
function doJump() {
  if (Game.state === 'title') { startGame(Game.seed); return; }
  if (Game.state === 'escaped' || Game.state === 'caught') { backToTitle(); return; }
  if (Game.state !== 'playing') return;
  AudioEngine.resume();
  if (Player.onGround) {
    Player.vy = JUMP_V;
    Player.onGround = false;
    Player.ducking = false;
    AudioEngine.jump();
  }
}
function doDuck(down) {
  if (Game.state !== 'playing') return;
  if (down && Player.onGround && !Player.flying) Player.ducking = true;
  if (!down) Player.ducking = false;
}
function doFly() {
  if (Game.state !== 'playing') return;
  if (Player.feathers <= 0 || Player.flying) return;
  Player.feathers--;
  Player.flying = true;
  Player.flyT = 1.6;
  Player.vy = -520;
  Player.ducking = false;
  AudioEngine.fly();
  burstFeathers(Player.x + 20, Player.y + 30, 10, '#ffe9a8');
}
function backToTitle() {
  Game.state = 'title';
  Player.disguise = { kind: 'pumpkin', t: 999 };
  obstacles = [];
  pickups = [];
  foods = [];
  particles = [];
  popups = [];
}
function togglePause() {
  if (Game.state === 'playing') { Game.prevState = 'playing'; Game.state = 'paused'; }
  else if (Game.state === 'paused') Game.state = Game.prevState;
}

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); doJump(); }
  if (e.code === 'ArrowDown') { e.preventDefault(); doDuck(true); }
  if (e.code === 'KeyF' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') doFly();
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyM') { AudioEngine.muted = !AudioEngine.muted; }
  if (e.code === 'KeyR') { if (Game.state !== 'title') startGame(Game.seed); }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'ArrowDown') doDuck(false);
});
canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (W / rect.width);
  const y = (e.clientY - rect.top) * (H / rect.height);
  // On-screen FLY button (bottom right) during play.
  if (Game.state === 'playing' && x > W - 190 && y > H - 120) { doFly(); return; }
  doJump();
});

// ---------------------------------------------------------------- spawning
function tillySpeed() {
  let s = 430 + Game.distanceM * 0.09;
  if (Player.sauceT > 0) s *= 1.25;
  return Math.min(s, 565);
}
function farmerSpeed() {
  let s = 425 + Game.distanceM * 0.095;
  if (Farmer.dog) s += 25;
  if (Farmer.tractor) s += 40;
  if (Player.disguise) s *= 0.55;
  return s;
}

function obstacleDef(type) {
  switch (type) {
    case 'fence': return { w: 46, h: 78 };
    case 'hay': return { w: 70, h: 64 };
    case 'pumpkin': return { w: 52, h: 48 };
    case 'oven': return { w: 90, h: 96 };
    case 'knife': return { w: 60, h: 130 };
    default: return { w: 50, h: 60 };
  }
}
function pickObstacleType(d) {
  const pool = ['fence', 'hay', 'pumpkin'];
  if (d > 150) pool.push('knife', 'fence', 'hay');
  if (d > 400) pool.push('oven', 'knife');
  if (d > 800) pool.push('oven', 'knife', 'fence');
  return pool[randInt(0, pool.length - 1)];
}
function spawnObstacle(x, forcedType) {
  const type = forcedType || pickObstacleType(Game.distanceM + (x - Player.x) / PX_PER_M);
  const def = obstacleDef(type);
  obstacles.push({ type, x, w: def.w, h: def.h, passed: false, minClear: undefined, phase: rand(0, Math.PI * 2), tripRolled: false });
  SpawnStats[type] = (SpawnStats[type] || 0) + 1;
  if (type === 'oven') Game.lastOvenAt = Game.distanceM + (x - Player.x) / PX_PER_M;
  return x;
}
function spawnCornArc(x) {
  const n = randInt(3, 5);
  for (let i = 0; i < n; i++) {
    const cx = x + i * 42;
    const cy = GROUND_Y - 40 - Math.sin((i / Math.max(1, n - 1)) * Math.PI) * 110;
    pickups.push({ kind: 'corn', x: cx, y: cy, taken: false, bob: rand(0, 6) });
  }
}
function spawnFeather(x) {
  pickups.push({ kind: 'feather', x, y: GROUND_Y - 190, taken: false, bob: rand(0, 6) });
}
function spawnDisguise(x) {
  const kind = DISGUISE_KINDS[randInt(0, DISGUISE_KINDS.length - 1)];
  pickups.push({ kind: 'disguise_' + kind, x, y: GROUND_Y - 46, taken: false, bob: rand(0, 6) });
}
function spawnPower(x) {
  const kind = Math.random() < 0.5 ? 'sauce' : 'gravy';
  pickups.push({ kind, x, y: GROUND_Y - 46, taken: false, bob: rand(0, 6) });
}
function spawnInitialObstacles() {
  // A gentle opening stretch so the first seconds teach the jump.
  obstacles.push({ type: 'fence', x: 900, w: 46, h: 78, passed: false, near: false, phase: 0, tripRolled: false });
  spawnCornArc(980);
  obstacles.push({ type: 'hay', x: 1250, w: 70, h: 64, passed: false, near: false, phase: 0, tripRolled: false });
  Game.spawnX = 1500;
}
function spawnAhead() {
  const ahead = Player.x + 1500;
  while (Game.spawnX < ahead) {
    if (Game.rush.active) { Game.spawnX += 200; continue; }
    const r = Math.random();
    if (Game.distanceM > Game.nextDisguiseAt - 40 && Game.distanceM < Game.nextDisguiseAt + 60) {
      spawnDisguise(Game.spawnX);
      Game.nextDisguiseAt += rand(260, 360);
      Game.spawnX += 130;
      continue;
    }
    if (Game.distanceM > Game.nextPowerAt - 40 && Game.distanceM < Game.nextPowerAt + 60) {
      spawnPower(Game.spawnX);
      Game.nextPowerAt += rand(420, 520);
      Game.spawnX += 130;
      continue;
    }
    if (r < 0.62) {
      // Guarantee the signature obstacle: an oven at least every ~450 m
      // once ovens exist, so the flight mechanic always gets exercised.
      const forceOven = Game.distanceM > 400 && Game.distanceM - Game.lastOvenAt > 450;
      const ox = spawnObstacle(Game.spawnX, forceOven ? 'oven' : undefined);
      if (Math.random() < 0.4) spawnCornArc(ox + 130);
      if (Math.random() < 0.22) spawnFeather(ox + 220);
      Game.spawnX = ox + (430 + Game.speed * 0.55 + rand(0, 260));
    } else if (r < 0.82) {
      spawnCornArc(Game.spawnX);
      Game.spawnX += 260;
    } else {
      spawnFeather(Game.spawnX);
      Game.spawnX += 300;
    }
  }
}

// ---------------------------------------------------------------- particles & popups
function addPopup(x, y, text, color, size) {
  popups.push({ x, y, text, life: 1.2, color: color || '#fff', size: size || 30 });
}
function burstFeathers(x, y, n, color) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x, y, vx: rand(-160, 160), vy: rand(-260, -40),
      life: rand(0.5, 1.1), maxLife: 1.1, size: rand(4, 9),
      color: color || '#fff', kind: 'feather', sway: rand(0, 6),
    });
  }
}
function burstLeaves(n) {
  for (let i = 0; i < n; i++) {
    leaves.push({
      x: rand(-40, W + 40), y: rand(-40, -5), vx: rand(-24, 8), vy: rand(28, 70),
      size: rand(7, 15), color: ['#e07840', '#d9a441', '#b8452e', '#e8b64c'][randInt(0, 3)],
      rot: rand(0, Math.PI * 2), vr: rand(-1.6, 1.6),
    });
  }
}
function farmerTrip() {
  if (Farmer.tripT > 0 || Farmer.gapM > 22) return;
  Farmer.tripT = 1.1;
  Farmer.gapM = Math.min(30, Farmer.gapM + 6);
  Farmer.suspicion = Math.max(0, Farmer.suspicion - 15);
  Farmer.bubbleT = 1.6;
  Farmer.bubbleText = 'OOF!';
  Player.tauntT = 1.8;
  AudioEngine.trip();
  addPopup(Player.x + 60, Player.y - 60, 'PETANI JATUH!', '#ffd76a', 26);
}
function stumble(ob) {
  if (Player.invT > 0 || Player.sauceT > 0) return;
  if (Player.shield) {
    Player.shield = false;
    Player.invT = 1.2;
    addPopup(Player.x + 30, Player.y - 70, 'PERISAI PECAH!', '#9fd8ff', 26);
    AudioEngine.stumble();
    return;
  }
  Game.hearts--;
  Game.combo = 0;
  Game.shake = 14;
  Game.flash = 0.35;
  Player.invT = 1.5;
  Farmer.gapM = Math.max(2, Farmer.gapM - 6);
  Farmer.suspicion = Math.min(100, Farmer.suspicion + 15);
  if (Player.disguise) {
    addPopup(Player.x + 30, Player.y - 70, 'SAMARAN LEPAS!', '#ff9d5c', 26);
    Player.disguise = null;
  }
  burstFeathers(Player.x + 20, Player.y + 20, 16, '#c98d4b');
  AudioEngine.stumble();
  if (Game.hearts <= 0) endCaught();
}
function endCaught() {
  Game.state = 'caught';
  AudioEngine.lose();
  if (Game.score > Game.best) { Game.best = Math.floor(Game.score); saveBest(); }
}
function endEscaped() {
  Game.state = 'escaped';
  Game.score += 1000;
  AudioEngine.win();
  burstFeathers(Player.x + 20, Player.y, 30, '#ffe9a8');
  if (Game.score > Game.best) { Game.best = Math.floor(Game.score); saveBest(); }
}

// ---------------------------------------------------------------- update
function playerBox() {
  const h = Player.ducking ? 36 : 62;
  return { x: Player.x - 20, y: Player.y + (62 - h), w: 40, h };
}
function obstacleBox(ob) {
  if (ob.type === 'knife') {
    // The swinging blade: pivot on a branch, blade dips to head height.
    // Tip reaches ~575: a standing turkey is hit, a ducking one clears it.
    const ang = Math.sin(Game.time * 2.4 + ob.phase) * 0.55;
    const px = ob.x + Math.sin(ang) * 110;
    const py = 465 + Math.cos(ang) * 110;
    return { x: px - 14, y: py - 110, w: 28, h: 110, tipY: py, tipX: px, ang };
  }
  return { x: ob.x, y: GROUND_Y - ob.h, w: ob.w, h: ob.h };
}
function updatePlayer(dt) {
  Player.wingPhase += dt * (Player.flying ? 26 : 10);
  if (Player.invT > 0) Player.invT -= dt;
  if (Player.sauceT > 0) Player.sauceT -= dt;
  if (Player.tauntT > 0) Player.tauntT -= dt;
  if (Player.disguise) {
    Player.disguise.t -= dt;
    if (Player.disguise.t <= 0) Player.disguise = null;
  }
  if (Player.flying) {
    Player.flyT -= dt;
    Player.vy += 600 * dt;
    if (Player.vy < -260) Player.vy = -260;
    if (Player.flyT <= 0) Player.flying = false;
  } else if (!Player.onGround) {
    Player.vy += GRAVITY * dt;
  }
  Player.y += Player.vy * dt;
  const floorY = GROUND_Y - (Player.ducking ? 36 : 62);
  if (Player.y >= floorY) {
    Player.y = floorY;
    Player.vy = 0;
    Player.onGround = true;
  } else if (Player.y < floorY - 2) {
    Player.onGround = false;
  }
  if (Player.y < 60) { Player.y = 60; Player.vy = 0; }
}
function updateFarmer(dt) {
  const fs = farmerSpeed();
  const ts = tillySpeed();
  Farmer.gapM += ((ts - fs) / PX_PER_M) * dt;
  Farmer.gapM = clamp(Farmer.gapM, 0, 32);
  if (Farmer.gapM < 15) Farmer.suspicion += 10 * dt;
  else if (Farmer.gapM > 22) Farmer.suspicion -= 6 * dt;
  if (Player.disguise) Farmer.suspicion -= 14 * dt;
  Farmer.suspicion = clamp(Farmer.suspicion, 0, 100);
  Farmer.anger = clamp(1 - Farmer.gapM / 30, 0, 1);
  if (Farmer.tripT > 0) Farmer.tripT -= dt;
  if (Farmer.lungeT > 0) Farmer.lungeT -= dt;
  if (Farmer.bubbleT > 0) Farmer.bubbleT -= dt;
  if (!Farmer.dog && Game.distanceM >= 1000) {
    Farmer.dog = true;
    Farmer.bubbleT = 2;
    Farmer.bubbleText = 'WOOF! ANJING DATANG!';
    AudioEngine.bark();
    addPopup(Player.x + 80, Player.y - 90, 'ANJING IKUT MENGEJAR!', '#ff8a7a', 28);
  }
  if (!Farmer.tractor && Game.distanceM >= 1300) {
    Farmer.tractor = true;
    Farmer.bubbleT = 2;
    Farmer.bubbleText = 'TRAKTOR!';
    AudioEngine.trip();
    addPopup(Player.x + 80, Player.y - 90, 'TRAKTOR IKUT MENGEJAR!', '#ff8a7a', 28);
  }
  if (Farmer.suspicion >= 100 && Farmer.lungeT <= 0) {
    Farmer.lungeT = 0.9;
    Farmer.suspicion = 35;
    Farmer.gapM = 18;
    Game.hearts--;
    Game.combo = 0;
    Game.shake = 12;
    Player.invT = 1.5;
    addPopup(Player.x + 40, Player.y - 80, 'HAMPIR KETANGKAP!', '#ff6a5c', 28);
    AudioEngine.stumble();
    if (Game.hearts <= 0) endCaught();
  }
}
function updateObstacles(dt) {
  const pb = playerBox();
  const speed = Game.speed;
  // The spawn cursor lives in screen space: it must scroll with the world,
  // or nothing new ever spawns after the initial fill.
  Game.spawnX -= speed * dt;
  for (const ob of obstacles) {
    ob.x -= speed * dt;
    const box = obstacleBox(ob);
    // Track the smallest clearance while the obstacle overlaps Tilly's
    // x-range: a real near-miss is clearing it by under 30 px.
    const overlappingX = ob.x < Player.x + 30 && ob.x + ob.w > Player.x - 30;
    if (overlappingX && ob.minClear === undefined) ob.minClear = Infinity;
    if (overlappingX && ob.type !== 'knife') {
      const clearance = (GROUND_Y - ob.h) - (Player.y + 62);
      if (clearance > 0) ob.minClear = Math.min(ob.minClear, clearance);
    }
    if (overlappingX && ob.type === 'knife') {
      const clearance = pb.y - box.tipY; // ducking head vs blade tip
      if (clearance > 0) ob.minClear = Math.min(ob.minClear, clearance);
    }
    // Near-miss: cleared with a small margin while airborne or ducking.
    if (!ob.passed && ob.x + ob.w < Player.x - 24) {
      ob.passed = true;
      const limit = ob.type === 'knife' ? 22 : 30;
      if (ob.minClear !== undefined && ob.minClear !== Infinity && ob.minClear < limit) {
        Game.combo = Math.min(5, Game.combo + 1);
        Game.bestCombo = Math.max(Game.bestCombo, Game.combo);
        const bonus = 100 * Game.combo;
        Game.score += bonus;
        Game.nearMisses++;
        addPopup(Player.x + 50, Player.y - 80, 'HAMPIR! +' + bonus + (Game.combo > 1 ? '  x' + Game.combo : ''), '#ffe14d', 30);
        AudioEngine.nearMiss();
        if (Game.combo >= 3) Player.tauntT = 1.6;
      }
    }
    // Farmer trips on pumpkins when he is close behind.
    if (ob.type === 'pumpkin' && !ob.tripRolled && ob.x < Player.x - 40 && ob.x > Player.x - 320) {
      ob.tripRolled = true;
      if (Math.random() < 0.35) farmerTrip();
    }
    // Collision (forgiving hitboxes).
    const px = pb.x + 5, py = pb.y + 4, pw = pb.w - 10, ph = pb.h - 8;
    if (ob.type === 'knife') {
      const bx = box.x + 5, by = box.y + 6, bw = box.w - 10, bh = box.h - 8;
      if (overlap(px, py, pw, ph, bx, by, bw, bh)) stumble(ob);
    } else {
      const bx = box.x + 6, by = box.y + 6, bw = box.w - 12, bh = box.h - 6;
      if (overlap(px, py, pw, ph, bx, by, bw, bh)) stumble(ob);
    }
  }
  obstacles = obstacles.filter((o) => o.x + o.w > -80);
}
function updatePickups(dt) {
  const pb = playerBox();
  const cx = Player.x, cy = Player.y + 30;
  for (const p of pickups) {
    p.x -= Game.speed * dt;
    p.bob += dt * 3;
    const py = p.y + Math.sin(p.bob) * 4;
    if (!p.taken && overlap(cx - 24, cy - 30, 48, 64, p.x - 18, py - 18, 36, 36)) {
      p.taken = true;
      PickupStats[p.kind] = (PickupStats[p.kind] || 0) + 1;
      if (p.kind === 'corn') { Game.corn++; Game.score += 50; AudioEngine.coin(); addPopup(p.x, py - 24, '+50', '#ffd76a', 20); }
      else if (p.kind === 'feather') { Player.feathers++; Game.feathersGot++; Game.score += 150; AudioEngine.feather(); addPopup(p.x, py - 24, '+150  BULU EMAS!', '#ffe9a8', 22); }
      else if (p.kind.startsWith('disguise_')) {
        const kind = p.kind.slice(9);
        Player.disguise = { kind, t: 8 };
        AudioEngine.disguise();
        addPopup(Player.x + 30, Player.y - 80, DISGUISE_LABEL[kind] + '!', '#c9f7a5', 26);
      }
      else if (p.kind === 'sauce') { Player.sauceT = 4; AudioEngine.feast(); addPopup(Player.x + 30, Player.y - 80, 'SAUS PEDAS! KEBAL + CEPAT', '#ff9d5c', 24); }
      else if (p.kind === 'gravy') { Player.shield = true; AudioEngine.feast(); addPopup(Player.x + 30, Player.y - 80, 'PERAHU KUAH: PERISAI!', '#9fd8ff', 24); }
    }
  }
  pickups = pickups.filter((p) => !p.taken && p.x > -60);
}
function updateFeast(dt) {
  const r = Game.rush;
  if (!r.done && Game.distanceM >= 700) {
    r.active = true;
    r.done = true;
    r.t = 10;
    AudioEngine.feast();
    addPopup(W / 2 - 120, 200, 'FEAST RUSH! 10 DETIK!', '#ffd76a', 40);
  }
  if (!r.active) return;
  r.t -= dt;
  r.spawnT -= dt;
  if (r.spawnT <= 0) {
    r.spawnT = 0.22;
    const kinds = ['corn', 'drumstick', 'pie'];
    foods.push({ x: rand(Player.x + 100, W + 60), y: -30, vy: rand(120, 220), kind: kinds[randInt(0, 2)], got: false, rest: 0 });
  }
  if (r.t <= 0) {
    r.active = false;
    addPopup(W / 2 - 80, 200, 'FEAST SELESAI!', '#ffd76a', 32);
  }
  for (const f of foods) {
    f.x -= Game.speed * dt * 0.55;
    if (f.rest > 0) { f.rest -= dt; continue; }
    f.vy += 500 * dt;
    f.y += f.vy * dt;
    if (f.y >= GROUND_Y - 26) { f.y = GROUND_Y - 26; f.rest = 2.5; f.vy = 0; }
    const pb = playerBox();
    if (!f.got && overlap(pb.x, pb.y, pb.w, pb.h, f.x - 18, f.y - 18, 36, 36)) {
      f.got = true;
      Game.feastGot++;
      Game.score += 75;
      AudioEngine.coin();
      addPopup(f.x, f.y - 24, '+75', '#ffd76a', 20);
    }
  }
  foods = foods.filter((f) => !f.got && f.x > -60 && f.rest > -1);
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt + Math.sin(p.sway + Game.time * 4) * 20 * dt;
    p.y += p.vy * dt;
    p.vy += 320 * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  for (const p of popups) { p.life -= dt; p.y -= 34 * dt; }
  popups = popups.filter((p) => p.life > 0);
  if (leaves.length < 26 && Math.random() < 0.5) burstLeaves(1);
  for (const l of leaves) {
    l.x += (l.vx + Math.sin(Game.time * 1.5 + l.rot) * 22) * dt;
    l.y += l.vy * dt;
    l.rot += l.vr * dt;
    if (l.y > H + 20) { l.y = -20; l.x = rand(-20, W + 20); }
    if (l.x < -30) l.x = W + 20;
  }
  if (Game.shake > 0) Game.shake = Math.max(0, Game.shake - dt * 40);
  if (Game.flash > 0) Game.flash = Math.max(0, Game.flash - dt * 1.4);
}
function update(dt) {
  Game.time += dt;
  if (Game.state !== 'playing') { updateParticles(dt); return; }
  Game.speed = tillySpeed();
  Game.distanceM += (Game.speed / PX_PER_M) * dt;
  Game.score += (Game.speed / PX_PER_M) * dt * 1;
  updatePlayer(dt);
  updateFarmer(dt);
  spawnAhead();
  updateObstacles(dt);
  updatePickups(dt);
  updateFeast(dt);
  updateParticles(dt);
  AudioEngine.music(dt, Farmer.suspicion);
  if (Game.distanceM >= GOAL_M) endEscaped();
}

// ---------------------------------------------------------------- drawing: sky & farm
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3b1d5e');
  g.addColorStop(0.38, '#8a2f63');
  g.addColorStop(0.62, '#e0643f');
  g.addColorStop(0.82, '#f5a83c');
  g.addColorStop(1, '#ffd76a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Low sun.
  const sx = 1010, sy = 470;
  const sg = ctx.createRadialGradient(sx, sy, 10, sx, sy, 190);
  sg.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
  sg.addColorStop(0.35, 'rgba(255, 190, 90, 0.55)');
  sg.addColorStop(1, 'rgba(255, 150, 60, 0)');
  ctx.fillStyle = sg;
  ctx.fillRect(sx - 200, sy - 200, 400, 400);
  ctx.fillStyle = '#ffdf8a';
  ctx.beginPath(); ctx.arc(sx, sy, 52, 0, Math.PI * 2); ctx.fill();
  // Clouds.
  ctx.fillStyle = 'rgba(255, 190, 150, 0.5)';
  for (const c of [{ x: 180, y: 110, s: 1 }, { x: 620, y: 70, s: 0.7 }, { x: 1120, y: 150, s: 0.85 }]) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 90 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + 60 * c.s, c.y + 8, 60 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant birds.
  ctx.strokeStyle = 'rgba(60, 20, 60, 0.7)';
  ctx.lineWidth = 2;
  for (const b of [{ x: 300, y: 180 }, { x: 360, y: 160 }, { x: 700, y: 130 }]) {
    const w = Math.sin(Game.time * 3 + b.x) * 4;
    ctx.beginPath();
    ctx.moveTo(b.x - 10, b.y + w); ctx.quadraticCurveTo(b.x, b.y - 6, b.x + 10, b.y + w);
    ctx.stroke();
  }
}
function drawHills() {
  // Far hills (slow parallax).
  ctx.fillStyle = '#6d2a58';
  ctx.beginPath();
  ctx.moveTo(0, 520);
  for (let x = 0; x <= W; x += 80) {
    const px = x - ((Game.distanceM * 6) % 160);
    ctx.lineTo(px, 500 + Math.sin((x + Game.distanceM * 6) * 0.006) * 26);
  }
  ctx.lineTo(W, 560); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill();
  // Near hill with the barn.
  ctx.fillStyle = '#54204a';
  ctx.beginPath();
  ctx.moveTo(0, 560);
  for (let x = 0; x <= W; x += 80) {
    const px = x - ((Game.distanceM * 14) % 240);
    ctx.lineTo(px, 545 + Math.sin((x + Game.distanceM * 14) * 0.004) * 18);
  }
  ctx.lineTo(W, 620); ctx.lineTo(0, 620); ctx.closePath(); ctx.fill();
  drawBarn(880 - ((Game.distanceM * 14) % 1500), 470);
}
function drawBarn(bx, by) {
  if (bx < -260 || bx > W + 60) return;
  ctx.save();
  ctx.translate(bx, by);
  // Body.
  ctx.fillStyle = '#7a2f28';
  ctx.fillRect(0, 0, 190, 130);
  // Roof.
  ctx.fillStyle = '#4a1d1a';
  ctx.beginPath();
  ctx.moveTo(-12, 4); ctx.lineTo(95, -62); ctx.lineTo(202, 4); ctx.closePath(); ctx.fill();
  // Warm windows.
  ctx.fillStyle = '#ffd76a';
  ctx.fillRect(22, 34, 34, 34);
  ctx.fillRect(134, 34, 34, 34);
  ctx.fillStyle = '#7a2f28';
  ctx.fillRect(36, 34, 4, 34); ctx.fillRect(22, 48, 34, 4);
  ctx.fillRect(148, 34, 4, 34); ctx.fillRect(134, 48, 34, 4);
  // Door.
  ctx.fillStyle = '#5c231f';
  ctx.fillRect(78, 62, 36, 68);
  ctx.strokeStyle = '#ffd76a';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(96, 62); ctx.lineTo(96, 130); ctx.stroke();
  // Silo.
  ctx.fillStyle = '#9aa3ad';
  ctx.fillRect(200, 20, 44, 110);
  ctx.fillStyle = '#7d858e';
  ctx.beginPath(); ctx.ellipse(222, 20, 22, 12, 0, Math.PI, 0); ctx.fill();
  ctx.restore();
}
function drawFenceLine() {
  const off = (Game.distanceM * PX_PER_M * 1.0) % 120;
  ctx.strokeStyle = '#5a3a22';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(0, 566); ctx.lineTo(W, 566); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, 592); ctx.lineTo(W, 592); ctx.stroke();
  ctx.fillStyle = '#6d4527';
  for (let x = -off; x < W + 120; x += 120) {
    ctx.fillRect(x, 548, 10, 62);
  }
}
function drawLightPoles() {
  // String lights between two poles, glowing warm.
  const off = (Game.distanceM * PX_PER_M) % 640;
  for (let base = -off; base < W + 640; base += 640) {
    const x1 = base + 60, x2 = base + 420;
    ctx.strokeStyle = '#3a2418';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x1, 620); ctx.lineTo(x1, 470); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2, 620); ctx.lineTo(x2, 470); ctx.stroke();
    ctx.strokeStyle = '#2c1a12';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x1, 470);
    ctx.quadraticCurveTo((x1 + x2) / 2, 520, x2, 470);
    ctx.stroke();
    for (let i = 1; i < 7; i++) {
      const t = i / 7;
      const bx = lerp(x1, x2, t);
      const by = lerp(lerp(470, 520, t), lerp(520, 470, t), t) + 8;
      const glow = 0.6 + Math.sin(Game.time * 4 + i * 1.3) * 0.3;
      ctx.fillStyle = 'rgba(255, 214, 120, ' + glow.toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.fill();
    }
  }
}
function drawGround() {
  const g = ctx.createLinearGradient(0, GROUND_Y, 0, H);
  g.addColorStop(0, '#8a5a28');
  g.addColorStop(0.25, '#6d4420');
  g.addColorStop(1, '#4a2c14');
  ctx.fillStyle = g;
  ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
  ctx.fillStyle = '#a06a30';
  ctx.fillRect(0, GROUND_Y, W, 6);
  // Grass tufts scrolling by.
  ctx.strokeStyle = '#7d9b3a';
  ctx.lineWidth = 3;
  const off = (Game.distanceM * PX_PER_M) % 90;
  for (let x = -off; x < W + 90; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, GROUND_Y + 46);
    ctx.quadraticCurveTo(x + 4, GROUND_Y + 30, x + 2, GROUND_Y + 22);
    ctx.moveTo(x + 10, GROUND_Y + 46);
    ctx.quadraticCurveTo(x + 12, GROUND_Y + 32, x + 16, GROUND_Y + 26);
    ctx.stroke();
  }
}
function longShadow(x, y, w) {
  ctx.fillStyle = 'rgba(40, 10, 30, 0.30)';
  ctx.beginPath();
  ctx.ellipse(x - w * 0.9, y + 4, w * 1.5, 7, 0, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------- drawing: obstacles & pickups
function drawObstacle(ob) {
  const gy = GROUND_Y;
  longShadow(ob.x + ob.w / 2, gy, ob.w / 2);
  if (ob.type === 'fence') {
    ctx.fillStyle = '#8a5a28';
    ctx.fillRect(ob.x, gy - ob.h, 8, ob.h);
    ctx.fillRect(ob.x + ob.w - 8, gy - ob.h, 8, ob.h);
    ctx.fillStyle = '#a06a30';
    ctx.fillRect(ob.x - 4, gy - ob.h + 8, ob.w + 8, 10);
    ctx.fillRect(ob.x - 4, gy - ob.h + 38, ob.w + 8, 10);
  } else if (ob.type === 'hay') {
    ctx.fillStyle = '#d9a441';
    ctx.beginPath(); ctx.ellipse(ob.x + ob.w / 2, gy - ob.h / 2, ob.w / 2, ob.h / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b07f2a';
    ctx.lineWidth = 3;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.ellipse(ob.x + ob.w / 2, gy - ob.h / 2, ob.w / 2 - 6, (ob.h / 2 - 6) * Math.abs(Math.cos(i * 0.5)), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (ob.type === 'pumpkin') {
    ctx.fillStyle = '#e07840';
    ctx.beginPath(); ctx.ellipse(ob.x + ob.w / 2, gy - ob.h / 2, ob.w / 2, ob.h / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b8542a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(ob.x + ob.w / 2, gy - ob.h / 2, ob.w / 4, ob.h / 2, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#4a7a2e';
    ctx.fillRect(ob.x + ob.w / 2 - 3, gy - ob.h - 6, 7, 12);
    // Grumpy face.
    ctx.fillStyle = '#3a1c10';
    ctx.beginPath(); ctx.moveTo(ob.x + 12, gy - 34); ctx.lineTo(ob.x + 20, gy - 24); ctx.lineTo(ob.x + 8, gy - 22); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(ob.x + 40, gy - 34); ctx.lineTo(ob.x + 32, gy - 24); ctx.lineTo(ob.x + 44, gy - 22); ctx.closePath(); ctx.fill();
  } else if (ob.type === 'oven') {
    const ox = ob.x, oy = gy - ob.h;
    // Heat glow.
    const gg = ctx.createRadialGradient(ox + ob.w / 2, oy + 10, 4, ox + ob.w / 2, oy + 10, 80);
    gg.addColorStop(0, 'rgba(255, 120, 40, 0.75)');
    gg.addColorStop(1, 'rgba(255, 120, 40, 0)');
    ctx.fillStyle = gg;
    ctx.fillRect(ox - 50, oy - 60, ob.w + 100, 130);
    ctx.fillStyle = '#3a3f46';
    ctx.fillRect(ox, oy, ob.w, ob.h);
    ctx.fillStyle = '#23272d';
    ctx.fillRect(ox + 8, oy + 14, ob.w - 16, ob.h - 26);
    ctx.fillStyle = '#ff7a2e';
    ctx.fillRect(ox + 14, oy + 20, ob.w - 28, 10);
    // Flame tongues on top.
    for (let i = 0; i < 3; i++) {
      const fx = ox + 18 + i * 28;
      const fh = 18 + Math.sin(Game.time * 9 + i * 2) * 7;
      ctx.fillStyle = i % 2 ? '#ffcf4d' : '#ff7a2e';
      ctx.beginPath();
      ctx.moveTo(fx - 8, oy + 2);
      ctx.quadraticCurveTo(fx, oy - fh, fx + 8, oy + 2);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 15px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PANAS!', ox + ob.w / 2, oy + ob.h - 8);
  } else if (ob.type === 'knife') {
    const box = obstacleBox(ob);
    // Branch + rope.
    ctx.strokeStyle = '#4a2c14';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(ob.x - 70, 60); ctx.lineTo(ob.x + 130, 44); ctx.stroke();
    ctx.strokeStyle = '#8a6a42';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(ob.x + 30, 52); ctx.lineTo(box.tipX, box.tipY - 104); ctx.stroke();
    // Blade.
    ctx.save();
    ctx.translate(box.tipX, box.tipY - 55);
    ctx.rotate(box.ang);
    ctx.fillStyle = '#d7dde3';
    ctx.beginPath();
    ctx.moveTo(-11, -55); ctx.lineTo(11, -55); ctx.lineTo(11, 36); ctx.lineTo(0, 55); ctx.lineTo(-11, 36);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a939c';
    ctx.fillRect(-11, -55, 22, 10);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-5, -46); ctx.lineTo(-5, 30); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ff5c4d';
    ctx.font = 'bold 13px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('AWAS PISAU!', ob.x + 30, 112);
  }
}
function drawPickup(p) {
  const y = p.y + Math.sin(p.bob) * 4;
  ctx.save();
  ctx.translate(p.x, y);
  if (p.kind === 'corn') {
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 15, 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d9a400';
    ctx.lineWidth = 1.5;
    for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * 5, -12); ctx.lineTo(i * 5, 12); ctx.stroke(); }
    ctx.fillStyle = '#5a8a2e';
    ctx.beginPath(); ctx.moveTo(-8, 8); ctx.quadraticCurveTo(-16, 20, -6, 18); ctx.closePath(); ctx.fill();
  } else if (p.kind === 'feather') {
    const gl = 0.7 + Math.sin(Game.time * 5 + p.bob) * 0.3;
    ctx.fillStyle = 'rgba(255, 233, 168, ' + gl.toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8b64c';
    ctx.beginPath(); ctx.ellipse(0, 0, 7, 16, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b8862e';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(4, 16); ctx.stroke();
  } else if (p.kind.startsWith('disguise_')) {
    const kind = p.kind.slice(9);
    ctx.fillStyle = 'rgba(201, 247, 165, 0.35)';
    ctx.beginPath(); ctx.arc(0, 0, 24, 0, Math.PI * 2); ctx.fill();
    if (kind === 'pumpkin') {
      ctx.fillStyle = '#e07840';
      ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a1c10';
      ctx.fillRect(-8, -4, 4, 4); ctx.fillRect(4, -4, 4, 4);
    } else if (kind === 'scarecrow') {
      ctx.fillStyle = '#d9a441';
      ctx.beginPath(); ctx.ellipse(0, -2, 16, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-8, -14, 16, 12);
    } else {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(0, -4, 12, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(-12, -8, 24, 6);
    }
  } else if (p.kind === 'sauce') {
    ctx.fillStyle = '#c22e1f';
    ctx.fillRect(-7, -12, 14, 26);
    ctx.fillStyle = '#8a1d12';
    ctx.fillRect(-7, -16, 14, 6);
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath(); ctx.moveTo(0, -26); ctx.quadraticCurveTo(7, -14, 0, -8); ctx.quadraticCurveTo(-7, -14, 0, -26); ctx.fill();
  } else if (p.kind === 'gravy') {
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath(); ctx.ellipse(0, 2, 16, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#b07a2e';
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#9fb2c0';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.quadraticCurveTo(24, -6, 22, -12); ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- drawing: characters
function drawTilly(x, y, opts) {
  const o = opts || {};
  const duck = !!o.duck;
  const flying = !!o.flying;
  const disguise = o.disguise || null;
  const runPhase = o.runPhase || 0;
  const blink = (Math.sin(Game.time * 2.2) > 0.96);
  ctx.save();
  ctx.translate(x, y);
  if (o.ghost) ctx.globalAlpha = 0.45 + Math.sin(Game.time * 18) * 0.2;
  longShadow(0, GROUND_Y - y + 58, 26);
  const legSwing = o.still ? 0 : Math.sin(runPhase) * 10;
  // Legs.
  ctx.strokeStyle = '#e07840';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-8, 46); ctx.lineTo(-8 + legSwing, 60); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, 46); ctx.lineTo(8 - legSwing, 60); ctx.stroke();
  // Tail fan.
  const tailCols = ['#b8542a', '#d9a441', '#8a5a28', '#e07840', '#c98d4b'];
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    ctx.save();
    ctx.translate(-18, 6);
    ctx.rotate(a);
    ctx.fillStyle = tailCols[i];
    ctx.beginPath(); ctx.ellipse(-16, 0, 20, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // Body.
  ctx.fillStyle = disguise === 'scarecrow' ? '#7a9a4a' : '#8a5a28';
  ctx.beginPath(); ctx.ellipse(0, 16, 30, duck ? 20 : 30, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#a06a30';
  ctx.beginPath(); ctx.ellipse(4, 10, 20, 20, 0, 0, Math.PI * 2); ctx.fill();
  // Wing (flaps when flying).
  const wingA = flying ? -0.9 + Math.sin(Player.wingPhase) * 0.5 : 0.15;
  ctx.save();
  ctx.translate(-6, 8);
  ctx.rotate(wingA);
  ctx.fillStyle = '#6d4420';
  ctx.beginPath(); ctx.ellipse(-12, 0, 20, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // Head.
  const hy = duck ? 6 : -22;
  ctx.fillStyle = '#8a5a28';
  ctx.beginPath(); ctx.arc(20, hy, 15, 0, Math.PI * 2); ctx.fill();
  // Beak + wattle.
  ctx.fillStyle = '#e07840';
  ctx.beginPath(); ctx.moveTo(32, hy - 2); ctx.lineTo(46, hy + 3); ctx.lineTo(32, hy + 8); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c22e1f';
  ctx.beginPath(); ctx.ellipse(28, hy + 12, 4, 7, 0, 0, Math.PI * 2); ctx.fill();
  // Eye.
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(24, hy - 5, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d1030';
  ctx.beginPath(); ctx.arc(25, hy - 5, blink ? 1 : 2.5, 0, Math.PI * 2); ctx.fill();
  // Disguises.
  if (disguise === 'pumpkin') {
    ctx.fillStyle = '#e07840';
    ctx.beginPath(); ctx.ellipse(0, 8, 34, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#b8542a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, 8, 18, 30, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#3a1c10';
    ctx.beginPath(); ctx.moveTo(-14, -8); ctx.lineTo(-6, 2); ctx.lineTo(-18, 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(14, -8); ctx.lineTo(6, 2); ctx.lineTo(18, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#4a7a2e';
    ctx.fillRect(-3, -34, 7, 12);
  } else if (disguise === 'scarecrow') {
    ctx.fillStyle = '#d9a441';
    ctx.beginPath(); ctx.ellipse(20, hy - 12, 24, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(20, hy - 20, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#e8d28a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.moveTo(-26 + i * 8, 34); ctx.lineTo(-22 + i * 8, 46); ctx.stroke();
    }
    ctx.fillStyle = '#b8542a';
    ctx.fillRect(-14, 2, 26, 12);
  } else if (disguise === 'chef') {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(20, hy - 16, 14, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(8, hy - 22, 24, 8);
    ctx.fillStyle = '#e8eef2';
    ctx.beginPath(); ctx.ellipse(0, 22, 20, 18, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawFarmer(x, y, opts) {
  const o = opts || {};
  const trip = Farmer.tripT > 0;
  ctx.save();
  ctx.translate(x, y);
  if (trip) ctx.rotate(-1.2);
  longShadow(0, GROUND_Y - y + 62, 30);
  const runPhase = o.runPhase || 0;
  const legSwing = trip ? 0 : Math.sin(runPhase) * 12;
  // Legs (overalls).
  ctx.strokeStyle = '#2e4a7a';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(-6, 30); ctx.lineTo(-6 + legSwing, 58); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(8, 30); ctx.lineTo(8 - legSwing, 58); ctx.stroke();
  // Body: red shirt + overalls.
  ctx.fillStyle = '#c22e1f';
  ctx.beginPath(); ctx.ellipse(0, 8, 24, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#2e4a7a';
  ctx.fillRect(-16, 12, 32, 22);
  // Arms pumping.
  ctx.strokeStyle = '#c22e1f';
  ctx.lineWidth = 6;
  const armSwing = trip ? 0 : Math.sin(runPhase) * 10;
  ctx.beginPath(); ctx.moveTo(-18, -4); ctx.lineTo(-30, 12 + armSwing); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18, -4); ctx.lineTo(30, 12 - armSwing); ctx.stroke();
  // Head + straw hat.
  ctx.fillStyle = Farmer.anger > 0.6 ? '#d94f3d' : '#e8b88a';
  ctx.beginPath(); ctx.arc(8, -26, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9a441';
  ctx.beginPath(); ctx.ellipse(8, -34, 22, 5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(8, -40, 12, 8, 0, 0, Math.PI * 2); ctx.fill();
  // Angry brows / confused look.
  ctx.strokeStyle = '#1d1030';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  if (o.confused) { ctx.moveTo(2, -32); ctx.lineTo(10, -30); ctx.moveTo(14, -30); ctx.lineTo(20, -32); }
  else { ctx.moveTo(2, -30); ctx.lineTo(10, -33); ctx.moveTo(20, -33); ctx.lineTo(14, -30); }
  ctx.stroke();
  ctx.fillStyle = '#1d1030';
  ctx.beginPath(); ctx.arc(6, -27, 2, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(16, -27, 2, 0, Math.PI * 2); ctx.fill();
  if (trip) {
    ctx.fillStyle = '#ffd23e';
    for (let i = 0; i < 3; i++) {
      const a = Game.time * 3 + i * 2.1;
      ctx.beginPath(); ctx.arc(8 + Math.cos(a) * 22, -44 + Math.sin(a) * 8, 3, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
function drawDog(x, y, runPhase) {
  ctx.save();
  ctx.translate(x, y);
  longShadow(0, 56, 18);
  const sw = Math.sin(runPhase) * 9;
  ctx.strokeStyle = '#6d4420';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-10, 30); ctx.lineTo(-10 + sw, 54); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, 30); ctx.lineTo(10 - sw, 54); ctx.stroke();
  ctx.fillStyle = '#8a5a28';
  ctx.beginPath(); ctx.ellipse(0, 18, 26, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(26, 2, 11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6d4420';
  ctx.beginPath(); ctx.ellipse(20, -4, 5, 9, -0.4, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(32, -4, 5, 9, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d1030';
  ctx.beginPath(); ctx.arc(30, 0, 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a5a28';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-24, 8); ctx.quadraticCurveTo(-36, -6, -30, -14); ctx.stroke();
  ctx.restore();
}
function drawTractor(x, y) {
  ctx.save();
  ctx.translate(x, y);
  longShadow(0, 60, 46);
  ctx.fillStyle = '#c22e1f';
  ctx.fillRect(-52, -6, 96, 40);
  ctx.fillRect(6, -44, 44, 42);
  ctx.fillStyle = '#9fd8ff';
  ctx.fillRect(14, -38, 28, 22);
  // Farmer Bram driving, hat and all, perched above the cab.
  ctx.fillStyle = '#c0392b';
  ctx.fillRect(18, -58, 20, 16);
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(28, -66, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#e8b64c';
  ctx.beginPath(); ctx.arc(28, -72, 9, 0, Math.PI); ctx.fill();
  ctx.fillRect(17, -73, 22, 4);
  ctx.fillStyle = '#1d1030';
  ctx.beginPath(); ctx.arc(-28, 40, 22, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(34, 40, 15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a5f66';
  ctx.beginPath(); ctx.arc(-28, 40, 10, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(34, 40, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a3f46';
  ctx.fillRect(48, -52, 6, 30);
  ctx.fillStyle = 'rgba(120, 120, 120, 0.6)';
  ctx.beginPath(); ctx.arc(51, -58 - Math.sin(Game.time * 6) * 2, 7, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawSpeech(x, y, text) {
  ctx.font = 'bold 19px "Trebuchet MS", sans-serif';
  const w = ctx.measureText(text).width + 24;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.strokeStyle = '#3a2358';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 34, w, 32, 10);
  ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 8, y - 3); ctx.lineTo(x + 2, y + 12); ctx.lineTo(x + 10, y - 3); ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'; ctx.fill();
  ctx.fillStyle = '#3a2358';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y - 12);
}

// ---------------------------------------------------------------- drawing: HUD & screens
function drawHearts(x, y) {
  for (let i = 0; i < 3; i++) {
    const hx = x + i * 34;
    ctx.fillStyle = i < Game.hearts ? '#e8452e' : 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(hx, y + 8);
    ctx.bezierCurveTo(hx - 11, y - 4, hx - 2, y - 12, hx + 6, y - 2);
    ctx.bezierCurveTo(hx + 14, y - 12, hx + 23, y - 4, hx + 12, y + 8);
    ctx.closePath(); ctx.fill();
  }
}
function drawHUD() {
  ctx.save();
  ctx.fillStyle = 'rgba(29, 16, 48, 0.55)';
  ctx.beginPath(); ctx.roundRect(10, 10, 1260, 84, 12); ctx.fill();
  // Score.
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SKOR ' + Math.floor(Game.score), 26, 42);
  ctx.font = 'bold 14px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText('TERBAIK ' + Game.best, 26, 62);
  if (Game.combo >= 2) {
    ctx.fillStyle = '#ffe14d';
    ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
    ctx.fillText('KOMBO x' + Game.combo, 250, 44);
  }
  // Distance + progress to the forest gate.
  const cx = 470;
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(Math.floor(Game.distanceM) + ' / ' + GOAL_M + ' m', cx + 130, 32);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.roundRect(cx, 42, 260, 12, 6); ctx.fill();
  ctx.fillStyle = '#7ec850';
  ctx.beginPath(); ctx.roundRect(cx, 42, 260 * clamp(Game.distanceM / GOAL_M, 0, 1), 12, 6); ctx.fill();
  // Forest-gate tree at the end of the progress bar.
  ctx.fillStyle = '#2e7a2e';
  ctx.beginPath(); ctx.moveTo(cx + 272, 28); ctx.lineTo(cx + 262, 48); ctx.lineTo(cx + 282, 48); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a3a22';
  ctx.fillRect(cx + 269, 48, 6, 8);
  // Suspicion meter, on its own row under the progress bar.
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold 13px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('CURIGA', cx, 82);
  const sus = Farmer.suspicion / 100;
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath(); ctx.roundRect(cx + 64, 72, 120, 10, 5); ctx.fill();
  ctx.fillStyle = sus > 0.7 ? '#ff5c4d' : sus > 0.4 ? '#ffb13d' : '#7ec850';
  ctx.beginPath(); ctx.roundRect(cx + 64, 72, 120 * sus, 10, 5); ctx.fill();
  // Hearts, feathers, disguise, power-ups.
  drawHearts(830, 22);
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.ellipse(952, 36, 6, 11, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('x ' + Player.feathers, 966, 44);
  if (Player.disguise) {
    ctx.fillStyle = '#c9f7a5';
    ctx.font = 'bold 15px "Trebuchet MS", sans-serif';
    ctx.fillText(DISGUISE_LABEL[Player.disguise.kind] + ' ' + Math.ceil(Player.disguise.t) + 's', 1030, 34);
  }
  if (Player.shield) { ctx.fillStyle = '#9fd8ff'; ctx.font = 'bold 15px "Trebuchet MS", sans-serif'; ctx.fillText('PERISAI', 1030, 54); }
  if (Player.sauceT > 0) { ctx.fillStyle = '#ff9d5c'; ctx.font = 'bold 15px "Trebuchet MS", sans-serif'; ctx.fillText('SAUS PEDAS ' + Math.ceil(Player.sauceT) + 's', 1130, 54); }
  // Fly button.
  const flyOn = Player.feathers > 0;
  ctx.fillStyle = flyOn ? 'rgba(255, 214, 106, 0.9)' : 'rgba(255,255,255,0.2)';
  ctx.beginPath(); ctx.roundRect(W - 190, H - 84, 170, 56, 12); ctx.fill();
  ctx.fillStyle = flyOn ? '#3a2358' : 'rgba(255,255,255,0.6)';
  ctx.font = 'bold 20px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TERBANG (F)', W - 105, H - 50);
  ctx.restore();
  // FEAST RUSH banner.
  if (Game.rush.active) {
    ctx.save();
    ctx.fillStyle = 'rgba(29, 16, 48, 0.6)';
    ctx.beginPath(); ctx.roundRect(W / 2 - 190, 88, 380, 46, 12); ctx.fill();
    ctx.fillStyle = '#ffd76a';
    ctx.font = 'bold 28px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FEAST RUSH! ' + Math.ceil(Game.rush.t) + ' dtk — REBUT!', W / 2, 120);
    ctx.restore();
  }
}
function drawTitle() {
  ctx.save();
  ctx.fillStyle = 'rgba(29, 16, 48, 0.45)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = 'bold 84px "Trebuchet MS", sans-serif';
  ctx.shadowColor = '#7a2f28';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 5;
  ctx.fillText('GOBBLE DASH', W / 2, 150);
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
  ctx.fillText("Tilly's Great Disguise", W / 2, 196);
  ctx.font = '20px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#ffe9c9';
  ctx.fillText('Kalkun kabur dari Petani Bram — samarkan dirimu, terbang melewati oven, rebut pestanya!', W / 2, 232);
  // Tilly in pumpkin disguise on a hay bale.
  ctx.fillStyle = '#d9a441';
  ctx.beginPath(); ctx.ellipse(W / 2, 560, 150, 34, 0, 0, Math.PI * 2); ctx.fill();
  drawTilly(W / 2, 470, { disguise: 'pumpkin', still: true });
  // The three disguises.
  const labels = ['Labu — petani jalan santai', 'Orang-orangan — curiga turun', 'Topi koki — jalan santai juga'];
  ctx.font = 'bold 19px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#fff';
  labels.forEach((t, i) => ctx.fillText(t, W / 2, 300 + i * 28));
  ctx.font = '18px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText('Spasi / klik: lompat    ↓ : menunduk    F: terbang (bulu emas)    P: jeda    M: suara', W / 2, 420);
  if (Game.best > 0) {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px "Trebuchet MS", sans-serif';
    ctx.fillText('SKOR TERBAIK: ' + Game.best, W / 2, 620);
  }
  if (Math.sin(Game.time * 4) > -0.2) {
    ctx.fillStyle = '#ffe14d';
    ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
    ctx.fillText('TEKAN SPASI / KLIK UNTUK MULAI', W / 2, 650);
  }
  ctx.restore();
}
function drawStatsPanel(y) {
  const stats = [
    'SKOR: ' + Math.floor(Game.score) + '   (TERBAIK: ' + Game.best + ')',
    'JARAK: ' + Math.floor(Game.distanceM) + ' / ' + GOAL_M + ' m',
    'JAGUNG: ' + Game.corn + '    BULU EMAS: ' + Game.feathersGot + '    HAMPIR: ' + Game.nearMisses,
    'KOMBO TERBAIK: x' + Game.bestCombo + '    MAKANAN PESTA: ' + Game.feastGot,
  ];
  ctx.fillStyle = 'rgba(29, 16, 48, 0.7)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 330, y, 660, 150, 14); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  stats.forEach((s, i) => ctx.fillText(s, W / 2, y + 38 + i * 32));
}
function drawEscaped() {
  ctx.save();
  ctx.fillStyle = 'rgba(20, 60, 25, 0.5)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a5f7a5';
  ctx.font = 'bold 84px "Trebuchet MS", sans-serif';
  ctx.fillText('ESCAPED!', W / 2, 170);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
  ctx.fillText('Tilly sampai ke gerbang hutan — selamat dari meja Thanksgiving!', W / 2, 214);
  drawTilly(W / 2, 450, { still: true });
  drawStatsPanel(520);
  if (Math.sin(Game.time * 4) > -0.2) {
    ctx.fillStyle = '#ffe14d';
    ctx.font = 'bold 24px "Trebuchet MS", sans-serif';
    ctx.fillText('TEKAN R UNTUK MAIN LAGI', W / 2, 690);
  }
  ctx.restore();
}
function drawCaught() {
  ctx.save();
  ctx.fillStyle = 'rgba(60, 16, 16, 0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff8a7a';
  ctx.font = 'bold 84px "Trebuchet MS", sans-serif';
  ctx.fillText('CAUGHT!', W / 2, 170);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
  ctx.fillText('Petani Bram menangkap Tilly... coba lagi, kali ini pakai samaran!', W / 2, 214);
  drawFarmer(W / 2 - 130, 450, { still: true });
  drawTilly(W / 2 + 70, 450, { still: true, ghost: true });
  drawSpeech(W / 2 + 70, 400, 'gobble... :(');
  drawStatsPanel(520);
  if (Math.sin(Game.time * 4) > -0.2) {
    ctx.fillStyle = '#ffe14d';
    ctx.font = 'bold 24px "Trebuchet MS", sans-serif';
    ctx.fillText('TEKAN R UNTUK MAIN LAGI', W / 2, 690);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- render & loop
function drawFoods() {
  for (const f of foods) {
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.kind === 'corn') {
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath(); ctx.ellipse(0, 0, 10, 15, 0.3, 0, Math.PI * 2); ctx.fill();
    } else if (f.kind === 'drumstick') {
      ctx.fillStyle = '#c98d4b';
      ctx.beginPath(); ctx.ellipse(0, 0, 12, 9, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(10, 6); ctx.lineTo(18, 12); ctx.stroke();
    } else {
      ctx.fillStyle = '#d98a4a';
      ctx.beginPath(); ctx.ellipse(0, 0, 16, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b8542a';
      ctx.beginPath(); ctx.ellipse(0, -2, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawParticles() {
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, p.size, p.size * 0.6, p.sway, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const l of leaves) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.rot);
    ctx.fillStyle = l.color;
    ctx.beginPath(); ctx.ellipse(0, 0, l.size, l.size * 0.55, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  for (const p of popups) {
    ctx.globalAlpha = clamp(p.life / 1.2, 0, 1);
    ctx.fillStyle = p.color;
    ctx.font = 'bold ' + p.size + 'px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = 'rgba(29,16,48,0.8)';
    ctx.lineWidth = 4;
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}
function render() {
  ctx.save();
  if (Game.shake > 0) ctx.translate(rand(-Game.shake, Game.shake), rand(-Game.shake, Game.shake));
  drawSky();
  drawHills();
  drawLightPoles();
  drawFenceLine();
  drawGround();
  if (Game.state === 'title') {
    drawParticles();
    drawTitle();
    ctx.restore();
    return;
  }
  if (Game.state === 'escaped') {
    drawParticles();
    drawEscaped();
    ctx.restore();
    return;
  }
  if (Game.state === 'caught') {
    drawParticles();
    drawCaught();
    ctx.restore();
    return;
  }
  // Playing / paused: the farmer, the world, Tilly, the HUD.
  const farmerX = Player.x - 40 - Farmer.gapM * 16;
  if (Farmer.tractor) drawTractor(farmerX - 60, GROUND_Y - 62);
  else drawFarmer(farmerX, GROUND_Y - 62, { runPhase: Game.time * 14, confused: !!Player.disguise });
  if (Farmer.dog && !Farmer.tractor) drawDog(farmerX - 70, GROUND_Y - 56, Game.time * 18);
  if (Farmer.dog && Farmer.tractor) drawDog(farmerX + 90, GROUND_Y - 56, Game.time * 18);
  if (Farmer.bubbleT > 0) drawSpeech(farmerX + 40, GROUND_Y - 150, Farmer.bubbleText);
  for (const ob of obstacles) drawObstacle(ob);
  for (const p of pickups) if (!p.taken) drawPickup(p);
  drawFoods();
  drawTilly(Player.x, Player.y, {
    duck: Player.ducking,
    flying: Player.flying,
    disguise: Player.disguise ? Player.disguise.kind : null,
    runPhase: Game.time * 14,
    ghost: Player.invT > 0 && Math.sin(Game.time * 20) > 0,
  });
  if (Player.shield) {
    ctx.strokeStyle = 'rgba(159, 216, 255, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(Player.x, Player.y + 28, 52, 0, Math.PI * 2); ctx.stroke();
  }
  if (Player.sauceT > 0) {
    ctx.fillStyle = 'rgba(255, 122, 46, 0.25)';
    ctx.beginPath(); ctx.arc(Player.x, Player.y + 28, 60, 0, Math.PI * 2); ctx.fill();
  }
  if (Player.tauntT > 0) drawSpeech(Player.x + 60, Player.y - 90, 'gobble gobble!');
  if (Player.disguise) drawSpeech(Player.x + 40, Player.y - 110, '...');
  drawParticles();
  drawHUD();
  if (Game.state === 'paused') {
    ctx.fillStyle = 'rgba(29, 16, 48, 0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 64px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('JEDA', W / 2, H / 2);
    ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
    ctx.fillText('Tekan P untuk lanjut', W / 2, H / 2 + 44);
  }
  if (Game.flash > 0) {
    ctx.fillStyle = 'rgba(255, 60, 40, ' + (Game.flash * 0.5).toFixed(2) + ')';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

let lastT = 0;
function loop(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  if (!Shot.frozen) update(dt);
  render();
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- shot mode & debug hook
// ?shot=title|play|disguise|escaped&seed=N sets up a deterministic scene
// and freezes it after a fixed number of frames, for screenshots.
const Shot = { mode: null, frames: 0, frozen: false };
function applyShotMode() {
  const q = new URLSearchParams(location.search);
  const shot = q.get('shot');
  const seed = Number(q.get('seed') || 1);
  if (!shot) return;
  Shot.mode = shot;
  const rng = mulberry32(seed);
  const oldRandom = Math.random;
  Math.random = rng;
  if (shot === 'title') {
    Game.state = 'title';
    Player.disguise = { kind: 'pumpkin', t: 999 };
  } else if (shot === 'play') {
    startGame(seed);
    Game.distanceM = 380;
    Game.score = 1240;
    Game.corn = 6;
    Player.feathers = 2;
    Game.speed = 460;
    Farmer.gapM = 7;
    Farmer.suspicion = 55;
    obstacles = [
      { type: 'fence', x: 700, w: 46, h: 78, passed: false, near: false, phase: 0, tripRolled: false },
      { type: 'knife', x: 1020, w: 60, h: 130, passed: false, near: false, phase: 1.2, tripRolled: false },
    ];
    pickups = [
      { kind: 'corn', x: 560, y: GROUND_Y - 60, taken: false, bob: 0 },
      { kind: 'corn', x: 610, y: GROUND_Y - 120, taken: false, bob: 1 },
      { kind: 'feather', x: 880, y: GROUND_Y - 190, taken: false, bob: 2 },
    ];
    Game.spawnX = 1300;
  } else if (shot === 'disguise') {
    startGame(seed);
    Game.distanceM = 640;
    Game.score = 2310;
    Game.corn = 11;
    Player.feathers = 3;
    Player.disguise = { kind: 'scarecrow', t: 6.5 };
    Farmer.gapM = 5;
    Farmer.suspicion = 22;
    Farmer.bubbleT = 999;
    Farmer.bubbleText = '?';
    obstacles = [
      { type: 'pumpkin', x: 900, w: 52, h: 48, passed: false, near: false, phase: 0, tripRolled: false },
      { type: 'hay', x: 1150, w: 70, h: 64, passed: false, near: false, phase: 0, tripRolled: false },
    ];
    pickups = [
      { kind: 'corn', x: 620, y: GROUND_Y - 60, taken: false, bob: 0 },
      { kind: 'corn', x: 670, y: GROUND_Y - 60, taken: false, bob: 1 },
    ];
    Game.spawnX = 1400;
  } else if (shot === 'escaped') {
    startGame(seed);
    Game.distanceM = GOAL_M;
    Game.score = 6840;
    Game.corn = 24;
    Game.feathersGot = 5;
    Game.nearMisses = 7;
    Game.bestCombo = 4;
    Game.feastGot = 12;
    Game.state = 'escaped';
  } else if (shot === 'chase') {
    // Verification only (not a submitted screenshot): the late-game
    // chase with dog + tractor right behind Tilly.
    startGame(seed);
    Game.distanceM = 1350;
    Game.score = 5200;
    Game.corn = 18;
    Player.feathers = 2;
    Farmer.dog = true;
    Farmer.tractor = true;
    Farmer.gapM = 7;
    Farmer.suspicion = 72;
    obstacles = [
      { type: 'oven', x: 780, w: 90, h: 96, passed: false, minClear: undefined, phase: 0, tripRolled: false },
      { type: 'knife', x: 1080, w: 60, h: 130, passed: false, minClear: undefined, phase: 1.2, tripRolled: false },
    ];
    pickups = [
      { kind: 'corn', x: 560, y: GROUND_Y - 60, taken: false, bob: 0 },
      { kind: 'corn', x: 610, y: GROUND_Y - 60, taken: false, bob: 1 },
    ];
    Game.spawnX = 1400;
  } else if (shot === 'caught') {
    // Verification only (not a submitted screenshot): the CAUGHT screen.
    startGame(seed);
    Game.distanceM = 812;
    Game.score = 2400;
    Game.corn = 9;
    Game.feathersGot = 2;
    Game.nearMisses = 3;
    Game.bestCombo = 2;
    Game.feastGot = 4;
    Game.state = 'caught';
  }
  Math.random = oldRandom;
  // Freeze the scene right away: the shot is a still frame of a fully
  // set-up scene, so nothing may move (or Tilly would run into the fence
  // before the screenshot is taken).
  Shot.frozen = true;
}

// Debug hook for the automated play-test. The driver reads state and
// dispatches real keyboard events; it never writes game state directly
// except through these helpers.
window.TURKEY = {
  get state() { return Game.state; },
  get distance() { return Game.distanceM; },
  get score() { return Game.score; },
  get hearts() { return Game.hearts; },
  get suspicion() { return Farmer.suspicion; },
  get gap() { return Farmer.gapM; },
  get speed() { return Game.speed; },
  get feathers() { return Player.feathers; },
  get disguise() { return Player.disguise ? Player.disguise.kind : null; },
  get flying() { return Player.flying; },
  get onGround() { return Player.onGround; },
  get playerY() { return Player.y; },
  get rush() { return Game.rush.active; },
  get nearMisses() { return Game.nearMisses; },
  get combo() { return Game.combo; },
  get feastGot() { return Game.feastGot; },
  get corn() { return Game.corn; },
  get score() { return Math.floor(Game.score); },
  get spawnStats() { return { ...SpawnStats }; },
  get pickupStats() { return { ...PickupStats }; },
  get dog() { return Farmer.dog; },
  get tractor() { return Farmer.tractor; },
  get shield() { return Player.shield; },
  get sauceT() { return Player.sauceT; },
  giveDisguise(kind) {
    Player.disguise = { kind: kind || 'pumpkin', t: 8 };
    return Player.disguise.kind;
  },
  givePower(kind) {
    if (kind === 'sauce') Player.sauceT = 4;
    else if (kind === 'gravy') Player.shield = true;
    return kind;
  },
  setSuspicion(v) { Farmer.suspicion = clamp(v, 0, 100); },
  setGap(v) { Farmer.gapM = clamp(v, 0, 32); },
  get obstacles() {
    return obstacles.map((o) => ({ type: o.type, x: o.x, w: o.w, h: o.h }));
  },
  get playerX() { return Player.x; },
  start(seed) { startGame(seed); },
  setMuted(m) { AudioEngine.muted = !!m; },
};

// ---------------------------------------------------------------- boot
burstLeaves(20);
for (const l of leaves) { l.y = rand(0, H); l.x = rand(0, W); }
Game.state = 'title';
Player.disguise = { kind: 'pumpkin', t: 999 };
applyShotMode();
requestAnimationFrame(loop);
