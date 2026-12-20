#include "game.h"
#include "world.h"

u8 map[MW * MH];
Burrow burrows[16]; int nBurrows;
Obj objs[12]; int nObjs;
int spawnX, spawnY, curRegion = -1;
u16 palBase[512], palOut[512];
int camX, camY;

static u32 hash2(int x, int y, int s) { u32 h = (u32)x * 374761393u + (u32)y * 668265263u + (u32)s * 2246822519u; h = (h ^ (h >> 13)) * 1274126177u; return h ^ (h >> 16); }
static int hq(int x, int y, int s) { return hash2(x, y, s) >> 16; } // 0..65535
// value noise at Q8 coords, returns 0..65535
static int vnoise(int xq, int yq, int s) {
  int xi = xq >> 8, yi = yq >> 8, xf = xq & 255, yf = yq & 255;
  int sx = xf * xf * (768 - 2 * xf) >> 16, sy = yf * yf * (768 - 2 * yf) >> 16; // smoothstep, Q8
  int a = hq(xi, yi, s), b = hq(xi + 1, yi, s), c = hq(xi, yi + 1, s), d = hq(xi + 1, yi + 1, s);
  int ab = a + (((b - a) * sx) >> 8), cd = c + (((d - c) * sx) >> 8);
  return ab + (((cd - ab) * sy) >> 8);
}
static int fbm(int x, int y, int s) { return (vnoise(x * 256 / 7, y * 256 / 7, s) * 166 + vnoise(x * 256 / 3, y * 256 / 3, s + 9) * 90) >> 8; }

int at(int x, int y) { return (x < 0 || y < 0 || x >= MW || y >= MH) ? T_TREE : map[y * MW + x]; }
static void set(int x, int y, int t) { if (x >= 0 && y >= 0 && x < MW && y < MH) map[y * MW + x] = t; }
static u32 grs;
static int gr(void) { grs ^= grs << 13; grs ^= grs >> 17; grs ^= grs << 5; return grs >> 16; } // 0..65535
static int meander(int i, int base100, int amp, int f1000, int ph1000) {
  int a1 = (i * f1000 + ph1000) * 256 / 6283, a2 = (i * f1000 * 27 / 10 + ph1000 * 2) * 256 / 6283;
  return (base100 * 4096 / 100 + isin(a1) * amp + isin(a2) * amp * 2 / 5 + 2048) >> 12;
}
static int isWaterT(int t) { return t == T_WATER || t == T_SHALLOW; }
static void carve(int x0, int y0, int x1, int y1) {
  int x = x0, y = y0, guard = 0;
  while ((x != x1 || y != y1) && guard++ < 400) {
    if (gr() < 36000 && x != x1) x += x1 > x ? 1 : -1; else if (y != y1) y += y1 > y ? 1 : -1; else x += x1 > x ? 1 : -1;
    int t = at(x, y);
    if (isWaterT(t)) set(x, y, T_BRIDGE); else if (t != T_BRIDGE) set(x, y, T_PATH);
  }
}
static int regionHasHab(int r, int hab) { for (int i = 0; i < 20; i++) if (SPECIES[i].region == r && SPECIES[i].hab == hab) return 1; return 0; }

