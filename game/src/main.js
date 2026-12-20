// Aurora Rescue — Fjord Seaplane. An original offline flight game.
// Three rescue sorties over a snowy aurora fjord: thread the aurora rings,
// drop supply crates to waiting boats, then land on the floating runway.
// Keyboard + mouse, canvas 2D pseudo-3D chase/cockpit views, WebAudio sound.

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
let viewScale = 1, viewOX = 0, viewOY = 0;
function resize() {
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  viewScale = Math.min(cv.width / W, cv.height / H);
  viewOX = (cv.width - W * viewScale) / 2; viewOY = (cv.height - H * viewScale) / 2;
}
addEventListener('resize', resize); resize();

// ---------- deterministic scenery ----------
let seed = 20261220;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const stars = Array.from({ length: 170 }, () => ({ x: rnd() * W, y: rnd() * 330, r: rnd() * 1.7 + .4, p: rnd() * 6.28 }));
const houses = Array.from({ length: 46 }, (_, i) => ({ t: i / 46, h: 14 + rnd() * 30, w: 12 + rnd() * 16, lit: rnd() }));
const pines = Array.from({ length: 90 }, () => ({ side: rnd() < .5 ? -1 : 1, z: rnd() * 4000, o: .55 + rnd() * .8, s: .7 + rnd() * .9 }));
const snow = Array.from({ length: 130 }, () => ({ x: rnd() * W, y: rnd() * H, s: .6 + rnd() * 1.8, v: 18 + rnd() * 42 }));

// ---------- game state ----------
const S = {
  mode: 'title', // title | play | pause | help | win | loss
  view: 'chase', time: 0, sortie: 1, score: 0, best: +(localStorage.getItem('aurora-rescue-best') || 0),
  x: 0, alt: 420, speed: 86, throttle: .62, bank: 0, pitch: 0, heading: 42,
  fuel: 100, hull: 100, dist: 0, rings: 0, drops: 0, crates: 4, msg: '', msgT: 0,
  shake: 0, flash: 0, landed: false, stall: false, mouseX: null, mouseY: null,
  objects: [], particles: [], crateFall: null, reason: '',
};
function buildSortie(n) {
  S.sortie = n; S.dist = 0; S.x = 0; S.alt = n === 3 ? 300 : 430; S.speed = n === 3 ? 64 : 88;
  S.throttle = n === 3 ? .42 : .62; S.fuel = Math.max(S.fuel, 62); S.crates = 4; S.crateFall = null;
  S.objects = [];
  if (n === 1) for (let i = 0; i < 5; i++)
    S.objects.push({ kind: 'ring', z: 700 + i * 620, x: [-.35, .3, -.15, .42, 0][i], alt: [430, 520, 360, 480, 420][i], done: false });
  if (n === 2) {
    S.objects.push({ kind: 'ring', z: 650, x: -.3, alt: 460, done: false });
    S.objects.push({ kind: 'boat', z: 1500, x: .28, done: false });
    S.objects.push({ kind: 'ring', z: 2250, x: .35, alt: 500, done: false });
    S.objects.push({ kind: 'boat', z: 3100, x: -.32, done: false });
  }
  if (n === 3) S.objects.push({ kind: 'runway', z: 2600, x: 0, done: false });
  S.msg = ['', 'SORTIE 1 — THREAD 5 AURORA RINGS', 'SORTIE 2 — DROP CRATES TO 2 BOATS  [SPACE]', 'SORTIE 3 — LAND ON THE FLOATING RUNWAY'][n];
  S.msgT = 4.2;
}
function reset() {
  S.score = 0; S.rings = 0; S.drops = 0; S.fuel = 100; S.hull = 100; S.landed = false; S.reason = '';
  buildSortie(1);
}
function say(t) { statusEl.textContent = t; }
function banner(t, dur = 2.6) { S.msg = t; S.msgT = dur; say(t); }
function endGame(win, reason) {
  S.mode = win ? 'win' : 'loss'; S.reason = reason;
  if (win) { S.score += Math.round(S.fuel * 4 + S.hull * 6); }
  if (S.score > S.best) { S.best = S.score; localStorage.setItem('aurora-rescue-best', S.best); }
  say((win ? 'Rescue complete. ' : 'Flight ended. ') + reason + ' Score ' + S.score);
  tone(win ? 880 : 140, .5, 'sine', .12); if (win) setTimeout(() => tone(1174, .6, 'sine', .1), 180);
}

// ---------- audio (original, synthesized) ----------
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC) { AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(f).connect(engineGain).connect(AC.destination); engineOsc.start();
  } catch (e) { AC = null; }
}
function tone(fr, dur, type = 'sine', vol = .08) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = fr;
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(.0001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}

