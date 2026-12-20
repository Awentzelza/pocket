#!/usr/bin/env python3
# Field Notes ROM world art v2: autotiled ground (baked fringes), cliffs, decor (BG2) and front layer (BG3).
# Emits src/wgfx.c / src/wgfx.h. Every tile is authored here at 8x8, 4bpp, packed into <=12 palette banks per region.
import math, sys
from PIL import Image

OUT = '/home/claude/fnrom/src/'
def hx(h): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
def HSH(*a):
    h = 2166136261
    for v in a: h = ((h ^ (int(v) & 0xffffffff)) * 16777619) & 0xffffffff
    h ^= h >> 13; h = (h * 1274126177) & 0xffffffff; h ^= h >> 16
    return h / 4294967296.0
class R:
    def __init__(s, seed): s.s = (seed * 2654435761) & 0xffffffff or 1
    def f(s):
        x = s.s; x ^= (x << 13) & 0xffffffff; x ^= x >> 17; x ^= (x << 5) & 0xffffffff; s.s = x; return x / 4294967296.0
    def i(s, n): return int(s.f() * n)

# ground classes (rank order = spill priority)
WATER, SHALLOW, SAND, PATH, SAGE, GRASS, SNOW, CLIFF = range(8)
NONE = 8
CLS_NAMES = ['water', 'shallow', 'sand', 'path', 'sage', 'grass', 'snow', 'cliff']
NFR = 4  # animation frames

# ---------------- palettes ----------------
BASE = dict(
    g=['#3e6a3a', '#578a45', '#6fa552', '#93c26a', '#b6d98a'],
    s=['#5f6a4a', '#7d8a63', '#9aa57c', '#b6bd96', '#cfd2b0'],
    d=['#7a5a3a', '#a07c52', '#c2a06c', '#dcc390', '#ecdcb2'],
    n=['#a88c5c', '#cbb07c', '#e0cc9a', '#efe2bf'],
    w=['#8d9db2', '#b7c4d4', '#dde4ec', '#f6f8fa'],
    b=['#1d3d63', '#29567f', '#3a73a0', '#6aa2c6'],
    h=['#33709a', '#4a8cb4', '#6eacca', '#9ccbdc'],
    foam='#eef5f2',
    c=['#3a3840', '#5a5860', '#7d7a82', '#a29ea4', '#c9c4c4'],
    p=['#16302a', '#22463a', '#2f5e4a', '#46785c', '#6a9a72'],
    q=['#26402a', '#3a6034', '#548444', '#78a85a'],   # round-tree canopy
    trunk=['#3e2a20', '#5e4030', '#7e5a40'],
    rk=['#4a4a4c', '#6e6c6c', '#9a9690', '#c4beb2'],
    tall=['#2e5a2e', '#4a7c3a', '#68a04a', '#8cbc5c'],
    fl=['#e8c040', '#f4efe0', '#c8504a', '#9a78c8'],
    shadow='#23332c',
    plank=['#5a3e28', '#8a6440', '#b08454', '#cca46c'],
)
REG = {
    'foothills': dict(top=SAGE, classes=[SHALLOW, PATH, SAGE, GRASS], trees=('round', 'round', 'pine'), cliff='granite',
                      tall=['#7a6a30', '#9e8a44', '#c2ab5e', '#dcc880'], fl=['#e8c040', '#f4efe0', '#e8c040', '#c8504a'],
                      q=['#26402e', '#36583a', '#4c7248', '#6a8e5c']),
    'payette':   dict(top=GRASS, classes=[WATER, SHALLOW, PATH, SAGE, GRASS], trees=('round', 'pine', 'round'), cliff='granite',
                      q=['#24442a', '#386a34', '#52903f', '#78b052']),
    'snake':     dict(top=SAGE, classes=[WATER, SHALLOW, SAND, PATH, SAGE, GRASS, CLIFF], trees=('round',), cliff='basalt',
                      tall=['#7a6a30', '#9e8a44', '#c2ab5e', '#dcc880'],
                      c=['#221c24', '#362e38', '#4a414c', '#625866', '#7e7484'],
                      q=['#26402e', '#36583a', '#4c7248', '#6a8e5c']),
    'sawtooth':  dict(top=GRASS, classes=[WATER, SHALLOW, SAND, PATH, SAGE, GRASS, SNOW, CLIFF], trees=('pine', 'pine', 'tallpine'), cliff='granite',
                      fl=['#9a78c8', '#f4efe0', '#e8c040', '#7a68c0']),
    'hells':     dict(top=GRASS, classes=[WATER, SHALLOW, PATH, SAGE, GRASS, CLIFF], trees=('pine', 'round'), cliff='basalt',
                      c=['#30201c', '#4a3028', '#664436', '#86604a', '#a47e62'],
                      tall=['#6e6a30', '#94883e', '#b8a454', '#d4c47a'],
                      g=['#4a6a34', '#638a40', '#7ea450', '#9cbc66', '#bcd488']),
}
def pal_for(rid):
    P = dict(BASE); P.update({k: v for k, v in REG[rid].items() if k not in ('classes', 'trees', 'cliff', 'top')})
    out = {}
    for k, v in P.items(): out[k] = [hx(c) for c in v] if isinstance(v, list) else hx(v)
    return out

