// 一次性探针：用 CDP 打开 AI 配置中心，读 Vue 组件里 controls 的真实值，
// 用来证明「界面显示的 max_tokens=1」不是后端返回的 1，而是前端吞下了 0 再被控件夹取。
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'http://127.0.0.1:8888/hrent';
const WEB = BASE + '/web/index.html';
const PORT = 9455;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const lr = await fetch(BASE + '/user/loginJson', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ loginName: 'admin', password: '123456' }),
  }).then((r) => r.json());
  const token = lr.data;

  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'hrent-probe-'));
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    ['--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + ud,
     '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });

  let ws;
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    try {
      const list = await fetch('http://127.0.0.1:' + PORT + '/json/list').then((r) => r.json());
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new globalThis.WebSocket(page.webSocketDebuggerUrl); break; }
    } catch (e) { /* 等待浏览器起来 */ }
  }
  if (!ws) { console.log('CDP 未就绪'); proc.kill(); return; }
  // 必须等 socket 进入 OPEN 再发帧，否则 undici 的 WebSocket 会抛 InvalidStateError
  if (ws.readyState !== 1) await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });

  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const send = (method, params) => new Promise((res) => {
    const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method, params: params || {} }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: WEB + '#/login' });
  await sleep(1500);
  // 注入真实登录态后进入 AI 配置中心
  await send('Runtime.evaluate', {
    expression: `localStorage.setItem('token', ${JSON.stringify(token)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify({ role: 2, id: '1', loginName: 'admin' }))});`,
  });
  await send('Page.navigate', { url: WEB + '#/aiSettings' });
  await sleep(5000);

  const probe = await send('Runtime.evaluate', {
    expression: `(() => {
      const el = document.querySelector('.ai-settings, .el-form');
      let vm = null, node = document.querySelector('#app');
      // Vue 2 实例挂在根节点 __vue__ 上，向下找持有 controls 的那个组件
      const walk = (n, d) => {
        if (!n || d > 12) return null;
        if (n.__vue__ && n.__vue__.controls && n.__vue__.controls.maxTokens !== undefined) return n.__vue__;
        for (const c of (n.$children || [])) { const hit = walk(c, d + 1); if (hit) return hit; }
        return null;
      };
      if (node && node.__vue__) vm = walk(node.__vue__, 0);
      const numInput = [...document.querySelectorAll('.el-input-number input')].map(i => i.value);
      return JSON.stringify({
        vue_controls: vm ? { enabled: vm.controls.enabled, temperature: vm.controls.temperature, maxTokens: vm.controls.maxTokens, retries: vm.controls.retries } : 'not found',
        dom_number_inputs: numInput
      }, null, 1);
    })()`,
    returnByValue: true,
  });
  console.log('=== 组件内 controls 真值 vs DOM 显示值 ===');
  console.log(probe.result && probe.result.value ? probe.result.value : JSON.stringify(probe));
  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(ud, { recursive: true, force: true });
  process.exit(0);
})();
