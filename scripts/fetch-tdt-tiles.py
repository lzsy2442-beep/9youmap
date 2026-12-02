#!/usr/bin/env python3
"""把天地图瓦片抓到本地，供设计原型离线使用（只在出效果图时跑一次）。

用法：
    python scripts/fetch-tdt-tiles.py

天地图的浏览器端 Key 会校验 Referer，必须用**白名单里的域名**去请求，
否则一律 403（"已禁止"）。默认读环境变量，其次用下面的常量：
    TDT_TK   —— 应用 Key
    TDT_REF  —— 白名单域名，例如 https://jiuyoumap.top/

抓下来的瓦片落在 design/preview/assets/tdt/{z}/{x}_{y}_{vec|cva}.png，
已被 .gitignore 忽略（不当成源码，也不随仓库发布）。
"""

import math
import os
import urllib.request

TK = os.environ.get("TDT_TK", "fe66986378af3f8ecbe276808919c8b9")
REF = os.environ.get("TDT_REF", "https://jiuyoumap.top/")
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
OUT = os.path.join(os.path.dirname(__file__), "..", "design", "preview", "assets", "tdt")
OUT = os.path.abspath(OUT)

# (zoom, lng0, lng1, lat0, lat1) —— 覆盖原型的三种取景：全国 / 区域 / 雷达
JOBS = [
    (4, 70, 140, 0, 55),
    (5, 73, 136, 15, 50),
    (6, 73, 140, 3, 54),
    (7, 100, 118, 44, 58),
]


def merc(lat):
    s = math.sin(math.radians(max(-85, min(85, lat))))
    return 0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)


def tile_range(z, lng0, lng1, lat0, lat1):
    n = 2 ** z
    return (
        (int((lng0 + 180) / 360 * n), int((lng1 + 180) / 360 * n)),
        (int(merc(lat1) * n), int(merc(lat0) * n)),
    )


def main():
    made = skipped = failed = 0
    for z, lng0, lng1, lat0, lat1 in JOBS:
        xs, ys = tile_range(z, lng0, lng1, lat0, lat1)
        folder = os.path.join(OUT, str(z))
        os.makedirs(folder, exist_ok=True)
        for x in range(xs[0], xs[1] + 1):
            for y in range(ys[0], ys[1] + 1):
                for layer in ("vec", "cva"):
                    path = os.path.join(folder, f"{x}_{y}_{layer}.png")
                    if os.path.exists(path) and os.path.getsize(path) > 500:
                        skipped += 1
                        continue
                    url = (
                        f"https://t0.tianditu.gov.cn/{layer}_w/wmts"
                        f"?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER={layer}"
                        f"&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles"
                        f"&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk={TK}"
                    )
                    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": REF})
                    try:
                        data = urllib.request.urlopen(req, timeout=25).read()
                        if len(data) < 200:
                            raise RuntimeError("返回内容过小")
                        with open(path, "wb") as fh:
                            fh.write(data)
                        made += 1
                    except Exception as err:  # noqa: BLE001
                        failed += 1
                        print(f"  ! z{z}/{x}/{y}/{layer}: {err}")
    total_kb = sum(
        os.path.getsize(os.path.join(root, f))
        for root, _, files in os.walk(OUT)
        for f in files
    ) // 1024
    print(f"新增 {made}，已存在 {skipped}，失败 {failed}，合计 {total_kb} KB → {OUT}")


if __name__ == "__main__":
    main()
