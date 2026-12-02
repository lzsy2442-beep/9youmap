import cv2
import numpy as np

path = r"E:\9友地图\out\poster-launch-final.png"
img = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
print("读图尺寸:", None if img is None else img.shape)
det = cv2.QRCodeDetector()
data, pts, _ = det.detectAndDecode(img)
print("整图解码结果:", repr(data))
if not data:
    crop = img[1620:1900, 180:430]
    d2, _, _ = det.detectAndDecode(crop)
    print("裁剪区解码:", repr(d2))
