#!/usr/bin/env node
/**
 * 截图小工具：无头 Chrome + DevTools Protocol。
 * 零依赖，用 Node 自带的全局 WebSocket。
 *
 * 用法：
 *   node scripts/shot.mjs --url http://127.0.0.1:3000 --out out/a.png --w 1440 --h 900
 *   node scripts/shot.mjs --plan plan.json        # [{url,out,w,h,wait,full,dpr,mobile}]
 *
 * 选项：--url --out --w --h --wait(ms) --full(整页) --dpr --mobile --scroll(px)
 */
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('找不到 Chrome / Edge，可通过 CHROME_PATH 指定');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    }
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message + ' ' + JSON.stringify(msg.error.data || '')));
        else resolve(msg.result);
      } else if (msg.method) {
        const list = this.handlers.get(msg.method);
        if (list) for (const fn of list) fn(msg.params, msg.sessionId);
      }
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', () => rej(new Error('WebSocket 连接失败')), { once: true });
    });
    return new CDP(ws);
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  once(method, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('等待 ' + method + ' 超时')), timeout);
      const fn = (params) => {
        clearTimeout(t);
        const list = this.handlers.get(method);
        list.splice(list.indexOf(fn), 1);
        resolve(params);
      };
      this.on(method, fn);
    });
  }
}

async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'shot-profile-'));
  const port = 9200 + Math.floor(Math.random() * 700);
  const chrome = findChrome();
  const proc = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--force-color-profile=srgb',
    '--hide-scrollbars',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${port}`,
    'about:blank',
  ], { stdio: 'ignore' });

  const deadline = Date.now() + 20000;
  let version = null;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { version = await r.json(); break; }
    } catch {}
    await sleep(150);
  }
  if (!version) { proc.kill(); throw new Error('Chrome 调试端口未就绪'); }
  return { proc, wsUrl: version.webSocketDebuggerUrl };
}

async function shootOne(cdp, job) {
  const w = Number(job.w || 1440);
  const h = Number(job.h || 900);
  const dpr = Number(job.dpr || 1);
  const mobile = job.mobile === true || job.mobile === 'true';
  const wait = Number(job.wait ?? 2500);

  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (m, p) => cdp.send(m, p, sessionId);

  // 收集页面里的报错：截图工具不能对白屏沉默
  const problems = [];
  const onException = (params, sid) => {
    if (sid !== sessionId) return;
    const d = params.exceptionDetails || {};
    problems.push('异常：' + (d.exception?.description || d.text || '未知'));
  };
  const onConsole = (params, sid) => {
    if (sid !== sessionId) return;
    if (params.type === 'error') {
      problems.push('console.error：' + params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  cdp.on('Runtime.exceptionThrown', onException);
  cdp.on('Runtime.consoleAPICalled', onConsole);

  await s('Page.enable');
  await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', {
    width: w, height: h, deviceScaleFactor: dpr, mobile,
    screenWidth: w, screenHeight: h,
  });
  if (mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  const loaded = cdp.once('Page.loadEventFired', 30000).catch(() => null);
  await s('Page.navigate', { url: job.url });
  await loaded;
  await sleep(wait);

  if (job.scroll) {
    await s('Runtime.evaluate', { expression: `window.scrollTo(0, ${Number(job.scroll)})` });
    await sleep(500);
  }
  if (job.script) {
    await s('Runtime.evaluate', { expression: String(job.script), awaitPromise: true });
    await sleep(job.scriptWait ? Number(job.scriptWait) : 600);
  }

  // 等两帧再截：否则可能拿到样式刚改、合成器还没换的旧帧
  try {
    await s('Runtime.evaluate', {
      expression: 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))))',
      awaitPromise: true,
    });
  } catch {}

  const params = { format: 'png', fromSurface: true, captureBeyondViewport: Boolean(job.full) };
  if (job.full) {
    const { contentSize } = await s('Page.getLayoutMetrics');
    params.clip = { x: 0, y: 0, width: Math.ceil(contentSize.width), height: Math.ceil(contentSize.height), scale: 1 };
  }
  const { data } = await s('Page.captureScreenshot', params);
  const outPath = resolve(job.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(data, 'base64'));

  // 可选：截完图再求值一次，把结果打到 stdout（排查用）
  if (job.eval) {
    try {
      const r = await s('Runtime.evaluate', {
        expression: String(job.eval),
        returnByValue: true,
        awaitPromise: true,
      });
      console.log('  eval → ' + JSON.stringify(r.result && 'value' in r.result ? r.result.value : r));
    } catch (err) {
      console.log('  eval 失败：' + err.message);
    }
  }
  await cdp.send('Target.closeTarget', { targetId });
  return { outPath, problems };
}

const args = parseArgs(process.argv.slice(2));
let jobs = [];
if (args.plan) {
  jobs = JSON.parse(readFileSync(args.plan, 'utf8').replace(/^\uFEFF/, ''));
} else if (args.url) {
  jobs = [{ url: args.url, out: args.out || 'out/shot.png', w: args.w, h: args.h, wait: args.wait, full: args.full, dpr: args.dpr, mobile: args.mobile, scroll: args.scroll, script: args.script, eval: args.eval }];
} else {
  console.error('需要 --url 或 --plan');
  process.exit(1);
}

const { proc, wsUrl } = await launch();
let code = 0;
try {
  const cdp = await CDP.connect(wsUrl);
  for (const job of jobs) {
    const { outPath, problems } = await shootOne(cdp, job);
    if (problems.length) {
      console.log('⚠ ' + outPath + '  页面有 ' + problems.length + ' 条报错：');
      for (const p of problems.slice(0, 6)) console.log('   · ' + p);
      code = 1;
    } else {
      console.log('✔ ' + outPath);
    }
  }
} catch (err) {
  console.error('✖ ' + err.message);
  code = 1;
} finally {
  proc.kill();
}
process.exit(code);
