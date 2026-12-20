// ---------- World: region generation, animals, dogs ----------
const MW = 44, MH = 32, TS = 16;

function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const s = (t) => t * t * (3 - 2 * t);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * s(xf) + (c - a) * s(yf) + (a - b - c + d) * s(xf) * s(yf);
}
function fbm(x, y, seed) { return vnoise(x / 7, y / 7, seed) * 0.65 + vnoise(x / 3, y / 3, seed + 9) * 0.35; }

function genRegion(R) {
  const r = rng(R.seed * 7919);
  const g = new Uint8Array(MW * MH);
  const at = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH) ? T.TREE : g[y * MW + x];
  const set = (x, y, t) => { if (x >= 0 && y >= 0 && x < MW && y < MH) g[y * MW + x] = t; };
  // base biome
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const n = fbm(x, y, R.seed);
    let t = R.base === 'sage' ? (n > 0.62 ? T.GRASS : T.SAGE) : (n > 0.66 ? T.SAGE : T.GRASS);
    if (R.base === 'sage' && R.id === 'snake' && n < 0.3) t = T.SAND;
    set(x, y, t);
  }
  // snowfields up high
  if (R.snow) for (let y = 0; y < 6; y++) for (let x = 0; x < MW; x++) if (fbm(x, y, R.seed + 3) > 0.45 - y * 0.03) set(x, y, T.SNOW);
  // water features
  const meander = (base, amp, freq, ph) => (i) => Math.round(base + Math.sin(i * freq + ph) * amp + Math.sin(i * freq * 2.7 + ph * 2) * amp * 0.4);
  if (R.water === 'creek') {
    const f = meander(MW * 0.7, 3, 0.21, 1.3);
    for (let y = 0; y < MH; y++) { const x = f(y); set(x, y, T.SHALLOW); set(x + 1, y, T.SHALLOW); }
  } else if (R.water === 'river') {
    const f = meander(MH * 0.42, 3, 0.17, 0.7);
    for (let x = 0; x < MW; x++) { const y = f(x); for (let k = -2; k <= 2; k++) set(x, y + k, Math.abs(k) === 2 ? T.SHALLOW : T.WATER); }
  } else if (R.water === 'canyon') {
    const f = meander(MH * 0.76, 1.5, 0.2, 2);
    for (let x = 0; x < MW; x++) { const y = f(x); for (let k = -1; k <= 1; k++) set(x, y + k, k === 1 ? T.SHALLOW : T.WATER); for (let k = 2; k <= 4; k++) if (hash2(x, k, R.seed) > 0.25 || k === 2) set(x, y - k, T.CLIFF); }
  } else if (R.water === 'lake') {
    const cx = MW * 0.55, cy = MH * 0.42, rx = 9, ry = 5.5;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + (fbm(x, y, R.seed + 5) - 0.5) * 0.5;
      if (d < 0.75) set(x, y, T.WATER); else if (d < 1) set(x, y, T.SHALLOW); else if (d < 1.25 && at(x, y) !== T.SNOW) set(x, y, T.SAND);
    }
    for (let y = 0; y < cy - ry + 1; y++) { const x = Math.round(cx + Math.sin(y * 0.5) * 1.5); set(x, y, T.SHALLOW); }
  }
  // cliffs (mountain blocks / canyon walls)
  if (R.cliffs) for (let y = 1; y < MH - 6; y++) for (let x = 1; x < MW - 1; x++) {
    const n = fbm(x + 50, y + 50, R.seed);
    const band = R.id === 'sawtooth' ? (y < 9 ? 0.5 : 0.78) : R.id === 'hells' ? (Math.abs(y - MH * 0.42) > 7 && Math.abs(y - MH * 0.42) < 11 ? 0.48 : 0.8) : 0.72;
    if (n > band && at(x, y) !== T.WATER && at(x, y) !== T.SHALLOW) set(x, y, T.CLIFF);
  }
  // scatter
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = at(x, y); if (![T.GRASS, T.SAGE, T.SNOW, T.SAND].includes(t)) continue;
    const q = r(), n2 = fbm(x + 99, y + 7, R.seed);
    const nearWater = [at(x + 1, y), at(x - 1, y), at(x, y + 1), at(x, y - 1)].some(v => v === T.WATER || v === T.SHALLOW);
    if (q < R.trees * (n2 > 0.55 ? 2.4 : 0.6) * (nearWater ? 1.8 : 1) && t !== T.SAND) set(x, y, T.TREE);
    else if (q < R.trees * 2 + R.rocks) set(x, y, T.ROCK);
    else if (t !== T.SNOW && t !== T.SAND && n2 < R.tall * 2.2 && r() < 0.75) set(x, y, T.TALL);
    else if (t === T.GRASS && r() < R.flowers) set(x, y, T.FLOWER);
  }
  // border: forest / cliff ring
  for (let x = 0; x < MW; x++) { set(x, 0, R.cliffs ? T.CLIFF : T.TREE); set(x, MH - 1, T.TREE); }
  for (let y = 0; y < MH; y++) { if (at(0, y) !== T.WATER) set(0, y, T.TREE); if (at(MW - 1, y) !== T.WATER) set(MW - 1, y, T.TREE); }
  // spawn area + POIs
  const sx = MW >> 1, sy = MH - 3;
  for (let y = sy - 3; y <= sy + 1; y++) for (let x = sx - 5; x <= sx + 5; x++) if (y > 0 && y < MH - 1) set(x, y, T.PATH);
  // paths: winding trails to points of interest, bridging water
  const pois = [];
  for (let i = 0; i < 5; i++) pois.push([4 + ((r() * (MW - 8)) | 0), 3 + ((r() * (MH - 12)) | 0)]);
  const carve = (x0, y0, x1, y1) => {
    let x = x0, y = y0, guard = 0;
    while ((x !== x1 || y !== y1) && guard++ < 400) {
      if (r() < 0.55 && x !== x1) x += Math.sign(x1 - x); else if (y !== y1) y += Math.sign(y1 - y); else x += Math.sign(x1 - x);
      const t = at(x, y);
      if (t === T.WATER || t === T.SHALLOW) set(x, y, T.BRIDGE);
      else if (t === T.CLIFF && R.id !== 'snake') set(x, y, T.PATH);
      else if (t === T.CLIFF) set(x, y, T.PATH);
      else if (t !== T.BRIDGE) set(x, y, T.PATH);
    }
  };
  let prev = [sx, sy - 3];
  for (const p of pois) { carve(prev[0], prev[1], p[0], p[1]); prev = p; }
  carve(pois[1][0], pois[1][1], sx - 12, sy - 8); carve(pois[3][0], pois[3][1], sx + 13, sy - 10);
  // burrows (open ground, or near rocks for rock-dwellers)
  const burrows = [];
  const rockDwellers = SPECIES.some(s => s.region === R.id && s.hab === 'rock');
  const openDwellers = SPECIES.some(s => s.region === R.id && s.hab === 'burrow');
  let tries = 0;
  while (burrows.length < R.burrows && tries++ < 3000) {
    const x = 2 + ((r() * (MW - 4)) | 0), y = 2 + ((r() * (MH - 8)) | 0);
    const t = at(x, y); if (![T.SAGE, T.GRASS, T.SAND, T.SNOW].includes(t)) continue;
    const nearRock = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => at(x + a, y + b) === T.ROCK || at(x + a, y + b) === T.CLIFF);
    const kind = nearRock ? 'rock' : 'open';
    if (kind === 'rock' && !rockDwellers) continue;
    if (kind === 'open' && !openDwellers) { // make rocks for rock dwellers instead
      continue;
    }
    if (Math.abs(x - sx) < 6 && Math.abs(y - sy) < 5) continue;
    set(x, y, T.BURROW); burrows.push({ x, y, kind });
  }
  // force rock burrows if needed
  if (rockDwellers) {
    let made = burrows.filter(b => b.kind === 'rock').length, guard = 0;
    while (made < 4 && guard++ < 2000) {
      const x = 3 + ((r() * (MW - 6)) | 0), y = 3 + ((r() * (MH - 10)) | 0);
      if (![T.SAGE, T.GRASS, T.SNOW].includes(at(x, y))) continue;
      set(x + 1, y, T.ROCK); set(x, y, T.BURROW); burrows.push({ x, y, kind: 'rock' }); made++;
    }
  }
  // structures
  set(sx - 4, sy - 2, T.CAMP);
  set(sx + 3, sy - 1, T.SIGN);
  if (R.office) set(sx + 4, sy - 3, T.OFFICE);
  // wind flags (decor)
  const flags = [];
  for (let i = 0; i < 4; i++) { const p = pois[i]; flags.push({ x: p[0] * TS + 8, y: p[1] * TS + 6 }); }
  flags.push({ x: (sx - 2) * TS + 8, y: (sy - 3) * TS + 4 });
  return { g, at, set, spawn: { x: sx * TS + 8, y: (sy - 1) * TS + 12 }, burrows, flags, region: R };
}

