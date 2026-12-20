#include "game.h"

void *memcpy(void *d, const void *s, u32 n) { u8 *a = d; const u8 *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, u32 n) { u8 *a = d; while (n--) *a++ = (u8)c; return d; }
int strlen_(const char *s) { int n = 0; while (s[n]) n++; return n; }

u16 keys, keysPrev, keysHit, keysRel;
u32 frameCount;
void input_poll(void) { keysPrev = keys; keys = ~KEYINPUT & 0x3FF; keysHit = keys & ~keysPrev; keysRel = keysPrev & ~keys; }

static u32 rs = 0x9E3779B9;
u32 rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return rs; }
int rndn(int n) { return n <= 1 ? 0 : (int)((rnd() >> 8) % (u32)n); }

// sine table, 256 steps, Q12 (built at boot by rotation)
static s16 sintab[256];
void math_init(void) {
  // quarter-wave by Bhaskara approximation (accurate to ~0.2%)
  for (int i = 0; i < 256; i++) {
    int a = i & 127; // 0..127 = 0..pi
    int x = a * 180 / 128; // degrees 0..180
    int v = 4 * x * (180 - x) * 4096 / (40500 - x * (180 - x));
    sintab[i] = i < 128 ? v : -v;
  }
}
s32 isin(int a) { return sintab[a & 255]; }
s32 icos(int a) { return sintab[(a + 64) & 255]; }
int iatan2(int y, int x) {
  if (!x && !y) return 0;
  int ax = x < 0 ? -x : x, ay = y < 0 ? -y : y, a;
  if (ax >= ay) a = (ay * 32) / ax; else a = 64 - (ax * 32) / ay; // 0..64 for first octant pair
  if (x < 0) a = 128 - a;
  if (y < 0) a = 256 - a;
  return a & 255;
}
int isqrt(u32 v) { u32 r = 0, b = 1u << 30; while (b > v) b >>= 2; while (b) { if (v >= r + b) { v -= r + b; r = (r >> 1) + b; } else r >>= 1; b >>= 2; } return (int)r; }
int idist(int dx, int dy) { return isqrt((u32)(dx * dx + dy * dy)); }

char *sfmt_int(char *p, int v) { char t[12]; int n = 0; if (v < 0) { *p++ = '-'; v = -v; } do { t[n++] = '0' + v % 10; v /= 10; } while (v); while (n) *p++ = t[--n]; *p = 0; return p; }
char *scat(char *p, const char *s) { while (*s) *p++ = *s++; *p = 0; return p; }

