// 测试：雷达半径（默认 150 / 稀疏省份 300）
import { radarRadiusKm } from '../server/radar.js';

const pass = [], fail = [];
const check = (n, ok, extra = '') => { (ok ? pass : fail).push(n); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${extra ? '  ' + extra : ''}`); };

// ── 单元：半径函数 ──
check('默认 150（北京）', radarRadiusKm(39.9, 116.4, '11') === 150, `got ${radarRadiusKm(39.9, 116.4, '11')}`);
check('新疆 300（按省份）', radarRadiusKm(43.8, 87.6, '65') === 300, `got ${radarRadiusKm(43.8, 87.6, '65')}`);
check('西藏 300（按省份）', radarRadiusKm(29.6, 91.1, '54') === 300);
check('甘肃 300（按省份）', radarRadiusKm(36.0, 103.8, '62') === 300);
check('青海 300（按省份）', radarRadiusKm(36.6, 101.8, '63') === 300);
check('无省份但坐标在新疆 → 300', radarRadiusKm(43.8, 87.6, '') === 300);
check('无省份但坐标在西藏 → 300', radarRadiusKm(29.6, 91.1, '') === 300);
check('无省份坐标在广东 → 150', radarRadiusKm(23.1, 113.3, '') === 150);
check('省份代码写错（99）→ 按坐标判', radarRadiusKm(23.1, 113.3, '99') === 150);
check('省份代码带后续位（650100）→ 300', radarRadiusKm(0, 0, '650100') === 300);

// ── 接口：返回 radiusKm ──
const BASE = 'http://127.0.0.1:3000';
async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.getSetCookie ? res.headers.getSetCookie() : [] };
}

const run = async () => {
  const beijing = await call('/api/map/around?lat=39.9&lng=116.4&server=all&province=11');
  check('接口：北京返回 150', beijing.data.radiusKm === 150, `radius=${beijing.data.radiusKm}`);

  const xinjiang = await call('/api/map/around?lat=43.8&lng=87.6&server=all&province=65');
  check('接口：新疆返回 300', xinjiang.data.radiusKm === 300, `radius=${xinjiang.data.radiusKm}`);

  const noProvXj = await call('/api/map/around?lat=43.8&lng=87.6&server=all');
  check('接口：新疆坐标（无省份参数）返回 300', noProvXj.data.radiusKm === 300, `radius=${noProvXj.data.radiusKm}`);

  const guangdong = await call('/api/map/around?lat=23.1&lng=113.3&server=all');
  check('接口：广东坐标返回 150', guangdong.data.radiusKm === 150, `radius=${guangdong.data.radiusKm}`);

  console.log(`\n通过 ${pass.length} 项，失败 ${fail.length} 项`);
  if (fail.length) { fail.forEach((f) => console.log(' - ' + f)); process.exitCode = 1; }
};

run().catch((e) => { console.error('测试中断：', e.message); process.exitCode = 1; });
