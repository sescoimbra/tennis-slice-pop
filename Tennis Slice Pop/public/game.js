/* ============================================================
   TENNIS SLICE POP — (v1.0)
   Motor: spawns, rallies, ACE, OUT, match point, raquetada
   transiente, partículas com glow, sons, partilha por link.
   ============================================================ */

'use strict';

// ---------- Configuração ----------
const { t, tn, LocalisedError } = window.TennisSlicePopI18n;
const progress = globalThis.TennisSlicePopProgress;
const { lisbonDay } = globalThis.TennisSlicePopRanking;
const CONFIG = {
  holes: 9,
  roundTime: 60,
  challengesPerRound: 3,
  frenzyStart: 10,
  spawnMin: 620,
  spawnMinFrenzy: 320,
  spawnMax: 1250,
  spawnMaxFrenzy: 620,
  upMin: 820,
  upMax: 1450,
  upMinFrenzy: 560,
  upMaxFrenzy: 880,
  comboTimeout: 1600,
  goldChance: 0.10,
  goldChanceFrenzy: 0.22,
  bombChance: 0.13,
  bombChanceFrenzy: 0.20,
  pointsMole: 10,
  pointsGold: 50,
  pointsBomb: -30,
  goldTimeBonus: 2,
};

const RANKS = [
  { min: 0,    label: null },
  { min: 80,   label: 'Club Player' },
  { min: 180,  label: 'Baseline Boss' },
  { min: 320,  label: 'Ace Machine' },
  { min: 500,  label: 'Set Point Sniper' },
  { min: 720,  label: 'Grand Slam Legend' },
  { min: 1000, label: 'Tiebreak Titan' },
  { min: 1300, label: 'GOAT Mode' },
];

// ---------- Aleatoriedade deterministica ----------
function createSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Date.now() >>> 0;
}

// Mulberry32: uma seed uint32 produz sempre a mesma sequencia em [0, 1).
function createPrng(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), value | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

let gameRandom;
let fxRandom;

function readFeedbackPreference(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch (e) { return fallback; }
}
function saveFeedbackPreference(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (e) { /* Session preference still works. */ }
}

// ---------- Estado ----------
const State = {
  phase: 'start',
  score: 0,
  combo: 0,
  maxCombo: 0,
  hits: 0,
  goldHits: 0,
  bombHits: 0,
  mode: 'free',
  timeLeft: CONFIG.roundTime,
  soundOn: readFeedbackPreference('slice-pop-sound', true),
  musicOn: readFeedbackPreference('slice-pop-music', true),
  hapticsOn: readFeedbackPreference('slice-pop-haptics', false),
  challengeScore: null,
  challengeToken: null,
  challengeActive: false,
  seed: createSeed(),
};
let recordOwner = null;
let roundRecordOwner = null;

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const board = $('board');
const slashLayer = $('slashLayer');
const fxCanvas = $('fxLayer');
const fxCtx = fxCanvas.getContext('2d');
const scoreVal = $('scoreVal');
const timerVal = $('timerVal');
const timerBox = $('timerBox');
const comboFill = $('comboFill');
const comboMult = $('comboMult');
const comboWrap = $('comboWrap');
const comboText = $('comboText');
const feverOverlay = $('feverOverlay');
const startScreen = $('startScreen');
const endScreen = $('endScreen');
const finalScore = $('finalScore');
const rankLabel = $('rankLabel');
const maxComboStat = $('maxComboStat');
const hitsStat = $('hitsStat');
const bestStat = $('bestStat');
const bestVal = $('bestVal');
const challengeBanner = $('challengeBanner');
const challengeText = $('challengeText');
const shareBtn = $('shareBtn');
const shareStatus = $('shareStatus');
let shareAttempt = 0;
let shareTimer;
let shareLink;
let readyShareUrl;
const matchActionBtn = $('matchActionBtn');
const matchDialog = $('matchDialog');

// ---------- Áudio procedural ----------
const Sfx = {
  ctx: null,
  master: null,
  init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = State.soundOn ? 1 : 0;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; this.master = null; }
  },
  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  tone(freq, dur = 0.1, type = 'square', vol = 0.22, slideTo = null, delay = 0) {
    if (!State.soundOn || !this.ctx || document.hidden) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t); osc.stop(t + dur);
  },
  hit() { this.tone(420, .045, 'sine', .055, 260); },
  ace() { this.hit(); },
  out() { this.tone(140, .065, 'sine', .065, 95); },
  miss() { this.tone(180, .035, 'sine', .025, 120); },
  tick() { this.tone(700, .018, 'sine', .018); },
  end() { this.tone(280, .09, 'sine', .04, 180); },
};

// An original funk/house groove, decoded once and looped locally. Its bus is independent of the effects.
const Music = {
  unlocked: false,
  buffer: null,
  source: null,
  gain: null,
  loading: null,
  load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const response = await fetch('assets/court-groove.wav');
        if (!response.ok) return null;
        this.buffer = await Sfx.ctx.decodeAudioData(await response.arrayBuffer());
        return this.buffer;
      } catch (e) { return null; }
      finally { this.loading = null; }
    })();
    return this.loading;
  },
  stop() {
    if (!this.source) return;
    try { this.source.stop(); this.source.disconnect?.(); } catch (e) { /* Already stopped. */ }
    this.source = null;
  },
  sync() {
    if (!State.musicOn || !this.unlocked || document.hidden || !$('creatorIntro').hidden || State.phase === 'playing') { this.stop(); return; }
    if (this.source || !Sfx.ctx) return;
    if (!this.buffer) {
      if (!this.loading) this.load().then(buffer => { if (buffer) this.sync(); });
      return;
    }
    if (!this.gain) { this.gain = Sfx.ctx.createGain(); this.gain.gain.value = .3; this.gain.connect(Sfx.ctx.destination); }
    const source = Sfx.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true;
    source.connect(this.gain);
    source.start();
    this.source = source;
  },
};

function prepareAudio() {
  Music.unlocked = true;
  if (State.soundOn || State.musicOn) { Sfx.init(); Sfx.resume(); }
}
function toggleMusic() {
  State.musicOn = !State.musicOn;
  saveFeedbackPreference('slice-pop-music', State.musicOn);
  if (State.musicOn) prepareAudio();
  Music.sync();
  window.dispatchEvent(new CustomEvent('slice-pop:music-changed', { detail: { enabled: State.musicOn } }));
}

