import os, re, base64, json
src = '/home/claude/pkgs/gbajs/package/js'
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
