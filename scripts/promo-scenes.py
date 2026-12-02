#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""宣传片分镜：生成 3840x2160 的画面（后续 ffmpeg 缩到 1080p 并加运动）。
风格参照「大字 + 细拉丁小标 + 浮起的产品截图」，配色沿用站点的纸色 / 铜色。
用法：python scripts/promo-scenes.py  → out/promo/scene-*.png
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = r"E:\9友地图"
OUT = os.path.join(ROOT, "out", "promo")
W, H = 3840, 2160

# ── 字体（PIL 需要 ttc 的 index）─────────────────────────────
SANS_BD = r"C:\Windows\Fonts\msyhbd.ttc"
SANS_RG = r"C:\Windows\Fonts\msyh.ttc"
SANS_LT = r"C:\Windows\Fonts\Deng.ttf"
SERIF = os.path.join(ROOT, "docs", "assets", "fonts", "SourceHanSerifCN-Regular.otf")

PAPER_TOP = (247, 239, 226)
PAPER_BOT = (238, 226, 205)
INK = (36, 30, 23)
INK_SOFT = (92, 82, 68)
COPPER = (192, 86, 43)
LINE = (36, 30, 23, 46)


def font(path, size, index=0):
    return ImageFont.truetype(path, size, index=index)


def background(w=W, h=H):
    """纸色渐变 + 右上角柔光 + 极淡的经纬网，别抢文字。"""
    img = Image.new("RGB", (w, h), PAPER_TOP)
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        c = tuple(int(PAPER_TOP[i] + (PAPER_BOT[i] - PAPER_TOP[i]) * t) for i in range(3))
        d.line([(0, y), (w, y)], fill=c)

    glow = Image.new("L", (w, h), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse([w * 0.52, -h * 0.35, w * 1.25, h * 0.85], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(240))
    img = Image.composite(Image.new("RGB", (w, h), (255, 250, 240)), img, glow)

    # 经纬网：很淡，只做质感
    grid = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gc = ImageDraw.Draw(grid)
    step = 240
    for x in range(0, w, step):
        gc.line([(x, 0), (x, h)], fill=(36, 30, 23, 10))
    for y in range(0, h, step):
        gc.line([(0, y), (w, y)], fill=(36, 30, 23, 10))
    img = Image.alpha_composite(img.convert("RGBA"), grid).convert("RGB")
    return img


def tracked(d, xy, text, f, fill, tracking=0.0, anchor_top=True):
    """带字距的文字（PIL 没有 letter-spacing，只能逐字画）。"""
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += d.textlength(ch, font=f) + tracking
    return x


def tracked_width(d, text, f, tracking=0.0):
    return sum(d.textlength(c, font=f) for c in text) + tracking * max(0, len(text) - 1)


def kicker(d, x, y, latin, cn=""):
    f = font(SANS_RG, 44)
    tracked(d, (x, y), latin.upper(), f, (120, 104, 84), tracking=14)
    if cn:
        d.text((x, y + 74), cn, font=font(SANS_RG, 52), fill=(120, 104, 84))


def headline(d, x, y, lines, size=196):
    """大字标题：一行一个字符串，可以用 (文本, 颜色) 指定某一行的强调色。"""
    f = font(SANS_BD, size)
    cur = y
    for line in lines:
        text, color = line if isinstance(line, tuple) else (line, INK)
        d.text((x, cur), text, font=f, fill=color)
        cur += int(size * 1.28)
    return cur


def sub(d, x, y, text, size=56, color=INK_SOFT, width=None):
    f = font(SANS_LT, size)
    if width is None:
        d.text((x, y), text, font=f, fill=color)
        return
    # 简易换行
    line = ""
    cy = y
    for ch in text:
        if d.textlength(line + ch, font=f) > width:
            d.text((x, cy), line, font=f, fill=color)
            line = ch
            cy += int(size * 1.55)
        else:
            line += ch
    if line:
        d.text((x, cy), line, font=f, fill=color)


def shot(path, width, radius=28, shadow=70, rotate=0.0):
    """把截图做成浮起的卡片：圆角 + 阴影 + 轻微旋转。"""
    im = Image.open(path).convert("RGB")
    h = int(im.height * width / im.width)
    im = im.resize((width, h), Image.LANCZOS)

    mask = Image.new("L", (width, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, width - 1, h - 1], radius=radius, fill=255)

    pad = 160
    card = Image.new("RGBA", (width + pad * 2, h + pad * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", card.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle(
        [pad, pad + 26, pad + width, pad + h + 26], radius=radius, fill=(58, 44, 26, 120)
    )
    sh = sh.filter(ImageFilter.GaussianBlur(shadow))
    card = Image.alpha_composite(card, sh)

    face = Image.new("RGBA", (width, h))
    face.paste(im, (0, 0), mask)
    card.paste(face, (pad, pad), mask)

    if rotate:
        card = card.rotate(rotate, expand=True, resample=Image.BICUBIC)
    return card


def compose(bg, layers):
    out = bg.convert("RGBA")
    for layer, (x, y) in layers:
        out.alpha_composite(layer, (x, y))
    return out.convert("RGB")


def save(img, name):
    img.save(os.path.join(OUT, name), "PNG")
    print("  ", name, img.size)


def scene_hook():
    bg = background()
    d = ImageDraw.Draw(bg)
    kicker(d, 300, 520, "9you map  /  2026")
    y = headline(d, 292, 640, ["司辰散落在", ("不同的城市里。", COPPER)], size=188)
    sub(d, 300, y + 40, "一张地图，把他们放回该在的位置。", size=58)
    d.line([(300, y + 190), (300 + 520, y + 190)], fill=(36, 30, 23, 60), width=3)
    d.text((300, y + 226), "90 处标记　·　69 位司辰　·　34 个省", font=font(SANS_RG, 44), fill=(120, 104, 84))

    card = shot(os.path.join(OUT, "01-night.png"), 1900, radius=34, rotate=-1.6)
    return compose(bg, [(card, (1560, 520))])


def scene_daynight():
    bg = background()
    d = ImageDraw.Draw(bg)
    kicker(d, 300, 470, "01  /  the map")
    y = headline(d, 292, 580, ["昼与夜，", ("同一张底图。", COPPER)], size=178)
    sub(d, 300, y + 46, "07:00–18:00 昼版，其余自动夜版。", size=54)
    sub(d, 300, y + 124, "省界、地名、道路，一视同仁。", size=54)
    d.text((300, 1830), "白天的纸，夜里的灯。", font=font(SERIF, 52), fill=(122, 106, 86))

    day = shot(os.path.join(OUT, "02-day.png"), 1560, radius=28, rotate=1.4)
    night = shot(os.path.join(OUT, "01-night.png"), 1560, radius=28, rotate=-2.2)
    return compose(bg, [(day, (1880, 330)), (night, (1660, 980))])


def scene_radar():
    bg = background()
    d = ImageDraw.Draw(bg)
    kicker(d, 300, 520, "02  /  radar")
    y = headline(d, 292, 630, ["先按渠道服，", ("把人挑出来。", COPPER)], size=168)
    sub(d, 300, y + 40, "150–300 公里，只看加得上的人。", size=56)
    sub(d, 300, y + 122, "不同渠道服之间，游戏里加不了好友。", size=52, color=(140, 122, 100))

    card = shot(os.path.join(OUT, "03-radar.png"), 1980, radius=28, rotate=-1.2)
    return compose(bg, [(card, (1540, 560))])


def scene_umbrella():
    bg = background()
    d = ImageDraw.Draw(bg)
    kicker(d, 300, 470, "03  /  umbrella")
    y = headline(d, 292, 580, ["递伞，", ("留一句话。", COPPER)], size=180)
    sub(d, 300, y + 44, "互相递伞，才是同伞之交。", size=56)
    sub(d, 300, y + 124, "到那一步，才看得到对方的 UID。", size=52, color=(140, 122, 100))
    d.text((300, 1810), "坐标只到 500 米。别去猜别人住哪。", font=font(SERIF, 48), fill=(122, 106, 86))

    card = shot(os.path.join(OUT, "05-cards.png"), 2060, radius=26, rotate=-1.0)
    return compose(bg, [(card, (1500, 520))])


def scene_mobile():
    bg = background()
    d = ImageDraw.Draw(bg)
    kicker(d, 300, 700, "04  /  anywhere")
    y = headline(d, 292, 810, ["手机上，", ("也一样。", COPPER)], size=186)
    sub(d, 300, y + 46, "同一套布局，按宽度自动变化。", size=56)

    card = shot(os.path.join(OUT, "06-mobile.png"), 720, radius=54, rotate=0)
    return compose(bg, [(card, (2280, 420))])


def scene_end():
    bg = background()
    d = ImageDraw.Draw(bg)
    f = font(SANS_BD, 240)
    tw = d.textlength("9友地图", font=f)
    x = (W - tw) / 2
    d.text((x, 720), "9友地图", font=f, fill=INK)
    tracked(d, ((W - tracked_width(d, "THE  UMBRELLA  ATLAS", font(SANS_RG, 54), 20)) / 2, 1050),
            "THE  UMBRELLA  ATLAS", font(SANS_RG, 54), COPPER, tracking=20)
    d.line([(W / 2 - 220, 1210), (W / 2 + 220, 1210)], fill=(36, 30, 23, 70), width=3)
    d.text(((W - d.textlength("jiuyoumap.top", font=font(SANS_RG, 92))) / 2, 1270),
           "jiuyoumap.top", font=font(SANS_RG, 92), fill=INK)
    d.text(((W - d.textlength("非官方同人项目 · 与深蓝互动无关", font=font(SANS_LT, 46))) / 2, 1450),
           "非官方同人项目 · 与深蓝互动无关", font=font(SANS_LT, 46), fill=(122, 106, 86))
    return bg


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    print("生成分镜：")
    save(scene_hook(), "scene-1-hook.png")
    save(scene_daynight(), "scene-2-daynight.png")
    save(scene_radar(), "scene-3-radar.png")
    save(scene_umbrella(), "scene-4-umbrella.png")
    save(scene_mobile(), "scene-5-mobile.png")
    save(scene_end(), "scene-6-end.png")
