// ---------- Art: Hokusai-flavoured procedural pixel art ----------
const PAL = {
  ink: '#1b1d2a', indigo: '#22324f', prussian: '#27476a', blue: '#3f6f94', sky: '#8fb6c9', foam: '#eef0e6',
  cream: '#efe4c8', paper: '#e6d8b4', sage: '#8c9a72', sage2: '#a6b088', grass: '#7f9a5e', grass2: '#94ad6c',
  tall: '#5c7c46', tall2: '#6f9154', pine: '#2c5546', pine2: '#3d6e57', rock: '#8b8a86', rock2: '#b5b0a6',
  dirt: '#c6aa7c', dirt2: '#ab8f62', sand: '#dcc79c', snow: '#f3f1ea', snow2: '#d5dbe2', cliff: '#7a5e48', cliff2: '#9c7c5e',
  basalt: '#4a4048', basalt2: '#645a62', red: '#b6423a', ochre: '#c9a35a', flower: '#d8b04a', flower2: '#e6e0d0'
};
const T = { GRASS: 0, TALL: 1, TREE: 2, ROCK: 3, WATER: 4, PATH: 5, SAGE: 6, SAND: 7, SNOW: 8, FLOWER: 9, CLIFF: 10, CAMP: 11, SIGN: 12, BURROW: 13, BRIDGE: 14, OFFICE: 15, SHALLOW: 16 };
const SOLID = new Set([T.TREE, T.ROCK, T.WATER, T.CLIFF, T.CAMP, T.SIGN, T.OFFICE]);

function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function hash2(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) >>> 0; h = (h ^ (h >>> 13)) * 1274126177 >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// Outline non-transparent pixels with ink (the woodblock key-line)
function outline(c, col = PAL.ink) {
  const x = c.getContext('2d'), w = c.width, h = c.height, d = x.getImageData(0, 0, w, h), s = d.data;
  const a = (i, j) => (i < 0 || j < 0 || i >= w || j >= h) ? 0 : s[(j * w + i) * 4 + 3];
  const pts = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!a(i, j) && (a(i - 1, j) || a(i + 1, j) || a(i, j - 1) || a(i, j + 1))) pts.push(i, j);
  x.fillStyle = col; for (let k = 0; k < pts.length; k += 2) x.fillRect(pts[k], pts[k + 1], 1, 1);
  return c;
}
function px(x, c, X, Y, W = 1, H = 1) { x.fillStyle = c; x.fillRect(X | 0, Y | 0, W, H); }

