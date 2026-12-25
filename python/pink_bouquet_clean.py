#!/usr/bin/env python3
"""
PINK BOUQUET - ramo de lirios en 3D hecho de letras.

Instalar:   pip install numpy pillow
Ver:        python pink_bouquet_clean.py            (Esc para salir)
Exportar:   python pink_bouquet_clean.py --export   (crea pink_bouquet.mp4, requiere ffmpeg)

La ventana primero prepara los cuadros usando todos los nucleos y luego los
reproduce en bucle.

Opciones:   --size 1080x1920   --fps 30   --out archivo.mp4
            --frame 12.5       guarda un solo instante como PNG

Solo tienes que editar las cuatro lineas de abajo.
"""




# ------------------------- PERSONALIZA AQUI ---------------------------------
RECIPIENT_NAME = "my nath"                        # texto de la tarjeta colgante
OPENING_TEXT = "Real flowers die. I will die for you."  # linea tras alejarse la camara
CLOSING_TEXT = "Yours, forever."                  # linea que se escribe al final
ACCENT_THEME = "pink"                             # "pink", "red" o "white"
# ----------------------------------------------------------------------------

import argparse
import io
import math
import multiprocessing as mp
import os
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

PI = math.pi
CHARS = "abcdefghijklmnopqrstuvwxyz"
FLOWER_W, PAPER_W, RIBBON_W, LEAF_W = "liriolilypetalamorflor", "wrappaperfoldtissue", "silkribbonbowtied", "leafstemgreen"
THEMES = {
    "pink": dict(shadow=(.36, .01, .17), core=(1, .03, .38), mid=(1, .13, .48), outer=(1, .36, .62), rim=(1, .82, .90), aura=(.40, .02, .24)),
    "red": dict(shadow=(.28, 0, .02), core=(.95, .03, .10), mid=(1, .10, .17), outer=(1, .22, .27), rim=(1, .70, .68), aura=(.36, .01, .05)),
    "white": dict(shadow=(.30, .22, .25), core=(1, .80, .84), mid=(1, .90, .91), outer=(.98, .95, .95), rim=(1, 1, 1), aura=(.24, .15, .20)),
}
T = {k: np.array(v, float) for k, v in THEMES.get(ACCENT_THEME.lower(), THEMES["pink"]).items()}

# centro, tamano, inclinacion a camara, inclinacion lateral, giro, segundo en que florece
FLOWERS = [
    ((0, 4.55, 1.5), 1.95, .80, 0, .52, -9), ((-1.95, 5.85, -.2), 1.70, .62, .34, 1.1, 4.2),
    ((2.00, 5.75, -.2), 1.70, .62, -.36, 2.0, 5.1), ((-2.35, 3.85, 1.5), 1.58, .82, .42, 2.9, 6.0),
    ((2.40, 3.75, 1.5), 1.58, .82, -.44, 3.7, 6.9), ((.05, 6.75, -1.0), 1.65, .50, .04, 4.4, 7.8),
    ((.05, 2.85, 2.3), 1.55, .95, 0, 5.2, 8.7),
]
BUDS = [((-1.05, 7.15, -.7), 1.35, .15, .22, .02), ((1.25, 7.25, -.7), 1.45, .15, -.24, .05),
        ((-3.05, 5.15, 0), 1.25, .20, .62, .04), ((3.10, 5.05, 0), 1.20, .20, -.66, .02)]
TYPE_AT = 11.0
TYPED = TYPE_AT + len(CLOSING_TEXT) / 9
DURATION = max(15.0, TYPED + 2.3)


# ------------------------------ utilidades ----------------------------------
def lerp(a, b, t): return a + (b - a) * t
def clamp(x): return np.clip(x, 0.0, 1.0)
def ramp(t, a, b): return min(1.0, max(0.0, (t - a) / (b - a)))
def ease(x): return x * x * (3 - 2 * x)
def out(x): return 1 - (1 - x) ** 3
def mixc(a, b, t): return a + (b - a) * np.asarray(t)[..., None]
def rgb(*c): return np.array(c, float)


