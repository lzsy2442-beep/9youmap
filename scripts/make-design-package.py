#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
打包「美术设计元素」给外部模型（豆包等）批量处理。

产物：
    out/design-package/
        00-先读我.md          使用说明
        01-提示词.md          直接粘进豆包的提示词
        02-设计变量.json      颜色/字体/间距等 token
        03-组件清单.md        每个组件：选择器 + 现状 + 可改项
        04-输出格式.md        要求豆包返回的 JSON 结构
        05-样式原文.css       完整 style.css（供参考）
        06-样式原文-admin.css
        07-页面结构.md        页面骨架（地图/侧栏/卡片/弹窗）
    out/design-package.zip
"""

import json
import os
import re
import zipfile

ROOT = r"E:\9友地图"
CSS_DIR = os.path.join(ROOT, "public", "css")
OUT = os.path.join(ROOT, "out", "design-package")
os.makedirs(OUT, exist_ok=True)


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


style_css = read(os.path.join(CSS_DIR, "style.css"))
admin_css = read(os.path.join(CSS_DIR, "admin.css"))

# ── 1. 抽 :root 变量 ───────────────────────────────────────
m = re.search(r":root\s*\{(.+?)\}", style_css, re.S)
tokens = {}
if m:
    for line in m.group(1).splitlines():
        line = line.strip()
        if line.startswith("--") and ":" in line:
            k, v = line.split(":", 1)
            tokens[k.strip()] = v.strip().rstrip(";")
        else:
            val = re.search(r"(--[\w-]+)\s*:\s*([^;]+);", line)
            if val:
                tokens[val.group(1)] = val.group(2).strip()

# ── 2. 组件清单（从真实 CSS 抽取）─────────────────────────
html = read(os.path.join(ROOT, "public", "index.html"))
admin_html = read(os.path.join(ROOT, "public", "admin.html"))
used_classes = set(re.findall(r'class="([^"]+)"', html + admin_html))
used = set()
for chunk in used_classes:
    for c in chunk.split():
        used.add(c)


def parse_rules(css):
    """返回 [(selector, declarations, media)]，跳过注释与 @ 规则头"""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out = []
    depth = 0
    media = ""
    buf = ""
    i = 0
    n = len(css)
    while i < n:
        ch = css[i]
        if ch == "{":
            head = buf.strip()
            buf = ""
            depth += 1
            if head.startswith("@media"):
                media = head
            elif depth > 1:
                pass
            i += 1
            # 读取到匹配的 }
            j = i
            inner = ""
            d = 1
            while j < n and d > 0:
                if css[j] == "{":
                    d += 1
                elif css[j] == "}":
                    d -= 1
                    if d == 0:
                        break
                inner += css[j]
                j += 1
            if depth == 1 and head and not head.startswith("@"):
                out.append((head, inner.strip(), ""))
            elif depth == 2 and media and head and not head.startswith("@"):
                out.append((head, inner.strip(), media))
            i = j + 1
            if d == 0 and depth == 2:
                depth = 1
                media = ""
            elif d == 0:
                depth = 0
            buf = ""
            continue
        if ch == "}":
            depth = max(0, depth - 2)
            if depth == 0:
                media = ""
            buf = ""
            i += 1
            continue
        buf += ch
        i += 1
    return out


rules = parse_rules(style_css)


def class_of(sel):
    m = re.search(r"\.([A-Za-z][\w-]*)", sel)
    return m.group(1) if m else ""


rows = []
seen = set()
for sel, body, media in rules:
    c = class_of(sel)
    if not c or c not in used:
        continue
    key = (sel, media)
    if key in seen:
        continue
    seen.add(key)
    decls = [l.strip().rstrip(";") for l in body.split(";") if l.strip()]
    snippet = "; ".join(decls[:8])
    if len(snippet) > 190:
        snippet = snippet[:190] + "…"
    rows.append((sel, snippet, media))

comp_md = ["# 组件清单（从 style.css 自动抽取）", "",
           f"共 {len(rows)} 条规则，都是页面上真实存在的选择器。",
           "豆包可以从中挑「值得改」的，给出覆盖值；**不要发明新选择器**。", "",
           "| 选择器 | 当前样式 | 生效范围 |",
           "|---|---|---|"]
for sel, snippet, media in rows:
    scope = "全尺寸" if not media else media.replace("@media", "").strip()
    comp_md.append(f"| `{sel.replace('|','\\|')}` | `{snippet.replace('|','\\|')}` | {scope} |")
# ── 3. 设计变量 JSON ──────────────────────────────────────
tokens_json = {
    "说明": "当前站点的设计 token，全部来自 public/css/style.css 的 :root。"
            "改动建议请以这些变量为唯一来源，不要引入新的一次性颜色。",
    "风格约束": {
        "定位": "《重返未来：1999》同人站 · 复古纸面 / 暗金 / 墨色",
        "必须保持": [
            "纸色背景（暖米黄），不要改成纯白或深色主题",
            "衬线中文字体（宋体系）",
            "低饱和配色，暗金 #B08A4F 作为唯一强调色",
            "细线边框与柔和阴影，不要用粗描边、霓虹、渐变玻璃拟态",
        ],
        "禁止": [
            "现代扁平风、Material Design 大圆角按钮",
            "高饱和渐变色（紫蓝渐变等）",
            "纯黑 #000 或纯白 #FFF 大面积使用",
            "阴影堆叠超过两层",
        ],
    },
    "颜色": {k: v for k, v in tokens.items() if k not in ("--serif", "--ease", "--shadow")},
    "阴影": tokens.get("--shadow", ""),
    "字体": tokens.get("--serif", ""),
    "缓动": tokens.get("--ease", ""),
    "间距基准": "4px 网格；常用 4 / 8 / 12 / 16 / 24 / 32",
    "圆角基准": "小元件 6px，卡片 10–14px，标签 999px",
    "断点": {"手机": "≤720px", "平板": "721–1024px", "桌面": ">1024px"},
}

# ── 4. 输出格式 ──────────────────────────────────────────
format_md = """# 输出格式（请严格遵守）

