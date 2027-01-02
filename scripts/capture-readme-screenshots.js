#!/usr/bin/env node
/*
 * README 截图重拍脚本（无 puppeteer 依赖，用 Node 22 内置 WebSocket 直连 CDP）。
 *
 * 用法：
 *   node scripts/capture-readme-screenshots.js              # 重拍管理端 8 张
 *   node scripts/capture-readme-screenshots.js --list       # 只打印计划，不启动浏览器
 *   node scripts/capture-readme-screenshots.js --only=login # 只拍指定项（文件名去前后缀）
 *   node scripts/capture-readme-screenshots.js --port=9333  # 换 CDP 端口
 *
 * 为什么值得进仓库：README 的「截图台账」要求抓取时间可证。靠人工截图无法留痕，
 * 用脚本重拍可以把「哪一版构建、几点几分、什么视口」一次性落到控制台与台账里。
 *
 * 关键约束：
 * - 先做健康检查，后端不健康直接退出，避免把 502 页面当成产品界面；
 * - 走真实 /user/loginJson 拿 token，不伪造登录态（伪造会让菜单/权限渲染失真）；
 * - 等 Page.loadEventFired 之后再等「稳定判据」（canvas 数 / 表格行数），图表页必须等。
 */

'use strict';

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'images', 'readme');
const MANIFEST = path.join(OUT_DIR, 'capture-manifest.json');
const argv = process.argv.slice(2);
const arg = (name, dft) => {
  const hit = argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : dft;
};
const CDP_PORT = Number(arg('port', 9333));
const BASE = arg('base', 'http://127.0.0.1:8888/hrent');
const WEB = BASE + '/web/index.html';
const LOGIN = arg('loginName', 'admin');
const PWD = arg('password', '123456');
const SETTLE = Number(arg('settle', 2600)); // 首屏渲染稳定等待（毫秒）

// 管理端 8 张：文件名 / 路由 / 视口 / 稳定判据（页面特有，防止拍到空白图表）
const SHOTS = [
  { file: 'admin-login', route: '/login', w: 1440, h: 900, auth: false, wait: '.login-card, .login-box, form' },
  // [docs65-2.0.0] 工作台改用 StatCard（.stat-card）；趋势图在单点/全 0 时会降级成
  // 「累计数字 + 点阵」（.trend-degraded）不画 canvas，所以这里不再强制要求 canvas=1
  { file: 'admin-workbench', route: '/workbench', w: 1440, h: 900, auth: true, wait: '.stat-card, .trend-degraded', canvas: 0 },
  { file: 'admin-dashboard-1440', route: '/showData', w: 1440, h: 900, auth: true, wait: null, canvas: 3 },
  { file: 'admin-dashboard-1024', route: '/showData', w: 1024, h: 768, auth: true, wait: null, canvas: 3 },
  { file: 'admin-house-manage', route: '/houseManage', w: 1440, h: 900, auth: true, wait: '.el-table__row' },
  { file: 'admin-lease-manage', route: '/leaseManage', w: 1440, h: 900, auth: true, wait: '.el-table__row' },
  { file: 'admin-bill-queue', route: '/billManage', w: 1440, h: 900, auth: true, wait: '.el-table__row, .queue-item' },
  { file: 'admin-ai-settings', route: '/aiSettings', w: 1440, h: 900, auth: true, wait: '.el-input, .el-form' },
];

const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 台账要的是「北京时间」，toISOString 会差 8 小时，故按本地时区拼时间戳
const pad = (n) => String(n).padStart(2, '0');
const localStamp = (d) => {
  const t = d || new Date();
  return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) +
    ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes()) + ':' + pad(t.getSeconds());
};

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const cands = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  const hit = cands.find((p) => p && fs.existsSync(p));
  if (!hit) throw new Error('找不到 Chrome/Edge，可用 --chrome=<路径> 或设置 CHROME_PATH');
  return hit;
}

async function json(url, opt) {
  const res = await fetch(url, opt);
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { _raw: text, _status: res.status }; }
}

/** 健康检查：后端 8888 必须 2xx，管理端口 9090 必须 status=UP */
async function healthCheck() {
  const api = await fetch(BASE + '/web/index.html').catch((e) => ({ ok: false, status: e.message }));
  const st = api.ok ? 'HTTP ' + api.status : '不可达: ' + api.status;
  log('  后端 8888 ->', st);
  if (!api.ok) throw new Error('后端不可用，先跑 start.cmd / ./start.sh');
  const health = await json('http://127.0.0.1:9090/actuator/health');
  log('  管理端口 9090 ->', JSON.stringify(health));
  if (health.status !== 'UP') throw new Error('Actuator 健康检查非 UP，不抓图');
  return health;
}