def rot_x(a): c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def rot_y(a): c, s = math.cos(a), math.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rot_z(a): c, s = math.cos(a), math.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def pack(a, b, col, word, k, order=0.0):
    """Une posicion inicial, final, color, letra y orden de aparicion."""
    n = b.reshape(-1, 3).shape[0]
    k = np.broadcast_to(k, b.shape[:-1]).reshape(-1).astype(int)
    letters = np.array([CHARS.index(c) for c in word])
    return (np.broadcast_to(a, b.shape).reshape(n, 3), b.reshape(n, 3), np.broadcast_to(col, b.shape).reshape(n, 3),
            letters[k % len(word)], np.broadcast_to(order, b.shape[:-1]).reshape(n))


def join(parts): return tuple(np.concatenate(x).astype(np.int32 if i == 3 else np.float32) for i, x in enumerate(zip(*parts)))


def mesh(nu, nv):
    j, i = np.mgrid[0:nv, 0:nu]
    return i / (nu - 1) * 2 - 1, j / (nv - 1), i, j


# ------------------------------ geometria -----------------------------------
def profile(length, p0, p1, r0, v):
    """Integra la direccion de un petalo desde su base; devuelve radio y altura."""
    a, k = math.radians(p0), math.radians(p1 - p0)
    if abs(k) < 1e-4:
        return r0 + length * v * math.sin(a), length * v * math.cos(a)
    return r0 + length * (math.cos(a) - np.cos(a + k * v)) / k, length * (np.sin(a + k * v) - math.sin(a)) / k


def put(th, r, y, x):
    c, s = math.cos(th), math.sin(th)
    return np.stack(np.broadcast_arrays(r * c - x * s, y, r * s + x * c), -1)


def lily(step=.040):
    R, parts = np.random.default_rng(11), []
    for q in range(6):
        inner, th = q % 2, q / 6 * 2 * PI + (R.random() - .5) * .14
        W, length = (.37 if inner else .27), lerp(1.24, 1.36, R.random())
        p1, ph, twist = 118 + R.random() * 26, R.random() * 6.28, (R.random() - .5) * .16

        def width(v): return W * np.sin(PI * np.minimum(1, .05 + .95 * v ** .88)).clip(0) ** .72

        def surf(u, v):
            w, (r, y), phi = width(v), profile(length, 22, p1, .05, v), np.radians(lerp(22, p1, v))
            k = .30 * u * u * w + .035 * u * u * np.sin(v * 17 + ph + u) * np.sin(PI * v) - (0 if inner else .025)
            return put(th, r - np.cos(phi) * k, y + np.sin(phi) * k, u * w + twist * v * v)

        nu, nv = round(2 * W / step) | 1, round(length / (step * .9))
        u, v, i, j = mesh(nu, nv)
        A = surf(u, np.minimum(1, v + .02)) - surf(u, np.maximum(0, v - .02))
        B = surf(u + .02, np.minimum(.97, v)) - surf(u - .02, np.minimum(.97, v))
        N = np.cross(A, B)
        lam = abs(N @ rgb(-.25, .75, .6)) / (np.linalg.norm(N, axis=-1) + 1e-9)
        col = mixc(mixc(T["core"], T["mid"], v), T["outer"], abs(u) ** 1.8 * .55)
        col = mixc(col, T["rim"], abs(u) ** 5 * .8 + .25 * v ** 6)
        col = mixc(rgb(.50, .62, .20), col, clamp(v * 6 - .15))
        sh = lerp(.30, 1.05, lam) * lerp(.35, 1, clamp(v * 2.6))
        sh = np.where(abs(u) < 1 / nu, sh * .62, sh)
        spots = (v > .13) & (v < .58) & (abs(u) < .75) & (R.random(u.shape) < .13)
        col, sh = np.where(spots[..., None], T["shadow"], col), np.where(spots, 1, sh)
        cr, cy = profile(length * .92, 13, -13, .03, v)
        bud = put(th, cr * (1 - .25 * u * u), cy, u * width(v) * .42)
        parts.append(pack(bud, surf(u, v), col * clamp(sh)[..., None], FLOWER_W, i + j * 3 + q * 5))

    def rod(th, length, p0, p1, thick, n, c0, c1):
        u, v, i, j = mesh(5, n)
        (r, y), (cr, cy), a = profile(length, p0, p1, .03, v), profile(length * .7, 3, 3, .01, v), u * PI
        k = thick(v)
        parts.append(pack(put(th, cr, cy, 0), put(th, r + k * np.cos(a), y, k * np.sin(a)), mixc(c0, c1, v), FLOWER_W, i + j))

    for q in range(6):
        th, length, p1 = (q + .5) / 6 * 2 * PI + (R.random() - .5) * .2, lerp(.80, .92, R.random()), 44 + R.random() * 14
        rod(th, length, 8, p1, lambda v: .012, 26, rgb(.45, .60, .30), rgb(.95, .85, .80))
        (tr, ty), (cr, cy) = profile(length, 8, p1, .03, 1), profile(length * .7, 3, 3, .01, 1)
        u, v, i, j = mesh(7, 9)
        a, k = u * PI, .036 * np.sin(PI * lerp(.12, .88, v))
        b = lerp(.6, 1.1, .5 + .5 * np.cos(a))[..., None]
        parts.append(pack(put(th, cr, cy, 0), put(th, tr + k * np.cos(a), ty + k * np.sin(a) + .03, (v - .5) * .24), b * rgb(.92, .36, .08), FLOWER_W, i + j))
    rod(1.2, 1.06, 4, 20, lambda v: .017 + .036 * v ** 14, 32, rgb(.50, .68, .32), rgb(.80, .92, .62))
    return join(parts)


