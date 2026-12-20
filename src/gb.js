'use strict';
// Pocket — a Game Boy / Game Boy Color emulator core.
const ACCESS_AT = 4;
// Channel 3 timing (2 MHz ticks), pinned by Blargg dmg_sound 09, 10 and 12: a trigger
// delays the first read by 3 ticks, and the CPU sees a read only within its own tick.
const WAVE_READ_WINDOW = 2, WAVE_TRIG_CD = 1, WAVE_TRIG_DELAY = 3;
const FZ = 0x80, FN = 0x40, FH = 0x20, FC = 0x10;
const TIMER_BITS = [512, 8, 32, 128];
const DUTY = [
  [0, 0, 0, 0, 0, 0, 0, 1], [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1], [0, 1, 1, 1, 1, 1, 1, 0]];
const NOISE_DIV = [8, 16, 32, 48, 64, 80, 96, 112];
const APU_MASK = [
  0x80, 0x3F, 0x00, 0xFF, 0xBF, 0xFF, 0x3F, 0x00, 0xFF, 0xBF,
  0x7F, 0xFF, 0x9F, 0xFF, 0xBF, 0xFF, 0xFF, 0x00, 0x00, 0xBF,
  0x00, 0x00, 0x70];
const RAM_SIZES = [0, 2048, 8192, 32768, 131072, 65536];
const BATTERY_TYPES = new Set([0x03, 0x06, 0x09, 0x0D, 0x0F, 0x10, 0x13, 0x1B, 0x1E, 0x22, 0xFF]);

function rgba(r, g, b) { return (0xFF000000 | (b << 16) | (g << 8) | r) >>> 0; }

