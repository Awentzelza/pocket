#!/usr/bin/env python3
# Converts the web game's rendered art + data into GBA C data (4bpp tiles, BGR555 palettes)
import json, math, re
from PIL import Image, ImageDraw, ImageFont

A = '/home/claude/fnrom/assets/'
idx = json.load(open(A + 'index.json'))
D = json.load(open(A + 'data.json'))
out_c, out_h = [], []

def rgb15(c):
    r, g, b = c[:3]
    return (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10)
def hexrgb(h): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
def load(n): return Image.open(A + 'png/' + n + '.png').convert('RGBA')
def u32arr(name, words, static=False):
    s = ('static ' if static else '') + 'const unsigned int %s[%d] = {' % (name, len(words))
    s += ','.join('0x%08x' % w for w in words) + '};'
    out_c.append(s); out_h.append('extern const unsigned int %s[%d];' % (name, len(words)))
def u16arr(name, vals):
    out_c.append('const unsigned short %s[%d] = {%s};' % (name, len(vals), ','.join(str(v) for v in vals)))
    out_h.append('extern const unsigned short %s[%d];' % (name, len(vals)))
def tile_words(px):  # px: 64 palette indices (row-major 8x8) -> 8 u32 words
    w = []
    for r in range(8):
        v = 0
        for c in range(8): v |= (px[r * 8 + c] & 15) << (c * 4)
        w.append(v)
    return w

# ---------- palette bank packing ----------
def pack_banks(tilesets, max_banks, opaque=True):
    """tilesets: list of sets of colours (one per 8x8 tile). Returns banks (list of lists) and bank index per tile."""
    banks = []; assign = []
    order = sorted(range(len(tilesets)), key=lambda i: -len(tilesets[i]))
    res = [None] * len(tilesets)
    for i in order:
        cs = tilesets[i]; best = None
        for bi, b in enumerate(banks):
            u = set(b) | cs
            if len(u) <= 15 and (best is None or len(u) < best[1]): best = (bi, len(u))
        if best is None:
            banks.append(list(cs)); best = (len(banks) - 1, 0)
        else:
            for c in cs:
                if c not in banks[best[0]]: banks[best[0]].append(c)
        res[i] = best[0]
    assert len(banks) <= max_banks, ('too many banks', len(banks))
    return banks, res