// ---------- tiles ----------
const tileCache = new Map();
function tileImg(type, variant, frame, region) {
  const key = type + ':' + variant + ':' + frame + ':' + region.id;
  let c = tileCache.get(key); if (c) return c;
  c = mkCanvas(16, 16); const x = c.getContext('2d'); const r = rng(variant * 977 + type * 31 + 7);
  const basalt = region.id === 'snake' || region.id === 'hells';
  const ground = (col, col2, n) => { px(x, col, 0, 0, 16, 16); for (let i = 0; i < n; i++) px(x, col2, (r() * 16) | 0, (r() * 16) | 0, 1 + ((r() * 2) | 0), 1); };
  switch (type) {
    case T.GRASS: ground(PAL.grass, PAL.grass2, 10); break;
    case T.SAGE: ground(PAL.sage2, PAL.sage, 6); for (let i = 0; i < 2; i++) { const sx = 2 + r() * 10, sy = 3 + r() * 9; px(x, PAL.sage, sx, sy + 1, 4, 2); px(x, '#6d7a5a', sx + 1, sy, 2, 1); px(x, '#5d6a4c', sx, sy + 3, 4, 1); } break;
    case T.TALL: {
      ground(PAL.grass, PAL.grass2, 4);
      const sway = frame % 2;
      for (let i = 0; i < 7; i++) { const bx = (i * 2.3 + r() * 2) | 0, bh = 6 + r() * 6; for (let k = 0; k < bh; k++) px(x, k < 2 ? PAL.tall2 : PAL.tall, bx + (k > bh - 4 ? (sway ? 1 : 0) : 0), 15 - k, 1, 1); }
      break;
    }
    case T.FLOWER: ground(PAL.grass, PAL.grass2, 6); for (let i = 0; i < 4; i++) { const fx = 1 + r() * 13, fy = 1 + r() * 13; px(x, i % 2 ? PAL.flower : PAL.flower2, fx, fy, 2, 2); px(x, PAL.red, fx, fy, 1, 1); } break;
    case T.PATH: case T.CAMP: case T.SIGN: case T.OFFICE: ground(PAL.dirt, PAL.dirt2, 12); break;
    case T.SAND: ground(PAL.sand, PAL.dirt, 8); break;
    case T.SNOW: ground(PAL.snow, PAL.snow2, 8); break;
    case T.BURROW: ground(PAL.sage2, PAL.sage, 4); px(x, PAL.dirt2, 3, 8, 10, 5); px(x, PAL.dirt, 4, 7, 8, 2); px(x, PAL.ink, 6, 10, 5, 3); break;
    case T.TREE: {
      ground(region.base === 'sage' ? PAL.sage2 : PAL.grass, PAL.grass2, 4);
      // layered pine in woodblock blues/greens
      px(x, PAL.dirt2, 7, 12, 2, 4);
      const tiers = [[1, 10, 14], [3, 6, 10], [5, 2, 6]];
      for (const [w0, y0, w1] of tiers) for (let k = 0; k < 5; k++) { const w = Math.round(w1 - (w1 - w0) * (k / 4)); px(x, k < 2 ? PAL.pine : PAL.pine2, 8 - w / 2, y0 + 4 - k, w, 1); }
      px(x, PAL.pine, 7, 0, 2, 2);
      break;
    }
    case T.ROCK: {
      ground(region.base === 'sage' ? PAL.sage2 : PAL.grass, PAL.grass2, 3);
      const rc = basalt ? PAL.basalt : PAL.rock, rc2 = basalt ? PAL.basalt2 : PAL.rock2;
      px(x, rc, 2, 6, 12, 8); px(x, rc, 4, 4, 8, 2); px(x, rc2, 4, 5, 6, 2); px(x, rc2, 3, 7, 3, 2); px(x, PAL.ink, 2, 13, 12, 1);
      break;
    }
    case T.CLIFF: {
      const a = basalt ? PAL.basalt : PAL.cliff, b = basalt ? PAL.basalt2 : PAL.cliff2;
      px(x, a, 0, 0, 16, 16);
      for (let i = 0; i < 4; i++) px(x, b, (r() * 12) | 0, i * 4 + 1, 3 + ((r() * 5) | 0), 1);
      if (basalt) for (let i = 0; i < 4; i++) px(x, PAL.ink, i * 4 + 1, 0, 1, 16); // columnar basalt
      else for (let i = 0; i < 3; i++) px(x, PAL.ink, (r() * 16) | 0, (r() * 16) | 0, 1, 3);
      if (region.snow && variant % 3 === 0) px(x, PAL.snow, 0, 0, 16, 3);
      break;
    }
    case T.WATER: case T.SHALLOW: {
      const deep = type === T.WATER;
      px(x, deep ? PAL.prussian : PAL.blue, 0, 0, 16, 16);
      // Hokusai curls drifting with frame
      const o = frame * 4;
      for (let k = 0; k < 2; k++) {
        const wx = ((variant * 5 + k * 8 + o) % 16), wy = 3 + k * 8;
        px(x, deep ? PAL.blue : PAL.sky, wx, wy, 5, 1); px(x, PAL.foam, (wx + 4) % 16, wy - 1, 2, 1); px(x, PAL.foam, (wx + 5) % 16, wy, 1, 1);
      }
      if (!deep) for (let i = 0; i < 3; i++) px(x, PAL.sand, (r() * 16) | 0, (r() * 16) | 0, 1, 1);
      break;
    }
    case T.BRIDGE: px(x, PAL.prussian, 0, 0, 16, 16); for (let i = 0; i < 4; i++) { px(x, PAL.dirt2, 0, i * 4, 16, 3); px(x, PAL.ink, 0, i * 4 + 3, 16, 1); } break;
  }
  tileCache.set(key, c);
  return c;
}

