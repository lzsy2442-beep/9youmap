// 把本地当前代码同步到 GitHub（lzsy2442-beep/9youmap）
//
// 用法：
//   node scripts/sync-github.mjs --dry     # 只检查 token 和文件清单，不写
//   node scripts/sync-github.mjs           # 真正上传
//
// Token 从 out/gh-token.txt 读取（不要写进代码、不要提交）。

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const OWNER = 'lzsy2442-beep';
const REPO = '9youmap';
const BRANCH = 'main';
const API = 'https://api.github.com';

const DRY = process.argv.includes('--dry');

// ── 读取 token ────────────────────────────────────────────
const tokenPath = join(ROOT, 'out', 'gh-token.txt');
if (!existsSync(tokenPath)) {
  console.error(`找不到 ${tokenPath}\n请把 GitHub token 保存到这个文件里（一行，不要有空格）。`);
  process.exit(1);
}
const TOKEN = readFileSync(tokenPath, 'utf8').trim();
if (!/^(github_pat_|ghp_)/.test(TOKEN)) {
  console.error('token 格式不对：应以 github_pat_ 或 ghp_ 开头');
  process.exit(1);
}

const headers = {
  authorization: `Bearer ${TOKEN}`,
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  'user-agent': '9youmap-sync'
};

// ── 决定要传哪些文件 ─────────────────────────────────────
const KEEP_DIRS = ['public', 'worker', 'server', 'scripts', 'deploy', 'docs/legal'];
const KEEP_FILES = new Set([
  'package.json', 'wrangler.jsonc', 'README.md', '.gitignore', '.npmrc',
  'deploy.cmd', 'DEPLOY.md', 'DESIGN.md', 'pnpm-lock.yaml'
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const wanted = [];
for (const full of walk(ROOT)) {
  const rel = relative(ROOT, full).split(sep).join('/');
  if (rel.startsWith('public/tiles/')) continue;
  if (rel.startsWith('docs/legal/')) { wanted.push(rel); continue; }
  if (/^docs\/[^/]+\.md$/.test(rel)) { wanted.push(rel); continue; }
  if (KEEP_FILES.has(rel)) { wanted.push(rel); continue; }
  if (KEEP_DIRS.some((d) => rel.startsWith(d + '/'))) wanted.push(rel);
}

// 仓库里要删掉的废弃文件
const TO_DELETE = [
  'app.js', 'index.js', 'index.html', 'style.css',
  'legal/01-用户协议.md', 'legal/02-隐私政策.md', 'legal/03-个人信息收集与用途清单.md',
  'legal/04-免责声明.md', 'legal/05-社区规范.md', 'legal/README.md'
];

// ── GitHub 助手 ─────────────────────────────────────────
async function gh(path, opts = {}) {
  const res = await fetch(API + path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

async function getSha(path) {
  const r = await gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}?ref=${BRANCH}`);
  if (r.status === 200 && r.data && r.data.sha) return r.data.sha;
  return null;
}

async function putFile(path, contentBase64, sha) {
  const body = {
    message: `sync: ${path}`,
    content: contentBase64,
    branch: BRANCH
  };
  if (sha) body.sha = sha;
  return gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}`, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
}

async function deleteFile(path, sha) {
  return gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}`, {
    method: 'DELETE',
    body: JSON.stringify({ message: `chore: 删除废弃文件 ${path}`, sha, branch: BRANCH })
  });
}

// ── 主流程 ───────────────────────────────────────────────
const run = async () => {
  console.log(`准备上传 ${wanted.length} 个文件${DRY ? '（dry-run，不写入）' : ''}\n`);

  const me = await gh('/user');
  if (me.status !== 200) {
    console.error(`token 无效或权限不足：HTTP ${me.status}`, me.data && me.data.message);
    process.exit(1);
  }
  console.log(`token 属于：${me.data.login}`);

  const repo = await gh(`/repos/${OWNER}/${REPO}`);
  if (repo.status !== 200) {
    console.error(`读不到仓库：HTTP ${repo.status}`);
    process.exit(1);
  }
  const canPush = repo.data.permissions && repo.data.permissions.push;
  console.log(`仓库：${repo.data.full_name}  push 权限：${canPush}`);
  if (!canPush && !DRY) {
    console.error('token 没有写权限，请确认勾选了 Contents: Read and write');
    process.exit(1);
  }
  console.log('');

  if (DRY) {
    console.log('前 10 个文件：');
    wanted.slice(0, 10).forEach((f) => console.log('  ' + f));
    console.log('\ndry-run 结束，未写入任何内容。');
    return;
  }

  let ok = 0, failed = [];
  for (const rel of wanted) {
    const buf = readFileSync(join(ROOT, rel));
    const b64 = buf.toString('base64');
    let sha = await getSha(rel);
    let r = await putFile(rel, b64, sha);
    if (r.status === 409 && sha) {
      // 冲突：重新取 sha 再试一次
      sha = await getSha(rel);
      r = await putFile(rel, b64, sha);
    }
    if (r.status === 200 || r.status === 201) {
      ok += 1;
      process.stdout.write(`\r已上传 ${ok}/${wanted.length}  ${rel.slice(0, 40).padEnd(40)}`);
    } else {
      failed.push(`${rel} -> HTTP ${r.status} ${r.data && r.data.message}`);
    }
    await new Promise((r2) => setTimeout(r2, 120));
  }
  console.log('\n');

  let del = 0;
  for (const rel of TO_DELETE) {
    const sha = await getSha(rel);
    if (!sha) continue;
    const r = await deleteFile(rel, sha);
    if (r.status === 200) del += 1;
    else failed.push(`删除 ${rel} -> HTTP ${r.status}`);
    await new Promise((r2) => setTimeout(r2, 120));
  }

  console.log(`完成：上传 ${ok} 个，删除 ${del} 个`);
  if (failed.length) {
    console.log(`\n失败 ${failed.length} 项：`);
    failed.slice(0, 20).forEach((f) => console.log('  ' + f));
    process.exitCode = 1;
  }
};

run().catch((e) => { console.error('中断：', e.message); process.exitCode = 1; });