void gen_region(int r) {
  const Region *R = &REGIONS[r];
  int seed = R->seed; grs = seed * 7919 + 1;
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) {
    int n = fbm(x, y, seed), t;
    if (R->base == 0) t = n > 40632 ? T_GRASS : T_SAGE; else t = n > 43254 ? T_SAGE : T_GRASS;
    if (R->base == 0 && r == 2 && n < 19660) t = T_SAND;
    set(x, y, t);
  }
  if (R->snow) for (int y = 0; y < 6; y++) for (int x = 0; x < MW; x++) if (fbm(x, y, seed + 3) > 29491 - y * 1966) set(x, y, T_SNOW);
  if (R->water == 0) { for (int y = 0; y < MH; y++) { int x = meander(y, 3080, 3, 210, 1300); set(x, y, T_SHALLOW); set(x + 1, y, T_SHALLOW); } }
  else if (R->water == 1) { for (int x = 0; x < MW; x++) { int y = meander(x, 1344, 3, 170, 700); for (int k = -2; k <= 2; k++) set(x, y + k, (k == 2 || k == -2) ? T_SHALLOW : T_WATER); } }
  else if (R->water == 2) {
    for (int x = 0; x < MW; x++) { int y = meander(x, 2432, 1, 200, 2000) ; for (int k = -1; k <= 1; k++) set(x, y + k, k == 1 ? T_SHALLOW : T_WATER); for (int k = 2; k <= 4; k++) if (hq(x, k, seed) > 16384 || k == 2) set(x, y - k, T_CLIFF); }
  } else {
    for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) {
      int dx = ((x * 100 - 2420) * 256) / 900, dy = ((y * 100 - 1344) * 256) / 550;
      int d = ((dx * dx + dy * dy) >> 8) + (((fbm(x, y, seed + 5) - 32768) * 128) >> 16);
      if (d < 192) set(x, y, T_WATER); else if (d < 256) set(x, y, T_SHALLOW); else if (d < 320 && at(x, y) != T_SNOW) set(x, y, T_SAND);
    }
    for (int y = 0; y < 9; y++) { int x = 24 + ((isin(y * 20) * 3 / 2) >> 12); set(x, y, T_SHALLOW); }
  }
  if (R->cliffs) for (int y = 1; y < MH - 6; y++) for (int x = 1; x < MW - 1; x++) {
    int n = fbm(x + 50, y + 50, seed), band;
    if (r == 3) band = y < 9 ? 32768 : 51118;
    else if (r == 4) { int dd = y * 100 - 1344; if (dd < 0) dd = -dd; band = (dd > 700 && dd < 1100) ? 31457 : 52428; }
    else band = 47185;
    if (n > band && !isWaterT(at(x, y))) set(x, y, T_CLIFF);
  }
  memcpy(gnd, map, MW * MH);
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) {
    int t = at(x, y); if (t != T_GRASS && t != T_SAGE && t != T_SNOW && t != T_SAND) continue;
    int q = gr(), n2 = fbm(x + 99, y + 7, seed);
    int nearW = isWaterT(at(x + 1, y)) || isWaterT(at(x - 1, y)) || isWaterT(at(x, y + 1)) || isWaterT(at(x, y - 1));
    int treeP = R->trees * 256 * (n2 > 36044 ? 24 : 6) / 10 * (nearW ? 18 : 10) / 10; // Q16
    if (q < treeP && t != T_SAND) set(x, y, T_TREE);
    else if (q < R->trees * 512 + R->rocks * 256) set(x, y, T_ROCK);
    else if (t != T_SNOW && t != T_SAND && n2 < R->tall * 563 && gr() < 49152) set(x, y, T_TALL);
    else if (t == T_GRASS && gr() < R->flowers * 256) set(x, y, T_FLOWER);
  }
  for (int x = 0; x < MW; x++) { set(x, 0, R->cliffs ? T_CLIFF : T_TREE); set(x, MH - 1, T_TREE); }
  for (int y = 0; y < MH; y++) { if (at(0, y) != T_WATER) set(0, y, T_TREE); if (at(MW - 1, y) != T_WATER) set(MW - 1, y, T_TREE); }
  int sx = MW / 2, sy = MH - 3;
  for (int y = sy - 3; y <= sy + 1; y++) for (int x = sx - 5; x <= sx + 5; x++) if (y > 0 && y < MH - 1) set(x, y, T_PATH);
  int pois[5][2];
  for (int i = 0; i < 5; i++) { pois[i][0] = 4 + gr() * (MW - 8) / 65536; pois[i][1] = 3 + gr() * (MH - 12) / 65536; }
  int px = sx, py = sy - 3;
  for (int i = 0; i < 5; i++) { carve(px, py, pois[i][0], pois[i][1]); px = pois[i][0]; py = pois[i][1]; }
  carve(pois[1][0], pois[1][1], sx - 12, sy - 8); carve(pois[3][0], pois[3][1], sx + 13, sy - 10);
  // burrows
  nBurrows = 0;
  int rockD = regionHasHab(r, HAB_ROCK), openD = regionHasHab(r, HAB_BURROW), tries = 0;
  while (nBurrows < R->burrows && nBurrows < 16 && tries++ < 3000) {
    int x = 2 + gr() * (MW - 4) / 65536, y = 2 + gr() * (MH - 8) / 65536, t = at(x, y);
    if (t != T_SAGE && t != T_GRASS && t != T_SAND && t != T_SNOW) continue;
    int nearRock = 0; for (int k = 0; k < 4; k++) { int tt = at(x + (k == 0) - (k == 1), y + (k == 2) - (k == 3)); if (tt == T_ROCK || tt == T_CLIFF) nearRock = 1; }
    if (nearRock && !rockD) continue; if (!nearRock && !openD) continue;
    if (x > sx - 6 && x < sx + 6 && y > sy - 5) continue;
    set(x, y, T_BURROW); burrows[nBurrows].x = x; burrows[nBurrows].y = y; burrows[nBurrows].rock = nearRock; nBurrows++;
  }
  if (rockD) {
    int made = 0, guard = 0; for (int i = 0; i < nBurrows; i++) made += burrows[i].rock;
    while (made < 4 && nBurrows < 16 && guard++ < 2000) {
      int x = 3 + gr() * (MW - 6) / 65536, y = 3 + gr() * (MH - 10) / 65536, t = at(x, y);
      if (t != T_SAGE && t != T_GRASS && t != T_SNOW) continue;
      set(x + 1, y, T_ROCK); set(x, y, T_BURROW); burrows[nBurrows].x = x; burrows[nBurrows].y = y; burrows[nBurrows].rock = 1; nBurrows++; made++;
    }
  }
  set(sx - 4, sy - 2, T_CAMP); set(sx + 3, sy - 1, T_SIGN); if (R->office) set(sx + 4, sy - 3, T_OFFICE);
  nObjs = 0;
  objs[nObjs++] = (Obj){ (sx - 4) * TS + 8, (sy - 2) * TS + 15, OG_CAMP };
  objs[nObjs++] = (Obj){ (sx + 3) * TS + 8, (sy - 1) * TS + 15, OG_SIGN };
  if (R->office) objs[nObjs++] = (Obj){ (sx + 4) * TS + 8, (sy - 3) * TS + 15, OG_OFFICE };
  for (int i = 0; i < 4; i++) objs[nObjs++] = (Obj){ pois[i][0] * TS + 8, pois[i][1] * TS + 18, 255 }; // 255 = wind flag
  objs[nObjs++] = (Obj){ (sx - 2) * TS + 8, (sy - 3) * TS + 16, 255 };
  spawnX = sx * TS + 8; spawnY = (sy - 1) * TS + 12;
}

