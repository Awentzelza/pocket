// ---------- Field Notes: Sawtooth — game ----------
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d');
const SWID = 240, SHEI = 160;
const scene = mkCanvas(SWID, SHEI), sctx = scene.getContext('2d');
ctx.imageSmoothingEnabled = false; sctx.imageSmoothingEnabled = false;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ================= save state ================= */
const SAVE_KEY = 'fieldnotes.v1';
const fresh = () => ({
  v: 1, region: 'foothills', x: 0, y: 0, dir: 2, offsetMin: 0, lens: 0, concepts: {}, aIndex: 0, aProg: [],
  guide: {}, biltong: { hungAt: null, pieces: 0 }, buffs: { steady: 1, ration: 0, espressoUsed: false }, sound: true,
  flags: { intro: false, taught: {}, mooseMet: false, scentTip: false, ruePoint: false, pets: 0 }, cam: { shutter: 'fast', aperture: 'wide', iso: 'low', zoom: 0 },
  essay: [], done: false, unlocked: ['foothills'], playSec: 0, shots: 0
});
let S = fresh();
const store = {
  load() { try { const j = localStorage.getItem(SAVE_KEY); return j ? JSON.parse(j) : null; } catch (e) { return null; } },
  save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); return true; } catch (e) { return false; } }
};
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

/* ================= time ================= */
const gameNow = () => new Date(Date.now() + S.offsetMin * 60000);
const gameMin = () => Date.now() / 60000 + S.offsetMin;
function gameHour() { const d = gameNow(); return d.getHours() + d.getMinutes() / 60; }
function tod(h = gameHour()) { if (h >= 5 && h < 8) return 'dawn'; if (h >= 8 && h < 17) return 'day'; if (h >= 17 && h < 21) return 'dusk'; return 'night'; }
function clockStr() { const d = gameNow(); let h = d.getHours(); const m = String(d.getMinutes()).padStart(2, '0'); const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; return h + ':' + m + ' ' + ap; }
function restUntil(hour) { const h = gameHour(); let diff = (hour - h + 24) % 24; if (diff < 0.25) diff += 24; S.offsetMin += diff * 60; S.buffs = { steady: 1, ration: 0, espressoUsed: false }; }

/* ================= audio ================= */
const AU = {
  ctx: null, master: null, music: null, amb: null, nextT: 0, step: 0, timer: null, windG: null, cricket: 0,
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = S.sound ? 0.8 : 0; this.master.connect(c.destination);
      this.music = c.createGain(); this.music.gain.value = 0.16; this.music.connect(this.master);
      this.amb = c.createGain(); this.amb.gain.value = 0.5; this.amb.connect(this.master);
      // wind: looping filtered noise
      const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      this.windG = c.createGain(); this.windG.gain.value = 0.12;
      src.connect(f); f.connect(this.windG); this.windG.connect(this.amb); src.start();
      this.nextT = c.currentTime + 0.1;
      this.timer = setInterval(() => this.tick(), 100);
    } catch (e) { this.ctx = null; }
  },
  setOn(on) { if (this.master) this.master.gain.value = on ? 0.8 : 0; },
  note(t, f, dur, type, vol, dest) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(dest || this.music); o.start(t); o.stop(t + dur + 0.05);
  },
  tick() {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const T0 = tod(), quiet = G.mode === 'camera';
    // gentle pentatonic, key per region, slower at night
    const base = [196, 220, 174.6, 233.1, 164.8, 207.7][(RMAP[S.region] || REGIONS[0]).key % 6] || 196;
    const scale = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4];
    const beat = T0 === 'night' ? 0.62 : 0.42;
    while (this.nextT < c.currentTime + 0.4) {
      const s = this.step++, t = this.nextT;
      if (G.mode !== 'title' && !quiet) {
        if (s % 8 === 0) this.note(t, base / 2 * scale[[0, 3, 4, 2][(s >> 3) % 4]], beat * 7, 'triangle', 0.5);
        const pat = [0, -1, 2, -1, 4, 3, -1, 1, 0, -1, 5, -1, 4, 2, -1, -1];
        const n = pat[s % 16] >= 0 && hash2(s, 3, 7) > 0.25 ? pat[(s + ((s >> 4) % 3)) % 16] : -1;
        if (n >= 0) this.note(t, base * scale[n] * (T0 === 'night' ? 1 : 2), beat * 1.6, 'square', T0 === 'night' ? 0.12 : 0.18);
      } else if (G.mode === 'title' && s % 4 === 0) this.note(t, base * scale[[0, 2, 4, 5, 3, 1][(s >> 2) % 6]], beat * 3, 'triangle', 0.35);
      // ambience
      if (T0 === 'night' && Math.random() < 0.5) { for (let k = 0; k < 3; k++) this.note(t + k * 0.05, 4200, 0.03, 'square', 0.02, this.amb); }
      else if ((T0 === 'dawn' || T0 === 'day') && Math.random() < 0.06) { const f0 = 2200 + Math.random() * 1500; for (let k = 0; k < 3; k++) this.chirp(t + k * 0.12, f0 * (1 + k * 0.08)); }
      this.nextT += beat;
    }
    if (this.windG) this.windG.gain.value = 0.08 + 0.06 * Math.sin(performance.now() / 3000) + (G.wind ? G.wind.s * 0.04 : 0);
  },
  chirp(t, f) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.4, t + 0.07); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.09); o.connect(g); g.connect(this.amb); o.start(t); o.stop(t + 0.1); },
  sfx(kind) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime;
    if (kind === 'shutter') {
      const b = c.createBuffer(1, c.sampleRate * 0.08, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const s = c.createBufferSource(); s.buffer = b; const g = c.createGain(); g.gain.value = 0.5; s.connect(g); g.connect(this.master); s.start(t);
      this.note(t, 1800, 0.03, 'square', 0.12, this.master); this.note(t + 0.07, 1400, 0.03, 'square', 0.1, this.master);
    } else if (kind === 'star') { [523, 659, 784].forEach((f, i) => this.note(t + i * 0.1, f, 0.3, 'square', 0.12, this.master)); }
    else if (kind === 'blip') this.note(t, 880, 0.04, 'square', 0.05, this.master);
    else if (kind === 'ok') { this.note(t, 660, 0.08, 'square', 0.1, this.master); this.note(t + 0.08, 990, 0.12, 'square', 0.1, this.master); }
    else if (kind === 'bad') this.note(t, 160, 0.25, 'sawtooth', 0.12, this.master);
    else if (kind === 'sniff') { for (let k = 0; k < 4; k++) this.note(t + k * 0.11, 300 + k * 40, 0.06, 'triangle', 0.15, this.master); }
    else if (kind === 'woof') { this.note(t, 220, 0.12, 'sawtooth', 0.18, this.master); this.note(t + 0.15, 200, 0.14, 'sawtooth', 0.16, this.master); }
    else if (kind === 'fanfare') { [392, 523, 659, 784, 1046].forEach((f, i) => this.note(t + i * 0.13, f, 0.5, 'square', 0.12, this.master)); }
  }
};

/* ================= game runtime ================= */
const G = {
  mode: 'title', map: null, animals: [], wind: { a: 0, s: 1, t: 0 }, camX: 0, camY: 0,
  player: { x: 0, y: 0, dir: 2, moving: false, running: false, frame: 0, ft: 0 },
  trail: [], dogs: { moose: { x: 0, y: 0, face: 1, frame: 0, sniff: null, heart: 0 }, rue: { x: 0, y: 0, face: 1, frame: 0, point: null, heart: 0 } },
  cam: null, respawns: [], scentShown: 0, flashT: 0, lastTod: null, popT: 0, rueCheck: 0, tick: 0, fade: 0
};

function loadRegion(id) {
  const R = RMAP[id]; S.region = id;
  G.map = genRegion(R);
  G.animals = []; G.respawns = []; G.trail = [];
  const sp = G.map.spawn; G.player.x = sp.x; G.player.y = sp.y; G.player.dir = 0;
  if (S.x && S.y && S._resume) { G.player.x = S.x; G.player.y = S.y; G.player.dir = S.dir || 0; S._resume = false; }
  for (const d of ['moose', 'rue']) { G.dogs[d].x = G.player.x - (d === 'moose' ? 14 : 26); G.dogs[d].y = G.player.y + 2; G.dogs[d].sniff = null; G.dogs[d].point = null; }
  G.wind = { a: hash2(R.seed, 1, 2) * Math.PI * 2, s: 1, t: 30 };
  G.lastTod = null; populate(true);
  updateHud();
}

/* ---- spawning ---- */
function populate(initial) {
  const now = tod(); G.lastTod = now; setTimeout(updateHud, 0);
  const R = S.region, map = G.map;
  for (const a of G.animals) if (!a.sp.times.includes(now) && a.state !== 'flee') a.state = 'gone';
  G.animals = G.animals.filter(a => a.state !== 'gone');
  for (const sp of SPECIES.filter(s => s.region === R && s.times.includes(now))) {
    const want = sp.hidden ? 3 : sp.big ? 2 : 3;
    let have = G.animals.filter(a => a.sp === sp).length;
    if (sp.hidden) {
      const kind = sp.hab === 'rock' ? 'rock' : 'open';
      const holes = map.burrows.filter(b => b.kind === kind && !G.animals.some(a => a.burrow === b));
      for (const b of holes) { if (have >= want) break; G.animals.push(makeAnimal(sp, b.x * TS + 8, b.y * TS + 12, b)); have++; }
      continue;
    }
    let tries = 0;
    while (have < want && tries++ < 600) {
      const tx = 1 + ((Math.random() * (MW - 2)) | 0), ty = 1 + ((Math.random() * (MH - 2)) | 0);
      if (!habitatOk(map, sp, tx, ty)) continue;
      const x = tx * TS + 8, y = ty * TS + 12;
      if (Math.hypot(x - G.player.x, y - G.player.y) < TS * 7) continue;
      G.animals.push(makeAnimal(sp, x, y)); have++;
    }
  }
}
function scheduleRespawn(sp) { G.respawns.push({ sp, t: 35 + Math.random() * 45 }); }

/* ================= input ================= */
const K = { R: 1, L: 2, U: 4, D: 8, A: 16, B: 32, CAM: 64, MENU: 128 };
let touchMask = 0, keyMask = 0, padMask = 0, prevMask = 0, curMask = 0, pressed = 0, released = 0;
function readInput() { curMask = touchMask | keyMask | padMask; pressed = curMask & ~prevMask; released = prevMask & ~curMask; prevMask = curMask; }
const held = (k) => !!(curMask & k), hit = (k) => !!(pressed & k), rel = (k) => !!(released & k);

