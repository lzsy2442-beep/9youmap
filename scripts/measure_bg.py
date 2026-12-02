from PIL import Image
import numpy as np

bg = Image.open(r"E:\9友地图\out\poster-launch-bg.jpg").convert("RGB").resize((1080, 1920), Image.LANCZOS)
a = np.array(bg).astype(float)
lum = a.mean(axis=2)

# 中央列：定位街景(暗) -> 干净纸面(亮) 的分界
col = lum[:, 540]
print("中央列亮度（y: 亮度）")
for y in range(1350, 1920, 30):
    print(y, round(col[y], 1))

# 找亮度首次持续 > 205 的位置（干净纸面）
bright = lum[:, 400:680].mean(axis=1)
edge = next((y for y in range(1300, 1900) if bright[y] > 205 and bright[y+20] > 205), None)
print("街景下边缘（干净纸面起点）约 y =", edge)

# 干净纸面区左右边框内边界（在 y=1700 处，亮度从亮变暗）
row = lum[1700, :]
xs = np.where(row < 180)[0]
print("y=1700 处暗像素（边框）x 簇：", xs[:10], "...", xs[-10:] if len(xs) else "")
