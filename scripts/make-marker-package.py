#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打包「地图标记（伞 / 金兔子）」素材，交给外部模型重绘。"""

import os
import re
import zipfile

ROOT = r"E:\9友地图"
OUT = os.path.join(ROOT, "out", "marker-package")
os.makedirs(OUT, exist_ok=True)


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


map_js = read(os.path.join(ROOT, "public", "js", "map.js"))

# 抓两个绘制函数原文
def grab(name):
    i = map_js.find(f"function {name}(")
    if i < 0:
        return ""
    depth = 0
    j = map_js.find("{", i)
    k = j
    while k < len(map_js):
        if map_js[k] == "{":
            depth += 1
        elif map_js[k] == "}":
            depth -= 1
            if depth == 0:
                break
        k += 1
    return map_js[i:k + 1]


umbrella = grab("drawUmbrella")
rabbit = grab("drawRabbit")

# 调用处与常量
call_ctx = "\n".join(l for l in map_js.splitlines()
                     if "ICON_SCALE" in l or "drawRabbit(ctx" in l or "drawUmbrella(ctx" in l)

code_file = f"""// ── 现状代码（摘自 public/js/map.js，勿改结构，仅供理解）──

// 全局缩放：地图上所有标记的整体大小
const ICON_SCALE = 1.3;

// 调用处（在 _drawOne 里，坐标原点 (0,0) 已平移到标记落点并按 ICON_SCALE 缩放）
if (m.kind === 'rabbit') drawRabbit(ctx, same);
else drawUmbrella(ctx, same ? '#B08A4F' : '#8A7F6D', same);

// ── 伞 ──────────────────────────────────────────────────
{umbrella}

// ── 金兔子 ──────────────────────────────────────────────
{rabbit}
"""

spec = """# 视觉规格

## 它们是什么

地图上每个用户有 1–3 个标记：

- **伞**：主要位置，每人一把
- **金兔子**：附加位置，最多 3 只

两者都画在**同一个 20×20 的画布单位**里，坐标原点 `(0,0)` 是"落点"（贴地那一点），
元素向**上方**生长（y 为负）。

## 尺寸与绘制环境

| 项 | 值 |
|---|---|
| 逻辑尺寸 | 约 20 × 20 单位（高约 20，宽约 16） |
| 实际屏幕大小 | 约 24–28 px（手机）/ 26–30 px（桌面） |
| 缩放 | 外层统一 `ICON_SCALE = 1.3`，函数内不要再自行缩放 |
| 设备像素比 | 已由 canvas 处理，函数内写逻辑尺寸即可 |

## 两种状态（必须都好看）

| 状态 | 含义 | 配色 |
|---|---|---|
| `strong = true` | **同服**（能加好友） | 伞 `#B08A4F` 暗金；兔子金黄渐变 `#F7DFA6 → #DDB268 → #A0702C` |
| `strong = false` | 非同服 | 伞 `#8A7F6D` 灰褐；兔子灰陶渐变 `#D2C9B6 → #A79C88 → #7A7163` |

非同服状态**必须明显更暗、更灰**，因为用户靠颜色一眼区分"谁能加好友"。

## 额外的状态标记（不是形状，别画进去）

- 自己：在标记上方 22 单位处画一个小红点（`#8C3B2B`，半径 2.6）——已有代码负责，**不要画**
- 悬停/选中：放大 8%，由外层处理，**不要画**

## 风格约束

- 复古印刷 / 铜牌 / 蚀刻感，与站点整体的纸面暗金调一致
- 线条 0.7–1.2 单位，**不要粗描边**
- 允许 1 个渐变（最多 3 个色标）
- 不允许：投影模糊、外发光、圆角矩形卡片、写实光影、渐变色彩虹

## 辨识度要求（重要）

地图缩小到 24px 时，用户要能一眼分清：

1. 这是伞还是兔子
2. 是同服（金色）还是非同服（灰色）

所以形状轮廓要简洁、剪影要成立，细节不能靠内部小装饰来区分。
"""