const owners = new Map();
function rectOf(id) { return $(id).getBoundingClientRect(); }
function dpadBits(x, y) {
  const r = rectOf('dpad'), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
  if (Math.hypot(dx, dy) < r.width * 0.1) return 0;
  const a = Math.atan2(dy, dx) * 180 / Math.PI; let m = 0;
  if (a > -67.5 && a < 67.5) m |= K.R; if (a > 112.5 || a < -112.5) m |= K.L; if (a < -22.5 && a > -157.5) m |= K.U; if (a > 22.5 && a < 157.5) m |= K.D;
  return m;
}
function btnBits(x, y) {
  let m = 0;
  const A = rectOf('bA'), B = rectOf('bB');
  const ca = [A.left + A.width / 2, A.top + A.height / 2], cb = [B.left + B.width / 2, B.top + B.height / 2];
  const da = Math.hypot(x - ca[0], y - ca[1]), db = Math.hypot(x - cb[0], y - cb[1]), rad = A.width / 2;
  if (da < rad * 1.55 || db < rad * 1.55) m |= Math.abs(da - db) < rad * 0.4 ? K.A | K.B : da < db ? K.A : K.B;
  for (const [id, k] of [['bCam', K.CAM], ['bMenu', K.MENU]]) {
    const r = rectOf(id), p = r.height * 0.8;
    if (x > r.left - p && x < r.right + p && y > r.top - p && y < r.bottom + p) m |= k;
  }
  return m;
}
function inDpad(x, y) { const r = rectOf('dpad'), p = r.width * 0.28; return x > r.left - p && x < r.right + p && y > r.top - p && y < r.bottom + p; }
function onTouch(e) {
  if (e.target.closest && e.target.closest('.sheet, #dlg, .tap, #title')) return;
  e.preventDefault(); AU.init();
  for (const t of e.changedTouches) {
    if (e.type === 'touchstart') owners.set(t.identifier, inDpad(t.clientX, t.clientY) ? 'd' : 'b');
    if (e.type === 'touchend' || e.type === 'touchcancel') owners.delete(t.identifier);
  }
  let m = 0;
  for (const t of e.touches) m |= (owners.get(t.identifier) || 'b') === 'd' ? dpadBits(t.clientX, t.clientY) : btnBits(t.clientX, t.clientY);
  touchMask = m; showPressed();
}
['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(ev => document.addEventListener(ev, onTouch, { passive: false }));
let mouseOn = false;
document.addEventListener('mousedown', (e) => { if (e.target.closest('.ctl')) { mouseOn = true; AU.init(); touchMask = inDpad(e.clientX, e.clientY) ? dpadBits(e.clientX, e.clientY) : btnBits(e.clientX, e.clientY); showPressed(); } });
document.addEventListener('mouseup', () => { if (mouseOn) { mouseOn = false; touchMask = 0; showPressed(); } });
const KEYS = { ArrowRight: K.R, ArrowLeft: K.L, ArrowUp: K.U, ArrowDown: K.D, KeyX: K.A, Space: K.A, KeyZ: K.B, ShiftLeft: K.B, KeyC: K.CAM, Enter: K.MENU, Escape: K.MENU, KeyD: K.R, KeyA: K.L, KeyW: K.U, KeyS: K.D };
document.addEventListener('keydown', (e) => { AU.init(); const k = KEYS[e.code]; if (k) { keyMask |= k; e.preventDefault(); showPressed(); } });
document.addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) { keyMask &= ~k; showPressed(); } });
function pollPad() {
  if (!navigator.getGamepads) return; let m = 0;
  for (const p of navigator.getGamepads()) {
    if (!p) continue; const B = (i) => p.buttons[i] && p.buttons[i].pressed;
    if (B(15) || p.axes[0] > 0.45) m |= K.R; if (B(14) || p.axes[0] < -0.45) m |= K.L; if (B(12) || p.axes[1] < -0.45) m |= K.U; if (B(13) || p.axes[1] > 0.45) m |= K.D;
    if (B(1)) m |= K.A; if (B(0)) m |= K.B; if (B(2) || B(3) || B(8) || B(6) || B(7)) m |= K.CAM; if (B(9)) m |= K.MENU;
  }
  if (m !== padMask) { padMask = m; showPressed(); }
}
let shown = -1;
function showPressed() {
  const m = touchMask | keyMask | padMask; if (m === shown) return; shown = m;
  $('dpad').dataset.k = [K.R, K.L, K.U, K.D].map((k, i) => m & k ? i : '').join('');
  $('bA').classList.toggle('down', !!(m & K.A)); $('bB').classList.toggle('down', !!(m & K.B));
  $('bCam').classList.toggle('down', !!(m & K.CAM)); $('bMenu').classList.toggle('down', !!(m & K.MENU));
}

/* ================= UI helpers (DOM) ================= */
let toastT = 0;
function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Dialog queue with typewriter
let dlgQ = [], dlgCur = null, dlgDone = null, dlgPrevMode = 'play';
function say(lines, who, done) {
  const arr = (Array.isArray(lines) ? lines : [lines]).map(l => ({ who, text: l }));
  if (!dlgCur) { dlgPrevMode = G.mode === 'dialog' ? dlgPrevMode : G.mode; G.mode = 'dialog'; }
  dlgQ.push(...arr);
  if (done) { const last = dlgQ[dlgQ.length - 1]; last.done = done; }
  if (!dlgCur) nextLine();
}
function nextLine() {
  const d = $('dlg');
  if (dlgCur && dlgCur.done) { const f = dlgCur.done; dlgCur = null; if (!dlgQ.length) { d.classList.remove('show'); G.mode = dlgPrevMode; } f(); if (dlgQ.length && !dlgCur) nextLine(); return; }
  dlgCur = dlgQ.shift();
  if (!dlgCur) { d.classList.remove('show'); G.mode = dlgPrevMode === 'dialog' ? 'play' : dlgPrevMode; return; }
  d.classList.add('show'); $('dlgWho').textContent = dlgCur.who || ''; $('dlgWho').style.display = dlgCur.who ? '' : 'none';
  dlgCur.shown = 0; $('dlgText').textContent = '';
}
function dlgUpdate(dt) {
  if (!dlgCur) return;
  if (dlgCur.shown < dlgCur.text.length) { dlgCur.shown = Math.min(dlgCur.text.length, dlgCur.shown + dt * 55); $('dlgText').textContent = dlgCur.text.slice(0, dlgCur.shown | 0); }
  if (hit(K.A) || hit(K.B)) { if (dlgCur.shown < dlgCur.text.length) { dlgCur.shown = dlgCur.text.length; $('dlgText').textContent = dlgCur.text; } else { AU.sfx('blip'); nextLine(); } }
}
$('dlg').addEventListener('click', () => { AU.init(); if (!dlgCur) return; if (dlgCur.shown < dlgCur.text.length) { dlgCur.shown = dlgCur.text.length; $('dlgText').textContent = dlgCur.text; } else { AU.sfx('blip'); nextLine(); } });

// Generic sheet with D-pad navigable items
let sheetItems = [], sheetFocus = 0, sheetBack = null, sheetPrevMode = 'play';
function openSheet(html, items, back, cls) {
  const sh = $('sheet'); sh.className = 'sheet show ' + (cls || ''); $('sheetBody').innerHTML = html;
  if (G.mode !== 'sheet') sheetPrevMode = G.mode; G.mode = 'sheet';
  sheetItems = items || []; sheetBack = back || closeSheet; sheetFocus = 0;
  sheetItems.forEach((it, i) => { const el = sh.querySelector('[data-i="' + i + '"]'); if (el) { it.el = el; el.onclick = (e) => { e.stopPropagation(); AU.init(); sheetFocus = i; focusSheet(); activate(i); }; } });
  focusSheet();
}
function activate(i) { const it = sheetItems[i]; if (!it || it.disabled) { AU.sfx('bad'); return; } AU.sfx('blip'); it.fn(); }
function focusSheet() { if (sheetFocus === 0) { const pg = document.querySelector('.page'); if (pg) pg.scrollTop = 0; } sheetItems.forEach((it, i) => it.el && it.el.classList.toggle('focus', i === sheetFocus)); const f = sheetItems[sheetFocus]; if (f && f.el && f.el.scrollIntoView) f.el.scrollIntoView({ block: 'nearest' }); }
function closeSheet(toMode) { $('sheet').className = 'sheet'; sheetItems = []; G.mode = toMode || (sheetPrevMode === 'sheet' ? 'play' : sheetPrevMode); }
function sheetUpdate() {
  if (!sheetItems.length) { if (hit(K.B) || hit(K.A) || hit(K.MENU)) sheetBack(); return; }
  const n = sheetItems.length, cols = $('sheet').querySelector('.grid6') ? 3 : 1;
  if (hit(K.D)) { sheetFocus = (sheetFocus + cols) % n; focusSheet(); AU.sfx('blip'); }
  if (hit(K.U)) { sheetFocus = (sheetFocus - cols + n) % n; focusSheet(); AU.sfx('blip'); }
  if (cols > 1 && hit(K.R)) { sheetFocus = (sheetFocus + 1) % n; focusSheet(); }
  if (cols > 1 && hit(K.L)) { sheetFocus = (sheetFocus - 1 + n) % n; focusSheet(); }
  if (hit(K.A)) activate(sheetFocus);
  else if (hit(K.B) || hit(K.MENU)) { AU.sfx('blip'); sheetBack(); }
}
$('sheetClose').addEventListener('click', (e) => { e.stopPropagation(); AU.init(); sheetBack(); });

/* ================= HUD ================= */
function updateHud() {
  const R = RMAP[S.region];
  $('hudL').textContent = R.name + ' · ' + clockStr();
  const T0 = tod(); $('hudTod').textContent = { dawn: 'dawn', day: 'day', dusk: 'dusk', night: 'night' }[T0];
  $('hudTod').className = 'tod ' + T0;
  const a = ASSIGN[S.aIndex];
  if (a && !S.done) { const done = (S.aProg || []).filter(Boolean).length; $('hudA').textContent = a.title + ' ' + done + '/' + a.goals.length; }
  else $('hudA').textContent = S.done ? 'Published ✦ ' + guideCount() + '/20' : '';
  $('windArrow').style.transform = 'rotate(' + (G.wind.a * 180 / Math.PI) + 'deg)';
}
function guideCount() { return Object.values(S.guide).filter(g => g.stars).length; }

/* ================= world update ================= */
function tileAtPx(x, y) { return G.map.at(Math.floor(x / TS), Math.floor(y / TS)); }
function blockedPx(x, y) {
  for (const [ox, oy] of [[-4, -3], [4, -3], [-4, 0], [4, 0]]) { const t = tileAtPx(x + ox, y + oy); if (!passable(t) || t === T.WATER || t === T.SHALLOW) return true; }
  return false;
}
function updatePlayer(dt) {
  const P = G.player;
  let dx = (held(K.R) ? 1 : 0) - (held(K.L) ? 1 : 0), dy = (held(K.D) ? 1 : 0) - (held(K.U) ? 1 : 0);
  P.running = held(K.B) && (dx || dy);
  P.moving = !!(dx || dy);
  if (P.moving) {
    const sp = (P.running ? 74 : 42) * dt, n = Math.hypot(dx, dy);
    const mx = dx / n * sp, my = dy / n * sp;
    if (!blockedPx(P.x + mx, P.y)) P.x += mx;
    if (!blockedPx(P.x, P.y + my)) P.y += my;
    P.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2);
    P.ft += dt * (P.running ? 2 : 1); if (P.ft > 0.18) { P.ft = 0; P.frame ^= 1; }
    const last = G.trail[G.trail.length - 1];
    if (!last || Math.hypot(last.x - P.x, last.y - P.y) >= 2) { G.trail.push({ x: P.x, y: P.y }); if (G.trail.length > 80) G.trail.shift(); }
  } else P.frame = 0;
  if (hit(K.A)) interact();
  if (hit(K.CAM)) enterCamera();
  if (hit(K.MENU)) openPause();
}
function facingTile() {
  const P = G.player, d = [[0, 1], [1, 0], [0, -1], [-1, 0]][P.dir];
  return { tx: Math.floor((P.x + d[0] * 12) / TS), ty: Math.floor((P.y - 4 + d[1] * 12) / TS) };
}
function interact() {
  const P = G.player, { tx, ty } = facingTile(), t = G.map.at(tx, ty);
  if (t === T.CAMP) return openCamp();
  if (t === T.SIGN) return openTravel();
  if (t === T.OFFICE) return visitOffice();
  // sniff a burrow with hidden animal
  const near = G.animals.find(a => a.state === 'hidden' && Math.hypot(a.x - P.x, a.y - P.y) < 26);
  if (near) { G.dogs.moose.sniff = { a: near, t: 1.8 }; AU.sfx('sniff'); toast('Moose is on the scent…'); return; }
  // pet a dog
  for (const id of ['moose', 'rue']) {
    const d = G.dogs[id];
    if (Math.hypot(d.x - P.x, d.y - P.y) < 20) {
      d.heart = 1.6; AU.sfx('woof'); S.flags.pets = (S.flags.pets || 0) + 1;
      const lines = id === 'moose' ? ['Moose leans his entire body weight into your leg.', 'Moose sneezes happily. Good boy.', 'Moose would like you to know he found a stick earlier.'] : ['Rue gives you a polite, professional nose-boop.', 'Rue wags once. High praise.', 'Rue tilts her head. She is clearly the brains of this operation.'];
      if (S.flags.pets === 25) toast('Achievement: Very Good Dogs (25 pets)'); else toast(lines[S.flags.pets % lines.length]);
      return;
    }
  }
  if (t === T.WATER || t === T.SHALLOW) toast(S.region === 'sawtooth' ? 'Ice-cold snowmelt. Redfish Lake is clear to the bottom.' : 'Cold water rushes by.');
}