// Objects drawn on top of tiles (taller than a tile)
const objCache = new Map();
function campImg() {
  if (objCache.has('camp')) return objCache.get('camp');
  const c = mkCanvas(20, 18), x = c.getContext('2d');
  // canvas tent in ochre with red seal flag
  for (let k = 0; k < 12; k++) px(x, k % 3 ? PAL.ochre : '#b38c45', 10 - k * 0.75, 4 + k, 1 + k * 1.5, 1);
  px(x, PAL.ink, 9, 9, 2, 7); px(x, PAL.dirt2, 2, 16, 16, 1);
  px(x, PAL.dirt2, 9, 0, 1, 5); px(x, PAL.red, 10, 0, 4, 2);
  outline(c); objCache.set('camp', c); return c;
}
function signImg() {
  if (objCache.has('sign')) return objCache.get('sign');
  const c = mkCanvas(14, 16), x = c.getContext('2d');
  px(x, PAL.dirt2, 6, 6, 2, 10); px(x, PAL.ochre, 1, 1, 12, 7); px(x, PAL.dirt2, 2, 3, 10, 1); px(x, PAL.dirt2, 2, 5, 8, 1);
  outline(c); objCache.set('sign', c); return c;
}
function officeImg() {
  if (objCache.has('office')) return objCache.get('office');
  const c = mkCanvas(34, 30), x = c.getContext('2d');
  px(x, '#d9cbb0', 3, 12, 28, 16); for (let i = 0; i < 9; i++) px(x, PAL.red, 1 + i * 0.5, 12 - i, 32 - i, 1);
  px(x, PAL.prussian, 6, 17, 6, 5); px(x, PAL.prussian, 22, 17, 6, 5); px(x, PAL.dirt2, 14, 19, 6, 9);
  px(x, PAL.cream, 8, 13, 18, 3); px(x, PAL.ink, 10, 14, 14, 1);
  outline(c); objCache.set('office', c); return c;
}