def split8(im):
    tiles = []
    for ty in range(im.height // 8):
        for tx in range(im.width // 8):
            tiles.append([im.getpixel((tx * 8 + x, ty * 8 + y)) for y in range(8) for x in range(8)])
    return tiles

# ---------- region tilesets ----------
TYPES = list(range(17))
out_h.append('typedef struct { const unsigned int *tiles; unsigned short ntiles; const unsigned short *pal; const unsigned short *meta; } Tileset;')
out_h.append('#define META(t,v,f) (((t)*4+(v))*4+(f))')
reg_names = [r['id'] for r in D['REGIONS']]
for rid in reg_names:
    L = idx['tiles'][rid]
    lookup = {(x['t'], x['v'], x['f']): x['file'] for x in L}
    metas = []  # (t,v,f) -> 4 8x8 tiles (pixel colour lists)
    keys = []
    for t in TYPES:
        for v in range(4):
            for f in range(4):
                src = (t, v, f) if (t, v, f) in lookup else ((t, v, f % 2) if (t, v, f % 2) in lookup else (t, v, 0))
                if t in (11, 12, 15): src = (5, v, 0)  # camp/sign/office draw as path
                im = load(lookup[src])
                keys.append((t, v, f)); metas.append(split8(im))
    all_tiles = [tt for m in metas for tt in m]
    colsets = [set(c[:3] for c in tt) for tt in all_tiles]
    banks, bank_of = pack_banks(colsets, 12)
    # dedupe
    uniq = {}; words = []; meta_entries = []
    for i, tt in enumerate(all_tiles):
        b = bank_of[i]; pal = banks[b]
        px = [pal.index(c[:3]) + 1 for c in tt]
        key = (b, tuple(px))
        if key not in uniq:
            uniq[key] = len(uniq); words += tile_words(px)
        meta_entries.append(uniq[key] | (b << 12))
    pal = []
    for b in range(12):
        bank = banks[b] if b < len(banks) else []
        pal += [0] + [rgb15(c) for c in bank] + [0] * (15 - len(bank))
    print(rid, 'unique 8x8 tiles', len(uniq), 'banks', len(banks))
    assert len(uniq) <= 1024
    u32arr('ts_%s_tiles' % rid, words); u16arr('ts_%s_pal' % rid, pal); u16arr('ts_%s_meta' % rid, meta_entries)
out_c.append('const Tileset TILESETS[5] = {%s};' % ','.join('{ts_%s_tiles,%d,ts_%s_pal,ts_%s_meta}' % (r, len([0]) and 0, r, r) for r in reg_names))
# fix tile counts (computed via sizeof at runtime instead)
out_c[-1] = 'const Tileset TILESETS[5] = {%s};' % ','.join('{ts_%s_tiles,sizeof(ts_%s_tiles)/32,ts_%s_pal,ts_%s_meta}' % (r, r, r, r) for r in reg_names)
out_h.append('extern const Tileset TILESETS[5];')

# ---------- sprites ----------
out_h.append('typedef struct { unsigned char w, h, shape, size, ax, ay, npose; const unsigned short *pal; const unsigned int *frames; unsigned short ftiles; } SpriteSet;')
def obj_box(w, h):
    for bw, bh, shape, size in [(8, 8, 0, 0), (16, 16, 0, 1), (32, 16, 1, 2), (16, 32, 2, 2), (32, 32, 0, 2), (64, 32, 1, 3), (32, 64, 2, 3), (64, 64, 0, 3)]:
        if w <= bw and h <= bh: return bw, bh, shape, size
    raise Exception('too big %dx%d' % (w, h))
sprite_names = list(idx['sprites'].keys())
sprite_pose_names = {}
def build_sprite(name, frame_files, extra_cols=None, pal_override=None):
    ims = [load(f) for f in frame_files]
    W, H = ims[0].width, ims[0].height
    # union bbox with consistent anchor (bottom-centre: x=W/2, y=H-2)
    l, t, r, b = 999, 999, 0, 0
    for im in ims:
        bb = im.getbbox()
        if bb: l, t, r, b = min(l, bb[0]), min(t, bb[1]), max(r, bb[2]), max(b, bb[3])
    if l == 999: l, t, r, b = 0, 0, 1, 1
    cw, ch = r - l, b - t
    bw, bh, shape, size = obj_box(cw, ch)
    ax, ay = ims[0].width // 2 - l, ims[0].height - 2 - t
    cols = pal_override or []
    if not pal_override:
        for im in ims:
            for c in im.get_flattened_data():
                if c[3] > 0 and c[:3] not in cols: cols.append(c[:3])
    assert len(cols) <= 15, (name, len(cols))
    words = []
    for im in ims:
        box = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
        box.paste(im.crop((l, t, r, b)), (0, 0))
        for ty in range(bh // 8):
            for tx in range(bw // 8):
                px = []
                for y in range(8):
                    for x in range(8):
                        c = box.getpixel((tx * 8 + x, ty * 8 + y))
                        px.append(cols.index(c[:3]) + 1 if c[3] > 0 else 0)
                words += tile_words(px)
    return dict(w=cw, h=ch, bw=bw, bh=bh, shape=shape, size=size, ax=ax, ay=ay, cols=cols, words=words, ftiles=(bw // 8) * (bh // 8))
def emit_sprite(cname, sp, npose):
    pal = [0] + [rgb15(c) for c in sp['cols']] + [0] * (15 - len(sp['cols']))
    u16arr(cname + '_pal', pal); u32arr(cname + '_frames', sp['words'])
    return '{%d,%d,%d,%d,%d,%d,%d,%s_pal,%s_frames,%d}' % (sp['w'], sp['h'], sp['shape'], sp['size'], sp['ax'], sp['ay'], npose, cname, cname, sp['ftiles'])
sets = []
for name in sprite_names:
    L = idx['sprites'][name]
    files = [f for p in L for f in p['files']]
    sp = build_sprite(name, files)
    sprite_pose_names[name] = [p['pose'] for p in L]
    sets.append(emit_sprite('spr_' + name, sp, len(L)))
    print('sprite', name, sp['bw'], 'x', sp['bh'], 'poses', len(L))
# objects share one palette
obj_names = ['camp', 'sign', 'office', 'paw'] + ['flag%d_%d' % (i, f) for i in range(8) for f in range(2)]
ocols = []
for n in obj_names:
    for c in load('o_' + n).get_flattened_data():
        if c[3] > 0 and c[:3] not in ocols: ocols.append(c[:3])
# UI sprites drawn here: viewfinder corner, reticle, bubble, heart, needle frames, cursor
INK, PAPER, RED, CREAM, GREEN, OCHRE = hexrgb('#1b1d2a'), hexrgb('#efe4c8'), hexrgb('#b6423a'), hexrgb('#eef0e6'), hexrgb('#8fd18f'), hexrgb('#c9a35a')
for c in (INK, PAPER, RED, CREAM, GREEN, OCHRE):
    if c not in ocols: ocols.append(c)
assert len(ocols) <= 15, len(ocols)
def save_ui(n, im): im.save(A + 'png/o_' + n + '.png')
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([0, 0, 7, 1], fill=CREAM); d.rectangle([0, 0, 1, 7], fill=CREAM); save_ui('corner', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.line([(0, 0), (4, 0)], fill=CREAM); d.line([(0, 0), (0, 4)], fill=CREAM); save_ui('af', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([0, 0, 5, 1], fill=GREEN); d.rectangle([0, 0, 1, 5], fill=GREEN); save_ui('afok', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.line([(1, 4), (7, 4)], fill=CREAM); d.line([(4, 1), (4, 7)], fill=CREAM); d.point((4, 4), fill=(0,0,0,0)); save_ui('cross', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.polygon([(1, 0), (7, 3), (7, 4), (1, 7)], fill=INK); d.polygon([(2, 2), (5, 3), (5, 4), (2, 5)], fill=OCHRE); save_ui('arrow', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.polygon([(0, 7), (3, 1), (4, 1), (7, 7)], fill=INK); d.polygon([(2, 5), (3, 3), (4, 3), (5, 5)], fill=OCHRE); save_ui('arrowv', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([3, 3, 4, 4], fill=OCHRE); d.point((3, 2), fill=CREAM); save_ui('mote', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([3, 3, 4, 4], fill=GREEN); d.point((4, 3), fill=CREAM); save_ui('fly', im)
im = Image.new('RGBA', (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.line([(2, 8), (14, 8)], fill=RED); d.line([(8, 2), (8, 14)], fill=RED); save_ui('reticle', im)
im = Image.new('RGBA', (8, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([0, 0, 7, 10], fill=PAPER, outline=INK); d.rectangle([3, 2, 4, 6], fill=RED); d.rectangle([3, 8, 4, 8], fill=RED); d.polygon([(2, 11), (5, 11), (3, 14)], fill=PAPER); save_ui('bubble', im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rectangle([1, 1, 2, 2], fill=RED); d.rectangle([5, 1, 6, 2], fill=RED); d.rectangle([0, 2, 7, 4], fill=RED); d.rectangle([1, 5, 6, 5], fill=RED); d.rectangle([2, 6, 5, 6], fill=RED); d.point((3, 7), fill=RED); d.point((4, 7), fill=RED); save_ui('heart', im)
for k in range(17):
    im = Image.new('RGBA', (64, 32), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    a = math.pi - k * math.pi / 16
    d.line([(32, 31), (32 + math.cos(a) * 28, 31 - math.sin(a) * 28)], fill=INK, width=2); save_ui('needle%d' % k, im)
im = Image.new('RGBA', (8, 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.polygon([(1, 0), (6, 3), (6, 4), (1, 7)], fill=RED); save_ui('cursor', im)
ui_names = ['corner', 'af', 'afok', 'cross', 'arrow', 'arrowv', 'mote', 'fly', 'reticle', 'bubble', 'heart', 'cursor'] + ['needle%d' % k for k in range(17)]
obj_entries = []
for n in obj_names + ui_names:
    sp = build_sprite('o_' + n, ['o_' + n], pal_override=ocols)
    obj_entries.append((n, sp))
objpal = [0] + [rgb15(c) for c in ocols] + [0] * (15 - len(ocols))
u16arr('obj_pal', objpal)
for n, sp in obj_entries:
    u32arr('obj_%s_tiles' % n, sp['words'])
out_h.append('typedef struct { unsigned char w, h, shape, size, ax, ay; const unsigned int *tiles; unsigned short ntiles; } ObjGfx;')
out_c.append('const ObjGfx OBJGFX[%d] = {%s};' % (len(obj_entries), ','.join('{%d,%d,%d,%d,%d,%d,obj_%s_tiles,%d}' % (sp['w'], sp['h'], sp['shape'], sp['size'], sp['ax'], sp['ay'], n, sp['ftiles']) for n, sp in obj_entries)))
out_h.append('extern const ObjGfx OBJGFX[%d];' % len(obj_entries))
for i, (n, sp) in enumerate(obj_entries): out_h.append('#define OG_%s %d' % (n.upper(), i))
out_c.append('const SpriteSet SPRITES[%d] = {%s};' % (len(sets), ','.join(sets)))
out_h.append('extern const SpriteSet SPRITES[%d];' % len(sets))
for i, n in enumerate(sprite_names): out_h.append('#define SPR_%s %d' % (n.upper(), i))

# ---------- font (proportional, 10px tall) ----------
EXTRA = {'★': 128, '☆': 129, 'é': 130, '·': 131, '✓': 132, '…': 133, '—': 134, '–': 135}
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 9)
glyph_rows, widths = [], []
chars = [chr(c) for c in range(32, 127)] + sorted(EXTRA, key=lambda k: EXTRA[k])
for ch in chars:
    im = Image.new('1', (14, 12), 0); d = ImageDraw.Draw(im); d.fontmode = '1'
    d.text((0, -1), ch, font=font, fill=1)
    bb = im.getbbox()
    adv = int(round(font.getlength(ch)))
    if ch == ' ': adv = 3
    if ch in '★☆': adv = 9
    l0 = bb[0] if bb else 0
    w = (bb[2] - l0) if bb else adv
    rows = []
    for y in range(10):
        v = 0
        for x in range(min(w, 14)):
            if im.getpixel((x + l0, y)): v |= 1 << x
        rows.append(v)
    glyph_rows += rows; widths.append(min(w + 1, 12) if ch != ' ' else 3)
u16arr('font_rows', glyph_rows); u16arr('font_w', widths)
out_h.append('#define FONT_EXTRA_BASE 95')

# ---------- title screen (BG image) ----------
tim = Image.open(A + 'png/title.png').convert('RGB').resize((240, 160), Image.NEAREST).quantize(colors=15, dither=Image.Dither.NONE).convert('RGB')
tt = split8(tim)
cs = [set(t) for t in tt]
banks, bank_of = pack_banks(cs, 12)
uniq = {}; words = []; tmap = []
for i, t in enumerate(tt):
    b = bank_of[i]; px = [banks[b].index(c) + 1 for c in t]; key = (b, tuple(px))
    if key not in uniq: uniq[key] = len(uniq); words += tile_words(px)
    tmap.append(uniq[key] | (b << 12))
tpal = []
for b in range(12):
    bank = banks[b] if b < len(banks) else []
    tpal += [0] + [rgb15(c) for c in bank] + [0] * (15 - len(bank))
u32arr('title_tiles', words); u16arr('title_map', tmap); u16arr('title_pal', tpal)
print('title tiles', len(uniq))

# ---------- game data ----------
def cstr(s):
    for k, v in {'\u2019': "'", '\u2018': "'", '\u201c': '"', '\u201d': '"'}.items(): s = s.replace(k, v)
    o = '"'
    for ch in s:
        if ch in EXTRA: o += '\\%03o' % EXTRA[ch]
        elif ch == '"': o += '\\"'
        elif ch == '\\': o += '\\\\'
        elif ord(ch) < 32 or ord(ch) > 126: o += '?'
        else: o += ch
    return o + '"'
SP = D['SPECIES']; spid = {s['id']: i for i, s in enumerate(SP)}
HAB = {'sage': 0, 'grass': 1, 'tree': 2, 'cliff': 3, 'water': 4, 'shore': 5, 'rock': 6, 'burrow': 7}
TIM = {'dawn': 1, 'day': 2, 'dusk': 4, 'night': 8}
WHEN = {None: 0, 'flee': 1, 'fly': 2, 'alert': 3, 'idle': 4, 'dawn': 5, 'night': 6, 'cliff': 7, 'water': 8, 'dog': 9}
KIND = {'quad': 0, 'bird': 1, 'fish': 2}
quadPose = {'graze': 'graze', 'browse': 'graze', 'forage': 'graze', 'dig': 'dig', 'hay': 'hay', 'alert': 'alert', 'whistle': 'upright', 'stand': 'stand', 'howl': 'howl', 'bugle': 'bugle', 'call': 'call', 'mooses': 'alert', 'hiss': 'alert', 'clash': 'alert', 'stot': 'stot', 'sprint': 'sprint', 'swim': 'walk', 'play': 'walk', 'trot': 'walk', 'climb': 'walk', 'wade': 'idle', 'sun': 'idle'}
birdPose = {'forage': 'forage', 'dance': 'dance', 'strut': 'strut', 'bob': 'bob', 'hover': 'hover', 'soar': 'soar', 'stoop': 'stoop'}
out_h.append('typedef struct { const char *name; unsigned char special, when, pose; } Beh;')
out_h.append('typedef struct { const char *name, *latin, *notes, *hint; unsigned char region, hab, times, kind, hidden, small, big, flies, swims, nbeh, sprite, pIdle, pWalk, pRun, pAlert, pFly; const Beh *beh; } Species;')
rows = []
for i, s in enumerate(SP):
    poses = sprite_pose_names[s['id']]
    P = lambda n: poses.index(n) if n in poses else 0
    k = s['shape']['k']
    behs = []
    for b in s['beh']:
        if k == 'quad': pn = quadPose.get(b['id'], 'idle')
        elif k == 'bird': pn = birdPose.get(b['id'], 'perch')
        else: pn = 'spawn' if b['id'] == 'spawn' else 'swim'
        behs.append('{%s,%d,%d,%d}' % (cstr(b['n']), 1 if b.get('special') else 0, WHEN[b.get('when')], P(pn)))
    out_c.append('static const Beh beh_%s[%d] = {%s};' % (s['id'], len(behs), ','.join(behs)))
    if k == 'quad': pi, pw, pr, pa, pf = P('idle'), P('walk'), P('run'), P('alert'), 0
    elif k == 'bird': pi, pw, pr, pa, pf = P('perch'), P('perch'), P('fly'), P('bob') if 'bob' in poses else P('perch'), P('fly')
    else: pi = pw = pr = pa = pf = P('swim')
    rows.append('{%s,%s,%s,%s,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,SPR_%s,%d,%d,%d,%d,%d,beh_%s}' % (
        cstr(s['name']), cstr(s['latin']), cstr(s['notes']), cstr(s['hint']), reg_names.index(s['region']), HAB[s['hab']],
        sum(TIM[t] for t in s['times']), KIND[k], 1 if s.get('hidden') else 0, 1 if s.get('small') else 0, 1 if s.get('big') else 0,
        1 if s.get('flies') else 0, 1 if s.get('swims') else 0, len(behs), s['id'].upper(), pi, pw, pr, pa, pf, s['id']))
out_c.append('const Species SPECIES[20] = {%s};' % ','.join(rows))
out_h.append('extern const Species SPECIES[20];')
for i, s in enumerate(SP): out_h.append('#define SP_%s %d' % (s['id'].upper(), i))
# regions
out_h.append('typedef struct { const char *name, *blurb; unsigned short seed; unsigned char base, trees, rocks, tall, water, cliffs, snow, flowers, burrows, office, key; } Region;')
WAT = {'creek': 0, 'river': 1, 'canyon': 2, 'lake': 3}
rr = []
for r in D['REGIONS']:
    pc = lambda v: int(round(v * 255))
    rr.append('{%s,%s,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d}' % (cstr(r['name']), cstr(r['blurb']), r['seed'], 0 if r['base'] == 'sage' else 1, pc(r['trees']), pc(r['rocks']), pc(r['tall']), WAT[r['water']], pc(r['cliffs']), pc(r['snow']), pc(r['flowers']), r['burrows'], 1 if r.get('office') else 0, r['key']))
out_c.append('const Region REGIONS[5] = {%s};' % ','.join(rr)); out_h.append('extern const Region REGIONS[5];')
# assignments
CON = {None: 0, 'shutter': 1, 'aperture': 2, 'iso': 3}
out_h.append('typedef struct { signed char sp, stars, beh, light, guide; } Goal;')
out_h.append('typedef struct { const char *title, *brief, *reward; unsigned char ngoals; Goal goals[3]; signed char lens, concept, region; unsigned char teach, essay; } Assign;')
TEACHK = {None: 0, 'camera': 1, 'shutter': 2, 'sniff': 3, 'aperture': 4, 'iso': 5}
aa = []
for a in D['ASSIGN']:
    gs = []
    for g in a['goals']:
        sp = spid[g['sp']] if 'sp' in g else -1
        beh = [b['id'] for b in SP[sp]['beh']].index(g['beh']) if g.get('beh') else -1
        gs.append('{%d,%d,%d,%d,%d}' % (sp, g.get('stars', 1), beh, 1 if g.get('light') else 0, g.get('guide', 0)))
    while len(gs) < 3: gs.append('{-1,0,-1,0,0}')
    rw = a['reward']
    aa.append('{%s,%s,%s,%d,{%s},%d,%d,%d,%d,%d}' % (cstr(a['title']), cstr(a['brief']), cstr(rw.get('text', '')), len(a['goals']), ','.join(gs),
        rw.get('lens', -1), CON[rw.get('concept')], reg_names.index(rw['region']) if rw.get('region') else -1, TEACHK[a.get('teach')], 1 if a.get('essay') else 0))
out_c.append('const Assign ASSIGN[11] = {%s};' % ','.join(aa)); out_h.append('extern const Assign ASSIGN[11];')
# teach texts
for k in ['camera', 'shutter', 'sniff', 'aperture', 'iso']:
    L = D['TEACH'][k]
    if k == 'camera': L = ['Press R to raise your camera. Aim with the D-pad.', 'Hold A to steady your breath, then let go to fire the shutter.', L[2]]
    if k == 'shutter': L = L[:2] + ['In camera mode, press SELECT to change settings.']
    out_c.append('const char *const teach_%s[] = {%s, 0};' % (k, ','.join(cstr(x) for x in L)))
    out_h.append('extern const char *const teach_%s[];' % k)
for k in ['perfect', 'ok', 'bad']:
    out_c.append('const char *const esp_%s[] = {%s, 0};' % (k, ','.join(cstr(x) for x in D['ESPRESSO_LINES'][k])))
    out_h.append('extern const char *const esp_%s[];' % k)
out_c.append('const char *const LENSN[4] = {%s};' % ','.join(cstr(l['n']) for l in D['LENSES'])); out_h.append('extern const char *const LENSN[4];')

open('/home/claude/fnrom/src/assets.c', 'w').write('#include "assets.h"\n' + '\n'.join(out_c) + '\n')
open('/home/claude/fnrom/src/assets.h', 'w').write('#pragma once\n' + '\n'.join(out_h) + '\n')
print('ok')
