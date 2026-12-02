// 端到端测试：留言、未读红点、公告分类、管理台字段
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:3000';
const DB_PATH = 'E:\\9友地图\\data\\app.db';

async function call(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return { status: res.status, data, setCookie };
}

async function login(email) {
  const rc = await call('/api/auth/request-code', { method: 'POST', body: { email } });
  const code = rc.data && rc.data.devCode;
  if (!code) throw new Error(`取码失败 ${email}: ${JSON.stringify(rc.data)}`);
  const v = await call('/api/auth/verify', { method: 'POST', body: { email, code } });
  const c = (v.setCookie || []).map((s) => s.split(';')[0]).join('; ');
  if (!c) throw new Error(`登录失败 ${email}: ${JSON.stringify(v.data)}`);
  return c;
}

const pass = [];
const fail = [];
function check(name, ok, extra = '') {
  (ok ? pass : fail).push(name);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
}

const run = async () => {
  const db = new DatabaseSync(DB_PATH);
  const cookieA = await login('1592514917@qq.com');
  const cookieB = await login('old@9you.test');
  console.log('两个账号登录成功\n');

  // ── 1. 递伞/敲伞时带留言 ──
  const feed = await call('/api/map/feed?since=0', { cookie: cookieB });
  const target = (feed.data.markers || []).find((m) => m.nickname !== '小陆');
  if (!target) throw new Error('地图上没有可测试的标记');
  const t = await call('/api/touch', {
    method: 'POST', cookie: cookieB,
    body: { markerId: target.id, kind: 'knock', note: 'QQ 12345678，来找我玩' }
  });
  check('POST /api/touch 带留言返回 200', t.status === 200, `status=${t.status}`);

  const row = db.prepare("SELECT id, note, seen, to_user FROM touches WHERE note LIKE '%12345678%' ORDER BY id DESC LIMIT 1").get();
  check('留言已写入数据库', !!row && row.note.includes('12345678'), row ? row.note : '无记录');
  check('新互动默认未读', !!row && row.seen === 0, row ? `seen=${row.seen}` : '');

  // ── 2. 接收方：未读数 + 箱子里的留言 + 标记已读 ──
  const aUser = db.prepare('SELECT id FROM users WHERE email = ?').get('1592514917@qq.com');
  const bUser = db.prepare('SELECT id FROM users WHERE email = ?').get('old@9you.test');
  const bMarker = db.prepare('SELECT id FROM markers WHERE user_id = ? LIMIT 1').get(bUser.id);
  db.prepare('INSERT INTO touches (from_user,to_marker,to_user,kind,note,seen,created_at) VALUES (?,?,?,?,?,0,?)')
    .run(bUser.id, bMarker ? bMarker.id : 'seed-1', aUser.id, 'give', '留言：加我 QQ 998877', new Date().toISOString());

  const meBefore = await call('/api/me', { cookie: cookieA });
  check('/api/me 返回 unread > 0', meBefore.data.unread > 0, `unread=${meBefore.data.unread}`);
  const hasNote = (meBefore.data.touches || []).some((x) => (x.note || '').includes('998877'));
  check('箱子列表里能看到留言', hasNote);

  const seen = await call('/api/touches/seen', { method: 'POST', cookie: cookieA });
  check('POST /api/touches/seen 返回 200', seen.status === 200);
  const meAfter = await call('/api/me', { cookie: cookieA });
  check('标记已读后 unread = 0', meAfter.data.unread === 0, `unread=${meAfter.data.unread}`);

  // ── 3. 公告分类 ──
  const admin = await login('old@9you.test');
  const n1 = await call('/api/admin/notices', {
    method: 'POST', cookie: admin,
    body: { title: '分类测试·维护', body: '测试正文', level: 'info', category: 'maintenance' }
  });
  check('发布维护公告 200', n1.status === 200);
  check('公告存下 category=maintenance', !!n1.data.notice && n1.data.notice.category === 'maintenance',
    n1.data.notice ? `category=${n1.data.notice.category}` : '');
  const list = await call('/api/notices');
  const cats = [...new Set((list.data.notices || []).map((n) => n.category))];
  check('公告列表返回 category', cats.includes('maintenance'), `分类=${cats.join('/')}`);

  const n2 = await call('/api/admin/notices', {
    method: 'POST', cookie: admin,
    body: { title: '分类测试·非法', body: '正文', category: 'hacker' }
  });
  check('非法分类回退为 notice', !!n2.data.notice && n2.data.notice.category === 'notice',
    n2.data.notice ? `category=${n2.data.notice.category}` : '');

  // ── 4. 管理台字段 ──
  const users = await call('/api/admin/users?page=1', { cookie: admin });
  const u0 = (users.data.rows || [])[0];
  check('管理台用户列表含邮箱', !!u0 && typeof u0.email === 'string', u0 ? `email=${u0.email}` : '');
  const markers = await call('/api/admin/markers?page=1', { cookie: admin });
  const m0 = (markers.data.rows || [])[0];
  check('管理台标记列表含经纬度（供传送）', !!m0 && typeof m0.lat === 'number' && typeof m0.lng === 'number',
    m0 ? `${m0.lat},${m0.lng}` : '');

  db.close();
  console.log(`\n通过 ${pass.length} 项，失败 ${fail.length} 项`);
  if (fail.length) { console.log('失败项：'); fail.forEach((f) => console.log(' - ' + f)); process.exitCode = 1; }
};

run().catch((e) => { console.error('测试中断：', e.message); process.exitCode = 1; });