class APU {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    this.cps = 4194304 / sampleRate;
    this.bufSize = 16384;
    this.bufL = new Float32Array(this.bufSize);
    this.bufR = new Float32Array(this.bufSize);
    this.reset();
  }
  reset() {
    this.regs = new Uint8Array(0x30);
    this.wave = new Uint8Array(16);
    for (let i = 0; i < 16; i++) this.wave[i] = (i & 1) ? 0xFF : 0x00;
    this.power = true;
    this.fsClock = 0; this.fsStep = 0;
    this.sampleClock = 0;
    this.writePos = 0; this.readPos = 0;
    this.capL = 0; this.capR = 0;
    this.charge = Math.pow(0.999958, this.cps);
    const sq = () => ({ en: false, dac: false, duty: 0, len: 0, lenEn: false, vol: 0, envInit: 0, envDir: 0, envPer: 0, envT: 0, freq: 0, timer: 0, pos: 0 });
    this.c1 = sq(); this.c2 = sq();
    Object.assign(this.c1, { swPer: 0, swNeg: 0, swShift: 0, swT: 0, swEn: false, shadow: 0, negUsed: false });
    // Channel 3 runs on the CPU clock (2 MHz units), not per audio sample, because DMG
    // wave RAM access while it plays depends on the exact cycle the channel reads a byte.
    // cd: 2 MHz ticks until the next read; buf: the byte last read; readAt: when.
    this.c3 = { en: false, dac: false, len: 0, lenEn: false, volCode: 0, freq: 0, timer: 0, pos: 0, cd: 0, buf: 0, readAt: -99 };
    this.cyc = 0;
    this.c4 = { en: false, dac: false, len: 0, lenEn: false, vol: 0, envInit: 0, envDir: 0, envPer: 0, envT: 0, shift: 0, w7: false, div: 0, timer: 0, lfsr: 0x7FFF };
    this.nr50 = 0x77; this.nr51 = 0xF3;
  }
  read(a) {
    if (a >= 0xFF30 && a <= 0xFF3F) {
      // While channel 3 plays, wave RAM shows the byte the channel is on. On DMG only
      // in the cycle the channel reads it; any other time the read gives 0xFF.
      if (this.c3.en) return this.cgb || this.justRead() ? this.wave[this.c3.pos >> 1] : 0xFF;
      return this.wave[a - 0xFF30];
    }
    const i = a - 0xFF10;
    if (a === 0xFF26) {
      return 0x70 | (this.power ? 0x80 : 0) | (this.c1.en ? 1 : 0) | (this.c2.en ? 2 : 0) | (this.c3.en ? 4 : 0) | (this.c4.en ? 8 : 0);
    }
    if (i < APU_MASK.length) return this.regs[i] | APU_MASK[i];
    return 0xFF;
  }
  write(a, v) {
    if (a >= 0xFF30 && a <= 0xFF3F) {
      if (this.c3.en) { if (this.cgb || this.justRead()) this.wave[this.c3.pos >> 1] = v; return; }   // same rule for writes
      this.wave[a - 0xFF30] = v; return;
    }
    if (a === 0xFF26) {
      const on = !!(v & 0x80);
      if (!on && this.power) {
        // powering off clears every register, but on DMG the length counters survive
        const lens = [this.c1.len, this.c2.len, this.c3.len, this.c4.len];
        for (let r = 0xFF10; r <= 0xFF25; r++) this.write(r, 0);
        [this.c1.len, this.c2.len, this.c3.len, this.c4.len] = lens;
        this.c1.en = this.c2.en = this.c3.en = this.c4.en = false;
        this.power = false;
      } else if (on && !this.power) { this.power = true; this.fsStep = 0; this.c1.pos = this.c2.pos = this.c3.pos = 0; }
      return;
    }
    if (!this.power && a <= 0xFF25) {
      // DMG: length counters can still be loaded while the APU is off
      if (a === 0xFF11) this.c1.len = 64 - (v & 63); else if (a === 0xFF16) this.c2.len = 64 - (v & 63);
      else if (a === 0xFF1B) this.c3.len = 256 - v; else if (a === 0xFF20) this.c4.len = 64 - (v & 63);
      return;
    }
    const i = a - 0xFF10;
    if (i < 0 || i >= 0x30) return;
    this.regs[i] = v;
    const c1 = this.c1, c2 = this.c2, c3 = this.c3, c4 = this.c4;
    switch (a) {
      case 0xFF10:
        // leaving negate mode after a negate calculation has been used disables the channel
        if (c1.swNeg && !(v & 8) && c1.negUsed) c1.en = false;
        c1.swPer = (v >> 4) & 7; c1.swNeg = v & 8; c1.swShift = v & 7; break;
      case 0xFF11: c1.duty = v >> 6; c1.len = 64 - (v & 63); break;
      case 0xFF12: this.env(c1, v); break;
      case 0xFF13: c1.freq = (c1.freq & 0x700) | v; break;
      case 0xFF14: c1.freq = (c1.freq & 0xFF) | ((v & 7) << 8); this.lenCtl(c1, v, 64); if (v & 0x80) this.trigSq(c1, true); break;
      case 0xFF16: c2.duty = v >> 6; c2.len = 64 - (v & 63); break;
      case 0xFF17: this.env(c2, v); break;
      case 0xFF18: c2.freq = (c2.freq & 0x700) | v; break;
      case 0xFF19: c2.freq = (c2.freq & 0xFF) | ((v & 7) << 8); this.lenCtl(c2, v, 64); if (v & 0x80) this.trigSq(c2, false); break;
      case 0xFF1A: c3.dac = !!(v & 0x80); if (!c3.dac) c3.en = false; break;
      case 0xFF1B: c3.len = 256 - v; break;
      case 0xFF1C: c3.volCode = (v >> 5) & 3; break;
      case 0xFF1D: c3.freq = (c3.freq & 0x700) | v; break;
      case 0xFF1E:
        c3.freq = (c3.freq & 0xFF) | ((v & 7) << 8); this.lenCtl(c3, v, 256);
        if (v & 0x80) {
          // DMG: retriggering in the cycle the channel reads a byte rewrites the start of wave RAM
          if (!this.cgb && c3.en && c3.cd === WAVE_TRIG_CD) {
            const o = ((c3.pos + 1) >> 1) & 15;
            if (o < 4) this.wave[0] = this.wave[o];
            else for (let k = 0; k < 4; k++) this.wave[k] = this.wave[(o & 12) + k];
          }
          c3.en = c3.dac; c3.pos = 0; c3.cd = (2048 - c3.freq) + WAVE_TRIG_DELAY;
        }
        break;
      case 0xFF20: c4.len = 64 - (v & 63); break;
      case 0xFF21: this.env(c4, v); break;
      case 0xFF22: c4.shift = v >> 4; c4.w7 = !!(v & 8); c4.div = v & 7; break;
      case 0xFF23:
        this.lenCtl(c4, v, 64);
        if (v & 0x80) {
          c4.en = c4.dac;
          c4.lfsr = 0x7FFF; c4.timer = NOISE_DIV[c4.div] << c4.shift;
          c4.vol = c4.envInit; c4.envT = c4.envPer || 8;
        }
        break;
      case 0xFF24: this.nr50 = v; break;
      case 0xFF25: this.nr51 = v; break;
    }
  }
  env(c, v) {
    c.envInit = v >> 4; c.envDir = v & 8; c.envPer = v & 7;
    c.dac = (v & 0xF8) !== 0; if (!c.dac) c.en = false;
  }
  // NRx4 length handling. When the next frame-sequencer step will not clock length,
  // enabling length clocks it once now, and a trigger reloading an empty counter loses one.
  lenCtl(c, v, max) {
    const was = c.lenEn, quiet = (this.fsStep & 1) === 1;
    c.lenEn = !!(v & 0x40);
    if (quiet && !was && c.lenEn && c.len > 0) { c.len--; if (c.len === 0 && !(v & 0x80)) c.en = false; }
    if ((v & 0x80) && c.len === 0) c.len = c.lenEn && quiet ? max - 1 : max;
  }
  trigSq(c, sweep) {
    c.en = c.dac;
    c.timer = (2048 - c.freq) * 4; c.vol = c.envInit; c.envT = c.envPer || 8;
    if (sweep) {
      c.shadow = c.freq; c.swT = c.swPer || 8; c.swEn = !!(c.swPer || c.swShift); c.negUsed = false;
      if (c.swShift && this.sweepCalc() > 2047) c.en = false;
    }
  }
  sweepCalc() {
    const c = this.c1; let d = c.shadow >> c.swShift;
    const nf = c.swNeg ? c.shadow - d : c.shadow + d;
    if (c.swNeg) c.negUsed = true;
    if (nf > 2047) c.en = false;
    return nf;
  }
  frameSeq() {
    const s = this.fsStep;
    if (!(s & 1)) {
      for (const c of [this.c1, this.c2, this.c3, this.c4]) {
        if (c.lenEn && c.len > 0) { c.len--; if (c.len === 0) c.en = false; }
      }
    }
    if (s === 2 || s === 6) {
      const c = this.c1;
      if (--c.swT <= 0) {
        c.swT = c.swPer || 8;
        if (c.swEn && c.swPer) {
          const nf = this.sweepCalc();
          if (nf <= 2047 && c.swShift) { c.shadow = nf; c.freq = nf; this.sweepCalc(); }
        }
      }
    }
    if (s === 7) {
      for (const c of [this.c1, this.c2, this.c4]) {
        if (c.envPer && --c.envT <= 0) {
          c.envT = c.envPer;
          if (c.envDir) { if (c.vol < 15) c.vol++; } else if (c.vol > 0) c.vol--;
        }
      }
    }
    this.fsStep = (s + 1) & 7;
  }
  justRead() { return this.cyc - this.c3.readAt < WAVE_READ_WINDOW; }
  step(t) {
    const c3 = this.c3;
    if (c3.en) {
      let ticks = t >> 1;
      while (ticks >= c3.cd) {                    // reads due inside this step
        ticks -= c3.cd;
        c3.pos = (c3.pos + 1) & 31; c3.buf = this.wave[c3.pos >> 1];
        c3.readAt = this.cyc + t - ticks * 2;
        c3.cd = 2048 - c3.freq;
      }
      c3.cd -= ticks;
    }
    this.cyc += t;
    this.fsClock += t;
    if (this.fsClock >= 8192) { this.fsClock -= 8192; if (this.power) this.frameSeq(); }
    this.sampleClock += t;
    while (this.sampleClock >= this.cps) { this.sampleClock -= this.cps; this.sample(); }
  }
  sample() {
    const cps = this.cps;
    let o1 = 0, o2 = 0, o3 = 0, o4 = 0;
    const c1 = this.c1, c2 = this.c2, c3 = this.c3, c4 = this.c4;
    // square 1
    { const p = (2048 - c1.freq) * 4; c1.timer -= cps; if (c1.timer <= 0) { const n = Math.floor(-c1.timer / p) + 1; c1.timer += n * p; c1.pos = (c1.pos + n) & 7; } }
    if (c1.en && c1.dac) o1 = DUTY[c1.duty][c1.pos] * c1.vol;
    { const p = (2048 - c2.freq) * 4; c2.timer -= cps; if (c2.timer <= 0) { const n = Math.floor(-c2.timer / p) + 1; c2.timer += n * p; c2.pos = (c2.pos + n) & 7; } }
    if (c2.en && c2.dac) o2 = DUTY[c2.duty][c2.pos] * c2.vol;
    if (c3.en && c3.dac && c3.volCode) {
      const b = c3.buf; const s = (c3.pos & 1) ? (b & 15) : (b >> 4);
      o3 = s >> (c3.volCode - 1);
    }
    if (c4.shift < 14) {
      const p = NOISE_DIV[c4.div] << c4.shift; c4.timer -= cps;
      let guard = 0;
      while (c4.timer <= 0 && guard++ < 64) {
        c4.timer += p;
        const x = (c4.lfsr ^ (c4.lfsr >> 1)) & 1;
        c4.lfsr = (c4.lfsr >> 1) | (x << 14);
        if (c4.w7) c4.lfsr = (c4.lfsr & ~0x40) | (x << 6);
      }
      if (c4.timer <= 0) c4.timer = p;
    }
    if (c4.en && c4.dac) o4 = (~c4.lfsr & 1) * c4.vol;
    const d = (v, on) => on ? (v / 7.5 - 1) : 0;
    const a1 = d(o1, c1.dac), a2 = d(o2, c2.dac), a3 = d(o3, c3.dac), a4 = d(o4, c4.dac);
    const m = this.nr51;
    let l = ((m & 0x10) ? a1 : 0) + ((m & 0x20) ? a2 : 0) + ((m & 0x40) ? a3 : 0) + ((m & 0x80) ? a4 : 0);
    let r = ((m & 1) ? a1 : 0) + ((m & 2) ? a2 : 0) + ((m & 4) ? a3 : 0) + ((m & 8) ? a4 : 0);
    l *= (((this.nr50 >> 4) & 7) + 1) / 8 * 0.22;
    r *= ((this.nr50 & 7) + 1) / 8 * 0.22;
    if (!this.power) { l = 0; r = 0; }
    const ol = l - this.capL; this.capL = l - ol * this.charge;
    const or = r - this.capR; this.capR = r - or * this.charge;
    const w = this.writePos;
    this.bufL[w] = ol; this.bufR[w] = or;
    this.writePos = (w + 1) % this.bufSize;
    if (this.writePos === this.readPos) this.readPos = (this.readPos + 1) % this.bufSize;
  }
  available() { return (this.writePos - this.readPos + this.bufSize) % this.bufSize; }
}

