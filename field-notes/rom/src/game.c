#include "game.h"
#include "world.h"

void math_init(void);
/* ================= save ================= */
typedef struct { s16 cx, cy; u8 cw, ch, tod, region, dark, n; struct { u8 spr, pose, frame, flip; s16 x, y; } sub[3]; } Photo;
typedef struct {
  u8 region, dir, lens, concepts, aIndex, aProg, unlocked, done, shutter, aperture, iso, zoom, steady, ration, espUsed, pieces, flags, sound, pad0, pad1;
  s16 px, py; s32 offsetMin, biltongAt; u16 shots, pets;
  u8 stars[20], behs[20], essay[6], pad2[2];
  Photo photo[20];
} Save;
static Save S;
enum { F_INTRO = 1, F_MOOSEMET = 2, F_SCENT = 4, F_RUE = 8, F_SNIFF = 16, F_CAM = 32 };
#define CON_SHUTTER 2
#define CON_APERTURE 4
#define CON_ISO 8

static void save_now(void);

/* ================= time ================= */
static int dayMin(void) { int m = (rtc_minutes() + S.offsetMin) % 1440; return m < 0 ? m + 1440 : m; }
static s32 gameMin(void) { return (s32)(rtc_days() * 1440) + rtc_minutes() + S.offsetMin; }
static int todOf(int m) { int h = m / 60; if (h >= 5 && h < 8) return TOD_DAWN; if (h >= 8 && h < 17) return TOD_DAY; if (h >= 17 && h < 21) return TOD_DUSK; return TOD_NIGHT; }
static int tod(void) { return todOf(dayMin()); }
static const char *todName(int t) { return t == TOD_DAWN ? "dawn" : t == TOD_DAY ? "day" : t == TOD_DUSK ? "dusk" : "night"; }
static char *clockStr(char *p) { int m = dayMin(), h = m / 60, mm = m % 60; int h12 = h % 12 ? h % 12 : 12; p = sfmt_int(p, h12); *p++ = ':'; *p++ = '0' + mm / 10; *p++ = '0' + mm % 10; *p = 0; return scat(p, h < 12 ? " am" : " pm"); }
static void restUntil(int hourMin) { int m = dayMin(); int diff = (hourMin - m + 1440) % 1440; if (diff < 15) diff += 1440; S.offsetMin += diff; S.steady = 0; S.ration = 0; S.espUsed = 0; }

/* ================= entities ================= */
enum { ST_HIDDEN, ST_IDLE, ST_WALK, ST_ALERT, ST_FLEE, ST_GONE };
typedef struct {
  s32 x, y, tx, ty, hx, hy, fx, fy; s16 t, special, alertT, scentT, alt, flightT, respawn;
  u8 sp, state, beh, frame, ft, flip, flying, fa, burrow, slot, active; u32 pointedUntil;
} Animal;
#define MAXA 14
static Animal A[MAXA];
typedef struct { s32 x, y; u8 dir, frame, ft, moving, running; } Player;
static Player P;
typedef struct { s32 x, y; u8 flip, pose, frame, ft; s16 heart, sniffT, pointT; s8 sniffA, pointA; } Dog;
static Dog dogs[2]; // 0 = Moose, 1 = Rue
static s16 trailX[64], trailY[64]; static int trailN;
static int windA = 40, windTarget = 40, windT = 1800;
static int spBank[20];            // OBJ palette bank per species for current region
static u8 mode, prevMode;
enum { M_TITLE, M_PLAY, M_CAMERA, M_DIALOG, M_MENU, M_PHOTO, M_GUIDE, M_ENTRY, M_ESPRESSO, M_ESSAY, M_END };
static u8 lastTod;
static int hudDirty = 1, scentToastT;
static int toastT; static const char *toastMsg;
static void toast(const char *m) { toastMsg = m; toastT = 150; hudDirty = 1; }

/* OBJ tile layout */
#define TILE_PLAYER 0
#define TILE_DOG0 8
#define TILE_DOG1 24
#define TILE_STATIC 32
#define TILE_ANIM 192
#define TILE_NEEDLE 960
static u16 ogBase[64];
static s32 slotKey[16];
static const u8 OBJW[3][4] = { { 8, 16, 32, 64 }, { 16, 32, 32, 64 }, { 8, 8, 16, 32 } }, OBJH[3][4] = { { 8, 16, 32, 64 }, { 8, 8, 16, 32 }, { 16, 32, 32, 64 } };

static void load_static_gfx(void) {
  int t = TILE_STATIC;
  for (int i = 0; i < OG_NEEDLE0; i++) { ogBase[i] = t; dma_copy((void *)(0x06010000 + t * 32), OBJGFX[i].tiles, OBJGFX[i].ntiles * 32); t += OBJGFX[i].ntiles; }
  for (int i = 0; i < 16; i++) palBase[256 + 3 * 16 + i] = obj_pal[i];
  for (int i = 0; i < 16; i++) { palBase[256 + i] = SPRITES[SPR_PLAYER].pal[i]; palBase[256 + 16 + i] = SPRITES[SPR_DOG_MOOSE].pal[i]; palBase[256 + 32 + i] = SPRITES[SPR_DOG_RUE].pal[i]; }
  for (int i = 0; i < 16; i++) palBase[256 + 9 * 16 + i] = i ? RGB15(5, 6, 9) : 0; // silhouette ink
  // text bank 15
  static const u16 tp[16] = { 0, RGB15(29, 28, 24), RGB15(3, 3, 5), RGB15(22, 8, 7), RGB15(25, 20, 11), RGB15(13, 11, 8), RGB15(3, 4, 7), RGB15(29, 28, 25), RGB15(17, 26, 17), RGB15(28, 26, 22), RGB15(31, 31, 31), RGB15(16, 16, 18) };
  for (int i = 0; i < 16; i++) palBase[240 + i] = tp[i];
}
static void upload(int tileBase, int set, int pose, int frame, int slotIdx) {
  const SpriteSet *s = &SPRITES[set];
  s32 key = (set << 16) | (pose << 4) | frame;
  if (slotIdx >= 0) { if (slotKey[slotIdx] == key) return; slotKey[slotIdx] = key; }
  int fi = pose * 2 + frame;
  dma_copy((void *)(0x06010000 + tileBase * 32), s->frames + fi * s->ftiles * 8, s->ftiles * 32);
}
static void invalidate_slots(void) { for (int i = 0; i < 16; i++) slotKey[i] = -1; }

/* draw list */
typedef struct { s16 y, x, sy; u16 tile; u8 shape, size, pal, flip, prio; } DL;
static DL dl[48]; static int dlN;
static void dl_add(int sortY, int x, int y, int shape, int size, int tile, int pal, int flip, int prio) {
  if (dlN >= 48) return;
  dl[dlN++] = (DL){ sortY, x, y, tile, shape, size, pal, flip, prio };
}
static void dl_set(int set, int wx, int wy, int tile, int pal, int flip, int prio, int sortY) {
  const SpriteSet *s = &SPRITES[set]; int bw = OBJW[s->shape][s->size], bh = OBJH[s->shape][s->size];
  int x = wx - (flip ? bw - s->ax : s->ax) - camX, y = wy - s->ay - camY;
  dl_add(sortY, x, y, s->shape, s->size, tile, pal, flip, prio);
}
static void dl_og(int og, int wx, int wy, int flip, int prio, int sortY) {
  const ObjGfx *g = &OBJGFX[og]; int bw = OBJW[g->shape][g->size];
  dl_add(sortY, wx - (flip ? bw - g->ax : g->ax) - camX, wy - g->ay - camY, g->shape, g->size, ogBase[og], 3, flip, prio);
}
static void dl_flush(void) {
  for (int i = 1; i < dlN; i++) { DL t = dl[i]; int j = i - 1; while (j >= 0 && dl[j].y < t.y) { dl[j + 1] = dl[j]; j--; } dl[j + 1] = t; }
  for (int i = 0; i < dlN; i++) oam_add(dl[i].x, dl[i].sy, dl[i].shape, dl[i].size, dl[i].tile, dl[i].pal, dl[i].flip, dl[i].prio);
  dlN = 0;
}

/* ================= spawning ================= */
static int timesOk(int s) { return SPECIES[s].times & tod(); }
static Animal *newAnimal(int s, int x, int y, int burrow) {
  for (int i = 0; i < MAXA; i++) if (!A[i].active) {
    Animal *a = &A[i]; memset(a, 0, sizeof *a);
    a->active = 1; a->sp = s; a->x = a->hx = a->tx = x << 8; a->y = a->hy = a->ty = y << 8; a->slot = i;
    a->state = burrow >= 0 ? ST_HIDDEN : ST_IDLE; a->burrow = burrow >= 0 ? burrow : 255; a->t = 60 + rndn(180); a->flip = rnd() & 1; a->respawn = 0;
    return a;
  }
  return 0;
}
static int countSp(int s) { int n = 0; for (int i = 0; i < MAXA; i++) if (A[i].active && A[i].sp == s && A[i].state != ST_GONE) n++; return n; }
static int spawnOne(int s, int minDist) {
  for (int k = 0; k < 500; k++) {
    int tx = 1 + rndn(MW - 2), ty = 1 + rndn(MH - 2);
    if (!habitat_ok(s, tx, ty)) continue;
    int x = tx * TS + 8, y = ty * TS + 12;
    if (idist(x - (P.x >> 8), y - (P.y >> 8)) < minDist) continue;
    return newAnimal(s, x, y, -1) != 0;
  }
  return 0;
}
static void populate(void) {
  int now = tod(); lastTod = now;
  for (int i = 0; i < MAXA; i++) if (A[i].active && !(SPECIES[A[i].sp].times & now) && A[i].state != ST_FLEE) A[i].active = 0;
  for (int s = 0; s < 20; s++) {
    if (SPECIES[s].region != curRegion || !(SPECIES[s].times & now)) continue;
    const Species *sp = &SPECIES[s];
    int want = sp->hidden ? 3 : sp->big ? 3 : 4, have = countSp(s);
    if (sp->hidden) {
      int rock = sp->hab == HAB_ROCK;
      for (int b = 0; b < nBurrows && have < want; b++) {
        if (burrows[b].rock != rock) continue;
        int used = 0; for (int i = 0; i < MAXA; i++) if (A[i].active && A[i].burrow == b) used = 1;
        if (used) continue;
        if (newAnimal(s, burrows[b].x * TS + 8, burrows[b].y * TS + 12, b)) have++;
      }
      continue;
    }
    while (have < want) { if (!spawnOne(s, TS * 7)) break; have++; }
  }
  hudDirty = 1;
}

/* ================= region load ================= */
static void place_dogs(void) { for (int d = 0; d < 2; d++) { dogs[d].x = P.x - ((d ? 26 : 14) << 8); dogs[d].y = P.y + (2 << 8); dogs[d].sniffT = dogs[d].pointT = 0; dogs[d].sniffA = dogs[d].pointA = -1; } trailN = 0; }
int hash2_pub(int s);
static void load_region(int r, int resume) {
  curRegion = r; S.region = r;
  gen_region(r); load_tileset(r);
  int bank = 4;
  for (int s = 0; s < 20; s++) if (SPECIES[s].region == r) { spBank[s] = bank; for (int i = 0; i < 16; i++) palBase[256 + bank * 16 + i] = SPRITES[SPECIES[s].sprite].pal[i]; bank++; }
  memset(A, 0, sizeof A); invalidate_slots();
  if (resume && S.px) { P.x = S.px << 8; P.y = S.py << 8; P.dir = S.dir; } else { P.x = spawnX << 8; P.y = spawnY << 8; P.dir = 2; }
  place_dogs();
  windA = windTarget = hash2_pub(REGIONS[r].seed) & 255;
  populate();
  apply_tint(dayMin(), 0); hudDirty = 1;
}
int hash2_pub(int s);
int hash2_pub(int s) { u32 h = (u32)s * 2654435761u; return (int)(h >> 8); }

/* ================= dialog ================= */
#define DLGQ 14
static const char *dq[DLGQ]; static const char *dwho[DLGQ]; static void (*ddone[DLGQ])(void);
static int dqN, dqI, dShown, dLen, dDrawn, dPage; // dPage = char offset of current page
static u8 dlgReturn;
static void dlg_draw(void);
static void dlg_setpage(void) { dShown = 0; dDrawn = 0; dLen = wrap_fit(dq[dqI] + dPage, 216, 4); }
static void say1(const char *who, const char *text, void (*done)(void)) {
  if (dqN >= DLGQ) return;
  if (mode != M_DIALOG) { dlgReturn = mode; dqN = dqI = 0; }
  dq[dqN] = text; dwho[dqN] = who; ddone[dqN] = done; dqN++;
  if (mode != M_DIALOG) { mode = M_DIALOG; dPage = 0; dlg_setpage(); dlg_draw(); }
}
static void sayv(const char *who, const char *const *lines, void (*done)(void)) { int n = 0; while (lines[n]) n++; for (int i = 0; i < n; i++) say1(who, lines[i], i == n - 1 ? done : 0); }
static void redraw_mode(void);
static void dlg_draw(void) {
  cv_rect(0, 100, 240, 60, C_CLR);
  cv_frame(5, 105, 228, 51);
  if (dwho[dqI]) { int w = text_w(dwho[dqI]) + 8; cv_rect(10, 99, w, 11, C_RED); cv_text(14, 99, dwho[dqI], C_PAPER); }
  cv_wrap2(11, 110, 216, dq[dqI] + dPage, C_INK, 10, dShown, 0); dDrawn = dShown;
}
static void dlg_text(void) { cv_wrap2(11, 110, 216, dq[dqI] + dPage, C_INK, 10, dShown, dDrawn); dDrawn = dShown; }
static void dlg_update(void) {
  if (dShown < dLen) { dShown += 2; if (dShown > dLen) dShown = dLen; dlg_text(); if (dShown == dLen) cv_text(221, 145, "\x7e", C_RED); }
  if (HIT(KEY_A) || HIT(KEY_B)) {
    if (dShown < dLen) { dShown = dLen; dlg_text(); return; }
    sfx(SFX_BLIP);
    const char *rest = dq[dqI] + dPage + dLen; while (*rest == ' ') rest++;
    if (*rest) { dPage = rest - dq[dqI]; dlg_setpage(); dlg_draw(); return; }
    void (*f)(void) = ddone[dqI];
    dqI++;
    if (dqI >= dqN) { dqN = dqI = 0; mode = dlgReturn == M_DIALOG ? M_PLAY : dlgReturn; redraw_mode(); if (f) f(); return; }
    dPage = 0; dlg_setpage(); dlg_draw();
    if (f) f();
  }
}