// ---------- input ----------
const keys = {};
addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) e.preventDefault();
  audio();
  if (e.key === 'Enter' && (S.mode === 'title' || S.mode === 'win' || S.mode === 'loss')) { reset(); S.mode = 'play'; }
  else if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && (S.mode === 'play' || S.mode === 'pause')) S.mode = S.mode === 'play' ? 'pause' : 'play';
  else if ((e.key === 'h' || e.key === 'H')) S.mode = S.mode === 'help' ? 'play' : 'help';
  else if ((e.key === 'c' || e.key === 'C') && S.mode === 'play') { S.view = S.view === 'chase' ? 'cockpit' : 'chase'; banner(S.view === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW', 1.2); }
  else if ((e.key === 'r' || e.key === 'R') && S.mode !== 'title') { reset(); S.mode = 'play'; }
  else if (e.key === ' ' && S.mode === 'play') dropCrate();
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
cv.addEventListener('pointermove', e => {
  S.mouseX = (e.clientX * devicePixelRatio - viewOX) / viewScale;
  S.mouseY = (e.clientY * devicePixelRatio - viewOY) / viewScale;
});
cv.addEventListener('pointerdown', () => {
  audio();
  if (S.mode === 'title' || S.mode === 'win' || S.mode === 'loss') { reset(); S.mode = 'play'; }
  else if (S.mode === 'play') dropCrate();
});
function dropCrate() {
  if (S.crateFall || S.crates <= 0) { if (S.crates <= 0) banner('NO CRATES LEFT', 1.4); return; }
  S.crates--; S.crateFall = { x: S.x, alt: S.alt, z: S.dist + 60, vy: 0 };
  tone(320, .18, 'triangle', .07);
}

// ---------- simulation ----------
function burst(x, y, color, n = 26) {
  for (let i = 0; i < n; i++) S.particles.push({ x, y, vx: (rnd() - .5) * 260, vy: (rnd() - .5) * 260, life: .8 + rnd() * .5, color });
}
function update(dt) {
  S.time += dt;
  for (const f of snow) { f.y += f.v * dt; f.x += Math.sin(S.time + f.y * .01) * 14 * dt; if (f.y > H) { f.y = -4; f.x = rnd() * W; } }
  S.particles = S.particles.filter(p => (p.life -= dt) > 0);
  for (const p of S.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 130 * dt; }
  if (S.msgT > 0) S.msgT -= dt;
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.2);
  if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 2);
  if (engineGain) {
    const on = S.mode === 'play';
    engineGain.gain.value += ((on ? .018 + S.throttle * .03 : 0) - engineGain.gain.value) * .08;
    engineOsc.frequency.value = 52 + S.throttle * 74 + Math.sin(S.time * 31) * 2;
  }
  if (S.mode !== 'play') return;

  // steering: keys, or mouse position relative to centre
  let steer = (keys['arrowright'] || keys['d'] ? 1 : 0) - (keys['arrowleft'] || keys['a'] ? 1 : 0);
  let climb = (keys['arrowup'] ? 1 : 0) - (keys['arrowdown'] ? 1 : 0);
  if (S.mouseX !== null && !steer && !climb) {
    steer = Math.max(-1, Math.min(1, (S.mouseX - W / 2) / 330));
    climb = Math.max(-1, Math.min(1, (H * .46 - S.mouseY) / 240));
    if (Math.abs(steer) < .07) steer = 0;
    if (Math.abs(climb) < .07) climb = 0;
  }
  if (keys['w'] || keys['shift']) S.throttle = Math.min(1, S.throttle + dt * .55);
  if (keys['s'] || keys['control']) S.throttle = Math.max(0, S.throttle - dt * .55);
  S.bank += (steer * .62 - S.bank) * Math.min(1, dt * 5);
  S.pitch += (climb * .3 - S.pitch) * Math.min(1, dt * 4);
  S.x = Math.max(-1.15, Math.min(1.15, S.x + Math.sin(S.bank) * dt * 1.05));
  S.heading = (42 + S.x * 26 + S.bank * 18 + 360) % 360;
  const targetSpeed = 34 + S.throttle * 96 - climb * 9;
  S.speed += (targetSpeed - S.speed) * Math.min(1, dt * .8);
  S.stall = S.speed < 44;
  S.alt += (climb * 105 - (S.stall ? 120 : 0)) * dt;
  S.alt = Math.min(980, S.alt);
  S.dist += S.speed * dt * 2.15;
  S.fuel = Math.max(0, S.fuel - dt * (0.55 + S.throttle * 0.85));
  if (S.stall && Math.random() < dt * 2) banner('STALL — NOSE DOWN / MORE THROTTLE [W]', 1.1);

  // terrain / water contact
  if (S.alt < 26) {
    const rw = S.objects.find(o => o.kind === 'runway');
    const onRunway = rw && Math.abs(S.dist - rw.z) < 520 && Math.abs(S.x) < .3;
    if (onRunway && S.speed < 72) {
      S.landed = true; burst(W / 2, H * .78, '#bfe8ff', 40);
      endGame(true, 'Touchdown on the floating runway. Every boat supplied, every ring flown.');
      return;
    }
    S.hull -= dt * 26; S.shake = .8; S.alt = 26;
    if (S.hull <= 0) { endGame(false, onRunway ? 'Too fast — the floats broke up on landing.' : 'You ditched in the fjord.'); return; }
  }
  if (Math.abs(S.x) > .98 && S.alt < 330) {
    S.hull -= dt * 9; S.shake = Math.max(S.shake, .35);
    if (S.hull <= 0) { endGame(false, 'You clipped the snowy fjord wall.'); return; }
  }
  if (S.fuel <= 0 && S.alt < 60) { endGame(false, 'Out of fuel over the cold fjord.'); return; }

  // objectives
  for (const o of S.objects) {
    if (o.done) continue;
    if (o.kind === 'ring' && S.dist >= o.z) {
      o.done = true;
      const err = Math.hypot((S.x - o.x) * 300, S.alt - o.alt);
      if (err < 118) {
        const pts = err < 45 ? 300 : 180; S.score += pts; S.rings++;
        banner((err < 45 ? 'PERFECT RING +' : 'RING +') + pts, 1.6); tone(1046, .35, 'sine', .1);
        burst(W / 2 + (o.x - S.x) * 300, H * .42, '#7dffce', 34);
      } else { banner('RING MISSED', 1.4); tone(196, .3, 'triangle', .08); }
    }
    if (o.kind === 'boat' && S.dist > o.z + 420 && !o.done) { o.done = true; o.missed = true; banner('BOAT LEFT WAITING…', 1.8); }
    if (o.kind === 'runway' && S.dist > o.z + 900) { endGame(false, 'You overshot the floating runway into the dark.'); return; }
  }
  if (S.crateFall) {
    const c = S.crateFall; c.vy += 260 * dt; c.alt -= c.vy * dt; c.z += S.speed * dt * 1.4;
    if (c.alt <= 8) {
      const boat = S.objects.find(o => o.kind === 'boat' && !o.done && Math.abs(c.z - o.z) < 260 && Math.abs(c.x - o.x) < .34);
      if (boat) {
        boat.done = true; S.drops++; S.score += 450;
        banner('SUPPLIES DELIVERED +450', 2); tone(784, .4, 'sine', .11); setTimeout(() => tone(1046, .45, 'sine', .1), 140);
        burst(W / 2 + (boat.x - S.x) * 320, H * .74, '#ffd166', 36);
      } else { banner('CRATE SPLASHED WIDE', 1.6); tone(160, .3, 'triangle', .08); }
      S.crateFall = null;
    }
  }
  // sortie completion
  const allDone = S.objects.length && S.objects.every(o => o.done);
  if (allDone && S.sortie < 3) {
    S.score += 500; banner('SORTIE COMPLETE +500', 2.4); tone(659, .4, 'sine', .1);
    buildSortie(S.sortie + 1);
  } else if (S.sortie === 2 && S.crates === 0 && !S.crateFall && S.objects.some(o => o.kind === 'boat' && !o.done && S.dist > o.z + 420)) {
    endGame(false, 'Out of crates with a boat still waiting.');
  }
}