/** 真实登录拿 token，再取 loginData（路由守卫按 role 放行 v2 页面） */
async function login() {
  const r = await json(BASE + '/user/loginJson', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ loginName: LOGIN, password: PWD }),
  });
  if (String(r.code) !== '200' || !r.data) throw new Error('登录失败: ' + JSON.stringify(r).slice(0, 200));
  const token = r.data;
  const me = await json(BASE + '/user/getLoginData', { headers: { token } });
  const loginData = me && me.data ? me.data : { role: 2 };
  log('  登录成功，role=' + loginData.role + '，name=' + (loginData.name || loginData.loginName));
  return { token, loginData };
}

/* ---------------------------- 极简 CDP 客户端 ---------------------------- */

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method) {
        (this.events.get(msg.method) || []).forEach((fn) => fn(msg.params));
      }
    });
  }
  send(method, params) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method, fn) { if (!this.events.has(method)) this.events.set(method, []); this.events.get(method).push(fn); }
  once(method) { return new Promise((resolve) => this.on(method, (p) => resolve(p))); }
  off(method) { this.events.delete(method); }
}

async function waitCdpReady(port, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { const v = await json('http://127.0.0.1:' + port + '/json/version'); if (v && v.webSocketDebuggerUrl) return v; } catch (e) { /* 还没起来 */ }
    await sleep(300);
  }
  throw new Error('CDP 端口 ' + port + ' 未就绪');
}

/** 等页面「真的画完了」：DOM 有目标节点 + canvas 数量达标 + 两帧 rAF */
async function waitStable(cdp, spec) {
  await sleep(SETTLE);
  const expr = `(async () => {
    const need = ${JSON.stringify(spec.canvas || 0)};
    const sel = ${JSON.stringify(spec.wait || null)};
    const t0 = Date.now();
    while (Date.now() - t0 < 12000) {
      const okSel = !sel || !!document.querySelector(sel);
      const okCanvas = document.querySelectorAll('canvas').length >= need;
      if (okSel && okCanvas) {
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return { ready: true, canvas: document.querySelectorAll('canvas').length, rows: document.querySelectorAll('.el-table__row').length };
      }
      await new Promise(r => setTimeout(r, 250));
    }
    return { ready: false, canvas: document.querySelectorAll('canvas').length, rows: document.querySelectorAll('.el-table__row').length };
  })()`;
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result && r.result.value ? r.result.value : { ready: false };
}

async function shoot(cdp, spec, session, creds) {
  const url = WEB + '#' + spec.route;
  // 先站同源任意页，才能写 localStorage；再跳到目标路由
  await cdp.send('Page.navigate', { url: WEB + '#/login' });
  await sleep(900);
  if (spec.auth) {
    await cdp.send('Runtime.evaluate', {
      expression: `localStorage.setItem('token', ${JSON.stringify(creds.token)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify(creds.loginData))});`,
    });
  } else {
    await cdp.send('Runtime.evaluate', { expression: "localStorage.clear();" });
  }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: spec.w, height: spec.h, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url });
  const loadP = cdp.once('Page.loadEventFired');
  await Promise.race([loadP, sleep(15000)]);
  cdp.off('Page.loadEventFired');
  const st = await waitStable(cdp, spec);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const out = path.join(OUT_DIR, spec.file + '.png');
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  const kb = Math.round(fs.statSync(out).size / 1024);
  const ts = localStamp();
  log('  ' + (st.ready ? 'ok' : 'WARN(未达稳定判据)') + ' ' + spec.file + '.png  ' + spec.w + 'x' + spec.h +
    '  ' + kb + ' KB  ' + ts + '  canvas=' + (st.canvas || 0) + ' rows=' + (st.rows || 0));
  // 抓取时刻必须落盘留痕：压缩会改写 mtime，只靠文件系统时间无法证明「何时截的图」
  return {
    file: spec.file + '.png', route: spec.route, w: spec.w, h: spec.h, kb, ready: st.ready,
    captured_at: ts, bytes: fs.statSync(out).size,
    sha256: crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex').slice(0, 16),
    canvas: st.canvas || 0, rows: st.rows || 0,
  };
}