// ---------- Feedback de raquetada ----------
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const reducedMotion = () => Boolean(reducedMotionQuery?.matches);
const Feedback = {
  aceTimer: null,
  vibrationSupported: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  pulse(gold = false) {
    if (!State.hapticsOn || !this.vibrationSupported || document.hidden) return;
    try { navigator.vibrate(gold ? [12, 35, 16] : 8); } catch (e) { /* Optional device feedback. */ }
  },
  impact(clientX, clientY, gold) {
    const rect = slashLayer.getBoundingClientRect();
    const mark = document.createElement('div');
    mark.className = gold ? 'impact-mark impact-ace' : 'impact-mark';
    mark.style.left = `${clientX - rect.left}px`;
    mark.style.top = `${clientY - rect.top}px`;
    slashLayer.appendChild(mark);
    setTimeout(() => mark.remove(), 240);
    this.pulse(gold);
  },
  ace() {
    clearTimeout(this.aceTimer);
    const label = $('aceCelebration');
    label.classList.remove('is-visible');
    void label.offsetWidth;
    label.classList.add('is-visible');
    $('feedbackStatus').textContent = t('aceFeedback');
    this.aceTimer = setTimeout(() => {
      label.classList.remove('is-visible');
      $('feedbackStatus').textContent = '';
    }, 650);
  },
  reset() {
    clearTimeout(this.aceTimer);
    $('aceCelebration').classList.remove('is-visible');
    $('feedbackStatus').textContent = '';
    slashLayer.replaceChildren();
    if (this.vibrationSupported) {
      try { navigator.vibrate(0); } catch (e) { /* No vibration permission is requested. */ }
    }
  },
};

// Felt artwork is shared between the game board and the rules.
const BALL_ARTWORK = {
  mole: { file: 'ball-felt.png' },
  gold: { file: 'ball-ace-felt.png', label: 'ACE' },
  bomb: { file: 'ball-out-felt.png', label: 'OUT' },
};

// Raquetada (SVG inline para o slash)
const RACKET_SVG = `
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <g transform="rotate(-20 50 50)">
    <ellipse cx="50" cy="38" rx="30" ry="36" fill="none" stroke="#f6fff4" stroke-width="5"/>
    <ellipse cx="50" cy="38" rx="30" ry="36" fill="rgba(214,255,46,0.18)" stroke="rgba(214,255,46,0.9)" stroke-width="2"/>
    <!-- cordas -->
    <g stroke="rgba(246,255,244,0.5)" stroke-width="1">
      <line x1="24" y1="38" x2="76" y2="38"/>
      <line x1="26" y1="28" x2="74" y2="28"/>
      <line x1="26" y1="48" x2="74" y2="48"/>
      <line x1="50" y1="6" x2="50" y2="70"/>
      <line x1="40" y1="8" x2="40" y2="68"/>
      <line x1="60" y1="8" x2="60" y2="68"/>
    </g>
    <rect x="46" y="70" width="8" height="26" rx="3" fill="#c9a14a" stroke="#7a5a1a" stroke-width="2"/>
  </g>
</svg>`;

// Gameplay timers use active play time so a Challenge preserves the current ball sequence.
let pausedAt = null;
let pausedDuration = 0;
const roundTimeouts = new Set();
const roundNow = () => (pausedAt ?? performance.now()) - pausedDuration;

function armRoundTimeout(task) {
  task.handle = setTimeout(() => {
    roundTimeouts.delete(task);
    task.callback();
  }, Math.max(0, task.due - roundNow()));
}

function setRoundTimeout(callback, delay) {
  const task = { callback, due: roundNow() + delay };
  roundTimeouts.add(task);
  armRoundTimeout(task);
  return task;
}

function clearRoundTimeout(task) {
  if (roundTimeouts.delete(task)) clearTimeout(task.handle);
}

// ---------- Tabuleiro ----------
const MAX_MARKS_PER_HOLE = 4;
const holes = [];
function buildBoard() {
  board.innerHTML = '';
  holes.length = 0;
  for (let i = 0; i < CONFIG.holes; i++) {
    const hole = document.createElement('div');
    hole.className = 'hole';
    hole.dataset.index = i;
    const wear = document.createElement('div');
    wear.className = 'court-wear';
    wear.setAttribute('aria-hidden', 'true');
    hole.appendChild(wear);
    const clip = document.createElement('div');
    clip.className = 'mole-clip';
    hole.appendChild(clip);
    hole.addEventListener('pointerdown', (e) => onHoleTap(i, e));
    board.appendChild(hole);
    holes.push({ el: hole, clip, wear, index: i, active: false, type: null, spawnId: 0, upTimer: null });
  }
}

function ballSvg(type) {
  const { file, label } = BALL_ARTWORK[type];
  const mark = label
    ? `<text x="50" y="51" font-family="Unbounded, sans-serif" font-size="18" font-weight="900"
        fill="#fff" stroke="#000" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke"
        text-anchor="middle" dominant-baseline="central">${label}</text>`
    : '';
  return `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
    <image href="assets/${file}" width="100" height="100"/>
    ${mark}
  </svg>`;
}

function setBall(hole, type) {
  hole.clip.innerHTML = ballSvg(type);
}

function renderRuleBalls() {
  document.querySelectorAll('[data-rule-ball]').forEach(node => {
    node.innerHTML = ballSvg(node.dataset.ruleBall);
  });
}

function markCourt(hole, type) {
  const mark = document.createElement('span');
  const skid = type === 'bomb' || fxRandom() < 0.22;
  const progress = Math.min(1, (roundNow() - roundStartedAt) / (CONFIG.roundTime * 1000));
  mark.className = skid ? 'court-mark court-mark-skid' : 'court-mark';
  mark.style.left = `${40 + fxRandom() * 20}%`;
  mark.style.top = `${43 + fxRandom() * 14}%`;
  mark.style.setProperty('--wear-opacity', (0.32 + progress * 0.28 + fxRandom() * 0.08).toFixed(2));
  mark.style.transform = `translate(-50%, -50%) rotate(${Math.round(fxRandom() * 360)}deg)`;
  if (hole.wear.childElementCount >= MAX_MARKS_PER_HOLE) hole.wear.firstElementChild.remove();
  hole.wear.appendChild(mark);
}