请只返回**一个 JSON 对象**，不要包含解释文字、不要用 Markdown 代码块包裹。

```json
{
  "tokens": {
    "--brass": "#9C7840",
    "--ink-soft": "rgba(44,36,25,0.72)"
  },
  "overrides": [
    {
      "selector": ".notice-head strong",
      "declarations": {
        "font-size": "15px",
        "letter-spacing": "0.02em"
      },
      "why": "标题在米色底上偏细，加大字号并轻微拉开字距更清晰"
    }
  ],
  "notes": [
    "整体的纸面质感建议保持不变"
  ]
}
```

字段说明：

- `tokens`：要修改或新增的 CSS 变量。**key 必须已有或明确新增**，value 是完整的 CSS 值。
- `overrides`：针对具体选择器的补充声明。
  - `selector` 必须是页面上真实存在的选择器（可参考 `03-组件清单.md`）。
  - `declarations` 只能写 CSS 属性，不能写选择器嵌套。
  - `why`：一句话说明理由，中文，20 字以内。
- `notes`：不适合写成代码的整体建议，最多 3 条。

硬性限制：

1. 颜色只用 HEX 或 rgba，不要用 HSL 之外的命名色。
2. 不要改 `--serif`（字体栈）。
3. 不要建议深色模式。
4. `overrides` 最多 15 条，只挑**最值得改**的。
5. 不要输出 JS、不要输出 HTML 结构改动。
"""

# ── 5. 提示词 ────────────────────────────────────────────
prompt = """你是一位擅长「复古印刷 / 档案纸感」视觉的界面设计师。
下面是一个《重返未来：1999》同人地图网站的样式资料。

请以「在不改变整体气质的前提下，提升可读性与精致度」为目标，给出具体的 CSS 修改建议。

重点检查这几类问题：

1. **对比度**：正文/次要文字在纸色背景上是否够清楚（正文至少 4.5:1）。
2. **字号与行高**：中文正文 13–15px、行高 1.6–1.8 更舒服。
3. **间距节奏**：同类元素之间的垂直间距是否统一（以 4px 为基准）。
4. **层级**：标题、正文、注释是否区分得开（靠字号/粗细/颜色，不要靠加粗描边）。
5. **状态**：按钮的悬停、禁用、危险态是否有明确区分。
6. **移动端**：点击目标是否≥44px，边距是否够。