# ---------------- textures (16x16, seamless) ----------------
def put(img, x, y, c):
    img[(y % 16) * 16 + (x % 16)] = c
def tex(P, cls, var, fr, seed):
    r = R(seed * 131 + cls * 17 + var * 7 + 1)
    if cls == GRASS:
        g = P['g']; img = [g[2]] * 256
        for _ in range(40 + var * 10):  # mottling
            x, y = r.i(16), r.i(16); put(img, x, y, g[1] if r.f() < 0.6 else g[3])
        for _ in range(9 + var * 3):    # blades
            x, y = r.i(16), r.i(16); put(img, x, y, g[3]); put(img, x, y + 1, g[2]); put(img, x + 1, y + 1, g[1]); put(img, x - 1, y + 1, g[3] if r.f() < .5 else g[2])
        if var == 1:
            for _ in range(4): x, y = r.i(16), r.i(16); put(img, x, y, g[4]); put(img, x + 1, y, g[3])
        return img
    if cls == SAGE:
        s = P['s']; img = [s[2]] * 256
        for _ in range(50): x, y = r.i(16), r.i(16); put(img, x, y, s[1] if r.f() < .5 else s[3])
        for _ in range(3 + var):  # tiny shrub dots
            x, y = r.i(16), r.i(16); put(img, x, y, s[1]); put(img, x + 1, y, s[1]); put(img, x, y + 1, s[0]); put(img, x + 1, y - 1, s[3])
        return img
    if cls == PATH:
        d = P['d']; img = [d[2]] * 256
        for _ in range(46): x, y = r.i(16), r.i(16); put(img, x, y, d[1] if r.f() < .55 else d[3])
        for _ in range(3 + var * 2):  # pebbles
            x, y = r.i(16), r.i(16); put(img, x, y, d[3]); put(img, x + 1, y, d[4]); put(img, x, y + 1, d[1]); put(img, x + 1, y + 1, d[1])
        return img
    if cls == SAND:
        n = P['n']; img = [n[2]] * 256
        for k in range(4):  # ripples
            y0 = k * 4 + r.i(2)
            for x in range(16):
                yy = y0 + (1 if (x + k * 3) % 8 < 4 else 0)
                if (x + k) % 6 != 0: put(img, x, yy, n[3]); put(img, x, yy + 1, n[1] if (x % 3 == 0) else n[2])
        for _ in range(10): put(img, r.i(16), r.i(16), n[1])
        return img
    if cls == SNOW:
        w = P['w']; img = [w[3]] * 256
        for _ in range(30): x, y = r.i(16), r.i(16); put(img, x, y, w[2])
        for _ in range(5 + var * 3): x, y = r.i(16), r.i(16); put(img, x, y, w[1]); put(img, x + 1, y, w[2])
        return img
    if cls in (WATER, SHALLOW):
        b = P['b'] if cls == WATER else P['h']
        img = [b[1]] * 256
        rr = R(seed * 7 + cls * 3 + 5)
        for _ in range(26): put(img, rr.i(16), rr.i(16), b[0] if cls == WATER else b[2])
        crests = [(rr.i(16), rr.i(16), rr.i(NFR), 2 + rr.i(3)) for _ in range(7)]
        for (x, y, ph, ln) in crests:
            age = (fr - ph) % NFR
            if age == 0:
                for k in range(ln): put(img, x + k, y, b[3] if cls == SHALLOW else b[2])
                put(img, x + 1, y - 1, b[3])
            elif age == 1:
                for k in range(ln + 1): put(img, x + k, y, b[2])
            elif age == 2:
                put(img, x, y, b[2]); put(img, x + ln, y, b[2])
        return img
    raise Exception(cls)

def dark(P, cls):
    return {GRASS: P['g'][0], SAGE: P['s'][0], PATH: P['d'][0], SAND: P['n'][0], SNOW: P['w'][0], WATER: P['b'][0], SHALLOW: P['h'][0], CLIFF: P['c'][0]}[cls]