function spawn(hole, type, visualOnly = false) {
  if (State.phase !== 'playing') return;
  hole.spawnId++;
  hole.type = type;
  hole.active = true;
  lastSpawnIndex = hole.index;
  setBall(hole, type);
  hole.el.classList.remove('hit', 'gold', 'bomb-glow');
  if (type === 'gold') hole.el.classList.add('gold');
  if (type === 'bomb') hole.el.classList.add('bomb-glow');
  hole.el.classList.add('active');

  if (visualOnly) return;
  const frenzy = State.timeLeft <= CONFIG.frenzyStart;
  const min = frenzy ? CONFIG.upMinFrenzy : CONFIG.upMin;
  const max = frenzy ? CONFIG.upMaxFrenzy : CONFIG.upMax;
  const upTime = min + gameRandom() * (max - min);
  clearRoundTimeout(hole.upTimer);
  hole.upTimer = setRoundTimeout(() => {
    if (hole.active) retire(hole, false);
  }, upTime);
}

function retire(hole, hit) {
  hole.active = false;
  hole.el.classList.remove('active', 'gold', 'bomb-glow');
  clearRoundTimeout(hole.upTimer);
  if (hit) {
    hole.el.classList.add('hit');
    // Cooldown curto para a animação de acerto limpar antes de nova bola.
    hole.cooldownUntil = roundNow() + 350;
    setRoundTimeout(() => { hole.el.classList.remove('hit'); }, 250);
  } else if (!rankedRound && hole.type === 'bomb' && State.phase === 'playing') {
    // Evitou-se corretamente a bola OUT sem a tocar: manter o rally.
    if (State.combo > 0 && roundNow() < roundDeadline) State.outsIgnored++;
    resetComboTimer();
  }
  hole.type = null;
}

// ---------- Loop de spawns ----------
let lastSpawnIndex = -1; // a última posição ocupada por um spawn
function scheduleNextSpawn() {
  if (State.phase !== 'playing') return;
  const frenzy = State.timeLeft <= CONFIG.frenzyStart;
  const min = frenzy ? CONFIG.spawnMinFrenzy : CONFIG.spawnMin;
  const max = frenzy ? CONFIG.spawnMaxFrenzy : CONFIG.spawnMax;
  const delay = min + gameRandom() * (max - min);
  setRoundTimeout(() => {
    doSpawn();
    scheduleNextSpawn();
  }, delay);
}

function doSpawn() {
  if (!syncRoundClock()) return;
  const now = roundNow();
  // Livre = sem bola ativa E sem cooldown da animação de acerto.
  const free = holes.filter(h => !h.active && (!h.cooldownUntil || h.cooldownUntil <= now) && h.index !== lastSpawnIndex);
  if (!free.length) return;
  const hole = free[Math.floor(gameRandom() * free.length)];
  const frenzy = State.timeLeft <= CONFIG.frenzyStart;
  const r = gameRandom();
  let type = 'mole';
  const bC = frenzy ? CONFIG.bombChanceFrenzy : CONFIG.bombChance;
  const gC = frenzy ? CONFIG.goldChanceFrenzy : CONFIG.goldChance;
  if (r < bC) type = 'bomb';
  else if (r < bC + gC) type = 'gold';
  spawn(hole, type);
}

// ---------- Input ----------
function onHoleTap(index, e) {
  if (State.phase !== 'playing') return;
  if (!syncRoundClock()) return;
  if (rankedRound) {
    if (rankedRound.inputs.length >= globalThis.TennisSlicePopRankedReplay.MAX_INPUTS) return;
    rankedRound.inputs.push([rankedRound.elapsed, index]);
    rankedRound.engine.tap(index, rankedRound.elapsed);
  }
  const hole = holes[index];
  if (!hole.active) {
    Sfx.miss();
    sparkAt(e.clientX, e.clientY, '#f6fff4', 6, 3, null);
    // Tocar num quadrado vazio sem bola é um erro de timing: quebra o rally.
    if (State.combo > 0) {
      State.combo = 0;
      const r = hole.el.getBoundingClientRect();
      floatText(r.left + r.width/2, r.top + r.height/2, 'RALLY BREAK!', '#ff5b5b');
      updateHUD();
      shakeScreen('soft');
    }
    if (rankedRound) syncRankedCourt();
    return;
  }
  handleHit(hole, e);
  if (rankedRound) syncRankedCourt();
}

function handleHit(hole, e) {
  const type = hole.type;
  retire(hole, true);
  markCourt(hole, type);
  const rect = hole.el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;

  if (type === 'bomb') {
    State.bombHits++;
    State.score = Math.max(0, State.score + CONFIG.pointsBomb);
    State.combo = 0;
    Sfx.out();
    sparkAt(cx, cy, '#ff3b3b', 26, 7, null);
    sparkAt(cx, cy, '#9c0e17', 14, 6, null);
    flashOut();
    shakeScreen('hard');
    floatText(cx, cy, 'OUT! -30', '#ff3b3b');
  } else {
    State.hits++;
    if (State.timeLeft <= CONFIG.frenzyStart) State.matchPointHits++;
    State.combo++;
    State.maxCombo = Math.max(State.maxCombo, State.combo);
    const mult = comboMultiplier();
    const base = type === 'gold' ? CONFIG.pointsGold : CONFIG.pointsMole;
    const gained = base * mult;
    State.score += gained;
    spawnSlash(cx, cy);
    Feedback.impact(cx, cy, type === 'gold');
    if (type === 'gold') {
      State.goldHits++;
      Sfx.ace();
      Feedback.ace();
      sparkAt(cx, cy, '#ffd23f', 28, 7, null);
      sparkAt(cx, cy, '#fff', 12, 5, null);
      addTime(CONFIG.goldTimeBonus);
      floatText(cx, cy, `+${gained}`, '#ffd23f');
    } else {
      Sfx.hit();
      sparkAt(cx, cy, 'rgba(214,255,46,0.9)', 18, 5, '#d6ff2e');
      floatText(cx, cy, `+${gained}`, '#d6ff2e');
    }
    bumpCombo();
  }
  updateHUD();
  if (!rankedRound) resetComboTimer();
}

