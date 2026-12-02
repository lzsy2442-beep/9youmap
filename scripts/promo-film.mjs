#!/usr/bin/env node
// 「大字 + 浮窗」风格的横版宣传片：分镜是 promo-scenes.py 生成的 3840×2160 PNG，
// 这里给每段加缓慢推拉、段间用不同的转场，最后铺配乐。
// 用法：node scripts/promo-film.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FF = join(ROOT, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe');
const DIR = join(ROOT, 'out', 'promo');
if (!existsSync(FF)) throw new Error('缺少 ffmpeg-static');

const FPS = 30;
const clips = [
  { src: 'scene-1-hook.png',     dur: 3.2, zoom: 'in'  },
  { src: 'scene-2-daynight.png', dur: 3.2, zoom: 'out' },
  { src: 'scene-3-radar.png',    dur: 3.2, zoom: 'in'  },
  { src: 'scene-4-umbrella.png', dur: 3.2, zoom: 'out' },
  { src: 'scene-5-mobile.png',   dur: 3.2, zoom: 'in'  },
  { src: 'scene-6-end.png',      dur: 3.2, zoom: 'out' },
];
const XF = 0.4;
const transitions = ['fade', 'slideleft', 'fade', 'wipeleft', 'fade'];

function run(args) {
  try {
    execFileSync(FF, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    process.stdout.write('.');
  } catch (err) {
    console.error('\nFFMPEG 失败：\n' + (err.stderr ? err.stderr.toString('utf8') : String(err)).split('\n').slice(-14).join('\n'));
    throw err;
  }
}

// ── 每段：4K 素材 → 1080p，缓慢推拉 ─────────────────────────
const segs = [];
clips.forEach((c, i) => {
  const out = join(DIR, `film${i}.mp4`);
  const frames = Math.round(c.dur * FPS);
  const z = c.zoom === 'in'
    ? `min(1.001,1.06-0.06*on/${frames})`   // 1.06 → 1.00，缓慢收
    : `min(1.06,1.0+0.06*on/${frames})`;    // 1.00 → 1.06，缓慢推
  const zp = [
    'scale=2400:1350',
    `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1920x1080:fps=${FPS}`,
    'format=yuv420p',
  ].join(',');
  run([
    '-y', '-loop', '1', '-i', join(DIR, c.src),
    '-t', String(c.dur), '-vf', zp,
    '-r', String(FPS), '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
    out,
  ]);
  segs.push(out);
});

// ── 拼接：转场各不相同，但不花哨 ────────────────────────────
let chain = '';
let offset = clips[0].dur - XF;
let prev = '[0:v]';
for (let i = 1; i < segs.length; i++) {
  const outLabel = i === segs.length - 1 ? '[vout]' : `[v${i}]`;
  const t = transitions[i - 1] || 'fade';
  chain += `${prev}[${i}:v]xfade=transition=${t}:duration=${XF}:offset=${offset.toFixed(2)}${outLabel};`;
  prev = outLabel;
  offset += clips[i].dur - XF;
}

const inputs = [];
segs.forEach((s) => inputs.push('-i', s));
inputs.push('-i', join(DIR, 'music.wav'));

const total = offset + XF;
const outFile = join(DIR, '9youmap-film-17s.mp4');
run([
  '-y', ...inputs,
  '-filter_complex', chain.replace(/;$/, ''),
  '-map', '[vout]', '-map', `${segs.length}:a`,
  '-af', `afade=t=in:st=0:d=0.6,afade=t=out:st=${(total - 1.8).toFixed(2)}:d=1.8`,
  '-t', total.toFixed(2),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
  outFile,
]);

console.log('\n完成：', outFile, `${total.toFixed(1)}s`);