function updateWind(dt) {
  const W = G.wind; W.t -= dt;
  if (W.t <= 0) { W.target = W.a + (Math.random() - 0.5) * 2.4; W.t = 40 + Math.random() * 40; W.s = 0.6 + Math.random() * 0.8; }
  if (W.target !== undefined) W.a = lerp(W.a, W.target, dt * 0.3);
}

function playerNoise() {
  const P = G.player; let n = G.mode === 'camera' ? 0.45 : P.running ? 1.8 : P.moving ? 1 : 0.6;
  if (tileAtPx(P.x, P.y - 2) === T.TALL) n *= 0.6;
  return n;
}
function updateAnimals(dt) {
  const P = G.player, noise = playerNoise(), now = tod();
  const wx = Math.cos(G.wind.a), wy = Math.sin(G.wind.a);
  for (const a of G.animals) {
    a.ft += dt; if (a.ft > (a.state === 'flee' ? 0.14 : 0.35)) { a.ft = 0; a.frame ^= 1; }
    if (a.state === 'hidden' || a.state === 'gone') continue;
    const dx = a.x - P.x, dy = a.y - P.y, d = Math.hypot(dx, dy) / TS;
    const shy = a.sp.id === 'wolf' ? 1.6 : a.sp.big ? 1.15 : a.sp.small ? 0.85 : 1;
    const calm = a.beh === 'mooses' ? 0.35 : 1;
    const alertR = 4.4 * noise * shy * calm, fleeR = 2.1 * noise * shy * calm;
    // scent: player upwind of the animal
    if (d < 7.5 && d > 0.1 && a.state !== 'flee' && !a.sp.swims) {
      const dot = (dx * wx + dy * wy) / (d * TS);
      if (dot > 0.62) { a.scentT += dt; if (a.scentT > 1.3) { startFlee(a, 'scent'); continue; } } else a.scentT = Math.max(0, a.scentT - dt);
    }
    if (a.special > 0) a.special -= dt;
    switch (a.state) {
      case 'idle': case 'walk': {
        if (d < fleeR && !a.flying) { startFlee(a); break; }
        if (d < alertR && !a.flying) { a.state = 'alert'; a.alertT = 2.5; const al = a.sp.beh.find(b => b.when === 'alert'); a.beh = al ? al.id : (a.sp.shape.k === 'quad' ? 'alert' : a.beh); if (al) a.special = 3; break; }
        if (a.flying) { updateFlight(a, dt); break; }
        if (a.state === 'walk') {
          const vx = a.tx - a.x, vy = a.ty - a.y, l = Math.hypot(vx, vy), spd = (a.sp.big ? 13 : 10) * dt;
          if (l < 1.5) { a.state = 'idle'; a.t = 2 + Math.random() * 4; chooseBeh(a); }
          else { const nx = a.x + vx / l * spd, ny = a.y + vy / l * spd; if (canWalk(G.map, a.sp, Math.floor(nx / TS), Math.floor((ny - 2) / TS))) { a.x = nx; a.y = ny; a.face = vx > 0 ? 1 : -1; } else { a.state = 'idle'; a.t = 1.5; } }
        } else {
          a.t -= dt;
          if (a.t <= 0) {
            const flier = a.sp.shape.k === 'bird' && a.sp.beh.some(b => b.when === 'fly');
            if (flier && Math.random() < 0.4) { startFlight(a); }
            else if (Math.random() < 0.45 && a.sp.shape.k !== 'fish' || a.sp.swims && Math.random() < 0.6) {
              for (let k = 0; k < 8; k++) { const tx = a.hx + (Math.random() - 0.5) * TS * 6, ty = a.hy + (Math.random() - 0.5) * TS * 6; if (canWalk(G.map, a.sp, Math.floor(tx / TS), Math.floor((ty - 2) / TS))) { a.tx = tx; a.ty = ty; a.state = 'walk'; a.beh = a.sp.beh.find(b => b.id === 'trot' || b.id === 'swim' || b.id === 'climb')?.id || a.sp.beh[0].id; break; } }
              if (a.state !== 'walk') { a.t = 2; chooseBeh(a); }
            } else { a.t = 3 + Math.random() * 4; chooseBeh(a); }
          }
        }
        break;
      }
      case 'alert':
        a.face = dx < 0 ? 1 : -1;
        if (d < fleeR) { startFlee(a); break; }
        if (d > alertR) { a.alertT -= dt; if (a.alertT <= 0) { a.state = 'idle'; a.t = 2; chooseBeh(a); } }
        break;
      case 'flee': {
        a.t -= dt;
        if (a.burrow && a.sp.hidden) { // dive back underground
          const bx = a.burrow.x * TS + 8, by = a.burrow.y * TS + 12; a.x = lerp(a.x, bx, dt * 6); a.y = lerp(a.y, by, dt * 6);
          if (a.t < 0.6) { a.state = 'hidden'; a.special = 0; }
          break;
        }
        const l = Math.hypot(dx, dy) || 1;
        const spd = (a.beh === 'sprint' ? 95 : a.flying ? 80 : 58) * dt;
        if (a.flying || a.sp.shape.k === 'bird') { a.flying = true; a.alt = Math.min(44, a.alt + dt * 40); a.x += dx / l * spd; a.y += dy / l * spd - dt * 6; }
        else {
          const nx = a.x + dx / l * spd, ny = a.y + dy / l * spd;
          const okx = canWalk(G.map, a.sp, Math.floor(nx / TS), Math.floor((a.y - 2) / TS)), oky = canWalk(G.map, a.sp, Math.floor(a.x / TS), Math.floor((ny - 2) / TS));
          if (okx) a.x = nx; if (oky) a.y = ny;
          if (!okx && !oky) { a.x += (Math.random() - 0.5) * 4; }
        }
        a.face = dx > 0 ? 1 : -1;
        if (a.t <= 0 || a.x < -40 || a.y < -40 || a.x > MW * TS + 40 || a.y > MH * TS + 40) { a.state = 'gone'; scheduleRespawn(a.sp); }
        break;
      }
    }
    a.pose = poseFor(a);
  }
  G.animals = G.animals.filter(a => a.state !== 'gone');
  for (const r of G.respawns) { r.t -= dt; if (r.t <= 0 && r.sp.times.includes(now)) { r.done = true; spawnOne(r.sp); } else if (r.t <= 0) r.done = true; }
  G.respawns = G.respawns.filter(r => !r.done);
}
function spawnOne(sp) {
  for (let k = 0; k < 400; k++) {
    const tx = 1 + ((Math.random() * (MW - 2)) | 0), ty = 1 + ((Math.random() * (MH - 2)) | 0);
    if (!habitatOk(G.map, sp, tx, ty)) continue;
    const x = tx * TS + 8, y = ty * TS + 12;
    if (Math.hypot(x - G.player.x, y - G.player.y) < TS * 9) continue;
    G.animals.push(makeAnimal(sp, x, y)); return;
  }
}
function chooseBeh(a) {
  const T0 = tod(), t = G.map.at(Math.floor(a.x / TS), Math.floor((a.y - 2) / TS));
  const nearCliff = t === T.CLIFF || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([p, q]) => G.map.at(Math.floor(a.x / TS) + p, Math.floor((a.y - 2) / TS) + q) === T.CLIFF);
  const dm = G.dogs.moose, nearDog = Math.hypot(dm.x - a.x, dm.y - a.y) < TS * 3.5;
  const cand = [];
  for (const b of a.sp.beh) {
    if (!b.special) { cand.push(b); continue; }
    const ok = b.when === 'dawn' ? T0 === 'dawn' : b.when === 'night' ? (T0 === 'night' || T0 === 'dusk') : b.when === 'idle' ? Math.random() < 0.35
      : b.when === 'cliff' ? nearCliff : b.when === 'water' ? t === T.SHALLOW : b.when === 'dog' ? nearDog : false;
    if (ok) for (let i = 0; i < 2; i++) cand.push(b);
  }
  const pick = cand[(Math.random() * cand.length) | 0] || a.sp.beh[0];
  a.beh = pick.id; if (pick.special) a.special = 6;
}
function startFlight(a) {
  const fb = a.sp.beh.find(b => b.when === 'fly'); a.flying = true; a.beh = fb ? fb.id : 'perch'; a.flightT = 4 + Math.random() * 4; a.special = a.flightT;
  a.fx = a.x; a.fy = a.y; a.fa = Math.random() * 6.28;
  if (a.beh === 'stoop') { a.alt = 46; } else a.alt = 4;
}
function updateFlight(a, dt) {
  a.flightT -= dt;
  if (a.beh === 'hover') { a.alt = lerp(a.alt, 16, dt * 2) + Math.sin(G.tick * 0.2) * 0.2; }
  else if (a.beh === 'soar') { a.fa += dt * 0.7; a.alt = lerp(a.alt, 34, dt); a.x = a.fx + Math.cos(a.fa) * 34; a.y = a.fy + Math.sin(a.fa) * 18; a.face = Math.sin(a.fa) < 0 ? 1 : -1; }
  else if (a.beh === 'stoop') { a.alt = Math.max(0, a.alt - dt * 60); a.x += a.face * dt * 30; if (a.alt <= 0) a.flightT = 0; }
  else a.alt = lerp(a.alt, 12, dt * 2);
  if (a.flightT <= 0) {
    if (canWalk(G.map, a.sp, Math.floor(a.x / TS), Math.floor((a.y - 2) / TS)) || a.sp.hab === 'cliff') { a.flying = false; a.alt = 0; a.state = 'idle'; a.t = 3; a.beh = a.sp.beh[0].id; a.special = 0; a.hx = a.x; a.hy = a.y; }
    else { a.x = lerp(a.x, a.hx, 0.05); a.y = lerp(a.y, a.hy, 0.05); a.flightT = 0.3; }
  }
}
function startFlee(a, why) {
  a.state = 'flee'; a.t = 3.5; a.scentT = 0;
  const fl = a.sp.beh.find(b => b.when === 'flee'); if (fl) { a.beh = fl.id; a.special = 3.5; }
  if (a.sp.shape.k === 'bird') { a.flying = true; const fb = a.sp.beh.find(b => b.when === 'fly'); if (fb && fb.id !== 'stoop') a.beh = fb.id; }
  if (why === 'scent' && G.mode !== 'title') {
    if (!S.flags.scentTip) { S.flags.scentTip = true; say(['The ' + a.sp.name.toLowerCase() + ' lifted its nose and bolted. It caught your scent.', 'Check the wind arrow on the screen and the flags. Approach with the wind blowing toward you, not away.'], null); }
    else if (performance.now() - G.scentShown > 6000) { G.scentShown = performance.now(); toast('The ' + a.sp.name.toLowerCase() + ' caught your scent'); }
  }
}