// ---------- drawing helpers ----------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x, y, w, h, a = .62) {
  rr(x, y, w, h, 12); ctx.fillStyle = `rgba(4,18,34,${a})`; ctx.fill();
  ctx.strokeStyle = 'rgba(125,255,206,.45)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function text(t, x, y, size, color = '#eaf6ff', align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`; ctx.textAlign = align;
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillText(t, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(t, x, y);
}
const proj = (o) => { // world object -> screen
  const dz = Math.max(30, o.z - S.dist), f = 620 / dz;
  return { x: W / 2 + (o.x - S.x * .82) * 430 * f, y: H * .60 - ((o.alt ?? 0) - S.alt * .55) * f, s: f, dz };
};

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#050d2b'); g.addColorStop(.38, '#12315e'); g.addColorStop(.58, '#7a4a72');
  g.addColorStop(.70, '#e8835a'); g.addColorStop(.78, '#f7b267'); g.addColorStop(1, '#123a5e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  for (const st of stars) {
    ctx.globalAlpha = .35 + .6 * Math.abs(Math.sin(S.time * 1.4 + st.p));
    ctx.fillStyle = '#dff2ff'; ctx.beginPath(); ctx.arc(st.x - S.x * 14, st.y, st.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // moon + halo
  const mg = ctx.createRadialGradient(1085, 92, 6, 1085, 92, 95);
  mg.addColorStop(0, 'rgba(240,248,255,.95)'); mg.addColorStop(.22, 'rgba(200,225,255,.5)'); mg.addColorStop(1, 'rgba(200,225,255,0)');
  ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(1085, 92, 95, 0, 7); ctx.fill();
  ctx.fillStyle = '#f4f9ff'; ctx.beginPath(); ctx.arc(1085, 92, 27, 0, 7); ctx.fill();
  ctx.fillStyle = '#d7e6f5'; ctx.beginPath(); ctx.arc(1075, 84, 6, 0, 7); ctx.arc(1094, 101, 4.5, 0, 7); ctx.fill();
  // aurora ribbons
  for (let band = 0; band < 3; band++) {
    ctx.beginPath();
    for (let x = -40; x <= W + 40; x += 32) {
      const y = 104 + band * 44 + Math.sin(x * .0042 + S.time * .55 + band * 1.7) * 34 + Math.sin(x * .011 - S.time * .3) * 12;
      x === -40 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    for (let x = W + 40; x >= -40; x -= 32) {
      const y = 196 + band * 46 + Math.sin(x * .0042 + S.time * .55 + band * 1.7) * 40;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    const ag = ctx.createLinearGradient(0, 30 + band * 40, 0, 230 + band * 40);
    const cols = [['rgba(64,255,170,.52)', 'rgba(64,255,170,0)'], ['rgba(90,220,255,.40)', 'rgba(90,220,255,0)'], ['rgba(190,120,255,.32)', 'rgba(190,120,255,0)']][band];
    ag.addColorStop(0, cols[0]); ag.addColorStop(1, cols[1]); ctx.fillStyle = ag; ctx.fill();
  }
}
function ridge(baseY, amp, color, snowColor, par, phase) {
  ctx.beginPath(); ctx.moveTo(-60, H);
  const peaks = [];
  for (let x = -60; x <= W + 60; x += 92) {
    const y = baseY - (Math.sin(x * .006 + phase) * .5 + .5) * amp - Math.sin(x * .017 + phase * 2) * amp * .22;
    peaks.push([x - S.x * par, y]); ctx.lineTo(x - S.x * par, y);
  }
  ctx.lineTo(W + 60, H); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = snowColor;
  for (const [x, y] of peaks) {
    ctx.beginPath(); ctx.moveTo(x - 34, y + 34); ctx.lineTo(x, y - 2); ctx.lineTo(x + 34, y + 34);
    ctx.lineTo(x + 12, y + 22); ctx.lineTo(x, y + 30); ctx.lineTo(x - 14, y + 20); ctx.closePath(); ctx.fill();
  }
}
function drawWorld() {
  drawSky();
  const hg = ctx.createRadialGradient(W/2, 505, 20, W/2, 505, 560);
  hg.addColorStop(0,'rgba(255,170,90,.55)'); hg.addColorStop(1,'rgba(255,170,90,0)');
  ctx.fillStyle = hg; ctx.fillRect(0, 180, W, 360);
  ridge(468, 205, '#2c4a78', 'rgba(235,245,255,.92)', 18, 1.3);
  ridge(520, 150, '#1d3a63', 'rgba(220,238,255,.85)', 34, 4.1);
  // fjord water
  const wg = ctx.createLinearGradient(0, 500, 0, H);
  wg.addColorStop(0, '#e8956a'); wg.addColorStop(.18, '#5d6f9e'); wg.addColorStop(.45, '#173f68'); wg.addColorStop(1, '#081f3d');
  ctx.fillStyle = wg;
  ctx.beginPath(); ctx.moveTo(150 - S.x * 40, 512); ctx.lineTo(W - 150 - S.x * 40, 512);
  ctx.lineTo(W + 80, H); ctx.lineTo(-80, H); ctx.closePath(); ctx.fill();
  // sun glitter path + shimmer
  ctx.save(); ctx.globalAlpha = .26;
  for (let i = 0; i < 30; i++) {
    const y = 522 + i * 6.6, wdt = 26 + i * 5.5, off = Math.sin(i * 7.3 + S.time * 2.4) * (8 + i * .8);
    ctx.fillStyle = i % 3 ? '#ffd9a0' : '#8fe8ff';
    ctx.fillRect(W / 2 - wdt / 2 + off - S.x * 30, y, wdt, 2.2);
  }
  ctx.restore();
  // near snowy banks
  for (const side of [-1, 1]) {
    ctx.beginPath();
    const inner = side < 0 ? 150 - S.x * 40 : W - 150 - S.x * 40;
    ctx.moveTo(side < 0 ? -80 : W + 80, 470); ctx.lineTo(inner, 512);
    ctx.lineTo(side < 0 ? -80 : W + 80, H); ctx.closePath();
    const bg = ctx.createLinearGradient(0, 460, 0, H);
    bg.addColorStop(0, '#cfe4f7'); bg.addColorStop(.4, '#7fa3c9'); bg.addColorStop(1, '#33567f');
    ctx.fillStyle = bg; ctx.fill();
  }
  // pines rushing past
  for (const p of pines) {
    const dz = ((p.z - S.dist) % 4000 + 4000) % 4000 + 60, f = 620 / dz;
    const x = W / 2 + (p.side * p.o - S.x * .8) * 560 * f, y = H * .60 + 150 * f, s = 46 * f * p.s;
    if (s < 3 || x < -60 || x > W + 60) continue;
    ctx.fillStyle = '#123b33';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(x - s * (.42 - i * .1), y - s * i * .34);
      ctx.lineTo(x, y - s * (.62 + i * .34)); ctx.lineTo(x + s * (.42 - i * .1), y - s * i * .34); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(240,248,255,.85)';
    ctx.beginPath(); ctx.moveTo(x - s * .13, y - s * 1.18); ctx.lineTo(x, y - s * 1.3); ctx.lineTo(x + s * .13, y - s * 1.18); ctx.closePath(); ctx.fill();
  }
  drawHarbor(); drawLighthouse(); drawObjects();
}
function drawHarbor() {
  const bx = 1002 - S.x * 46, by = 540;
  ctx.fillStyle = 'rgba(255,190,110,.20)'; ctx.beginPath(); ctx.ellipse(bx + 60, by + 66, 150, 20, 0, 0, 7); ctx.fill();
  houses.forEach((h, i) => {
    const x = bx + (h.t - .5) * 300, y = by + Math.sin(h.t * 9) * 7 - (i % 3) * 9;
    ctx.fillStyle = ['#7a3b3b', '#8a5a34', '#4c5f7d', '#6d4a63'][i % 4];
    ctx.fillRect(x, y - h.h, h.w, h.h);
    ctx.fillStyle = '#eef6ff'; ctx.beginPath();
    ctx.moveTo(x - 3, y - h.h); ctx.lineTo(x + h.w / 2, y - h.h - 11); ctx.lineTo(x + h.w + 3, y - h.h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = h.lit > .25 ? '#ffd166' : '#2b3d55';
    ctx.fillRect(x + 3, y - h.h + 7, 5, 6); ctx.fillRect(x + h.w - 8, y - h.h + 7, 5, 6);
    ctx.fillStyle = 'rgba(255,209,102,.35)'; ctx.fillRect(x + 3, by + 34 + (i % 5) * 5, 4, 9);
  });
  text('NORDHAVN', bx + 2, by + 30, 15, '#ffe2ae', 'center', 800);
}
function drawLighthouse() {
  const x = 212 - S.x * 52, y = 548;
  const beamA = Math.sin(S.time * .7) * .5 - .25;
  ctx.save(); ctx.translate(x, y - 118); ctx.rotate(beamA);
  const bg = ctx.createLinearGradient(0, 0, 430, 0);
  bg.addColorStop(0, 'rgba(255,240,180,.55)'); bg.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = bg; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(430, -34); ctx.lineTo(430, 34); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#33465f'; ctx.beginPath(); ctx.ellipse(x, y + 8, 58, 16, 0, 0, 7); ctx.fill();
  for (let i = 0; i < 5; i++) { ctx.fillStyle = i % 2 ? '#e8f2fb' : '#d94f4f'; ctx.fillRect(x - 15 + i * 1.6, y - 24 - i * 19, 30 - i * 3.2, 19); }
  ctx.fillStyle = '#1b2c42'; ctx.fillRect(x - 13, y - 132, 26, 15);
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(x, y - 124, 7.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#d94f4f'; ctx.beginPath(); ctx.moveTo(x - 16, y - 132); ctx.lineTo(x, y - 150); ctx.lineTo(x + 16, y - 132); ctx.closePath(); ctx.fill();
}
function drawObjects() {
  const sorted = [...S.objects].sort((a, b) => b.z - a.z);
  for (const o of sorted) {
    if (o.z - S.dist < -80 || o.z - S.dist > 3400) continue;
    if (o.kind === 'ring') drawRing(o);
    else if (o.kind === 'boat') drawBoat(o);
    else if (o.kind === 'runway') drawRunway(o);
  }
  if (S.crateFall) {
    const p = proj({ z: S.crateFall.z, x: S.crateFall.x, alt: S.crateFall.alt });
    ctx.fillStyle = '#c98a3d'; ctx.fillRect(p.x - 11, p.y - 11, 22, 22);
    ctx.strokeStyle = '#7a4d1c'; ctx.lineWidth = 3; ctx.strokeRect(p.x - 11, p.y - 11, 22, 22);
    ctx.beginPath(); ctx.moveTo(p.x - 11, p.y); ctx.lineTo(p.x + 11, p.y); ctx.stroke();
    ctx.fillStyle = '#ff8c42'; ctx.beginPath(); ctx.arc(p.x, p.y - 30, 17, Math.PI, 0); ctx.fill();
  }
}
function drawRing(o) {
  const p = proj(o), r = 128 * p.s;
  if (r < 6) return;
  const pulse = 1 + Math.sin(S.time * 4) * .025;
  ctx.save(); ctx.translate(p.x, p.y); ctx.scale(pulse, pulse);
  ctx.shadowColor = o.done ? '#5a7' : '#39ffb0'; ctx.shadowBlur = 26;
  ctx.lineWidth = Math.max(3, 13 * p.s);
  ctx.strokeStyle = o.done ? 'rgba(120,200,160,.4)' : '#39ffb0';
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(1.5, 4 * p.s);
  ctx.beginPath(); ctx.arc(0, 0, r, -2.4, -.7); ctx.stroke();
  ctx.shadowBlur = 0;
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * 6.283 + S.time * .8;
    ctx.fillStyle = i % 2 ? '#ffd166' : '#eafff5';
    ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(2, 6 * p.s), 0, 7); ctx.fill();
  }
  ctx.restore();
  if (!o.done && p.dz < 2400 && p.y - r - 14 > 215) text(Math.round(p.dz / 10) + 'm', p.x, p.y - r - 14, Math.max(13, 20 * p.s), '#a9ffd9', 'center', 800);
}
function drawBoat(o) {
  const p = proj({ ...o, alt: 0 }), s = p.s;
  if (s < .03) return;
  ctx.save(); ctx.translate(p.x, H * .60 + 118 * s); ctx.scale(s, s);
  ctx.fillStyle = 'rgba(255,190,110,.28)'; ctx.beginPath(); ctx.ellipse(0, 34, 120, 15, 0, 0, 7); ctx.fill();
  ctx.fillStyle = o.done ? '#2e7d5b' : '#8a3b34';
  ctx.beginPath(); ctx.moveTo(-105, 0); ctx.lineTo(105, 0); ctx.lineTo(72, 34); ctx.lineTo(-72, 34); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f2e7d5'; ctx.fillRect(-42, -38, 74, 38);
  ctx.fillStyle = '#33465f'; ctx.fillRect(-42, -48, 74, 11);
  ctx.fillStyle = '#ffd166'; ctx.fillRect(-32, -29, 13, 13); ctx.fillRect(-8, -29, 13, 13); ctx.fillRect(16, -29, 13, 13);
  ctx.strokeStyle = '#dfeaf5'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(52, 0); ctx.lineTo(52, -88); ctx.stroke();
  ctx.fillStyle = o.done ? '#39ffb0' : '#ff5964';
  ctx.beginPath(); ctx.moveTo(52, -88); ctx.lineTo(96, -76); ctx.lineTo(52, -63); ctx.closePath(); ctx.fill();
  ctx.restore();
  if (!o.done) {
    const bob = Math.sin(S.time * 3) * 5;
    text('▼ DROP HERE', p.x, H * .60 + 118 * s - 118 * s + bob, Math.max(14, 24 * s), '#ffd166', 'center', 900);
  }
}
function drawRunway(o) {
  const near = proj({ z: o.z + 420, x: 0, alt: 0 }), far = proj({ z: o.z - 420, x: 0, alt: 0 });
  const nw = 250 * near.s, fw = 250 * far.s, ny = H * .60 + 132 * near.s, fy = H * .60 + 132 * far.s;
  ctx.fillStyle = '#22344c';
  ctx.beginPath(); ctx.moveTo(far.x - fw, fy); ctx.lineTo(far.x + fw, fy); ctx.lineTo(near.x + nw, ny); ctx.lineTo(near.x - nw, ny); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#eaf6ff'; ctx.lineWidth = 3; ctx.stroke();
  for (let i = 0; i < 9; i++) {
    const t = i / 8, x = far.x + (near.x - far.x) * t, y = fy + (ny - fy) * t, w = 9 + t * 30;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - w / 2, y - 3, w, 5 + t * 7);
  }
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, y = fy + (ny - fy) * t, wdt = fw + (nw - fw) * t, cx = far.x + (near.x - far.x) * t;
    for (const sd of [-1, 1]) {
      ctx.fillStyle = (i + Math.floor(S.time * 3)) % 2 ? '#39ffb0' : '#ffe9a8';
      ctx.shadowColor = '#39ffb0'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(cx + sd * wdt, y, 3 + t * 6, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
    }
  }
  if (o.z - S.dist < 1700) text('FLOATING RUNWAY — SLOW + CENTRED', far.x, fy - 18, 19, '#a9ffd9', 'center', 900);
}

// ---------- the seaplane (chase view, big in frame) ----------
function drawPlane(cx, cy, s, bank, pitch) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(bank * .55); ctx.scale(s, s * (1 - pitch * .12));
  // spray / wake glow under floats
  ctx.fillStyle = 'rgba(160,220,255,.20)'; ctx.beginPath(); ctx.ellipse(0, 96, 215, 26, 0, 0, 7); ctx.fill();
  // tail
  ctx.fillStyle = '#c73e4e';
  ctx.beginPath(); ctx.moveTo(-16, -38); ctx.lineTo(0, -118); ctx.lineTo(20, -118); ctx.lineTo(16, -38); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f7fb'; ctx.fillRect(-2, -118, 7, 44);
  ctx.fillStyle = '#8e2f3c';
  ctx.beginPath(); ctx.moveTo(-118, -34); ctx.lineTo(118, -34); ctx.lineTo(96, -14); ctx.lineTo(-96, -14); ctx.closePath(); ctx.fill();
  // main wing (high wing, slight dihedral)
  const wg = ctx.createLinearGradient(-330, 0, 330, 0);
  wg.addColorStop(0, '#a83242'); wg.addColorStop(.5, '#e8546a'); wg.addColorStop(1, '#a83242');
  ctx.fillStyle = wg;
  ctx.beginPath(); ctx.moveTo(-338, -66); ctx.lineTo(-70, -88); ctx.lineTo(70, -88); ctx.lineTo(338, -66);
  ctx.lineTo(322, -38); ctx.lineTo(70, -58); ctx.lineTo(-70, -58); ctx.lineTo(-322, -38); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-338, -68, 54, 9); ctx.fillRect(284, -68, 54, 9);
  ctx.fillStyle = '#ffd166'; ctx.fillRect(-196, -76, 90, 8); ctx.fillRect(106, -76, 90, 8);
  // wing struts
  ctx.strokeStyle = '#5d6b7d'; ctx.lineWidth = 7;
  for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * 38, 22); ctx.lineTo(sd * 168, -52); ctx.stroke(); }
  // fuselage
  const fg = ctx.createLinearGradient(-62, 0, 62, 0);
  fg.addColorStop(0, '#b9c9da'); fg.addColorStop(.32, '#ffffff'); fg.addColorStop(.62, '#e8f0f8'); fg.addColorStop(1, '#93a9bf');
  ctx.fillStyle = fg;
  ctx.beginPath(); ctx.moveTo(-58, 62); ctx.quadraticCurveTo(-66, -30, -34, -72);
  ctx.quadraticCurveTo(0, -92, 34, -72); ctx.quadraticCurveTo(66, -30, 58, 62);
  ctx.quadraticCurveTo(30, 86, 0, 86); ctx.quadraticCurveTo(-30, 86, -58, 62); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d94f4f'; ctx.fillRect(-59, 30, 118, 17);
  ctx.fillStyle = '#ffd166'; ctx.fillRect(-59, 47, 118, 6);
  // cockpit glass with lit instruments inside
  const cg = ctx.createLinearGradient(0, -78, 0, -6);
  cg.addColorStop(0, '#bfe9ff'); cg.addColorStop(.55, '#2e6ea8'); cg.addColorStop(1, '#10283f');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.moveTo(-40, -12); ctx.quadraticCurveTo(-42, -62, 0, -76);
  ctx.quadraticCurveTo(42, -62, 40, -12); ctx.quadraticCurveTo(0, 2, -40, -12); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#31465e'; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -74); ctx.lineTo(0, -6); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = ['#39ffb0', '#ffd166', '#7dd7ff'][i % 3];
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(-24 + (i % 3) * 24, -26 + Math.floor(i / 3) * 13, 4.2, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  }
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.beginPath(); ctx.ellipse(-17, -52, 13, 22, .5, 0, 7); ctx.fill();
  // side windows + door + rescue cross
  ctx.fillStyle = '#1d3d5c';
  rr(-56, -6, 17, 24, 6); ctx.fill(); rr(39, -6, 17, 24, 6); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 68, 14, 0, 7); ctx.fill();
  ctx.fillStyle = '#d94f4f'; ctx.fillRect(-3.5, 58, 7, 20); ctx.fillRect(-10, 64.5, 20, 7);
  text('RESCUE', 0, 24, 15, '#27435f', 'center', 900);
  // pontoons
  for (const sd of [-1, 1]) {
    ctx.strokeStyle = '#5d6b7d'; ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(sd * 34, 58); ctx.lineTo(sd * 86, 92); ctx.moveTo(sd * 52, 30); ctx.lineTo(sd * 86, 92); ctx.stroke();
    const pg = ctx.createLinearGradient(sd * 86 - 30, 0, sd * 86 + 30, 0);
    pg.addColorStop(0, '#8e2f3c'); pg.addColorStop(.5, '#e8546a'); pg.addColorStop(1, '#8e2f3c');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.ellipse(sd * 88, 104, 30, 17, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(sd * 88, 97, 26, 7, 0, 0, 7); ctx.fill();
  }
  // prop blur at nose (seen over the top) + nav lights
  ctx.save(); ctx.globalAlpha = .30; ctx.fillStyle = '#eaf6ff';
  ctx.beginPath(); ctx.ellipse(0, -84, 128, 13, Math.sin(S.time * 40) * .05, 0, 7); ctx.fill(); ctx.restore();
  const blink = Math.sin(S.time * 6) > 0;
  ctx.fillStyle = '#ff3b30'; ctx.shadowColor = '#ff3b30'; ctx.shadowBlur = blink ? 18 : 4;
  ctx.beginPath(); ctx.arc(-332, -54, 7, 0, 7); ctx.fill();
  ctx.fillStyle = '#30ff88'; ctx.shadowColor = '#30ff88';
  ctx.beginPath(); ctx.arc(332, -54, 7, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  ctx.restore();
}
function drawCockpit() {
  // nose + prop
  ctx.fillStyle = '#d94f4f';
  ctx.beginPath(); ctx.moveTo(W / 2 - 130, H); ctx.quadraticCurveTo(W / 2, H * .58, W / 2 + 130, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(W / 2 - 8, H * .66, 16, 150);
  ctx.save(); ctx.globalAlpha = .22; ctx.fillStyle = '#eaf6ff';
  ctx.beginPath(); ctx.ellipse(W / 2, H * .64, 300, 26, Math.sin(S.time * 40) * .04, 0, 7); ctx.fill(); ctx.restore();
  // dashboard
  ctx.fillStyle = '#0b1a2c';
  ctx.beginPath(); ctx.moveTo(90, H); ctx.lineTo(150, H - 205); ctx.quadraticCurveTo(W / 2, H - 258, W - 150, H - 205);
  ctx.lineTo(W - 90, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(125,255,206,.5)'; ctx.lineWidth = 2; ctx.stroke();
  const gauges = [['ALT', Math.round(S.alt), 'ft'], ['SPD', Math.round(S.speed), 'kt'], ['HDG', String(Math.round(S.heading)).padStart(3, '0') + '°', ''], ['FUEL', Math.round(S.fuel) + '%', ''], ['HULL', Math.round(S.hull) + '%', '']];
  gauges.forEach((g, i) => {
    const x = 300 + i * 172, y = H - 112;
    ctx.fillStyle = '#071426'; ctx.beginPath(); ctx.arc(x, y, 64, 0, 7); ctx.fill();
    ctx.strokeStyle = '#39ffb0'; ctx.lineWidth = 3; ctx.stroke();
    for (let t = 0; t < 12; t++) {
      const a = t / 12 * 6.283;
      ctx.strokeStyle = '#7dd7ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 52, y + Math.sin(a) * 52); ctx.lineTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60); ctx.stroke();
    }
    text(g[0], x, y - 22, 16, '#7dffce', 'center', 900);
    text(String(g[1]), x, y + 14, 34, '#ffffff', 'center', 900);
    if (g[2]) text(g[2], x, y + 38, 15, '#9fc6e8', 'center', 700);
  });
  ctx.fillStyle = '#d94f4f';
  ctx.beginPath(); ctx.moveTo(W / 2 - 92, H - 168); ctx.quadraticCurveTo(W / 2, H - 292, W / 2 + 92, H - 168); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.fillRect(W / 2 - 7, H - 262, 14, 86);
  ctx.save(); ctx.globalAlpha = .20; ctx.fillStyle = '#eaf6ff';
  ctx.beginPath(); ctx.ellipse(W / 2, H - 268, 235, 20, Math.sin(S.time * 40) * .04, 0, 7); ctx.fill(); ctx.restore();
  // windshield frame
  ctx.strokeStyle = '#0b1a2c'; ctx.lineWidth = 26;
  ctx.beginPath(); ctx.moveTo(60, H); ctx.lineTo(210, 60); ctx.moveTo(W - 60, H); ctx.lineTo(W - 210, 60);
  ctx.moveTo(210, 60); ctx.quadraticCurveTo(W / 2, -6, W - 210, 60); ctx.stroke();
}

// ---------- HUD ----------
function drawHUD() {
  // top strip: ALT SPD HDG big
  panel(318, 14, 644, 76);
  const items = [['ALTITUDE', Math.round(S.alt) + ' ft'], ['AIRSPEED', Math.round(S.speed) + ' kt'], ['HEADING', String(Math.round(S.heading)).padStart(3, '0') + '°']];
  items.forEach((it, i) => {
    const x = 430 + i * 212;
    text(it[0], x, 40, 16, '#7dffce', 'center', 900);
    text(it[1], x, 76, 38, '#ffffff', 'center', 900);
  });
  // compass tape
  panel(468, 98, 344, 34, .5);
  for (let d = -40; d <= 40; d += 10) {
    const h = ((Math.round(S.heading / 10) * 10 + d) % 360 + 360) % 360;
    const x = W / 2 + d * 4;
    text(h === 0 ? 'N' : h === 90 ? 'E' : h === 180 ? 'S' : h === 270 ? 'W' : String(h / 10), x, 122, 16, d === 0 ? '#ffd166' : '#cfe8ff', 'center', 800);
  }
  ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(W / 2 - 7, 98); ctx.lineTo(W / 2 + 7, 98); ctx.lineTo(W / 2, 108); ctx.closePath(); ctx.fill();
  // left: score + bars
  panel(16, 14, 282, 196);
  text('SCORE ' + S.score, 34, 50, 30, '#ffd166', 'left', 900);
  text('BEST ' + S.best + '   RINGS ' + S.rings + '   DROPS ' + S.drops, 34, 78, 16, '#cfe8ff', 'left', 800);
  const bars = [['FUEL', S.fuel, '#39ffb0'], ['HULL', S.hull, '#ff8c42'], ['THROTTLE', S.throttle * 100, '#7dd7ff']];
  bars.forEach((b, i) => {
    const y = 96 + i * 36;
    text(b[0], 34, y + 15, 15, '#9fc6e8', 'left', 900);
    rr(122, y, 158, 16, 8); ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fill();
    rr(122, y, Math.max(8, 158 * Math.min(1, b[1] / 100)), 16, 8); ctx.fillStyle = b[1] < 24 ? '#ff5964' : b[2]; ctx.fill();
  });
  if (S.stall && S.mode === 'play') text('⚠ STALL', 34, 202, 20, '#ff5964', 'left', 900);
  // right: mission card
  panel(982, 14, 282, 196);
  text('RESCUE MISSION', 1000, 46, 17, '#7dffce', 'left', 900);
  const lines = [
    ['1  Aurora rings ×5', S.sortie > 1 || (S.sortie === 1 && S.objects.every(o => o.done))],
    ['2  Supply drops ×2', S.sortie > 2],
    ['3  Floating-runway landing', S.landed],
  ];
  lines.forEach((l, i) => {
    const active = S.sortie === i + 1;
    if (active) { rr(996, 58 + i * 36, 254, 32, 8); ctx.fillStyle = 'rgba(57,255,176,.16)'; ctx.fill(); }
    text((l[1] ? '✓ ' : active ? '▶ ' : '· ') + l[0], 1006, 81 + i * 36, 18, l[1] ? '#39ffb0' : active ? '#ffffff' : '#8fb4d4', 'left', 800);
  });
  const next = S.objects.find(o => !o.done);
  text(next ? 'NEXT ' + next.kind.toUpperCase() + '  ' + Math.max(0, Math.round((next.z - S.dist) / 10)) + 'm' : 'SORTIE CLEAR', 1006, 196, 17, '#ffd166', 'left', 900);
  // artificial horizon mini + controls hint (chase view; cockpit has its own dash)
  if (S.view === 'cockpit') { if (S.msgT > 0 && S.mode === 'play') { ctx.font = '900 30px system-ui, sans-serif'; const wdt = ctx.measureText(S.msg).width + 52; panel(W / 2 - wdt / 2, 146, wdt, 50, .72); text(S.msg, W / 2, 181, 30, '#ffffff', 'center', 900); } return; }
  panel(16, 596, 282, 108);
  ctx.save(); ctx.beginPath(); ctx.arc(72, 650, 40, 0, 7); ctx.clip();
  ctx.translate(72, 650); ctx.rotate(-S.bank * .7);
  ctx.fillStyle = '#2e6ea8'; ctx.fillRect(-46, -46 + S.pitch * 40, 92, 46);
  ctx.fillStyle = '#8a5a34'; ctx.fillRect(-46, S.pitch * 40, 92, 46);
  ctx.restore();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(44, 650); ctx.lineTo(62, 650); ctx.lineTo(72, 642); ctx.lineTo(82, 650); ctx.lineTo(100, 650); ctx.stroke();
  text('←→↑↓ / MOUSE  steer', 128, 630, 16, '#eaf6ff', 'left', 800);
  text('W/S throttle · SPACE drop', 128, 654, 16, '#eaf6ff', 'left', 800);
  text('C cockpit · P pause · H help', 128, 678, 16, '#9fc6e8', 'left', 800);
  // minimap fjord
  panel(982, 596, 282, 108);
  text('FJORD CHART', 1000, 622, 15, '#7dffce', 'left', 900);
  ctx.strokeStyle = '#2e6ea8'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(1030, 688); ctx.quadraticCurveTo(1100, 636, 1150, 652); ctx.quadraticCurveTo(1200, 668, 1240, 626); ctx.stroke();
  ctx.lineCap = 'butt';
  for (const o of S.objects) {
    if (o.done) continue;
    const t = Math.min(1, Math.max(0, (o.z - S.dist) / 3400));
    ctx.fillStyle = o.kind === 'ring' ? '#39ffb0' : o.kind === 'boat' ? '#ffd166' : '#ffffff';
    ctx.beginPath(); ctx.arc(1030 + t * 205, 688 - t * 58 + Math.sin(t * 9) * 9, 6, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#ff5964'; ctx.beginPath(); ctx.arc(1030 + S.x * 12, 688, 7, 0, 7); ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
  // centre message
  if (S.msgT > 0 && S.mode === 'play') {
    ctx.font = '900 30px system-ui, sans-serif';
    const wdt = ctx.measureText(S.msg).width + 52;
    panel(W / 2 - wdt / 2, 146, wdt, 50, .72);
    text(S.msg, W / 2, 181, 30, '#ffffff', 'center', 900);
  }
  // target arrow
  const nx = S.objects.find(o => !o.done);
  if (nx && S.mode === 'play') {
    const dx = nx.x - S.x;
    if (Math.abs(dx) > .22) text(dx > 0 ? '▶▶' : '◀◀', W / 2 + Math.sign(dx) * 190, 250, 34, '#ffd166', 'center', 900);
  }
}
function overlay(title, lines, accent = '#7dffce') {
  ctx.fillStyle = 'rgba(3,10,24,.58)'; ctx.fillRect(0, 0, W, H);
  panel(290, 128, 700, 452, .88);
  text(title, W / 2, 218, 58, accent, 'center', 900);
  lines.forEach((l, i) => text(l, W / 2, 282 + i * 40, l.startsWith('—') ? 17 : 23, l.startsWith('—') ? '#9fc6e8' : '#eaf6ff', 'center', l.startsWith('—') ? 700 : 800));
}
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(viewScale, 0, 0, viewScale, viewOX, viewOY);
  if (S.shake > 0) ctx.translate((rnd() - .5) * S.shake * 22, (rnd() - .5) * S.shake * 22);
  drawWorld();
  for (const p of S.particles) {
    ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, 4.5, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (S.view === 'cockpit' && S.mode !== 'title') drawCockpit();
  else drawPlane(W / 2 + S.x * 120, 468 - (S.alt - 420) * .16 + Math.sin(S.time * 2.1) * 5, 1.06, S.bank, S.pitch);
  // falling snow foreground
  ctx.fillStyle = 'rgba(240,248,255,.8)';
  for (const f of snow) { ctx.beginPath(); ctx.arc(f.x, f.y, f.s, 0, 7); ctx.fill(); }
  if (S.flash > 0) { ctx.fillStyle = `rgba(255,90,90,${S.flash * .25})`; ctx.fillRect(0, 0, W, H); }
  drawHUD();
  if (S.mode === 'title') overlay('AURORA RESCUE', [
    'Fjord Seaplane — Nordhavn, first dark of winter',
    'Thread 5 aurora rings · drop supplies to 2 boats',
    'then land slow and centred on the floating runway',
    '— ← → ↑ ↓ or mouse steer · W/S throttle · SPACE drop crate',
    '— C cockpit view · P pause · H help · watch fuel, hull & stall',
    '▶  CLICK OR PRESS ENTER TO FLY',
  ]);
  else if (S.mode === 'pause') overlay('PAUSED', ['The aurora waits for no one… well, just this once.', '▶  P / ESC to resume · R to restart'], '#ffd166');
  else if (S.mode === 'help') overlay('HOW TO FLY', [
    'Steer with arrow keys / A,D or the mouse. W/S = throttle.',
    'Fly through the centre of each glowing ring for bonus points.',
    'Press SPACE above a boat to drop a supply crate (4 carried).',
    'Land: centred, under 72 kt, descend gently onto the runway.',
    '— Slow flight stalls. Fjord walls and cold water hurt the hull.',
    '— H to close · C cockpit · P pause · R restart',
  ]);
  else if (S.mode === 'win') overlay('RESCUE COMPLETE ★', [
    S.reason, 'SCORE ' + S.score + '   ·   BEST ' + S.best,
    'Rings ' + S.rings + ' · Drops ' + S.drops + ' · Fuel ' + Math.round(S.fuel) + '% · Hull ' + Math.round(S.hull) + '%',
    '▶  ENTER / CLICK to fly again',
  ], '#ffd166');
  else if (S.mode === 'loss') overlay('FLIGHT ENDED', [
    S.reason, 'SCORE ' + S.score + '   ·   BEST ' + S.best,
    'Rings ' + S.rings + ' · Drops ' + S.drops + ' · Sortie ' + S.sortie + ' of 3',
    '▶  ENTER / CLICK to try again',
  ], '#ff8c94');
}

// ---------- screenshot / autotest hooks (real gameplay states) ----------
const q = new URLSearchParams(location.search);
function stage(shot) {
  reset(); S.mode = 'play'; S.time = 7.3;
  if (shot === 'cover') { // sortie 1: ring ahead, runway lights far, harbor + lighthouse in frame
    S.dist = 40; S.x = -.16; S.alt = 522; S.speed = 94; S.heading = 42; S.score = 480; S.rings = 2;
    S.objects.push({ kind: 'runway', z: 3350, x: 0, done: false });
    S.msg = 'SORTIE 1 — THREAD THE AURORA RINGS'; S.msgT = 9;
  } else if (shot === 'drop') {
    buildSortie(2); S.dist = 600; S.x = -.48; S.alt = 390; S.speed = 82; S.score = 1750; S.rings = 6; S.drops = 0;
    S.objects[0].done = true; S.crateFall = { x: .18, alt: 230, z: 1050, vy: 90 };
    S.msg = 'SORTIE 2 — DROP CRATES TO THE BOATS'; S.msgT = 9;
  } else if (shot === 'landing') {
    buildSortie(3); S.dist = 1180; S.x = .04; S.alt = 268; S.speed = 58; S.throttle = .3;
    S.score = 2900; S.rings = 7; S.drops = 2; S.msg = 'FINAL — FLOATING RUNWAY AHEAD'; S.msgT = 9;
  } else if (shot === 'cockpit') {
    S.view = 'cockpit'; S.dist = 300; S.x = .1; S.alt = 455; S.speed = 96; S.score = 480; S.rings = 2;
    S.msg = 'COCKPIT — INSTRUMENTS LIT'; S.msgT = 9;
  } else if (shot === 'title') { S.mode = 'title'; S.dist = 250; }
  draw();
}
if (q.get('shot')) stage(q.get('shot'));
else { reset(); S.mode = 'title'; S.dist = 250; }

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  if (!q.get('shot')) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (q.get('autotest')) {
  const results = [];
  const check = (name, ok) => results.push(name + ':' + (ok ? 'ok' : 'FAIL'));
  reset(); S.mode = 'play';
  check('start', S.mode === 'play' && S.sortie === 1 && S.objects.length === 5);
  const d0 = S.dist; update(.5); check('moves', S.dist > d0);
  keys['arrowright'] = true; for (let i = 0; i < 30; i++) update(1 / 30); keys['arrowright'] = false;
  check('steer', S.x > .15);
  S.x = S.objects[0].x; S.alt = S.objects[0].alt; S.dist = S.objects[0].z - 5; update(.2);
  check('ring', S.rings === 1 && S.score > 0);
  buildSortie(2); S.dist = 1200; S.x = .28; S.alt = 300; dropCrate();
  for (let i = 0; i < 240 && S.crateFall; i++) update(1 / 30);
  check('drop', S.drops === 1);
  S.mode = 'pause'; const pd = S.dist; update(.5); check('pause', S.dist === pd); S.mode = 'play';
  buildSortie(3); S.dist = 2600; S.x = 0; S.alt = 30; S.speed = 55; S.throttle = .25;
  for (let i = 0; i < 90 && S.mode === 'play'; i++) { keys['arrowdown'] = true; update(1 / 30); }
  keys['arrowdown'] = false;
  check('win', S.mode === 'win');
  reset(); S.mode = 'play'; S.hull = 1; S.alt = 20; S.speed = 120; update(.5);
  check('loss', S.mode === 'loss');
  stage('cover'); check('cover-state', S.mode === 'play');
  window.__test = results.join(' ');
  document.title = 'AUTOTEST ' + window.__test;
  statusEl.textContent = 'AUTOTEST ' + window.__test;
}
window.__game = S;
