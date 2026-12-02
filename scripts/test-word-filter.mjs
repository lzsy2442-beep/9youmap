// 敏感词过滤：接口层验证（留言 / 签名 / 昵称 / 地点备注）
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
const isBlocked = (r) => r.status === 400 && r.data && r.data.error && r.data.error.code === 'blocked_content';

const run = async () => {
  const stamp = Date.now() % 100000;
  const aEmail = `wf${stamp}@9you.test`;
  const bEmail = `wg${stamp}@9you.test`;

  // 昵称命中 → 注册时就该被拦
  const badName = await call('/api/auth/verify', {
    method: 'POST',
    body: { email: `wx${stamp}@9you.test`, code: '000000' }
  });
  // （验证码不对会先返回 code_missing / code_wrong，这里只做占位，真正的昵称校验在 PATCH 里）

  const cookieA = await login(aEmail, { nickname: '测试甲' + stamp, serverKey: 'official', cityCode: '110000' });
  const cookieB = await login(bEmail, { nickname: '测试乙' + stamp, serverKey: 'official', cityCode: '110000' });

  // 1. 签名含违规词
  const r1 = await call('/api/me', { method: 'PATCH', cookie: cookieA, body: { bio: '想找同好，顺便推个博彩网站' } });
  check('签名含「博彩」被拦', isBlocked(r1), `status=${r1.status} ${r1.data && r1.data.error && r1.data.error.code}`);

  // 2. 正常签名可以保存
  const r2 = await call('/api/me', { method: 'PATCH', cookie: cookieA, body: { bio: '想找同服的司辰一起打伞' } });
  check('正常签名可保存', r2.status === 200);

  // 3. 昵称含违规词
  const r3 = await call('/api/me', { method: 'PATCH', cookie: cookieA, body: { nickname: '冰毒代购' } });
  check('昵称含「冰毒」被拦', isBlocked(r3));

  // 4. 地点备注含违规词
  await call('/api/consents', { method: 'POST', cookie: cookieA, body: { type: 'location', action: 'agree' } });
  const r4 = await call('/api/map/place', {
    method: 'POST', cookie: cookieA,
    body: { lat: 30.5, lng: 114.3, kind: 'umbrella', label: '私彩下注点' }
  });
  check('地点备注含「私彩」被拦', isBlocked(r4));

  // 5. 正常地点可以放
  const r5 = await call('/api/map/place', {
    method: 'POST', cookie: cookieA,
    body: { lat: 30.51, lng: 114.31, kind: 'umbrella', label: '光谷' }
  });
  check('正常地点可放置', r5.status === 200);
  const markerId = r5.data && r5.data.marker && r5.data.marker.id;

  // 6. 留言含违规词（拆字规避）
  const r6 = await call('/api/touch', {
    method: 'POST', cookie: cookieB,
    body: { markerId, kind: 'knock', note: '加 我 微 信 ， 赌 博 稳 赚' }
  });
  check('留言拆字规避仍被拦', isBlocked(r6), `status=${r6.status}`);

  // 7. 正常留言可以发
  const r7 = await call('/api/touch', {
    method: 'POST', cookie: cookieB,
    body: { markerId, kind: 'knock', note: '你好，我也是官服的' }
  });
  check('正常留言可发送', r7.status === 200);

  // 8. 全角 + 符号规避
  const r8 = await call('/api/touch', {
    method: 'POST', cookie: cookieB,
    body: { markerId, kind: 'give', note: 'ＱＱ１２３ 色-情-网-站' }
  });
  check('全角/符号规避仍被拦', isBlocked(r8));

  console.log(`\n通过 ${pass.length} 项，失败 ${fail.length} 项`);
  if (fail.length) { fail.forEach((f) => console.log(' - ' + f)); process.exitCode = 1; }
};

run().catch((e) => { console.error('测试中断：', e.message); process.exitCode = 1; });