/* ---------- tileset + BG streaming (v2: autotiled ground BG1, decor BG2, front BG3) ---------- */
#include "wgfx.h"
#define LW (MW * 2)
#define LH (MH * 2)
#define EW __attribute__((section(".ewram")))
static EW u16 L1[LW * LH], L2[LW * LH], L3[LW * LH];
EW u8 gnd[MW * MH];
static const WGfx *wg;
static int lastTX = -999, lastTY = -999, lastFr = -1, seedCur;
enum { G_WATER, G_SHALLOW, G_SAND, G_PATH, G_SAGE, G_GRASS, G_SNOW, G_CLIFF };
static int gclass(int x, int y) {
  if (x < 0) x = 0; if (y < 0) y = 0; if (x >= MW) x = MW - 1; if (y >= MH) y = MH - 1;
  int t = map[y * MW + x];
  switch (t) {
    case T_WATER: return G_WATER; case T_SHALLOW: return G_SHALLOW; case T_SAND: return G_SAND; case T_PATH: case T_CAMP: case T_SIGN: case T_OFFICE: return G_PATH;
    case T_SAGE: return G_SAGE; case T_GRASS: return G_GRASS; case T_SNOW: return G_SNOW; case T_CLIFF: return G_CLIFF;
    case T_BRIDGE: return gnd[y * MW + x] == T_WATER ? G_WATER : G_SHALLOW;
  }
  int g = gnd[y * MW + x];
  return g == T_SAGE ? G_SAGE : g == T_SNOW ? G_SNOW : g == T_SAND ? G_SAND : G_GRASS;
}
static void put4(u16 *L, int x, int y, const unsigned short *d) {
  if (x < 0 || y < 0 || x >= MW || y >= MH) return;
  int i = (y * 2) * LW + x * 2; L[i] = d[0]; L[i + 1] = d[1]; L[i + LW] = d[2]; L[i + LW + 1] = d[3];
}
static void build_layers(void) {
  static const s8 QX[4] = { -1, 1, -1, 1 }, QY[4] = { -1, -1, 1, 1 };
  memset(L2, 0, sizeof L2); memset(L3, 0, sizeof L3);
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) {
    int S = gclass(x, y), var = -1;
    for (int q = 0; q < 4; q++) {
      int hx = x + QX[q], vy = y + QY[q];
      int ch = gclass(hx, y), cv = gclass(x, vy), cd = gclass(hx, vy);
      u16 e;
      if (S == G_CLIFF) {
        int key = (ch == G_CLIFF) | ((cv == G_CLIFF) << 1) | ((cd == G_CLIFF) << 2) | ((gclass(x, y + 1) == G_CLIFF) << 3);
        e = wg->clut[q * 16 + key];
      } else {
        int X = 8; if (ch > S) X = ch; if (cv > S && (X == 8 || cv > X)) X = cv; if (cd > S && (X == 8 || cd > X)) X = cd;
        int sh;
        if (X == 8) { if (var < 0) var = (fbm(x + 31, y + 17, seedCur) > 36000) ? 1 : 0; sh = var; }
        else { int h = ch == X, v = cv == X; sh = (h && v) ? 3 : h ? 0 : v ? 1 : 2; }
        e = wg->glut[((S * 9 + X) * 4 + q) * 4 + sh];
      }
      L1[(y * 2 + (q >> 1)) * LW + x * 2 + (q & 1)] = e;
    }
  }
  const unsigned short *D = wg->decor;
  // pass 1: ground-level decor and tall-grass fronts
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) {
    int t = map[y * MW + x]; u32 h = hash2(x, y, seedCur + 5);
    switch (t) {
      case T_ROCK: put4(L2, x, y, D + (h & 1 ? DC_ROCK1 : DC_ROCK0)); break;
      case T_TALL: put4(L2, x, y, D + DC_TALLB); put4(L3, x, y, D + DC_TALLF); break;
      case T_FLOWER: put4(L2, x, y, D + (h & 1 ? DC_FLOWER1 : DC_FLOWER0)); break;
      case T_BURROW: put4(L2, x, y, D + DC_BURROW); break;
      case T_BRIDGE: { int v = at(x, y - 1) == T_BRIDGE || at(x, y + 1) == T_BRIDGE || at(x, y - 1) == T_PATH || at(x, y + 1) == T_PATH; if (at(x - 1, y) == T_BRIDGE || at(x + 1, y) == T_BRIDGE) v = 0; put4(L2, x, y, D + (v ? DC_BRIDGEV : DC_BRIDGEH)); } break;
      case T_SAGE: if ((h >> 8 & 255) < 46) put4(L2, x, y, D + ((h >> 4) & 1 ? DC_BUSH1 : DC_BUSH0)); else if ((h >> 8 & 255) < 54) put4(L2, x, y, D + DC_PEBBLE); break;
      case T_GRASS: if ((h >> 8 & 255) < 14) put4(L2, x, y, D + DC_TUFT); else if ((h >> 8 & 255) < 18) put4(L2, x, y, D + DC_PEBBLE); break;
      case T_PATH: case T_SAND: if ((h >> 8 & 255) < 12) put4(L2, x, y, D + DC_PEBBLE); break;
      case T_SNOW: if ((h >> 8 & 255) < 8) put4(L2, x, y, D + DC_PEBBLE); break;
    }
  }
  // pass 2: trees (top half goes to the front layer in the cell above)
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) if (map[y * MW + x] == T_TREE) {
    u32 h = hash2(x, y, seedCur + 9); int k = (h >> 3) % wg->ntrees;
    put4(L2, x, y, D + DC_TREE0B + k * 8); put4(L3, x, y - 1, D + DC_TREE0T + k * 8);
    // the canopy covers the cell above: drop its own tall-grass front
  }
}
void load_tileset(int r) {
  wg = &WG[r];
  dma_fill((void *)0x06000000, 0, 32);
  dma_copy((void *)(0x06000000 + 32), wg->anim, wg->nanim * 32);
  dma_copy((void *)(0x06000000 + (1 + wg->nanim) * 32), wg->tiles + 8, (wg->nstatic - 1) * 32);
  for (int i = 0; i < 240; i++) palBase[i] = wg->pal[i];
  seedCur = REGIONS[r].seed; lastTX = -999; lastFr = -1;
  build_layers();
}
static void copy_cell(int tx, int ty) {
  int sx = tx < 0 ? 0 : tx >= LW ? LW - 1 : tx, sy = ty < 0 ? 0 : ty >= LH ? LH - 1 : ty;
  int i = sy * LW + sx, o = (ty & 31) * 32 + (tx & 31);
  VRAM[(0xD000 >> 1) + o] = L1[i]; VRAM[(0xE000 >> 1) + o] = L2[i]; VRAM[(0xE800 >> 1) + o] = L3[i];
}
static void copy_row(int tx0, int ty) { for (int i = 0; i < 31; i++) copy_cell(tx0 + i, ty); }
static void copy_col(int tx, int ty0) { for (int i = 0; i < 21; i++) copy_cell(tx, ty0 + i); }
void draw_world(int force) {
  int tx = camX >> 3, ty = camY >> 3;
  int dx = tx - lastTX, dy = ty - lastTY;
  if (force || dx < -1 || dx > 1 || dy < -1 || dy > 1) { for (int r = 0; r < 21; r++) copy_row(tx, ty + r); }
  else {
    if (dx > 0) copy_col(tx + 30, ty); else if (dx < 0) copy_col(tx, ty);
    if (dy > 0) copy_row(tx, ty + 20); else if (dy < 0) copy_row(tx, ty);
  }
  lastTX = tx; lastTY = ty;
  int fr = (frameCount / 14) & 3;
  if (fr != lastFr && wg->nanim) { lastFr = fr; dma_copy((void *)(0x06000000 + 32), wg->anim + fr * wg->nanim * 8, wg->nanim * 32); }
}
void scroll_world(void) { BGHOFS(1) = camX; BGVOFS(1) = camY; BGHOFS(2) = camX; BGVOFS(2) = camY; BGHOFS(3) = camX; BGVOFS(3) = camY; }
void world_bgcnt(void) {
  BGCNT(1) = (0 << 2) | (26 << 8) | 3; BGCNT(2) = (0 << 2) | (28 << 8) | 2; BGCNT(3) = (0 << 2) | (29 << 8) | 1;
  DISPCNT |= 0x0E00;
}