function updateDogs(dt) {
  const P = G.player, tr = G.trail;
  for (const [id, back] of [['moose', 8], ['rue', 15]]) {
    const d = G.dogs[id];
    d.heart = Math.max(0, d.heart - dt);
    d.ft = (d.ft || 0) + dt;
    if (id === 'moose' && d.sniff) {
      const a = d.sniff.a, tx = a.x, ty = a.y + 2;
      d.x = lerp(d.x, tx - 10, dt * 4); d.y = lerp(d.y, ty, dt * 4); d.face = 1; d.pose = 'dig';
      if (d.ft > 0.15) { d.ft = 0; d.frame ^= 1; }
      d.sniff.t -= dt;
      if (d.sniff.t <= 0) {
        if (a.state === 'hidden') {
          a.state = 'idle'; a.t = 4; const al = a.sp.beh.find(b => b.when === 'alert') || a.sp.beh[1]; a.beh = al.id; a.special = 4; a.scentT = -3;
          if (!S.flags.taught.firstSniff) { S.flags.taught.firstSniff = 1; say(['Moose found something! A ' + a.sp.name.toLowerCase() + ' pops out of the hole.', 'Quick, raise your camera!'], null); }
          else toast('Moose found a ' + a.sp.name.toLowerCase() + '!');
          AU.sfx('woof');
        }
        d.sniff = null;
      }
      continue;
    }
    if (id === 'rue' && d.point) {
      d.point.t -= dt; d.pose = 'alert'; d.face = d.point.a.x > d.x ? 1 : -1;
      if (d.point.t <= 0) d.point = null;
      continue;
    }
    const idx = tr.length - 1 - back;
    const tgt = idx >= 0 ? tr[idx] : null;
    if (tgt && Math.hypot(tgt.x - d.x, tgt.y - d.y) > 1) {
      const vx = tgt.x - d.x, vy = tgt.y - d.y, l = Math.hypot(vx, vy), spd = Math.min(l, (G.player.running ? 80 : 46) * dt * (l > 20 ? 1.6 : 1));
      d.x += vx / l * spd; d.y += vy / l * spd; if (Math.abs(vx) > 0.3) d.face = vx > 0 ? 1 : -1;
      d.pose = 'walk'; if (d.ft > 0.16) { d.ft = 0; d.frame ^= 1; }
    } else { d.pose = 'idle'; d.frame = 0; }
  }
  // Rue points at nearby wildlife she can smell
  G.rueCheck -= dt;
  if (G.rueCheck <= 0 && !G.dogs.rue.point && G.mode === 'play') {
    G.rueCheck = 0.6;
    const r = G.dogs.rue;
    let best = null, bd = 1e9;
    for (const a of G.animals) {
      if (a.state !== 'idle' && a.state !== 'walk') continue;
      if ((a.pointedAt || 0) > performance.now()) continue;
      const dd = Math.hypot(a.x - r.x, a.y - r.y) / TS;
      if (dd < 9 && dd > 4.5 && dd < bd) { bd = dd; best = a; }
    }
    if (best) {
      best.pointedAt = performance.now() + 15000; r.point = { a: best, t: 2.4 };
      if (!S.flags.ruePoint) { S.flags.ruePoint = true; say(['Rue freezes mid-step, one paw raised, nose pointed. She\'s pointing!', 'Something is out there in the direction she\'s facing. Approach slowly, and walk (don\'t run).'], null); }
    }
  }
  // Moose meets moose
  if (!S.flags.mooseMet && G.mode === 'play') {
    const dm = G.dogs.moose, m = G.animals.find(a => a.sp.id === 'moose' && a.state !== 'flee' && Math.hypot(a.x - dm.x, a.y - dm.y) < TS * 3.2);
    if (m) {
      S.flags.mooseMet = true; m.beh = 'mooses'; m.special = 25; m.state = 'idle'; m.t = 25; m.face = dm.x > m.x ? 1 : -1;
      say(['Moose stops dead.', 'Fifty feet away, a moose lifts its dripping head from the willows.', 'Moose looks at the moose. The moose looks at Moose.', 'Neither of them blinks. Somewhere, a river keeps flowing.', 'Get the shot! Moose and moose, both in the frame!'], null);
      AU.sfx('woof');
    }
  }
}

/* ================= camera ================= */
function enterCamera() {
  const P = G.player, d = [[0, 1], [1, 0], [0, -1], [-1, 0]][P.dir];
  const z = LENSES[Math.min(S.cam.zoom ?? S.lens, S.lens)].zoom;
  G.cam = { ax: P.x + d[0] * 50, ay: P.y - 8 + d[1] * 40, z, holdT: 0, holding: false, t: 0, sx: 0, sy: 0, px: 0, py: 0 };
  G.mode = 'camera'; $('screen').classList.add('cam');
  if (!S.flags.taught.camera) { S.flags.taught.camera = 1; say(TEACH.camera, 'Field tip'); }
}
function exitCamera() { G.mode = 'play'; G.cam = null; $('screen').classList.remove('cam'); }
function breathMax() { return 2.4 + (S.buffs.ration ? 1.6 : 0); }
function updateCamera(dt) {
  const C = G.cam;
  if (hit(K.B) || hit(K.CAM)) { exitCamera(); return; }
  if (hit(K.MENU)) { openCamSettings(); return; }
  const sp = 70 / C.z * dt * (C.holding ? 0.4 : 1);
  if (held(K.R)) C.ax += sp; if (held(K.L)) C.ax -= sp; if (held(K.U)) C.ay -= sp; if (held(K.D)) C.ay += sp;
  const vw = SWID / C.z, vh = SHEI / C.z;
  C.ax = clamp(C.ax, vw / 2, MW * TS - vw / 2); C.ay = clamp(C.ay, vh / 2, MH * TS - vh / 2);
  C.t += dt;
  if (hit(K.A)) { C.holding = true; C.holdT = 0; }
  if (C.holding && held(K.A)) C.holdT += dt;
  // sway: hand shake shrinks as you steady your breath, grows when you hold too long
  let f = 1;
  if (C.holding) { const bm = breathMax(); f = C.holdT < 0.5 ? 1 - C.holdT / 0.5 * 0.85 : C.holdT < bm ? 0.15 : Math.min(2.2, 0.15 + (C.holdT - bm) * 1.4); }
  const amp = 3.2 * (S.buffs.steady || 1) * f;
  C.px = C.sx; C.py = C.sy;
  C.sx = amp * (Math.sin(C.t * 1.7) + Math.sin(C.t * 2.9 + 1.3) * 0.6) / 1.6;
  C.sy = amp * (Math.sin(C.t * 2.3 + 0.5) + Math.sin(C.t * 1.1 + 2) * 0.6) / 1.6;
  if (rel(K.A) && C.holding) { takePhoto(); C.holding = false; C.holdT = 0; }
}
function camView() { const C = G.cam, vw = SWID / C.z, vh = SHEI / C.z; return { x: C.ax - vw / 2 + C.sx / C.z, y: C.ay - vh / 2 + C.sy / C.z, w: vw, h: vh }; }

