#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
9友地图 · 正式上线海报（AI 背景 + 程序化精确排版）

- 背景：poster-launch-bg.jpg（暴雨初歇、破晓暖光，含徽章/火漆/Art Nouveau 边框）
- 文字：思源宋体（SIL OFL 1.1），配色取自官网
- 二维码：qrcode 实时生成 https://jiuyoumap.top，NEAREST 缩放保硬边
- 未使用任何官方角色立绘 / 海报截图
"""

import os
import textwrap

import numpy as np
import qrcode
from PIL import Image, ImageDraw, ImageFont

# ── 路径 ──
BG = r"E:\9友地图\out\poster-launch-bg.jpg"
FDIR = r"E:\9友地图\out\ref"
OUT_PNG = r"E:\9友地图\out\poster-launch-final.png"
URL = "https://jiuyoumap.top"

# ── 配色（官网实际色值）──
PAPER = (233, 220, 205)
PAPER_LIT = (243, 234, 219)
INK = (69, 57, 47)
INK_SOFT = (110, 94, 77)
RUST = (150, 62, 32)
LINE = (170, 148, 122)


def F(name, size):
    return ImageFont.truetype(os.path.join(FDIR, name), size)


f_title = F("SourceHanSerifCN-Heavy.otf", 140)
f_sub = F("SourceHanSerifCN-Regular.otf", 32)
f_caps = F("SourceHanSerifCN-Regular.otf", 22)
f_tiny = F("SourceHanSerifCN-Regular.otf", 20)
f_stamp = F("SourceHanSerifCN-Bold.otf", 34)
f_stamp_s = F("SourceHanSerifCN-Regular.otf", 24)
f_num = F("SourceHanSerifCN-Bold.otf", 26)
f_feat = F("SourceHanSerifCN-Bold.otf", 27)
f_desc = F("SourceHanSerifCN-Regular.otf", 21)
f_qrh = F("SourceHanSerifCN-Bold.otf", 32)
f_domain = F("SourceHanSerifCN-Bold.otf", 44)
f_qrb = F("SourceHanSerifCN-Regular.otf", 22)
f_site = F("SourceHanSerifCN-Regular.otf", 22)


def ctext(d, cx, y, text, fnt, fill, sw=0, sf=None):
    d.text((cx - d.textlength(text, font=fnt) / 2, y), text, font=fnt, fill=fill,
           stroke_width=sw, stroke_fill=sf)


def tracked(d, cx, y, text, fnt, fill, spacing, sw=0, sf=None):
    ws = [d.textlength(ch, font=fnt) for ch in text]
    x = cx - (sum(ws) + spacing * (len(text) - 1)) / 2
    for ch, w in zip(text, ws):
        d.text((x, y), ch, font=fnt, fill=fill, stroke_width=sw, stroke_fill=sf)
        x += w + spacing


def ornament(d, cx, y, half=250):
    d.line([(cx - half, y), (cx - 24, y)], fill=LINE, width=1)
    d.line([(cx + 24, y), (cx + half, y)], fill=LINE, width=1)
    d.polygon([(cx, y - 7), (cx + 7, y), (cx, y + 7), (cx - 7, y)], fill=RUST)
    d.polygon([(cx, y - 2), (cx + 2, y), (cx, y + 2), (cx - 2, y)], fill=PAPER)


def build_qr(data, px):
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=2)
    qr.add_data(data)
    qr.make(fit=True)
    im = qr.make_image(fill_color=(45, 36, 28), back_color="white").convert("RGB")
    return im.resize((px, px), Image.NEAREST)


def rounded_card(base, box, fill, outline, width=2, radius=8, alpha=255):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle(box, radius=radius, fill=fill + (alpha,),
                                           outline=outline + (alpha,), width=width)
    base.alpha_composite(layer)


def main():
    img = Image.open(BG).convert("RGB").resize((1080, 1920), Image.LANCZOS).convert("RGBA")

    # 顶部柔光：暖白自上向下渐隐，提亮暗雨云，保证顶部文字清晰
    g = np.zeros((1920, 1080, 4), dtype=np.uint8)
    g[..., 0], g[..., 1], g[..., 2] = 247, 240, 224
    yy = np.arange(1920)[:, None]
    g[..., 3] = np.repeat(np.clip(100 * (1 - yy / 520), 0, 100).astype(np.uint8), 1080, axis=1)
    img.alpha_composite(Image.fromarray(g, "RGBA"))
    d = ImageDraw.Draw(img)

    # ── 顶部 ──
    tracked(d, 540, 96, "R E V E R S E  :  1 9 9 9", f_caps, RUST, 3, sw=2, sf=(247, 240, 224))
    ctext(d, 540, 134, "非官方同人地图 · 正式上线", f_tiny, INK, sw=2, sf=(247, 240, 224))

    title = "9友地图"
    ctext(d, 542, 188, title, f_title, (120, 96, 66, 40))
    ctext(d, 540, 185, title, f_title, INK)
    ctext(d, 540, 378, "荒原雨至 · 伞下相逢", f_sub, INK, sw=2, sf=(247, 240, 224))
    ornament(d, 540, 420)

    # ── 正式上线印章（旋转，贴在纹章左上）──
    Wp, Hp = 360, 148
    stamp = Image.new("RGBA", (Wp, Hp), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stamp)
    sd.rounded_rectangle([5, 5, Wp - 5, Hp - 5], radius=8, fill=PAPER + (255,),
                        outline=RUST + (230,), width=4)
    sd.rounded_rectangle([15, 15, Wp - 15, Hp - 15], radius=5, outline=RUST + (120,), width=1)
    ctext(sd, Wp / 2, 28, "正式上线", f_stamp, RUST + (238,))
    ctext(sd, Wp / 2, 88, "NOW ONLINE", f_stamp_s, RUST + (215,))
    stamp = stamp.rotate(-9, expand=True, resample=Image.BICUBIC)
    img.alpha_composite(stamp, (92, 468))
    d = ImageDraw.Draw(img)

    # ── 功能点卡片（三列，干净纸面内）──
    rounded_card(img, (70, 1452, 1010, 1608), PAPER, LINE, 2, 8, alpha=222)
    d = ImageDraw.Draw(img)
    feats = [
        ("①", "同服标记", "同服的人亮铜金描边，一眼看出谁能加好友"),
        ("②", "递伞结缘", "互递才成为「同伞之交」，才会看到游戏 UID"),
        ("③", "坐标模糊", "只到约 500 米，别人看不出您住哪条街"),
    ]
    colx = [230, 540, 850]
    for cx, (num, name, desc) in zip(colx, feats):
        d.ellipse([cx - 21, 1464, cx + 21, 1506], outline=RUST + (220,), width=2)
        ctext(d, cx, 1470, num, f_num, RUST)
        ctext(d, cx, 1516, name, f_feat, INK)
        lines = textwrap.wrap(desc, 13)
        yy = 1552
        for ln in lines[:2]:
            ctext(d, cx, yy, ln, f_desc, INK_SOFT)
            yy += 28

    # ── 访问与联系卡片（无二维码，浏览器输域名）──
    rounded_card(img, (70, 1620, 1010, 1828), PAPER_LIT, LINE, 2, 8, alpha=255)
    d = ImageDraw.Draw(img)
    ctext(d, 540, 1648, "在浏览器输入域名即可访问", f_qrb, INK_SOFT)
    ctext(d, 540, 1686, "jiuyoumap.top", f_domain, RUST)
    # 分隔短线
    d.line([(380, 1750), (700, 1750)], fill=LINE, width=1)
    ctext(d, 540, 1768, "联系开发者：suyu060416@foxmail.com", f_qrb, INK)

    # ── 底部（浅色衬底，避免压 Art Nouveau 边框花纹）──
    rounded_card(img, (330, 1838, 750, 1906), PAPER, LINE, 1, 10, alpha=212)
    d = ImageDraw.Draw(img)
    ctext(d, 540, 1858, "非官方同人项目 · 与深蓝互动无关", f_tiny, INK_SOFT)

    rgb = img.convert("RGB")
    rgb.save(OUT_PNG, "PNG")
    rgb.save(os.path.splitext(OUT_PNG)[0] + ".jpg", "JPEG", quality=94,
             subsampling=0, optimize=True)
    print("saved:", OUT_PNG, rgb.size)


if __name__ == "__main__":
    main()