async function main() {
  let only = arg('only', null);
  const list = argv.includes('--list');
  const todo = only ? SHOTS.filter((s) => s.file.includes(only)) : SHOTS;
  if (!todo.length) { log('--only 没匹配到任何项，可选：' + SHOTS.map((s) => s.file).join(', ')); return 1; }

  if (list) { log('计划抓取 %d 张：', todo.length); todo.forEach((s) => log('  %s <- %s (%dx%d)', s.file, s.route, s.w, s.h)); return 0; }

  log('== 1. 健康检查 ==');
  await healthCheck();
  log('== 2. 登录取 token ==');
  const creds = await login();

  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 用独立 user-data-dir，避免污染日常浏览器配置，也不受已开实例影响
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'hrent-shot-'));
  const chrome = findChrome();
  log('== 3. 启动无头浏览器 ==');
  log('  ' + chrome);
  const proc = spawn(chrome, [
    '--headless=new',
    '--remote-debugging-port=' + CDP_PORT,
    '--user-data-dir=' + userData,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--lang=zh-CN',
    'about:blank',
  ], { stdio: 'ignore' });
  process.on('exit', () => { try { proc.kill('SIGKILL'); } catch (e) { /* 已退出 */ } });

  try {
    const info = await waitCdpReady(CDP_PORT, 25000);
    const target = await json('http://127.0.0.1:' + CDP_PORT + '/json/list');
    let page = target.find((t) => t.type === 'page');
    if (!page) throw new Error('没有可用 page target');
    const cdp = new CDP(new globalThis.WebSocket(page.webSocketDebuggerUrl));
    // 等 socket 真正 OPEN 再发帧：undici 的 WebSocket 在 CONNECTING 态 send 会抛 InvalidStateError
    if (cdp.ws.readyState !== 1) {
      await new Promise((resolve, reject) => {
        cdp.ws.addEventListener('open', resolve, { once: true });
        cdp.ws.addEventListener('error', reject, { once: true });
      });
    }
    await sleep(400);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    // 屏蔽图片外链与地图脚本，避免外网抖动把截图拖成白块
    await cdp.send('Network.setBlockedURLs', { urls: ['https://map.qq.com/*', 'https://*.map.qq.com/*', 'https://apis.map.qq.com/*'] });

    log('== 4. 逐页抓取 ==');
    const results = [];
    for (const spec of todo) results.push(await shoot(cdp, spec, info, creds));

    log('\n== 5. 汇总 ==');
    const bad = results.filter((r) => !r.ready || r.kb > 300);
    // Node 的 console.log 不支持 %-24s 这类宽度占位符，改用 padEnd 对齐
    results.forEach((r) => log('  ' + (r.ready ? 'ok  ' : 'WARN') + ' ' + r.file.padEnd(28) +
      (r.w + 'x' + r.h).padEnd(11) + (r.kb + ' KB').padEnd(9) + r.captured_at));
    if (bad.length) log('  ⚠ %d 张需要人工确认（未达稳定判据或超 300KB）', bad.length);

    // 写清单：--only 单独重拍时与既有清单合并，不丢其他页的历史时刻
    let prev = {};
    try { prev = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')).shots || {}; } catch (e) { /* 首次运行 */ }
    const shots = Object.assign(prev, Object.fromEntries(results.map((r) => [r.file, r])));
    const buildOf = (p) => { try { const s = fs.statSync(p); return { path: path.relative(ROOT, p).replace(/\\/g, '/'), mtime: localStamp(new Date(s.mtimeMs)), bytes: s.size }; } catch (e) { return { path: path.relative(ROOT, p).replace(/\\/g, '/'), mtime: null }; } };
    const jars = fs.existsSync(path.join(ROOT, 'hrent-api/target'))
      ? fs.readdirSync(path.join(ROOT, 'hrent-api/target')).filter((f) => f.endsWith('.jar')).map((f) => buildOf(path.join(ROOT, 'hrent-api/target', f)))
      : [];
    fs.writeFileSync(MANIFEST, JSON.stringify({
      generated_at: localStamp(new Date()),
      note: '抓取时刻由本清单证明；PNG 被 ffmpeg 重编码后 mtime 会变成压缩时刻，不可用作抓图时间',
      build: { web: buildOf(path.join(ROOT, 'hrent-web/dist/index.html')), jars },
      shots,
    }, null, 2) + '\n');
    log('  清单已写入 %s（%d 条）', path.relative(ROOT, MANIFEST).replace(/\\/g, '/'), Object.keys(shots).length);
    return bad.length ? 2 : 0;
  } finally {
    try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    await sleep(500);
    fs.rmSync(userData, { recursive: true, force: true }); // 清理临时 profile
  }
}

main().then((c) => process.exitCode = c).catch((e) => { log('FATAL: ' + e.message); process.exitCode = 1; });
