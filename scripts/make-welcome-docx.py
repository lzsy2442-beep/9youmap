#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成《9友地图 · 测试服说明》Word 文档"""

import os

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

BRASS = RGBColor(0xB0, 0x8A, 0x4F)
INK = RGBColor(0x2C, 0x24, 0x1A)
SOFT = RGBColor(0x5C, 0x4E, 0x3A)
FAINT = RGBColor(0x8A, 0x7A, 0x60)
RUST = RGBColor(0x8C, 0x3B, 0x2B)

SERIF = "宋体"
SANS = "微软雅黑"


def set_font(run, name, size, color=None, bold=False):
    run.font.name = name
    run.font.size = Pt(size)
    run.bold = bold
    if color is not None:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:eastAsia"), name)
    rfonts.set(qn("w:ascii"), name)
    rfonts.set(qn("w:hAnsi"), name)


def para(doc, text="", font=SERIF, size=10.5, color=INK, bold=False,
         space_before=0, space_after=6, line=1.6, align=None, indent=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    pf.line_spacing = line
    if align is not None:
        p.alignment = align
    if indent is not None:
        pf.left_indent = Cm(indent)
    if text:
        set_font(p.add_run(text), font, size, color, bold)
    return p


def rule(doc, color="B9A57E", size=6):
    """一条细横线"""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(10)
    ppr = p._p.get_or_add_pPr()
    pbdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), "1")
    bottom.set(qn("w:color"), color)
    pbdr.append(bottom)
    ppr.append(pbdr)


def heading(doc, num, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    set_font(p.add_run(f"{num}   "), SANS, 11, BRASS, True)
    set_font(p.add_run(text), SANS, 12.5, INK, True)


def bullet(doc, text, bold_prefix=None):
    p = doc.add_paragraph()
    pf = p.paragraph_format
    pf.left_indent = Cm(0.75)
    pf.first_line_indent = Cm(-0.4)
    pf.space_before = Pt(0)
    pf.space_after = Pt(4)
    pf.line_spacing = 1.5
    set_font(p.add_run("· "), SERIF, 10.5, BRASS, True)
    if bold_prefix:
        set_font(p.add_run(bold_prefix), SANS, 10.5, INK, True)
    set_font(p.add_run(text), SERIF, 10.5, SOFT)


def build(path):
    doc = Document()

    # 页边距
    for s in doc.sections:
        s.top_margin = Cm(2.2)
        s.bottom_margin = Cm(2.2)
        s.left_margin = Cm(2.6)
        s.right_margin = Cm(2.6)

    # 默认样式
    normal = doc.styles["Normal"]
    normal.font.name = SERIF
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = INK
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), SERIF)

    # ── 页眉区 ──
    para(doc, "R E V E R S E : 1 9 9 9   ·   非 官 方 同 人 项 目", SANS, 8, BRASS,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=2)
    para(doc, "9友地图", SERIF, 30, INK, True,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_before=6, space_after=2, line=1.2)
    para(doc, "测 试 服 说 明", SANS, 12, SOFT,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=2)
    para(doc, "2026.11.21 — 2026.11.29", SANS, 9, FAINT,
         align=WD_ALIGN_PARAGRAPH.CENTER, space_after=8)
    rule(doc)

    # ── 一句话 ──
    para(doc, "《重返未来：1999》没有公会，官服和渠道服之间也加不了好友。"
              "9友地图做的事很朴素：在世界地图上标出您在哪个城市、在哪个服务器，"
              "只让您看到「真能加成好友」的人。", SERIF, 11, SOFT, line=1.75, space_after=4)

    # ── 一、能做什么 ──
    heading(doc, "01", "上去之后可以做什么")

    items = [
        ("撑伞　", "在地图上点一下您在的位置，选「伞」，确认。每人同时只能有一把伞。"),
        ("雷达　", "列出附近 50 公里内的司辰，同服的人排在最前面、带铜金描边。"),
        ("递伞　", "点对方的伞 → 递伞。对方也向您递伞，才会成为「同伞之交」，"
                 "这时才看得到对方的游戏 UID，去游戏里加好友。"),
        ("金兔子　", "额外的标记，最多 3 个，用来标注常去的另一个地方。"),
        ("天气　", "界面上的雨雪，是按您注册时选的城市真实天气下的。"),
    ]
    for name, desc in items:
        bullet(doc, desc, name)

    # ── 二、隐私 ──
    heading(doc, "02", "关于隐私")
    priv = [
        "坐标默认模糊到约 500 米。这是故意的：让人知道您在哪个城市，但不至于暴露住址。",
        "游戏 UID 默认不公开，只有「同伞之交」且同服时可见。",
        "不收集通讯录、短信、相册、身份证、支付信息，也不读取您的精确定位。",
        "随时可以在「箱子」里关闭位置展示，标记会立刻从地图上消失。",
    ]
    for t in priv:
        bullet(doc, t)

    # ── 三、测试期 ──
    heading(doc, "03", "测试期说明")
    test = [
        "时间：11 月 21 日 — 11 月 29 日。",
        "这是一个测试服，随时可能调整规则，数据也有可能被清空。",
        "现在还在调试阶段，遇到报错、卡住、或哪里用着别扭，请直接回信告诉我。",
        "反馈时如果能带上截图和您用的设备（手机型号 / 电脑浏览器），会帮上大忙。",
    ]
    for t in test:
        bullet(doc, t)

    # ── 四、约定 ──
    heading(doc, "04", "几点约定")
    rules = [
        "不要标注别人的位置、住址、行程。",
        "不要发布联系方式、广告、诈骗信息。",
        "发现不合适的内容，点那把伞右下角的「举报」。",
    ]
    for t in rules:
        bullet(doc, t)

    # ── 入口 ──
    heading(doc, "05", "入口")
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(4)
    set_font(p.add_run("https://jiuyoumap.top"), SANS, 15, BRASS, True)

    para(doc, "用手机浏览器打开即可，不需要下载任何东西。",
         SANS, 9, FAINT, align=WD_ALIGN_PARAGRAPH.CENTER, space_after=10)

    rule(doc)
    para(doc, "本站是非官方同人项目，与《重返未来：1999》的开发商深蓝互动没有任何关系。"
              "底图数据来自天地图（国家地理信息公共服务平台）。",
         SERIF, 8.5, FAINT, align=WD_ALIGN_PARAGRAPH.CENTER, line=1.5)

    para(doc, "遇到任何问题，直接回复这封邮件即可。",
         SANS, 9, SOFT, align=WD_ALIGN_PARAGRAPH.CENTER, space_before=10)

    doc.save(path)
    print("已生成:", path)


if __name__ == "__main__":
    out = r"E:\9友地图\out\9友地图-测试服说明.docx"
    os.makedirs(os.path.dirname(out), exist_ok=True)
    build(out)