function spriteBox(a) {
  const img = animalSprite(a.sp, a.pose, a.frame);
  return { x: a.x - img.width / 2, y: a.y - img.height - a.alt + 2, w: img.width, h: img.height };
}
function takePhoto() {
  const C = G.cam, V = camView();
  AU.sfx('shutter'); G.flashT = 0.12; S.shots++;
  // spook nearby animals
  for (const a of G.animals) if (a.state === 'idle' && Math.hypot(a.x - G.player.x, a.y - G.player.y) < TS * 3.2) { a.state = 'alert'; a.alertT = 2; }
  // find subjects
  let best = null, bestScore = 0;
  for (const a of G.animals) {
    if (a.state === 'hidden') continue;
    const b = spriteBox(a);
    const ix = Math.max(0, Math.min(b.x + b.w, V.x + V.w) - Math.max(b.x, V.x)), iy = Math.max(0, Math.min(b.y + b.h, V.y + V.h) - Math.max(b.y, V.y));
    const ov = (ix * iy) / (b.w * b.h); if (ov < 0.3) continue;
    const cx = (b.x + b.w / 2 - V.x) / V.w, cy = (b.y + b.h / 2 - V.y) / V.h;
    const sc = ov * (b.w * b.h) * (1.2 - Math.hypot(cx - 0.5, cy - 0.5));
    if (sc > bestScore) { bestScore = sc; best = { a, b, ov, cx, cy }; }
  }
  const T0 = tod();
  // photo image (from the scene buffer)
  const img = renderPhoto(best, T0);
  if (!best) { showPhoto(null, img, 0, [], T0); return; }
  const a = best.a, notes = [];
  // size in frame
  const size = Math.max(best.b.w * C.z / SWID, best.b.h * C.z / SHEI);
  let sSize = size < 0.06 ? 0.15 : size < 0.18 ? lerp(0.35, 1, (size - 0.06) / 0.12) : size <= 0.6 ? 1 : size < 0.9 ? 0.75 : 0.55;
  if (size < 0.15) notes.push('Subject is small in the frame. Get closer or use a longer lens.');
  if (size > 0.85) notes.push('Too tight: parts are cut off.');
  // framing: centre or rule of thirds
  const pts = [[0.5, 0.5], [1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]];
  const fd = Math.min(...pts.map(([x, y]) => Math.hypot(best.cx - x, best.cy - y)));
  let sFrame = fd < 0.08 ? 1 : fd < 0.4 ? lerp(1, 0.3, (fd - 0.08) / 0.32) : 0.25;
  if (best.ov < 0.95) { sFrame *= 0.6; notes.push('Part of the animal is out of frame.'); }
  else if (fd < 0.08 && Math.hypot(best.cx - 0.5, best.cy - 0.5) > 0.1) notes.push('Nice rule-of-thirds composition.');
  // behaviour
  const sb = specialBeh(a) && (a.special > 0 || a.state === 'flee' || a.flying) ? specialBeh(a) : null;
  let beh = sb ? sb.id : a.beh;
  if (beh === 'mooses') { const dm = G.dogs.moose; if (!(dm.x > V.x && dm.x < V.x + V.w && dm.y > V.y && dm.y < V.y + V.h + 8)) beh = 'browse'; }
  const sBeh = sb && beh === sb.id ? 1 : a.state === 'alert' ? 0.65 : a.state === 'flee' ? 0.45 : 0.55;
  if (sb && beh === sb.id) notes.unshift('Rare behaviour: ' + sb.n + '!');
  // light
  const isoOn = S.concepts.iso, highIso = isoOn && S.cam.iso === 'high';
  let sLight = T0 === 'dawn' || T0 === 'dusk' ? 1 : T0 === 'day' ? 0.78 : (highIso ? 0.72 : 0.3);
  if (T0 === 'dawn' || T0 === 'dusk') notes.push('Golden light.');
  if (T0 === 'night' && !highIso) notes.push(isoOn ? 'Too dark. Raise the ISO at night.' : 'Too dark. You\'ll need more light, or more camera.');
  if (highIso && T0 === 'day') { sLight *= 0.82; notes.push('High ISO in daylight: grainy for no reason.'); }
  // motion vs shutter
  const mv = moving(a), shOn = S.concepts.shutter, fast = !shOn || S.cam.shutter === 'fast';
  let sMotion = mv ? (shOn ? (fast ? 1 : 0.35) : 0.6) : (shOn && !fast ? 1 : 0.92);
  if (mv && shOn && !fast) notes.push('Motion blur. A fast shutter would freeze that.');
  if (mv && shOn && fast) notes.push('Fast shutter froze the action.');
  if (mv && !shOn) notes.push('A bit of motion blur.');
  if (!mv && shOn && fast && (T0 === 'night' || T0 === 'dusk') && !highIso) { sLight *= 0.8; notes.push('Fast shutter in low light came out dark. Slow down for still subjects.'); }
  // aperture
  let sAp = 0.9;
  if (S.concepts.aperture) { const wide = S.cam.aperture === 'wide'; sAp = (wide && size >= 0.22) || (!wide && size < 0.22) ? 1.05 : 0.82; if (sAp < 1) notes.push(wide ? 'A narrow aperture would keep this landscape sharp.' : 'A wide aperture would make this subject pop.'); }
  // steadiness at the moment of the shot
  const shake = Math.hypot(C.sx - C.px, C.sy - C.py) * 60;
  const sSteady = shake < 3 ? 1 : shake < 12 ? lerp(1, 0.45, (shake - 3) / 9) : 0.4;
  if (shake >= 5) notes.push('Camera shake. Hold A to steady your breath before releasing.');
  let total = (sSize * 0.2 + sFrame * 0.2 + sBeh * 0.22 + sLight * 0.15 + sMotion * 0.1 + sSteady * 0.13) * sAp;
  const stars = total >= 0.8 ? 3 : total >= 0.58 ? 2 : 1;
  const motionBlur = (mv && (shOn ? !fast : true) ? (shOn ? 3 : 1.5) : 0) + (shake >= 5 ? 2 : 0);
  const finalImg = renderPhoto(best, T0, motionBlur, highIso, T0 === 'night' && !highIso);
  recordPhoto(a.sp, stars, beh, finalImg, T0);
  showPhoto(a.sp, finalImg, stars, notes.slice(0, 3), T0, beh);
}
function renderPhoto(best, T0, blur = 0, grain = false, dark = false) {
  const c = mkCanvas(150, 100), x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  if (blur > 0) { x.globalAlpha = 1; x.drawImage(scene, 0, 0, 150, 100); x.globalAlpha = 0.45; x.drawImage(scene, blur, 0, 150, 100); x.drawImage(scene, -blur, 0, 150, 100); x.globalAlpha = 1; }
  else x.drawImage(scene, 0, 0, 150, 100);
  if (dark) { x.fillStyle = 'rgba(8,10,30,.55)'; x.fillRect(0, 0, 150, 100); }
  if (grain) { const d = x.getImageData(0, 0, 150, 100); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 46; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); }
  if (T0 === 'dawn' || T0 === 'dusk') { x.fillStyle = 'rgba(255,170,90,.12)'; x.fillRect(0, 0, 150, 100); }
  return c;
}
function recordPhoto(sp, stars, beh, img, T0) {
  const g = S.guide[sp.id] || (S.guide[sp.id] = { stars: 0, behs: [], photo: null, n: 0 });
  g.n++;
  const isNew = !g.stars;
  if (!g.behs.includes(beh)) g.behs.push(beh);
  if (stars >= g.stars) { g.stars = stars; try { g.photo = img.toDataURL('image/jpeg', 0.82); } catch (e) {} g.beh = beh; g.t = T0; }
  G.lastNew = isNew;
  // assignment goals
  const A = ASSIGN[S.aIndex];
  if (A && !S.done) {
    S.aProg = S.aProg || [];
    A.goals.forEach((go, i) => {
      if (S.aProg[i]) return;
      if (go.sp && go.sp === sp.id && stars >= (go.stars || 1) && (!go.beh || go.beh === beh)) S.aProg[i] = true;
      if (go.light === 'golden' && (T0 === 'dawn' || T0 === 'dusk')) S.aProg[i] = true;
    });
  }
  store.save();
}
function checkGuideGoals() {
  const A = ASSIGN[S.aIndex]; if (!A || S.done) return;
  A.goals.forEach((go, i) => { if (go.guide && guideCount() >= go.guide) S.aProg[i] = true; });
}

/* ================= photo card ================= */
function showPhoto(sp, img, stars, notes, T0, beh) {
  const url = img.toDataURL('image/png');
  if (!sp) {
    openSheet('<div class="photo"><img src="' + url + '" alt=""><div class="cap"><b>Just scenery</b><p>Nothing in the frame this time. Pretty, though.</p></div></div><button class="btn primary" data-i="0">Back to the viewfinder</button>', [{ fn: () => closeSheet('camera') }], () => closeSheet('camera'), 'small');
    return;
  }
  const b = sp.beh.find(x => x.id === beh);
  const seals = [1, 2, 3].map(i => '<span class="seal' + (i <= stars ? ' on' : '') + '">' + (i <= stars ? '★' : '☆') + '</span>').join('');
  AU.sfx(stars >= 3 ? 'fanfare' : stars === 2 ? 'star' : 'ok');
  openSheet('<div class="photo"><img src="' + url + '" alt="">' + (G.lastNew ? '<div class="newstamp">NEW ENTRY</div>' : '') +
    '<div class="cap"><b>' + esc(sp.name) + '</b><div class="seals">' + seals + '</div><i>' + esc(b ? b.n : '') + ' · ' + T0 + '</i><ul>' + notes.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul></div></div>' +
    '<button class="btn primary" data-i="0">Keep shooting</button><button class="btn" data-i="1">Lower camera</button>',
    [{ fn: () => { closeSheet('camera'); afterPhoto(); } }, { fn: () => { closeSheet('camera'); exitCamera(); afterPhoto(); } }], () => { closeSheet('camera'); afterPhoto(); }, 'small');
}
function afterPhoto() {
  checkGuideGoals();
  const A = ASSIGN[S.aIndex];
  if (A && !S.done && A.goals.every((g, i) => S.aProg[i])) completeAssignment();
  updateHud();
}

/* ================= assignments ================= */
function briefLines(A) { return [A.brief]; }
function completeAssignment() {
  const A = ASSIGN[S.aIndex]; const rw = A.reward;
  if (G.mode === 'camera') exitCamera();
  if (A.essay) { say(['Your phone buzzes. It\'s Isabel.', '"Sixteen species. That\'s a field guide, babe. Come home and pick your six best for the cover story."'], 'Isabel', () => openEssay()); return; }
  const lines = ['Your phone buzzes. It\'s Isabel.', '"' + A.title + ': got it. Good work."', rw.text];
  if (rw.lens) S.lens = Math.max(S.lens, rw.lens), S.cam.zoom = rw.lens;
  if (rw.concept) S.concepts[rw.concept] = true;
  if (rw.region && !S.unlocked.includes(rw.region)) S.unlocked.push(rw.region);
  S.aIndex++; S.aProg = [];
  const N = ASSIGN[S.aIndex];
  const after = () => {
    const teach = A.teach && A.teach !== 'camera' ? null : null;
    if (rw.concept && TEACH[rw.concept]) say(TEACH[rw.concept], 'Field tip', () => { if (N) say(['New assignment: ' + N.title, N.brief], 'Isabel', () => { checkGuideGoals(); store.save(); updateHud(); }); });
    else if (N) say(['New assignment: ' + N.title, N.brief], 'Isabel', () => { checkGuideGoals(); store.save(); updateHud(); });
  };
  AU.sfx('fanfare');
  say(lines, 'Isabel', after);
  store.save(); updateHud();
}
function visitOffice() {
  const A = ASSIGN[S.aIndex];
  if (S.done) return say(['The Foothills Ledger. Your cover is framed by the door.', '"Still out there? Good. The guide isn\'t finished until all twenty are in it."'], 'Isabel');
  say(['The Foothills Ledger. Isabel looks up from a stack of proofs.', '"Current assignment: ' + A.title + '."', A.brief], 'Isabel');
}

/* ================= menus ================= */
function openPause() {
  AU.sfx('blip');
  const A = ASSIGN[S.aIndex];
  const goals = A && !S.done ? A.goals.map((g, i) => '<li class="' + (S.aProg[i] ? 'ok' : '') + '">' + esc(goalText(g)) + '</li>').join('') : '';
  const html = '<h2>Field Notes</h2>' +
    (A && !S.done ? '<div class="assign"><small>Assignment</small><b>' + esc(A.title) + '</b><p>' + esc(A.brief) + '</p><ul class="goals">' + goals + '</ul></div>' : '<div class="assign"><b>Published ✦</b><p>Free roam. Complete the guide: ' + guideCount() + '/20 species, ' + behCount() + '/' + SPECIES.reduce((n, s) => n + s.beh.length, 0) + ' behaviours.</p></div>') +
    '<div class="gear"><span>Lens: ' + esc(LENSES[S.lens].n) + '</span><span>Shots: ' + S.shots + '</span><span>Guide: ' + guideCount() + '/20</span>' + (S.buffs.steady < 1 ? '<span>☕ steady</span>' : '') + (S.buffs.ration ? '<span>🥩 ration</span>' : '') + '</div>' +
    '<button class="btn primary" data-i="0">Resume</button><button class="btn" data-i="1">Field guide</button><button class="btn" data-i="2">Travel</button>' +
    '<button class="btn" data-i="3">Sound: ' + (S.sound ? 'on' : 'off') + '</button><button class="btn" data-i="4">Back up save</button><button class="btn" data-i="5">Restore save</button><button class="btn" data-i="6">Title screen</button>';
  openSheet(html, [
    { fn: () => closeSheet('play') }, { fn: () => openGuide(0, openPause) }, { fn: openTravel },
    { fn: () => { S.sound = !S.sound; AU.setOn(S.sound); store.save(); openPause(); } }, { fn: exportSave }, { fn: () => { $('fImp').value = ''; $('fImp').click(); } },
    { fn: () => { saveNow(); closeSheet('title'); showTitle(); } }
  ], () => closeSheet('play'));
}
function goalText(g) {
  if (g.guide) return 'Document ' + g.guide + ' species in your guide (' + guideCount() + ' so far)';
  if (g.light) return 'Any animal in golden light (dawn or dusk)';
  const sp = SPMAP[g.sp]; let t = sp.name;
  if (g.beh) t += ': ' + sp.beh.find(b => b.id === g.beh).n.toLowerCase();
  if (g.stars) t += ' (' + g.stars + '★ or better)';
  return t;
}
function behCount() { return Object.values(S.guide).reduce((n, g) => n + (g.behs ? g.behs.length : 0), 0); }