// ---------- characters ----------
function drawQuad(sp, pose, frame) {
  const s = sp, L = s.len, H = s.h, LG = s.leg;
  const top = 8 + (s.antler || s.horn ? 4 : 0);
  const W = L + s.head + 10, Hh = top + H + LG + 3;
  const c = mkCanvas(W, Hh), x = c.getContext('2d');
  const bx = 2 + (s.tail === 'bushy' || s.tail === 'long' ? 3 : 1), by = top + (pose === 'stot' ? -3 : 0);
  const ground = top + H + LG;
  // legs
  const legCol = s.dark;
  const lp = pose === 'run' || pose === 'sprint' || pose === 'stot' ? [0, 2, -2, 1] : pose === 'walk' ? [frame ? 1 : -1, frame ? -1 : 1, 0, 0] : [0, 0, 0, 0];
  const legX = [bx + 1, bx + 3, bx + L - 4, bx + L - 2];
  if (pose !== 'stand') for (let i = 0; i < 4; i++) {
    const tuck = pose === 'stot' ? 3 : 0, stretch = pose === 'sprint' ? (i < 2 ? -2 : 2) : 0;
    px(x, i % 2 ? s.col : legCol, legX[i] + lp[(i + frame) % 4] * (frame ? 1 : -1) + stretch, by + H - 1, s.low ? 2 : 1, LG - tuck + 1);
    px(x, PAL.ink, legX[i] + lp[(i + frame) % 4] * (frame ? 1 : -1) + stretch, by + H + LG - tuck, s.low ? 2 : 1, 1);
  }
  // body
  if (pose === 'stand' || pose === 'upright') {
    // upright (bear standing / marmot sentry)
    const ux = bx + L / 2 - H / 2;
    px(x, s.col, ux, ground - L, H, L - LG / 2); px(x, s.col2, ux + 1, ground - L + 3, H - 2, L - LG - 2);
    px(x, s.dark, ux, ground - LG, 2, LG); px(x, s.dark, ux + H - 2, ground - LG, 2, LG);
    px(x, s.col, ux + 1, ground - L - s.head + 1, s.head, s.head); px(x, s.dark, ux + s.head - 1, ground - L - 1, 2, 2);
    if (s.ears) { px(x, s.col, ux + 1, ground - L - s.head, 1, 1); px(x, s.col, ux + s.head - 1, ground - L - s.head, 1, 1); }
    return outline(c);
  }
  const bodyH = s.bulky ? H + 1 : H;
  px(x, s.col, bx, by + 1, L, bodyH - 1); px(x, s.col, bx + 1, by, L - 2, 1);
  px(x, s.col2, bx + 2, by + bodyH - 2, L - 4, 2);
  if (s.bell) px(x, s.dark, bx + L - 3, by - 2, 3, 3); // moose shoulder hump
  if (s.mane) px(x, s.mane, bx + L - 4, by, 4, bodyH);
  if (s.stripe) px(x, '#f2efe6', bx + L - 5, by, 6, 1);
  if (s.rump) px(x, s.col2, bx, by + 1, 2, bodyH - 2);
  // tail
  if (s.tail === 'black') { px(x, s.col2, bx - 1, by + 1, 1, 3); px(x, s.dark, bx - 1, by + 3, 1, 1); }
  else if (s.tail === 'bushy') px(x, s.col, bx - 3, by + (pose === 'run' ? 0 : 2), 3, 3);
  else if (s.tail === 'long') px(x, s.col, bx - 3, by + bodyH - 2, 3, 1);
  else if (s.tail === 'short') px(x, s.col, bx - 1, by + 1, 1, 2);
  // neck + head
  let hx = bx + L - 1, hy;
  const headUp = ['alert', 'howl', 'bugle', 'whistle', 'bob', 'call'].includes(pose), headDown = ['graze', 'forage', 'browse', 'dig', 'hay'].includes(pose);
  if (headDown) { px(x, s.col, hx - 1, by + 1, 2, H + LG - 3); hy = ground - s.head; hx += 0; }
  else { const nk = s.neck + (headUp ? 2 : 0); px(x, s.col, hx - 1, by - nk + 1, 2 + (s.neck > 3 ? 1 : 0), nk + 1); hy = by - nk - s.head + 2; }
  const hw = s.head + 1;
  px(x, s.col, hx, hy, hw, s.head); px(x, s.dark, hx + hw - 1, hy + s.head - 2, 1, 1);
  if (pose === 'howl' || pose === 'bugle') { px(x, s.col, hx + 1, hy - 2, s.head - 1, 2); px(x, PAL.ink, hx + hw - 1, hy - 2, 1, 1); }
  px(x, PAL.ink, hx + hw - 3, hy + 1, 1, 1); // eye
  if (s.beard) px(x, '#ffffff', hx + hw - 2, hy + s.head, 2, 2);
  // ears
  if (s.ears === 'big') { px(x, s.col, hx - 1, hy - 3, 2, 3); px(x, s.col, hx + 1, hy - 3, 1, 2); }
  else if (s.ears === 'pointed') { px(x, s.col, hx, hy - 2, 1, 2); px(x, s.col, hx + 2, hy - 2, 1, 2); }
  else if (s.ears === 'med') px(x, s.col, hx, hy - 1, 2, 1);
  else if (s.ears === 'round') { px(x, s.col, hx, hy - 1, 1, 1); px(x, s.col, hx + 2, hy - 1, 1, 1); }
  // antlers / horns
  const ac = '#e8dcc0';
  if (s.antler === 'deer') { px(x, ac, hx, hy - 4, 1, 4); px(x, ac, hx - 2, hy - 5, 3, 1); px(x, ac, hx + 1, hy - 6, 1, 2); }
  if (s.antler === 'elk') { px(x, ac, hx, hy - 7, 1, 7); px(x, ac, hx - 4, hy - 8, 5, 1); px(x, ac, hx - 2, hy - 6, 1, 2); px(x, ac, hx - 4, hy - 10, 1, 3); }
  if (s.antler === 'moose') { px(x, ac, hx - 4, hy - 3, 7, 2); px(x, ac, hx - 4, hy - 5, 1, 2); px(x, ac, hx - 1, hy - 5, 1, 2); px(x, ac, hx + 2, hy - 5, 1, 2); }
  if (s.horn === 'goat') { px(x, PAL.ink, hx, hy - 3, 1, 3); px(x, PAL.ink, hx + 1, hy - 3, 1, 3); }
  if (s.horn === 'pronghorn') { px(x, PAL.ink, hx + 1, hy - 4, 1, 4); px(x, PAL.ink, hx + 2, hy - 2, 1, 1); }
  if (s.horn === 'bighorn') { px(x, '#c8b48a', hx - 2, hy - 2, 4, 2); px(x, '#c8b48a', hx - 3, hy, 2, 3); px(x, '#c8b48a', hx - 2, hy + 3, 2, 1); }
  return outline(c);
}