/* ---------- text canvas: BG0 tiles 0..599 in charblock 2 ---------- */
#define CVT ((vu16*)0x06008000)
void cv_pix(int x, int y, int c) {
  if ((unsigned)x >= 240 || (unsigned)y >= 160) return;
  int t = (y >> 3) * 30 + (x >> 3);
  vu16 *p = CVT + t * 16 + (y & 7) * 2 + ((x & 7) >> 2);
  int sh = (x & 3) * 4;
  *p = (*p & ~(15 << sh)) | (c << sh);
}
void cv_clear(void) { dma_fill((void *)CVT, 0, 600 * 32); }
void cv_rect(int x, int y, int w, int h, int c) {
  if (x < 0) { w += x; x = 0; } if (y < 0) { h += y; y = 0; }
  if (x + w > 240) w = 240 - x; if (y + h > 160) h = 160 - y;
  if (w <= 0 || h <= 0) return;
  u16 fill = c * 0x1111u; int xe = x + w;
  for (int yy = y; yy < y + h; yy++) {
    vu16 *row = CVT + (yy >> 3) * 30 * 16 + (yy & 7) * 2;
    int xx = x;
    while (xx < xe) {
      int hw = xx >> 2, x0 = hw << 2, a0 = xx - x0, a1 = (xe - x0 < 4 ? xe - x0 : 4);
      u16 mask = 0; for (int k = a0; k < a1; k++) mask |= 15 << (k * 4);
      vu16 *p = row + (hw >> 1) * 16 + (hw & 1);
      *p = (*p & ~mask) | (fill & mask);
      xx = x0 + 4;
    }
  }
}
void cv_frame(int x, int y, int w, int h) {
  cv_rect(x + 2, y + 2, w, h, C_DARK); // drop shadow
  cv_rect(x, y, w, h, C_INK); cv_rect(x + 1, y + 1, w - 2, h - 2, C_PAPER);
}
void cv_darkbox(int x, int y, int w, int h) { cv_rect(x, y, w, h, C_DARK); }
static int glyph(unsigned char ch) { if (ch >= 32 && ch < 127) return ch - 32; if (ch >= 128 && ch < 136) return FONT_EXTRA_BASE + ch - 128; return 31; }
int text_w(const char *s) { int w = 0; while (*s) w += font_w[glyph((unsigned char)*s++)]; return w; }
static int draw_glyph(int x, int y, unsigned char ch, int c) {
  int g = glyph(ch); const u16 *rows = font_rows + g * 10;
  for (int r = 0; r < 10; r++) { u16 v = rows[r]; for (int b = 0; v; b++, v >>= 1) if (v & 1) cv_pix(x + b, y + r, c); }
  return font_w[g];
}
int cv_text_clip(int x, int y, const char *s, int c, int maxw) {
  if (text_w(s) <= maxw) return cv_text(x, y, s, c);
  int x0 = x, dots = font_w['.' - 32] * 3;
  while (*s && x + font_w[glyph((unsigned char)*s)] <= x0 + maxw - dots) x += draw_glyph(x, y, (unsigned char)*s++, c);
  for (int i = 0; i < 3; i++) x += draw_glyph(x, y, '.', c);
  return x - x0;
}
int cv_text(int x, int y, const char *s, int c) { int x0 = x; while (*s) x += draw_glyph(x, y, (unsigned char)*s++, c); return x - x0; }
// word wrap; draws chars [minChars, maxChars) (maxChars -1 = all); returns lines used
int cv_wrap2(int x, int y, int w, const char *s, int c, int lh, int maxChars, int minChars) {
  int lines = 0, cx = 0, drawn = 0;
  while (*s) {
    const char *e = s; int ww = 0;
    while (*e && *e != ' ' && *e != '\n') ww += font_w[glyph((unsigned char)*e++)];
    if (cx + ww > w && cx > 0) { lines++; cx = 0; }
    for (const char *p = s; p < e; p++) {
      if (maxChars >= 0 && drawn >= maxChars) return lines + 1;
      int g = glyph((unsigned char)*p);
      if (drawn >= minChars) draw_glyph(x + cx, y + lines * lh, (unsigned char)*p, c);
      cx += font_w[g]; drawn++;
    }
    if (*e == '\n') { lines++; cx = 0; e++; drawn++; }
    else if (*e == ' ') { cx += font_w[0]; e++; drawn++; }
    s = e;
  }
  return lines + 1;
}
int cv_wrap(int x, int y, int w, const char *s, int c, int lh, int maxChars) { return cv_wrap2(x, y, w, s, c, lh, maxChars, 0); }
// how many chars of s fit in maxLines lines of width w (breaks at a word)
int wrap_fit(const char *s0, int w, int maxLines) {
  const char *s = s0; int lines = 0, cx = 0;
  while (*s) {
    const char *e = s; int ww = 0;
    while (*e && *e != ' ' && *e != '\n') ww += font_w[glyph((unsigned char)*e++)];
    if (cx + ww > w && cx > 0) { lines++; cx = 0; if (lines >= maxLines) return s - s0; }
    cx += ww;
    if (*e == '\n') { lines++; cx = 0; e++; if (lines >= maxLines) return e - s0; }
    else if (*e == ' ') { cx += font_w[0]; e++; }
    s = e;
  }
  return s - s0;
}
void cv_arrow(int cx, int cy, int ang, int c) {
  int dx = icos(ang), dy = isin(ang);
  for (int t = -5; t <= 5; t++) cv_pix(cx + (dx * t >> 12), cy + (dy * t >> 12), c);
  for (int k = 0; k < 4; k++) {
    int hx = cx + (dx * 5 >> 12), hy = cy + (dy * 5 >> 12);
    cv_pix(hx - ((icos(ang + 32) * k) >> 12), hy - ((isin(ang + 32) * k) >> 12), c);
    cv_pix(hx - ((icos(ang - 32) * k) >> 12), hy - ((isin(ang - 32) * k) >> 12), c);
  }
}

