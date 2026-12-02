#!/usr/bin/env node
// 生成宣传片配乐：15 秒，A 小调，慢速琶音 + 铺底 + 一点混响。
// 纯合成，无版权素材。输出 out/promo/music.wav（44.1k / 16bit / 立体声）。
import { writeFileSync, mkdirSync } from 'node:fs';

const SR = 44100;
const DUR = Number(process.argv[2] || 15);
const N = SR * DUR;
const L = new Float32Array(N);
const R = new Float32Array(N);

// ── 音符（MIDI）──────────────────────────────────────────────
const A4 = 69;
const hz = (m) => 440 * Math.pow(2, (m - A4) / 12);

// Am - F - C - G，每和弦 3.5 秒，最后一小节回到 Am 收尾
const BAR = DUR / 4;
const CHORDS = [
  { at: 0,         notes: [57, 60, 64] },  // Am
  { at: BAR,       notes: [53, 57, 60] },  // F
  { at: BAR * 2,   notes: [48, 52, 55] },  // C
  { at: BAR * 3,   notes: [55, 59, 62] },  // G
];

const ARP = [
  [69, 72, 76, 72], [65, 69, 72, 69], [64, 67, 72, 67], [67, 71, 74, 71],
];

function add(buf, i, v) {
  if (i >= 0 && i < N) buf[i] += v;
}

// ── 铺底：三音和弦，慢起慢落 ────────────────────────────────
for (let c = 0; c < CHORDS.length; c++) {
  const { at, notes } = CHORDS[c];
  const dur = c === CHORDS.length - 1 ? DUR - at : BAR;
  const start = Math.floor(at * SR);
  const len = Math.floor(dur * SR);
  for (let k = 0; k < len; k++) {
    const t = k / SR;
    const env = Math.min(1, t / 0.9) * Math.min(1, (dur - t) / 0.7);
    let s = 0;
    for (const n of notes) {
      const f = hz(n);
      s += Math.sin(2 * Math.PI * f * t) * 0.5;
      s += Math.sin(2 * Math.PI * f * 1.005 * t) * 0.28; // 轻微失谐，更暖
      s += Math.sin(2 * Math.PI * f * 2 * t) * 0.06;
    }
    const v = s * env * 0.055;
    add(L, start + k, v * 0.96);
    add(R, start + k, v * 1.0);
  }
}

// ── 琶音：八分音符，木琴般的短包络 ──────────────────────────
const step = 0.4375; // ≈ 68 BPM 的八分音符
for (let bar = 0; bar < 4; bar++) {
  const pat = ARP[bar];
  for (let i = 0; i < 8; i++) {
    const t0 = 0.25 + bar * BAR + i * step;
    if (t0 > DUR - 0.6) continue;
    const n = pat[i % pat.length] + (i >= 4 ? 12 : 0);
    const f = hz(n);
    const start = Math.floor(t0 * SR);
    const len = Math.floor(0.9 * SR);
    for (let k = 0; k < len; k++) {
      const t = k / SR;
      const env = Math.exp(-t * 5.2) * Math.min(1, t / 0.004);
      const s = Math.sin(2 * Math.PI * f * t) * 0.7
        + Math.sin(2 * Math.PI * f * 2 * t) * 0.16
        + Math.sin(2 * Math.PI * f * 3 * t) * 0.05;
      const v = s * env * 0.075;
      add(L, start + k, v);
      add(R, start + k, v * 0.92);
    }
  }
}

// ── 低音：每小节根音 ───────────────────────────────────────
for (let c = 0; c < CHORDS.length; c++) {
  const { at, notes } = CHORDS[c];
  const root = notes[0] - 12;
  const start = Math.floor(at * SR);
  const len = Math.floor(3.2 * SR);
  for (let k = 0; k < len; k++) {
    const t = k / SR;
    const env = Math.exp(-t * 0.9) * Math.min(1, t / 0.05);
    const s = Math.sin(2 * Math.PI * hz(root) * t) * 0.8;
    const v = s * env * 0.09;
    add(L, start + k, v);
    add(R, start + k, v);
  }
}

// ── 混响：短促的指数衰减噪声卷积 ────────────────────────────
const irLen = Math.floor(1.1 * SR);
const ir = new Float32Array(irLen);
let seed = 12345;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return (seed / 0x7fffffff) * 2 - 1;
};
for (let i = 0; i < irLen; i++) {
  ir[i] = rnd() * Math.pow(1 - i / irLen, 2.6);
}
function convolve(src) {
  const out = new Float32Array(N);
  // 稀疏化卷积：每 2 个样本取一次，够用且快
  for (let i = 0; i < N; i += 2) {
    const x = src[i];
    if (Math.abs(x) < 1e-4) continue;
    for (let j = 0; j < irLen; j += 2) out[i + j] += x * ir[j] * 0.5;
  }
  return out;
}
const wetL = convolve(L);
const wetR = convolve(R);

// ── 收尾：整体淡入淡出 + 归一化 ─────────────────────────────
const FADE_IN = 0.6;
const FADE_OUT = 1.6;
let peak = 0;
const finalL = new Float32Array(N);
const finalR = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  let g = 1;
  if (t < FADE_IN) g *= t / FADE_IN;
  if (t > DUR - FADE_OUT) g *= Math.max(0, (DUR - t) / FADE_OUT);
  g = g * g;
  finalL[i] = (L[i] + wetL[i] * 0.35) * g;
  finalR[i] = (R[i] + wetR[i] * 0.35) * g;
  peak = Math.max(peak, Math.abs(finalL[i]), Math.abs(finalR[i]));
}
const gain = peak > 0 ? 0.89 / peak : 1;

// ── 写 16bit WAV ────────────────────────────────────────────
const bytes = 44 + N * 4;
const buf = Buffer.alloc(bytes);
buf.write('RIFF', 0);
buf.writeUInt32LE(bytes - 8, 4);
buf.write('WAVE', 8);
buf.write('fmt ', 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(2, 22);
buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28);
buf.writeUInt16LE(4, 32);
buf.writeUInt16LE(16, 34);
buf.write('data', 36);
buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  const l = Math.max(-1, Math.min(1, finalL[i] * gain));
  const r = Math.max(-1, Math.min(1, finalR[i] * gain));
  buf.writeInt16LE((l * 32767) | 0, 44 + i * 4);
  buf.writeInt16LE((r * 32767) | 0, 46 + i * 4);
}
mkdirSync('out/promo', { recursive: true });
writeFileSync('out/promo/music.wav', buf);
console.log('music.wav', (bytes / 1024 / 1024).toFixed(1), 'MB', 'peak', peak.toFixed(3));