function drawBird(sp, pose, frame) {
  const s = sp, z = s.sz;
  const flying = pose === 'fly' || pose === 'hover' || pose === 'soar' || pose === 'stoop';
  const W = z * 3 + 6, Hh = z * 2 + (s.legs === 'long' ? z : 4) + 6;
  const c = mkCanvas(W, Hh), x = c.getContext('2d');
  const cx = (W / 2) | 0, cy = (z + 3) | 0;
  if (flying) {
    const up = pose === 'soar' ? 0 : frame ? -1 : 1;
    if (pose === 'stoop') { // tucked dive
      px(x, s.col, cx - 1, cy - z, 3, z * 2); px(x, s.dark, cx - 2, cy - z + 2, 1, z); px(x, s.dark, cx + 2, cy - z + 2, 1, z); px(x, s.col2, cx, cy - z + 2, 1, z);
      return outline(c);
    }
    px(x, s.col, cx - z / 2, cy, z, (z / 2) | 0 || 1);
    for (let i = 0; i < z; i++) { const wy = cy + (up * i) / 2; px(x, i > z - 3 ? s.dark : s.col, cx - z / 2 - i, wy, 1, 2); px(x, i > z - 3 ? s.dark : s.col, cx + z / 2 + i, wy, 1, 2); }
    px(x, s.col2, cx - z / 4, cy + 1, z / 2, 1);
    px(x, s.col, cx + z / 2, cy - 2, 3, 3); px(x, PAL.ochre, cx + z / 2 + 3, cy - 1, 1, 1);
    return outline(c);
  }
  // perched / standing
  const bw = Math.max(3, z), bh = Math.max(3, (z * 0.9) | 0);
  const legLen = s.legs === 'long' ? z : 2;
  const by = cy;
  px(x, s.col, cx - bw / 2, by, bw, bh); px(x, s.col2, cx - bw / 2 + 1, by + 1, bw - 2, bh - 1);
  px(x, s.dark, cx - bw / 2 - 1, by + 1, 1, bh); // wing edge
  px(x, s.dark, cx - bw / 2 - 2, by + bh - 1, 2, 1); // tail
  for (let i = 0; i < 2; i++) px(x, PAL.ochre, cx - 1 + i * 2, by + bh, 1, legLen);
  // head
  const hs = s.owl ? Math.max(3, (z * 0.7) | 0) : Math.max(2, (z / 2) | 0);
  let neck = s.legs === 'long' && !s.owl ? z : 0;
  if (pose === 'forage') neck = -1;
  const hx = cx + bw / 2 - hs + 1, hy = by - hs - neck + (pose === 'bob' ? (frame ? 1 : -1) : 0);
  if (neck > 0) px(x, s.col, hx, hy + hs, 2, neck);
  px(x, s.col, hx, hy, hs + 1, hs);
  if (s.cap) px(x, s.cap, hx + 1, hy, hs - 1, 1);
  if (s.owl) { px(x, '#f2e07a', hx + 1, hy + 1, 1, 1); px(x, '#f2e07a', hx + hs - 1, hy + 1, 1, 1); }
  else px(x, PAL.ink, hx + hs - 1, hy + 1, 1, 1);
  const bk = s.beak === 'long' ? 4 : s.beak === 'hook' ? 1 : 2;
  px(x, s.beak === 'long' ? '#5a5048' : PAL.ochre, hx + hs + 1, hy + 1, bk, 1);
  if (s.grouse && pose === 'strut') { // spiky tail fan + white ruff + yellow air sacs
    for (let i = 0; i < 6; i++) px(x, s.dark, cx - bw / 2 - 3 + i, by - 6 + Math.abs(i - 3), 1, 6 - Math.abs(i - 3));
    px(x, '#ffffff', cx, by - 1, bw / 2 + 1, 3); px(x, '#e8c840', cx + 1, by + 1, 2, 1);
  }
  if (s.legs === 'long' && pose === 'dance') { px(x, s.col, cx - bw / 2 - 3, by - 4, 3, 5); px(x, s.col, cx + bw / 2, by - 4, 3, 5); }
  return outline(c);
}

function drawFish(sp, pose, frame) {
  const c = mkCanvas(14, 8), x = c.getContext('2d'), s = sp;
  const col = pose === 'spawn' ? '#d8402e' : s.col;
  px(x, col, 3, 2, 8, 4); px(x, s.col2, 4, 5, 6, 1); px(x, s.head, 10, 2, 3, 4); px(x, PAL.ink, 11, 3, 1, 1);
  px(x, col, 1, 1 + frame, 2, 3); if (pose === 'spawn') px(x, '#e8a080', 5, 1, 3, 1);
  return outline(c, '#1b2a3a');
}

const spriteCache = new Map();
function animalSprite(sp, pose, frame) {
  const key = sp.id + ':' + pose + ':' + frame;
  let c = spriteCache.get(key); if (c) return c;
  const sh = sp.shape;
  c = sh.k === 'quad' ? drawQuad(sh, pose, frame) : sh.k === 'bird' ? drawBird(sh, pose, frame) : drawFish(sh, pose, frame);
  spriteCache.set(key, c); return c;
}