function comboMultiplier() {
  if (State.combo < 3) return 1;
  if (State.combo < 6) return 2;
  if (State.combo < 10) return 3;
  if (State.combo < 15) return 4;
  return 5;
}

// ---------- Raquetada transiente ----------
function spawnSlash(clientX, clientY) {
  const stageRect = slashLayer.getBoundingClientRect();
  const x = clientX - stageRect.left;
  const y = clientY - stageRect.top;
  const el = document.createElement('div');
  el.className = 'slash';
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.innerHTML = RACKET_SVG;
  slashLayer.appendChild(el);
  setTimeout(() => el.remove(), 200);
}

// ---------- Combo timer ----------
let comboTimer = null;
let comboStartTime = 0;
// Há alguma bola OUT ativa no ecrã a ser (corretamente) ignorada?
function isOutBeingIgnored() {
  return holes.some(h => h.active && h.type === 'bomb');
}
function comboExpireTick() {
  if (State.phase !== 'playing') return;
  // Se houver uma OUT ativa a ser ignorada, NÃO quebrar o rally —
  // o jogador está a fazer a jogada certa. Re-verificar daqui a 300ms.
  if (isOutBeingIgnored()) {
    comboStartTime = roundNow();
    comboTimer = setRoundTimeout(comboExpireTick, 300);
    return;
  }
  State.combo = 0;
  updateHUD();
}
function resetComboTimer() {
  clearRoundTimeout(comboTimer);
  comboStartTime = roundNow();
  comboTimer = setRoundTimeout(comboExpireTick, CONFIG.comboTimeout);
}

// ---------- Partículas ----------
const particles = [];
const MAX_PARTICLES = 140;
function resizeFx() {
  const r = board.getBoundingClientRect();
  fxCtx.setTransform(1, 0, 0, 1, 0, 0);
  fxCanvas.width = Math.max(1, r.width) * devicePixelRatio;
  fxCanvas.height = Math.max(1, r.height) * devicePixelRatio;
  fxCtx.scale(devicePixelRatio, devicePixelRatio);
}
function sparkAt(clientX, clientY, color, count, size, coreColor) {
  if (reducedMotion()) return;
  const boardRect = board.getBoundingClientRect();
  const x = clientX - boardRect.left;
  const y = clientY - boardRect.top;
  for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
    const a = fxRandom() * Math.PI * 2;
    const sp = 60 + fxRandom() * 160;
    particles.push({
      x, y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: 0.5 + fxRandom() * 0.4, max: 0.9,
      color, size: size * (0.6 + fxRandom() * 0.7), core: coreColor,
    });
  }
}
const floats = [];
function floatText(clientX, clientY, text, color) {
  const boardRect = board.getBoundingClientRect();
  floats.push({ x: clientX - boardRect.left, y: clientY - boardRect.top, text, color, life: 0.9, max: 0.9 });
}

let lastFrame = performance.now();
function fxLoop(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;
  requestAnimationFrame(fxLoop);
  if (pausedAt !== null) return;
  if (rankedRound && State.phase === 'playing') syncRoundClock();
  const w = fxCanvas.width / devicePixelRatio;
  const h = fxCanvas.height / devicePixelRatio;
  fxCtx.clearRect(0, 0, w, h);

  fxCtx.globalCompositeOperation = 'lighter';
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vy += 320 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.96;
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    const a = Math.max(0, p.life / p.max);
    fxCtx.globalAlpha = a * 0.4;
    fxCtx.fillStyle = p.color;
    fxCtx.beginPath();
    fxCtx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
    fxCtx.fill();
    fxCtx.globalAlpha = a;
    fxCtx.fillStyle = p.core || p.color;
    fxCtx.beginPath();
    fxCtx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    fxCtx.fill();
  }
  fxCtx.globalCompositeOperation = 'source-over';
  fxCtx.globalAlpha = 1;

  fxCtx.textAlign = 'center';
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    if (!reducedMotion()) f.y -= 60 * dt;
    f.life -= dt;
    if (f.life <= 0) { floats.splice(i, 1); continue; }
    const a = f.life / f.max;
    fxCtx.globalAlpha = a;
    fxCtx.font = '900 22px "Unbounded", sans-serif';
    fxCtx.lineWidth = 4;
    fxCtx.strokeStyle = 'rgba(0,0,0,0.7)';
    fxCtx.strokeText(f.text, f.x, f.y);
    fxCtx.fillStyle = f.color;
    fxCtx.fillText(f.text, f.x, f.y);
  }
  fxCtx.globalAlpha = 1;
}

// ---------- Efeitos de ecrã ----------
function shakeScreen(intensity) {
  if (reducedMotion()) return;
  const app = document.body;
  app.classList.remove('shake', 'shake-hard');
  void app.offsetWidth;
  app.classList.add(intensity === 'hard' ? 'shake-hard' : 'shake');
  setTimeout(() => app.classList.remove('shake', 'shake-hard'), 450);
}
function flashOut() {
  document.body.classList.remove('flash-red');
  void document.body.offsetWidth;
  document.body.classList.add('flash-red');
  setTimeout(() => document.body.classList.remove('flash-red'), 360);
}
function bumpCombo() {
  comboMult.classList.remove('bump');
  void comboMult.offsetWidth;
  comboMult.classList.add('bump');
  setTimeout(() => comboMult.classList.remove('bump'), 200);
}

// ---------- Fever overlay ----------
function updateFever() {
  let intensity = 0;
  if (State.combo >= 3) intensity = 0.15;
  if (State.combo >= 6) intensity = 0.35;
  if (State.combo >= 10) intensity = 0.6;
  feverOverlay.style.opacity = intensity;
  const hue = State.combo >= 10 ? 'rgba(214,255,46,' : (State.combo >= 6 ? 'rgba(255,210,63,' : 'rgba(46,196,238,');
  feverOverlay.style.background = `radial-gradient(ellipse at 50% 50%, ${hue}${intensity*0.5}) 0%, transparent 70%)`;
}

