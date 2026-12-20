#pragma once
#include "gba.h"
#include "assets.h"

#define MW 44
#define MH 32
#define TS 16
enum { T_GRASS, T_TALL, T_TREE, T_ROCK, T_WATER, T_PATH, T_SAGE, T_SAND, T_SNOW, T_FLOWER, T_CLIFF, T_CAMP, T_SIGN, T_BURROW, T_BRIDGE, T_OFFICE, T_SHALLOW };
enum { TOD_DAWN = 1, TOD_DAY = 2, TOD_DUSK = 4, TOD_NIGHT = 8 };
enum { HAB_SAGE, HAB_GRASS, HAB_TREE, HAB_CLIFF, HAB_WATER, HAB_SHORE, HAB_ROCK, HAB_BURROW };
enum { W_NONE, W_FLEE, W_FLY, W_ALERT, W_IDLE, W_DAWN, W_NIGHT, W_CLIFF, W_WATER, W_DOG };
// text colours (BG bank 15)
enum { C_CLR, C_PAPER, C_INK, C_RED, C_OCHRE, C_MUTED, C_DARK, C_CREAM, C_GREEN, C_PAPER2, C_WHITE, C_GREY };

// ---- core.c ----
extern u16 keys, keysPrev, keysHit, keysRel;
void input_poll(void);
#define HELD(k) (keys & (k))
#define HIT(k) (keysHit & (k))
#define REL(k) (keysRel & (k))
extern u32 frameCount;
u32 rnd(void);
int rndn(int n);
s32 isin(int a);  // a: 0..255, returns Q12
s32 icos(int a);
int iatan2(int y, int x); // returns 0..255
int isqrt(u32 v);
int idist(int dx, int dy);
void *memcpy(void *d, const void *s, u32 n);
void *memset(void *d, int c, u32 n);
int strlen_(const char *s);
// text canvas (BG0, 240x160 4bpp software surface)
void cv_clear(void);
void cv_rect(int x, int y, int w, int h, int c);
void cv_frame(int x, int y, int w, int h);       // paper box with ink border
void cv_darkbox(int x, int y, int w, int h);      // dark HUD pill
int cv_text(int x, int y, const char *s, int c);   // single line, returns width
int cv_text_clip(int x, int y, const char *s, int c, int maxw);
int cv_wrap(int x, int y, int w, const char *s, int c, int lh, int maxChars); // returns lines drawn
int cv_wrap2(int x, int y, int w, const char *s, int c, int lh, int maxChars, int minChars);
int wrap_fit(const char *s, int w, int maxLines);
int text_w(const char *s);
void cv_arrow(int cx, int cy, int ang, int c);
void cv_pix(int x, int y, int c);
// strings
char *sfmt_int(char *p, int v);
char *scat(char *p, const char *s);
// time
extern int rtcOk;
int rtc_minutes(void);   // minutes since midnight from cart RTC or fallback
u32 rtc_days(void);
// save
int sram_load(void *dst, int n);
void sram_save(const void *src, int n);
// sound
void snd_init(void);
void snd_tick(int region, int tod, int quiet);
void sfx(int id);
enum { SFX_SHUTTER, SFX_STAR, SFX_BLIP, SFX_OK, SFX_BAD, SFX_SNIFF, SFX_WOOF, SFX_FANFARE, SFX_CHIRP };
extern int soundOn;
// oam
typedef struct { u16 a0, a1, a2, pad; } OamE;
extern OamE oamBuf[128];
extern int oamN;
void oam_add(int x, int y, int shape, int size, int tile, int pal, int hflip, int prio);
void oam_flush(void);