class GameBoy {
  constructor(rom, opts = {}) {
    this.rom = rom;
    this.sampleRate = opts.sampleRate || 44100;
    this.onSerial = opts.onSerial || null;
    this.forceDmg = !!opts.forceDmg;
    this.fb = new Uint32Array(160 * 144);
    this.dmgPal = (opts.dmgPalette || [0xE0F8D0, 0x88C070, 0x346856, 0x081820]).map(c => rgba((c >> 16) & 255, (c >> 8) & 255, c & 255));
    this.apu = new APU(this.sampleRate);
    this.parseHeader();
    this.reset();
  }

  parseHeader() {
    const r = this.rom;
    let t = '';
    for (let i = 0x134; i < 0x143; i++) { const c = r[i]; if (!c) break; if (c >= 32 && c < 127) t += String.fromCharCode(c); }
    this.title = t.trim() || 'UNTITLED';
    this.cgb = !this.forceDmg && !!(r[0x143] & 0x80);
    this.cartType = r[0x147];
    const ct = this.cartType;
    this.mbcType = ct === 0 || ct === 8 || ct === 9 ? 0 : ct <= 3 ? 1 : ct <= 6 ? 2 : (ct >= 0x0F && ct <= 0x13) ? 3 : (ct >= 0x19 && ct <= 0x1E) ? 5 : 5;
    this.hasRtc = ct === 0x0F || ct === 0x10;
    this.hasBattery = BATTERY_TYPES.has(ct);
    let rs = RAM_SIZES[r[0x149]] || 0;
    if (this.mbcType === 2) rs = 512;
    if (this.mbcType === 0 && ct === 8 || ct === 9) rs = Math.max(rs, 8192);
    this.ramSize = rs;
    this.romBanks = Math.max(2, r.length >> 14);
  }

  reset() {
    const cgb = this.cgb;
    this.a = cgb ? 0x11 : 0x01; this.f = 0xB0;
    this.b = 0x00; this.c = cgb ? 0x00 : 0x13; this.d = cgb ? 0xFF : 0x00; this.e = cgb ? 0x56 : 0xD8;
    this.h = cgb ? 0x00 : 0x01; this.l = cgb ? 0x0D : 0x4D;
    this.sp = 0xFFFE; this.pc = 0x0100;
    this.ime = false; this.imeDelay = 0; this.halted = false; this.haltBug = false;
    this.ie = 0; this.if_ = 0xE1;
    this.vram = new Uint8Array(0x4000); this.vramBank = 0;
    this.wram = new Uint8Array(0x8000); this.wramBank = 1;
    this.oam = new Uint8Array(0xA0); this.hram = new Uint8Array(0x7F);
    this.eram = new Uint8Array(Math.max(this.ramSize, 1));
    // mbc
    this.ramEnabled = false; this.romBank = 1; this.ramBank = 0; this.mbc1Mode = 0; this.mbc1Hi = 0;
    this.rtc = { s: 0, m: 0, h: 0, d: 0, halt: 0, carry: 0, last: Math.floor(Date.now() / 1000) };
    this.rtcLatched = { s: 0, m: 0, h: 0, d: 0, halt: 0, carry: 0 }; this.rtcLatchPrev = 0xFF;
    this.updateBanks();
    // timer
    this.divCounter = 0xABCC; this.tima = 0; this.tma = 0; this.tac = 0xF8;
    // serial / joypad
    this.sb = 0; this.sc = 0x7E; this.joypSel = 0x30; this.keys = 0; // bits: R L U D A B Sel Start
    // ppu
    this.lcdc = 0x91; this.stat = 0x85; this.scy = 0; this.scx = 0; this.ly = 0; this.lyc = 0;
    this.bgp = 0xFC; this.obp0 = 0xFF; this.obp1 = 0xFF; this.wy = 0; this.wx = 0;
    this.mode = 2; this.dot = 0; this.winLine = 0; this.winYTrig = false; this.statLine = false;
    this.bgIdx = new Uint8Array(160); this.bgPri = new Uint8Array(160); this.objDone = new Uint8Array(160);
    this.spriteSel = new Uint8Array(10);
    this.bgPalMem = new Uint8Array(64).fill(0xFF); this.objPalMem = new Uint8Array(64).fill(0xFF);
    this.bgCols = new Uint32Array(32).fill(rgba(255, 255, 255)); this.objCols = new Uint32Array(32).fill(rgba(255, 255, 255));
    this.bcps = 0; this.ocps = 0;
    this.doubleSpeed = false; this.key1 = 0;
    this.hdmaSrc = 0; this.hdmaDst = 0; this.hdmaActive = false; this.hdmaLeft = 0; this.hdmaRegs = new Uint8Array(4);
    this.frameCount = 0;
    this.apu.cgb = cgb; this.apu.reset();
    this.fb.fill(this.dmgPal[0]);
    this.ramDirty = false;
  }