// ---------- HUD ----------
function updateHUD() {
  scoreVal.textContent = State.score;
  timerVal.textContent = Math.max(0, Math.ceil(State.timeLeft));
  const mult = comboMultiplier();
  comboMult.textContent = 'x' + mult;
  comboWrap.classList.toggle('hot', State.combo >= 6);
  comboText.textContent = State.combo >= 10 ? 'MATCH POINT!' : (State.combo >= 6 ? 'RALLY!' : 'RALLY');
  const elapsed = roundNow() - comboStartTime;
  const pct = State.combo > 0 ? Math.max(0, Math.min(100, (1 - elapsed / CONFIG.comboTimeout) * 100)) : 0;
  comboFill.style.width = (State.combo > 0 ? pct : 0) + '%';
  updateFever();
}

// ---------- Timer ----------
let timerInterval = null;
let roundStartedAt = 0;
let roundDeadline = 0;
let rankedRound = null;
let missionEligible = true;
let streakEligible = true;
let challengeReplay = false;
let legacyChallenge = null;

function syncRankedCourt() {
  const { engine, elapsed } = rankedRound;
  const result = engine.result();
  State.score = result.score;
  State.hits = result.hits;
  State.combo = result.combo;
  State.maxCombo = result.max_rally;
  State.goldHits = result.gold_hits;
  State.bombHits = result.bomb_hits;
  State.outsIgnored = result.outs_ignored;
  State.matchPointHits = result.match_point_hits;
  comboStartTime = roundStartedAt + engine.comboStartedAt;
  roundDeadline = roundStartedAt + engine.deadline;
  State.timeLeft = Math.max(0, (engine.deadline - elapsed) / 1000);
  engine.cells.forEach((cell, index) => {
    const hole = holes[index];
    if (hole.type === cell.type && hole.rankedExpiry === cell.expires) return;
    if (hole.active) retire(hole, false);
    if (cell.type) spawn(hole, cell.type, true);
    hole.rankedExpiry = cell.expires;
  });
  updateHUD();
}

function syncRoundClock() {
  if (State.phase !== 'playing' || pausedAt !== null) return false;
  if (rankedRound) {
    rankedRound.elapsed = Math.floor(roundNow() - roundStartedAt);
    rankedRound.engine.advance(rankedRound.elapsed);
    syncRankedCourt();
  } else {
    State.timeLeft = Math.max(0, (roundDeadline - roundNow()) / 1000);
  }
  if (State.timeLeft === 0) { endRound(); return false; }
  return true;
}
function startTimer() {
  timerInterval = setInterval(() => {
    if (!syncRoundClock()) return;
    if (State.timeLeft <= 5 && State.timeLeft > 0) {
      Sfx.tick();
      timerBox.classList.add('warn');
    }
    updateHUD();
  }, 100);
}
function addTime(secs) {
  roundDeadline += secs * 1000;
  State.timeLeft += secs;
  timerBox.classList.remove('warn');
  timerBox.style.transform = 'scale(1.15)';
  setTimeout(() => timerBox.style.transform = '', 200);
}

// ---------- Challenge and Abandon ----------
let challengesLeft = CONFIG.challengesPerRound;

function renderMatchAction() {
  matchActionBtn.hidden = State.phase !== 'playing';
  $('matchActionLabel').textContent = challengesLeft ? 'Challenge' : 'Abandon';
  const count = $('matchActionCount');
  count.hidden = !challengesLeft;
  count.textContent = challengesLeft;
  count.dataset.remaining = String(challengesLeft);
  matchActionBtn.setAttribute('aria-label', challengesLeft
    ? t('matchChallengeCount', { count: challengesLeft })
    : t('matchAbandonTitle'));
}

function showMatchDialog(confirm = false) {
  $('matchDialogTitle').textContent = confirm ? t('matchAbandonTitle') : 'Challenge';
  $('matchDialogMessage').textContent = confirm
    ? t('matchAbandonLive')
    : t('matchPaused', { count: challengesLeft });
  $('matchResumeBtn').hidden = confirm;
  $('matchAbandonBtn').hidden = confirm;
  $('matchCancelAbandonBtn').hidden = !confirm;
  $('matchConfirmAbandonBtn').hidden = !confirm;
  if (!matchDialog.open) matchDialog.showModal();
  $(confirm ? 'matchCancelAbandonBtn' : 'matchResumeBtn').focus({ preventScroll: true });
}

function useMatchAction() {
  if (matchDialog.open || !syncRoundClock()) return;
  if (challengesLeft === 0) {
    showMatchDialog(true);
    return;
  }
  challengesLeft--;
  pausedAt = performance.now();
  clearInterval(timerInterval);
  for (const task of roundTimeouts) clearTimeout(task.handle);
  updateHUD();
  renderMatchAction();
  showMatchDialog();
}

function dismissMatchDialog() {
  if (!matchDialog.open) return;
  matchDialog.close();
  if (pausedAt !== null) {
    pausedDuration += performance.now() - pausedAt;
    pausedAt = null;
    for (const task of roundTimeouts) armRoundTimeout(task);
    startTimer();
  }
  matchActionBtn.focus({ preventScroll: true });
}

function stopRound(phase) {
  State.phase = phase;
  clearInterval(timerInterval);
  for (const task of roundTimeouts) clearRoundTimeout(task);
  pausedAt = null;
  if (matchDialog.open) matchDialog.close();
  renderMatchAction();
  Feedback.reset();
  holes.forEach(hole => {
    retire(hole, false);
    hole.el.classList.remove('hit');
  });
  timerBox.classList.remove('warn');
  feverOverlay.style.opacity = 0;
  Music.sync();
}

function abandonRound() {
  if (State.phase !== 'playing' || !matchDialog.open) return;
  if (pausedAt === null && !syncRoundClock()) return;
  stopRound('start');
  startScreen.classList.remove('hidden');
  $('playBtn').focus({ preventScroll: true });
  window.dispatchEvent(new Event('slice-pop:round-abandoned'));
}

