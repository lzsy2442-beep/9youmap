// 测试：留言举报 + 公告固定五栏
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

async function login(email) {
  const rc = await call('/api/auth/request-code', { method: 'POST', body: { email } });
  if (!rc.data.devCode) throw new Error(`取码失败 ${email}: ${JSON.stringify(rc.data)}`);
  const v = await call('/api/auth/verify', { method: 'POST', body: { email, code: rc.data.devCode } });
  const c = (v.setCookie || []).map((s) => s.split(';')[0]).join('; ');
  if (!c) throw new Error(`登录失败 ${email}`);
  return c;
}

const pass = [], fail = [];
const check = (n, ok, extra = '') => {
  (ok ? pass : fail).push(n);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${extra ? '  ' + extra : ''}`);
};

const run = async () => {
  const db = new DatabaseSync(DB);
  const a = db.prepare('SELECT id FROM users WHERE email = ?').get('1592514917@qq.com');
  const b = db.prepare('SELECT id FROM users WHERE email = ?').get('old@9you.test');

  // 造一条带留言的互动：B → A
  const bMarker = db.prepare('SELECT id FROM markers WHERE user_id = ? LIMIT 1').get(b.id);
  const info = db.prepare('INSERT INTO touches (from_user,to_marker,to_user,kind,note,seen,created_at) VALUES (?,?,?,?,?,0,?)')
    .run(b.id, bMarker ? bMarker.id : 'seed-1', a.id, 'give', '加我微信 abc123 有福利', new Date().toISOString());
  const touchId = Number(info.lastInsertRowid);

  const cookieA = await login('1592514917@qq.com');
  const cookieB = await login('old@9you.test');

  // 1. 收到的互动带 id
  const me = await call('/api/me', { cookie: cookieA });
  const got = (me.data.touches || []).find((t) => t.id === touchId);
  check('收到的互动返回 id（举报要用）', !!got, got ? `id=${got.id}` : '未找到');

  // 2. 收件人可以举报
  const r1 = await call('/api/report', {
    method: 'POST', cookie: cookieA,
    body: { targetType: 'touch', targetId: String(touchId), reason: '广告 / 引流', detail: '留言里发微信号' }
  });
  check('收件人可以举报留言', r1.status === 200, `status=${r1.status}`);

  const row = db.prepare("SELECT target_type, reason, detail FROM reports WHERE target_type='touch' ORDER BY id DESC LIMIT 1").get();
  check('举报落库 target_type=touch', !!row && row.target_type === 'touch', row ? `${row.reason}` : '');

  // 3. 非收件人不能举报
  const r2 = await call('/api/report', {
    method: 'POST', cookie: cookieB,
    body: { targetType: 'touch', targetId: String(touchId), reason: '广告 / 引流' }
  });
  check('非收件人举报被拒绝（403）', r2.status === 403, `status=${r2.status}`);

  // 4. 未登录不能举报
  const r3 = await call('/api/report', {
    method: 'POST', body: { targetType: 'touch', targetId: String(touchId), reason: '广告 / 引流' }
  });
  check('未登录举报被拒绝（401）', r3.status === 401, `status=${r3.status}`);

  // 5. 管理台能看到留言内容与作者
  const admin = await login('old@9you.test');
  const reps = await call('/api/admin/reports', { cookie: admin });
  const hit = (reps.data.reports || []).find((r) => r.target_type === 'touch');
  check('管理台举报带留言内容', !!hit && typeof hit.target_note === 'string' && hit.target_note.includes('abc123'),
    hit ? hit.target_note : '');
  check('管理台举报带留言作者', !!hit && !!hit.note_author, hit ? `作者=${hit.note_author}` : '');

  // 6. 不存在的留言
  const r4 = await call('/api/report', {
    method: 'POST', cookie: cookieA,
    body: { targetType: 'touch', targetId: '99999999', reason: '广告 / 引流' }
  });
  check('举报不存在的留言返回 404', r4.status === 404, `status=${r4.status}`);

  db.close();
  console.log(`\n通过 ${pass.length} 项，失败 ${fail.length} 项`);
  if (fail.length) { fail.forEach((f) => console.log(' - ' + f)); process.exitCode = 1; }
};

run().catch((e) => { console.error('测试中断：', e.message); process.exitCode = 1; });