def loose_petal():
    u, v, i, j = mesh(8, 9)
    p = np.stack([u * np.sin(PI * (.12 + .80 * v)) * .5, (v - .5) * 1.1, .32 * (u * u * .6 + (v - .5) ** 2 * 1.6)], -1)
    return join([pack(p, p, mixc(T["core"], T["outer"], v * .7) * lerp(.55, .95, v)[..., None], FLOWER_W, i + j * 5)])


def paper_radius(y):
    return np.where(y < 0, .62 - .10 * y, .62 + 2.75 * clamp(y / 5.2) ** .78 - .25 * clamp((y - 4.2) / 2.6) ** 2)


def paper():
    R, parts = np.random.default_rng(21), []
    for i in range(150):
        th = i / 150 * 2 * PI
        back, pleat, rib = .5 - .5 * math.sin(th), .5 + .5 * math.cos(th * 25), math.cos(th * 25)
        top = lerp(3.1, 6.5, back ** .75) + .16 * math.sin(th * 9)
        n = round(top / .115)
        v = np.arange(n) / n
        keep = R.random(n) <= lerp(1, .50, v ** .8) * lerp(.72, 1, pleat)
        down = np.arange(1, 30)[R.random(29) > .12]
        for y, rk, b, spread, order, k in (
            ((v * top)[keep], (1 + .035 * rib * v)[keep], (lerp(.34, 1.25, pleat * .6 + .4 * v ** 3) * lerp(1, .5, back))[keep], 2.4, (v * .8)[keep], i + np.arange(n)[keep]),
            (-down * .105, 1 + .03 * rib, np.full(len(down), lerp(.20, .80, pleat) * lerp(1, .6, back)), 1.6, down / 60, i * 3 + down),
        ):
            r = paper_radius(y) * rk
            p = np.stack([r * math.cos(th), y, r * math.sin(th) * .82], -1)
            col = (b * lerp(.8, 1.1, R.random(len(y))))[:, None] * rgb(1, .90, .92)
            parts.append(pack(p + (R.random(p.shape) - .5) * spread, p, col, PAPER_W, k, order + R.random(len(y)) * .2))
    return join(parts)


