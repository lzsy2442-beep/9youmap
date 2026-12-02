#!/usr/bin/env node
// 打包部署目录：把 public/ 拷到 dist/，但不带本地瓦片缓存。
//
// 为什么需要这一步：wrangler 的 assets.directory 指向 ./public 时，
// 会把整个目录都上传——public/tiles 里有 1100 多块天地图瓦片（约 6MB），
// 既没用（线上直连天地图）又拖慢部署、还可能触发版权问题。
//
// 用法：
//   node scripts/prep-deploy.mjs          # 生成 dist/
//   wrangler deploy                       # 配好 assets.directory = "./dist"
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'public');
const OUT = join(ROOT, 'dist');

// 这些目录不进部署包
const EXCLUDE = new Set(['tiles']);

function walk(dir) {
  let bytes = 0;
  let files = 0;
  for (const name of readdirSync(dir)) {
    if (EXCLUDE.has(name) || name.startsWith('_')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      const sub = walk(full);
      bytes += sub.bytes;
      files += sub.files;
    } else {
      bytes += st.size;
      files += 1;
    }
  }
  return { bytes, files };
}

if (!existsSync(SRC)) {
  console.error(`找不到 ${SRC}`);
  process.exit(1);
}

if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const name of readdirSync(SRC)) {
  if (EXCLUDE.has(name) || name.startsWith('_')) {
    console.log(`跳过 ${name}/（本地瓦片缓存，线上不用）`);
    continue;
  }
  cpSync(join(SRC, name), join(OUT, name), { recursive: true });
}

const { bytes, files } = walk(OUT);
console.log(`dist/ 就绪：${files} 个文件，${(bytes / 1024 / 1024).toFixed(2)} MB`);
console.log('下一步：wrangler deploy（wrangler.toml 里 assets.directory 指向 ./dist）');