/* ================= HUD ================= */
static const Assign *curA(void) { return S.done || S.aIndex >= 11 ? 0 : &ASSIGN[S.aIndex]; }
static int popcount(u32 v) { int n = 0; while (v) { n += v & 1; v >>= 1; } return n; }
static int guideCount(void) { int n = 0; for (int i = 0; i < 20; i++) n += S.stars[i] > 0; return n; }
static void draw_hud_top(void) {
  char buf[64], *p;
  cv_rect(0, 0, 240, 13, C_CLR);
  p = scat(buf, REGIONS[curRegion].name); p = scat(p, " \203 "); clockStr(p);
  const char *tn = todName(tod()); int tw = text_w(tn);
  int w = text_w(buf); if (w > 230 - tw - 30) w = 230 - tw - 30; cv_darkbox(2, 1, w + 6, 11); cv_text_clip(5, 1, buf, C_CREAM, w);
  cv_darkbox(238 - tw - 22, 1, tw + 20, 11); cv_text(238 - tw - 19, 1, tn, C_OCHRE); cv_arrow(238 - 8, 6, windA, C_RED);
  hudDirty = 0;
}
static void draw_hud(void) {
  char buf[64], *p;
  cv_rect(0, 0, 240, 13, C_CLR);
  p = scat(buf, REGIONS[curRegion].name); p = scat(p, " \203 "); clockStr(p);
  const char *tn = todName(tod()); int tw = text_w(tn);
  int w = text_w(buf); if (w > 230 - tw - 30) w = 230 - tw - 30; cv_darkbox(2, 1, w + 6, 11); cv_text_clip(5, 1, buf, C_CREAM, w);
  cv_darkbox(238 - tw - 22, 1, tw + 20, 11); cv_text(238 - tw - 19, 1, tn, C_OCHRE); cv_arrow(238 - 8, 6, windA, C_RED);
  cv_rect(0, 148, 240, 12, C_CLR);
  if (toastT > 0) { int tw2 = text_w(toastMsg); cv_darkbox(120 - tw2 / 2 - 4, 148, tw2 + 8, 11); cv_text(120 - tw2 / 2, 148, toastMsg, C_CREAM); }
  else if (curA()) {
    const Assign *a = curA(); p = scat(buf, a->title); p = scat(p, " "); p = sfmt_int(p, popcount(S.aProg)); p = scat(p, "/"); sfmt_int(p, a->ngoals);
    int w2 = text_w(buf); cv_darkbox(2, 148, w2 + 6, 11); cv_text(5, 148, buf, C_CREAM);
  } else if (S.done) { p = scat(buf, "Published  "); p = sfmt_int(p, guideCount()); scat(p, "/20"); int w2 = text_w(buf); cv_darkbox(2, 148, w2 + 6, 11); cv_text(5, 148, buf, C_CREAM); }
  hudDirty = 0;
}

/* ================= forward decls ================= */
static void open_pause(void); static void open_camp(void); static void open_travel(void); static void visit_office(void);
static void enter_camera(void); static void enter_camera_first(void); static void complete_assignment(void); static void check_guide_goals(void);
static void open_guide(int focus); static void open_entry(int i); static void open_essay(void); static void start_espresso(void);
static void open_camset(void);

/* ================= animals ================= */
static void choose_beh(Animal *a) {
  const Species *sp = &SPECIES[a->sp]; int T0 = tod();
  int tx = (a->x >> 8) >> 4, ty = ((a->y >> 8) - 2) >> 4, t = at(tx, ty);
  int nc = near_cliff(tx, ty), nd = idist((dogs[0].x - a->x) >> 8, (dogs[0].y - a->y) >> 8) < TS * 7 / 2;
  u8 cand[12]; int n = 0;
  for (int i = 0; i < sp->nbeh; i++) {
    const Beh *b = &sp->beh[i];
    if (!b->special) { cand[n++] = i; continue; }
    int ok = b->when == W_DAWN ? T0 == TOD_DAWN : b->when == W_NIGHT ? (T0 == TOD_NIGHT || T0 == TOD_DUSK) : b->when == W_IDLE ? rndn(100) < 35 :
             b->when == W_CLIFF ? nc : b->when == W_WATER ? t == T_SHALLOW : b->when == W_DOG ? nd : 0;
    if (ok) { cand[n++] = i; cand[n++] = i; }
  }
  int pick = n ? cand[rndn(n)] : 0; a->beh = pick; if (sp->beh[pick].special) a->special = 360;
}
static int findBeh(int s, int when) { const Species *sp = &SPECIES[s]; for (int i = 0; i < sp->nbeh; i++) if (sp->beh[i].when == when) return i; return -1; }
static void start_flee(Animal *a, int scent) {
  const Species *sp = &SPECIES[a->sp];
  a->state = ST_FLEE; a->t = 210; a->scentT = 0;
  int fl = findBeh(a->sp, W_FLEE); if (fl >= 0) { a->beh = fl; a->special = 210; }
  if (sp->kind == 1) { a->flying = 1; int fb = findBeh(a->sp, W_FLY); if (fb >= 0 && fb != 2) a->beh = fb; }
  if (scent && mode != M_TITLE) {
    if (!(S.flags & F_SCENT)) { S.flags |= F_SCENT; say1(0, "It lifted its nose and bolted. It caught your scent.", 0); say1(0, "Check the wind arrow at the top right and the flags. Approach with the wind blowing toward you.", 0); }
    else if (scentToastT <= 0) { scentToastT = 360; toast("It caught your scent"); }
  }
}
static void start_flight(Animal *a) {
  int fb = findBeh(a->sp, W_FLY); a->flying = 1; a->beh = fb >= 0 ? fb : 0; a->flightT = 240 + rndn(240); a->special = a->flightT;
  a->fx = a->x; a->fy = a->y; a->fa = rnd() & 255;
  a->alt = (fb >= 0 && a->beh == fb && SPECIES[a->sp].beh[fb].pose && SPECIES[a->sp].beh[fb].name[0] == 'S' && SPECIES[a->sp].beh[fb].name[1] == 't') ? 46 : 4;
}
static int isStoop(Animal *a) { const char *n = SPECIES[a->sp].beh[a->beh].name; return n[0] == 'S' && n[1] == 't' && n[2] == 'o'; }
static int isSoar(Animal *a) { const char *n = SPECIES[a->sp].beh[a->beh].name; return n[0] == 'S' && n[1] == 'o' && n[2] == 'a'; }
static int isHover(Animal *a) { const char *n = SPECIES[a->sp].beh[a->beh].name; return (n[0] == 'H' && n[1] == 'o') || (n[0] == 'W' && n[1] == 'i'); }
static void update_flight(Animal *a) {
  a->flightT--;
  if (isHover(a)) { a->alt += (16 - a->alt) / 8; }
  else if (isSoar(a)) { a->fa += 1; if (a->alt < 34) a->alt++; a->x = a->fx + icos(a->fa) * 34 / 16; a->y = a->fy + isin(a->fa) * 18 / 16; a->flip = isin(a->fa) < 0 ? 0 : 1; }
  else if (isStoop(a)) { a->alt -= 1; a->x += a->flip ? -128 : 128; if (a->alt <= 0) { a->alt = 0; a->flightT = 0; } }
  else if (a->alt < 12) a->alt++;
  if (a->flightT <= 0) {
    int tx = (a->x >> 8) >> 4, ty = ((a->y >> 8) - 2) >> 4;
    if (can_walk(a->sp, tx, ty) || SPECIES[a->sp].hab == HAB_CLIFF) { a->flying = 0; a->alt = 0; a->state = ST_IDLE; a->t = 180; a->beh = 0; a->special = 0; a->hx = a->x; a->hy = a->y; }
    else { a->x += (a->hx - a->x) / 20; a->y += (a->hy - a->y) / 20; a->flightT = 20; }
  }
}
static int playerNoise(void) { // Q8
  int n = mode == M_CAMERA ? 115 : P.running ? 461 : P.moving ? 256 : 154;
  if (at((P.x >> 8) >> 4, ((P.y >> 8) - 2) >> 4) == T_TALL) n = n * 154 >> 8;
  return n;
}
static void update_animals(void) {
  int noise = playerNoise(); int wx = icos(windA), wy = isin(windA);
  int px = P.x >> 8, py = P.y >> 8;
  if (scentToastT > 0) scentToastT--;
  for (int i = 0; i < MAXA; i++) {
    Animal *a = &A[i]; if (!a->active) continue;
    const Species *sp = &SPECIES[a->sp];
    if (a->state == ST_GONE) { if (--a->respawn <= 0) { int s = a->sp; a->active = 0; if (SPECIES[s].times & tod()) spawnOne(s, TS * 9); } continue; }
    if (++a->ft > (a->state == ST_FLEE ? 8 : 21)) { a->ft = 0; a->frame ^= 1; }
    if (a->state == ST_HIDDEN) continue;
    int dx = (a->x >> 8) - px, dy = (a->y >> 8) - py, d = idist(dx, dy);
    int shy = a->sp == SP_WOLF ? 410 : sp->big ? 294 : sp->small ? 218 : 256;
    int calm = (sp->beh[a->beh].when == W_DOG && a->special > 0) ? 90 : 256;
    int alertR = 70 * noise / 256 * shy / 256 * calm / 256, fleeR = 34 * noise / 256 * shy / 256 * calm / 256;
    if (d < 120 && d > 1 && a->state != ST_FLEE && !sp->swims) {
      if (dx * wx + dy * wy > 2540 * d) { if (++a->scentT > 78) { start_flee(a, 1); continue; } } else if (a->scentT > 0) a->scentT--;
    }
    if (a->special > 0) a->special--;
    switch (a->state) {
      case ST_IDLE: case ST_WALK:
        if (d < fleeR && !a->flying) { start_flee(a, 0); break; }
        if (d < alertR && !a->flying) { a->state = ST_ALERT; a->alertT = 150; int al = findBeh(a->sp, W_ALERT); if (al >= 0) { a->beh = al; a->special = 180; } break; }
        if (a->flying) { update_flight(a); break; }
        if (a->state == ST_WALK) {
          int vx = (a->tx - a->x) >> 8, vy = (a->ty - a->y) >> 8, l = idist(vx, vy), spd = sp->big ? 55 : 43;
          if (l < 2) { a->state = ST_IDLE; a->t = 120 + rndn(240); choose_beh(a); }
          else {
            s32 nx = a->x + vx * spd / l, ny = a->y + vy * spd / l;
            if (can_walk(a->sp, (nx >> 8) >> 4, ((ny >> 8) - 2) >> 4)) { a->x = nx; a->y = ny; a->flip = vx < 0; } else { a->state = ST_IDLE; a->t = 90; }
          }
        } else if (--a->t <= 0) {
          int flier = sp->kind == 1 && findBeh(a->sp, W_FLY) >= 0;
          if (flier && rndn(100) < 40) start_flight(a);
          else if ((rndn(100) < 45 && sp->kind != 2) || (sp->swims && rndn(100) < 60)) {
            int ok = 0;
            for (int k = 0; k < 8 && !ok; k++) {
              s32 tx = a->hx + ((rndn(97) - 48) << 8), ty = a->hy + ((rndn(97) - 48) << 8);
              if (can_walk(a->sp, (tx >> 8) >> 4, ((ty >> 8) - 2) >> 4)) { a->tx = tx; a->ty = ty; a->state = ST_WALK; ok = 1; }
            }
            if (!ok) { a->t = 120; choose_beh(a); }
          } else { a->t = 180 + rndn(240); choose_beh(a); }
        }
        break;
      case ST_ALERT:
        a->flip = dx > 0;
        if (d < fleeR) { start_flee(a, 0); break; }
        if (d > alertR && --a->alertT <= 0) { a->state = ST_IDLE; a->t = 120; choose_beh(a); }
        break;
      case ST_FLEE: {
        a->t--;
        if (a->burrow != 255 && sp->hidden) {
          s32 bx = (burrows[a->burrow].x * TS + 8) << 8, by = (burrows[a->burrow].y * TS + 12) << 8;
          a->x += (bx - a->x) / 10; a->y += (by - a->y) / 10;
          if (a->t < 36) { a->state = ST_HIDDEN; a->special = 0; }
          break;
        }
        int l = d ? d : 1, spd = (sp->beh[a->beh].pose && findBeh(a->sp, W_FLEE) == a->beh && a->sp == SP_PRONGHORN) ? 405 : (a->flying ? 341 : 247);
        if (a->flying || sp->kind == 1) { a->flying = 1; if (a->alt < 44) a->alt++; a->x += dx * spd / l; a->y += dy * spd / l - 26; }
        else {
          s32 nx = a->x + dx * spd / l, ny = a->y + dy * spd / l;
          int okx = can_walk(a->sp, (nx >> 8) >> 4, ((a->y >> 8) - 2) >> 4), oky = can_walk(a->sp, (a->x >> 8) >> 4, ((ny >> 8) - 2) >> 4);
          if (okx) a->x = nx; if (oky) a->y = ny; if (!okx && !oky) a->x += (rndn(9) - 4) << 8;
        }
        a->flip = dx < 0;
        int ax = a->x >> 8, ay = a->y >> 8;
        if (a->t <= 0 || ax < -40 || ay < -40 || ax > MW * TS + 40 || ay > MH * TS + 40) { a->state = ST_GONE; a->respawn = 2100 + rndn(2700); }
        break;
      }
    }
  }
}
static int animal_pose(Animal *a) {
  const Species *sp = &SPECIES[a->sp];
  if (sp->kind == 2) return sp->beh[a->beh].pose;
  if (sp->kind == 1) { if (a->flying) { int p = sp->beh[a->beh].pose; return p ? p : sp->pFly; } return sp->beh[a->beh].pose; }
  if (a->state == ST_FLEE) { int fl = findBeh(a->sp, W_FLEE); return (fl >= 0 && a->beh == fl) ? sp->beh[fl].pose : sp->pRun; }
  if (a->state == ST_WALK) return sp->pWalk;
  if (a->state == ST_ALERT && !sp->beh[a->beh].special) return sp->pAlert;
  return sp->beh[a->beh].pose;
}
static int moving(Animal *a) { return a->state == ST_FLEE || a->state == ST_WALK || (a->flying && !isHover(a)); }