function openGuide(focus, back) {
  const items = SPECIES.map((sp, i) => ({ fn: () => openEntry(i, back) }));
  const html = '<h2>Field Guide</h2><p class="sub">' + guideCount() + ' of 20 species documented</p><div class="glist">' + SPECIES.map((sp, i) => {
    const g = S.guide[sp.id], known = g && g.stars;
    return '<button class="gi' + (known ? ' known' : '') + '" data-i="' + i + '"><span class="no">' + String(i + 1).padStart(2, '0') + '</span><span class="nm">' + (known ? esc(sp.name) : '· · ·') + '</span><span class="st">' + (known ? '★'.repeat(g.stars) : '') + '</span><small>' + esc(RMAP[sp.region].name) + '</small></button>';
  }).join('') + '</div>';
  openSheet(html, items, back || (() => closeSheet('play')), 'book');
  sheetFocus = focus || 0; focusSheet();
}
function openEntry(i, back) {
  const sp = SPECIES[i], g = S.guide[sp.id], known = g && g.stars;
  const sil = silhouette(sp, 5).toDataURL();
  const behs = sp.beh.map(b => '<li class="' + (g && g.behs.includes(b.id) ? 'ok' : '') + '">' + (g && g.behs.includes(b.id) ? esc(b.n) : (b.special ? '? rare behaviour' : '?')) + '</li>').join('');
  const html = '<div class="entry"><div class="pg"><small>No. ' + String(i + 1).padStart(2, '0') + ' · ' + esc(RMAP[sp.region].name) + '</small><h2>' + (known ? esc(sp.name) : 'Unknown') + '</h2><i class="lat">' + (known ? esc(sp.latin) : '') + '</i>' +
    (known && g.photo ? '<img class="ph" src="' + g.photo + '" alt="">' : '<img class="sil" src="' + sil + '" alt="">') +
    (known ? '<div class="seals">' + '★'.repeat(g.stars) + '<span>' + '☆'.repeat(3 - g.stars) + '</span></div>' : '') +
    '<p>' + (known ? esc(sp.notes) : 'Not yet photographed.') + '</p><p class="hint">✎ ' + esc(sp.hint) + ' Active: ' + sp.times.join(', ') + '.</p><h3>Behaviours</h3><ul class="goals">' + behs + '</ul></div></div>' +
    '<div class="row2"><button class="btn" data-i="0">‹ Prev</button><button class="btn" data-i="1">Next ›</button></div><button class="btn primary" data-i="2">Back to list</button>';
  openSheet(html, [{ fn: () => openEntry((i + 19) % 20, back) }, { fn: () => openEntry((i + 1) % 20, back) }, { fn: () => openGuide(i, back) }], () => openGuide(i, back), 'book');
  sheetFocus = 1; focusSheet();
}
function openTravel() {
  const items = REGIONS.map(R => ({ disabled: !S.unlocked.includes(R.id), fn: () => travel(R.id) }));
  const html = '<h2>Where to?</h2><p class="sub">Your truck is at the trailhead.</p>' + REGIONS.map((R, i) => {
    const open = S.unlocked.includes(R.id), n = SPECIES.filter(s => s.region === R.id), got = n.filter(s => S.guide[s.id] && S.guide[s.id].stars).length;
    return '<button class="btn region' + (open ? '' : ' locked') + (R.id === S.region ? ' here' : '') + '" data-i="' + i + '"><b>' + (open ? esc(R.name) : '🔒 ' + esc(R.name)) + '</b><small>' + (open ? esc(R.blurb) + ' · ' + got + '/' + n.length + ' species' : 'Locked: keep working assignments') + '</small></button>';
  }).join('');
  openSheet(html, items, () => closeSheet('play'));
}
function travel(id) {
  closeSheet('play');
  if (id === S.region) { const sp = G.map.spawn; G.player.x = sp.x; G.player.y = sp.y; toast('Back at the trailhead.'); return; }
  G.fade = 1; S.buffs.ration = 0;
  setTimeout(() => { loadRegion(id); saveNow(); toast(RMAP[id].name + ' · ' + clockStr()); }, 250);
}

/* ---------- camp ---------- */
function openCamp() {
  const b = S.biltong, ready = b.hungAt !== null && gameMin() - b.hungAt >= 360, hrs = b.hungAt !== null ? Math.max(0, 6 - (gameMin() - b.hungAt) / 60) : 0;
  const items = [], rows = [];
  const add = (label, sub, fn, dis) => { rows.push('<button class="btn' + (dis ? ' dim' : '') + '" data-i="' + items.length + '">' + label + '<small>' + sub + '</small></button>'); items.push({ fn, disabled: dis }); };
  add('☕ Pull an espresso', S.buffs.espressoUsed ? 'Already had one. Rest first.' : 'Nail the shot for steady hands', openEspresso, S.buffs.espressoUsed);
  if (b.hungAt === null) add('🥩 Hang biltong to dry', 'Salt, coriander, vinegar. Ready in ~6 hours', () => { b.hungAt = gameMin(); AU.sfx('ok'); toast('Biltong hung in the box. Patience.'); saveNow(); openCamp(); });
  else if (ready) add('🥩 Take down the biltong', 'Dry, dark and perfect. +3 trail rations', () => { b.pieces += 3; b.hungAt = null; AU.sfx('star'); toast('3 pieces of biltong. Moose is very interested.'); saveNow(); openCamp(); });
  else add('🥩 Biltong drying…', 'About ' + Math.ceil(hrs) + ' h to go', () => toast('Still drying. Rest a while.'), true);
  add('🍖 Eat biltong (' + b.pieces + ')', S.buffs.ration ? 'Already fuelled' : 'Hold your breath longer this outing', () => { b.pieces--; S.buffs.ration = 1; AU.sfx('ok'); toast('Chewy, salty, perfect. You can hold your breath longer.'); saveNow(); openCamp(); }, !b.pieces || S.buffs.ration);
  for (const [lbl, h, sub] of [['Rest until dawn', 5.5, 'Elk, cranes, sage-grouse'], ['Rest until midday', 12, 'Marmots, raptors, goats'], ['Rest until dusk', 18, 'Moose, owls, golden light'], ['Rest until night', 22, 'Wolves, badgers, stars']])
    add('⛺ ' + lbl, sub, () => { restUntil(h); G.fade = 1; populate(); saveNow(); closeSheet('play'); toast('You wake at ' + clockStr() + '. Moose and Rue stretch.'); updateHud(); });
  add('Leave camp', '', () => closeSheet('play'));
  openSheet('<h2>Camp</h2><p class="sub">' + esc(RMAP[S.region].name) + ' · ' + clockStr() + '</p>' + rows.join(''), items, () => closeSheet('play'));
  saveNow();
}
let ESP = null;
function openEspresso() {
  closeSheet('espresso'); G.mode = 'espresso';
  ESP = { t: 0, needle: 0, done: false, zone: [0.62, 0.72] };
  $('esp').classList.add('show'); $('espMsg').textContent = 'Tap A when the needle hits the sweet spot.';
}
function updateEspresso(dt) {
  if (!ESP) return;
  if (!ESP.done) {
    ESP.t += dt; ESP.needle = (Math.sin(ESP.t * 2.2 - Math.PI / 2) + 1) / 2;
    $('espNeedle').style.transform = 'rotate(' + (-90 + ESP.needle * 180) + 'deg)';
    if (hit(K.A)) {
      ESP.done = true; S.buffs.espressoUsed = true;
      const n = ESP.needle, [a, b] = ESP.zone, perfect = n >= a && n <= b, ok = n >= a - 0.1 && n <= b + 0.1;
      const k = perfect ? 'perfect' : ok ? 'ok' : 'bad'; S.buffs.steady = perfect ? 0.45 : ok ? 0.72 : 1;
      const lines = ESPRESSO_LINES[k]; $('espMsg').textContent = lines[(Math.random() * lines.length) | 0] + (perfect ? ' (Steady hands: big)' : ok ? ' (Steady hands: small)' : '');
      AU.sfx(perfect ? 'star' : ok ? 'ok' : 'bad'); saveNow(); ESP.wait = 1.2;
    }
  } else {
    ESP.wait -= dt;
    if (ESP.wait <= 0 && (hit(K.A) || hit(K.B))) { $('esp').classList.remove('show'); ESP = null; G.mode = 'play'; openCamp(); }
  }
}
$('esp').addEventListener('click', () => { if (!ESP) return; if (!ESP.done) { keyMask |= K.A; setTimeout(() => { keyMask &= ~K.A; }, 60); } else if (ESP.wait <= 0) { keyMask |= K.A; setTimeout(() => { keyMask &= ~K.A; }, 60); } });

function openCamSettings() {
  const rows = [], items = [];
  const add = (label, val, fn) => { rows.push('<button class="btn set" data-i="' + items.length + '"><span>' + label + '</span><b>' + val + '</b></button>'); items.push({ fn }); };
  const zl = Math.min(S.cam.zoom ?? S.lens, S.lens);
  add('Lens', LENSES[zl].n, () => { S.cam.zoom = (zl + 1) % (S.lens + 1); G.cam.z = LENSES[S.cam.zoom].zoom; openCamSettings(); });
  if (S.concepts.shutter) add('Shutter', S.cam.shutter === 'fast' ? 'FAST 1/2000' : 'SLOW 1/60', () => { S.cam.shutter = S.cam.shutter === 'fast' ? 'slow' : 'fast'; openCamSettings(); });
  if (S.concepts.aperture) add('Aperture', S.cam.aperture === 'wide' ? 'WIDE f/2.8' : 'NARROW f/11', () => { S.cam.aperture = S.cam.aperture === 'wide' ? 'narrow' : 'wide'; openCamSettings(); });
  if (S.concepts.iso) add('ISO', S.cam.iso === 'high' ? 'HIGH 3200' : 'LOW 100', () => { S.cam.iso = S.cam.iso === 'high' ? 'low' : 'high'; openCamSettings(); });
  add('Done', '', () => closeSheet('camera'));
  const more = !S.concepts.shutter ? '<p class="sub">More settings unlock as you learn.</p>' : '';
  openSheet('<h2>Camera</h2>' + more + rows.join(''), items, () => closeSheet('camera'), 'small');
}

/* ---------- essay + ending ---------- */
let essayPick = [];
function openEssay() {
  const shots = SPECIES.filter(s => S.guide[s.id] && S.guide[s.id].photo).sort((a, b) => S.guide[b.id].stars - S.guide[a.id].stars);
  if (!essayPick.length) essayPick = shots.slice(0, 6).map(s => s.id);
  const items = shots.map(s => ({ fn: () => { const i = essayPick.indexOf(s.id); if (i >= 0) essayPick.splice(i, 1); else if (essayPick.length < 6) essayPick.push(s.id); else toast('Six photos max. Tap one to swap it out.'); openEssayKeep(items.length); } }));
  items.push({ fn: () => { if (essayPick.length !== 6) { toast('Pick exactly six.'); return; } publish(); } });
  const html = '<h2>The Essay</h2><p class="sub">Pick your six best. ' + essayPick.length + '/6 chosen</p><div class="grid6">' + shots.map((s, i) => '<button class="pick' + (essayPick.includes(s.id) ? ' on' : '') + '" data-i="' + i + '"><img src="' + S.guide[s.id].photo + '" alt=""><span>' + esc(s.name) + ' ' + '★'.repeat(S.guide[s.id].stars) + '</span></button>').join('') + '</div><button class="btn primary" data-i="' + shots.length + '">Send to press</button>';
  openSheet(html, items, () => toast('Isabel is waiting on those six photos.'), 'book');
}
function openEssayKeep(lastFocus) { const f = sheetFocus; openEssay(); sheetFocus = f; focusSheet(); }
function publish() {
  S.essay = essayPick.slice(); S.done = true; saveNow(); AU.sfx('fanfare');
  const photos = S.essay.map(id => '<figure><img src="' + S.guide[id].photo + '" alt=""><figcaption>' + esc(SPMAP[id].name) + '</figcaption></figure>').join('');
  const html = '<div class="mag"><div class="mast">THE FOOTHILLS LEDGER · SUNDAY EDITION</div><h1>Field Notes:<br>Sawtooth</h1><div class="by">Photographs by Andre · with Moose and Rue</div><div class="magrid">' + photos + '</div>' +
    '<p class="lede">From the sage above Boise to the bottom of Hells Canyon, one rookie photographer and two very good dogs spent a season learning to be patient. These are the animals that let them stay.</p></div>' +
    '<div class="credits"><h3>Thanks for playing</h3><p>Made for Andre. Starring Moose and Rue, with Isabel as editor-in-chief.</p><p>Every species here is real, and all of them live in Idaho. Go look for them, from a respectful distance.</p><p class="sub">Postgame: complete all 20 species and every rare behaviour. ' + guideCount() + '/20 so far.</p></div>' +
    '<button class="btn primary" data-i="0">Keep exploring</button>';
  openSheet(html, [{ fn: () => { closeSheet('play'); updateHud(); } }], () => { closeSheet('play'); updateHud(); }, 'book');
  requestAnimationFrame(() => { const pg = document.querySelector('.page'); if (pg) pg.scrollTop = 0; }); updateHud();
}