def greens():
    R, parts = np.random.default_rng(5), []

    def tube(path, radius, n):
        u, v, i, j = mesh(7, n)
        a = u * PI
        x, y, z = path(v)
        p = np.stack([x + radius * np.cos(a), y, z + radius * np.sin(a)], -1)
        parts.append(pack(p * .2, p, lerp(.35, .95, .5 + .5 * np.sin(a + .5))[..., None] * rgb(.04, .27, .15), LEAF_W, i + j * 2, v * .7))

    for (x, y, z), *_ in FLOWERS:
        tube(lambda v: (x * v * (.6 + .4 * v), y * v - .1, z * v), .07, 44)
    for s in range(20):
        k = (s // 2) / 9
        th, top = PI / 2 + (1 if s % 2 else -1) * lerp(.35, 2.95, k), lerp(3.3, 6.6, k ** .8) + (R.random() - .5) * .3

        def path(v):
            r = paper_radius(v * top) * lerp(.55, 1.05, v)
            return r * math.cos(th), v * top, r * math.sin(th) * .8

        tube(path, .035, 40)
        for q in range(7):
            v0 = lerp(.58, 1.03, q / 6)
            c = np.array(path(v0), float) + rgb((1 if q % 2 else -1) * .20 * abs(math.sin(th)), 0, 0) + (R.random(3) - .5) * rgb(.12, .16, .2)
            u, v, i, j = mesh(8, 8)
            w = v * 2 - 1
            x0, y0 = u * np.sqrt(1 - w * w / 2), w * np.sqrt(1 - u * u / 2)
            M = rot_y((R.random() - .5) * 1.5 + c[0] * .15) @ rot_x((R.random() - .5) * 1.3)
            p = c + lerp(.21, .29, R.random()) * np.stack([x0, y0, .22 * (x0 ** 2 + y0 ** 2)], -1) @ M.T
            e = (.40 + .6 * np.sqrt(clamp(x0 ** 2 + y0 ** 2))) * lerp(.7, 1.15, R.random()) * np.where(abs(x0) < .12, 1.25, 1)
            parts.append(pack(c * .92, p, e[..., None] * rgb(.05, .31, .19), LEAF_W, i + j * 3, min(1, .35 + .6 * v0 * R.random())))
    return join(parts)


def ribbon():
    parts, Z = [], .82
    start = rgb(0, 0, Z)

    def add(u, v, i, j, p, g, order):
        b = g * np.where(abs(u) > .8, 1.05, .74 + .14 * np.sin(v * 9 + u * 2))
        parts.append(pack(start, np.stack(np.broadcast_arrays(*p), -1), b[..., None] * rgb(1, .95, .94), RIBBON_W, i * 3 + j, order))

    def curve(v):
        a = 2 * PI * v
        return 2.05 * (1 - np.cos(a)) / 2, .74 * np.sin(a) * np.sin(a / 2).clip(0) ** .9

    for s in (-1, 1):
        u, v, i, j = mesh(9, 92)
        vv, bulge = lerp(.015, .985, v), np.sin(PI * v)
        (cx, cy), (ax, ay), (bx, by) = curve(vv), curve(vv - .01), curve(vv + .01)
        l, w, rot = np.hypot(bx - ax, by - ay) + 1e-6, .22 * lerp(.5, 1, bulge) * u, .17 if s < 0 else -.15
        x, y = cx - (by - ay) / l * w * .8, cy + (bx - ax) / l * w * .8
        z = Z + .22 * bulge + np.where(v < .5, 1, -1) * .14 * bulge + w * .7
        add(u, v, i, j, (s * (x * math.cos(rot) - y * math.sin(rot)), x * math.sin(rot) + y * math.cos(rot), z), lerp(.72, 1, abs(np.cos(PI * v))), v * .8)
        u, v, i, j = mesh(9, 78)
        x = s * (.10 + 1.18 * v ** .85) * (.92 if s > 0 else 1.05) + u * lerp(.13, .24, np.minimum(1, v * 3))
        add(u, v, i, j, (x, -v * (3.75 if s > 0 else 3.5) - .04 * u * s, Z + .12 * np.sin(PI * v * 1.6) + .05), lerp(1, .78, v), .25 + v * .75)
    u, v, i, j = mesh(13, 9)
    a, b = u * 1.5, (v - .5) * 2.4
    add(u, v, i, j, (.30 * np.sin(a), .25 * np.sin(b), Z + .12 + .26 * np.cos(a) * np.cos(b)), 1, .2)
    return join(parts)


# ------------------------------ render --------------------------------------
def mono_font(size):
    for f in ("Menlo.ttc", "/System/Library/Fonts/Menlo.ttc", "consola.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


HEART = ("0110110", "1111111", "1111111", "0111110", "0011100", "0001000")
FOCAL = 1 / math.tan(.26)


class Scene:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.lily, self.petal, self.paper, self.greens, self.ribbon = lily(), loose_petal(), paper(), greens(), ribbon()
        self.max_px = max(8, min(48, round(h / 20)))
        self.atlas = {s: self.glyphs(s) for s in range(2, self.max_px + 1)}
        self.font = mono_font(max(11, round(h * .021)))
        R = np.random.default_rng(99)
        self.fall = [dict(x=(R.random() - .5) * 11, z=lerp(-5, 5.5, R.random()), v=lerp(.35, .8, R.random()), o=R.random() * 16,
                          s=lerp(.2, .36, R.random()), p=R.random() * 6.28, k=lerp(.5, 1.3, R.random()), soft=i % 3 == 0) for i in range(34)]
        self.yy, self.xx = np.mgrid[0:h, 0:w].astype(np.float32)

    @staticmethod
    def glyphs(s):
        big, font, cells = 48, mono_font(46), []
        for c in CHARS:
            im = Image.new("L", (big, big))
            ImageDraw.Draw(im).text((big / 2, big * .72), c, 255, font=font, anchor="ms", stroke_width=1)
            cells.append(np.asarray(im.resize((s, s), Image.Resampling.BOX), np.float32) / 255)
        return np.minimum(1, np.stack(cells) * 1.7)

    def camera(self, t):
        asp, z = self.w / self.h, ease(ramp(t, .7, 3.4))
        far, near = max(6.9, 4.8 / asp) * FOCAL, max(2.0, 2.05 / asp) * FOCAL
        self.D = near * (far / near) ** z
        self.C = rgb(0, lerp(4.15, 2.15, z), lerp(1.0, 0, z))
        self.V = rot_x(.20 + .16 * (1 - z)) @ rot_y(.09 * math.sin(t * .45) * z)

    def project(self, p):
        q = (p - self.C) @ self.V.T
        depth = self.D - q[..., 2]
        k = FOCAL / depth * self.h / 2
        return self.w / 2 + q[..., 0] * k, self.h / 2 - q[..., 1] * k, depth, k

    def points(self, g, t, M=None, at=0, scale=1.0, b=1.0, wide=.35, size=.1, gain=1.0):
        a, e, col, glyph, order = g
        k = clamp((b * (1 + wide) - order) / wide)
        k = 1 - (1 - k) ** 3
        ok = k > .08
        a, e, col, glyph, k = a[ok], e[ok], col[ok], glyph[ok], k[ok, None]
        w = (a + (e - a) * k) * scale
        w = (w if M is None else w @ M.T) + at
        h = np.maximum(w[:, 1], 0)
        w = w + np.stack([.012 * np.sin(t * 1.1 + w[:, 1] * 1.3) * h, 0 * h, .008 * np.sin(t * .9 + w[:, 0]) * h], -1)
        x, y, d, px = self.project(w)
        return x, y, d, size * px, col * gain * clamp(k * 4), glyph

    def splat(self, img, groups, backing=True):
        """Dibuja letras con z-buffer; cada letra lleva un fondo oscuro que tapa lo que queda detras."""
        x, y, d, s, col, g = (np.concatenate(c) for c in zip(*groups))
        s = np.clip(np.rint(s), 2, self.max_px).astype(int)
        idx, dep, who, ink = [], [], [], []
        for n in np.unique(s):
            m = np.flatnonzero(s == n)
            o = np.arange(n)
            X = np.floor(x[m] - n / 2 + .5).astype(int)[:, None, None] + o[None, None, :]
            Y = np.floor(y[m] - n / 2 + .5).astype(int)[:, None, None] + o[None, :, None]
            A = self.atlas[n][g[m]]
            ok = (X >= 0) & (X < self.w) & (Y >= 0) & (Y < self.h)
            if not backing:
                ok &= A > .25
            f = np.broadcast_to(m[:, None, None], A.shape)[ok]
            idx.append((Y * self.w + X)[ok]); dep.append(d[f].astype(np.float32)); who.append(f); ink.append(A[ok])
        idx, dep, who, ink = map(np.concatenate, (idx, dep, who, ink))
        if self.zbuf is None:
            self.zbuf = np.full(self.w * self.h, 1e9, np.float32)
        np.minimum.at(self.zbuf, idx, dep)
        win = self.zbuf[idx] == dep
        c, a = col[who[win]], ink[win][:, None]
        img[idx[win]] = c * c * .34 * (1 - a) + c * a if backing else img[idx[win]] * (1 - a) + c * a

    def frame(self, t):
        self.camera(t)
        w, h = self.w, self.h
        swell = ease(ramp(t, 10.2, 11.6)) * (1 - .55 * ease(ramp(t, 12.2, 14.2)))
        img, solid = np.zeros((w * h, 3), np.float32), []
        for i, (p, s, tilt, lean, spin, start) in enumerate(FLOWERS):
            b = out(ramp(t, start, start + 2)) if i else lerp(.35, 1, out(ramp(t, -.2, 1.8)))
            if b > 0:
                solid.append(self.points(self.lily, t, rot_z(lean) @ rot_x(tilt) @ rot_y(spin + (1 - b) * .7), rgb(p[0], p[1] - .45 * s, p[2]),
                                         s * lerp(.25, 1, b), b / 2, 1, .050 * s, 1 + .3 * swell))
        grow = out(ramp(t, 2.2, 3.8))
        if grow > 0:
            for p, s, tilt, lean, b in BUDS:
                solid.append(self.points(self.lily, t, rot_z(lean) @ rot_x(tilt), rgb(p[0], p[1] - .9 * s, p[2]), s * grow, .02 + b, 1, .042 * s, .8 + .2 * swell))
        if t > 1.0:
            solid.append(self.points(self.greens, t, b=ramp(t, 1.0, 2.9), size=.10, gain=1 + .15 * swell))
        if t > 2.6:
            solid.append(self.points(self.ribbon, t, b=ramp(t, 2.6, 4.3), wide=.3, size=.098, gain=.85 + .2 * swell))
        blobs = []
        for q in self.fall:
            at = rgb(q["x"] + .5 * math.sin(t * q["k"] + q["p"]), 9.5 - (t * q["v"] + q["o"]) % 16, q["z"])
            if q["soft"]:
                blobs.append((at, q["s"]))
            else:
                solid.append(self.points(self.petal, t, rot_y(t * q["k"] * .7 + q["p"]) @ rot_x(t * q["k"] + q["p"]), at, q["s"], size=.05, gain=.85))
        self.zbuf = None
        self.splat(img, solid)
        if t > 1.3:
            self.splat(img, [self.points(self.paper, t, b=ramp(t, 1.3, 3.3), wide=.4, size=.125, gain=1 + .3 * swell)], backing=False)
        img = img.reshape(h, w, 3)
        for at, s in blobs:
            x, y, _, k = self.project(at)
            r = max(2.0, s * k * .6)
            x0, x1, y0, y1 = int(max(0, x - r)), int(min(w, x + r + 1)), int(max(0, y - r)), int(min(h, y + r + 1))
            if x0 < x1 and y0 < y1:
                d2 = ((self.xx[y0:y1, x0:x1] - x) ** 2 + (self.yy[y0:y1, x0:x1] - y) ** 2) / r ** 2
                a = .6 * clamp(1 - d2)[..., None]
                img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - a) + T["mid"] * .6 * a
        # resplandor: dos desenfoques sumados, como en la version web
        small = Image.fromarray((clamp(img) * 255).astype(np.uint8)).resize((max(1, w // 3), max(1, h // 3)), Image.Resampling.BOX)
        glow = np.zeros_like(img)
        for radius, weight in ((.0035, .55), (.013, .85)):
            glow += np.asarray(small.filter(ImageFilter.GaussianBlur(h * radius / 3 * 1.6)).resize((w, h), Image.Resampling.BILINEAR), np.float32) / 255 * weight
        g = .36 + .42 * swell
        x, y, _, k = self.project(rgb(0, 4.6, 0))
        aura = np.exp(-((self.xx - x) ** 2 + (self.yy - y) ** 2) / (k * 5.5) ** 2 * 1.5)[..., None] * (.24 + .30 * g) * T["aura"].astype(np.float32)
        img = 1 - np.exp(-(img + glow * g + aura) * 1.75)
        img += (np.random.default_rng(int(t * 1000)).random((h, w, 1), np.float32) - .5) / 200
        im = Image.fromarray((clamp(img) * 255).astype(np.uint8))
        self.overlay(im, t)
        return im

    def overlay(self, im, t):
        w, h = self.w, self.h
        a = ease(ramp(t, 3.7, 4.5))
        if a > 0:
            (kx, ky, _, _), (x, y, _, k) = self.project(rgb(.12, -.15, 1.0)), self.project(rgb(1.62, -1.62, 1.1))
            S = 3  # supermuestreo para que la tarjeta girada salga nitida
            z, side = k / 85 * S, int(k * 5.2)
            card = Image.new("RGBA", (side * S, side * S))
            d, c = ImageDraw.Draw(card), side * S / 2
            box = lambda x0, y0, x1, y1: (c + x0 * z, c + y0 * z, c + x1 * z, c + y1 * z)
            d.rounded_rectangle(box(-13, -31, 165, 31), 9 * z, (13, 8, 11, 255), (246, 238, 241, 255), max(1, round(2.6 * z)))
            d.rounded_rectangle(box(-8, -26, 160, 26), 6 * z, None, (246, 238, 241, 255), max(1, round(z)))
            d.ellipse(box(-4.6, -4.6, 4.6, 4.6), (0, 0, 0, 255), (246, 238, 241, 255), max(1, round(1.6 * z)))
            size = 19
            while size > 5 and mono_font(max(1, round(size * z))).getlength(RECIPIENT_NAME) > 128 * z:
                size -= 1
            d.text((c + 84 * z, c), RECIPIENT_NAME, (246, 238, 241, 255), font=mono_font(max(1, round(size * z))), anchor="mm")
            swing = math.sin(t * 1.5) * 2.2 + (1 - out(ramp(t, 3.7, 6))) * 22 * math.sin(t * 5)
            card = card.rotate(-(25 + swing), Image.Resampling.BICUBIC).resize((side, side), Image.Resampling.LANCZOS)
            layer = Image.new("RGBA", im.size)
            mx, my = lerp(kx, x, .4), lerp(ky, y, .62)
            curve = [((1 - s) ** 2 * kx + 2 * s * (1 - s) * mx + s * s * x, (1 - s) ** 2 * ky + 2 * s * (1 - s) * my + s * s * y) for s in np.linspace(0, 1, 24)]
            ImageDraw.Draw(layer).line(curve, (241, 232, 236, 255), max(1, round(h / 900)), "curve")
            layer.paste(card, (round(x - side / 2), round(y - side / 2)), card)
            im.paste(layer, (0, 0), layer.getchannel("A").point(lambda v: int(v * a)))
        d = ImageDraw.Draw(im, "RGBA")
        o = ease(ramp(t, 3.2, 4)) * (1 - ease(ramp(t, 7.4, 8.4)))
        if o > 0:
            y = max(h * .03, self.project(rgb(0, 8.05, 0))[1])
            d.text((w / 2, y), OPENING_TEXT, (244, 233, 238, int(255 * o)), font=self.fit(OPENING_TEXT), anchor="mm")
        if t >= TYPE_AT - .4:
            font, y = self.fit(CLOSING_TEXT + "  "), min(h * .955, self.project(rgb(0, -4.3, .8))[1])
            shown = CLOSING_TEXT[:int(clamp((t - TYPE_AT) / max(.01, TYPED - TYPE_AT)) * len(CLOSING_TEXT) + 1e-6)]
            x, em = w / 2 - font.getlength(CLOSING_TEXT) / 2, font.size
            d.text((x, y), shown, (244, 233, 238, 255), font=font, anchor="lm")
            x += font.getlength(shown)
            if t < TYPED + .25:
                d.rectangle((x + 2, y - em * .55, x + 2 + max(1, h // 700), y + em * .55), (244, 233, 238, 255))
            elif (t - TYPED) % 1.1 < .7:
                p = max(1, round(em * .12))
                for r, row in enumerate(HEART):
                    for q, bit in enumerate(row):
                        if bit == "1":
                            X, Y = x + em * .35 + q * p, y + (r - 3) * p
                            d.rectangle((X, Y, X + p - 1, Y + p - 1), (255, 42, 85, 255))

    def fit(self, text):
        return self.font if self.font.getlength(text) < self.w * .92 else mono_font(max(8, int(self.font.size * self.w * .92 / self.font.getlength(text))))


# ------------------------------ programa ------------------------------------
_scene = None


def _init(w, h):
    global _scene
    _scene = Scene(w, h)


def _jpeg(t):
    buf = io.BytesIO()
    _scene.frame(t).save(buf, "JPEG", quality=92)
    return buf.getvalue()


def _raw(t): return _scene.frame(t).tobytes()


def export(w, h, fps, path):
    if not shutil.which("ffmpeg"):
        sys.exit("Para exportar necesitas ffmpeg instalado (https://ffmpeg.org).")
    n = round(DURATION * fps)
    ff = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
                           "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p", "-movflags", "+faststart", path], stdin=subprocess.PIPE)
    with mp.Pool(initializer=_init, initargs=(w, h)) as pool:
        for i, data in enumerate(pool.imap(_raw, [k / fps for k in range(n)])):
            ff.stdin.write(data)
            print(f"\rExportando {i + 1}/{n}", end="", flush=True)
    ff.stdin.close()
    if ff.wait():
        sys.exit("\nffmpeg fallo al crear el video.")
    print(f"\nListo: {os.path.abspath(path)}")


def show(w, h, fps):
    import time
    try:
        import tkinter as tk
    except ImportError:
        sys.exit("Tu Python no trae tkinter (en Mac: brew install python-tk; en Linux: apt install python3-tk). Tambien puedes usar --export.")
    from PIL import ImageTk
    root = tk.Tk()
    root.title("Pink Bouquet")
    root.configure(bg="black")
    root.bind("<Escape>", lambda e: root.destroy())
    label = tk.Label(root, bg="black", fg="#f4e9ee", font=("Courier", 14), text="Preparando el ramo...", bd=0)
    label.place(relwidth=1, relheight=1)
    root.geometry(f"{w}x{h}")
    n, frames, state = round(DURATION * fps), [], {}
    with mp.Pool(initializer=_init, initargs=(w, h)) as pool:
        results = [pool.apply_async(_jpeg, (k / fps,)) for k in range(n)]

        def tick():
            if len(frames) < n:
                while len(frames) < n and results[len(frames)].ready():
                    frames.append(results[len(frames)].get())
                label.configure(text=f"Preparando el ramo... {100 * len(frames) // n}%")
                root.after(100, tick)
                return
            start = state.setdefault("start", time.perf_counter())
            state["photo"] = ImageTk.PhotoImage(Image.open(io.BytesIO(frames[int((time.perf_counter() - start) * fps) % n])))
            label.configure(image=state["photo"])
            root.after(max(1, 1000 // fps - 8), tick)

        tick()
        root.mainloop()


def main():
    ap = argparse.ArgumentParser(description="Ramo de lirios en 3D hecho de letras")
    ap.add_argument("--export", action="store_true", help="guardar como video MP4 (requiere ffmpeg)")
    ap.add_argument("--frame", type=float, help="guardar un solo instante (en segundos) como PNG")
    ap.add_argument("--size", help="ANCHOxALTO; por defecto 450x800 en ventana y 1080x1920 al exportar")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--out", help="archivo de salida")
    a = ap.parse_args()
    try:
        w, h = map(int, (a.size or ("450x800" if not a.export and a.frame is None else "1080x1920")).lower().split("x"))
    except ValueError:
        ap.error("--size debe ser como 1080x1920")
    if a.fps < 1 or w < 64 or h < 64 or w % 2 or h % 2:
        ap.error("usa --fps mayor que 0 y un ancho y alto pares de al menos 64")
    if a.frame is not None:
        Scene(w, h).frame(a.frame).save(a.out or "pink_bouquet.png")
    elif a.export:
        export(w, h, a.fps, a.out or "pink_bouquet.mp4")
    else:
        show(w, h, a.fps)


if __name__ == "__main__":
    mp.freeze_support()
    main()