// ---------- Round ----------
function startRound(options = {}) {
  if (State.phase === 'playing') return false;
  if (options.mode === 'daily' && !window.TennisSlicePopLobby?.canPlayDaily) return false;
  roundRecordOwner = recordOwner;
  if (options.seed !== undefined) {
    if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xFFFFFFFF) {
      throw new LocalisedError('invalidSeed');
    }
    State.seed = options.seed;
  }
  State.mode = options.mode === 'daily' ? 'daily' : 'free';
  State.day = State.mode === 'daily' && /^\d{4}-\d{2}-\d{2}$/.test(options.day) &&
    Number.isFinite(Date.parse(options.day)) ? options.day : lisbonDay();
  State.surface = window.TennisSlicePopCourt?.surface || 'clay';
  if (Number.isSafeInteger(options.challengeScore) && options.challengeScore >= 0) State.challengeScore = options.challengeScore;
  State.challengeActive = options.challenge === true && State.mode === 'free' && State.challengeScore !== null;
  missionEligible = options.missionEligible !== false;
  streakEligible = options.streakEligible !== false;
  rankedRound = options.ranked || (State.challengeActive && challengeReplay) ? {
    engine: globalThis.TennisSlicePopRankedReplay.create(State.seed), elapsed: 0, inputs: [],
  } : null;
  Music.stop();
  Feedback.reset();
  gameRandom = createPrng(State.seed);
  // Os efeitos visuais nao consomem a sequencia que determina as bolas.
  fxRandom = createPrng(State.seed ^ 0x9E3779B9);
  lastSpawnIndex = -1;
  Sfx.init(); Sfx.resume();
  State.phase = 'playing';
  State.score = 0;
  State.combo = 0;
  State.maxCombo = 0;
  State.hits = 0;
  State.goldHits = 0;
  State.bombHits = 0;
  State.outsIgnored = 0;
  State.matchPointHits = 0;
  State.timeLeft = CONFIG.roundTime;
  challengesLeft = CONFIG.challengesPerRound;
  pausedDuration = 0;
  roundStartedAt = roundNow();
  roundDeadline = roundStartedAt + CONFIG.roundTime * 1000;
  timerBox.classList.remove('warn');
  shareAttempt++;
  shareLink = null;
  readyShareUrl = null;
  shareBtn.disabled = false;
  resetShareButton();
  holes.forEach(h => {
    retire(h, false);
    h.cooldownUntil = 0;
    h.wear.replaceChildren();
  });
  particles.length = 0; floats.length = 0;
  startScreen.classList.add('hidden');
  $('courtSelectScreen').classList.add('hidden');
  endScreen.classList.add('hidden');
  renderMatchAction();
  comboStartTime = roundNow();
  updateHUD();
  startTimer();
  if (!rankedRound) scheduleNextSpawn();
  return true;
}

function endRound() {
  if (State.phase !== 'playing') return;
  const hadOpenDialog = matchDialog.open;
  const duration = Math.max(0, Math.round(Math.min(roundNow(), roundDeadline) - roundStartedAt));
  stopRound('end');
  const owner = roundRecordOwner === recordOwner ? recordOwner : null;
  const previousBest = progress.personalBest(owner);
  const run = Object.freeze({
    mode: State.mode, seed: State.seed, score: State.score, hits: State.hits,
    max_rally: State.maxCombo, gold_hits: State.goldHits, bomb_hits: State.bombHits, duration_ms: duration,
    level: rankForScore(State.score), surface: State.surface, day: State.day, previousBest,
    friendTarget: State.challengeActive ? State.challengeScore : null, abandoned: false,
    outs_ignored: State.outsIgnored, match_point_hits: State.matchPointHits,
    ...(missionEligible ? {} : { missionEligible: false }),
    ...(streakEligible ? {} : { streakEligible: false }),
    ...(rankedRound ? { rankedInputs: rankedRound.inputs } : {}),
  });
  const result = progress.complete(run, RANKS, owner);
  Sfx.end();

  finalScore.textContent = State.score;
  const opponent = $('resultOpponent');
  opponent.classList.toggle('hidden', run.friendTarget === null);
  opponent.textContent = run.friendTarget === null ? '' : t('duelOpponentScore', {
    points: new Intl.NumberFormat(window.TennisSlicePopI18n.language).format(run.friendTarget),
  });
  maxComboStat.textContent = State.maxCombo;
  hitsStat.textContent = State.hits;
  bestStat.textContent = result.personalBest ?? '–';
  refreshProgress();
  rankLabel.textContent = t('level', { name: run.level });
  const outcome = run.friendTarget === null ? 'gameOver'
    : run.score > run.friendTarget ? 'challengeWon'
    : run.score < run.friendTarget ? 'challengeLost' : 'challengeTied';
  $('endKicker').textContent = t(outcome);
  const { key, n, ...values } = result.feedback;
  $('resultFeedback').textContent = n === undefined ? t(key, values) : tn(key, n, values);
  $('resultMission').textContent = result.missionJustCompleted ? t('missionCompleted') : '';
  $('resultStreak').textContent = result.streak ? tn('progressStreak', result.streak) : '';
  endScreen.classList.remove('hidden');
  if (hadOpenDialog) $('replayBtn').focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent('slice-pop:round-ended', { detail: run }));
}

function refreshProgress() {
  const { mission, completed, streak, monthlyBest, personalBest } = progress.status(undefined, recordOwner);
  const canPlayDaily = window.TennisSlicePopLobby?.canPlayDaily;
  $('monthlyBestVal').textContent = monthlyBest ?? '–';
  bestVal.textContent = personalBest ?? '–';
  $('lobbyMissionTitle').textContent = t(canPlayDaily && completed ? 'missionDone' : 'missionToday');
  $('lobbyMission').textContent = t(mission);
  $('lobbyMissionAction').textContent = t(canPlayDaily
    ? (completed ? 'playAgain' : 'playMission') : 'missionGuestAction');
  $('lobbyMissionBtn').classList.toggle('mission-card-completed', Boolean(canPlayDaily && completed));
  $('lobbyStreak').textContent = streak ? tn('progressStreak', streak) : '';
}

function rankForScore(s) {
  const r = [...RANKS].reverse().find(x => s >= x.min) || RANKS[0];
  return r.label || t('rookie');
}

