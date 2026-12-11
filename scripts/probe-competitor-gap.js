#!/usr/bin/env node
/*
 * [docs61-2.6] 竞品差距验收探针：双单位价 / 已核验徽章 / 区位两级 / 小区热度榜。
 *
 * 断言（跑不出来就不算完成）：
 *   1. /api/v2/stats/areas 返回 ≥2 个小区，且套数、均价字段可用；
 *   2. 房源管理列表：租金列出现「元/㎡/月」副单位，「已核验」徽章出现在价格旁；
 *   3. 房源管理列表：副行区位两级显示「区·小区」；
 *   4. 数据洞察：小区热度榜表格渲染出 ≥2 行。
 *
 * 用法：node --experimental-websocket scripts/probe-competitor-gap.js
 * 退出码：0 全过；1 有失败项。
 */

'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'http://127.0.0.1:8888/hrent';
const WEB = BASE + '/web/index.html';
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9463').split('=')[1]);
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

  console.log('== 1. /api/v2/stats/areas 小区热度榜（页面上下文同口径请求） ==');

  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'hrent-gap-'));
  const proc = spawn(findChrome(), ['--headless=new', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + ud, '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });

  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    await sleep(400);
    try {
      const l2 = await fetch('http://127.0.0.1:' + PORT + '/json/list').then((r) => r.json());
      const page = l2.find((t) => t.type === 'page');
      if (page) ws = new globalThis.WebSocket(page.webSocketDebuggerUrl);
    } catch (e) { /* 未就绪 */ }
  }
  if (!ws) { console.log('CDP 未就绪'); proc.kill('SIGKILL'); return 1; }
  if (ws.readyState !== 1) await new Promise((r) => ws.addEventListener('open', r, { once: true }));

  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await cdp.send('Page.navigate', { url: WEB + '#/login' });
  await sleep(1600);
  await cdp.send('Runtime.evaluate', { expression: `localStorage.setItem('token', ${JSON.stringify(lr.data)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify({ role: 2, id: '1', loginName: 'admin' }))});` });

  const areasJson = await evalJs(cdp, `(async () => {
    const r = await fetch(${JSON.stringify(BASE + '/api/v2/stats/areas')}, { headers: { token: localStorage.getItem('token') } });
    return JSON.stringify(await r.json());
  })()`);
  const areas = JSON.parse(String(areasJson) || '{}');
  const list = (areas.data && areas.data.list) || [];
  record('接口返回 ≥2 个小区', list.length >= 2, 'code=' + areas.code + ' 实际 ' + list.length + ' 个');
  const shapeOk = list.length > 0 && list.every((a) => a.bizArea && a.houseCount > 0 && a.avgRent > 0);
  record('每行含 bizArea/houseCount/avgRent', shapeOk, JSON.stringify(list[0] || {}));

  console.log('');
  console.log('== 2/3. 房源管理：双单位价 / 已核验徽章 / 区位两级 ==');
  await cdp.send('Page.navigate', { url: WEB + '#/houseManage?state=1' });
  await sleep(4200);
  const unit = await evalJs(cdp, `(() => [...document.querySelectorAll('.rent-unit')].map(x => x.innerText.trim()).filter(Boolean).slice(0, 3).join(' | '))()`);
  record('租金列出现「元/㎡/月」副单位', /\d+(\.\d)? 元\/㎡\/月/.test(String(unit)), String(unit));
  const verified = await evalJs(cdp, `(() => {
    const tags = [...document.querySelectorAll('.verified-tag')];
    return tags.length + '::' + (tags[0] ? tags[0].closest('td').innerText.replace(/\\s+/g, ' ').trim() : '');
  })()`);
  const [vCount, vCell] = String(verified).split('::');
  record('「已核验」徽章出现在价格旁', Number(vCount) > 0 && /元\/㎡\/月/.test(vCell), 'count=' + vCount + ' cell=' + vCell);
  const meta = await evalJs(cdp, `(() => [...document.querySelectorAll('.el-table__row .cell-sub')].map(x => x.innerText.trim()).filter(t => /[\\u4e00-\\u9fa5]+区·/.test(t)).slice(0, 2).join(' | '))()`);
  record('副行区位两级「区·小区」', String(meta).length > 0, String(meta));

  console.log('');
  console.log('== 4. 数据洞察：小区热度榜渲染 ==');
  await cdp.send('Page.navigate', { url: WEB + '#/showData' });
  await sleep(5200);
  const rows = await evalJs(cdp, `(() => [...document.querySelectorAll('.area-table tbody tr')].map(x => x.innerText.replace(/\\s+/g, ' ').trim()).slice(0, 3).join(' || '))()`);
  const rowCount = String(rows).split('||').filter((x) => x.trim()).length;
  record('热度榜表格 ≥2 行', rowCount >= 2, 'rows=' + rowCount + ' first: ' + String(rows).slice(0, 120));

  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(ud, { recursive: true, force: true });

  const failed = results.filter((r) => !r.pass);
  console.log('');
  console.log(failed.length ? `[FAIL] ${failed.length}/${results.length} 项未过` : `[OK] ${results.length} 项全过`);
  return failed.length ? 1 : 0;
}

main().then((c) => (process.exitCode = c)).catch((e) => { console.log('FATAL: ' + e.message); process.exitCode = 1; });
