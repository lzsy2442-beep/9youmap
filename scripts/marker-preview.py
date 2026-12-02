#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
按 map.js 里 drawUmbrella / drawRabbit 的控制点重绘放大预览图。
用途：给设计模型看「现在的伞和兔子长什么样」。

坐标系统与 canvas 一致：(0,0) 是落点，元素向上生长。
"""

import math
import os

from PIL import Image, ImageDraw, ImageFilter

OUT = r"E:\9友地图\out\marker-package"
os.makedirs(OUT, exist_ok=True)

S = 10          # 放大倍数
PAD = 14
CELL = 34       # 每个图标占 34 个 canvas 单位


def quad(p0, p1, p2, n=26):
    """二次贝塞尔采样"""
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
        pts.append((x, y))
    return pts


def to_px(pts, cx, cy):
    return [(cx + x * S, cy + y * S) for x, y in pts]


def capsule(draw, p0, p1, r):
    """两点之间的粗线（圆头）"""
    x0, y0 = p0
    x1, y1 = p1
    draw.line([(x0, y0), (x1, y1)], fill=255, width=int(r * 2))
    draw.ellipse([x0 - r, y0 - r, x0 + r, y0 + r], fill=255)
    draw.ellipse([x1 - r, y1 - r, x1 + r, y1 + r], fill=255)


def draw_umbrella(img, colors, cx, cy, same=True):
    color = '#B08A4F' if same else '#8A7F6D'
    d = ImageDraw.Draw(img)
    # 伞面：两段外扩 + 两段内凹
    canopy = [(-8, -6)]
    canopy += quad((-8, -6), (-8, -17), (0, -17))
    canopy += quad((0, -17), (8, -17), (8, -6))
    canopy += quad((8, -6), (4, -9), (0, -6))
    canopy += quad((0, -6), (-4, -9), (-8, -6))
    poly = to_px(canopy, cx, cy)
    d.polygon(poly, fill=color, outline='#2C2419')
    # 描边加粗（PIL 的 polygon outline 只有 1px，这里用 line 补）
    d.line(poly + [poly[0]], fill='#2C2419', width=max(2, int(1.1 * S)))
    # 伞杆
    shaft = [(0, -17), (0, 1)] + quad((0, 1), (0, 5), (3.5, 5))
    d.line(to_px(shaft, cx, cy), fill='#2C2419', width=max(2, int(1.1 * S)), joint='curve')
    d.ellipse([cx + 3.5 * S - 1.1 * S, cy + 5 * S - 1.1 * S,
               cx + 3.5 * S + 1.1 * S, cy + 5 * S + 1.1 * S], fill='#2C2419')
    # 同服高光
    if same:
        hx, hy, hr = cx - 2.6 * S, cy - 10 * S, 1.5 * S
        d.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=(251, 243, 226, 140))


def draw_rabbit(img, cx, cy, same=True):
    ink = (44, 36, 25) if same else (44, 36, 25, 150)
    top, mid, bottom = ('#F7DFA6', '#DDB268', '#A0702C') if same else ('#D2C9B6', '#A79C88', '#7A7163')
    inner = (255, 246, 222, 158) if same else (255, 255, 255, 41)

    # 影子
    sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.ellipse([cx - 4.8 * S, cy + 0.9 * S - 1.15 * S, cx + 4.8 * S, cy + 0.9 * S + 1.15 * S],
               fill=(44, 36, 25, 33))
    img.alpha_composite(sh)
    d = ImageDraw.Draw(img)

    # 耳朵（先墨色描边，再金色，再内耳）
    for s in (-1, 1):
        p0 = (cx + s * 2.3 * S, cy - 9.2 * S)
        p1 = (cx + s * 2.9 * S, cy - 18.4 * S)
        m = Image.new('L', img.size, 0)
        md = ImageDraw.Draw(m)
        capsule(md, p0, p1, (1.75 + 0.72) * S)
        img.paste(Image.new('RGBA', img.size, ink), (0, 0), m)

        m2 = Image.new('L', img.size, 0)
        md2 = ImageDraw.Draw(m2)
        capsule(md2, p0, p1, 1.75 * S)
        grad = Image.new('RGBA', img.size, (0, 0, 0, 0))
        gd = ImageDraw.Draw(grad)
        y0, y1 = int(cy - 18.4 * S), int(cy)
        for y in range(max(0, y0), min(img.size[1], y1 + 1)):
            t = (y - y0) / max(1, (y1 - y0))
            c = hex_mix(top, mid, bottom, t)
            gd.line([(0, y), (img.size[0], y)], fill=c)
        img.paste(grad, (0, 0), m2)

        m3 = Image.new('L', img.size, 0)
        md3 = ImageDraw.Draw(m3)
        capsule(md3, (cx + s * 2.3 * S, cy - 10.0 * S), (cx + s * 2.8 * S, cy - 17.2 * S), 0.75 * S)
        img.paste(Image.new('RGBA', img.size, inner), (0, 0), m3)

    # 脸
    face = Image.new('L', img.size, 0)
    fd = ImageDraw.Draw(face)
    fd.ellipse([cx - 5.9 * S, cy - 6.5 * S - 5.9 * S, cx + 5.9 * S, cy - 6.5 * S + 5.9 * S], fill=255)
    grad = Image.new('RGBA', img.size, (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    y0, y1 = int(cy - 12.4 * S), int(cy - 0.6 * S)
    for y in range(max(0, y0), min(img.size[1], y1 + 1)):
        t = (y - y0) / max(1, (y1 - y0))
        gd.line([(0, y), (img.size[0], y)], fill=hex_mix(top, mid, bottom, t))
    img.paste(grad, (0, 0), face)
    d.ellipse([cx - 5.9 * S, cy - 6.5 * S - 5.9 * S, cx + 5.9 * S, cy - 6.5 * S + 5.9 * S],
              outline=ink, width=max(1, int(0.7 * S)))

    # 眼睛、鼻子
    for sx in (-2.05, 2.05):
        d.ellipse([cx + sx * S - 0.8 * S, cy - 7.2 * S - 0.9 * S,
                   cx + sx * S + 0.8 * S, cy - 7.2 * S + 0.9 * S], fill=ink)
    d.ellipse([cx - 0.62 * S, cy - 4.6 * S - 0.5 * S, cx + 0.62 * S, cy - 4.6 * S + 0.5 * S], fill=ink)


def hex_mix(c0, c1, c2, t):
    def h(c):
        c = c.lstrip('#')
        return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
    a, b = (h(c0), h(c1)) if t < 0.45 else (h(c1), h(c2))
    tt = t / 0.45 if t < 0.45 else (t - 0.45) / 0.55
    return tuple(int(a[i] + (b[i] - a[i]) * tt) for i in range(3)) + (255,)


def build():
    n = 4
    w = CELL * n * S
    h = CELL * S
    img = Image.new('RGBA', (w, h), (239, 228, 204, 255))
    base_y = h - PAD * S + 6 * S

    cells = [
        ("umbrella", True), ("umbrella", False), ("rabbit", True), ("rabbit", False)
    ]
    for i, (kind, same) in enumerate(cells):
        cx = (i + 0.5) * CELL * S
        cy = base_y
        if kind == "umbrella":
            draw_umbrella(img, None, cx, cy, same)
        else:
            draw_rabbit(img, cx, cy, same)

    out = os.path.join(OUT, "markers-10x.png")
    img.convert("RGB").save(out, "PNG")
    print("已生成:", out, img.size)


if __name__ == "__main__":
    build()