// ---------- Partilha / desafio ----------
async function buildShareUrl(onProgress) {
  if (navigator.onLine === false) throw new LocalisedError('modeNeedsConnection');
  const url = new URL(location.pathname, location.href);
  if (window.TennisSlicePopLobby?.createResultChallenge) {
    const id = await window.TennisSlicePopLobby.createResultChallenge(onProgress);
    url.searchParams.set('challenge', id);
    return url.toString();
  }
  onProgress('duelCreatingLink');
  const invite = await window.TennisSlicePopRankingAdapter?.matchChallenge?.({
    action: rankedRound ? 'create_replay' : 'create', points: State.score, ball_seed: State.seed,
  });
  if (!invite?.token) throw new Error('Challenge unavailable');
  url.searchParams.set('challenge', invite.token);
  return url.toString();
}
async function shareChallenge() {
  if (State.phase !== 'end' || shareBtn.disabled) return;
  shareBtn.disabled = true;
  const attempt = ++shareAttempt;
  try { await copyChallenge(attempt); }
  finally { if (attempt === shareAttempt) shareBtn.disabled = false; }
}

async function copyChallenge(attempt) {
  resetShareButton();
  if (readyShareUrl) {
    // A cached link can be copied immediately within the new tap.
    finishShareCopy(attempt, await copyShareUrl(readyShareUrl));
    return;
  }
  const pending = shareLink ??= buildShareUrl(key => {
    if (attempt === shareAttempt) setShareStatus(key);
  });
  let written;
  if (typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
    // Keep the clipboard write inside the tap, even if the server responds later.
    const text = pending.then(url => new Blob([url], { type: 'text/plain' }));
    text.catch(() => {}); // The Clipboard API can decline before reading the value.
    try {
      written = navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]).then(() => true, () => false);
    } catch (_) { /* Use writeText or the selection fallback when needed. */ }
  }
  let url;
  try { url = await pending; }
  catch (error) {
    if (shareLink === pending) shareLink = null;
    if (attempt === shareAttempt) {
      setShareStatus(error.key || 'matchInviteUnavailable');
      $('shareVerifiedPlay').classList.toggle('hidden', error.key !== 'duelNoSource');
    }
    return;
  }
  if (attempt !== shareAttempt) return;
  readyShareUrl = url;
  const copied = written ? await written : false;
  if (attempt !== shareAttempt) return;
  finishShareCopy(attempt, copied || await copyShareUrl(url));
}

async function copyShareUrl(url) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch (_) { /* The browser may still support direct copy from a selection. */ }
  }
  return copyFromSelection(url);
}

function finishShareCopy(attempt, copied) {
  if (attempt !== shareAttempt) return;
  setShareLabel(copied ? 'copied' : 'friendsCopy');
  setShareStatus(copied ? 'linkCopied' : 'copyChallengeRetry', copied);
  if (copied) shareTimer = setTimeout(resetShareButton, 2400);
}

function setShareStatus(key, screenReaderOnly = false) {
  shareStatus.textContent = t(key);
  shareStatus.classList.toggle('sr-only', screenReaderOnly);
  shareStatus.classList.remove('hidden');
}

function copyFromSelection(url) {
  if (typeof document.execCommand !== 'function') return false;
  const focus = document.activeElement;
  const field = document.createElement('textarea');
  field.value = url;
  field.readOnly = true;
  field.tabIndex = -1;
  field.className = 'sr-only';
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand('copy');
  } catch (_) {
    return false;
  } finally {
    field.remove();
    focus?.focus({ preventScroll: true });
  }
}

function setShareLabel(key) {
  shareBtn.dataset.i18n = key;
  shareBtn.textContent = t(key);
}
function resetShareButton() {
  clearTimeout(shareTimer);
  setShareLabel('duelCopyResult');
  shareStatus.textContent = '';
  shareStatus.classList.add('hidden');
  $('shareVerifiedPlay').classList.add('hidden');
}

function showMatchInviteStatus(key) {
  const status = $('matchInviteStatus');
  status.dataset.i18n = key;
  status.textContent = t(key);
  status.classList.remove('hidden');
}

function returnFromUsedChallenge() {
  $('matchInviteStatus').classList.add('hidden');
  window.dispatchEvent(new Event('slice-pop:challenge-unavailable'));
  const dialog = $('usedMatchInviteDialog');
  if (!dialog.open) dialog.showModal();
}

async function readChallenge() {
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed');
  if (seed !== null && /^\d+$/.test(seed)) {
    const n = Number(seed);
    if (Number.isInteger(n) && n >= 0 && n <= 0xFFFFFFFF) {
      State.seed = n;
    }
  }
  const token = params.get('challenge');
  if (token === null) return;
  if (window.TennisSlicePopFriendsConfig?.FRIENDS_ENABLED && window.TennisSlicePopRankingAdapter?.rankedPlayAvailable &&
      window.TennisSlicePopChallenges?.isId(token)) return;
  if (window.TennisSlicePopFriendsConfig?.FRIENDS_ENABLED && /^\d+$/.test(token) &&
      Number.isSafeInteger(Number(token)) && seed !== null && /^\d+$/.test(seed) && Number(seed) <= 0xFFFFFFFF) {
    legacyChallenge = { score: Number(token), seed: Number(seed) };
    $('challengeScore').textContent = String(legacyChallenge.score);
    $('challengeUnverified').classList.remove('hidden');
    challengeBanner.classList.remove('hidden');
    return;
  }
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) {
    returnFromUsedChallenge();
    return;
  }
  try {
    const invite = await window.TennisSlicePopRankingAdapter.matchChallenge({ action: 'preview', token_id: token });
    if (!invite) { returnFromUsedChallenge(); return; }
    State.challengeToken = token;
    State.challengeScore = invite.score;
    challengeBanner.classList.remove('hidden');
    challengeText.textContent = t('friendChallenge');
    $('challengeScore').textContent = String(invite.score);
  } catch (_) { showMatchInviteStatus('matchInviteUnavailable'); }
}