const passable = (t) => !SOLID.has(t);
const isWater = (t) => t === T.WATER || t === T.SHALLOW;

// ---------- animals ----------
let nextAnimalId = 1;
function habitatOk(map, sp, tx, ty) {
  const t = map.at(tx, ty);
  const adj = (f) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => f(map.at(tx + a, ty + b)));
  switch (sp.hab) {
    case 'sage': return t === T.SAGE || t === T.TALL || t === T.SAND;
    case 'grass': return t === T.GRASS || t === T.TALL || t === T.FLOWER;
    case 'tree': return passable(t) && !isWater(t) && adj(v => v === T.TREE);
    case 'cliff': return (passable(t) && !isWater(t) && adj(v => v === T.CLIFF)) || (t === T.CLIFF && adj(v => passable(v) && !isWater(v)));
    case 'water': return sp.id === 'sockeye' ? t === T.SHALLOW || t === T.WATER : t === T.WATER || t === T.SHALLOW;
    case 'shore': return (passable(t) && !isWater(t) && adj(isWater)) || t === T.SHALLOW;
    default: return false;
  }
}
function canWalk(map, sp, tx, ty) {
  const t = map.at(tx, ty);
  if (sp.swims) return isWater(t);
  if (sp.hab === 'cliff' && t === T.CLIFF) return true;
  if (sp.id === 'moose' && t === T.SHALLOW) return true;
  return passable(t) && !isWater(t) && t !== T.BRIDGE;
}
function makeAnimal(sp, x, y, hiddenAt) {
  return { id: nextAnimalId++, sp, x, y, hx: x, hy: y, state: hiddenAt ? 'hidden' : 'idle', t: 1 + Math.random() * 3, face: Math.random() < 0.5 ? -1 : 1,
    beh: sp.beh[0].id, pose: 'idle', frame: 0, ft: 0, alt: 0, tx: x, ty: y, burrow: hiddenAt || null, alertT: 0, scentT: 0, special: 0 };
}
function poseFor(a) {
  const k = a.sp.shape.k, b = a.beh;
  if (k === 'fish') return b === 'spawn' ? 'spawn' : 'swim';
  if (k === 'bird') {
    if (a.flying) return { hover: 'hover', soar: 'soar', stoop: 'stoop' }[b] || 'fly';
    return { forage: 'forage', dance: 'dance', strut: 'strut', bob: 'bob' }[b] || 'perch';
  }
  if (a.state === 'flee') return { stot: 'stot', sprint: 'sprint' }[b] || 'run';
  if (a.state === 'walk') return 'walk';
  return { graze: 'graze', browse: 'graze', forage: 'graze', dig: 'dig', hay: 'hay', alert: 'alert', whistle: 'upright', stand: 'stand',
    howl: 'howl', bugle: 'bugle', call: 'call', mooses: 'alert', hiss: 'alert', clash: 'alert', sun: 'idle', wade: 'idle', swim: 'walk', play: 'walk', trot: 'walk', climb: 'walk' }[b] || 'idle';
}
function moving(a) { return a.state === 'flee' || a.state === 'walk' || (a.flying && a.beh !== 'hover'); }
function specialBeh(a) { const d = a.sp.beh.find(b => b.id === a.beh); return d && d.special ? d : null; }