  // ---------------- memory ----------------
  updateBanks() {
    const nb = this.romBanks;
    let lo = 0, hi = this.romBank;
    if (this.mbcType === 1) {
      hi = (this.romBank & 0x1F) | (this.mbc1Hi << 5);
      if (this.mbc1Mode) lo = this.mbc1Hi << 5;
    }
    this.rom0Off = (lo % nb) * 0x4000;
    this.romOff = (hi % nb) * 0x4000;
    let rb = this.ramBank;
    if (this.mbcType === 1) rb = this.mbc1Mode ? this.mbc1Hi : 0;
    this.ramOff = this.ramSize > 0x2000 ? (rb * 0x2000) % this.ramSize : 0;
  }
  rtcUpdate() {
    const r = this.rtc, now = Math.floor(Date.now() / 1000);
    const dt = now - r.last; r.last = now;
    if (r.halt || dt <= 0) return;
    let total = r.s + r.m * 60 + r.h * 3600 + r.d * 86400 + dt;
    r.s = total % 60; total = Math.floor(total / 60);
    r.m = total % 60; total = Math.floor(total / 60);
    r.h = total % 24; total = Math.floor(total / 24);
    if (total > 511) { r.carry = 1; total &= 511; }
    r.d = total;
  }
  readRam(a) {
    if (!this.ramEnabled) return 0xFF;
    if (this.mbcType === 3 && this.ramBank >= 8) {
      const L = this.rtcLatched;
      switch (this.ramBank) {
        case 8: return L.s; case 9: return L.m; case 10: return L.h; case 11: return L.d & 0xFF;
        case 12: return ((L.d >> 8) & 1) | (L.halt ? 0x40 : 0) | (L.carry ? 0x80 : 0);
      }
      return 0xFF;
    }
    if (this.mbcType === 2) return this.eram[a & 0x1FF] | 0xF0;
    if (!this.ramSize) return 0xFF;
    return this.eram[(this.ramOff + (a - 0xA000)) % this.ramSize];
  }
  writeRam(a, v) {
    if (!this.ramEnabled) return;
    if (this.mbcType === 3 && this.ramBank >= 8) {
      this.rtcUpdate(); const r = this.rtc;
      switch (this.ramBank) {
        case 8: r.s = v % 60; break; case 9: r.m = v % 60; break; case 10: r.h = v % 24; break;
        case 11: r.d = (r.d & 0x100) | v; break;
        case 12: r.d = (r.d & 0xFF) | ((v & 1) << 8); r.halt = (v >> 6) & 1; r.carry = (v >> 7) & 1; break;
      }
      this.ramDirty = true; return;
    }
    if (this.mbcType === 2) { this.eram[a & 0x1FF] = v & 0x0F; this.ramDirty = true; return; }
    if (!this.ramSize) return;
    this.eram[(this.ramOff + (a - 0xA000)) % this.ramSize] = v; this.ramDirty = true;
  }
  writeMbc(a, v) {
    switch (this.mbcType) {
      case 0: return;
      case 1:
        if (a < 0x2000) this.ramEnabled = (v & 0x0F) === 0x0A;
        else if (a < 0x4000) { this.romBank = v & 0x1F; if (!this.romBank) this.romBank = 1; }
        else if (a < 0x6000) this.mbc1Hi = v & 3;
        else this.mbc1Mode = v & 1;
        break;
      case 2:
        if (a < 0x4000) {
          if (a & 0x100) { this.romBank = v & 0x0F; if (!this.romBank) this.romBank = 1; }
          else this.ramEnabled = (v & 0x0F) === 0x0A;
        }
        break;
      case 3:
        if (a < 0x2000) this.ramEnabled = (v & 0x0F) === 0x0A;
        else if (a < 0x4000) { this.romBank = v & 0x7F; if (!this.romBank) this.romBank = 1; }
        else if (a < 0x6000) this.ramBank = v & 0x0F;
        else {
          if (this.rtcLatchPrev === 0 && v === 1) { this.rtcUpdate(); Object.assign(this.rtcLatched, this.rtc); }
          this.rtcLatchPrev = v;
        }
        break;
      case 5:
        if (a < 0x2000) this.ramEnabled = (v & 0x0F) === 0x0A;
        else if (a < 0x3000) this.romBank = (this.romBank & 0x100) | v;
        else if (a < 0x4000) this.romBank = (this.romBank & 0xFF) | ((v & 1) << 8);
        else if (a < 0x6000) this.ramBank = v & 0x0F;
        break;
    }
    this.updateBanks();
  }
  read(a) {
    if (a < 0x4000) return this.rom[this.rom0Off + a] ?? 0xFF;
    if (a < 0x8000) return this.rom[this.romOff + a - 0x4000] ?? 0xFF;
    if (a < 0xA000) return this.vram[(this.vramBank << 13) + a - 0x8000];
    if (a < 0xC000) return this.readRam(a);
    if (a < 0xD000) return this.wram[a - 0xC000];
    if (a < 0xE000) return this.wram[(this.wramBank << 12) + a - 0xD000];
    if (a < 0xFE00) return this.read(a - 0x2000);
    if (a < 0xFEA0) return this.oam[a - 0xFE00];
    if (a < 0xFF00) return 0xFF;
    if (a >= 0xFF80 && a < 0xFFFF) return this.hram[a - 0xFF80];
    if (a === 0xFFFF) return this.ie;
    return this.readIO(a);
  }
  write(a, v) {
    if (a < 0x8000) { this.writeMbc(a, v); return; }
    if (a < 0xA000) { this.vram[(this.vramBank << 13) + a - 0x8000] = v; return; }
    if (a < 0xC000) { this.writeRam(a, v); return; }
    if (a < 0xD000) { this.wram[a - 0xC000] = v; return; }
    if (a < 0xE000) { this.wram[(this.wramBank << 12) + a - 0xD000] = v; return; }
    if (a < 0xFE00) { this.write(a - 0x2000, v); return; }
    if (a < 0xFEA0) { this.oam[a - 0xFE00] = v; return; }
    if (a < 0xFF00) return;
    if (a >= 0xFF80 && a < 0xFFFF) { this.hram[a - 0xFF80] = v; return; }
    if (a === 0xFFFF) { this.ie = v; return; }
    this.writeIO(a, v);
  }
  readIO(a) {
    switch (a) {
      case 0xFF00: {
        let r = 0xC0 | this.joypSel | 0x0F;
        if (!(this.joypSel & 0x10)) r &= ~(this.keys & 0x0F);
        if (!(this.joypSel & 0x20)) r &= ~((this.keys >> 4) & 0x0F);
        return r;
      }
      case 0xFF01: return this.sb;
      case 0xFF02: return this.sc | 0x7E;
      case 0xFF04: return (this.divCounter >> 8) & 0xFF;
      case 0xFF05: return this.tima;
      case 0xFF06: return this.tma;
      case 0xFF07: return this.tac | 0xF8;
      case 0xFF0F: return this.if_ | 0xE0;
      case 0xFF40: return this.lcdc;
      case 0xFF41: return 0x80 | (this.stat & 0x78) | (this.ly === this.lyc ? 4 : 0) | ((this.lcdc & 0x80) ? this.mode : 0);
      case 0xFF42: return this.scy;
      case 0xFF43: return this.scx;
      case 0xFF44: return this.ly;
      case 0xFF45: return this.lyc;
      case 0xFF46: return this.dmaReg || 0xFF;
      case 0xFF47: return this.bgp;
      case 0xFF48: return this.obp0;
      case 0xFF49: return this.obp1;
      case 0xFF4A: return this.wy;
      case 0xFF4B: return this.wx;
    }
    if (a >= 0xFF10 && a <= 0xFF3F) return this.apu.read(a);
    if (this.cgb) {
      switch (a) {
        case 0xFF4D: return 0x7E | (this.doubleSpeed ? 0x80 : 0) | (this.key1 & 1);
        case 0xFF4F: return 0xFE | this.vramBank;
        case 0xFF55: return this.hdmaActive ? ((this.hdmaLeft - 1) & 0x7F) : 0xFF;
        case 0xFF68: return this.bcps | 0x40;
        case 0xFF69: return this.bgPalMem[this.bcps & 0x3F];
        case 0xFF6A: return this.ocps | 0x40;
        case 0xFF6B: return this.objPalMem[this.ocps & 0x3F];
        case 0xFF70: return 0xF8 | this.wramBank;
      }
    }
    return 0xFF;
  }
  writeIO(a, v) {
    switch (a) {
      case 0xFF00: this.joypSel = v & 0x30; return;
      case 0xFF01: this.sb = v; return;
      case 0xFF02:
        this.sc = v;
        if ((v & 0x81) === 0x81) {
          if (this.onSerial) this.onSerial(this.sb);
          this.sb = 0xFF; this.sc &= 0x7F; this.if_ |= 8;
        }
        return;
      case 0xFF04: {
        if ((this.tac & 4) && (this.divCounter & TIMER_BITS[this.tac & 3])) this.tickTima();
        this.divCounter = 0; return;
      }
      case 0xFF05: this.tima = v; return;
      case 0xFF06: this.tma = v; return;
      case 0xFF07: {
        const oldBit = (this.tac & 4) && (this.divCounter & TIMER_BITS[this.tac & 3]);
        this.tac = v & 7;
        const newBit = (this.tac & 4) && (this.divCounter & TIMER_BITS[this.tac & 3]);
        if (oldBit && !newBit) this.tickTima();
        return;
      }
      case 0xFF0F: this.if_ = v & 0x1F; return;
      case 0xFF40: {
        const was = this.lcdc & 0x80;
        this.lcdc = v;
        if (was && !(v & 0x80)) { this.ly = 0; this.dot = 0; this.mode = 0; }
        else if (!was && (v & 0x80)) { this.ly = 0; this.dot = 0; this.mode = 2; this.winLine = 0; this.winYTrig = false; this.checkStat(); }
        return;
      }
      case 0xFF41: this.stat = v & 0x78; this.checkStat(); return;
      case 0xFF42: this.scy = v; return;
      case 0xFF43: this.scx = v; return;
      case 0xFF44: return;
      case 0xFF45: this.lyc = v; this.checkStat(); return;
      case 0xFF46: {
        this.dmaReg = v; const s = v << 8;
        for (let i = 0; i < 0xA0; i++) this.oam[i] = this.read(s + i);
        return;
      }
      case 0xFF47: this.bgp = v; return;
      case 0xFF48: this.obp0 = v; return;
      case 0xFF49: this.obp1 = v; return;
      case 0xFF4A: this.wy = v; return;
      case 0xFF4B: this.wx = v; return;
    }
    if (a >= 0xFF10 && a <= 0xFF3F) { this.apu.write(a, v); return; }
    if (!this.cgb) return;
    switch (a) {
      case 0xFF4D: this.key1 = v & 1; return;
      case 0xFF4F: this.vramBank = v & 1; return;
      case 0xFF51: case 0xFF52: case 0xFF53: case 0xFF54: this.hdmaRegs[a - 0xFF51] = v; return;
      case 0xFF55: {
        if (this.hdmaActive && !(v & 0x80)) { this.hdmaActive = false; return; }
        this.hdmaSrc = ((this.hdmaRegs[0] << 8) | this.hdmaRegs[1]) & 0xFFF0;
        this.hdmaDst = 0x8000 | (((this.hdmaRegs[2] << 8) | this.hdmaRegs[3]) & 0x1FF0);
        const blocks = (v & 0x7F) + 1;
        if (v & 0x80) { this.hdmaActive = true; this.hdmaLeft = blocks; }
        else { for (let i = 0; i < blocks; i++) this.hdmaBlock(); }
        return;
      }
      case 0xFF68: this.bcps = v & 0xBF; return;
      case 0xFF69: {
        const i = this.bcps & 0x3F; this.bgPalMem[i] = v; this.palColor(this.bgPalMem, this.bgCols, i >> 1);
        if (this.bcps & 0x80) this.bcps = (this.bcps & 0x80) | ((i + 1) & 0x3F);
        return;
      }
      case 0xFF6A: this.ocps = v & 0xBF; return;
      case 0xFF6B: {
        const i = this.ocps & 0x3F; this.objPalMem[i] = v; this.palColor(this.objPalMem, this.objCols, i >> 1);
        if (this.ocps & 0x80) this.ocps = (this.ocps & 0x80) | ((i + 1) & 0x3F);
        return;
      }
      case 0xFF70: this.wramBank = (v & 7) || 1; return;
    }
  }
  palColor(mem, cols, idx) {
    const c = mem[idx * 2] | (mem[idx * 2 + 1] << 8);
    const r = c & 31, g = (c >> 5) & 31, b = (c >> 10) & 31;
    // gentle colour correction toward how a GBC screen looks
    const R = (r * 26 + g * 4 + b * 2) >> 2, G = (g * 24 + b * 8) >> 2, B = (r * 6 + g * 4 + b * 22) >> 2;
    cols[idx] = rgba(Math.min(255, R), Math.min(255, G), Math.min(255, B));
  }
  hdmaBlock() {
    for (let i = 0; i < 16; i++) {
      this.vram[(this.vramBank << 13) + ((this.hdmaDst + i) & 0x1FFF)] = this.read((this.hdmaSrc + i) & 0xFFFF);
    }
    this.hdmaSrc = (this.hdmaSrc + 16) & 0xFFFF; this.hdmaDst = 0x8000 | ((this.hdmaDst + 16) & 0x1FFF);
  }