/* ================= dogs ================= */
static const char *const petMoose[3] = { "Moose leans his whole weight on you.", "Moose sneezes happily. Good boy.", "Moose wants to tell you about a stick." };
static const char *const petRue[3] = { "Rue gives a polite, professional boop.", "Rue wags once. High praise.", "Rue tilts her head. Brains of the team." };
static void moose_meets(void);
static void update_dogs(void) {
  for (int k = 0; k < 2; k++) {
    Dog *d = &dogs[k]; if (d->heart > 0) d->heart--;
    if (k == 0 && d->sniffA >= 0) {
      Animal *a = &A[(int)d->sniffA];
      d->x += ((a->x - (10 << 8)) - d->x) / 8; d->y += ((a->y + (2 << 8)) - d->y) / 8; d->flip = 0; d->pose = 2;
      if (++d->ft > 9) { d->ft = 0; d->frame ^= 1; }
      if (--d->sniffT <= 0) {
        if (a->active && a->state == ST_HIDDEN) {
          a->state = ST_IDLE; a->t = 240; int al = findBeh(a->sp, W_ALERT); a->beh = al >= 0 ? al : 1; a->special = 240; a->scentT = -180;
          if (!(S.flags & F_SNIFF)) { S.flags |= F_SNIFF; say1(0, "Moose found something! It pops out of the hole.", 0); say1(0, "Quick, raise your camera with R!", 0); }
          else toast("Moose found something!");
          sfx(SFX_WOOF);
        }
        d->sniffA = -1;
      }
      continue;
    }
    if (k == 1 && d->pointA >= 0) { d->pose = 3; d->flip = A[(int)d->pointA].x < d->x; if (--d->pointT <= 0) d->pointA = -1; continue; }
    int back = k ? 15 : 8, idx = trailN - 1 - back;
    if (idx >= 0) {
      s32 tx = trailX[idx & 63] << 8, ty = trailY[idx & 63] << 8;
      int vx = (tx - d->x) >> 8, vy = (ty - d->y) >> 8, l = idist(vx, vy);
      if (l > 1) { int spd = (P.running ? 341 : 196) * (l > 20 ? 3 : 2) / 2; if (spd > l * 256) spd = l * 256; d->x += vx * spd / l; d->y += vy * spd / l; if (vx) d->flip = vx < 0; d->pose = 1; if (++d->ft > 9) { d->ft = 0; d->frame ^= 1; } }
      else { d->pose = 0; d->frame = 0; }
    } else { d->pose = 0; d->frame = 0; }
  }
  // Rue points at wildlife she can smell
  if (mode == M_PLAY && (frameCount % 36) == 0 && dogs[1].pointA < 0) {
    int best = -1, bd = 99999;
    for (int i = 0; i < MAXA; i++) {
      Animal *a = &A[i]; if (!a->active || (a->state != ST_IDLE && a->state != ST_WALK) || a->pointedUntil > frameCount) continue;
      int dd = idist((a->x - dogs[1].x) >> 8, (a->y - dogs[1].y) >> 8);
      if (dd < 144 && dd > 72 && dd < bd) { bd = dd; best = i; }
    }
    if (best >= 0) {
      A[best].pointedUntil = frameCount + 900; dogs[1].pointA = best; dogs[1].pointT = 144;
      if (!(S.flags & F_RUE)) { S.flags |= F_RUE; say1(0, "Rue freezes mid-step, one paw raised, nose pointed. She's pointing!", 0); say1(0, "Something is out there the way she's facing. Follow the arrow, and walk, don't run.", 0); say1(0, "Tip: press L any time to stop and listen for wildlife nearby.", 0); }
    }
  }
  if (!(S.flags & F_MOOSEMET) && mode == M_PLAY) {
    for (int i = 0; i < MAXA; i++) { Animal *a = &A[i]; if (a->active && a->sp == SP_MOOSE && a->state != ST_FLEE && a->state != ST_GONE && idist((a->x - dogs[0].x) >> 8, (a->y - dogs[0].y) >> 8) < 51) {
      S.flags |= F_MOOSEMET; a->beh = findBeh(SP_MOOSE, W_DOG); a->special = 1500; a->state = ST_IDLE; a->t = 1500; a->flip = dogs[0].x < a->x; moose_meets(); break; } }
  }
}
static void moose_meets(void) {
  say1(0, "Moose stops dead.", 0); say1(0, "Fifty feet away, a moose lifts its dripping head from the willows.", 0);
  say1(0, "Moose looks at the moose. The moose looks at Moose.", 0); say1(0, "Neither of them blinks. Somewhere, a river keeps flowing.", 0);
  say1(0, "Get the shot! Moose and moose, both in the frame!", 0); sfx(SFX_WOOF);
}

/* ================= player ================= */
static int blocked(int x, int y) {
  static const s8 o[4][2] = { { -4, -3 }, { 4, -3 }, { -4, 0 }, { 4, 0 } };
  for (int k = 0; k < 4; k++) { int t = at((x + o[k][0]) >> 4, (y + o[k][1]) >> 4); if (!passableT(t) || isWater(t)) return 1; }
  return 0;
}
static void interact(void);
static int scanT, scanCD;
static void update_player(void) {
  if (scanCD) scanCD--; if (scanT) scanT--;
  if (HIT(KEY_L)) { if (scanCD) toast("Catch your breath first."); else { scanT = 200; scanCD = 420; sfx(SFX_SNIFF); toast("You stop and listen..."); } }
  int dx = (HELD(KEY_RIGHT) ? 1 : 0) - (HELD(KEY_LEFT) ? 1 : 0), dy = (HELD(KEY_DOWN) ? 1 : 0) - (HELD(KEY_UP) ? 1 : 0);
  P.running = HELD(KEY_B) && (dx || dy); P.moving = dx || dy;
  if (P.moving) {
    int sp = P.running ? 316 : 179; if (dx && dy) sp = sp * 181 >> 8;
    s32 nx = P.x + dx * sp, ny = P.y + dy * sp;
    if (!blocked(nx >> 8, P.y >> 8)) P.x = nx;
    if (!blocked(P.x >> 8, ny >> 8)) P.y = ny;
    P.dir = (dx && (!dy || dx * dx >= dy * dy)) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 0 : 2);
    if (++P.ft > (P.running ? 5 : 10)) { P.ft = 0; P.frame ^= 1; }
    int lx = trailN ? trailX[(trailN - 1) & 63] : -999, ly = trailN ? trailY[(trailN - 1) & 63] : -999;
    if (idist(lx - (P.x >> 8), ly - (P.y >> 8)) >= 2) { trailX[trailN & 63] = P.x >> 8; trailY[trailN & 63] = P.y >> 8; trailN++; }
  } else P.frame = 0;
  if (HIT(KEY_A)) interact();
  if (HIT(KEY_R) || HIT(KEY_SELECT)) enter_camera_first();
  if (HIT(KEY_START)) open_pause();
}
static void interact(void) {
  static const s8 dd[4][2] = { { 0, 1 }, { 1, 0 }, { 0, -1 }, { -1, 0 } };
  int px = P.x >> 8, py = P.y >> 8;
  int tx = (px + dd[P.dir][0] * 12) >> 4, ty = (py - 4 + dd[P.dir][1] * 12) >> 4, t = at(tx, ty);
  if (t == T_CAMP) { open_camp(); return; }
  if (t == T_SIGN) { open_travel(); return; }
  if (t == T_OFFICE) { visit_office(); return; }
  for (int i = 0; i < MAXA; i++) { Animal *a = &A[i]; if (a->active && a->state == ST_HIDDEN && idist((a->x >> 8) - px, (a->y >> 8) - py) < 26) { dogs[0].sniffA = i; dogs[0].sniffT = 108; sfx(SFX_SNIFF); toast("Moose is on the scent..."); return; } }
  for (int k = 0; k < 2; k++) if (idist((dogs[k].x >> 8) - px, (dogs[k].y >> 8) - py) < 20) {
    dogs[k].heart = 96; sfx(SFX_WOOF); S.pets++;
    toast(S.pets == 25 ? "Achievement: Very Good Dogs (25 pets)" : k ? petRue[S.pets % 3] : petMoose[S.pets % 3]); return;
  }
  if (isWater(t)) toast(curRegion == 3 ? "Ice-cold snowmelt, clear to the bottom." : "Cold water rushes by.");
}
static void update_wind(void) {
  if (--windT <= 0) { windTarget = windA + rndn(103) - 51; windT = 2400 + rndn(2400); }
  int diff = ((windTarget - windA + 128) & 255) - 128; if ((frameCount & 7) == 0 && diff) windA = (windA + (diff > 0 ? 1 : -1)) & 255;
  { static int lastDir = -1; int d = ((windA + 16) & 255) >> 5; if (d != lastDir) { lastDir = d; hudDirty = 1; } }
}

/* ================= camera ================= */
static const u8 CROPW[4] = { 192, 144, 112, 80 };
static int flashT, afSp = -1, afX, afY, afW, afH, afOk, vfDirty;
typedef struct { int ax, ay, holding, holdT, t, sx, sy, psx, psy, w, h; } Cam;
static Cam C;
static void enter_camera(void) {
  static const s8 dd[4][2] = { { 0, 1 }, { 1, 0 }, { 0, -1 }, { -1, 0 } };
  C.ax = (P.x >> 8) + dd[P.dir][0] * 50; C.ay = (P.y >> 8) - 8 + dd[P.dir][1] * 40;
  int z = S.zoom > S.lens ? S.lens : S.zoom; C.w = CROPW[z]; C.h = C.w * 2 / 3; C.holding = 0; C.holdT = 0;
  mode = M_CAMERA; redraw_mode(); afSp = -1; vfDirty = 1;
}
static void enter_camera_first(void) {
  if (!(S.flags & F_CAM)) { S.flags |= F_CAM; sayv("Field tip", teach_camera, enter_camera); return; }
  enter_camera();
}
static void exit_camera(void) { mode = M_PLAY; WIN0H = 0; WIN0V = 0; DISPCNT &= ~0x6000; BLDCNT = 0; redraw_mode(); }
static int breathMax(void) { return 144 + (S.ration ? 96 : 0); }
static void take_photo(void);
static void update_camera(void) {
  if (HIT(KEY_B) || HIT(KEY_R)) { exit_camera(); return; }
  if (HIT(KEY_SELECT)) { open_camset(); return; }
  int spd = (C.holding ? 1 : 2) * (240 / C.w);
  if (HELD(KEY_RIGHT)) C.ax += spd; if (HELD(KEY_LEFT)) C.ax -= spd; if (HELD(KEY_UP)) C.ay -= spd; if (HELD(KEY_DOWN)) C.ay += spd;
  if (C.ax < C.w / 2) C.ax = C.w / 2; if (C.ay < C.h / 2) C.ay = C.h / 2; if (C.ax > MW * TS - C.w / 2) C.ax = MW * TS - C.w / 2; if (C.ay > MH * TS - C.h / 2) C.ay = MH * TS - C.h / 2;
  C.t++;
  if (HIT(KEY_A)) { C.holding = 1; C.holdT = 0; }
  if (C.holding && HELD(KEY_A)) C.holdT++;
  int f = 256;
  if (C.holding) { int bm = breathMax(); f = C.holdT < 30 ? 256 - C.holdT * 218 / 30 : C.holdT < bm ? 38 : 38 + (C.holdT - bm) * 6; if (f > 563) f = 563; }
  int steady = S.steady == 2 ? 115 : S.steady == 1 ? 184 : 256;
  int amp = 819 * steady / 256 * f / 256; // px*256
  C.psx = C.sx; C.psy = C.sy;
  C.sx = amp * (isin(C.t * 295 >> 8) + isin((C.t * 504 >> 8) + 53) * 6 / 10) / 4096 * 10 / 16;
  C.sy = amp * (isin((C.t * 400 >> 8) + 20) + isin((C.t * 191 >> 8) + 81) * 6 / 10) / 4096 * 10 / 16;
  if (REL(KEY_A) && C.holding) { take_photo(); C.holding = 0; C.holdT = 0; }
}
static void cam_view(int *x, int *y) { *x = C.ax - C.w / 2 + (C.sx >> 8); *y = C.ay - C.h / 2 + (C.sy >> 8); }
static void sprite_box(Animal *a, int *x, int *y, int *w, int *h) {
  const SpriteSet *s = &SPRITES[SPECIES[a->sp].sprite]; int ax = a->x >> 8, ay = (a->y >> 8) - a->alt;
  *x = ax - s->ax; *y = ay - s->ay; *w = s->w; *h = s->h;
}

