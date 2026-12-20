import os, re, base64, json
src = '/home/claude/pkgs/gbajs/package/js'
TIMER_BLOCK = '\tif (this.timersEnabled) {\n\t\t// Pocket: rewritten. Upstream fired count-up (cascade) timers on every poll\n\t\t// (nextEvent of 0 always compared as due), flooding games with timer IRQs.\n\t\tfor (var ti = 0; ti < 4; ++ti) {\n\t\t\tvar timer = this.timers[ti];\n\t\t\tif (timer.enable && !timer.countUp && this.cpu.cycles >= timer.nextEvent) {\n\t\t\t\ttimer.lastEvent = timer.nextEvent;\n\t\t\t\ttimer.nextEvent += timer.overflowInterval;\n\t\t\t\tthis.io.registers[(this.io.TM0CNT_LO + (ti << 2)) >> 1] = timer.reload;\n\t\t\t\ttimer.oldReload = timer.reload;\n\t\t\t\tthis.timerOverflowed(ti);\n\t\t\t}\n\t\t}\n\t}'
TIMER_HELPER = '// Pocket: a timer overflowed. Raise its IRQ, feed the sound FIFOs, and tick the\n// next timer if that one is in count-up (cascade) mode.\nGameBoyAdvanceInterruptHandler.prototype.timerOverflowed = function(index) {\n\tvar timer = this.timers[index];\n\tif (timer.doIrq) {\n\t\tthis.raiseIRQ(this.IRQ_TIMER0 + index);\n\t}\n\n\tif (index < 2 && this.audio.enabled) {\n\t\tif (this.audio.enableChannelA && !this.audio.soundTimerA == !index && this.audio.dmaA >= 0) {\n\t\t\tthis.audio.sampleFifoA();\n\t\t}\n\n\t\tif (this.audio.enableChannelB && !this.audio.soundTimerB == !index && this.audio.dmaB >= 0) {\n\t\t\tthis.audio.sampleFifoB();\n\t\t}\n\t}\n\n\tif (index < 3) {\n\t\tvar next = this.timers[index + 1];\n\t\tif (next.enable && next.countUp) {\n\t\t\tvar reg = (this.io.TM0CNT_LO + ((index + 1) << 2)) >> 1;\n\t\t\tif (this.io.registers[reg] == 0xFFFF) {\n\t\t\t\tthis.io.registers[reg] = next.reload;\n\t\t\t\tnext.oldReload = next.reload;\n\t\t\t\tthis.timerOverflowed(index + 1);\n\t\t\t} else {\n\t\t\t\t++this.io.registers[reg];\n\t\t\t}\n\t\t}\n\t}\n};\n\n'
mods = ['util','memory-view','savedata','gpio','mmu','arm','thumb','core','irq','io','audio','video/software','video','keypad','sio','memory-canvas','gba']
out = ['/* GBA.js core — Copyright (c) 2012-2013 Jeffrey Pfau, 2-clause BSD license (github.com/endrift/gbajs). Bundled for Pocket. */',
       '(function(global){', '"use strict0";',
       'var Buffer={isBuffer:function(){return false}};',
       'var __m={}, __c={};',
       'function __req(from,name){ if(name==="fs")return {}; if(name==="pngjs")return {PNG:function(){}}; if(name==="buffer-dataview")return DataView;',
       '  var p=name; if(p.indexOf("./")===0||p.indexOf("../")===0){ var parts=from.split("/"); parts.pop(); p.split("/").forEach(function(s){ if(s===".")return; if(s==="..")parts.pop(); else parts.push(s); }); p=parts.join("/"); }',
       '  if(__c[p])return __c[p].exports; var m={exports:{}}; __c[p]=m; __m[p](m,m.exports,function(n){return __req(p,n)}); return m.exports; }']
for m in mods:
    code = open(os.path.join(src, m + '.js')).read()
    if m == 'audio':
        code = code.replace('var AudioContext = null; /* window.AudioContext || window.webkitAudioContext; */',
                            'var AudioContext = GameBoyAdvanceAudio.contextFactory || null;')
        assert 'contextFactory' in code
    if m == 'irq':
        # Count-up (cascade) timers: upstream left nextEvent at 0, which always compared as due,
        # so a cascade timer raised its IRQ on every poll (froze FIFA 07 after the first button press).
        a = code.index('\tif (this.timersEnabled) {\n\t\tvar timer = this.timers[0];')
        b = code.index('\n\n\tvar dma = this.dma[0];', a)
        code = code[:a] + TIMER_BLOCK + code[b:]
        anchor = 'GameBoyAdvanceInterruptHandler.prototype.timerSetReload'
        assert code.count(anchor + ' = ') == 1
        code = code.replace(anchor + ' = ', TIMER_HELPER + anchor + ' = ')
    if m == 'gba':
        # saves are handled by Pocket, not localStorage
        code = code.replace('GameBoyAdvance.prototype.retrieveSavedata = function() {', 'GameBoyAdvance.prototype.retrieveSavedata = function() { return false;')
        code = code.replace('GameBoyAdvance.prototype.storeSavedata = function() {', 'GameBoyAdvance.prototype.storeSavedata = function() { return;')
    out.append('__m[%s]=function(module,exports,require){\n%s\n};' % (json.dumps(m), code))
bios = base64.b64encode(open('/home/claude/pkgs/gbajs/package/resources/bios.bin','rb').read()).decode()
out.append('global.GameBoyAdvance=__req("","gba"); global.GameBoyAdvanceAudio=__req("","audio"); global.GBA_BIOS_B64=%s;' % json.dumps(bios))
out.append('})(typeof window!=="undefined"?window:globalThis);')
open('gbacore.js','w').write('\n'.join(out).replace('"use strict0";',''))
print(os.path.getsize('gbacore.js'))