  // ---------------- timer ----------------
  tickTima() {
    this.tima++;
    if (this.tima > 0xFF) { this.tima = this.tma; this.if_ |= 4; }
  }
  timerStep(c) {
    const bit = TIMER_BITS[this.tac & 3], en = this.tac & 4;
    for (let i = 0; i < c; i += 4) {
      const old = this.divCounter;
      this.divCounter = (old + 4) & 0xFFFF;
      if (en && (old & bit) && !(this.divCounter & bit)) this.tickTima();
    }
  }

  // ---------------- ppu ----------------
  checkStat() {
    const s = this.stat;
    const on = !!(this.lcdc & 0x80) && (
      ((s & 0x40) && this.ly === this.lyc) || ((s & 0x08) && this.mode === 0) ||
      ((s & 0x10) && this.mode === 1) || ((s & 0x20) && this.mode === 2));
    if (on && !this.statLine) this.if_ |= 2;
    this.statLine = on;
  }
  ppuStep(t) {
    if (!(this.lcdc & 0x80)) return;
    this.dot += t;
    for (;;) {
      if (this.mode === 2) {
        if (this.dot < 80) break;
        this.mode = 3;
      } else if (this.mode === 3) {
        if (this.dot < 252) break;
        this.renderLine();
        this.mode = 0; this.checkStat();
        if (this.hdmaActive) { this.hdmaBlock(); if (--this.hdmaLeft <= 0) this.hdmaActive = false; }
      } else if (this.mode === 0) {
        if (this.dot < 456) break;
        this.dot -= 456; this.ly++;
        if (this.ly === 144) { this.mode = 1; this.if_ |= 1; this.frameCount++; }
        else { this.mode = 2; if (this.ly === this.wy) this.winYTrig = true; }
        this.checkStat();
      } else {
        if (this.dot < 456) break;
        this.dot -= 456; this.ly++;
        if (this.ly > 153) { this.ly = 0; this.mode = 2; this.winLine = 0; this.winYTrig = this.wy === 0; }
        this.checkStat();
      }
    }
  }
  renderLine() {
    const ly = this.ly, lcdc = this.lcdc, fb = this.fb, base = ly * 160, vram = this.vram, cgb = this.cgb;
    const bgIdx = this.bgIdx, bgPri = this.bgPri;
    if (ly === this.wy) this.winYTrig = true;
    if (!cgb && !(lcdc & 1)) {
      const col = this.dmgPal[0];
      for (let x = 0; x < 160; x++) { fb[base + x] = col; bgIdx[x] = 0; bgPri[x] = 0; }
    } else {
      const winOn = (lcdc & 0x20) && this.winYTrig && this.wx <= 166;
      const wxs = this.wx - 7;
      const bgMap = (lcdc & 0x08) ? 0x1C00 : 0x1800, winMap = (lcdc & 0x40) ? 0x1C00 : 0x1800;
      const unsigned = lcdc & 0x10;
      let usedWin = false;
      for (let x = 0; x < 160; x++) {
        let map, px, py;
        if (winOn && x >= wxs) { map = winMap; px = x - wxs; py = this.winLine; usedWin = true; }
        else { map = bgMap; px = (x + this.scx) & 255; py = (ly + this.scy) & 255; }
        const ma = map + ((py >> 3) << 5) + (px >> 3);
        const tile = vram[ma];
        const attr = cgb ? vram[0x2000 + ma] : 0;
        let row = py & 7, col = px & 7;
        if (attr & 0x40) row = 7 - row;
        if (attr & 0x20) col = 7 - col;
        let ta = unsigned ? tile << 4 : 0x1000 + (((tile << 24) >> 24) << 4);
        ta += (row << 1) + ((attr & 8) ? 0x2000 : 0);
        const bit = 7 - col;
        const ci = ((vram[ta] >> bit) & 1) | (((vram[ta + 1] >> bit) & 1) << 1);
        bgIdx[x] = ci; bgPri[x] = attr & 0x80;
        fb[base + x] = cgb ? this.bgCols[((attr & 7) << 2) + ci] : this.dmgPal[(this.bgp >> (ci << 1)) & 3];
      }
      if (usedWin) this.winLine++;
    }
    if (!(lcdc & 2)) return;
    const h = (lcdc & 4) ? 16 : 8, oam = this.oam, sel = this.spriteSel;
    let n = 0;
    for (let i = 0; i < 40 && n < 10; i++) { const y = oam[i << 2] - 16; if (ly >= y && ly < y + h) sel[n++] = i; }
    if (!cgb) {
      for (let i = 1; i < n; i++) { // stable insertion sort by x
        const s = sel[i], sx = oam[(s << 2) + 1]; let j = i - 1;
        while (j >= 0 && oam[(sel[j] << 2) + 1] > sx) { sel[j + 1] = sel[j]; j--; }
        sel[j + 1] = s;
      }
    }
    const done = this.objDone; done.fill(0);
    for (let k = 0; k < n; k++) {
      const o = sel[k] << 2;
      const y = oam[o] - 16, x = oam[o + 1] - 8, at = oam[o + 3];
      let tile = oam[o + 2]; if (h === 16) tile &= 0xFE;
      let row = ly - y; if (at & 0x40) row = h - 1 - row;
      const ta = (tile << 4) + (row << 1) + (cgb && (at & 8) ? 0x2000 : 0);
      const lo = vram[ta], hi = vram[ta + 1];
      const pal = at & 0x10 ? this.obp1 : this.obp0;
      for (let c = 0; c < 8; c++) {
        const sx = x + c; if (sx < 0 || sx >= 160 || done[sx]) continue;
        const bit = (at & 0x20) ? c : 7 - c;
        const ci = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
        if (!ci) continue;
        done[sx] = 1;
        let hidden;
        if (cgb) hidden = (lcdc & 1) && bgIdx[sx] !== 0 && (bgPri[sx] || (at & 0x80));
        else hidden = (at & 0x80) && bgIdx[sx] !== 0;
        if (!hidden) fb[base + sx] = cgb ? this.objCols[((at & 7) << 2) + ci] : this.dmgPal[(pal >> (ci << 1)) & 3];
      }
    }
  }

