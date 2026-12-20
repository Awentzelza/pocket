#pragma once
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32;
typedef signed char s8; typedef signed short s16; typedef signed int s32;
typedef volatile u16 vu16; typedef volatile u32 vu32; typedef volatile u8 vu8;

#define REG16(a) (*(vu16*)(a))
#define REG32(a) (*(vu32*)(a))
#define DISPCNT   REG16(0x04000000)
#define DISPSTAT  REG16(0x04000004)
#define VCOUNT    REG16(0x04000006)
#define BGCNT(n)  REG16(0x04000008 + (n) * 2)
#define BGHOFS(n) REG16(0x04000010 + (n) * 4)
#define BGVOFS(n) REG16(0x04000012 + (n) * 4)
#define WIN0H     REG16(0x04000040)
#define WIN0V     REG16(0x04000044)
#define WIN1H     REG16(0x04000042)
#define WIN1V     REG16(0x04000046)
#define WININ     REG16(0x04000048)
#define WINOUT    REG16(0x0400004A)
#define BLDCNT    REG16(0x04000050)
#define BLDALPHA  REG16(0x04000052)
#define BLDY      REG16(0x04000054)
#define SND1SWEEP REG16(0x04000060)
#define SND1CNT   REG16(0x04000062)
#define SND1FREQ  REG16(0x04000064)
#define SND2CNT   REG16(0x04000068)
#define SND2FREQ  REG16(0x0400006C)
#define SND3SEL   REG16(0x04000070)
#define SND3CNT   REG16(0x04000072)
#define SND3FREQ  REG16(0x04000074)
#define SND4CNT   REG16(0x04000078)
#define SND4FREQ  REG16(0x0400007C)
#define SNDCNT_L  REG16(0x04000080)
#define SNDCNT_H  REG16(0x04000082)
#define SNDCNT_X  REG16(0x04000084)
#define DMA0SAD   REG32(0x040000B0)
#define DMA0DAD   REG32(0x040000B4)
#define DMA0CNT   REG32(0x040000B8)
#define DMA3SAD   REG32(0x040000D4)
#define DMA3DAD   REG32(0x040000D8)
#define DMA3CNT   REG32(0x040000DC)
#define KEYINPUT  REG16(0x04000130)
#define IE        REG16(0x04000200)
#define IF        REG16(0x04000202)
#define WAITCNT   REG16(0x04000204)
#define IME       REG16(0x04000208)
#define IRQ_HANDLER (*(void (**)(void))0x03007FFC)
#define BIOS_IF   (*(vu16*)0x03007FF8)

#define PAL_BG  ((vu16*)0x05000000)
#define PAL_OBJ ((vu16*)0x05000200)
#define VRAM    ((vu16*)0x06000000)
#define OAM     ((vu16*)0x07000000)
#define SRAM    ((vu8*)0x0E000000)

#define KEY_A 1
#define KEY_B 2
#define KEY_SELECT 4
#define KEY_START 8
#define KEY_RIGHT 16
#define KEY_LEFT 32
#define KEY_UP 64
#define KEY_DOWN 128
#define KEY_R 256
#define KEY_L 512

#define RGB15(r, g, b) ((r) | ((g) << 5) | ((b) << 10))
static inline void dma_copy(void *dst, const void *src, u32 bytes) { DMA3SAD = (u32)src; DMA3DAD = (u32)dst; DMA3CNT = (bytes >> 2) | 0x84000000; }
static inline void dma_fill(void *dst, u32 val, u32 bytes) { static volatile u32 v; v = val; DMA3SAD = (u32)&v; DMA3DAD = (u32)dst; DMA3CNT = (bytes >> 2) | 0x85000000; }
static inline void vsync(void) { __asm__ volatile("swi 0x05" ::: "r0", "r1", "r2", "r3"); }
