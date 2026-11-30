// 雷达搜索半径
//
// 默认 150 公里；人口稀疏的省份（新疆 / 西藏 / 甘肃 / 青海）放宽到 300 公里，
// 否则这些地方几乎永远搜不到人。
//
// 判定顺序：
//   1. 先看前端传来的省级行政区代码（来自用户注册时选的城市）
//   2. 再按地图中心点是否落在稀疏省份的粗边界内（覆盖游客和拖动地图的情况）
//   3. 都不满足就用默认值

export const RADAR_RADIUS_DEFAULT = 150;
export const RADAR_RADIUS_SPARSE = 300;

/** 人口稀疏、需要更大搜索范围的省级行政区代码 */
export const SPARSE_PROVINCES = new Set(['65', '54', '62', '63']);

/** 稀疏省份的粗边界（含少量外扩，宁大勿小） */
export const SPARSE_BOXES = [
  { code: '65', name: '新疆', minLat: 34.0, maxLat: 49.5, minLng: 73.0, maxLng: 96.8 },
  { code: '54', name: '西藏', minLat: 26.5, maxLat: 36.8, minLng: 78.0, maxLng: 99.5 },
  { code: '62', name: '甘肃', minLat: 32.3, maxLat: 43.1, minLng: 92.0, maxLng: 109.0 },
  { code: '63', name: '青海', minLat: 31.3, maxLat: 39.5, minLng: 89.0, maxLng: 103.4 }
];

/**
 * 计算雷达半径（公里）
 * @param {number} lat 地图中心纬度
 * @param {number} lng 地图中心经度
 * @param {string} [provinceCode] 省级行政区代码，如 '65'
 */
export function radarRadiusKm(lat, lng, provinceCode) {
  const code = String(provinceCode || '').slice(0, 2);
  if (SPARSE_PROVINCES.has(code)) return RADAR_RADIUS_SPARSE;

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    for (const box of SPARSE_BOXES) {
      if (lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng) {
        return RADAR_RADIUS_SPARSE;
      }
    }
  }
  return RADAR_RADIUS_DEFAULT;
}