fmt = """# 输出格式（严格）

请返回**两个完整的 JavaScript 函数**，直接可替换 `public/js/map.js` 里的同名函数。
用 ```js 代码块包裹，不要输出其他解释性文字（设计说明放在代码块**之后**，单独一段）。

## 可用 API（只能用这些）

```
ctx.save() / ctx.restore()
ctx.beginPath() / ctx.closePath()
ctx.moveTo(x, y)
ctx.lineTo(x, y)
ctx.quadraticCurveTo(cx, cy, x, y)
ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x, y)
ctx.arc(x, y, r, start, end)
ctx.ellipse(x, y, rx, ry, rotation, start, end)
ctx.fill() / ctx.stroke()
ctx.createLinearGradient(x0, y0, x1, y1)  // 返回对象，可 .addColorStop(t, color)
```

可用属性：

```
ctx.fillStyle / ctx.strokeStyle / ctx.lineWidth / ctx.lineJoin / ctx.lineCap
```

**禁止**：`ctx.font`、`ctx.fillText`、`drawImage`、`Path2D`、DOM 操作、任何外部依赖、`Math.random`。

## 函数签名（不可改）

```js
function drawUmbrella(ctx, color, strong) { }
function drawRabbit(ctx, strong) { }
```

- `drawUmbrella` 的 `color` 由调用方传入（`#B08A4F` 或 `#8A7F6D`），**直接用**，不要自己再算颜色
- `drawRabbit` 自己决定两种状态的配色（见视觉规格）
- 两个函数内部都要 `ctx.save()` / `ctx.restore()`，不要污染外部状态
- 坐标范围：x ∈ [-9, 9]，y ∈ [-21, 2]
- 行数：每个函数不超过 70 行

## 设计说明（代码块之后的文字）

用 3–5 句话说明：

1. 改了什么（形状/比例/层次）
2. 为什么这样改更好看
3. 在 24px 下靠什么保持辨识度
"""

prompt = """你是一位擅长「复古铜牌 / 蚀刻插画」风格的游戏 UI 图标设计师。

下面是一个《重返未来：1999》同人地图站点上，画在地图上的两种标记：

- **伞**：代表用户的主要位置
- **金兔子**：代表用户的次要位置（游戏里的"独一律"元素）

现在它们是用 Canvas 2D API 直接绘制的（见 `02-现状代码.js`），造型比较朴素。
请你在**保持"能一眼认出是伞 / 是兔子"的前提下**，重新设计这两个图标，让它们更精致、更有质感。

评分标准，按重要性排序：

1. **24px 下的辨识度**（最重要）：缩小后仍能立刻分出伞/兔子，以及同服（金）/非同服（灰）
2. **与站点风格统一**：纸面、暗金、墨线、复古印刷
3. **细节克制**：加的是"结构"（层次、明暗、轮廓），不是"装饰"（小星星、小点点）
4. **代码质量**：路径干净、无冗余、无魔法数字堆砌

请注意：

- 这两个图标会**同时出现在同一张地图上**，风格必须成对统一
- 兔子是"铜牌"质感（有渐变、有厚度感），伞是"线描+填色"，这个差异可以保留，但要让它们看起来像一家人
- 不要画背景圆底、不要画卡片、不要加外框

请严格按照 `04-输出格式.md` 的要求输出。
"""

files = {
    "00-先读我.md": """# 标记重绘素材包

这个包里是地图上「伞」和「金兔子」两个标记的**现状代码 + 视觉规格 + 放大预览图**。

## 怎么用

1. 打开 `01-提示词.md`，全文复制给豆包
2. 附上 `02-现状代码.js`（正文粘贴或附件都行）
3. 附上 `03-视觉规格.md`、`04-输出格式.md`
4. **一定要附上 `markers-10x.png`**（放大 10 倍的现状图，模型看图比看代码准）
5. 把它的回答原样发回来

## 文件说明

| 文件 | 作用 |
|---|---|
| 01-提示词.md | 发给模型的话 |
| 02-现状代码.js | 现在的两个绘制函数（原样） |
| 03-视觉规格.md | 尺寸、两种状态、风格红线、辨识度要求 |
| 04-输出格式.md | 要求它返回的 JS 代码规范 |
| markers-10x.png | 现状放大图（伞同服/非同服、兔同服/非同服） |

## 拿到结果之后

我会：
1. 逐条检查是否只用允许的 API
2. 检查坐标是否越界、是否有硬编码问题
3. **用同一个渲染器画出新图标**，和现状并排对比给您看
4. 确认无误再替换 map.js
""",
    "01-提示词.md": prompt,
    "02-现状代码.js": code_file,
    "03-视觉规格.md": spec,
    "04-输出格式.md": fmt,
}

for name, content in files.items():
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        f.write(content)

zip_path = os.path.join(ROOT, "out", "marker-package.zip")
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    for name in list(files) + ["markers-10x.png"]:
        p = os.path.join(OUT, name)
        if os.path.exists(p):
            z.write(p, name)

print("已生成:", OUT)
print("压缩包:", zip_path, os.path.getsize(zip_path), "字节")
print("伞函数行数:", len(umbrella.splitlines()), "兔子函数行数:", len(rabbit.splitlines()))