/* ---- photo result ---- */
static char notes[3][64]; static int nNotes, lastStars, lastSp, lastBeh, lastNew;
static Photo lastPhoto;
static void note(const char *s) { if (nNotes < 3) { char *p = notes[nNotes++]; while (*s && p - notes[nNotes - 1] < 62) *p++ = *s++; *p = 0; } }
static void record_photo(int sp, int stars, int beh, int T0) {
  lastNew = S.stars[sp] == 0;
  S.behs[sp] |= 1 << beh;
  if (stars >= S.stars[sp]) { S.stars[sp] = stars; S.photo[sp] = lastPhoto; }
  const Assign *a = curA();
  if (a) for (int i = 0; i < a->ngoals; i++) {
    const Goal *g = &a->goals[i]; if (S.aProg & (1 << i)) continue;
    if (g->sp == sp && stars >= g->stars && (g->beh < 0 || g->beh == beh)) S.aProg |= 1 << i;
    if (g->light && (T0 == TOD_DAWN || T0 == TOD_DUSK)) S.aProg |= 1 << i;
  }
  save_now();
}
static void draw_photo_card(void);
static void take_photo(void) {
  int vx, vy; cam_view(&vx, &vy);
  sfx(SFX_SHUTTER); S.shots++; flashT = 8;
  for (int i = 0; i < MAXA; i++) { Animal *a = &A[i]; if (a->active && a->state == ST_IDLE && idist((a->x - P.x) >> 8, (a->y - P.y) >> 8) < 51) { a->state = ST_ALERT; a->alertT = 120; } }
  int best = -1, bestSc = 0, bx = 0, by = 0, bw = 0, bh = 0, bov = 0;
  for (int i = 0; i < MAXA; i++) {
    Animal *a = &A[i]; if (!a->active || a->state == ST_HIDDEN || a->state == ST_GONE) continue;
    int x, y, w, h; sprite_box(a, &x, &y, &w, &h);
    int ix = (x + w < vx + C.w ? x + w : vx + C.w) - (x > vx ? x : vx), iy = (y + h < vy + C.h ? y + h : vy + C.h) - (y > vy ? y : vy);
    if (ix <= 0 || iy <= 0) continue;
    int ov = ix * iy * 100 / (w * h); if (ov < 30) continue;
    int cx = (x + w / 2 - vx) * 100 / C.w, cy = (y + h / 2 - vy) * 100 / C.h;
    int sc = ov * w * h / 100 * (120 - idist(cx - 50, cy - 50)) / 100;
    if (sc > bestSc) { bestSc = sc; best = i; bx = x; by = y; bw = w; bh = h; bov = ov; }
  }
  // build photo record (subjects in frame)
  int T0 = tod();
  lastPhoto.cx = vx + C.w / 2; lastPhoto.cy = vy + C.h / 2; lastPhoto.cw = C.w; lastPhoto.ch = C.h; lastPhoto.tod = T0; lastPhoto.region = curRegion; lastPhoto.n = 0; lastPhoto.dark = 0;
  if (best >= 0) { Animal *a = &A[best]; lastPhoto.sub[lastPhoto.n++] = (typeof(lastPhoto.sub[0])){ SPECIES[a->sp].sprite, animal_pose(a), a->frame, a->flip, a->x >> 8, (a->y >> 8) - a->alt }; }
  for (int i = 0; i < MAXA && lastPhoto.n < 3; i++) { Animal *a = &A[i]; if (i == best || !a->active || a->state == ST_HIDDEN || a->state == ST_GONE) continue; int ax = a->x >> 8, ay = a->y >> 8; if (ax > vx && ax < vx + C.w && ay > vy && ay < vy + C.h + 10) lastPhoto.sub[lastPhoto.n++] = (typeof(lastPhoto.sub[0])){ SPECIES[a->sp].sprite, animal_pose(a), a->frame, a->flip, ax, ay - a->alt }; }
  if (lastPhoto.n < 3) { int mx = dogs[0].x >> 8, my = dogs[0].y >> 8; if (mx > vx && mx < vx + C.w && my > vy && my < vy + C.h + 10) lastPhoto.sub[lastPhoto.n++] = (typeof(lastPhoto.sub[0])){ SPR_DOG_MOOSE, dogs[0].pose, dogs[0].frame, dogs[0].flip, mx, my }; }
  nNotes = 0; lastSp = -1;
  if (best < 0) { lastStars = 0; mode = M_PHOTO; draw_photo_card(); return; }
  Animal *a = &A[best]; const Species *sp = &SPECIES[a->sp];
  int size = bw * 100 / C.w; if (bh * 100 / C.h > size) size = bh * 100 / C.h;
  int sSize = size < 6 ? 15 : size < 18 ? 35 + (size - 6) * 65 / 12 : size <= 60 ? 100 : size < 90 ? 75 : 55;
  if (size < 15) note("Subject is small. Get closer or use a longer lens.");
  if (size > 85) note("Too tight: parts are cut off.");
  int cx = (bx + bw / 2 - vx) * 100 / C.w, cy = (by + bh / 2 - vy) * 100 / C.h;
  static const s8 pts[5][2] = { { 50, 50 }, { 33, 33 }, { 67, 33 }, { 33, 67 }, { 67, 67 } };
  int fd = 999; for (int k = 0; k < 5; k++) { int dd = idist(cx - pts[k][0], cy - pts[k][1]); if (dd < fd) fd = dd; }
  int sFrame = fd < 8 ? 100 : fd < 40 ? 100 - (fd - 8) * 70 / 32 : 25;
  if (bov < 95) { sFrame = sFrame * 6 / 10; note("Part of the animal is out of frame."); }
  else if (fd < 8 && idist(cx - 50, cy - 50) > 10) note("Nice rule-of-thirds composition.");
  const Beh *cb = &sp->beh[a->beh];
  int special = cb->special && (a->special > 0 || a->state == ST_FLEE || a->flying);
  int beh = a->beh;
  if (special && cb->when == W_DOG) { int mx = dogs[0].x >> 8, my = dogs[0].y >> 8; if (!(mx > vx && mx < vx + C.w && my > vy && my < vy + C.h + 8)) { special = 0; beh = 0; } }
  int sBeh = special ? 100 : a->state == ST_ALERT ? 65 : a->state == ST_FLEE ? 45 : 55;
  static char rare[64]; if (special) { char *p = scat(rare, "Rare behaviour: "); p = scat(p, cb->name); scat(p, "!"); note(rare); }
  int isoOn = S.concepts & CON_ISO, hiIso = isoOn && S.iso;
  int sLight = (T0 == TOD_DAWN || T0 == TOD_DUSK) ? 100 : T0 == TOD_DAY ? 78 : hiIso ? 72 : 30;
  if (T0 == TOD_DAWN || T0 == TOD_DUSK) note("Golden light.");
  if (T0 == TOD_NIGHT && !hiIso) { note(isoOn ? "Too dark. Raise the ISO at night." : "Too dark. You'll need more light."); lastPhoto.dark = 60; }
  if (hiIso && T0 == TOD_DAY) { sLight = sLight * 82 / 100; note("High ISO in daylight: needless grain."); }
  int mv = moving(a), shOn = S.concepts & CON_SHUTTER, fast = !shOn || !S.shutter;
  int sMotion = mv ? (shOn ? (fast ? 100 : 35) : 60) : (shOn && !fast ? 100 : 92);
  if (mv && shOn && !fast) note("Motion blur. A fast shutter would freeze that.");
  if (mv && shOn && fast) note("Fast shutter froze the action.");
  int sAp = 90;
  if (S.concepts & CON_APERTURE) { int wide = !S.aperture; sAp = ((wide && size >= 22) || (!wide && size < 22)) ? 105 : 82; if (sAp < 100) note(wide ? "Narrow aperture suits a landscape." : "Wide aperture would make it pop."); }
  int shake = idist(C.sx - C.psx, C.sy - C.psy) * 60 / 256;
  int sSteady = shake < 3 ? 100 : shake < 12 ? 100 - (shake - 3) * 55 / 9 : 40;
  if (shake >= 5) note("Camera shake. Hold A longer before releasing.");
  int total = (sSize * 20 + sFrame * 20 + sBeh * 22 + sLight * 15 + sMotion * 10 + sSteady * 13) / 100 * sAp / 100;
  int stars = total >= 80 ? 3 : total >= 58 ? 2 : 1;
  lastStars = stars; lastSp = a->sp; lastBeh = beh;
  record_photo(a->sp, stars, beh, T0);
  sfx(stars >= 3 ? SFX_FANFARE : stars == 2 ? SFX_STAR : SFX_OK);
  mode = M_PHOTO; draw_photo_card();
}
static void after_photo(void) {
  check_guide_goals();
  const Assign *a = curA();
  if (a && popcount(S.aProg) >= a->ngoals) complete_assignment();
  hudDirty = 1;
}

/* ================= menus (paper pages) ================= */
typedef struct { const char *label; const char *sub; u8 dis; } Item;
static Item items[12]; static int nItems, focus, menuId, menuTop;
static char subBuf[12][48];
enum { MN_PAUSE, MN_CAMP, MN_TRAVEL, MN_CAMSET, MN_TITLE };
static void draw_menu(void);
static void page(const char *title, const char *sub) {
  cv_clear(); cv_frame(4, 4, 232, 152);
  cv_text(12, 8, title, C_INK); int w = text_w(title); cv_rect(16 + w, 11, 5, 5, C_RED);
  if (sub) cv_text(12, 20, sub, C_MUTED);
}
static void draw_menu(void) {
  int y = menuTop;
  cv_rect(8, menuTop - 2, 224, nItems * 13 + 2, C_PAPER);
  for (int i = 0; i < nItems; i++) {
    int f = i == focus;
    if (f) { cv_rect(10, y - 1, 220, 12, C_PAPER2); cv_rect(10, y - 1, 2, 12, C_RED); cv_text(15, y, ">", C_RED); }
    cv_text(24, y, items[i].label, f ? C_RED : items[i].dis ? C_GREY : C_INK);
    y += 13;
  }
  cv_rect(8, 140, 224, 14, C_PAPER2);
  if (items[focus].sub) cv_text(12, 141, items[focus].sub, C_MUTED);
}
static void menu_open(int id, int top) { menuId = id; focus = 0; menuTop = top; if (mode != M_MENU) prevMode = mode; mode = M_MENU; draw_menu(); }
static void menu_close(int to) { mode = to; redraw_mode(); }
static void menu_select(void);
static void menu_back(void);
static void menu_update(void) {
  if (HIT(KEY_DOWN)) { focus = (focus + 1) % nItems; sfx(SFX_BLIP); draw_menu(); }
  if (HIT(KEY_UP)) { focus = (focus + nItems - 1) % nItems; sfx(SFX_BLIP); draw_menu(); }
  if (HIT(KEY_A)) { if (items[focus].dis) sfx(SFX_BAD); else { sfx(SFX_BLIP); menu_select(); } }
  else if (HIT(KEY_B) || HIT(KEY_START)) { sfx(SFX_BLIP); menu_back(); }
}

