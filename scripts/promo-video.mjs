#!/usr/bin/env node
// 15 秒宣传片：把网页截图做成缓慢推拉的镜头，配字幕，最后接片尾卡。
// 用法：node scripts/promo-video.mjs
// 依赖：node_modules/ffmpeg-static/ffmpeg.exe（pnpm add -D ffmpeg-static 后要跑一次它的 install.js）
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FF = join(ROOT, 'node_modules', 'ffmpeg-static', 'ffmpeg.exe');
const DIR = join(ROOT, 'out', 'promo');
// ffmpeg 打不开带中文的路径，先把字体复制到纯 ASCII 的临时目录
const FONT_DIR = join(tmpdir(), 'jrpromo');
mkdirSync(FONT_DIR, { recursive: true });
const FONT_SRC = join(ROOT, 'docs', 'assets', 'fonts', 'SourceHanSerifCN-Regular.otf');
const FONT_RAW = join(FONT_DIR, 'serif.otf');
copyFileSync(FONT_SRC, FONT_RAW);
// 滤镜参数里 Windows 路径的冒号要转义，反斜杠换成正斜杠
const FONT = FONT_RAW.replace(/\\/g, '/').replace(/:/g, '\\:');
if (!existsSync(FF)) throw new Error('缺少 ffmpeg：pnpm add -D ffmpeg-static && node node_modules/ffmpeg-static/install.js');

mkdirSync(DIR, { recursive: true });
const FPS = 30;

function run(args) {
  try {
    execFileSync(FF, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    process.stdout.write('.');
  } catch (err) {
    const msg = err.stderr ? err.stderr.toString('utf8') : String(err);
    console.error('\nFFMPEG 失败：\n' + msg.split('\n').slice(-18).join('\n'));
    throw err;
  }
}

// 每段：输入图、时长、镜头（zoom in / out / pan）、字幕、字幕出现时间
const clips = [
  { src: '01-night.png', dur: 3.0, zoom: 'in',  text: '夜里也能看清每一处标记', sub: 'NIGHT' },
  { src: '02-day.png',   dur: 3.0, zoom: 'out', text: '昼与夜，同一张底图',     sub: 'DAY' },
  { src: '03-radar.png', dur: 3.0, zoom: 'in',  text: '雷达：找到同服的司辰',   sub: 'RADAR' },
  { src: '05-cards.png', dur: 3.0, zoom: 'in',  text: '递伞，留一句话',         sub: 'UMBRELLA' },
  { src: '07-phone.png', dur: 2.4, zoom: 'out', text: '手机上同样好用',         sub: 'MOBILE' },
];

// ── 1. 片尾卡 ────────────────────────────────────────────────
const endCard = join(DIR, '08-end.png');
run([
  '-y', '-f', 'lavfi', '-i', 'color=c=0x0A0D0D:s=1920x1080',
  '-vf', [
    `drawbox=x=0:y=0:w=1920:h=1080:color=0x0A0D0D@1:t=fill`,
    `drawbox=x=560:y=452:w=800:h=1:color=0xDB6F39@0.5:t=fill`,
    `drawtext=fontfile='${FONT}':text='9友地图':fontcolor=0xEDE2D2:fontsize=104:x=(w-text_w)/2:y=520`,
    `drawtext=fontfile='${FONT}':text='THE  UMBRELLA  ATLAS':fontcolor=0xDB6F39:fontsize=26:x=(w-text_w)/2:y=650`,
    `drawtext=fontfile='${FONT}':text='jiuyoumap.top':fontcolor=0xEDE2D2:fontsize=34:x=(w-text_w)/2:y=760`,
    `drawtext=fontfile='${FONT}':text='非官方同人项目 · 与深蓝互动无关':fontcolor=0x8C8378:fontsize=20:x=(w-text_w)/2:y=820`,
  ].join(','),
  '-frames:v', '1', '-update', '1', endCard,
]);

// ── 2. 每段做缓慢推拉 + 字幕 ──────────────────────────────────
const segs = [];
clips.forEach((c, i) => {
  const out = join(DIR, `seg${i}.mp4`);
  const frames = Math.round(c.dur * FPS);
  const src = join(DIR, c.src);
  // zoompan：先放大到 1.25 倍避免黑边
  const z = c.zoom === 'in'
    ? `min(1.001,1.0+0.0009*on)` // 缓慢放大
    : `max(1.10,1.18-0.0007*on)`;
  const zp = `scale=2400:-1,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1920x1080:fps=${FPS}`;

  const t0 = 0.45;
  const t1 = c.dur - 0.25;
  const alpha = `if(lt(t,${t0 + 0.4}),max(0,(t-${t0})/0.4),if(lt(t,${t1 - 0.4}),1,max(0,(${t1}-t)/0.4)))`;
  const captions = [
    `drawtext=fontfile='${FONT}':text='${c.text}':fontcolor=0xEDE2D2:fontsize=46:x=110:y=h-176:alpha='${alpha}'`,
    `drawtext=fontfile='${FONT}':text='${c.sub}':fontcolor=0xDB6F39:fontsize=20:x=112:y=h-218:alpha='${alpha}'`,
  ].join(',');

  run([
    '-y', '-loop', '1', '-i', src,
    '-loop', '1', '-i', join(DIR, 'shade.png'),
    '-t', String(c.dur),
    '-filter_complex',
    `[0:v]${zp}[bg];[bg][1:v]overlay=0:H-h[lit];[lit]${captions},format=yuv420p[v]`,
    '-map', '[v]', '-r', String(FPS), '-an',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', out,
  ]);
  segs.push(out);
});

// 片尾卡
{
  const out = join(DIR, 'seg-end.mp4');
  run([
    '-y', '-loop', '1', '-i', endCard, '-t', '2.6',
    '-vf', `scale=1920:1080,format=yuv420p`,
    '-r', String(FPS), '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', out,
  ]);
  segs.push(out);
}

// ── 3. 拼接（0.4s 交叉淡入），铺配乐 ─────────────────────────
const durs = [3.0, 3.0, 3.0, 3.0, 2.4, 2.6];
const XF = 0.4;
let chain = '';
let offset = durs[0] - XF;
let prev = '[0:v]';
for (let i = 1; i < segs.length; i++) {
  const outLabel = i === segs.length - 1 ? '[vout]' : `[v${i}]`;
  chain += `${prev}[${i}:v]xfade=transition=fade:duration=${XF}:offset=${offset.toFixed(2)}${outLabel};`;
  prev = outLabel;
  offset += durs[i] - XF;
}
const filter = chain.replace(/;$/, '');
const mapArgs = [];
segs.forEach((s) => mapArgs.push('-i', s));
mapArgs.push('-i', join(DIR, 'music.wav'));

const outFile = join(ROOT, 'out', 'promo', '9youmap-promo-15s.mp4');
run([
  '-y', ...mapArgs,
  '-filter_complex', filter,
  '-map', '[vout]', '-map', `${segs.length}:a`,
  '-af', 'afade=t=in:st=0:d=0.5,afade=t=out:st=13.6:d=1.4,volume=1.0',
  '-t', '15',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k',
  '-movflags', '+faststart',
  outFile,
]);

console.log('\n完成：', outFile);