/* ---------- save import/export ---------- */
function saveNow() { S.x = G.player.x; S.y = G.player.y; S.dir = G.player.dir; store.save(); }
async function exportSave() {
  saveNow();
  const data = JSON.stringify(S), name = 'field-notes-save.json';
  try { if (window.claude && window.claude.use) { const d = await window.claude.use('downloads'); if (d) { await d.save({ filename: name, data }); toast('Save backed up'); return; } } } catch (e) { if (e && e.code === 'declined') return; }
  const file = new File([data], name, { type: 'application/json' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}
$('fImp').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); if (!j || j.v !== 1 || !j.guide) throw new Error('bad'); S = Object.assign(fresh(), j); S._resume = true; store.save(); closeSheet('play'); loadRegion(S.region); toast('Save restored'); }
  catch (err) { toast('That file isn\'t a Field Notes save'); }
});

/* ================= rendering ================= */
const TINT = { dawn: [255, 170, 120, 0.16], day: [0, 0, 0, 0], dusk: [230, 110, 80, 0.2], night: [14, 22, 60, 0.5] };
function tintNow() {
  const h = gameHour();
  const keys = [[4.5, 'night'], [6.2, 'dawn'], [8.5, 'day'], [17, 'day'], [19.2, 'dusk'], [21.5, 'night']];
  let a = keys[keys.length - 1], b = keys[0];
  for (let i = 0; i < keys.length; i++) { if (h < keys[i][0]) { b = keys[i]; a = keys[i - 1] || [keys[keys.length - 1][0] - 24, 'night']; break; } if (i === keys.length - 1) { a = keys[i]; b = [keys[0][0] + 24, 'night']; } }
  const t = clamp((h - a[0]) / (b[0] - a[0]), 0, 1), A = TINT[a[1]], B = TINT[b[1]];
  return A.map((v, i) => lerp(v, B[i], t));
}
function drawWorld(c, vx, vy, vw, vh, scale) {
  c.save(); c.imageSmoothingEnabled = false;
  c.setTransform(scale, 0, 0, scale, -Math.round(vx * scale), -Math.round(vy * scale));
  const R = RMAP[S.region], m = G.map;
  const x0 = Math.max(0, Math.floor(vx / TS)), y0 = Math.max(0, Math.floor(vy / TS)), x1 = Math.min(MW - 1, Math.ceil((vx + vw) / TS)), y1 = Math.min(MH - 1, Math.ceil((vy + vh) / TS));
  const wf = ((G.tick / 24) | 0) % 4, gf = (Math.sin(G.tick / 20 + G.wind.a) > 0) ? 1 : 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let t = m.g[y * MW + x];
    const v = (hash2(x, y, R.seed) * 4) | 0;
    const draw = (t === T.CAMP || t === T.SIGN || t === T.OFFICE) ? T.PATH : t;
    c.drawImage(tileImg(draw, v, draw === T.WATER || draw === T.SHALLOW ? (wf + x) % 4 : draw === T.TALL ? (gf + (x & 1)) % 2 : 0, R), x * TS, y * TS);
  }
  // sprites sorted by y
  const list = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const t = m.g[y * MW + x];
    if (t === T.CAMP) list.push({ y: y * TS + 15, d: () => c.drawImage(campImg(), x * TS - 2, y * TS - 3) });
    if (t === T.SIGN) list.push({ y: y * TS + 15, d: () => c.drawImage(signImg(), x * TS + 1, y * TS) });
    if (t === T.OFFICE) list.push({ y: y * TS + 15, d: () => c.drawImage(officeImg(), x * TS - 9, y * TS - 14) });
  }
  for (const f of m.flags) list.push({ y: f.y + 12, d: () => c.drawImage(flagImg(G.wind.a, gf), f.x - 6, f.y) });
  const P = G.player;
  for (const a of G.animals) {
    if (a.state === 'hidden') {
      if (Math.hypot(a.x - P.x, a.y - P.y) < TS * 6) list.push({ y: a.y - 6, d: () => { c.globalAlpha = 0.55 + 0.4 * Math.abs(Math.sin(G.tick / 18)); c.drawImage(pawImg(), a.x - 5 + (a.id % 3) * 2, a.y - 14); c.globalAlpha = 1; } });
      continue;
    }
    const img = animalSprite(a.sp, a.pose, a.frame);
    const swim = a.sp.swims, fl = a.alt > 1;
    list.push({ y: a.y + (fl ? 40 : 0), d: () => {
      if (fl) { c.fillStyle = 'rgba(20,24,40,.25)'; c.fillRect(a.x - 4, a.y - 2, 8, 2); }
      c.save(); c.translate(Math.round(a.x), Math.round(a.y - a.alt));
      if (a.face < 0) c.scale(-1, 1);
      if (swim && a.sp.shape.k !== 'fish') { c.beginPath(); c.rect(-img.width / 2, -img.height, img.width, img.height - 3); c.clip(); }
      if (a.sp.shape.k === 'fish') c.globalAlpha = 0.85;
      c.drawImage(img, -Math.round(img.width / 2), -img.height + 2);
      c.restore();
      if (swim && a.sp.shape.k !== 'fish') { c.fillStyle = PAL.foam; c.fillRect(a.x - 6, a.y - 2, 3, 1); c.fillRect(a.x + 4, a.y - 2, 2, 1); }
    } });
  }
  for (const id of ['rue', 'moose']) {
    const d = G.dogs[id], img = dogSprite(id, d.pose || 'idle', d.frame || 0);
    list.push({ y: d.y, d: () => {
      c.save(); c.translate(Math.round(d.x), Math.round(d.y)); if (d.face < 0) c.scale(-1, 1); c.drawImage(img, -Math.round(img.width / 2), -img.height + 2); c.restore();
      if (id === 'rue' && d.point) { c.fillStyle = PAL.cream; c.fillRect(d.x - 3, d.y - 22, 6, 8); c.fillStyle = PAL.red; c.fillRect(d.x - 1, d.y - 21, 2, 4); c.fillRect(d.x - 1, d.y - 16, 2, 1); }
      if (d.heart > 0) { c.fillStyle = PAL.red; const hy = d.y - 18 - (1.6 - d.heart) * 6; c.fillRect(d.x - 3, hy, 2, 2); c.fillRect(d.x + 1, hy, 2, 2); c.fillRect(d.x - 3, hy + 1, 6, 2); c.fillRect(d.x - 2, hy + 3, 4, 1); c.fillRect(d.x - 1, hy + 4, 2, 1); }
    } });
  }
  list.push({ y: P.y, d: () => c.drawImage(playerSprite(P.dir, P.frame, G.mode === 'camera'), Math.round(P.x - 8), Math.round(P.y - 17)) });
  list.sort((a, b) => a.y - b.y).forEach(o => o.d());
  // time-of-day wash
  const [r, g, b, al] = tintNow();
  if (al > 0.01) { c.fillStyle = 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + al.toFixed(3) + ')'; c.fillRect(vx, vy, vw, vh); }
  c.restore();
}
function render() {
  if (G.mode === 'title') { renderTitle(); return; }
  if (!G.map) return;
  const P = G.player;
  if (G.cam && (G.mode === 'camera' || (G.mode === 'sheet' && sheetPrevMode === 'camera') || G.mode === 'dialog' && dlgPrevMode === 'camera')) {
    const V = camView();
    sctx.fillStyle = '#000'; sctx.fillRect(0, 0, SWID, SHEI);
    drawWorld(sctx, V.x, V.y, V.w, V.h, G.cam.z);
    ctx.drawImage(scene, 0, 0);
    drawViewfinder();
  } else {
    G.camX = clamp(P.x - SWID / 2, 0, MW * TS - SWID); G.camY = clamp(P.y - 8 - SHEI / 2, 0, MH * TS - SHEI);
    drawWorld(ctx, G.camX, G.camY, SWID, SHEI, 1);
  }
  if (G.flashT > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (G.flashT * 6).toFixed(2) + ')'; ctx.fillRect(0, 0, SWID, SHEI); }
  if (G.fade > 0) { ctx.fillStyle = 'rgba(15,18,32,' + Math.min(1, G.fade).toFixed(2) + ')'; ctx.fillRect(0, 0, SWID, SHEI); }
}
function drawViewfinder() {
  const C = G.cam, c = ctx;
  c.strokeStyle = 'rgba(239,228,200,.9)'; c.lineWidth = 1;
  const L = 14; for (const [x, y, sx, sy] of [[4, 4, 1, 1], [235, 4, -1, 1], [4, 155, 1, -1], [235, 155, -1, -1]]) { c.beginPath(); c.moveTo(x + 0.5, y + 0.5 + L * sy); c.lineTo(x + 0.5, y + 0.5); c.lineTo(x + 0.5 + L * sx, y + 0.5); c.stroke(); }
  c.strokeStyle = 'rgba(239,228,200,.22)'; c.beginPath(); c.moveTo(80.5, 10); c.lineTo(80.5, 150); c.moveTo(160.5, 10); c.lineTo(160.5, 150); c.moveTo(10, 53.5); c.lineTo(230, 53.5); c.moveTo(10, 106.5); c.lineTo(230, 106.5); c.stroke();
  c.strokeStyle = 'rgba(182,66,58,.95)'; c.beginPath(); c.moveTo(114, 80.5); c.lineTo(126, 80.5); c.moveTo(120.5, 74); c.lineTo(120.5, 86); c.stroke();
  // breath meter
  const bm = breathMax(), hT = C.holding ? C.holdT : 0;
  const frac = clamp(1 - hT / (bm + 1), 0, 1);
  c.fillStyle = 'rgba(15,18,32,.6)'; c.fillRect(8, 136, 60, 6);
  c.fillStyle = hT > bm ? PAL.red : hT > 0.5 ? '#8fd18f' : PAL.cream; c.fillRect(9, 137, 58 * frac, 4);
  const lbl = hT > bm ? 'SHAKY: release!' : hT > 0.5 ? 'STEADY: release to shoot' : C.holding ? 'breathe…' : 'hold A to steady';
  const parts = [LENSES[Math.min(S.cam.zoom ?? S.lens, S.lens)].n];
  if (S.concepts.shutter) parts.push(S.cam.shutter === 'fast' ? '1/2000' : '1/60');
  if (S.concepts.aperture) parts.push(S.cam.aperture === 'wide' ? 'f/2.8' : 'f/11');
  if (S.concepts.iso) parts.push('ISO ' + (S.cam.iso === 'high' ? 3200 : 100));
  const txt = parts.join(' · ');
  if ($('camInfo').textContent !== txt) $('camInfo').textContent = txt;
  if ($('camBreath').textContent !== lbl) { $('camBreath').textContent = lbl; $('camBreath').className = hT > bm ? 'bad' : hT > 0.5 ? 'good' : ''; }
}
let titleT = 0;
function renderTitle() {
  const c = ctx, t = titleT;
  // flat woodblock sky bands
  const bands = ['#e9d9b8', '#ecd3a8', '#efc89a', '#f0bc8c'];
  bands.forEach((b, i) => { c.fillStyle = b; c.fillRect(0, i * 22, SWID, 22); });
  c.fillStyle = PAL.red; c.beginPath(); c.arc(190, 74, 17, 0, 7); c.fill();
  // Sawtooth ridge
  c.fillStyle = PAL.prussian; c.beginPath(); c.moveTo(0, 110);
  const peaks = [[0, 95], [20, 70], [34, 84], [52, 52], [66, 76], [80, 60], [96, 82], [116, 46], [130, 72], [148, 58], [166, 80], [186, 62], [204, 84], [222, 70], [240, 88], [240, 110]];
  for (const [x, y] of peaks) c.lineTo(x, y); c.closePath(); c.fill();
  c.fillStyle = PAL.snow; for (const [x, y] of [[52, 52], [116, 46], [148, 58], [186, 62], [80, 60]]) { c.beginPath(); c.moveTo(x - 6, y + 8); c.lineTo(x, y); c.lineTo(x + 6, y + 8); c.lineTo(x + 2, y + 6); c.lineTo(x - 1, y + 9); c.closePath(); c.fill(); }
  c.fillStyle = PAL.indigo; c.fillRect(0, 108, SWID, 52);
  // the wave
  for (let k = 0; k < 3; k++) {
    const ox = ((t * 10 + k * 90) % 330) - 60, oy = 120 + k * 9;
    c.fillStyle = PAL.blue; c.beginPath(); c.moveTo(ox - 40, 160); c.quadraticCurveTo(ox - 10, oy - 22, ox + 18, oy - 26); c.quadraticCurveTo(ox + 36, oy - 24, ox + 32, oy - 10); c.quadraticCurveTo(ox + 22, oy - 18, ox + 14, oy - 8); c.lineTo(ox + 40, 160); c.closePath(); c.fill();
    c.fillStyle = PAL.foam; for (let f = 0; f < 5; f++) { c.beginPath(); c.arc(ox + 14 + f * 4, oy - 25 + Math.sin(t * 3 + f) * 1.2 + (f > 2 ? (f - 2) * 3 : 0), 2, 0, 7); c.fill(); }
  }
  // little silhouettes of the dogs on a ridge
  c.drawImage(dogSprite('moose', 'idle', 0), 18, 96); c.drawImage(dogSprite('rue', 'alert', 0), 36, 99);
  c.drawImage(playerSprite(1, 0, true), 2, 92);
  titleT += 1 / 60;
}

