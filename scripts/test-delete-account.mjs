// 测试：注销账号
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:3000';
const DB = 'E:\\9友地图\\data\\app.db';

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
async function login(email, profile) {
  const rc = await call('/api/auth/request-code', { method: 'POST', body: { email } });
  if (!rc.data.devCode) throw new Error(`取码失败 ${email}: ${JSON.stringify(rc.data)}`);
  const body = { email, code: rc.data.devCode };
  if (profile) Object.assign(body, profile, { consents: { terms: true, privacy: true, age14: true } });
  const v = await call('/api/auth/verify', { method: 'POST', body });
  const c = (v.setCookie || []).map((s) => s.split(';')[0]).join('; ');
  if (!c) throw new Error(`登录失败 ${email}: ${JSON.stringify(v.data)}`);
  return c;
}

const pass = [], fail = [];
const check = (n, ok, extra = '') => { (ok ? pass : fail).push(n); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${extra ? '  ' + extra : ''}`); };

const run = async () => {
  const db = new DatabaseSync(DB);
  const email = `del${Date.now() % 100000}@9you.test`;

  const cookie = await login(email, { nickname: '待注销' + (Date.now() % 1000), serverKey: 'official', cityCode: '110000' });
  const me = await call('/api/me', { cookie });
  const uid = me.data.user.id;
  check('新账号登录成功', me.status === 200, `id=${uid.slice(0, 8)}`);

  // 放一把伞
  await call('/api/consents', { method: 'POST', cookie, body: { type: 'location', action: 'agree' } });
  const place = await call('/api/map/place', { method: 'POST', cookie, body: { lat: 31.23, lng: 121.47, kind: 'umbrella', label: '注销测试' } });
  check('放伞成功', place.status === 200);

  // 错误确认词
  const bad = await call('/api/me', { method: 'DELETE', cookie, body: { confirm: 'delete' } });
  check('确认词不对时拒绝（400）', bad.status === 400, `status=${bad.status}`);

  // 数据还在
  const still = db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(uid).n;
  check('被拒绝时账号仍在', still === 1);

  // 正确确认
  const ok = await call('/api/me', { method: 'DELETE', cookie, body: { confirm: '注销' } });
  check('注销成功（200）', ok.status === 200, `status=${ok.status}`);

  const users = db.prepare('SELECT COUNT(*) AS n FROM users WHERE id = ?').get(uid).n;
  const markers = db.prepare('SELECT COUNT(*) AS n FROM markers WHERE user_id = ?').get(uid).n;
  const touches = db.prepare('SELECT COUNT(*) AS n FROM touches WHERE from_user = ? OR to_user = ?').get(uid, uid).n;
  const friends = db.prepare('SELECT COUNT(*) AS n FROM friends WHERE a = ? OR b = ?').get(uid, uid).n;
  check('账号已删除', users === 0);
  check('标记已删除', markers === 0);
  check('互动已删除', touches === 0);
  check('好友关系已删除', friends === 0);

  // 注销后旧 cookie 失效
  const after = await call('/api/me', { cookie });
  check('注销后接口返回 401', after.status === 401, `status=${after.status}`);

  // 同一邮箱可以重新注册
  const again = await login(email, { nickname: '重注册' + (Date.now() % 1000), serverKey: 'official', cityCode: '110000' });
  check('同一邮箱可重新注册', !!again);

  db.close();
  console.log(`\n通过 ${pass.length} 项，失败 ${fail.length} 项`);
  if (fail.length) { fail.forEach((f) => console.log(' - ' + f)); process.exitCode = 1; }
};

run().catch((e) => { console.error('测试中断：', e.message); process.exitCode = 1; });
