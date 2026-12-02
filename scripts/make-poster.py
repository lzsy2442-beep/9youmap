#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
9友地图 · 测试服海报生成器

用法：
    python make-poster.py <二维码图片或链接> <输出路径> <站点文字>

例：
    python make-poster.py "qrcode.jpg" "E:\\9友地图\\out\\poster-beta.png" "jiuyoumap.top"
    python make-poster.py "https://jiuyoumap.top" out.png "jiuyoumap.top"

视觉方向：复古、神秘、电影感（「9味儿」）——纸面、暗金、蚀刻线描、纹章构图、
Art Nouveau 花边、胶片颗粒。
"""

import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ─────────────────────────────────────────────────────────
# 二维码编码（仅当传入的是链接时使用）
# ─────────────────────────────────────────────────────────

def _init_gf():
    exp = [0] * 512
    log = [0] * 256
    x = 1
    for i in range(255):
        exp[i] = x
        log[x] = i
        x <<= 1
        if x & 0x100:
            x ^= 0x11D
    for i in range(255, 512):
        exp[i] = exp[i - 255]
    return exp, log


GF_EXP, GF_LOG = _init_gf()


def gf_mul(a, b):
    if a == 0 or b == 0:
        return 0
    return GF_EXP[GF_LOG[a] + GF_LOG[b]]


def rs_generator_poly(n):
    poly = [1]
    for i in range(n):
        nxt = [0] * (len(poly) + 1)
        for j, coef in enumerate(poly):
            nxt[j] ^= coef
            nxt[j + 1] ^= gf_mul(coef, GF_EXP[i])
        poly = nxt
    return poly


def rs_encode(data, n):
    gen = rs_generator_poly(n)
    res = list(data) + [0] * n
    for i in range(len(data)):
        coef = res[i]
        if coef:
            for j, g in enumerate(gen):
                res[i + j] ^= gf_mul(g, coef)
    return res[len(data):]


VERSION_M = {1: (26, 10, 16), 2: (44, 16, 28), 3: (70, 26, 44)}
ALIGN_POS = {1: [], 2: [6, 18], 3: [6, 22]}
G15, G15_MASK = 0x537, 0x5412


def _bch_digit(v):
    n = 0
    while v:
        n += 1
        v >>= 1
    return n


def bch_type_info(data):
    d = data << 10
    while _bch_digit(d) >= _bch_digit(G15):
        d ^= G15 << (_bch_digit(d) - _bch_digit(G15))
    return ((data << 10) | d) ^ G15_MASK


def make_qr_matrix(text, ec_bits=0b00):
    data = text.encode("utf-8")
    version = None
    for v in (1, 2, 3):
        if 4 + 8 + len(data) * 8 <= VERSION_M[v][2] * 8:
            version = v
            break
    if version is None:
        raise ValueError("内容过长（>44 字节），本实现只覆盖 v1–v3")

    total, ec_count, data_count = VERSION_M[version]
    size = 17 + 4 * version
    bits = []

    def push(val, length):
        for i in range(length - 1, -1, -1):
            bits.append((val >> i) & 1)

    push(0b0100, 4)
    push(len(data), 8)
    for b in data:
        push(b, 8)

    cap = data_count * 8
    for _ in range(min(4, cap - len(bits))):
        bits.append(0)
    while len(bits) % 8:
        bits.append(0)
    pad = [0xEC, 0x11]
    i = 0
    while len(bits) < cap:
        push(pad[i % 2], 8)
        i += 1

    codewords = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    all_bytes = codewords + rs_encode(codewords, ec_count)

    m = [[None] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    def place(r, c, val):
        m[r][c] = val
        reserved[r][c] = True

    def finder(r0, c0):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = r0 + dr, c0 + dc
                if not (0 <= r < size and 0 <= c < size):
                    continue
                if 0 <= dr <= 6 and 0 <= dc <= 6:
                    place(r, c, dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4))
                else:
                    place(r, c, False)

    finder(0, 0)
    finder(0, size - 7)
    finder(size - 7, 0)

    for i in range(8, size - 8):
        place(6, i, i % 2 == 0)
        place(i, 6, i % 2 == 0)

    for r in ALIGN_POS[version]:
        for c in ALIGN_POS[version]:
            if (r < 9 and c < 9) or (r < 9 and c > size - 10) or (r > size - 10 and c < 9):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    place(r + dr, c + dc, max(abs(dr), abs(dc)) != 1)

    for i in range(9):
        if m[8][i] is None:
            place(8, i, False)
        if m[i][8] is None:
            place(i, 8, False)
    for i in range(8):
        if m[8][size - 1 - i] is None:
            place(8, size - 1 - i, False)
        if m[size - 1 - i][8] is None:
            place(size - 1 - i, 8, False)

    place(size - 8, 8, True)

    bit_len = len(all_bytes) * 8

    def data_bit(idx):
        if idx >= bit_len:
            return 0
        return (all_bytes[idx >> 3] >> (7 - (idx & 7))) & 1

    masks = [
        lambda r, c: (r + c) % 2 == 0,
        lambda r, c: r % 2 == 0,
        lambda r, c: c % 3 == 0,
        lambda r, c: (r + c) % 3 == 0,
        lambda r, c: (r // 2 + c // 3) % 2 == 0,
        lambda r, c: (r * c) % 2 + (r * c) % 3 == 0,
        lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0,
        lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0,
    ]

    def build(mask_id):
        grid = [row[:] for row in m]
        idx = 0
        upward = True
        col = size - 1
        while col > 0:
            if col == 6:
                col -= 1
            for k in range(size):
                row = (size - 1 - k) if upward else k
                for c in (col, col - 1):
                    if not reserved[row][c]:
                        bit = data_bit(idx)
                        idx += 1
                        if masks[mask_id](row, c):
                            bit ^= 1
                        grid[row][c] = bool(bit)
            upward = not upward
            col -= 2

        fmt = bch_type_info((ec_bits << 3) | mask_id)
        for i in range(15):
            bit = ((fmt >> i) & 1) == 1
            if i < 6:
                grid[i][8] = bit
            elif i < 8:
                grid[i + 1][8] = bit
            else:
                grid[size - 15 + i][8] = bit
            if i < 8:
                grid[8][size - i - 1] = bit
            elif i < 9:
                grid[8][15 - i - 1 + 1] = bit
            else:
                grid[8][15 - i - 1] = bit
        grid[size - 8][8] = True
        return grid

    def penalty(grid):
        score = 0
        for r in range(size):
            run = 1
            for c in range(1, size):
                if grid[r][c] == grid[r][c - 1]:
                    run += 1
                else:
                    if run >= 5:
                        score += run - 2
                    run = 1
            if run >= 5:
                score += run - 2
        for c in range(size):
            run = 1
            for r in range(1, size):
                if grid[r][c] == grid[r - 1][c]:
                    run += 1
                else:
                    if run >= 5:
                        score += run - 2
                    run = 1
            if run >= 5:
                score += run - 2
        dark = sum(1 for r in range(size) for c in range(size) if grid[r][c])
        score += abs(dark * 100 // (size * size) - 50) // 5 * 10
        return score

    best, best_score = None, None
    for mid in range(8):
        g = build(mid)
        s = penalty(g)
        if best_score is None or s < best_score:
            best_score, best = s, g
    return size, best


def qr_from_url(text, module_px=9, border=2):
    size, matrix = make_qr_matrix(text)
    total = (size + border * 2) * module_px
    img = Image.new("L", (total, total), 255)
    d = ImageDraw.Draw(img)
    for r in range(size):
        for c in range(size):
            if matrix[r][c]:
                x0 = (c + border) * module_px
                y0 = (r + border) * module_px
                d.rectangle([x0, y0, x0 + module_px - 1, y0 + module_px - 1], fill=0)
    return img


def qr_from_image(path, size=214, margin=10):
    """读取二维码图片，自动裁掉白边并居中到正方形"""
    im = Image.open(path).convert("L")
    arr = np.array(im)
    dark = arr < 140
    if dark.any():
        ys, xs = np.where(dark)
        im = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    w, h = im.size
    side = max(w, h)
    square = Image.new("L", (side, side), 255)
    square.paste(im, ((side - w) // 2, (side - h) // 2))
    inner = size - margin * 2
    square = square.resize((inner, inner), Image.LANCZOS)
    out = Image.new("L", (size, size), 255)
    out.paste(square, (margin, margin))
    return out


# ─────────────────────────────────────────────────────────
# 海报
# ─────────────────────────────────────────────────────────

W, H = 1080, 1760

PAPER = (233, 220, 205)
PAPER_LIT = (243, 234, 219)
INK = (69, 57, 47)
INK_SOFT = (110, 94, 77)
BRASS = (181, 88, 41)
BRASS_LIT = (219, 111, 57)
RUST = (150, 62, 32)
LINE = (170, 148, 122)

FDIR = r"E:\9友地图\docs\assets\fonts"


def F(name, size):
    return ImageFont.truetype(os.path.join(FDIR, name), size)


f_title = F("SourceHanSerifCN-Heavy.otf", 168)
f_sub = F("SourceHanSerifCN-Regular.otf", 36)
f_caps = F("SourceHanSerifCN-Regular.otf", 21)
f_body = F("SourceHanSerifCN-Regular.otf", 29)
f_bodyb = F("SourceHanSerifCN-Bold.otf", 31)
f_small = F("SourceHanSerifCN-Regular.otf", 23)
f_tiny = F("SourceHanSerifCN-Regular.otf", 20)
f_num = F("SourceHanSerifCN-Bold.otf", 28)
f_stamp = F("SourceHanSerifCN-Bold.otf", 35)


def paper(w, h, seed=1999):
    rnd = random.Random(seed)
    img = Image.new("RGB", (w, h), PAPER)
    px = img.load()
    for y in range(h):
        for x in range(0, w, 2):
            n = rnd.randint(-7, 7)
            r, g, b = px[x, y]
            px[x, y] = (r + n, g + n, b + n)
            if x + 1 < w:
                px[x + 1, y] = px[x, y]

    stains = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stains)
    for _ in range(30):
        cx, cy = rnd.randint(0, w), rnd.randint(0, h)
        rx, ry = rnd.randint(60, 200), rnd.randint(50, 160)
        sd.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(150, 118, 66, rnd.randint(3, 8)))
    stains = stains.filter(ImageFilter.GaussianBlur(45))
    img = Image.alpha_composite(img.convert("RGBA"), stains)

    vig = Image.new("L", (w, h), 0)
    ImageDraw.Draw(vig).ellipse([-w * 0.4, -h * 0.3, w * 1.4, h * 1.3], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(170))
    dark = Image.new("RGBA", (w, h), (110, 86, 50, 52))
    return Image.composite(img, Image.alpha_composite(img, dark), vig)


def tracked(d, cx, y, text, fnt, fill, spacing):
    widths = [d.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + spacing * (len(text) - 1)
    x = cx - total / 2
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=fnt, fill=fill)
        x += w + spacing


def ornament_line(d, cx, y, half=290, color=LINE):
    d.line([(cx - half, y), (cx - 26, y)], fill=color, width=1)
    d.line([(cx + 26, y), (cx + half, y)], fill=color, width=1)
    d.polygon([(cx, y - 8), (cx + 8, y), (cx, y + 8), (cx - 8, y)], fill=RUST)
    d.polygon([(cx, y - 3), (cx + 3, y), (cx, y + 3), (cx - 3, y)], fill=PAPER)


def corner_flourish(d, x, y, sx, sy, color=LINE, s=1.0):
    def box(cx, cy, w, h):
        x0, x1 = sorted([cx, cx + w])
        y0, y1 = sorted([cy, cy + h])
        return [x0, y0, x1, y1]

    d.arc(box(x, y, 150 * s * sx, 150 * s * sy), 0, 90, fill=color, width=2)
    d.arc(box(x + 18 * sx, y + 18 * sy, 78 * s * sx, 78 * s * sy), 0, 90, fill=color, width=1)
    cx, cy = x + 74 * s * sx, y + 24 * s * sy
    d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], outline=color, width=1)


def rot_ellipse(cx, cy, rx, ry, deg, n=40):
    a = math.radians(deg)
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x, y = rx * math.cos(t), ry * math.sin(t)
        pts.append((cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)))
    return pts


def emblem_layer(size, paper_rgb):
    """纹章：双环 + 刻度 + 蚀刻风格的伞与金兔"""
    S = size
    lay = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    cx = cy = S / 2
    R = S * 0.47

    # 双环
    d.ellipse([cx - R, cy - R, cx + R, cy + R], outline=INK + (150,), width=3)
    d.ellipse([cx - R + 13, cy - R + 13, cx + R - 13, cy + R - 13], outline=INK + (95,), width=1)
    # 刻度
    for i in range(72):
        a = math.radians(i * 5)
        r1 = R - 4
        r2 = R - (16 if i % 6 == 0 else 9)
        d.line([(cx + r1 * math.sin(a), cy - r1 * math.cos(a)),
                (cx + r2 * math.sin(a), cy - r2 * math.cos(a))],
               fill=INK + (85 if i % 6 else 130,), width=2 if i % 6 == 0 else 1)

    # ── 伞（蚀刻线描）──
    UR = S * 0.255                       # 伞面半径
    ucx, ucy = cx - S * 0.055, cy + S * 0.02
    umb = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ud = ImageDraw.Draw(umb)

    # 伞面轮廓（半圆 + 三段下垂荷叶边）
    dome = []
    for i in range(61):
        a = math.radians(180 + i * 3)
        dome.append((ucx + UR * math.cos(a), ucy + UR * math.sin(a)))
    edge = [dome[0]]
    seg = 2 * UR / 3
    for s_i in range(3):
        x0 = ucx - UR + s_i * seg
        for i in range(1, 21):
            a = math.radians(180 - i * 9)
            edge.append((x0 + seg / 2 + (seg / 2) * math.cos(a), ucy - UR * 0.22 * math.sin(a)))
    edge.append(dome[-1])

    # 填充伞面（用于裁剪排线）
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).polygon(dome + edge[::-1], fill=255)

    hatch = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hatch)
    step = max(5, int(S * 0.011))
    for k in range(-S, S, step):
        hd.line([(k, 0), (k + S, S)], fill=INK + (78,), width=1)
    hatch.putalpha(Image.composite(hatch.getchannel("A"), Image.new("L", (S, S), 0), mask))
    lay.alpha_composite(hatch)
    d = ImageDraw.Draw(lay)

    # 伞面线条
    ud.line(dome, fill=INK + (255,), width=5)
    ud.line(edge, fill=INK + (255,), width=5)
    # 伞骨
    for i in range(4):
        x = ucx - UR + i * seg
        ud.line([(ucx, ucy - UR), (x, ucy)], fill=INK + (200,), width=2)
    # 伞尖与伞杆
    ud.line([(ucx, ucy - UR - 20), (ucx, ucy - UR)], fill=INK + (255,), width=5)
    ud.ellipse([ucx - 5, ucy - UR - 28, ucx + 5, ucy - UR - 18], fill=RUST + (255,))
    ud.line([(ucx, ucy - UR), (ucx, ucy + UR * 1.22)], fill=INK + (255,), width=5)
    hr = UR * 0.26
    ud.arc([ucx - hr * 2, ucy + UR * 1.22 - hr, ucx, ucy + UR * 1.22 + hr], 0, 180, fill=INK + (255,), width=5)

    lay.alpha_composite(umb)
    d = ImageDraw.Draw(lay)

    # 伞整体旋转，制造动势
    lay = lay.rotate(-8, center=(ucx, ucy + UR * 0.4), resample=Image.BICUBIC)
    d = ImageDraw.Draw(lay)

    # ── 金兔子印章（纹章式，替代卡通身体）──
    sx_, sy_, sr = cx + S * 0.255, cy + S * 0.130, S * 0.098
    d.ellipse([sx_ - sr, sy_ - sr, sx_ + sr, sy_ + sr], outline=RUST + (230,), width=4)
    d.ellipse([sx_ - sr + 8, sy_ - sr + 8, sx_ + sr - 8, sy_ + sr - 8], outline=RUST + (120,), width=1)

    u = sr / 44.0

    def seal_part(px, py, rx, ry, deg=0):
        pts = [(sx_ + x * u, sy_ + y * u) for x, y in rot_ellipse(px, py, rx, ry, deg)]
        d.polygon(pts, fill=BRASS + (255,))
        d.line(list(pts) + [pts[0]], fill=INK + (255,), width=2)

    # 头
    seal_part(2, 9, 13, 11.5)
    # 两只耳朵
    seal_part(-7, -10, 4.5, 13, -20)
    seal_part(5, -12, 4.5, 13, -4)
    # 眼睛 + 鼻子
    d.ellipse([sx_ - 6 * u, sy_ + 5 * u, sx_ - 1 * u, sy_ + 10 * u], fill=INK + (255,))
    d.polygon([(sx_ - 14 * u, sy_ + 14 * u), (sx_ - 9 * u, sy_ + 11 * u), (sx_ - 9 * u, sy_ + 17 * u)],
              fill=INK + (255,))
    # 星点
    rnd = random.Random(99)
    for _ in range(14):
        a = rnd.uniform(0, 2 * math.pi)
        rr = rnd.uniform(R * 0.55, R * 0.9)
        x, y = cx + rr * math.cos(a), cy + rr * math.sin(a)
        ln = rnd.uniform(3, 7)
        d.line([(x - ln, y), (x + ln, y)], fill=INK + (110,), width=1)
        d.line([(x, y - ln), (x, y + ln)], fill=INK + (110,), width=1)

    # 把圆外的一切擦掉
    clip = Image.new("L", (S, S), 0)
    ImageDraw.Draw(clip).ellipse([cx - R, cy - R, cx + R, cy + R], fill=255)
    lay.putalpha(Image.composite(lay.getchannel("A"), Image.new("L", (S, S), 0), clip))
    return lay


def draw_rain(d, box, n=34, seed=11):
    rnd = random.Random(seed)
    x0, y0, x1, y1 = box
    for _ in range(n):
        x = rnd.uniform(x0, x1)
        y = rnd.uniform(y0, y1)
        ln = rnd.uniform(20, 48)
        d.line([(x, y), (x - ln * 0.30, y + ln)], fill=(120, 104, 74, rnd.randint(55, 110)), width=2)


def main():
    qr_src = sys.argv[1] if len(sys.argv) > 1 else "https://jiuyoumap.top"
    out = sys.argv[2] if len(sys.argv) > 2 else r"E:\9友地图\out\poster-beta.png"
    site_text = sys.argv[3] if len(sys.argv) > 3 else "jiuyoumap.top"

    img = paper(W, H).convert("RGB")
    d = ImageDraw.Draw(img, "RGBA")

    d.rectangle([34, 34, W - 34, H - 34], outline=LINE, width=3)
    d.rectangle([48, 48, W - 48, H - 48], outline=LINE, width=1)
    corner_flourish(d, 56, 56, 1, 1)
    corner_flourish(d, W - 56, 56, -1, 1)
    corner_flourish(d, 56, H - 56, 1, -1)
    corner_flourish(d, W - 56, H - 56, -1, -1)

    tracked(d, W / 2, 84, "R E V E R S E  :  1 9 9 9", f_caps, BRASS, 2)
    tracked(d, W / 2, 118, "非官方同人地图 · 测试服", f_tiny, INK_SOFT, 3)

    title = "9友地图"
    tw = d.textlength(title, font=f_title)
    d.text(((W - tw) / 2 + 2, 186 + 3), title, font=f_title, fill=(120, 96, 66, 32))
    d.text(((W - tw) / 2, 186), title, font=f_title, fill=INK)

    sub = "在荒原上撑一把伞，找到真能加成好友的司辰"
    sw = d.textlength(sub, font=f_sub)
    d.text(((W - sw) / 2, 396), sub, font=f_sub, fill=INK_SOFT)
    ornament_line(d, W / 2, 468)

    # 雨（纹章外围）
    draw_rain(d, (96, 500, 984, 1040), n=40)

    # 纹章
    emb_size = 460
    emb = emblem_layer(emb_size, PAPER)
    img.paste(emb, (int(W / 2 - emb_size / 2), 520), emb)
    d = ImageDraw.Draw(img, "RGBA")

    # 印章
    stamp = Image.new("RGBA", (400, 168), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stamp)
    sd.rounded_rectangle([5, 5, 395, 163], radius=8, outline=RUST + (230,), width=4)
    sd.rounded_rectangle([15, 15, 385, 153], radius=5, outline=RUST + (130,), width=1)
    t1 = "测试服 · BETA"
    sd.text(((400 - sd.textlength(t1, font=f_stamp)) / 2, 34), t1, font=f_stamp, fill=RUST + (238,))
    t2 = "11.21 — 11.29"
    sd.text(((400 - sd.textlength(t2, font=f_small)) / 2, 96), t2, font=f_small, fill=RUST + (215,))
    stamp = stamp.rotate(-9, expand=True, resample=Image.BICUBIC)
    img.paste(stamp, (640, 520), stamp)
    d = ImageDraw.Draw(img, "RGBA")

    feats = [
        ("①", "同服标记", "同服的人亮铜金描边，一眼看出谁能加好友"),
        ("②", "递伞结缘", "互递才成为「同伞之交」，才会看到游戏 UID"),
        ("③", "坐标模糊", "只到约 500 米，别人看不出您住哪条街"),
    ]
    y = 1064
    for num, name, desc in feats:
        d.ellipse([96, y, 148, y + 52], outline=RUST + (215,), width=2)
        nw = d.textlength(num, font=f_num)
        d.text((122 - nw / 2, y + 6), num, font=f_num, fill=RUST)
        d.text((172, y - 4), name, font=f_bodyb, fill=INK)
        d.text((172, y + 40), desc, font=f_small, fill=INK_SOFT)
        y += 92

    # 票根式二维码块
    bx0, by0, bx1, by1 = 96, 1326, W - 96, 1604
    d.rounded_rectangle([bx0, by0, bx1, by1], radius=4, fill=PAPER_LIT + (255,), outline=LINE, width=2)
    for x in range(int(bx0) + 16, int(bx1) - 10, 22):
        d.ellipse([x, by0 - 5, x + 9, by0 + 4], fill=PAPER + (255,))
        d.ellipse([x, by1 - 4, x + 9, by1 + 5], fill=PAPER + (255,))

    if os.path.exists(qr_src):
        qr = qr_from_image(qr_src, size=214, margin=12)
    else:
        qr = qr_from_url(qr_src, module_px=9, border=2).resize((214, 214), Image.NEAREST)
    img.paste(qr.convert("RGB"), (bx0 + 42, by0 + 34))

    tx = bx0 + 300
    d.text((tx, by0 + 34), "扫码填写邮箱", font=f_bodyb, fill=INK)
    d.text((tx, by0 + 80), "加入测试名单", font=f_bodyb, fill=INK)
    d.text((tx, by0 + 134), "填完等我们开通，", font=f_small, fill=INK_SOFT)
    d.text((tx, by0 + 168), "开通后会邮件通知您，", font=f_small, fill=INK_SOFT)
    d.text((tx, by0 + 202), "一般十二小时以内", font=f_small, fill=INK_SOFT)
    d.line([(tx, by0 + 246), (tx + 210, by0 + 246)], fill=LINE, width=1)
    d.text((tx, by0 + 242), "名额有限 · 先到先得", font=f_tiny, fill=RUST)

    site_line = "本站：" + site_text
    sw2 = d.textlength(site_line, font=f_small)
    d.text(((W - sw2) / 2, by1 + 22), site_line, font=f_small, fill=INK_SOFT)

    tracked(d, W / 2, H - 88, "非官方同人项目 · 与深蓝互动无关 · 测试期数据可能重置", f_tiny, (110, 94, 70), 1)

    rgb = img.convert("RGB")
    rgb.save(out, "PNG")
    jpg = os.path.splitext(out)[0] + ".jpg"
    rgb.save(jpg, "JPEG", quality=93, subsampling=0, optimize=True)
    print("已生成:", out, img.size)
    print("已生成:", jpg)


if __name__ == "__main__":
    main()