/* ---- pause ---- */
static void goal_text(char *p, const Goal *g) {
  if (g->guide) { p = scat(p, "Document "); p = sfmt_int(p, g->guide); p = scat(p, " species ("); p = sfmt_int(p, guideCount()); scat(p, " so far)"); return; }
  if (g->light) { scat(p, "Any animal in golden light"); return; }
  p = scat(p, SPECIES[(int)g->sp].name);
  if (g->beh >= 0) { p = scat(p, ": "); p = scat(p, SPECIES[(int)g->sp].beh[(int)g->beh].name); }
  if (g->stars > 1) { p = scat(p, " ("); p = sfmt_int(p, g->stars); scat(p, "\200+)"); }
}
static void open_pause(void) {
  sfx(SFX_BLIP); page("Field Notes", 0);
  const Assign *a = curA(); char buf[80]; int y = 22;
  if (a) {
    cv_text(12, y, a->title, C_RED); y += 11;
    for (int i = 0; i < a->ngoals; i++) { goal_text(buf, &a->goals[i]); int ok = S.aProg & (1 << i); cv_rect(14, y + 2, 7, 7, ok ? C_RED : C_INK); if (!ok) cv_rect(15, y + 3, 5, 5, C_PAPER); cv_text(25, y, buf, C_INK); y += 10; }
  } else { char *p = scat(buf, "Free roam. Guide: "); p = sfmt_int(p, guideCount()); scat(p, "/20 species"); cv_text(12, y, buf, C_INK); y += 11; }
  char *p = scat(buf, "Lens: "); p = scat(p, LENSN[S.lens]); p = scat(p, "   Shots: "); p = sfmt_int(p, S.shots);
  if (S.steady) p = scat(p, "   steady hands"); if (S.ration) p = scat(p, "   fuelled");
  cv_text(12, y + 1, buf, C_MUTED);
  nItems = 0;
  items[nItems++] = (Item){ "Resume", "Back to the field", 0 };
  items[nItems++] = (Item){ "Field guide", "Every species you've documented", 0 };
  items[nItems++] = (Item){ "Travel", "Drive to another region", 0 };
  items[nItems++] = (Item){ soundOn ? "Sound: on" : "Sound: off", "Chiptune and nature sounds", 0 };
  items[nItems++] = (Item){ "Save and quit to title", "Progress is saved to the cartridge", 0 };
  menu_open(MN_PAUSE, y + 16);
}
/* ---- camp ---- */
static int biltongReady(void) { return S.biltongAt >= 0 && gameMin() - S.biltongAt >= 360; }
static void open_camp(void) {
  char buf[48]; char *p = scat(buf, REGIONS[curRegion].name); p = scat(p, " \203 "); clockStr(p);
  page("Camp", buf);
  nItems = 0;
  items[nItems++] = (Item){ "Pull an espresso", S.espUsed ? "Already had one. Rest first." : "Nail the shot for steady hands", S.espUsed };
  if (S.biltongAt < 0) items[nItems++] = (Item){ "Hang biltong to dry", "Salt, coriander, vinegar. Ready in about 6 h", 0 };
  else if (biltongReady()) items[nItems++] = (Item){ "Take down the biltong", "Dry, dark and perfect: +3 rations", 0 };
  else { int left = (360 - (gameMin() - S.biltongAt) + 59) / 60; p = scat(subBuf[1], "About "); p = sfmt_int(p, left); scat(p, " h to go. Rest a while."); items[nItems++] = (Item){ "Biltong drying...", subBuf[1], 1 }; }
  p = scat(subBuf[2], "Eat biltong ("); p = sfmt_int(p, S.pieces); scat(p, ")");
  items[nItems++] = (Item){ subBuf[2], S.ration ? "Already fuelled" : "Hold your breath longer this outing", !S.pieces || S.ration };
  items[nItems++] = (Item){ "Rest until dawn", "Elk, cranes, sage-grouse", 0 };
  items[nItems++] = (Item){ "Rest until midday", "Marmots, raptors, goats", 0 };
  items[nItems++] = (Item){ "Rest until dusk", "Moose, owls, golden light", 0 };
  items[nItems++] = (Item){ "Rest until night", "Wolves, badgers, stars", 0 };
  items[nItems++] = (Item){ "Leave camp", 0, 0 };
  menu_open(MN_CAMP, 34); save_now();
}
/* ---- travel ---- */
static void open_travel(void) {
  page("Where to?", "Your truck is at the trailhead.");
  nItems = 0;
  for (int r = 0; r < 5; r++) {
    int open = S.unlocked & (1 << r), n = 0, got = 0;
    for (int s = 0; s < 20; s++) if (SPECIES[s].region == r) { n++; got += S.stars[s] > 0; }
    char *p = subBuf[r]; if (open) { p = scat(p, REGIONS[r].blurb); p = scat(p, " "); p = sfmt_int(p, got); p = scat(p, "/"); sfmt_int(p, n); } else scat(p, "Locked: keep working assignments");
    items[nItems++] = (Item){ REGIONS[r].name, subBuf[r], !open };
  }
  menu_open(MN_TRAVEL, 36); focus = curRegion; draw_menu();
}
/* ---- camera settings ---- */
static void open_camset(void) {
  page("Camera", (S.concepts & CON_SHUTTER) ? "A to change" : "More settings unlock as you learn.");
  nItems = 0; int z = S.zoom > S.lens ? S.lens : S.zoom;
  char *p = scat(subBuf[0], "Lens: "); scat(p, LENSN[z]); items[nItems++] = (Item){ subBuf[0], "Longer lenses reach farther", 0 };
  if (S.concepts & CON_SHUTTER) items[nItems++] = (Item){ S.shutter ? "Shutter: SLOW 1/60" : "Shutter: FAST 1/2000", "Fast freezes motion. Slow is for still subjects.", 0 };
  if (S.concepts & CON_APERTURE) items[nItems++] = (Item){ S.aperture ? "Aperture: NARROW f/11" : "Aperture: WIDE f/2.8", "Wide for portraits, narrow for landscapes.", 0 };
  if (S.concepts & CON_ISO) items[nItems++] = (Item){ S.iso ? "ISO: HIGH 3200" : "ISO: LOW 100", "High for dusk and night, low in daylight.", 0 };
  items[nItems++] = (Item){ "Done", 0, 0 };
  int f = focus; menu_open(MN_CAMSET, 36); if (menuId == MN_CAMSET && f < nItems) { focus = f; draw_menu(); }
}
static void travel_to(int r);
static void rest(int m) { restUntil(m); populate(); apply_tint(dayMin(), 0); save_now(); menu_close(M_PLAY); static char tb[40]; char *p = scat(tb, "You wake at "); clockStr(p); toast(tb); }
static void menu_select(void) {
  switch (menuId) {
    case MN_PAUSE:
      if (focus == 0) menu_close(M_PLAY);
      else if (focus == 1) open_guide(0);
      else if (focus == 2) open_travel();
      else if (focus == 3) { soundOn = !soundOn; S.sound = soundOn; open_pause(); focus = 3; draw_menu(); }
      else { save_now(); mode = M_TITLE; redraw_mode(); }
      break;
    case MN_CAMP: {
      const char *l = items[focus].label;
      if (focus == 0) start_espresso();
      else if (focus == 1 && S.biltongAt < 0) { S.biltongAt = gameMin(); sfx(SFX_OK); toast("Biltong hung in the box. Patience."); open_camp(); focus = 1; draw_menu(); }
      else if (focus == 1 && biltongReady()) { S.pieces += 3; S.biltongAt = -1; sfx(SFX_STAR); toast("3 pieces of biltong. Moose is very interested."); open_camp(); }
      else if (focus == 2) { S.pieces--; S.ration = 1; sfx(SFX_OK); toast("Chewy, salty, perfect. Longer breath holds."); open_camp(); focus = 2; draw_menu(); }
      else if (l[0] == 'R') { static const int H[4] = { 330, 720, 1080, 1320 }; rest(H[focus - 3]); }
      else menu_close(M_PLAY);
      break; }
    case MN_TRAVEL: travel_to(focus); break;
    case MN_CAMSET:
      if (focus == 0) { int z = S.zoom > S.lens ? S.lens : S.zoom; S.zoom = (z + 1) % (S.lens + 1); C.w = CROPW[S.zoom]; C.h = C.w * 2 / 3; open_camset(); focus = 0; draw_menu(); }
      else if (items[focus].label[0] == 'S') { S.shutter ^= 1; open_camset(); }
      else if (items[focus].label[0] == 'A') { S.aperture ^= 1; open_camset(); }
      else if (items[focus].label[0] == 'I') { S.iso ^= 1; open_camset(); }
      else menu_close(M_CAMERA);
      break;
  }
}
static void menu_back(void) {
  if (menuId == MN_CAMSET) menu_close(M_CAMERA); else if (menuId == MN_TRAVEL && prevMode == M_MENU) open_pause(); else menu_close(M_PLAY);
}
static void travel_to(int r) {
  if (r == curRegion) { P.x = spawnX << 8; P.y = spawnY << 8; place_dogs(); menu_close(M_PLAY); toast("Back at the trailhead."); return; }
  S.ration = 0; S.px = 0; cv_clear(); cv_text(80, 72, "Driving...", C_CREAM); load_region(r, 0); save_now(); menu_close(M_PLAY);
  toast(REGIONS[r].name);
}
static void visit_office(void) {
  const Assign *a = curA();
  if (S.done) { say1("Isabel", "Your cover is framed by the door. \"The guide isn't finished until all twenty are in it.\"", 0); return; }
  say1(0, "The Foothills Ledger. Isabel looks up from a stack of proofs.", 0);
  static char b[64]; char *p = scat(b, "\"Current assignment: "); p = scat(p, a->title); scat(p, ".\"");
  say1("Isabel", b, 0); say1("Isabel", a->brief, 0);
}

/* ================= assignments ================= */
static void after_reward(void);
static int pendingConcept, pendingNew, pendingCheck;
static void complete_assignment(void) {
  const Assign *a = &ASSIGN[S.aIndex];
  if (mode == M_CAMERA) exit_camera();
  if (a->essay) { say1(0, "Your phone buzzes. It's Isabel.", 0); say1("Isabel", "\"Sixteen species. That's a field guide, babe. Come home and pick your six best for the cover story.\"", open_essay); return; }
  static char b[48]; char *p = scat(b, "\""); p = scat(p, a->title); scat(p, ": got it. Good work.\"");
  if (a->lens >= 0) { if (a->lens > S.lens) S.lens = a->lens; S.zoom = a->lens; }
  if (a->concept) S.concepts |= 1 << a->concept;
  if (a->region >= 0) S.unlocked |= 1 << a->region;
  pendingConcept = a->concept; S.aIndex++; S.aProg = 0; pendingNew = 1;
  sfx(SFX_FANFARE);
  say1(0, "Your phone buzzes. It's Isabel.", 0); say1("Isabel", b, 0); say1("Isabel", a->reward, after_reward);
  save_now(); hudDirty = 1;
}
static void brief_next(void) {
  const Assign *n = curA(); if (!n) return;
  static char b[48]; char *p = scat(b, "New assignment: "); scat(p, n->title);
  say1("Isabel", b, 0); say1("Isabel", n->brief, n->teach == 3 ? 0 : check_guide_goals);
  if (n->teach == 3) sayv("Field tip", teach_sniff, check_guide_goals);
}
static void after_reward(void) {
  int c = pendingConcept; pendingConcept = 0;
  if (c == 1) sayv("Field tip", teach_shutter, brief_next);
  else if (c == 2) sayv("Field tip", teach_aperture, brief_next);
  else if (c == 3) sayv("Field tip", teach_iso, brief_next);
  else brief_next();
}
static void check_guide_goals(void) {
  const Assign *a = curA(); if (!a) return;
  for (int i = 0; i < a->ngoals; i++) if (a->goals[i].guide && guideCount() >= a->goals[i].guide) S.aProg |= 1 << i;
  if (popcount(S.aProg) >= a->ngoals && a->essay) { if (mode == M_PLAY) complete_assignment(); else pendingCheck = 1; }
  hudDirty = 1; save_now();
}

/* ================= photo display (guide/essay/cards) ================= */
static int shownRegion = -1;
static void show_photo(const Photo *ph, int wx, int wy, int ww, int wh) {
  int loaded = shownRegion >= 0 ? shownRegion : curRegion;
  if (ph->region != loaded) { u16 dc = DISPCNT; DISPCNT = dc & ~0x0E00; gen_region(ph->region); load_tileset(ph->region); DISPCNT = dc; }
  shownRegion = ph->region == curRegion ? -1 : ph->region;
  int x0 = ph->cx - ph->cw / 2, y0 = ph->cy - ph->ch / 2;
  camX = ph->cx - (wx + ww / 2); camY = ph->cy - (wy + wh / 2);
  draw_world(1); scroll_world();
  static const int tm[9] = { 0, 390, 720, 0, 1140, 0, 0, 0, 1380 };
  apply_tint(tm[ph->tod], ph->dark);
  for (int i = 0; i < ph->n && i < 3; i++) {
    const SpriteSet *s = &SPRITES[ph->sub[i].spr]; int bank = 10 + i;
    for (int k = 0; k < 16; k++) palBase[256 + bank * 16 + k] = s->pal[k];
    upload(TILE_ANIM + (9 + i) * 64, ph->sub[i].spr, ph->sub[i].pose, ph->sub[i].frame, -1);
    dl_set(ph->sub[i].spr, ph->sub[i].x, ph->sub[i].y, TILE_ANIM + (9 + i) * 64, bank, ph->sub[i].flip, 2, 100 - i);
  }
  apply_tint(tm[ph->tod], ph->dark);
  (void)x0; (void)y0;
  invalidate_slots();
}
static void restore_world(void) {
  if (shownRegion >= 0 && shownRegion != curRegion) { gen_region(curRegion); load_tileset(curRegion); }
  shownRegion = -1;
  int bank = 4; for (int s = 0; s < 20; s++) if (SPECIES[s].region == curRegion) { for (int i = 0; i < 16; i++) palBase[256 + bank * 16 + i] = SPRITES[SPECIES[s].sprite].pal[i]; bank++; }
  apply_tint(dayMin(), 0); invalidate_slots();
}
static void draw_photo_card(void) {
  int vx, vy; cam_view(&vx, &vy);
  cv_clear();
  cv_frame(4, 102, 232, 54);
  if (lastSp < 0) { cv_text(12, 106, "Just scenery", C_INK); cv_text(12, 118, "Nothing in the frame this time. Pretty, though.", C_MUTED); cv_text(12, 140, "A: back to the viewfinder", C_RED); return; }
  const Species *sp = &SPECIES[lastSp];
  cv_text(12, 105, sp->name, C_INK);
  char st[8]; for (int i = 0; i < 3; i++) st[i] = i < lastStars ? '\200' : '\201'; st[3] = 0;
  int w = text_w(sp->name); cv_text(18 + w, 105, st, C_RED);
  if (lastNew) { int nw = text_w("NEW ENTRY"); cv_rect(228 - nw - 6, 105, nw + 6, 11, C_RED); cv_text(228 - nw - 3, 105, "NEW ENTRY", C_PAPER); }
  char b[64]; char *p = scat(b, sp->beh[lastBeh].name); p = scat(p, " \203 "); scat(p, todName(lastPhoto.tod));
  cv_text(12, 116, b, C_MUTED);
  for (int i = 0; i < nNotes; i++) cv_text(12, 127 + i * 9, notes[i], C_INK);
}
static void photo_update(void) {
  if (HIT(KEY_A) || HIT(KEY_B)) { mode = M_CAMERA; redraw_mode(); if (lastSp >= 0) after_photo(); }
}