/* ================= main loop ================= */
let last = performance.now(), acc = 0, hudT = 0, saveT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (document.hidden) return;
  pollPad(); readInput(); G.tick++;
  G.flashT = Math.max(0, G.flashT - dt); G.fade = Math.max(0, G.fade - dt * 2);
  switch (G.mode) {
    case 'play': updatePlayer(dt); break;
    case 'camera': updateCamera(dt); break;
    case 'dialog': dlgUpdate(dt); break;
    case 'sheet': sheetUpdate(); break;
    case 'espresso': updateEspresso(dt); break;
    case 'title': if (hit(K.A) || hit(K.MENU)) startFromTitle(); break;
  }
  if (G.map && G.mode !== 'title') {
    const live = G.mode === 'play' || G.mode === 'camera' || G.mode === 'dialog';
    if (live) { updateWind(dt); updateAnimals(dt); updateDogs(dt); S.playSec += dt; }
    hudT -= dt; if (hudT <= 0) { hudT = 1; updateHud(); if (tod() !== G.lastTod) populate(); }
    saveT -= dt; if (saveT <= 0) { saveT = 20; saveNow(); }
  }
  render();
}

/* ================= title / boot ================= */
function showTitle() {
  G.mode = 'title'; $('title').classList.add('show'); $('hud').classList.remove('show');
  const has = !!store.load();
  $('tContinue').style.display = has ? '' : 'none';
  $('tNew').textContent = has ? 'New game' : 'Start';
}
function startFromTitle(newGame) {
  AU.init();
  const saved = store.load();
  $('title').classList.remove('show'); $('hud').classList.add('show');
  if (saved && !newGame) { S = Object.assign(fresh(), saved); S._resume = true; G.mode = 'play'; loadRegion(S.region); toast('Welcome back. ' + clockStr()); return; }
  S = fresh(); store.save(); G.mode = 'play'; loadRegion('foothills');
  say(['Boise, Idaho.', 'You\'ve just been hired as a freelance wildlife photographer for the Foothills Ledger, a small paper with a big readership of bird people.', 'Your crew: Moose, a big brown dog with a nose like a bloodhound, and Rue, a sharp little dog who points at anything that breathes.', 'Your editor is Isabel. Yes, your wife. She runs the Ledger, and she is waiting at the office just up the trail from your truck.'], null, () => {
    const night = tod() === 'night' ? ['"Also, it\'s ' + clockStr() + '. The deer are out, but the light is terrible. Your camp is just west of the truck if you\'d rather sleep until dawn."'] : [];
    say(['"Morning, photographer. Here\'s how this works: I give you assignments, you bring me pictures, and nobody gets eaten."', ASSIGN[0].brief, ...night, 'Tip: walk into the sage and watch Rue. When she points, something\'s nearby.'], 'Isabel', () => { S.flags.intro = true; saveNow(); updateHud(); });
  });
}
$('tContinue').addEventListener('click', (e) => { e.stopPropagation(); startFromTitle(false); });
$('tNew').addEventListener('click', (e) => {
  e.stopPropagation();
  if (store.load() && !$('tNew').dataset.armed) { $('tNew').dataset.armed = '1'; $('tNew').textContent = 'Tap again: erases save'; setTimeout(() => { delete $('tNew').dataset.armed; $('tNew').textContent = 'New game'; }, 2500); return; }
  startFromTitle(true);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && G.map) saveNow(); else last = performance.now(); });
window.addEventListener('pagehide', () => { if (G.map) saveNow(); });

/* ================= layout (Duo-aware) ================= */
function place(id, x, y, w, h) { const e = $(id).style; e.left = x + 'px'; e.top = y + 'px'; e.width = w + 'px'; if (h != null) e.height = h + 'px'; }
function layout() {
  const W = innerWidth, H = innerHeight, pr = $('probe').getBoundingClientRect();
  const st = pr.top, sb = H - pr.bottom, sl = pr.left, sr = W - pr.right;
  const wide = W > H * 1.08;
  document.body.classList.toggle('wide', wide);
  let seg = null;
  try { const s = window.viewport && window.viewport.segments; if (s && s.length === 2 && Math.abs(s[0].x - s[1].x) < 2) seg = { y: s[0].height, gap: s[1].y - s[0].height }; } catch (e) {}
  if (!wide) {
    const big = W >= 560, split = seg ? seg.y : Math.round(big ? H * 0.5 : st + (H - st - sb) * 0.54), gap = seg ? seg.gap : 0;
    document.body.classList.toggle('split', big || !!seg);
    const top = st + 6, bottom = split - (big ? 14 : 8), pad = 7;
    const sc = Math.min((W - sl - sr - 16 - pad * 2) / SWID, (bottom - top - pad * 2) / SHEI);
    const lw = Math.floor(SWID * sc), lh = Math.floor(SHEI * sc), sw = lw + pad * 2, sh = lh + pad * 2;
    place('screen', Math.round((W - sw) / 2), Math.round(top + (bottom - top - sh) / 2), sw, sh);
    place('hinge', 0, split + gap / 2, W, 1);
    const y0 = split + gap + (big ? 10 : 4), y1 = H - sb - 6, ch = y1 - y0, cw = W - sl - sr;
    const D = Math.min(cw * 0.4, ch * 0.6, 210), cy = y0 + ch * 0.44;
    place('dpad', sl + cw * 0.25 - D / 2, cy - D / 2, D, D);
    const Bd = Math.min(D * 0.44, 86), ax = sl + cw * 0.82, bx = ax - Bd * 1.3;
    place('bA', ax - Bd / 2, cy - Bd * 0.38 - Bd / 2, Bd, Bd); place('bB', bx - Bd / 2, cy + Bd * 0.38 - Bd / 2, Bd, Bd);
    const pw = Math.min(D * 0.42, 84), ph = 30, py = Math.min(y0 + ch * 0.84, y1 - ph - 4);
    place('bCam', W / 2 - pw - 8, py, pw, ph); place('bMenu', W / 2 + 8, py, pw, ph);
  } else {
    document.body.classList.remove('split');
    const top = st + 6, bottom = H - sb - 6, pad = 7, minWing = Math.min(200, W * 0.22);
    const sc = Math.min((W - sl - sr - minWing * 2 - pad * 2) / SWID, (bottom - top - pad * 2) / SHEI);
    const lw = Math.floor(SWID * sc), lh = Math.floor(SHEI * sc), sw = lw + pad * 2, sh = lh + pad * 2;
    const sx = Math.round((W - sw) / 2), sy = Math.round(top + (bottom - top - sh) / 2);
    place('screen', sx, sy, sw, sh);
    const wingL = sx - sl, wingR = W - sr - sx - sw, cy = H * 0.54;
    const D = Math.min(wingL * 0.8, H * 0.42, 210), dcx = sl + wingL / 2;
    place('dpad', dcx - D / 2, cy - D / 2, D, D);
    const Bd = Math.min(wingR * 0.34, D * 0.46, 86), rc = sx + sw + wingR / 2, ax = rc + Bd * 0.6, bx = rc - Bd * 0.6;
    place('bA', ax - Bd / 2, cy - Bd * 0.38 - Bd / 2, Bd, Bd); place('bB', bx - Bd / 2, cy + Bd * 0.38 - Bd / 2, Bd, Bd);
    const pw = Math.min(wingL * 0.6, 84), ph = 30;
    place('bCam', dcx - pw / 2, H - sb - ph - 14, pw, ph); place('bMenu', rc - pw / 2, H - sb - ph - 14, pw, ph);
  }
  // screen-relative font size for the overlay text
  const sw = $('screen').getBoundingClientRect().width;
  document.documentElement.style.setProperty('--fs', Math.max(11, Math.min(17, sw / 26)) + 'px');
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 150));
try { if (window.viewport && window.viewport.addEventListener) window.viewport.addEventListener('segmentschange', layout); } catch (e) {}

/* ================= offline app ================= */
if (!window.claude && (location.protocol === 'https:' || location.hostname === 'localhost') && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

layout(); showTitle(); requestAnimationFrame(frame);
window.__fn = { G, get S() { return S; }, K, setKeys: (m) => { keyMask = m; }, loadRegion, populate, takePhoto, enterCamera, SPECIES, afterPhoto };
})();
