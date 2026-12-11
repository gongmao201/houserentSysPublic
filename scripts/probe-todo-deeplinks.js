#!/usr/bin/env node
/*
 * [docs61-2.3] 待办深链 + 筛选 URL 化验收探针。
 *
 * 断言两件事（跑不出来就不算完成）：
 *   1. 工作台四张待办卡对应的落地 URL 打开后，筛选条件非空（select/tab/radio 已回填）；
 *   2. 房源管理 chip：点击写 URL、再点撤销、浏览器回退能恢复筛选、结果总数可见。
 *
 * 用法：node --experimental-websocket scripts/probe-todo-deeplinks.js
 * 退出码：0 全过；1 有失败项。
 */

'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'http://127.0.0.1:8888/hrent';
const WEB = BASE + '/web/index.html';
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9462').split('=')[1]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const c = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('找不到 Chrome/Edge');
  return hit;
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.events = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p(m.result); }
      else if (m.method) (this.events.get(m.method) || []).forEach((f) => f(m.params));
    });
  }
  send(method, params) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    return new Promise((r) => this.pending.set(id, r));
  }
}

async function evalJs(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('页面脚本异常: ' + JSON.stringify(r.exceptionDetails.exception));
  return r.result && r.result.value;
}

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log((pass ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

async function main() {
  const lr = await fetch(BASE + '/user/loginJson', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ loginName: 'admin', password: '123456' }),
  }).then((r) => r.json());
  if (String(lr.code) !== '200') throw new Error('登录失败');

  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'hrent-deeplink-'));
  const proc = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + ud, '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });

  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    await sleep(400);
    try {
      const list = await fetch('http://127.0.0.1:' + PORT + '/json/list').then((r) => r.json());
      const page = list.find((t) => t.type === 'page');
      if (page) ws = new globalThis.WebSocket(page.webSocketDebuggerUrl);
    } catch (e) { /* 未就绪 */ }
  }
  if (!ws) { console.log('CDP 未就绪'); proc.kill('SIGKILL'); return 1; }
  if (ws.readyState !== 1) await new Promise((r) => ws.addEventListener('open', r, { once: true }));

  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 预写登录态再逐路由验证
  await cdp.send('Page.navigate', { url: WEB + '#/login' });
  await sleep(1600);
  await cdp.send('Runtime.evaluate', { expression: `localStorage.setItem('token', ${JSON.stringify(lr.data)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify({ role: 2, id: '1', loginName: 'admin' }))});` });

  console.log('== 1. 工作台四卡落地：筛选条件非空 ==');
  const cards = [
    {
      name: '待审核申请 → rentHouseApply?state=0（应显示「申请中」）',
      url: WEB + '#/rentHouseApply?state=0',
      check: `(document.querySelector('.findLookApply .el-select input') || {}).value || ''`,
      expect: (v) => v === '申请中',
    },
    {
      name: '待确认账单 → billManage?status=MARKED（应显示「租客已标记」）',
      url: WEB + '#/billManage?status=MARKED',
      check: `(document.querySelector('.filter-bar .el-select input') || {}).value || ''`,
      expect: (v) => v === '租客已标记',
    },
    {
      name: '进行中工单 → repairManage?status=CREATED（活动 tab 应为「待接单」）',
      url: WEB + '#/repairManage?status=CREATED',
      check: `(document.querySelector('.status-tabs .el-tabs__item.is-active') || {}).innerText || ''`,
      expect: (v) => v.indexOf('待接单') >= 0,
    },
    {
      name: '未读消息 → messageCenter?state=0（未读 radio 应选中）',
      url: WEB + '#/messageCenter?state=0',
      check: `(document.querySelector('.state-switch .el-radio-button.is-active') || {}).innerText || ''`,
      expect: (v) => v.indexOf('未读') >= 0,
    },
  ];
  for (const c of cards) {
    await cdp.send('Page.navigate', { url: c.url });
    await sleep(3800);
    const v = String(await evalJs(cdp, c.check)) || '';
    record(c.name, c.expect(v.trim()), '实际值「' + v.trim() + '」');
  }

  console.log('');
  console.log('== 2. 房源管理 chip：URL 化 / 单个撤销 / 回退恢复 / 结果总数 ==');
  await cdp.send('Page.navigate', { url: WEB + '#/houseManage' });
  await sleep(4200);
  // 点「已发布」chip
  const clickChip = (label) => `(() => {
    const btn = [...document.querySelectorAll('.filter-chip')].find(b => b.innerText.trim() === ${JSON.stringify(label)});
    if (!btn) return 'chip-not-found';
    btn.click();
    return 'clicked';
  })()`;
  const r1 = await evalJs(cdp, clickChip('已发布'));
  await sleep(1800);
  const url1 = String(await evalJs(cdp, 'location.hash'));
  record('点击 chip 后 URL 带 state=1', r1 === 'clicked' && url1.indexOf('state=1') >= 0, url1);
  const active1 = await evalJs(cdp, `(() => {
    const b = [...document.querySelectorAll('.filter-chip.is-active')].map(x => x.innerText.trim());
    return b.join(',');
  })()`);
  record('chip 呈选中态', String(active1).indexOf('已发布') >= 0, 'active: ' + active1);
  const count1 = await evalJs(cdp, `((document.querySelector('.result-count') || {}).innerText || '').trim()`);
  record('结果总数可见（共 N 套）', /^共\s*\d+\s*套$/.test(String(count1)), count1);
  // 再点一次：单个撤销
  await evalJs(cdp, clickChip('已发布'));
  await sleep(1800);
  const url2 = String(await evalJs(cdp, 'location.hash'));
  record('再点 chip 撤销，URL 清掉 state', url2.indexOf('state=') < 0, url2);
  // 重新选中后浏览器回退：应恢复上一个筛选（撤销态）
  await evalJs(cdp, clickChip('已出租'));
  await sleep(1800);
  await evalJs(cdp, 'history.back(); void 0');
  await sleep(2500);
  const url3 = String(await evalJs(cdp, 'location.hash'));
  const active3 = String(await evalJs(cdp, `(() => [...document.querySelectorAll('.filter-chip.is-active')].map(x => x.innerText.trim()).join(','))()`));
  record('回退恢复上一个筛选态（撤销 → 无 state）', url3.indexOf('state=') < 0 && active3.indexOf('已出租') < 0,
    'hash=' + url3 + ' active=' + active3);
  // 回退可能离开本页：重新进入带筛选的列表再验金额
  await cdp.send('Page.navigate', { url: WEB + '#/houseManage?state=1' });
  await sleep(4200);
  // 金额千分位：MoneyText 生效（租金列出现 ¥ 与数字）
  const money = await evalJs(cdp, `(() => {
    const cell = [...document.querySelectorAll('.el-table__row .money-text')].map(x => x.innerText.trim());
    return cell.slice(0, 3).join(' | ');
  })()`);
  record('租金列走 MoneyText（带 ¥）', /¥\s*[\d,]+(\.\d{2})?/.test(String(money)), money);

  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(ud, { recursive: true, force: true });

  const failed = results.filter((r) => !r.pass);
  console.log('');
  console.log(failed.length ? `[FAIL] ${failed.length}/${results.length} 项未过` : `[OK] ${results.length} 项全过`);
  return failed.length ? 1 : 0;
}

main().then((c) => (process.exitCode = c)).catch((e) => { console.log('FATAL: ' + e.message); process.exitCode = 1; });