def shade(P, cls):
    return {GRASS: P['g'][1], SAGE: P['s'][1], PATH: P['d'][1], SAND: P['n'][1], SNOW: P['w'][1], WATER: P['b'][0], SHALLOW: P['h'][0], CLIFF: P['c'][1]}[cls]
def light(P, cls):
    return {GRASS: P['g'][3], SAGE: P['s'][3], PATH: P['d'][3], SAND: P['n'][3], SNOW: P['w'][3], WATER: P['b'][2], SHALLOW: P['h'][3], CLIFF: P['c'][3]}[cls]

# ---------------- fringe: X spilling over S ----------------
DIRS = {'W': (-1, 0), 'E': (1, 0), 'N': (0, -1), 'S': (0, 1), 'NW': (-1, -1), 'NE': (1, -1), 'SW': (-1, 1), 'SE': (1, 1)}
def qdirs(q):
    hx_ = 'W' if q & 1 == 0 else 'E'; vy = 'N' if q < 2 else 'S'
    return hx_, vy, vy + hx_
def depth_fn(X, S, side, t):
    k = {'W': 1, 'E': 1, 'N': 2, 'S': 2}[side]
    u = HSH(X, S, k, t)
    if X == GRASS: return 3 + (1 if u > .55 else 0) + (1 if u > .85 else 0)
    if X == SAGE: return 3 + (1 if u > .6 else 0)
    if X == SNOW: return 3 + (1 if (t // 3) % 2 else 0)
    if X == SHALLOW: return 3 + (1 if (t // 4) % 2 else 0)
    if X in (WATER,): return 3
    return 2 + (1 if u > .7 else 0)
def mask_cell(X, S, flags):
    m = [[False] * 16 for _ in range(16)]
    for y in range(16):
        for x in range(16):
            v = False
            if flags.get('W') and x < depth_fn(X, S, 'W', y): v = True
            if flags.get('E') and 15 - x < depth_fn(X, S, 'E', y): v = True
            if flags.get('N') and y < depth_fn(X, S, 'N', x): v = True
            if flags.get('S') and 15 - y < depth_fn(X, S, 'S', x): v = True
            for c in ('NW', 'NE', 'SW', 'SE'):
                if flags.get(c):
                    cx = 0 if 'W' in c else 15; cy = 0 if 'N' in c else 15
                    r = 3.6 if X != GRASS else 3.9
                    if (x - cx) ** 2 + (y - cy) ** 2 < r * r: v = True
            m[y][x] = v
    return m
def fringe_cell(P, X, S, flags, fr, var=0, seed=0):
    """returns 16x16 RGB cell: S texture with X spilling in from flagged sides"""
    base = tex(P, S, var, fr, seed); xt = tex(P, X, 0, fr, seed) if X != CLIFF else None
    m = mask_cell(X, S, flags) if X != CLIFF else [[False] * 16 for _ in range(16)]
    def inside(x, y):
        if 0 <= x < 16 and 0 <= y < 16: return m[y][x]
        d = ('W' if x < 0 else 'E' if x > 15 else '') ; dv = ('N' if y < 0 else 'S' if y > 15 else '')
        if d and dv: return bool(flags.get(dv + d)) or bool(flags.get(d)) or bool(flags.get(dv))
        return bool(flags.get(d or dv))
    out = list(base)
    land_over_water = X not in (WATER, SHALLOW) and S in (WATER, SHALLOW)
    for y in range(16):
        for x in range(16):
            i = y * 16 + x
            if X == CLIFF:
                if flags.get('N') and y < 3 and (y < 2 or (x + y) % 2 == 0): out[i] = dark(P, S) if S not in (WATER, SHALLOW) else P['b'][0]
                continue
            if m[y][x]:
                out[i] = xt[i]
                below = not inside(x, y + 1); right = not inside(x + 1, y); above = not inside(x, y - 1); left = not inside(x - 1, y)
                if below or right: out[i] = dark(P, X) if X != SHALLOW else P['h'][3]
                elif above or left: out[i] = light(P, X)
            else:
                adj = inside(x, y - 1) or inside(x - 1, y) or inside(x + 1, y) or inside(x, y + 1)
                if adj:
                    if land_over_water:
                        out[i] = P['foam'] if HSH(x, y, fr // 2 + (x * 3)) > 0.18 else base[i]
                    elif X == SHALLOW:
                        out[i] = P['b'][2]
                    else:
                        if inside(x, y - 1) or inside(x - 1, y): out[i] = shade(P, S) if S != X else base[i]
    return out

# ---------------- cliffs ----------------
def cliff_cell(P, style, flags, seed=0, topcls=None):
    c = P['c']; img = [None] * 256
    face = not flags.get('S')
    r = R(seed + 99)
    top = tex(P, topcls, 1, 0, seed + 3)
    tl = light(P, topcls)
    for y in range(16):
        for x in range(16):
            i = y * 16 + x; v = top[i]
            if face and y >= 4:
                if y == 4: v = c[4]
                elif y == 5: v = c[0]
                elif y == 15: v = c[0]
                else:
                    if style == 'basalt':
                        col = x % 4
                        v = c[0] if col == 0 else c[3] if col == 1 else c[2] if col == 2 else c[1]
                        if (y + x // 4 * 3) % 7 == 0 and col != 0: v = c[1]
                    else:
                        blk = ((y - 6) // 4 + (x // 5)) % 2
                        v = c[2] if blk else c[1]
                        if (y - 6) % 4 == 3: v = c[0]
                        elif (x + ((y - 6) // 4) * 2) % 5 == 0: v = c[0]
                        elif (y - 6) % 4 == 0: v = c[3]
                    if y == 14: v = c[1] if v != c[0] else v
                if not flags.get('W') and x == 0: v = c[0]
                if not flags.get('E') and x == 15: v = c[0]
            else:
                if not flags.get('N') and y == 0: v = c[0]
                elif not flags.get('N') and y == 1: v = c[3]
                elif not flags.get('N') and y == 2: v = c[2]
                elif not flags.get('N') and y == 3: v = tl
                if not flags.get('W') and x == 0: v = c[0]
                elif not flags.get('W') and x == 1 and y > 0: v = c[3]
                elif not flags.get('W') and x == 2 and y > 0: v = c[2]
                if not flags.get('E') and x == 15: v = c[0]
                elif not flags.get('E') and x == 14: v = c[1]
                elif not flags.get('E') and x == 13: v = c[2]
                if flags.get('N') and flags.get('W') and not flags.get('NW') and x + y < 2: v = c[0]
                if flags.get('N') and flags.get('E') and not flags.get('NE') and (15 - x) + y < 2: v = c[0]
                if face and y == 3: v = c[3] if v not in (c[0],) else v
                if face and y == 2 and v not in (c[0],): v = c[2]
            img[i] = v
    return img

# ---------------- decor art (16 wide, transparent) ----------------
def canvas(w, h): return [[None] * w for _ in range(h)]
def outline_cv(cv, col):
    h, w = len(cv), len(cv[0]); res = [row[:] for row in cv]
    for y in range(h):
        for x in range(w):
            if cv[y][x] is None:
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    xx, yy = x + dx, y + dy
                    if 0 <= xx < w and 0 <= yy < h and cv[yy][xx] is not None and cv[yy][xx] != 'S': res[y][x] = col; break
    return res
def shadow_ellipse(cv, cx, cy, rx, ry, col):
    for y in range(len(cv)):
        for x in range(16):
            if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 < 1 and (x + y) % 2 == 0 and cv[y][x] is None: cv[y][x] = col
def tree_pine(P, tall=False, seed=0):
    p = P['p']; cv = canvas(16, 32); r = R(seed + 5)
    shadow_ellipse(cv, 8, 29.5, 7, 2.6, P['shadow'])
    for y in range(26, 31):
        for x in (7, 8): cv[y][x] = P['trunk'][1] if x == 7 else P['trunk'][0]
    tiers = [(2, 10, 7), (7, 17, 11), (12, 24, 14)] if not tall else [(0, 8, 6), (4, 13, 9), (9, 19, 12), (14, 26, 14)]
    for (y0, y1, wmax) in tiers:
        for y in range(y0, y1):
            t = (y - y0 + 1) / (y1 - y0); w = max(2, round(wmax * t))
            x0 = 8 - w // 2 - (w % 2)
            for x in range(x0, x0 + w + (w % 2)):
                if 0 <= x < 16:
                    rel = (x - x0) / max(1, w)
                    col = p[3] if rel < .3 else p[2] if rel < .62 else p[1]
                    if y == y1 - 1: col = p[1] if rel < .5 else p[0]
                    if r.f() < .08: col = p[4] if rel < .4 else p[1]
                    cv[y][x] = col
    cv = outline_cv(cv, p[0])
    return cv
def tree_round(P, seed=0):
    q = P['q']; cv = canvas(16, 32); r = R(seed + 7)
    shadow_ellipse(cv, 8, 29.5, 7, 2.6, P['shadow'])
    for y in range(22, 31):
        for x in (7, 8): cv[y][x] = P['trunk'][2] if x == 7 else P['trunk'][1]
    cv[27][6] = P['trunk'][1]; cv[28][9] = P['trunk'][0]
    lobes = [(8, 15, 6.6), (4.8, 17.5, 4.2), (11.2, 17.5, 4.2), (8, 10, 4.8)]
    for y in range(32):
        for x in range(16):
            for (cx, cy, rr) in lobes:
                d = math.hypot(x + .5 - cx, y + .5 - cy)
                if d < rr:
                    lx, ly = (x + .5 - 6) / 8, (y + .5 - 10) / 8
                    l = -lx * .7 - ly * .7 + (r.f() - .5) * .35
                    cv[y][x] = q[3] if l > .55 else q[2] if l > -.1 else q[1]
                    if y > 19 and l < .2: cv[y][x] = q[0] if (x + y) % 2 else q[1]
                    break
    cv = outline_cv(cv, P['shadow'] if False else q[0])
    return cv
def rock(P, var, seed=0):
    k = P['rk']; cv = canvas(16, 16); r = R(seed + var * 11 + 3)
    shadow_ellipse(cv, 8, 13.5, 7.5, 2.4, P['shadow'])
    shape = [(8, 9.5, 6.2, 4.6)] if var == 0 else [(6, 10, 4.6, 3.8), (11, 11, 3.4, 3)]
    for y in range(16):
        for x in range(16):
            for (cx, cy, rx, ry) in shape:
                if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 < 1:
                    l = -(x + .5 - cx) / rx * .6 - (y + .5 - cy) / ry * .9
                    cv[y][x] = k[3] if l > .6 else k[2] if l > -.2 else k[1]
                    if r.f() < .06: cv[y][x] = k[1]
                    break
    return outline_cv(cv, k[0])
def tall_grass(P, fr, front=False, seed=0):
    t = P['tall']; cv = canvas(16, 16); r = R(seed + (101 if front else 77))
    sway = [0, 1, 0, -1][fr]
    blades = []
    for i in range(9 if not front else 7):
        bx = i * 16 / (9 if not front else 7) + r.f() * 1.5; bh = (9 + r.f() * 6) if not front else (4 + r.f() * 3)
        blades.append((bx, bh, r.f()))
    for (bx, bh, u) in blades:
        for k in range(int(bh)):
            y = 15 - k
            off = sway * (k / bh) ** 1.5 * (1.6 if u > .5 else 1.0)
            x = int(round(bx + off + (0.6 if k > bh * .6 and u > .5 else 0)))
            if 0 <= x < 16:
                col = t[3] if k > bh - 3 else t[2] if k > bh * .4 else t[1]
                if front: col = t[2] if k > bh - 2 else t[1]
                cv[y][x] = col
                if k < 3 and x + 1 < 16 and cv[y][x + 1] is None: cv[y][x + 1] = t[0]
    return cv
def flowers(P, var, seed=0):
    f = P['fl']; g = P['tall']; cv = canvas(16, 16); r = R(seed + var * 5 + 13)
    pts = [(r.i(12) + 2, r.i(10) + 4) for _ in range(5 + var)]
    for i, (x, y) in enumerate(pts):
        col = f[(i + var) % 4]
        cv[y + 1][x] = g[1]; cv[min(15, y + 2)][x] = g[0]
        cv[y][x] = col; cv[y - 1][x] = col if r.f() < .7 else None
        if x + 1 < 16: cv[y][x + 1] = col
        if x - 1 >= 0 and r.f() < .5: cv[y][x - 1] = col
        cv[y][x] = f[1] if col != f[1] else f[0]
    return cv
def burrow(P, seed=0):
    d = P['d']; cv = canvas(16, 16)
    for y in range(16):
        for x in range(16):
            e = ((x + .5 - 8) / 6.5) ** 2 + ((y + .5 - 10) / 4) ** 2
            if e < 1: cv[y][x] = d[1] if e > .55 else ('#' if False else None)
            if e < .55:
                ee = ((x + .5 - 8) / 3.6) ** 2 + ((y + .5 - 10.5) / 2.3) ** 2
                cv[y][x] = (P['c'][0] if ee < 1 else d[0])
            if e < 1 and e >= .55 and y < 9: cv[y][x] = d[3]
    return outline_cv(cv, d[0])
def bridge(P, vertical):
    k = P['plank']; cv = canvas(16, 16)
    for y in range(16):
        for x in range(16):
            u, v = (x, y) if not vertical else (y, x)
            if 2 <= v <= 13:
                c = k[2] if u % 4 != 3 else k[0]
                if v in (2, 13): c = k[0]
                elif v in (3,): c = k[3]
                elif v == 12: c = k[1]
                cv[y][x] = c
    return cv
def sage_bush(P, var, seed=0):
    s = P['s']; cv = canvas(16, 16); r = R(seed + var * 3 + 41)
    shadow_ellipse(cv, 8, 13, 6, 2, P['shadow'])
    blobs = [(8, 10, 4.5, 3.4), (5.5, 11, 2.8, 2.3), (10.8, 11, 2.8, 2.3)] if var == 0 else [(6, 11, 3.4, 2.6), (10, 10, 3, 2.6)]
    for y in range(16):
        for x in range(16):
            for (cx, cy, rx, ry) in blobs:
                if ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 < 1:
                    l = -(y + .5 - cy) / ry + (r.f() - .5)
                    cv[y][x] = s[4] if l > .7 else s[3] if l > 0 else s[1]
                    break
    return outline_cv(cv, s[0])
def pebbles(P, seed=0):
    k = P['rk']; cv = canvas(16, 16); r = R(seed + 61)
    for _ in range(3):
        x, y = 2 + r.i(11), 4 + r.i(9)
        cv[y][x] = k[3]; cv[y][x + 1] = k[2]; cv[y + 1][x] = k[1]; cv[y + 1][x + 1] = k[0]
    return cv
def tuft(P, seed=0):
    t = P['g']; cv = canvas(16, 16); r = R(seed + 71)
    for _ in range(2):
        x, y = 3 + r.i(9), 6 + r.i(7)
        for k in range(-2, 3):
            hgt = 3 - abs(k)
            for j in range(hgt + 1): cv[y - j][x + k] = t[3] if j == hgt else t[1]
        cv[y + 1][x - 1] = t[0]; cv[y + 1][x] = t[0]; cv[y + 1][x + 1] = t[0]
    return cv

# ---------------- tile pool ----------------
class Pool:
    def __init__(s): s.tiles = []; s.key = {}; s.anim = []; s.akey = {}
    def add(s, frames):
        # frames: list (len 1 or NFR) of 64-pixel lists (rgb tuples or None)
        if len(frames) > 1 and all(f == frames[0] for f in frames): frames = frames[:1]
        if all(p is None for p in frames[0]) and len(frames) == 1: return ('T', 0)
        k = tuple(tuple(f) for f in frames)
        if len(frames) == 1:
            if k not in s.key: s.key[k] = len(s.tiles); s.tiles.append(frames[0])
            return ('S', s.key[k])
        if k not in s.akey: s.akey[k] = len(s.anim); s.anim.append(frames)
        return ('A', s.akey[k])
def crop(cell, q, w=16):
    ox, oy = 8 * (q & 1), 8 * (q >> 1)
    return [cell[(oy + y) * w + ox + x] for y in range(8) for x in range(8)]
def cv_flat(cv, y0):
    return [cv[y0 + y][x] for y in range(16) for x in range(16)]

def build_region(rid, seed):
    P = pal_for(rid); C = REG[rid]; pool = Pool(); cls = C['classes']
    anim_cls = (WATER, SHALLOW)
    def cellframes(fn, animated):
        return [fn(f) for f in range(NFR)] if animated else [fn(0)]
    def add_cell(frames):  # frames: list of 256-lists -> 4 refs
        return [pool.add([crop(f, q) for f in frames]) for q in range(4)]
    glut = {}  # (S,X,q,shape) -> ref ; X==NONE -> shape=variant
    for S in cls:
        if S == CLIFF: continue
        an = S in anim_cls
        for v in range(2):
            refs = add_cell(cellframes(lambda f: tex(P, S, v, f, seed), an))
            for q in range(4): glut[(S, NONE, q, v)] = refs[q]; glut[(S, NONE, q, v + 2)] = refs[q]
        for X in cls:
            if X <= S: continue
            an2 = an or X in anim_cls
            for q in range(4):
                hd, vd, dd = qdirs(q)
                for shape, fl in enumerate([{hd: 1}, {vd: 1}, {dd: 1}, {hd: 1, vd: 1, dd: 1}]):
                    frames = cellframes(lambda f: fringe_cell(P, X, S, fl, f, 0, seed), an2)
                    glut[(S, X, q, shape)] = pool.add([crop(fr_, q) for fr_ in frames])
    clut = {}
    if CLIFF in cls:
        for q in range(4):
            hd, vd, dd = qdirs(q)
            for key in range(16):
                h, v, d, s = key & 1, (key >> 1) & 1, (key >> 2) & 1, (key >> 3) & 1
                fl = {'N': 1, 'S': 1, 'E': 1, 'W': 1, 'NE': 1, 'NW': 1, 'SE': 1, 'SW': 1}
                fl[hd] = h; fl[vd] = v; fl[dd] = d
                if q < 2: fl['S'] = s
                cell = cliff_cell(P, C['cliff'], fl, seed, C['top'])
                clut[(q, key)] = pool.add([crop(cell, q)])
    # decor
    D = {}
    def add_tall(cv32):  # 16x32 canvas -> (bottom refs, top refs)
        bot = [pool.add([crop(cv_flat(cv32, 16), q)]) for q in range(4)]
        top = [pool.add([crop(cv_flat(cv32, 0), q)]) for q in range(4)]
        return bot, top
    trees = []
    for i, kind in enumerate(C['trees']):
        cv = tree_pine(P, False, seed + i) if kind == 'pine' else tree_pine(P, True, seed + i) if kind == 'tallpine' else tree_round(P, seed + i)
        trees.append(add_tall(cv))
    D['trees'] = trees
    D['rock'] = [[pool.add([crop(cv_flat(rock(P, v, seed), 0), q)]) for q in range(4)] for v in range(2)]
    D['tallb'] = [pool.add([crop(cv_flat(tall_grass(P, f, False, seed), 0), q) for f in range(NFR)]) for q in range(4)]
    D['tallf'] = [pool.add([crop(cv_flat(tall_grass(P, f, True, seed), 0), q) for f in range(NFR)]) for q in range(4)]
    D['flower'] = [[pool.add([crop(cv_flat(flowers(P, v, seed), 0), q)]) for q in range(4)] for v in range(2)]
    D['burrow'] = [pool.add([crop(cv_flat(burrow(P, seed), 0), q)]) for q in range(4)]
    D['bridge'] = [[pool.add([crop(cv_flat(bridge(P, vv), 0), q)]) for q in range(4)] for vv in (False, True)]
    D['bush'] = [[pool.add([crop(cv_flat(sage_bush(P, v, seed), 0), q)]) for q in range(4)] for v in range(2)]
    D['pebble'] = [pool.add([crop(cv_flat(pebbles(P, seed), 0), q)]) for q in range(4)]
    D['tuft'] = [pool.add([crop(cv_flat(tuft(P, seed), 0), q)]) for q in range(4)]
    return P, pool, glut, clut, D

def pack(pool, max_banks=15):
    items = [('S', i, [t]) for i, t in enumerate(pool.tiles)] + [('A', i, f) for i, f in enumerate(pool.anim)]
    sets = [set(p for fr in frs for p in fr if p is not None) for (_, _, frs) in items]
    best_res = None
    for trial in range(40):
        rr = R(trial + 1)
        order = sorted(range(len(items)), key=lambda i: (-len(sets[i]), rr.f() if trial else 0))
        res = pack_order(items, sets, order)
        if best_res is None or len(res[1]) < len(best_res[1]): best_res = res
        if len(best_res[1]) <= 11: break
    items, banks, assign = best_res
    if len(banks) > max_banks: raise Exception('banks %d' % len(banks))
    return items, banks, assign
def pack_order(items, sets, order):
    banks = []; assign = [None] * len(items)
    for i in order:
        cs = sets[i]; best = None
        for bi, b in enumerate(banks):
            u = len(set(b) | cs)
            if u <= 15 and (best is None or u < best[1]): best = (bi, u)
        if best is None: banks.append(list(cs)); best = (len(banks) - 1, 0)
        else:
            for c in cs:
                if c not in banks[best[0]]: banks[best[0]].append(c)
        assign[i] = best[0]
    return items, banks, assign
def words(px, pal):
    w = []
    for r in range(8):
        v = 0
        for c in range(8):
            p = px[r * 8 + c]
            v |= ((pal.index(p) + 1) if p is not None else 0) << (c * 4)
        w.append(v)
    return w
def rgb15(c): return (c[0] >> 3) | ((c[1] >> 3) << 5) | ((c[2] >> 3) << 10)

ORDER = ['foothills', 'payette', 'snake', 'sawtooth', 'hells']
SEEDS = [11, 23, 37, 41, 59]
cout = ['#include "wgfx.h"']; hout = ['#pragma once', '#define WG_NFR %d' % NFR,
    'typedef struct { const unsigned int *tiles; unsigned short nstatic, nanim; const unsigned int *anim; const unsigned short *pal;',
    '  const unsigned short *glut; const unsigned short *clut; const unsigned short *decor; unsigned char ntrees; } WGfx;',
    'extern const WGfx WG[5];',
    'enum { DC_TREE0B, DC_TREE0T = 4, DC_TREE1B = 8, DC_TREE1T = 12, DC_TREE2B = 16, DC_TREE2T = 20, DC_ROCK0 = 24, DC_ROCK1 = 28, DC_TALLB = 32, DC_TALLF = 36,',
    '  DC_FLOWER0 = 40, DC_FLOWER1 = 44, DC_BURROW = 48, DC_BRIDGEH = 52, DC_BRIDGEV = 56, DC_BUSH0 = 60, DC_BUSH1 = 64, DC_PEBBLE = 68, DC_TUFT = 72, DC_N = 76 };']
preview = []
for ri, rid in enumerate(ORDER):
    P, pool, glut, clut, D = build_region(rid, SEEDS[ri])
    items, banks, assign = pack(pool)
    # layout: tile 0 = transparent, 1..nanim = animated slots, then static
    na = len(pool.anim); ns = len(pool.tiles)
    total = 1 + na + ns
    print(rid, 'static', ns, 'anim', na, 'total', total, 'banks', len(banks), file=sys.stderr)
    assert total <= 1024
    idx_of = {}; bank_of = {}
    for k, (kind, i, frs) in enumerate(items):
        bank_of[(kind, i)] = assign[k]
    def ent(ref):
        kind, i = ref
        if kind == 'T': return 0
        t = (1 + i) if kind == 'A' else (1 + na + i)
        return t | (bank_of[(kind, i)] << 12)
    stat_words = [0] * 8
    for i, t in enumerate(pool.tiles): stat_words += words(t, banks[bank_of[('S', i)]])
    anim_words = []
    for f in range(NFR):
        for i, frs in enumerate(pool.anim): anim_words += words(frs[f], banks[bank_of[('A', i)]])
    pal = []
    for b in range(15):
        bk = banks[b] if b < len(banks) else []
        pal += [0] + [rgb15(c) for c in bk] + [0] * (15 - len(bk))
    G = []
    for S in range(8):
        for X in range(9):
            for q in range(4):
                for sh in range(4):
                    ref = glut.get((S, X, q, sh))
                    if ref is None and X != NONE: ref = glut.get((S, NONE, q, 0))
                    G.append(ent(ref) if ref else 0)
    Cl = [ent(clut[(q, k)]) if (q, k) in clut else 0 for q in range(4) for k in range(16)]
    dec = []
    tr = D['trees'] + [D['trees'][0]] * (3 - len(D['trees']))
    for (bot, top) in tr[:3]: dec += [ent(r) for r in bot] + [ent(r) for r in top]
    for v in range(2): dec += [ent(r) for r in D['rock'][v]]
    dec += [ent(r) for r in D['tallb']] + [ent(r) for r in D['tallf']]
    for v in range(2): dec += [ent(r) for r in D['flower'][v]]
    dec += [ent(r) for r in D['burrow']]
    for v in range(2): dec += [ent(r) for r in D['bridge'][v]]
    for v in range(2): dec += [ent(r) for r in D['bush'][v]]
    dec += [ent(r) for r in D['pebble']] + [ent(r) for r in D['tuft']]
    assert len(dec) == 76
    def arr(t, name, vals, fmt='%d'):
        cout.append('static const %s %s[%d] = {%s};' % (t, name, len(vals), ','.join(fmt % v for v in vals)))
    arr('unsigned int', 'wg_%s_t' % rid, stat_words, '0x%x'); arr('unsigned int', 'wg_%s_a' % rid, anim_words or [0], '0x%x')
    arr('unsigned short', 'wg_%s_p' % rid, pal); arr('unsigned short', 'wg_%s_g' % rid, G); arr('unsigned short', 'wg_%s_c' % rid, Cl); arr('unsigned short', 'wg_%s_d' % rid, dec)
    preview.append((rid, P, glut, clut, D, pool))
    cout.append('#define WG_%d {wg_%s_t,%d,%d,wg_%s_a,wg_%s_p,wg_%s_g,wg_%s_c,wg_%s_d,%d}' % (ri, rid, ns + 1, na, rid, rid, rid, rid, rid, len(D['trees'])))
cout.append('const WGfx WG[5] = {WG_0,WG_1,WG_2,WG_3,WG_4};')
open(OUT + 'wgfx.c', 'w').write('\n'.join(cout) + '\n'); open(OUT + 'wgfx.h', 'w').write('\n'.join(hout) + '\n')
print('ok', file=sys.stderr)