// Dogs share the quadruped drawer
const DOGS = {
  moose: { name: 'Moose', shape: { k: 'quad', len: 10, h: 5, leg: 4, neck: 2, head: 4, col: '#6b4a2f', col2: '#8a6648', dark: '#3a2616', ears: 'med', tail: 'long' } },
  rue: { name: 'Rue', shape: { k: 'quad', len: 8, h: 4, leg: 3, neck: 2, head: 3, col: '#d8b27a', col2: '#efd9b0', dark: '#8a6a42', ears: 'med', tail: 'bushy' } },
};
function dogSprite(id, pose, frame) {
  const key = 'dog:' + id + ':' + pose + ':' + frame;
  let c = spriteCache.get(key); if (c) return c;
  c = drawQuad(DOGS[id].shape, pose, frame); spriteCache.set(key, c); return c;
}

// Player: rookie photographer in a wide-brim hat
function playerSprite(dir, frame, cam) {
  const key = 'pl:' + dir + ':' + frame + ':' + (cam ? 1 : 0);
  let c = spriteCache.get(key); if (c) return c;
  c = mkCanvas(16, 18); const x = c.getContext('2d');
  const skin = '#d9a47a', coat = PAL.prussian, coat2 = PAL.blue, pants = '#4a4038', hat = PAL.ochre, hat2 = '#a98a45';
  const step = frame ? 1 : 0;
  // legs
  if (dir === 1 || dir === 3) { px(x, pants, 6 - step, 13, 2, 4); px(x, pants, 8 + step, 13, 2, 4); }
  else { px(x, pants, 5 + step, 13, 2, 4); px(x, pants, 9 - step, 13, 2, 4); }
  px(x, PAL.ink, 5, 17, 6, 1);
  // body
  px(x, coat, 4, 7, 8, 7); px(x, coat2, 5, 8, 6, 1);
  px(x, PAL.red, 4, 8, 1, 5); // strap
  // head
  px(x, skin, 5, 3, 6, 5);
  if (dir === 0) { px(x, PAL.ink, 6, 5, 1, 1); px(x, PAL.ink, 9, 5, 1, 1); }
  if (dir === 1) px(x, PAL.ink, 10, 5, 1, 1);
  if (dir === 3) px(x, PAL.ink, 5, 5, 1, 1);
  if (dir === 2) px(x, '#5a3e28', 5, 3, 6, 4);
  // hat
  px(x, hat, 2, 3, 12, 1); px(x, hat, 4, 0, 8, 3); px(x, hat2, 4, 2, 8, 1);
  // camera
  if (cam || dir === 0) { px(x, PAL.ink, 6, 9, 4, 3); px(x, '#8fb6c9', 7, 10, 2, 1); }
  else if (dir === 1) px(x, PAL.ink, 10, 9, 3, 3);
  else if (dir === 3) px(x, PAL.ink, 3, 9, 3, 3);
  outline(c); spriteCache.set(key, c); return c;
}

// Small icons
function pawImg() {
  if (objCache.has('paw')) return objCache.get('paw');
  const c = mkCanvas(10, 8), x = c.getContext('2d');
  for (const [a, b] of [[1, 2], [6, 0]]) { px(x, PAL.ink, a, b + 3, 3, 3); px(x, PAL.ink, a, b, 1, 2); px(x, PAL.ink, a + 2, b, 1, 2); }
  objCache.set('paw', c); return c;
}
function flagImg(dir, f) {
  const key = 'flag' + dir + f; if (objCache.has(key)) return objCache.get(key);
  const c = mkCanvas(12, 14), x = c.getContext('2d');
  px(x, PAL.ink, 5, 2, 1, 12);
  const dx = Math.cos(dir), w = 5;
  for (let i = 0; i < w; i++) px(x, i % 2 ? PAL.red : '#d8604a', dx >= 0 ? 6 + i : 4 - i, 2 + (i > 2 && f ? 1 : 0), 1, 3);
  objCache.set(key, c); return c;
}

// Ink-silhouette for unseen guide entries, drawn big on paper
function silhouette(sp, scale) {
  const src = animalSprite(sp, sp.shape.k === 'bird' ? 'perch' : sp.shape.k === 'fish' ? 'swim' : 'idle', 0);
  const c = mkCanvas(src.width * scale, src.height * scale), x = c.getContext('2d');
  x.imageSmoothingEnabled = false; x.drawImage(src, 0, 0, c.width, c.height);
  x.globalCompositeOperation = 'source-in'; x.fillStyle = 'rgba(40,44,60,.82)'; x.fillRect(0, 0, c.width, c.height);
  return c;
}