/* ---------- palette tint ---------- */
static const u8 TINTC[4][4] = { { 31, 21, 15, 41 }, { 0, 0, 0, 0 }, { 28, 13, 10, 51 }, { 2, 3, 8, 128 } }; // r,g,b, alpha/256 (dawn, day, dusk, night)
static int tintKey(int i) { static const int idx[6] = { 3, 0, 1, 1, 2, 3 }; return idx[i]; }
// time-of-day grade: per-channel multiply (Q8) + add (5-bit units). keys: night, dawn, day, dusk
static const s16 GRADE[4][6] = { { 132, 138, 170, 0, 0, 1 }, { 256, 226, 204, 2, 1, 0 }, { 256, 256, 256, 0, 0, 0 }, { 256, 204, 178, 2, 0, 1 } };
static int gradeKey(int i) { static const int idx[6] = { 0, 1, 2, 2, 3, 0 }; return idx[i]; }
void compute_grade(int minutes, int dark, int g[6]) {
  static const int K[6] = { 270, 372, 510, 1020, 1152, 1290 };
  int m = minutes, a, b, ka, kb, i;
  if (m < K[0] || m >= K[5]) { a = 5; b = 0; ka = K[5]; kb = K[0] + 1440; if (m < K[0]) m += 1440; }
  else { for (i = 0; i < 5; i++) if (m < K[i + 1]) break; a = i; b = i + 1; ka = K[a]; kb = K[b]; }
  int t = (m - ka) * 256 / (kb - ka); if (t < 0) t = 0; if (t > 256) t = 256;
  const s16 *A = GRADE[gradeKey(a)], *B = GRADE[gradeKey(b)];
  for (int k = 0; k < 6; k++) g[k] = A[k] + ((B[k] - A[k]) * t >> 8);
  if (dark) for (int k = 0; k < 3; k++) g[k] = g[k] * (256 - dark) >> 8;
}
void apply_tint(int minutes, int dark) {
  int g[6]; compute_grade(minutes, dark, g);
  for (int i = 0; i < 512; i++) {
    if (i >= 240 && i < 256) { palOut[i] = palBase[i]; continue; } // text bank untouched
    u16 c = palBase[i]; int r = c & 31, gg = (c >> 5) & 31, b = (c >> 10) & 31;
    r = (r * g[0] >> 8) + g[3]; gg = (gg * g[1] >> 8) + g[4]; b = (b * g[2] >> 8) + g[5];
    if (r > 31) r = 31; if (gg > 31) gg = 31; if (b > 31) b = 31;
    palOut[i] = r | (gg << 5) | (b << 10);
  }
}
void flush_palette(void) { dma_copy((void *)PAL_BG, palOut, 1024); }