async function claimChallenge() {
  if (!legacyChallenge && !State.challengeToken) return null;
  if (navigator.onLine === false) { showMatchInviteStatus('modeNeedsConnection'); return null; }
  if (legacyChallenge) {
    const { score, seed } = legacyChallenge;
    legacyChallenge = null;
    State.challengeScore = score;
    challengeReplay = false;
    challengeBanner.classList.add('hidden');
    return seed;
  }
  try {
    const invite = await window.TennisSlicePopRankingAdapter.matchChallenge({
      action: 'claim', token_id: State.challengeToken,
    });
    State.challengeToken = null;
    challengeBanner.classList.add('hidden');
    if (!invite) { returnFromUsedChallenge(); return null; }
    $('matchInviteStatus').classList.add('hidden');
    State.challengeScore = invite.score;
    challengeReplay = invite.replay_rules === true;
    return invite.seed;
  } catch (_) {
    showMatchInviteStatus('matchInviteUnavailable');
    return null;
  }
}

// ---------- Som toggle ----------
function toggleSound() {
  State.soundOn = !State.soundOn;
  if (Sfx.master) Sfx.master.gain.setTargetAtTime(State.soundOn ? 1 : 0, Sfx.ctx.currentTime, 0.005);
  saveFeedbackPreference('slice-pop-sound', State.soundOn);
  if (State.soundOn) { Sfx.init(); Sfx.resume(); Sfx.hit(); }
  window.dispatchEvent(new CustomEvent('slice-pop:audio-changed', { detail: { enabled: State.soundOn } }));
}
function toggleHaptics() {
  if (!Feedback.vibrationSupported) return;
  State.hapticsOn = !State.hapticsOn;
  if (State.hapticsOn) {
    try {
      if (!navigator.vibrate(8)) {
        State.hapticsOn = false;
        Feedback.vibrationSupported = false;
      }
    } catch (e) {
      State.hapticsOn = false;
      Feedback.vibrationSupported = false;
    }
  } else {
    try { navigator.vibrate(0); } catch (e) { /* Optional feedback. */ }
  }
  saveFeedbackPreference('slice-pop-haptics', State.hapticsOn);
  window.dispatchEvent(new CustomEvent('slice-pop:haptics-changed', { detail: { enabled: State.hapticsOn && Feedback.vibrationSupported } }));
}

// ---------- Eventos ----------
function bindEvents() {
  $('usedMatchInviteDialog').addEventListener('close', () => {
    if (State.phase !== 'playing') window.TennisSlicePopCourt?.showCourtSelection();
  });
  $('playBtn').addEventListener('click', () => {
    if (window.TennisSlicePopLobby) window.TennisSlicePopLobby.play();
    else startRound({ seed: createSeed() });
  });
  $('challengeBanner').addEventListener('click', () => {
    if (window.TennisSlicePopLobby) window.TennisSlicePopLobby.challenge();
  });
  $('replayBtn').addEventListener('click', () => {
    if (window.TennisSlicePopLobby) window.TennisSlicePopLobby.replay();
    else startRound({ seed: createSeed() });
  });
  shareBtn.addEventListener('click', shareChallenge);
  $('shareVerifiedPlay').addEventListener('click', () => window.TennisSlicePopLobby?.playVerified());
  matchActionBtn.addEventListener('click', useMatchAction);
  $('matchResumeBtn').addEventListener('click', dismissMatchDialog);
  $('matchAbandonBtn').addEventListener('click', abandonRound);
  $('matchCancelAbandonBtn').addEventListener('click', dismissMatchDialog);
  $('matchConfirmAbandonBtn').addEventListener('click', abandonRound);
  matchDialog.addEventListener('cancel', event => { event.preventDefault(); dismissMatchDialog(); });
  function returnFromRules() {
    $('rulesScreen').classList.add('hidden');
    $('rulesBtn').focus({ preventScroll: true });
  }
  $('rulesBtn').addEventListener('click', () => {
    $('rulesScreen').classList.remove('hidden');
    $('rulesCloseBtn').focus({ preventScroll: true });
  });
  $('rulesCloseBtn').addEventListener('click', returnFromRules);
  $('rulesScreen').addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); returnFromRules(); }
    if (event.key === 'Tab') { event.preventDefault(); $('rulesCloseBtn').focus(); }
  });

  document.addEventListener('touchmove', (e) => {
    if (State.phase === 'playing' && e.target.closest('.stage')) e.preventDefault();
  }, { passive: false });
  window.addEventListener('resize', () => { resizeFx(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) Feedback.reset();
    else refreshProgress();
    if (Sfx.master) Sfx.master.gain.setTargetAtTime(State.soundOn && !document.hidden ? 1 : 0, Sfx.ctx.currentTime, .02);
    Music.sync();
  });
  const unlockAudio = event => {
    if (!event.isTrusted) return;
    if (event.target?.closest?.('#rankingDialog')) return;
    if (event.type === 'keydown' && !['Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    prepareAudio();
    Music.sync();
  };
  document.addEventListener('pointerdown', unlockAudio, { capture: true });
  document.addEventListener('keydown', unlockAudio, { capture: true });
  document.addEventListener('click', unlockAudio, { capture: true });
  window.addEventListener('slice-pop:intro-finished', () => Music.sync());
  window.addEventListener('slice-pop:language-changed', refreshProgress);
}

// ---------- Init ----------
function init() {
  buildBoard();
  renderRuleBalls();
  bindEvents();
  resizeFx();
  requestAnimationFrame(fxLoop);
  readChallenge();
  refreshProgress();
  updateHUD();
}

window.TennisSlicePopGame = Object.freeze({
  start: startRound,
  toggleSound,
  toggleHaptics,
  toggleMusic,
  get musicOn() { return State.musicOn; },
  get soundOn() { return State.soundOn; },
  get hapticsOn() { return State.hapticsOn && Feedback.vibrationSupported; },
  get hapticsSupported() { return Feedback.vibrationSupported; },
  prepareAudio,
  refreshProgress,
  setRecordOwner(owner) {
    if (recordOwner !== owner) {
      bestStat.textContent = '–';
      if (State.phase === 'playing') roundRecordOwner = null;
    }
    recordOwner = owner;
    refreshProgress();
  },
  syncMusic() { Music.sync(); },
  enterCourt() {
    prepareAudio(); Music.sync();
  },
  createSeed,
  claimChallenge,
  get challenge() {
    return legacyChallenge !== null || State.challengeToken !== null;
  },
  get phase() { return State.phase; },
  get seed() { return State.seed; },
});
init();