/* ---------- RTC (Seiko S-3511 over cart GPIO), with fallback clock ---------- */
#define GPIO_DATA REG16(0x080000C4)
#define GPIO_DIR  REG16(0x080000C6)
#define GPIO_CTRL REG16(0x080000C8)
int rtcOk = -1;
static u8 rtcRaw[7];
static void rtc_wcmd(u8 v) {
  for (int i = 0; i < 8; i++) { int b = (v >> (7 - i)) & 1; GPIO_DATA = (b << 1) | 4; GPIO_DATA = (b << 1) | 4; GPIO_DATA = (b << 1) | 4; GPIO_DATA = (b << 1) | 5; }
}
static u8 rtc_rbyte(void) {
  u8 v = 0;
  for (int i = 0; i < 8; i++) { GPIO_DATA = 4; GPIO_DATA = 4; GPIO_DATA = 4; GPIO_DATA = 4; GPIO_DATA = 4; GPIO_DATA = 5; v = (v >> 1) | (((GPIO_DATA >> 1) & 1) << 7); }
  return v;
}
static int bcd(u8 v) { return (v >> 4) * 10 + (v & 15); }
static int rtc_read(void) {
  GPIO_CTRL = 1;
  GPIO_DATA = 1; GPIO_DATA = 5; GPIO_DIR = 7;
  rtc_wcmd(0x65);
  GPIO_DIR = 5;
  for (int i = 0; i < 7; i++) rtcRaw[i] = rtc_rbyte();
  GPIO_DATA = 1; GPIO_DATA = 1;
  int mo = bcd(rtcRaw[1] & 0x1F), d = bcd(rtcRaw[2] & 0x3F), h = bcd(rtcRaw[4] & 0x3F), m = bcd(rtcRaw[5] & 0x7F);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h < 24 && m < 60;
}
static u32 fallbackFrames;
int rtc_minutes(void) {
  if (rtcOk < 0) rtcOk = rtc_read();
  if (rtcOk) {
    if ((frameCount & 63) == 0 || frameCount < 2) rtc_read();
    return bcd(rtcRaw[4] & 0x3F) * 60 + bcd(rtcRaw[5] & 0x7F);
  }
  // no clock chip: a day passes in ~48 minutes of play, starting at 6:30 am
  fallbackFrames = frameCount;
  return (390 + (int)(fallbackFrames / 30)) % 1440;
}
u32 rtc_days(void) {
  if (rtcOk > 0) { int y = bcd(rtcRaw[0]), mo = bcd(rtcRaw[1] & 0x1F), d = bcd(rtcRaw[2] & 0x3F); return (u32)(y * 372 + mo * 31 + d); }
  return (390 + frameCount / 30) / 1440;
}

/* ---------- SRAM (byte access only) ---------- */
int sram_load(void *dst, int n) {
  u8 *d = dst; u32 sum = 0x1234;
  if (SRAM[0] != 'F' || SRAM[1] != 'N' || SRAM[2] != '1') return 0;
  for (int i = 0; i < n; i++) { d[i] = SRAM[8 + i]; sum = sum * 31 + d[i]; }
  u32 st = SRAM[4] | (SRAM[5] << 8) | (SRAM[6] << 16) | ((u32)SRAM[7] << 24);
  return st == sum;
}
void sram_save(const void *src, int n) {
  const u8 *s = src; u32 sum = 0x1234;
  for (int i = 0; i < n; i++) { SRAM[8 + i] = s[i]; sum = sum * 31 + s[i]; }
  SRAM[4] = sum; SRAM[5] = sum >> 8; SRAM[6] = sum >> 16; SRAM[7] = sum >> 24;
  SRAM[0] = 'F'; SRAM[1] = 'N'; SRAM[2] = '1'; SRAM[3] = 0;
}
const char sram_tag[] __attribute__((used)) = "SRAM_V113";

/* ---------- sound: PSG chiptune + sfx ---------- */
int soundOn = 1;
static const u16 NOTE[] = { 8013, 7566, 7144, 6742, 6362, 6005, 5666, 5347, 5048, 4766, 4499, 4246 }; // 131072/f for octave 3 (C..B)
static int noteRate(int semi) { int o = semi / 12, n = semi % 12; int period = NOTE[n] >> o; return 2048 - period; }
static int sfxT, row, rowT, curSong = -1;
// ---- Songs: eighth-note rows. Melody MIDI notes (0 = rest, 1 = hold). Chords: one per bar (root MIDI, 'M'ajor/'m'inor) ----
static const u8 SONG_MORNING[128] = {
  76,1,79,1,84,1,83,81,  79,1,1,1,76,1,79,1,  77,1,81,1,84,1,81,79,  76,1,1,1,1,1,0,0,
  74,1,77,1,81,1,79,77,  76,1,79,1,84,1,1,1,  83,1,81,1,79,1,77,1,   79,1,1,1,1,1,0,0,
  81,1,1,79,77,1,76,1,   77,1,1,76,74,1,72,1, 74,1,76,1,77,1,81,1,   79,1,1,1,1,1,0,0,
  76,1,79,1,84,1,83,81,  79,1,76,1,77,1,74,1, 76,1,74,1,72,1,74,1,   72,1,1,1,1,1,0,0 };