/* ---- guide ---- */
static int gFocus;
static void draw_guide(void) {
  page("Field Guide", 0);
  char b[32]; char *p = sfmt_int(b, guideCount()); scat(p, " of 20 documented"); cv_text(90, 8, b, C_MUTED);
  for (int i = 0; i < 20; i++) {
    int col = i / 10, row = i % 10, x = 10 + col * 112, y = 22 + row * 12;
    if (i == gFocus) { cv_rect(x - 2, y - 1, 110, 12, C_PAPER2); cv_rect(x - 2, y - 1, 2, 12, C_RED); }
    int fc = i == gFocus ? C_RED : C_INK;
    char n[4] = { '0' + (i + 1) / 10, '0' + (i + 1) % 10, 0 };
    cv_text(x + 1, y, n, C_MUTED);
    if (S.stars[i]) { cv_text_clip(x + 15, y, SPECIES[i].name, fc, 76); char st[4]; int k; for (k = 0; k < S.stars[i]; k++) st[k] = '\200'; st[k] = 0; cv_text(x + 100, y, k == 3 ? "\200" : "", C_OCHRE); }
    else cv_text(x + 15, y, ". . .", C_GREY);
  }
  cv_rect(8, 143, 224, 11, C_PAPER2); cv_text(12, 143, "A: open   B: back", C_MUTED);
}
static void open_guide(int f) { gFocus = f; mode = M_GUIDE; draw_guide(); }
static void guide_update(void) {
  if (HIT(KEY_DOWN)) { gFocus = (gFocus + 1) % 20; draw_guide(); sfx(SFX_BLIP); }
  if (HIT(KEY_UP)) { gFocus = (gFocus + 19) % 20; draw_guide(); sfx(SFX_BLIP); }
  if (HIT(KEY_RIGHT) || HIT(KEY_LEFT)) { gFocus = (gFocus + 10) % 20; draw_guide(); sfx(SFX_BLIP); }
  if (HIT(KEY_A)) open_entry(gFocus);
  if (HIT(KEY_B) || HIT(KEY_START)) { open_pause(); focus = 1; draw_menu(); }
}
static int eIdx, eScroll, eMore;
static void draw_entry(void) {
  const Species *sp = &SPECIES[eIdx]; int known = S.stars[eIdx] > 0;
  cv_clear(); cv_frame(4, 4, 232, 152);
  char b[48]; char *p = scat(b, "No. "); p = sfmt_int(p, eIdx + 1); p = scat(p, " \203 "); scat(p, REGIONS[sp->region].name);
  cv_text(10, 6, b, C_RED);
  cv_text(10, 16, known ? sp->name : "Unknown", C_INK);
  // photo window (transparent hole) at 10..122 x 28..100
  cv_rect(9, 27, 114, 74, C_INK); cv_rect(10, 28, 112, 72, C_CLR);
  int y = 28;
  if (known) { int ll = cv_wrap(128, 16, 104, sp->latin, C_MUTED, 9, -1); char st[4]; for (int i = 0; i < 3; i++) st[i] = i < S.stars[eIdx] ? '\200' : '\201'; st[3] = 0; y = 16 + ll * 9 + 1; cv_text(128, y, st, C_RED); y += 11; }
  else y = 30;
  cv_text(128, y, "Behaviours", C_INK); y += 10;
  for (int i = 0; i < sp->nbeh; i++) {
    int got = S.behs[eIdx] & (1 << i);
    cv_rect(128, y + 2, 6, 6, got ? C_RED : C_INK); if (!got) cv_rect(129, y + 3, 4, 4, C_PAPER);
    cv_wrap(137, y, 96, got ? sp->beh[i].name : (sp->beh[i].special ? "? rare behaviour" : "?"), C_INK, 9, -1); y += got && text_w(sp->beh[i].name) > 96 ? 19 : 10;
  }
  const char *txt = known ? sp->notes : sp->hint;
  if (!known) cv_text(10, 103, "Not yet photographed.", C_MUTED);
  { const char *t0 = txt; int skip = eScroll; while (skip-- > 0) { int f = wrap_fit(t0, 220, 4); if (!t0[f]) break; t0 += f; while (*t0 == ' ') t0++; }
    int n = wrap_fit(t0, 220, known ? 4 : 3); char buf[200]; if (n > 199) n = 199; memcpy(buf, t0, n); buf[n] = 0;
    cv_wrap(10, known ? 103 : 114, 220, buf, C_INK, 10, -1); eMore = t0[n] != 0; }
  cv_text(10, 146, eMore ? "v more" : (eScroll ? "^ back" : ""), C_RED); cv_text(150, 146, "< prev  next >", C_MUTED);
  if (known) show_photo(&S.photo[eIdx], 10, 28, 112, 72);
  else {
    // ink silhouette of the animal
    const SpriteSet *s = &SPRITES[sp->sprite];
    upload(TILE_ANIM + 9 * 64, sp->sprite, sp->pIdle, 0, -1);
    camX = 0; camY = 0;
    int bw = OBJW[s->shape][s->size], bh = OBJH[s->shape][s->size];
    dl_add(100, 66 - bw / 2, 64 - bh / 2, s->shape, s->size, TILE_ANIM + 9 * 64, 9, 0, 0);
    for (int i = 0; i < 16 * 16 * 12; i++) { } // (no-op: BG hidden under paper)
    cv_rect(10, 28, 112, 72, C_PAPER2);
  }
}
static void open_entry(int i) { eIdx = i; eScroll = 0; mode = M_ENTRY; draw_entry(); }
static void entry_update(void) {
  if (HIT(KEY_RIGHT) || HIT(KEY_R)) { eIdx = (eIdx + 1) % 20; eScroll = 0; draw_entry(); sfx(SFX_BLIP); }
  else if (HIT(KEY_LEFT) || HIT(KEY_L)) { eIdx = (eIdx + 19) % 20; eScroll = 0; draw_entry(); sfx(SFX_BLIP); }
  else if (HIT(KEY_DOWN) && eMore) { eScroll++; draw_entry(); sfx(SFX_BLIP); }
  else if (HIT(KEY_UP) && eScroll) { eScroll--; draw_entry(); sfx(SFX_BLIP); }
  else if (HIT(KEY_B) || HIT(KEY_A)) { restore_world(); open_guide(eIdx); }
  else { // keep the photo sprites on screen
    if (S.stars[eIdx]) { const Photo *ph = &S.photo[eIdx]; for (int i = 0; i < ph->n && i < 3; i++) dl_set(ph->sub[i].spr, ph->sub[i].x, ph->sub[i].y, TILE_ANIM + (9 + i) * 64, 10 + i, ph->sub[i].flip, 2, 100 - i); }
    else { const SpriteSet *s = &SPRITES[SPECIES[eIdx].sprite]; int bw = OBJW[s->shape][s->size], bh = OBJH[s->shape][s->size]; dl_add(100, 66 - bw / 2, 64 - bh / 2, s->shape, s->size, TILE_ANIM + 9 * 64, 9, 0, 0); }
  }
}

/* ---- espresso ---- */
static int espT, espDone, espWait, espNeedle;
static void draw_espresso(void) {
  cv_clear(); cv_frame(20, 20, 200, 120);
  cv_text(80, 26, "Morning espresso", C_RED);
  // gauge arc
  for (int k = 0; k <= 128; k++) {
    int ang = 128 + k; int col = (k >= 79 && k <= 92) ? C_GREEN : ((k >= 67 && k < 79) || (k > 92 && k <= 105)) ? C_OCHRE : C_MUTED;
    for (int r = 34; r < 40; r++) cv_pix(120 + (icos(ang) * r >> 12), 108 + (isin(ang) * r >> 12), col);
  }
  cv_text(30, 116, espDone ? notes[0] : "Press A when the needle hits green.", C_INK);
}
static void start_espresso(void) { mode = M_ESPRESSO; espT = 0; espDone = 0; espWait = 0; draw_espresso(); }
static void espresso_update(void) {
  if (!espDone) {
    espT++; espNeedle = (isin((espT * 2) - 64) + 4096) * 128 / 8192; // 0..128 sweep
    if (HIT(KEY_A)) {
      espDone = 1; S.espUsed = 1;
      int n = espNeedle, perfect = n >= 79 && n <= 92, ok = n >= 67 && n <= 105;
      S.steady = perfect ? 2 : ok ? 1 : 0;
      const char *const *L = perfect ? esp_perfect : ok ? esp_ok : esp_bad; int cnt = 0; while (L[cnt]) cnt++;
      char *p = scat(notes[0], L[rndn(cnt)]); (void)p;
      sfx(perfect ? SFX_STAR : ok ? SFX_OK : SFX_BAD); espWait = 70; save_now(); draw_espresso();
      cv_text(30, 128, perfect ? "Steady hands: big" : ok ? "Steady hands: small" : "No effect", C_MUTED);
    }
  } else if (--espWait <= 0 && (HIT(KEY_A) || HIT(KEY_B))) { open_camp(); }
  int k = espNeedle * 16 / 128; if (k > 16) k = 16;
  const ObjGfx *g = &OBJGFX[OG_NEEDLE0 + k];
  dma_copy((void *)(0x06010000 + TILE_NEEDLE * 32), g->tiles, g->ntiles * 32);
  dl_add(200, 120 - 32, 108 - 31, g->shape, g->size, TILE_NEEDLE, 3, 0, 0);
}

/* ---- essay + ending ---- */
static u8 pick[20], nPick, eFocus, cand[20], nCand, eTop;
static void draw_essay(void) {
  page("The Essay", 0);
  char b[40]; char *p = scat(b, "Pick your six best. "); p = sfmt_int(p, nPick); scat(p, "/6"); cv_text(90, 8, b, C_MUTED);
  cv_rect(127, 23, 106, 70, C_INK); cv_rect(128, 24, 104, 68, C_CLR);
  if (eFocus < eTop) eTop = eFocus; if (eFocus > eTop + 11) eTop = eFocus - 11;
  if (eTop) cv_text(116, 22, "^", C_RED);
  for (int i = eTop; i <= nCand; i++) {
    int y = 22 + (i - eTop) * 10; if (y > 136) { cv_text(116, 136, "v", C_RED); break; }
    int f = i == eFocus;
    if (f) cv_rect(8, y - 1, 116, 11, C_RED);
    if (i == nCand) { cv_text(12, y, "Send to press", f ? C_PAPER : C_RED); break; }
    int s = cand[i]; char st[4]; for (int k = 0; k < 3; k++) st[k] = k < S.stars[s] ? '\200' : ' '; st[3] = 0;
    cv_text(12, y, pick[s] ? "\204" : " ", f ? C_PAPER : C_RED);
    cv_text_clip(22, y, SPECIES[s].name, f ? C_PAPER : C_INK, 100);
  }
  if (eFocus < nCand) show_photo(&S.photo[cand[eFocus]], 128, 24, 104, 68);
}
static void open_essay(void) {
  nCand = 0; nPick = 0; memset(pick, 0, sizeof pick);
  for (int st = 3; st >= 1; st--) for (int s = 0; s < 20; s++) if (S.stars[s] == st) cand[nCand++] = s;
  for (int i = 0; i < nCand && nPick < 6; i++) { pick[cand[i]] = 1; nPick++; }
  eFocus = 0; eTop = 0; mode = M_ESSAY; draw_essay();
}
static int endPage, endT, endSlide;
static void essay_update(void) {
  if (HIT(KEY_DOWN)) { eFocus = (eFocus + 1) % (nCand + 1); restore_world(); draw_essay(); }
  if (HIT(KEY_UP)) { eFocus = (eFocus + nCand) % (nCand + 1); restore_world(); draw_essay(); }
  if (HIT(KEY_A)) {
    if (eFocus == nCand) {
      if (nPick != 6) { sfx(SFX_BAD); cv_rect(128, 96, 104, 11, C_RED); cv_text(132, 96, "Pick exactly six", C_PAPER); return; }
      int k = 0; for (int i = 0; i < nCand; i++) if (pick[cand[i]]) S.essay[k++] = cand[i];
      S.done = 1; save_now(); sfx(SFX_FANFARE); mode = M_END; endPage = 0; endT = 0; endSlide = 0; restore_world(); redraw_mode(); return;
    }
    int s = cand[eFocus]; if (pick[s]) { pick[s] = 0; nPick--; } else if (nPick < 6) { pick[s] = 1; nPick++; } else sfx(SFX_BAD);
    draw_essay();
  }
  if (eFocus < nCand) { const Photo *ph = &S.photo[cand[eFocus]]; for (int i = 0; i < ph->n && i < 3; i++) dl_set(ph->sub[i].spr, ph->sub[i].x, ph->sub[i].y, TILE_ANIM + (9 + i) * 64, 10 + i, ph->sub[i].flip, 2, 100 - i); }
}
static void draw_end(void) {
  cv_clear();
  if (endPage == 0) {
    cv_frame(4, 4, 232, 152);
    cv_text(40, 7, "THE FOOTHILLS LEDGER \203 SUNDAY", C_INK);
    cv_rect(8, 18, 224, 1, C_INK);
    cv_text(120 - text_w("Field Notes: Sawtooth") / 2, 21, "Field Notes: Sawtooth", C_INK);
    cv_text(120 - text_w("Photos by Andre, with Moose and Rue") / 2, 32, "Photos by Andre, with Moose and Rue", C_RED);
    cv_rect(31, 44, 178, 74, C_INK); cv_rect(32, 45, 176, 72, C_CLR);
    int s = S.essay[endSlide % 6];
    char b[48]; char *p = sfmt_int(b, endSlide % 6 + 1); p = scat(p, "/6  "); scat(p, SPECIES[s].name);
    cv_text(32, 120, b, C_MUTED);
    cv_wrap(12, 131, 216, "One rookie and two very good dogs spent a season learning to be patient.", C_INK, 10, -1);
    show_photo(&S.photo[s], 32, 45, 176, 72);
  } else {
    restore_world();
    cv_frame(4, 4, 232, 152);
    cv_text(80, 14, "Thanks for playing", C_INK);
    cv_wrap(16, 34, 208, "Made for Andre. Starring Moose and Rue, with Isabel as editor-in-chief.", C_INK, 11, -1);
    cv_wrap(16, 64, 208, "Every species here is real, and all of them live in Idaho. Go look for them, from a respectful distance.", C_INK, 11, -1);
    char b[64]; char *p = scat(b, "Postgame: all 20 species and every rare behaviour. "); p = sfmt_int(p, guideCount()); scat(p, "/20 so far.");
    cv_wrap(16, 104, 208, b, C_MUTED, 11, -1);
    cv_text(70, 140, "A: keep exploring", C_RED);
  }
}
static void end_update(void) {
  if (endPage == 0) {
    if (++endT > 180) { endT = 0; endSlide++; draw_end(); }
    const Photo *ph = &S.photo[S.essay[endSlide % 6]];
    for (int i = 0; i < ph->n && i < 3; i++) dl_set(ph->sub[i].spr, ph->sub[i].x, ph->sub[i].y, TILE_ANIM + (9 + i) * 64, 10 + i, ph->sub[i].flip, 2, 100 - i);
    if (HIT(KEY_A)) { endPage = 1; draw_end(); }
  } else if (HIT(KEY_A) || HIT(KEY_B)) { mode = M_PLAY; redraw_mode(); }
}