约束（很重要）：

- 这是「9味儿」复古风：纸色 #EFE4CC 底、墨色 #2C2419 字、暗金 #B08A4F 强调。
- **不要**建议改成现代扁平风、深色模式、玻璃拟态、高饱和渐变。
- 不要引入新的字体。
- 每条建议必须能落到具体 CSS 选择器和数值上。

请严格按照 `04-输出格式.md` 里规定的 JSON 结构回答。
"""

# ── 6. 页面结构 ──────────────────────────────────────────
structure = """# 页面结构

## 主页面 index.html

```
body
├─ #map            全屏地图（天地图 WMTS 瓦片 + 自绘标记）
├─ .rail           左侧竖排导航：地图 / 雷达 / 公告 / 箱子 / 条款
├─ .dock           底部工具栏（移动端）
├─ .overlay        遮罩层（登录、卡片弹窗的容器）
│   └─ .card
│       ├─ .card-head   标题栏（标题 + 关闭）
│       └─ .card-body   内容区（滚动）
└─ .foot           页脚（非官方声明 + 审图号）
```

## 关键交互状态

- **未登录**：右侧显示「登录」按钮，点击弹卡片（两步：填资料 → 验证码）。
- **已登录**：右上角头像，点击进「箱子」面板。
- **面板**：从右侧滑出，含「同伞之交 / 有人敲过您 / 个性签名 / 使用指南」。
- **公告**：卡片形式列出，每条含标题、级别标签、时间、正文（可含图片）。

## 管理台 admin.html

```
.admin-topbar   顶栏（标题 + 角色 + 返回地图）
.admin-tabs     标签：概览 / 公告 / 用户 / 标记 / 举报 / 白名单
.admin-main     内容区（表格、表单、统计卡片）
```

## 响应式：两套布局（重要）

PC 和手机**不是同一套排版**，给建议时必须同时考虑。

| 特性 | 桌面（>720px） | 手机（≤720px） |
|---|---|---|
| 导航 `.rail` | 左侧竖排，居中偏上 | **底部横排**，`bottom:108px` |
| 面板 `.panel` | 右侧滑出，宽 300–460px | **底部抽屉**，全宽，`max-height:46vh` |
| 品牌副标题 `.brand-sub` | 显示 | 隐藏 |
| 字号 | 基准 | 整体缩小约 10–15% |
| 安全区 | 无 | `env(safe-area-inset-*)` |
| 底部工具 `.dock` | `bottom:52px` | `bottom:44px` |

断点：`520px` / `720px` / `820px` / `380px` / 横屏 `(orientation:landscape) and (max-height:520px)`。

改任何组件时，**两套布局都要验证**，否则容易一边好看一边塌。

## 视觉关键词

复古档案、纸张、暗金、雨、伞、旧票根、手写批注、印刷网点。
"""

# ── 写文件 ───────────────────────────────────────────────
readme = """# 设计素材包 · 使用说明

这个包里是把站点美术拆出来的全部素材，用来交给外部模型（豆包等）批量给建议。

## 怎么用

1. 打开 **01-提示词.md**，全文复制。
2. 一起发给豆包，并附上：
   - **02-设计变量.json**
   - **03-组件清单.md**
   - **04-输出格式.md**
3. 如果豆包支持图片，再附上一两张页面截图，效果更好。
4. 把它的回答**原样**发回给我（不要自己改格式）。

## 文件说明

| 文件 | 作用 |
|---|---|
| 01-提示词.md | 要发给模型的话 |
| 02-设计变量.json | 当前配色、字体、间距、禁忌 |
| 03-组件清单.md | 每个组件的选择器和现状 |
| 04-输出格式.md | 要求模型返回的 JSON 结构 |
| 05-样式原文.css | 完整样式表（可直接贴，可能超出上下文） |
| 06-样式原文-admin.css | 管理台样式 |
| 07-页面结构.md | 页面骨架与交互状态 |

## 拿到结果之后