static const s8 CH_MORNING[16][2] = { {48,'M'},{48,'M'},{53,'M'},{48,'M'},{50,'m'},{48,'M'},{55,'M'},{55,'M'},{53,'M'},{50,'m'},{50,'m'},{55,'M'},{48,'M'},{53,'M'},{55,'M'},{48,'M'} };
static const u8 SONG_EVENING[64] = {
  72,1,69,1,65,1,69,1,  70,1,1,69,67,1,1,1,  69,1,72,1,77,1,76,74,  72,1,1,1,1,1,0,0,
  74,1,72,1,70,1,69,1,  67,1,69,1,70,1,74,1,  72,1,1,69,67,1,69,1,  65,1,1,1,1,1,0,0 };
static const s8 CH_EVENING[8][2] = { {53,'M'},{46,'M'},{53,'M'},{48,'M'},{46,'M'},{43,'m'},{48,'M'},{53,'M'} };
static const u8 SONG_NIGHT[64] = {
  76,1,1,1,74,1,72,1,  69,1,1,1,1,1,0,0,  72,1,74,1,76,1,79,1,  76,1,1,1,1,1,0,0,
  81,1,1,1,79,1,76,1,  74,1,1,1,72,1,74,1,  76,1,1,74,72,1,69,1,  69,1,1,1,1,1,0,0 };