/* ================= title ================= */
static int titleFocus, hasSave;
static void draw_title(void) {
  cv_clear();
  cv_text(84, 22, "Field Notes", C_INK); cv_text(92, 34, "S A W T O O T H", C_RED);
  if (hasSave) { cv_rect(80, 120, 80, 12, titleFocus == 0 ? C_RED : C_PAPER); cv_text(98, 121, "Continue", titleFocus == 0 ? C_PAPER : C_INK); }
  cv_rect(80, 136, 80, 12, (titleFocus == 1 || !hasSave) ? C_RED : C_PAPER); cv_text(hasSave ? 94 : 104, 137, hasSave ? "New game" : "Start", (titleFocus == 1 || !hasSave) ? C_PAPER : C_INK);
}
static void show_title(void) {
  DISPCNT = 0x1340 & ~0x2000; // BG0, BG1, OBJ
  BGCNT(1) = (0 << 2) | (26 << 8) | (2) | (0 << 14);
  dma_copy((void *)0x06000000, title_tiles, sizeof title_tiles);
  for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++) VRAM[(0xD000 >> 1) + y * 32 + x] = (x < 30 && y < 20) ? title_map[y * 30 + x] : 0;
  for (int i = 0; i < 192; i++) palBase[i] = title_pal[i];
  BGHOFS(1) = 0; BGVOFS(1) = 0;
  for (int i = 0; i < 512; i++) palOut[i] = palBase[i];
  hasSave = sram_load(&S, sizeof S); titleFocus = hasSave ? 0 : 1;
  draw_title();
}
static void intro_done(void);
static void start_game(int fresh) {
  if (fresh || !hasSave) {
    memset(&S, 0, sizeof S); S.unlocked = 1; S.biltongAt = -1; S.sound = 1;
  }
  soundOn = S.sound;
  world_bgcnt();
#ifdef TEST
  if (SRAM[0x7100]) { S.region = SRAM[0x7100] - 1; S.px = 0; }
#endif
  load_region(S.region, !fresh && hasSave);
  mode = M_PLAY; redraw_mode();
  if (fresh || !hasSave) {
    say1(0, "Boise, Idaho.", 0);
    say1(0, "You've just been hired as a freelance wildlife photographer for the Foothills Ledger, a small paper with a big readership of bird people.", 0);
    say1(0, "Your crew: Moose, a big brown dog with a nose like a bloodhound, and Rue, a sharp little dog who points at anything that breathes.", 0);
    say1(0, "Your editor is Isabel. Yes, your wife. She runs the Ledger, and she's waiting at the office just up the trail from your truck.", intro_done);
  } else toast("Welcome back. L: listen for wildlife");
#ifdef TEST
  if (HELD(KEY_L)) { // debug: unlock everything and fake 16 photos for the endgame
    S.unlocked = 31; S.lens = 3; S.concepts = 14;
    for (int s = 0; s < 16; s++) { S.stars[s] = 1 + s % 3; S.behs[s] = 1; Photo *ph = &S.photo[s]; memset(ph, 0, sizeof *ph);
      ph->cx = spawnX; ph->cy = spawnY - 20; ph->cw = 160; ph->ch = 106; ph->tod = TOD_DAWN; ph->region = 0; ph->n = 1;
      ph->sub[0].spr = SPECIES[s].sprite; ph->sub[0].pose = SPECIES[s].pIdle; ph->sub[0].x = spawnX + 24; ph->sub[0].y = spawnY - 8; }
    S.aIndex = 10; S.aProg = 0; say1(0, "[debug] endgame", check_guide_goals); return;
  }
  for (int i = 0; i < MAXA; i++) if (A[i].active && A[i].state != ST_HIDDEN) {
    Animal *a = &A[i]; a->t = 30000; a->state = ST_IDLE;
    P.x = a->x - (40 << 8); P.y = a->y; P.dir = 1; place_dogs();
    windA = windTarget = iatan2((P.y - a->y) >> 8, (P.x - a->x) >> 8); windT = 30000; break;
  }
#endif
}
static void intro_done(void) {
  say1("Isabel", "\"Morning, photographer. Here's how this works: I give you assignments, you bring me pictures, and nobody gets eaten.\"", 0);
  say1("Isabel", ASSIGN[0].brief, 0);
  if (tod() == TOD_NIGHT) say1("Isabel", "\"Also, it's the middle of the night. The deer are out, but the light is terrible. Camp is west of the truck if you'd rather sleep till dawn.\"", 0);
  say1("Isabel", "Tip: walk into the sage and watch Rue. When she points, something's nearby. Press L to stop and listen. START opens your notes.", 0);
  S.flags |= F_INTRO; save_now();
}
static void title_update(void) {
  if (hasSave && (HIT(KEY_UP) || HIT(KEY_DOWN))) { titleFocus ^= 1; draw_title(); sfx(SFX_BLIP); }
  if (HIT(KEY_A) || HIT(KEY_START)) { sfx(SFX_OK); start_game(!hasSave || titleFocus == 1); }
}

/* ================= mode redraw ================= */
static void redraw_mode(void) {
  if (mode == M_TITLE) { show_title(); return; }
  cv_clear();
  if (mode == M_PLAY || mode == M_CAMERA || mode == M_DIALOG) hudDirty = 1;
  if (mode == M_DIALOG) dlg_draw();
  if (mode == M_END) draw_end();
}

static void save_now(void) { S.px = P.x >> 8; S.py = P.y >> 8; S.dir = P.dir; S.region = curRegion; sram_save(&S, sizeof S); }

/* ================= frame: draw sprites ================= */
static void edge_arrow(int wx, int wy, int bob) {
  int sx = wx - camX, sy = wy - camY;
  if (sx >= 8 && sx <= 232 && sy >= 24 && sy <= 160) { dl_add(997, sx - 4, sy - 11 - bob, 0, 0, ogBase[OG_ARROWV], 3, 2, 1); return; }
  int cx = 120, cy = 84, dx = sx - cx, dy = sy - cy, adx = dx < 0 ? -dx : dx, ady = dy < 0 ? -dy : dy;
  if (adx * 66 > ady * 112) { int x = dx > 0 ? 228 - bob : 4 + bob, y = cy + dy * 112 / (adx ? adx : 1); if (y < 18) y = 18; if (y > 146) y = 146; dl_add(997, x, y - 4, 0, 0, ogBase[OG_ARROW], 3, dx < 0, 1); }
  else { int y = dy > 0 ? 148 - bob : 16 + bob, x = cx + dx * 66 / (ady ? ady : 1); if (x < 6) x = 6; if (x > 226) x = 226; dl_add(997, x - 4, y, 0, 0, ogBase[OG_ARROWV], 3, dy > 0 ? 2 : 0, 1); }
}
static void draw_finders(void) {
  if (mode != M_PLAY && mode != M_DIALOG) return;
  int bob = (frameCount >> 3) & 1 ? 2 : 0;
  if (scanT && ((scanT >> 3) & 3) != 0) for (int i = 0; i < MAXA; i++) {
    Animal *a = &A[i]; if (!a->active || a->state == ST_GONE || a->state == ST_HIDDEN) continue;
    if (idist((a->x - P.x) >> 8, (a->y - P.y) >> 8) > 420) continue;
    { int x, y, w, h; sprite_box(a, &x, &y, &w, &h); edge_arrow(x + w / 2, y, bob); }
  }
  if (dogs[1].pointA >= 0 && dogs[1].pointT > 0) { Animal *a = &A[dogs[1].pointA]; if (a->active && a->state != ST_GONE) { int x, y, w, h; sprite_box(a, &x, &y, &w, &h); edge_arrow(x + w / 2, y, bob); } }
}
static void draw_entities(void) {
  draw_finders();
  // static objects
  for (int i = 0; i < nObjs; i++) {
    Obj *o = &objs[i];
    if (o->og == 255) { int dir = ((windA + 16) & 255) >> 5, f = (frameCount >> 4) & 1; dl_og(OG_FLAG0_0 + dir * 2 + f, o->x, o->y, 0, 2, o->y); }
    else dl_og(o->og, o->x, o->y, 0, 2, o->y);
  }
  // animals
  int px = P.x >> 8, py = P.y >> 8;
  for (int i = 0; i < MAXA; i++) {
    Animal *a = &A[i]; if (!a->active || a->state == ST_GONE) continue;
    int ax = a->x >> 8, ay = a->y >> 8;
    if (ax - camX < -48 || ax - camX > 288 || ay - camY < -16 || ay - camY > 220) continue;
    if (a->state == ST_HIDDEN) { if (idist(ax - px, ay - py) < 96 && ((frameCount >> 3) & 3)) dl_og(OG_PAW, ax - 2, ay - 6, 0, 2, ay - 6); continue; }
    const Species *sp = &SPECIES[a->sp];
    int pose = animal_pose(a);
    upload(TILE_ANIM + a->slot * 64, sp->sprite, pose, a->frame, a->slot);
    int flip = sp->kind == 2 ? !a->flip : a->flip; // fish art faces right
    dl_set(sp->sprite, ax, ay - a->alt, TILE_ANIM + a->slot * 64, spBank[a->sp], flip, 2, ay + (a->alt > 1 ? 40 : 0));
  }
  // dogs
  for (int k = 0; k < 2; k++) {
    Dog *d = &dogs[k]; int set = k ? SPR_DOG_RUE : SPR_DOG_MOOSE, tile = k ? TILE_DOG1 : TILE_DOG0;
    upload(tile, set, d->pose, d->frame, 12 + k);
    dl_set(set, d->x >> 8, d->y >> 8, tile, 1 + k, d->flip, 2, d->y >> 8);
    if (k == 1 && d->pointA >= 0) dl_og(OG_BUBBLE, (d->x >> 8) + 2, (d->y >> 8) - 14, 0, 1, 999);
    if (d->heart > 0) dl_og(OG_HEART, (d->x >> 8) + 3, (d->y >> 8) - 16 - (96 - d->heart) / 12, 0, 1, 999);
  }
  int pose = (mode == M_CAMERA ? 4 : 0) + P.dir;
  upload(TILE_PLAYER, SPR_PLAYER, pose, P.frame, 14);
  dl_set(SPR_PLAYER, px, py, TILE_PLAYER, 0, 0, 2, py);
}
static void cv_text_sh(int x, int y, const char *s, int c) { cv_text(x + 1, y + 1, s, C_DARK); cv_text(x, y, s, c); }
static void af_scan(int vx, int vy) {
  int best = -1, bestSc = 0;
  for (int i = 0; i < MAXA; i++) {
    Animal *a = &A[i]; if (!a->active || a->state == ST_HIDDEN || a->state == ST_GONE) continue;
    int x, y, w, h; sprite_box(a, &x, &y, &w, &h);
    int ix = (x + w < vx + C.w ? x + w : vx + C.w) - (x > vx ? x : vx), iy = (y + h < vy + C.h ? y + h : vy + C.h) - (y > vy ? y : vy);
    if (ix <= 0 || iy <= 0) continue;
    int ov = ix * iy * 100 / (w * h); if (ov < 30) continue;
    int cx = (x + w / 2 - vx) * 100 / C.w, cy = (y + h / 2 - vy) * 100 / C.h;
    int sc = ov * w * h / 100 * (120 - idist(cx - 50, cy - 50)) / 100 + 1;
    if (sc > bestSc) { bestSc = sc; best = i; afX = x; afY = y; afW = w; afH = h; afOk = ov >= 95 && (w * 100 / C.w >= 15 || h * 100 / C.h >= 15); }
  }
  int sp = best >= 0 ? A[best].sp : -1;
  if (sp != afSp) { afSp = sp; vfDirty = 1; }
}
static void draw_viewfinder(void) {
  int vx, vy; cam_view(&vx, &vy);
  int sx = vx - camX, sy = vy - camY;
  int x0 = sx < 0 ? 0 : sx, x1 = sx + C.w > 240 ? 240 : sx + C.w, y0 = sy < 0 ? 0 : sy, y1 = sy + C.h > 160 ? 160 : sy + C.h;
  DISPCNT |= 0x2000; WIN0H = (x0 << 8) | x1; WIN0V = (y0 << 8) | y1;
  WINOUT = 0x3F;
  if (flashT > 0) { WININ = 0x3F; BLDCNT = (2 << 6) | 0x3E | 0x20; BLDY = flashT > 5 ? 16 : flashT * 3; flashT--; }
  else { WININ = 0x1F; BLDCNT = (3 << 6) | 0x3E | 0x20; BLDY = 10; }
  if (mode != M_CAMERA) return;
  // frame corners + centre cross
  dl_add(1000, sx, sy, 0, 0, ogBase[OG_CORNER], 3, 0, 0);
  dl_add(1000, sx + C.w - 8, sy, 0, 0, ogBase[OG_CORNER], 3, 1, 0);
  dl_add(1000, sx, sy + C.h - 8, 0, 0, ogBase[OG_CORNER], 3, 2, 0);
  dl_add(1000, sx + C.w - 8, sy + C.h - 8, 0, 0, ogBase[OG_CORNER], 3, 3, 0);
  dl_add(1000, sx + C.w / 2 - 4, sy + C.h / 2 - 4, 0, 0, ogBase[OG_CROSS], 3, 0, 0);
  // autofocus brackets on the best subject
  if ((frameCount & 3) == 0) af_scan(vx, vy);
  if (afSp >= 0) {
    int ax0 = afX - camX - 2, ay0 = afY - camY - 2, ax1 = afX + afW - camX + 2, ay1 = afY + afH - camY + 2;
    int g = afOk ? ogBase[OG_AFOK] : ogBase[OG_AF];
    if (!afOk && (frameCount & 8)) { ax0--; ay0--; ax1++; ay1++; }
    dl_add(1001, ax0, ay0, 0, 0, g, 3, 0, 0); dl_add(1001, ax1 - 8, ay0, 0, 0, g, 3, 1, 0);
    dl_add(1001, ax0, ay1 - 8, 0, 0, g, 3, 2, 0); dl_add(1001, ax1 - 8, ay1 - 8, 0, 0, g, 3, 3, 0);
  }
  // readouts in the dark margins
  int bm = breathMax(), hT = C.holding ? C.holdT : 0;
  static int lastState = -1; int st = hT > bm ? 3 : hT > 30 ? 2 : C.holding ? 1 : 0;
  if (st != lastState) { lastState = st; vfDirty = 1; }
  int ty = y0 >= 13 ? y0 - 12 : 2, by = y1 <= 147 ? y1 + 2 : 147;
  if (vfDirty) {
    vfDirty = 0;
    cv_rect(0, 0, 240, 14, C_CLR); cv_rect(0, 146, 240, 14, C_CLR);
    if (ty != 2) cv_rect(0, ty, 240, 12, C_CLR); if (by != 147) cv_rect(0, by, 240, 12, C_CLR);
    char b[64]; int z = S.zoom > S.lens ? S.lens : S.zoom; char *p = b; *p = 0;
    if (S.concepts & CON_SHUTTER) p = scat(p, S.shutter ? "1/60 " : "1/2000 ");
    if (S.concepts & CON_APERTURE) p = scat(p, S.aperture ? "f11 " : "f2.8 ");
    if (S.concepts & CON_ISO) p = scat(p, S.iso ? "ISO3200" : "ISO100");
    cv_text_sh(x0 + 2, ty, LENSN[z], C_CREAM);
    if (b[0]) cv_text_sh(x1 - text_w(b) - 2, ty, b, C_OCHRE);
    const char *lbl = st == 3 ? "Shaky!" : st == 2 ? "Release" : st == 1 ? "Breathe" : "Hold A";
    cv_text_sh(x0 + 42, by, lbl, st == 3 ? C_RED : st == 2 ? C_GREEN : C_CREAM);
    const char *nm = afSp < 0 ? "" : S.stars[afSp] ? SPECIES[afSp].name : "Unknown animal";
    int nw = text_w(nm); if (nw > x1 - x0 - 90) nw = x1 - x0 - 90;
    if (*nm) { cv_text_clip(x1 - nw - 1, by + 1, nm, C_DARK, nw); cv_text_clip(x1 - nw - 2, by, nm, afOk ? C_GREEN : C_CREAM, nw); }
  }
  // breath meter (redrawn each frame: tiny)
  int frac = 36 - hT * 36 / (bm + 60); if (frac < 0) frac = 0;
  if ((frameCount & 1) == 0) { cv_rect(x0 + 2, by + 3, 38, 6, C_DARK); cv_rect(x0 + 3, by + 4, frac, 4, st == 3 ? C_RED : st == 2 ? C_GREEN : C_CREAM); }
}