发我 JSON，我会：
1. 逐条核对选择器是否存在、数值是否合理；
2. 不合理的（比如建议改深色模式）直接驳回；
3. 合理的合并成一次 CSS 改动，改完给您截图对比。

## 提醒

- 模型给的建议经常「正确但无用」（比如「增加呼吸感」），**只接受带具体数值的**。
- 如果它只肯给散文不谈 JSON，说明提示词被截断了，减少附件重试。
"""

files = {
    "00-先读我.md": readme,
    "01-提示词.md": prompt,
    "02-设计变量.json": json.dumps(tokens_json, ensure_ascii=False, indent=2),
    "03-组件清单.md": "\n".join(comp_md) + "\n",
    "04-输出格式.md": format_md,
    "05-样式原文.css": style_css,
    "06-样式原文-admin.css": admin_css,
    "07-页面结构.md": structure,
}

for name, content in files.items():
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(content)

zip_path = os.path.join(ROOT, "out", "design-package.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in files:
        z.write(os.path.join(OUT, name), name)

print("已生成目录:", OUT)
print("已生成压缩包:", zip_path, os.path.getsize(zip_path), "字节")
print("token 数量:", len(tokens_json["颜色"]))

# ── 额外：合并成一份可直接粘贴的纯文本 ─────────────────────
merged = []
order = [
    ("00-先读我.md", None),
    ("01-提示词.md", "以下是提示词"),
    ("02-设计变量.json", "以下是设计变量"),
    ("03-组件清单.md", "以下是组件清单"),
    ("04-输出格式.md", "以下是输出格式要求"),
    ("07-页面结构.md", "以下是页面结构"),
]
for name, label in order:
    if label:
        merged.append("\n" + "=" * 60 + f"\n【{label}】\n" + "=" * 60 + "\n")
    merged.append(files[name])

all_path = os.path.join(OUT, "ALL-合并版.txt")
with open(all_path, "w", encoding="utf-8") as f:
    f.write("".join(merged))
print("已生成合并版:", all_path, os.path.getsize(all_path), "字节")

with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in files:
        z.write(os.path.join(OUT, name), name)
    z.write(all_path, "ALL-合并版.txt")
print("压缩包已更新:", os.path.getsize(zip_path), "字节")

# ── 截图说明 + 打包截图 ────────────────────────────────────
shots_dir = os.path.join(OUT, "shots")
shot_readme = """# 截图说明

## 已提供（手机端，900×1600）

| 文件 | 内容 |
|---|---|
| `mobile-map.png` | 主界面：地图、顶部品牌/计数/天气、底部导航、右下缩放控件 |
| `mobile-notices.png` | 公告卡片：置顶标记、级别色、时间、正文（含图片位） |
| `mobile-place-card.png` | 落点卡片：两选一按钮、输入框、提示区、底部双按钮 |

## 已提供（桌面端，1920×910）

| 文件 | 内容 |
|---|---|
| `pc-map.png` | 主界面：左侧竖排导航、顶部品牌/计数/天气、底部页脚（含条款链接与邮箱） |
| `pc-panel.png` | 「箱子」卡片：用户信息、我的标记列表、同伞之交、有人敲过您、底部双按钮 |
| `pc-admin.png` | 管理台：统计卡片、渠道服分布条形图、用户表格 |

> 管理台用同一套 token，但排版更密（表格为主），可作为「同一设计语言在信息密集场景」的参考。

## 为什么要两种

桌面和手机是**两套布局**（导航位置、面板形态、字号都不同）。
只给一种，模型会给出一半能用、一半塌掉的建议。
"""
with open(os.path.join(OUT, "08-截图说明.md"), "w", encoding="utf-8") as f:
    f.write(shot_readme)

with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in list(files) + ["ALL-合并版.txt", "08-截图说明.md"]:
        z.write(os.path.join(OUT, name), name)
    if os.path.isdir(shots_dir):
        for fn in sorted(os.listdir(shots_dir)):
            if fn.lower().endswith(".png"):
                z.write(os.path.join(shots_dir, fn), "shots/" + fn)
print("压缩包重建:", os.path.getsize(zip_path), "字节")