static const s8 CH_NIGHT[8][2] = { {45,'m'},{41,'M'},{48,'M'},{40,'m'},{41,'M'},{43,'M'},{40,'m'},{45,'m'} };
static int freqGB(int midi) { // square channels: 131072/(2048-n)
  static const u16 F0[12] = { 8013, 7566, 7144, 6742, 6362, 6005, 5666, 5347, 5048, 4766, 4499, 4246 }; // periods for MIDI 12..23 (C0)
  int o = midi / 12 - 1, n = midi % 12; if (o < 0) o = 0; int per = F0[n] >> o; if (per < 1) per = 1; int v = 2048 - per; return v < 0 ? 0 : v;
}
static void wave_init(void) {
  SND3SEL = 0x40; // bank 1 for writing... select bank 0 playback after load
  static const u8 tri[16] = { 0x01, 0x23, 0x45, 0x67, 0x89, 0xAB, 0xCD, 0xEF, 0xFE, 0xDC, 0xBA, 0x98, 0x76, 0x54, 0x32, 0x10 };
  for (int i = 0; i < 8; i++) REG16(0x04000090 + i * 2) = tri[i * 2] | (tri[i * 2 + 1] << 8);
  SND3SEL = 0x80; // 32-sample bank 0, enabled
}
void snd_init(void) {
  SNDCNT_X = 0x80; SNDCNT_L = 0xFF77; SNDCNT_H = 0x0002;
  SND1SWEEP = 0x08; wave_init();
}
static void bass(int midi) { SND3CNT = 0x2000; SND3FREQ = 0x8000 | freqGB(midi + 12); } // wave plays an octave below the square formula
void snd_tick(int region, int tod, int quiet) {
  if (!soundOn) { SNDCNT_L = 0; return; }
  SNDCNT_L = quiet ? 0xFF33 : 0xFF66;
  if (sfxT > 0) sfxT--;
  int song = tod == TOD_NIGHT ? 2 : tod == TOD_DUSK ? 1 : 0;
  if (song != curSong) { curSong = song; row = 0; rowT = 0; }
  int speed = song == 0 ? 10 : song == 1 ? 13 : 16;
  if (++rowT < speed) return;
  rowT = 0;
  const u8 *mel = song == 0 ? SONG_MORNING : song == 1 ? SONG_EVENING : SONG_NIGHT;
  int len = song == 0 ? 128 : 64;
  const s8 (*ch)[2] = song == 0 ? CH_MORNING : song == 1 ? CH_EVENING : CH_NIGHT;
  static const s8 tr[5] = { 0, 2, -2, 5, -3 };
  int t = tr[region % 5], r = row % len, bar = r / 8, beat = r % 8;
  int m = mel[r];
  if (sfxT == 0) {
    if (m > 1) { SND2CNT = 0x0080 | ((song == 2 ? 7 : 9) << 12) | ((song == 2 ? 6 : 4) << 8); SND2FREQ = 0x8000 | freqGB(m + t); }
    else if (m == 0) SND2CNT = 0;
    // soft arpeggio harmony on the off-beats
    int root = ch[bar][0] + t + 12, third = root + (ch[bar][1] == 'm' ? 3 : 4), fifth = root + 7;
    if (song != 2 && (beat & 1)) { int n = (beat >> 1) & 1 ? fifth : third; SND1SWEEP = 0x08; SND1CNT = 0x0000 | (4 << 12) | (1 << 8); SND1FREQ = 0x8000 | freqGB(n + 12); }
    if (song == 2 && beat == 4) { SND1SWEEP = 0x08; SND1CNT = 0x0000 | (3 << 12) | (3 << 8); SND1FREQ = 0x8000 | freqGB(fifth + 12); }
  }
  // bass: root on beat 0, fifth on beat 4 (night: whole notes)
  if (beat == 0) bass(ch[bar][0] + t - 12);
  else if (beat == 4 && song != 2) bass(ch[bar][0] + t - 5);
  if (tod == TOD_NIGHT && beat == 6 && (rnd() & 1) && sfxT == 0) { SND4CNT = (1 << 12) | (1 << 8); SND4FREQ = 0x8000 | 0x08; } // crickets
  row++;
}
void sfx(int id) {
  if (!soundOn) return;
  sfxT = 20;
  switch (id) {
    case SFX_SHUTTER: SND4CNT = (12 << 12) | (1 << 8); SND4FREQ = 0x8000 | 0x22; SND1SWEEP = 0x08; SND1CNT = 0x80 | (9 << 12) | (1 << 8); SND1FREQ = 0x8000 | noteRate(60); break;
    case SFX_STAR: SND1SWEEP = 0x77; SND1CNT = 0x80 | (12 << 12) | (3 << 8); SND1FREQ = 0x8000 | noteRate(60); break;
    case SFX_BLIP: SND2CNT = 0x80 | (6 << 12) | (1 << 8); SND2FREQ = 0x8000 | noteRate(69); sfxT = 4; break;
    case SFX_OK: SND1SWEEP = 0x76; SND1CNT = 0x80 | (11 << 12) | (2 << 8); SND1FREQ = 0x8000 | noteRate(55); break;
    case SFX_BAD: SND1SWEEP = 0x7E; SND1CNT = 0x80 | (11 << 12) | (4 << 8); SND1FREQ = 0x8000 | noteRate(36); break;
    case SFX_SNIFF: SND4CNT = (8 << 12) | (1 << 8); SND4FREQ = 0x8000 | 0x45; break;
    case SFX_WOOF: SND1SWEEP = 0x7D; SND1CNT = 0x40 | (13 << 12) | (2 << 8); SND1FREQ = 0x8000 | noteRate(31); break;
    case SFX_FANFARE: SND1SWEEP = 0x74; SND1CNT = 0x80 | (13 << 12) | (6 << 8); SND1FREQ = 0x8000 | noteRate(48); sfxT = 50; break;
    case SFX_CHIRP: SND2CNT = 0x80 | (8 << 12) | (1 << 8); SND2FREQ = 0x8000 | noteRate(72 + rndn(6)); sfxT = 6; break;
  }
}

/* ---------- OAM shadow ---------- */
OamE oamBuf[128];
int oamN;
void oam_add(int x, int y, int shape, int size, int tile, int pal, int hflip, int prio) {
  if (oamN >= 128 || x < -64 || x > 240 || y < -64 || y > 160) return;
  OamE *o = &oamBuf[oamN++];
  o->a0 = (y & 255) | (shape << 14);
  o->a1 = (x & 511) | (size << 14) | ((hflip & 1) ? 0x1000 : 0) | ((hflip & 2) ? 0x2000 : 0);
  o->a2 = tile | (prio << 10) | (pal << 12);
}
void oam_flush(void) {
  for (int i = oamN; i < 128; i++) { oamBuf[i].a0 = 0x0200; oamBuf[i].a1 = 0; oamBuf[i].a2 = 0; } // hidden
  for (int i = 0; i < 128; i++) { OAM[i * 4] = oamBuf[i].a0; OAM[i * 4 + 1] = oamBuf[i].a1; OAM[i * 4 + 2] = oamBuf[i].a2; }
}