/* ================= night lantern (HDMA circle window) + ambient life ================= */
static u16 lanternTab[161]; static int lanternOn;
static void lantern_build(int cx, int cy) {
  static u8 half[48]; static int init;
  if (!init) { init = 1; for (int d = 0; d < 48; d++) half[d] = isqrt(48 * 48 - d * d); }
  for (int y = 0; y < 161; y++) {
    int dy = y - cy; if (dy < 0) dy = -dy;
    if (dy >= 48) { lanternTab[y] = 0; continue; }
    int h = half[dy], x0 = cx - h, x1 = cx + h; if (x0 < 0) x0 = 0; if (x1 > 240) x1 = 240; if (x1 <= x0) { lanternTab[y] = 0; continue; }
    lanternTab[y] = (x0 << 8) | x1;
  }
}
static void lantern_vblank(void) {
  DMA0CNT = 0;
  if (!lanternOn) return;
  WIN0H = lanternTab[0]; DMA0SAD = (u32)&lanternTab[1]; DMA0DAD = 0x04000040; DMA0CNT = 1 | (0xA240u << 16);
}
typedef struct { s16 x, y, vx, vy; u8 life, kind; } Mote;
static Mote motes[8];
static void update_ambient(void) {
  int night = tod() == TOD_NIGHT;
  for (int i = 0; i < 8; i++) {
    Mote *m = &motes[i];
    if (!m->life) {
      if ((rnd() & 31) != 0) continue;
      m->kind = night; m->x = (camX + (rnd() % 240)) << 4; m->y = (camY + 20 + (rnd() % 130)) << 4;
      if (!night && curRegion != 1 && curRegion != 3 && (rnd() & 1)) continue;
      m->vx = (s16)((isin(windA) * 12 >> 12) + (int)(rnd() % 9) - 4); m->vy = (s16)((int)(rnd() % 7) - 4); m->life = 120 + (rnd() & 127);
    }
    m->life--; m->x += m->vx; m->y += m->vy;
    if ((frameCount & 15) == 0) { m->vx += (int)(rnd() % 5) - 2; m->vy += (int)(rnd() % 5) - 2; if (m->vx > 10) m->vx = 10; if (m->vx < -10) m->vx = -10; if (m->vy > 8) m->vy = 8; if (m->vy < -8) m->vy = -8; }
    int sx = (m->x >> 4) - camX, sy = (m->y >> 4) - camY;
    if (sx < -8 || sx > 248 || sy < -8 || sy > 168) { m->life = 0; continue; }
    if (m->kind && ((m->life >> 4) & 3) == 0) continue; // fireflies blink
    dl_add(998, sx - 4, sy - 4, 0, 0, ogBase[m->kind ? OG_FLY : OG_MOTE], 3, 0, 1);
  }
}

/* ================= main ================= */
extern void irq_handler(void);
int main(void) {
  WAITCNT = 0x4317;
  math_init();
  IRQ_HANDLER = irq_handler; DISPSTAT = 8; IE = 1; IME = 1;
  DISPCNT = 0x0080;
  BGCNT(0) = (2 << 2) | (27 << 8) | 0; // text canvas: CB2, SB27, prio 0
  for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++) VRAM[(0xD800 >> 1) + y * 32 + x] = ((x < 30 && y < 20) ? y * 30 + x : 600) | (15 << 12);
  cv_clear();
  load_static_gfx(); invalidate_slots();
  snd_init();
  mode = M_TITLE; show_title();
  DISPCNT = 0x1340;
  int tintM = -1;
  for (;;) {
    vsync(); frameCount++;
    oam_flush(); flush_palette();
    if (mode != M_TITLE && mode != M_GUIDE && mode != M_ENTRY && mode != M_ESSAY && !(mode == M_END && endPage == 0)) scroll_world();
    input_poll();
    oamN = 0; dlN = 0;
    switch (mode) {
      case M_TITLE: title_update(); break;
      case M_PLAY: if (pendingCheck) { pendingCheck = 0; check_guide_goals(); } update_player(); break;
      case M_CAMERA: update_camera(); break;
      case M_DIALOG: dlg_update(); break;
      case M_MENU: menu_update(); break;
      case M_PHOTO: photo_update(); break;
      case M_GUIDE: guide_update(); break;
      case M_ENTRY: entry_update(); break;
      case M_ESPRESSO: espresso_update(); break;
      case M_ESSAY: essay_update(); break;
      case M_END: end_update(); break;
    }
    int live = mode == M_PLAY || mode == M_CAMERA || (mode == M_DIALOG && dlgReturn != M_PHOTO);
    if (lanternOn && !(mode == M_PLAY || mode == M_DIALOG)) { lanternOn = 0; DISPCNT &= ~0x6000; BLDCNT = 0; }
    if (mode != M_TITLE && curRegion >= 0 && (live || mode == M_PHOTO || mode == M_MENU || mode == M_ESPRESSO)) {
      if (live) { update_wind(); update_animals(); update_dogs(); }
      int inCam = mode == M_CAMERA || mode == M_PHOTO || (mode == M_MENU && menuId == MN_CAMSET) || (mode == M_DIALOG && dlgReturn == M_CAMERA);
      if (inCam) { camX = C.ax - 120; camY = C.ay - 80; }
      else { camX = (P.x >> 8) - 120; camY = (P.y >> 8) - 88; }
      if (camX < 0) camX = 0; if (camY < 0) camY = 0; if (camX > MW * TS - 240) camX = MW * TS - 240; if (camY > MH * TS - 160) camY = MH * TS - 160;
      if (mode != M_MENU && mode != M_ESPRESSO) { draw_world(0); draw_entities(); if (!inCam) update_ambient(); }
      int wantLantern = !inCam && tod() == TOD_NIGHT && (mode == M_PLAY || mode == M_DIALOG);
      if (inCam && mode != M_MENU) { lanternOn = 0; DISPCNT &= ~0x4000; draw_viewfinder(); }
      else if (wantLantern) {
        int cx = (P.x >> 8) - camX, cy = (P.y >> 8) - camY - 10; lanternOn = 1;
#define CL(v, hi) ((v) < 0 ? 0 : (v) > (hi) ? (hi) : (v))
        WIN0H = (CL(cx - 46, 240) << 8) | CL(cx + 46, 240); WIN0V = (CL(cy - 24, 160) << 8) | CL(cy + 24, 160);
        WIN1H = (CL(cx - 24, 240) << 8) | CL(cx + 24, 240); WIN1V = (CL(cy - 40, 160) << 8) | CL(cy + 40, 160);
        DISPCNT |= 0x6000; WININ = 0x1F1F; WINOUT = 0x3F; BLDCNT = (3 << 6) | 0x3E | 0x20; BLDY = 8;
      }
      else { lanternOn = 0; if (DISPCNT & 0x6000) { DISPCNT &= ~0x6000; BLDCNT = 0; } }
      if ((frameCount & 63) == 0) { int m = dayMin(); if (m / 10 != tintM) { tintM = m / 10; apply_tint(m, 0); } if (todOf(m) != lastTod) populate(); if ((frameCount & 1023) == 0) save_now(); { static int lastMin = -1; if (m != lastMin) { lastMin = m; hudDirty = 1; } } }
      if (toastT > 0 && --toastT == 0) hudDirty = 1;
      if (mode == M_PLAY && hudDirty) draw_hud();
      else if (mode == M_DIALOG && hudDirty && dlgReturn != M_CAMERA && dlgReturn != M_PHOTO) draw_hud_top();
      else hudDirty = 0;
    }
    snd_tick(curRegion < 0 ? 0 : curRegion, curRegion < 0 ? TOD_DAY : tod(), mode == M_CAMERA);
    if (mode == M_DIALOG || mode == M_PLAY) { if ((frameCount % 300) == 0 && (tod() & (TOD_DAWN | TOD_DAY)) && curRegion >= 0) sfx(SFX_CHIRP); }
    dl_flush();
#ifdef TEST
    { static u32 loops; loops++; if ((loops & 255) == 0) { u32 vb = *(vu32 *)0x03007FF0; for (int k = 0; k < 4; k++) { SRAM[0x7000 + k] = loops >> (k * 8); SRAM[0x7004 + k] = vb >> (k * 8); } } }
#endif
  }
}
