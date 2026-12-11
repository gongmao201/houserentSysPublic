#!/usr/bin/env node
/*
 * 界面量测探针：把评审文档里出现的「像素级断言」变成可复现命令，而不是目测估计。
 *
 * 用法：
 *   node scripts/measure-ui.js                       # 跑内置的一组量测
 *   node scripts/measure-ui.js --route=/showData     # 只量某个路由
 *
 * 输出全是 getBoundingClientRect 的实测值，供 docs/58~60 引用；改代码后可重跑对账。
 */

'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASE = 'http://127.0.0.1:8888/hrent';
const WEB = BASE + '/web/index.html';
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9461').split('=')[1]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 每项：页面 / 要量的选择器 / 关心什么（行数取 count，其余取高度与左边界）
const SPECS = [
  { route: '/workbench', label: '工作台', items: [
    { name: '待我处理卡片组', sel: '.todo-row', want: ['height', 'left'] },
    { name: '常用操作卡片组', sel: '.action-row', want: ['height', 'left'] },
    { name: '消息量图表卡', sel: '.chart-card', want: ['height', 'top', 'left'] },
    { name: '分组标题', sel: '.group-title', want: ['count'] },
    { name: '侧栏分组', sel: '.el-submenu, .el-menu-item-group', want: ['count', 'text'] },
    { name: '侧栏无图标分组', sel: '.el-submenu__title', want: ['count', 'text'] },
  ] },
  { route: '/houseManage', label: '房源管理', items: [
    { name: '表格列数', sel: '.el-table__header col', want: ['count'] },
    { name: '首屏可见数据行', sel: '.el-table__body tr.el-table__row', want: ['count', 'rowHeight'] },
    { name: '实心按钮', sel: '.el-button--primary:not(.is-plain), .el-button--danger:not(.is-plain)', want: ['count', 'text'] },
    { name: '评分列徽标数', sel: '.el-table__row .el-tag--primary, .rating-badge .el-tag', want: ['count'] },
    { name: '评分列星数', sel: '.el-table__row .el-rate', want: ['count'] },
  ] },
  { route: '/leaseManage', label: '租约管理', items: [
    { name: '首屏可见数据行', sel: '.el-table__body tr.el-table__row', want: ['count', 'rowHeight'] },
    { name: '表头列数', sel: '.el-table__header th', want: ['count'] },
  ] },
  { route: '/billManage', label: '账单核销', items: [
    { name: '队列条目', sel: '.queue-row, .queue-item', want: ['count', 'text'] },
    { name: '表头列数', sel: '.el-table__header th', want: ['count', 'text'] },
    { name: '实心主行动按钮', sel: '.el-button--primary:not(.is-plain)', want: ['count', 'text'] },
    { name: '队列区表头', sel: '.queue-head, .queue-thead', want: ['count', 'text'] },
  ] },
  { route: '/showData', label: '数据洞察', items: [
    { name: 'KPI 卡数', sel: '.kpi-card, .stat-card, .el-col', want: ['count'] },
    { name: 'canvas 图表数', sel: 'canvas', want: ['count'] },
  ] },
];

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
  once(m) { return new Promise((r) => { this.events.set(m, [r]); }); }
}

// want 支持的键：count / height / top / left / width / bottom / rowHeight / text
// text：把前 8 个匹配元素的可见文字打出来，用于确认「按钮到底是几个、分别叫什么」
// 这类问题，避免只凭截图目测下结论。
const MEASURE = (items) => `(async () => {
  const out = {};
  const specs = ${JSON.stringify(items)};
  for (const s of specs) {
    const els = [...document.querySelectorAll(s.sel)];
    const rec = { count: els.length };
    if (els.length) {
      const r = els[0].getBoundingClientRect();
      rec.height = Math.round(r.height); rec.top = Math.round(r.top);
      rec.left = Math.round(r.left); rec.width = Math.round(r.width);
      const last = els[els.length - 1].getBoundingClientRect();
      rec.bottom = Math.round(last.bottom);
      // 只保留 900px 视口内完整可见的元素，用于算「首屏 N 条」
      rec.inViewport = els.filter((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= 900; }).length;
      if ((s.want || []).includes('text')) {
        rec.texts = els.slice(0, 8).map((e) => (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 18));
      }
    }
    out[s.name] = rec;
  }
  return out;
})()`;

async function main() {
  // [docs61-2.6 约束层] --assert：量测后按红线判定，供 pre-commit/CI 直接吃退出码
  const ASSERT = process.argv.includes('--assert');
  const lr = await fetch(BASE + '/user/loginJson', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ loginName: 'admin', password: '123456' }),
  }).then((r) => r.json());
  if (String(lr.code) !== '200') throw new Error('登录失败');

  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'hrent-measure-'));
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

  // 先站同源写登录态，再逐路由量
  await cdp.send('Page.navigate', { url: WEB + '#/login' });
  await sleep(1600);
  await cdp.send('Runtime.evaluate', { expression: `localStorage.setItem('token', ${JSON.stringify(lr.data)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify({ role: 2, id: '1', loginName: 'admin' }))});` });

  console.log('量测视口：1440x900（首屏高度即 900，超出部分不可见）\n');
  const measured = {};
  for (const spec of SPECS) {
    await cdp.send('Page.navigate', { url: WEB + '#' + spec.route });
    await sleep(4200); // 等表格与图表画完
    const r = await cdp.send('Runtime.evaluate', { expression: MEASURE(spec.items), awaitPromise: true, returnByValue: true });
    console.log('== ' + spec.label + ' (' + spec.route + ') ==');
    const v = r.result && r.result.value ? r.result.value : {};
    Object.keys(v).forEach((k) => console.log('  ' + k.padEnd(18) + JSON.stringify(v[k])));
    console.log('');
    measured[spec.route] = v;
  }

  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(ud, { recursive: true, force: true });

  if (!ASSERT) {
    return 0;
  }
  console.log('== 红线断言 (--assert) ==');
  let failed = 0;
  const house = (measured['/houseManage'] || {})['首屏可见数据行'] || {};
  const checks = [
    ['房源管理行高 ≤72px', house.height > 0 && house.height <= 72, '实际 ' + house.height + 'px'],
    ['房源管理首屏 ≥10 行', house.inViewport >= 10, '实际 ' + house.inViewport + ' 行'],
  ];
  checks.forEach(([name, pass, detail]) => {
    console.log((pass ? '  ✓ ' : '  ✗ ') + name + '  → ' + detail);
    if (!pass) failed++;
  });
  console.log(failed ? '[FAIL] ' + failed + ' 项红线未过' : '[OK] 红线全部达标');
  return failed ? 1 : 0;
}

main().then((c) => (process.exitCode = c)).catch((e) => { console.log('FATAL: ' + e.message); process.exitCode = 1; });