/* ---------- habitat ---------- */
int passableT(int t) { return !(t == T_TREE || t == T_ROCK || t == T_WATER || t == T_CLIFF || t == T_CAMP || t == T_SIGN || t == T_OFFICE); }
int isWater(int t) { return t == T_WATER || t == T_SHALLOW; }
static int adjAny(int tx, int ty, int (*f)(int)) { return f(at(tx + 1, ty)) || f(at(tx - 1, ty)) || f(at(tx, ty + 1)) || f(at(tx, ty - 1)); }
static int isTree(int t) { return t == T_TREE; }
static int isCliff(int t) { return t == T_CLIFF; }
static int isLand(int t) { return passableT(t) && !isWater(t); }
int habitat_ok(int s, int tx, int ty) {
  const Species *sp = &SPECIES[s]; int t = at(tx, ty);
  switch (sp->hab) {
    case HAB_SAGE: return t == T_SAGE || t == T_TALL || t == T_SAND;
    case HAB_GRASS: return t == T_GRASS || t == T_TALL || t == T_FLOWER;
    case HAB_TREE: return isLand(t) && adjAny(tx, ty, isTree);
    case HAB_CLIFF: return (isLand(t) && adjAny(tx, ty, isCliff)) || (t == T_CLIFF && adjAny(tx, ty, isLand));
    case HAB_WATER: return isWater(t);
    case HAB_SHORE: return (isLand(t) && adjAny(tx, ty, isWater)) || t == T_SHALLOW;
  }
  return 0;
}
int can_walk(int s, int tx, int ty) {
  const Species *sp = &SPECIES[s]; int t = at(tx, ty);
  if (sp->swims) return isWater(t);
  if (sp->hab == HAB_CLIFF && t == T_CLIFF) return 1;
  if (s == SP_MOOSE && t == T_SHALLOW) return 1;
  return passableT(t) && !isWater(t) && t != T_BRIDGE;
}
int near_cliff(int tx, int ty) { return at(tx, ty) == T_CLIFF || adjAny(tx, ty, isCliff); }
