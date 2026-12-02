#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
9友地图 · 测试服海报 v2（AI 背景 + 程序化精确排版）

- 背景：image_gen 生成的复古做旧主视觉（poster-bg.jpg），resize 到 1080x1920（9:16）
- 文字：思源宋体（SIL OFL 1.1），配色取自官网 CSS 实际色值
- 二维码：真实问卷星二维码，裁白边居中，保证可扫描
- 未使用任何官方角色立绘 / 海报截图
"""

import math
import os
import textwrap

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

# ── 路径 ──────────────────────────────────────────────
BG = r"E:\9友地图\out\poster-bg.jpg"
QR = r"E:\9友地图\docs\assets\wjx-qrcode.jpg"
FDIR = r"E:\9友地图\out\ref"
OUT_PNG = r"E:\9友地图\out\poster-final.png"

# ── 配色（官网实际色值）────────────────────────────────
PAPER = (233, 220, 205)      # #e9dccd 米色
PAPER_LIT = (243, 234, 219)
INK = (69, 57, 47)           # #45392f 墨褐
INK_SOFT = (110, 94, 77)
BRASS = (181, 88, 41)        # #b55829 朱红
BRASS_LIT = (219, 111, 57)   # #db6f39 亮橙
RUST = (150, 62, 32)
LINE = (170, 148, 122)       # #bba893 灰褐系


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
f_qrh = F("SourceHanSerifCN-Bold.otf", 30)
f_qrb = F("SourceHanSerifCN-Regular.otf", 22)
f_site = F("SourceHanSerifCN-Regular.otf", 22)


def ctext(d, cx, y, text, fnt, fill):
    d.text((cx - d.textlength(text, font=fnt) / 2, y), text, font=fnt, fill=fill)


def tracked(d, cx, y, text, fnt, fill, spacing):
    ws = [d.textlength(ch, font=fnt) for ch in text]
    x = cx - (sum(ws) + spacing * (len(text) - 1)) / 2
    for ch, w in zip(text, ws):
        d.text((x, y), ch, font=fnt, fill=fill)
        x += w + spacing


def ornament(d, cx, y, half=250):
    d.line([(cx - half, y), (cx - 24, y)], fill=LINE, width=1)
    d.line([(cx + 24, y), (cx + half, y)], fill=LINE, width=1)
    d.polygon([(cx, y - 7), (cx + 7, y), (cx, y + 7), (cx - 7, y)], fill=RUST)
    d.polygon([(cx, y - 2), (cx + 2, y), (cx, y + 2), (cx - 2, y)], fill=PAPER)


def qr_prepare(path, size=240, margin=12):
    im = Image.open(path).convert("L")
    arr = np.array(im)
    dark = arr < 140
    if dark.any():
        ys, xs = np.where(dark)
        im = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    w, h = im.size
    side = max(w, h)
    sq = Image.new("L", (side, side), 255)
    sq.paste(im, ((side - w) // 2, (side - h) // 2))
    inner = size - margin * 2
    sq = sq.resize((inner, inner), Image.NEAREST)  # 最近邻：模块保持锐利黑白
    out = Image.new("L", (size, size), 255)
    out.paste(sq, (margin, margin))
    return out


def rounded_card(base, box, fill, outline, width=2, radius=8, alpha=255):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle(box, radius=radius, fill=fill + (alpha,),
                                           outline=outline + (alpha,), width=width)
    base.alpha_composite(layer)


def main():
    img = Image.open(BG).convert("RGB").resize((1080, 1920), Image.LANCZOS).convert("RGBA")
    d = ImageDraw.Draw(img)

    # ── 顶部 ──
    tracked(d, 540, 96, "R E V E R S E  :  1 9 9 9", f_caps, BRASS, 3)
    ctext(d, 540, 134, "非官方同人地图 · 测试服", f_tiny, INK_SOFT)

    # 主标题（带轻微投影）
    title = "9友地图"
    ctext(d, 542, 188, title, f_title, (120, 96, 66, 40))
    ctext(d, 540, 185, title, f_title, INK)
    ctext(d, 540, 350, "在荒原上撑一把伞，找到真能加成好友的司辰", f_sub, INK_SOFT)
    ornament(d, 540, 405)

    # ── BETA 印章（旋转，贴在纹章左上）──
    Wp, Hp = 360, 148
    stamp = Image.new("RGBA", (Wp, Hp), (0, 0, 0, 0))
    sd = ImageDraw.Draw(stamp)
    sd.rounded_rectangle([5, 5, Wp - 5, Hp - 5], radius=8, fill=PAPER + (255,),
                        outline=RUST + (230,), width=4)
    sd.rounded_rectangle([15, 15, Wp - 15, Hp - 15], radius=5, outline=RUST + (120,), width=1)
    ctext(sd, Wp / 2, 28, "测试服 · BETA", f_stamp, RUST + (238,))
    ctext(sd, Wp / 2, 88, "11.22 — 11.29", f_stamp_s, RUST + (215,))
    stamp = stamp.rotate(-9, expand=True, resample=Image.BICUBIC)
    img.alpha_composite(stamp, (92, 468))
    d = ImageDraw.Draw(img)

    # ── 功能点半透明卡片（三列，人物下方）──
    fx0, fy0, fx1, fy1 = 70, 1330, 1010, 1510
    rounded_card(img, (fx0, fy0, fx1, fy1), PAPER, LINE, 2, 8, alpha=205)
    d = ImageDraw.Draw(img)
    feats = [
        ("①", "同服标记", "同服的人亮铜金描边，一眼看出谁能加好友"),
        ("②", "递伞结缘", "互递才成为「同伞之交」，才会看到游戏 UID"),
        ("③", "坐标模糊", "只到约 500 米，别人看不出您住哪条街"),
    ]
    colx = [230, 540, 850]
    for cx, (num, name, desc) in zip(colx, feats):
        d.ellipse([cx - 23, 1346, cx + 23, 1392], outline=RUST + (220,), width=2)
        ctext(d, cx, 1352, num, f_num, RUST)
        ctext(d, cx, 1402, name, f_feat, INK)
        lines = textwrap.wrap(desc, 13)
        yy = 1440
        for ln in lines[:2]:
            ctext(d, cx, yy, ln, f_desc, INK_SOFT)
            yy += 28

    # ── 二维码卡片（不透明，两栏整体居中）──
    bx0, by0, bx1, by1 = 70, 1530, 1010, 1785
    rounded_card(img, (bx0, by0, bx1, by1), PAPER_LIT, LINE, 2, 8, alpha=255)

    # 左栏：白色码框 + 真实二维码（直接贴，黑白清晰，不用 mask）
    qf0, qf1 = (210, 1536), (454, 1780)
    qframe = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(qframe).rounded_rectangle([qf0[0], qf0[1], qf1[0], qf1[1]], radius=4,
                                            fill=(255, 255, 255, 255),
                                            outline=LINE + (255,), width=1)
    img.alpha_composite(qframe)
    qr = qr_prepare(QR, 228, 10)
    img.paste(qr.convert("RGB"), (218, 1544))
    d = ImageDraw.Draw(img)

    # 右栏文字（在卡片内垂直居中，与二维码对齐）
    tx = 508
    d.text((tx, 1548), "扫码填写邮箱", font=f_qrh, fill=INK)
    d.text((tx, 1586), "加入测试名单", font=f_qrh, fill=INK)
    for i, line in enumerate(["填完等我们开通，", "开通后会邮件通知您，", "一般十二小时以内"]):
        d.text((tx, 1638 + i * 30), line, font=f_qrb, fill=INK_SOFT)
    d.text((tx, 1740), "名额有限 · 先到先得", font=f_tiny, fill=RUST)

    # ── 底部 ──
    ctext(d, 540, 1802, "本站：jiuyoumap.top", f_site, INK_SOFT)
    ctext(d, 540, 1836, "非官方同人项目 · 与深蓝互动无关 · 测试期数据可能重置", f_tiny, INK_SOFT)

    rgb = img.convert("RGB")
    rgb.save(OUT_PNG, "PNG")
    rgb.save(os.path.splitext(OUT_PNG)[0] + ".jpg", "JPEG", quality=94,
             subsampling=0, optimize=True)
    print("saved:", OUT_PNG, rgb.size)


if __name__ == "__main__":
    main()