  // ---------------- cpu ----------------
  // Memory accesses inside an instruction happen on their own machine cycle, so the
  // timer, PPU and APU are brought up to that cycle before the access (mem_timing).
  sync() { const t = this.mc + ACCESS_AT - this.done; if (t > 0) { this.tick(t); this.done += t; } }
  rd(a) { this.sync(); const v = this.read(a); this.mc += 4; return v; }
  wr(a, v) { this.sync(); this.write(a, v); this.mc += 4; }
  f8() { const v = this.read(this.pc); this.mc += 4; if (this.haltBug) this.haltBug = false; else this.pc = (this.pc + 1) & 0xFFFF; return v; }
  f16() { const lo = this.f8(); return lo | (this.f8() << 8); }
  push(v) { this.mc += 4; this.sp = (this.sp - 1) & 0xFFFF; this.wr(this.sp, v >> 8); this.sp = (this.sp - 1) & 0xFFFF; this.wr(this.sp, v & 0xFF); }
  pop() { const lo = this.rd(this.sp); this.sp = (this.sp + 1) & 0xFFFF; const hi = this.rd(this.sp); this.sp = (this.sp + 1) & 0xFFFF; return lo | (hi << 8); }
  get hl() { return (this.h << 8) | this.l; }
  set hl(v) { this.h = (v >> 8) & 0xFF; this.l = v & 0xFF; }
  getR(i) {
    switch (i) { case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return this.h; case 5: return this.l; case 6: return this.rd(this.hl); default: return this.a; }
  }
  setR(i, v) {
    switch (i) { case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break; case 3: this.e = v; break;
      case 4: this.h = v; break; case 5: this.l = v; break; case 6: this.wr(this.hl, v); break; default: this.a = v; }
  }
  getRR(i) {
    switch (i) { case 0: return (this.b << 8) | this.c; case 1: return (this.d << 8) | this.e; case 2: return this.hl; default: return this.sp; }
  }
  setRR(i, v) {
    v &= 0xFFFF;
    switch (i) { case 0: this.b = v >> 8; this.c = v & 0xFF; break; case 1: this.d = v >> 8; this.e = v & 0xFF; break;
      case 2: this.hl = v; break; default: this.sp = v; }
  }
  alu(op, v) {
    const a = this.a; let r, c;
    switch (op) {
      case 0: r = a + v; this.f = ((r & 0xFF) ? 0 : FZ) | (((a & 15) + (v & 15)) > 15 ? FH : 0) | (r > 0xFF ? FC : 0); this.a = r & 0xFF; break;
      case 1: c = (this.f & FC) ? 1 : 0; r = a + v + c; this.f = ((r & 0xFF) ? 0 : FZ) | (((a & 15) + (v & 15) + c) > 15 ? FH : 0) | (r > 0xFF ? FC : 0); this.a = r & 0xFF; break;
      case 2: r = a - v; this.f = FN | ((r & 0xFF) ? 0 : FZ) | ((a & 15) < (v & 15) ? FH : 0) | (r < 0 ? FC : 0); this.a = r & 0xFF; break;
      case 3: c = (this.f & FC) ? 1 : 0; r = a - v - c; this.f = FN | ((r & 0xFF) ? 0 : FZ) | (((a & 15) - (v & 15) - c) < 0 ? FH : 0) | (r < 0 ? FC : 0); this.a = r & 0xFF; break;
      case 4: this.a = a & v; this.f = (this.a ? 0 : FZ) | FH; break;
      case 5: this.a = a ^ v; this.f = this.a ? 0 : FZ; break;
      case 6: this.a = a | v; this.f = this.a ? 0 : FZ; break;
      case 7: r = a - v; this.f = FN | ((r & 0xFF) ? 0 : FZ) | ((a & 15) < (v & 15) ? FH : 0) | (r < 0 ? FC : 0); break;
    }
  }
  inc8(v) { const r = (v + 1) & 0xFF; this.f = (this.f & FC) | (r ? 0 : FZ) | ((v & 15) === 15 ? FH : 0); return r; }
  dec8(v) { const r = (v - 1) & 0xFF; this.f = (this.f & FC) | FN | (r ? 0 : FZ) | ((v & 15) === 0 ? FH : 0); return r; }
  addHL(v) {
    const hl = this.hl, r = hl + v;
    this.f = (this.f & FZ) | (((hl & 0xFFF) + (v & 0xFFF)) > 0xFFF ? FH : 0) | (r > 0xFFFF ? FC : 0);
    this.hl = r & 0xFFFF;
  }
  spOff() {
    const e = this.f8(), s = (e << 24) >> 24, sp = this.sp;
    this.f = (((sp & 15) + (e & 15)) > 15 ? FH : 0) | (((sp & 0xFF) + e) > 0xFF ? FC : 0);
    return (sp + s) & 0xFFFF;
  }
  cond(i) {
    switch (i) { case 0: return !(this.f & FZ); case 1: return !!(this.f & FZ); case 2: return !(this.f & FC); default: return !!(this.f & FC); }
  }
  cb() {
    const op = this.f8(), r = op & 7, x = op >> 6, y = (op >> 3) & 7;
    let v = this.getR(r), cyc = r === 6 ? 16 : 8;
    if (x === 0) {
      let c;
      switch (y) {
        case 0: c = v >> 7; v = ((v << 1) | c) & 0xFF; break;
        case 1: c = v & 1; v = (v >> 1) | (c << 7); break;
        case 2: c = v >> 7; v = ((v << 1) | ((this.f & FC) ? 1 : 0)) & 0xFF; break;
        case 3: c = v & 1; v = (v >> 1) | ((this.f & FC) ? 0x80 : 0); break;
        case 4: c = v >> 7; v = (v << 1) & 0xFF; break;
        case 5: c = v & 1; v = (v >> 1) | (v & 0x80); break;
        case 6: c = 0; v = ((v & 15) << 4) | (v >> 4); break;
        default: c = v & 1; v >>= 1;
      }
      this.f = (v ? 0 : FZ) | (c ? FC : 0);
      this.setR(r, v);
    } else if (x === 1) {
      this.f = (this.f & FC) | FH | ((v & (1 << y)) ? 0 : FZ);
      if (r === 6) cyc = 12;
    } else if (x === 2) this.setR(r, v & ~(1 << y));
    else this.setR(r, v | (1 << y));
    return cyc;
  }
  exec() {
    const op = this.f8();
    if (op >= 0x40 && op < 0x80) {
      if (op === 0x76) {
        if (!this.ime && (this.ie & this.if_ & 0x1F)) this.haltBug = true;
        else this.halted = true;
        return 4;
      }
      const s = op & 7, d = (op >> 3) & 7;
      this.setR(d, this.getR(s));
      return (s === 6 || d === 6) ? 8 : 4;
    }
    if (op >= 0x80 && op < 0xC0) { const s = op & 7; this.alu((op >> 3) & 7, this.getR(s)); return s === 6 ? 8 : 4; }
    switch (op) {
      case 0x00: return 4;
      case 0x01: case 0x11: case 0x21: case 0x31: this.setRR(op >> 4, this.f16()); return 12;
      case 0x02: this.wr((this.b << 8) | this.c, this.a); return 8;
      case 0x12: this.wr((this.d << 8) | this.e, this.a); return 8;
      case 0x22: { const hl = this.hl; this.wr(hl, this.a); this.hl = (hl + 1) & 0xFFFF; return 8; }
      case 0x32: { const hl = this.hl; this.wr(hl, this.a); this.hl = (hl - 1) & 0xFFFF; return 8; }
      case 0x03: case 0x13: case 0x23: case 0x33: this.setRR(op >> 4, this.getRR(op >> 4) + 1); return 8;
      case 0x0B: case 0x1B: case 0x2B: case 0x3B: this.setRR(op >> 4, this.getRR(op >> 4) - 1); return 8;
      case 0x09: case 0x19: case 0x29: case 0x39: this.addHL(this.getRR(op >> 4)); return 8;
      case 0x0A: this.a = this.rd((this.b << 8) | this.c); return 8;
      case 0x1A: this.a = this.rd((this.d << 8) | this.e); return 8;
      case 0x2A: { const hl = this.hl; this.a = this.rd(hl); this.hl = (hl + 1) & 0xFFFF; return 8; }
      case 0x3A: { const hl = this.hl; this.a = this.rd(hl); this.hl = (hl - 1) & 0xFFFF; return 8; }
      case 0x04: case 0x0C: case 0x14: case 0x1C: case 0x24: case 0x2C: case 0x34: case 0x3C: {
        const r = op >> 3; this.setR(r, this.inc8(this.getR(r))); return r === 6 ? 12 : 4;
      }
      case 0x05: case 0x0D: case 0x15: case 0x1D: case 0x25: case 0x2D: case 0x35: case 0x3D: {
        const r = op >> 3; this.setR(r, this.dec8(this.getR(r))); return r === 6 ? 12 : 4;
      }
      case 0x06: case 0x0E: case 0x16: case 0x1E: case 0x26: case 0x2E: case 0x36: case 0x3E: {
        const r = op >> 3; this.setR(r, this.f8()); return r === 6 ? 12 : 8;
      }
      case 0x07: { const c = this.a >> 7; this.a = ((this.a << 1) | c) & 0xFF; this.f = c ? FC : 0; return 4; }
      case 0x0F: { const c = this.a & 1; this.a = (this.a >> 1) | (c << 7); this.f = c ? FC : 0; return 4; }
      case 0x17: { const c = this.a >> 7; this.a = ((this.a << 1) | ((this.f & FC) ? 1 : 0)) & 0xFF; this.f = c ? FC : 0; return 4; }
      case 0x1F: { const c = this.a & 1; this.a = (this.a >> 1) | ((this.f & FC) ? 0x80 : 0); this.f = c ? FC : 0; return 4; }
      case 0x08: { const a = this.f16(); this.wr(a, this.sp & 0xFF); this.wr((a + 1) & 0xFFFF, this.sp >> 8); return 20; }
      case 0x10:
        this.f8();
        if (this.cgb && (this.key1 & 1)) { this.doubleSpeed = !this.doubleSpeed; this.key1 = 0; this.divCounter = 0; }
        return 4;
      case 0x18: { const e = (this.f8() << 24) >> 24; this.pc = (this.pc + e) & 0xFFFF; return 12; }
      case 0x20: case 0x28: case 0x30: case 0x38: {
        const e = (this.f8() << 24) >> 24;
        if (this.cond((op >> 3) & 3)) { this.pc = (this.pc + e) & 0xFFFF; return 12; }
        return 8;
      }
      case 0x27: {
        let a = this.a, f = this.f;
        if (!(f & FN)) {
          if ((f & FC) || a > 0x99) { a += 0x60; f |= FC; }
          if ((f & FH) || (a & 15) > 9) a += 6;
        } else {
          if (f & FC) a -= 0x60;
          if (f & FH) a -= 6;
        }
        a &= 0xFF; this.a = a; this.f = (f & (FN | FC)) | (a ? 0 : FZ);
        return 4;
      }
      case 0x2F: this.a ^= 0xFF; this.f |= FN | FH; return 4;
      case 0x37: this.f = (this.f & FZ) | FC; return 4;
      case 0x3F: this.f = (this.f & FZ) | ((this.f & FC) ? 0 : FC); return 4;
      case 0xC0: case 0xC8: case 0xD0: case 0xD8:
        if (this.cond((op >> 3) & 3)) { this.pc = this.pop(); return 20; }
        return 8;
      case 0xC1: case 0xD1: case 0xE1: this.setRR((op >> 4) & 3, this.pop()); return 12;
      case 0xF1: { const v = this.pop(); this.a = v >> 8; this.f = v & 0xF0; return 12; }
      case 0xC5: case 0xD5: case 0xE5: this.push(this.getRR((op >> 4) & 3)); return 16;
      case 0xF5: this.push((this.a << 8) | this.f); return 16;
      case 0xC2: case 0xCA: case 0xD2: case 0xDA: {
        const a = this.f16(); if (this.cond((op >> 3) & 3)) { this.pc = a; return 16; } return 12;
      }
      case 0xC3: this.pc = this.f16(); return 16;
      case 0xC4: case 0xCC: case 0xD4: case 0xDC: {
        const a = this.f16(); if (this.cond((op >> 3) & 3)) { this.push(this.pc); this.pc = a; return 24; } return 12;
      }
      case 0xCD: { const a = this.f16(); this.push(this.pc); this.pc = a; return 24; }
      case 0xC9: this.pc = this.pop(); return 16;
      case 0xD9: this.pc = this.pop(); this.ime = true; this.imeDelay = 0; return 16;
      case 0xC6: case 0xCE: case 0xD6: case 0xDE: case 0xE6: case 0xEE: case 0xF6: case 0xFE:
        this.alu((op >> 3) & 7, this.f8()); return 8;
      case 0xC7: case 0xCF: case 0xD7: case 0xDF: case 0xE7: case 0xEF: case 0xF7: case 0xFF:
        this.push(this.pc); this.pc = op & 0x38; return 16;
      case 0xCB: return this.cb();
      case 0xE0: this.wr(0xFF00 | this.f8(), this.a); return 12;
      case 0xF0: this.a = this.rd(0xFF00 | this.f8()); return 12;
      case 0xE2: this.wr(0xFF00 | this.c, this.a); return 8;
      case 0xF2: this.a = this.rd(0xFF00 | this.c); return 8;
      case 0xE8: this.sp = this.spOff(); return 16;
      case 0xF8: this.hl = this.spOff(); return 12;
      case 0xE9: this.pc = this.hl; return 4;
      case 0xF9: this.sp = this.hl; return 8;
      case 0xEA: this.wr(this.f16(), this.a); return 16;
      case 0xFA: this.a = this.rd(this.f16()); return 16;
      case 0xF3: this.ime = false; this.imeDelay = 0; return 4;
      case 0xFB: if (!this.ime) this.imeDelay = 2; return 4;
      default: return 4; // illegal opcodes act as NOP
    }
  }
  step() {
    if (this.imeDelay > 0 && --this.imeDelay === 0) this.ime = true;
    this.mc = 0; this.done = 0;
    const pending = this.ie & this.if_ & 0x1F;
    let cyc;
    if (this.halted) {
      if (pending) this.halted = false;
      else { this.tick(4); return 4; }
    }
    if (this.ime && pending) {
      this.ime = false;
      const bit = pending & -pending;
      this.if_ &= ~bit;
      this.push(this.pc);
      this.pc = 0x40 + 8 * (31 - Math.clz32(bit));
      cyc = 20;
    } else cyc = this.exec();
    if (cyc > this.done) this.tick(cyc - this.done);
    return cyc;
  }
  tick(c) {
    this.timerStep(c);
    const t = this.doubleSpeed ? c >> 1 : c;
    this.ppuStep(t);
    this.apu.step(t);
    this.clock += t;
  }
  runFrame() {
    this.clock = 0;
    while (this.clock < 70224) this.step();
  }

  // ---------------- input ----------------
  // bits: 0 Right, 1 Left, 2 Up, 3 Down, 4 A, 5 B, 6 Select, 7 Start
  setKey(bit, down) {
    const m = 1 << bit;
    if (down) { if (!(this.keys & m)) this.if_ |= 0x10; this.keys |= m; }
    else this.keys &= ~m;
  }

  // ---------------- saves ----------------
  getSave() {
    if (!this.hasBattery || (!this.ramSize && !this.hasRtc)) return null;
    if (this.hasRtc) this.rtcUpdate();
    return { ram: this.eram.slice(0, this.ramSize), rtc: this.hasRtc ? Object.assign({}, this.rtc) : null };
  }
  loadSave(s) {
    if (!s) return;
    if (s.ram) this.eram.set(s.ram.subarray(0, this.ramSize));
    if (s.rtc && this.hasRtc) Object.assign(this.rtc, s.rtc);
  }
  exportSav() {
    const ram = this.eram.slice(0, this.ramSize);
    if (!this.hasRtc) return ram;
    this.rtcUpdate();
    const out = new Uint8Array(ram.length + 48), dv = new DataView(out.buffer);
    out.set(ram);
    const r = this.rtc, L = this.rtcLatched, o = ram.length;
    const dh = (x) => ((x.d >> 8) & 1) | (x.halt ? 0x40 : 0) | (x.carry ? 0x80 : 0);
    [r.s, r.m, r.h, r.d & 255, dh(r), L.s, L.m, L.h, L.d & 255, dh(L)].forEach((v, i) => dv.setUint32(o + i * 4, v, true));
    dv.setUint32(o + 40, r.last >>> 0, true); dv.setUint32(o + 44, Math.floor(r.last / 4294967296), true);
    return out;
  }
  importSav(bytes) {
    this.eram.set(bytes.subarray(0, Math.min(this.ramSize, bytes.length)));
    if (this.hasRtc && bytes.length >= this.ramSize + 44) {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), o = this.ramSize;
      const g = (i) => dv.getUint32(o + i * 4, true);
      const r = this.rtc;
      r.s = g(0) % 60; r.m = g(1) % 60; r.h = g(2) % 24; r.d = (g(3) & 255) | ((g(4) & 1) << 8);
      r.halt = (g(4) >> 6) & 1; r.carry = (g(4) >> 7) & 1; r.last = g(10);
    }
  }

  // ---------------- save states ----------------
  static enc(v, depth = 0) {
    if (v instanceof Uint8Array) return { $u8: b64(v) };
    if (v instanceof Uint32Array) return { $u32: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    if (v instanceof Float32Array) return undefined;
    if (v && typeof v === 'object') {
      const o = {}; for (const k of Object.keys(v)) { const e = GameBoy.enc(v[k], depth + 1); if (e !== undefined) o[k] = e; } return o;
    }
    if (typeof v === 'function') return undefined;
    return v;
  }
  static dec(target, v) {
    for (const k of Object.keys(v)) {
      const x = v[k];
      if (x && x.$u8 !== undefined) { const b = unb64(x.$u8); if (target[k] instanceof Uint8Array && target[k].length === b.length) target[k].set(b); else target[k] = b; }
      else if (x && x.$u32 !== undefined) { const b = unb64(x.$u32); const u = new Uint32Array(b.buffer, b.byteOffset, b.byteLength >> 2); if (target[k] instanceof Uint32Array) target[k].set(u); else target[k] = new Uint32Array(u); }
      else if (x && typeof x === 'object' && target[k] && typeof target[k] === 'object') GameBoy.dec(target[k], x);
      else target[k] = x;
    }
  }
  saveState() {
    const skip = new Set(['rom', 'apu', 'onSerial', 'dmgPal']);
    const o = {};
    for (const k of Object.keys(this)) if (!skip.has(k)) { const e = GameBoy.enc(this[k]); if (e !== undefined) o[k] = e; }
    const ap = {};
    for (const k of Object.keys(this.apu)) if (!['bufL', 'bufR', 'writePos', 'readPos', 'sampleRate', 'cps', 'charge', 'bufSize'].includes(k)) ap[k] = GameBoy.enc(this.apu[k]);
    o.apu = ap; o.v = 1; o.title = this.title;
    return JSON.stringify(o);
  }
  loadState(json) {
    const o = JSON.parse(json);
    if (o.title !== this.title) throw new Error('State belongs to a different game');
    const ap = o.apu; delete o.apu; delete o.v;
    GameBoy.dec(this, o);
    GameBoy.dec(this.apu, ap);
    // states saved before channel 3 ran on the CPU clock lack these
    const c3 = this.apu.c3;
    if (!(c3.cd > 0)) c3.cd = 2048 - c3.freq;
    if (typeof c3.buf !== 'number') c3.buf = this.apu.wave[c3.pos >> 1];
    if (typeof c3.readAt !== 'number' || typeof this.apu.cyc !== 'number') { this.apu.cyc = 0; c3.readAt = -99; }
    this.apu.cgb = this.cgb;
    this.updateBanks();
  }
}

function b64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
  let s = ''; const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  return btoa(s);
}
function unb64(s) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

if (typeof module !== 'undefined') module.exports = { GameBoy };
