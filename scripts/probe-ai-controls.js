// [docs61-2.5 N6] AI 控制参数哨兵值验收探针。
// 原缺陷：接口未配置时返回 maxTokens:0 / temperature:-1.0，前端吞下 0 后
// el-input-number 夹成「1」显示，保存即把单次输出上限写成 1 token。
// 现在断言三件事：
//   1. 后端 snapshot：未配置回 null，不再回 0 / -1.0 哨兵值；
//   2. 界面显示值 = 组件值（无夹取偏差）；
//   3. 保存 300/0.5 后接口回读一致（不被打成 0/1）。
// 用法：node --experimental-websocket scripts/probe-ai-controls.js（退出码 0=全过）
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = 'http://127.0.0.1:8888/hrent';
const WEB = BASE + '/web/index.html';
const PORT = 9455;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass });
  console.log((pass ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

(async () => {
  const lr = await fetch(BASE + '/user/loginJson', {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ loginName: 'admin', password: '123456' }),
  }).then((r) => r.json());
  const token = lr.data;
  const api = (p, opt) => fetch(BASE + p, Object.assign({
    headers: { token: token, 'Content-Type': 'application/json' },
  }, opt || {})).then((r) => r.json());

  console.log('== 1. 后端 snapshot：未配置回 null ==');
  // 先清除运行时覆盖（-1 / 0 = 回未配置），回到基线
  await api('/api/v2/ai/runtime/controls', {
    method: 'POST',
    body: JSON.stringify({ enabled: true, temperature: -1, maxTokens: 0, retries: 0, fallbackToRule: true }),
  }).catch(() => {});
  const snap0 = await api('/api/v2/ai/runtime');
  const d0 = snap0.data || snap0;
  record('未配置时 maxTokens 为 null（非 0）', d0.maxTokens === null || d0.maxTokens === undefined,
    JSON.stringify({ maxTokens: d0.maxTokens, temperature: d0.temperature }));
  record('未配置时 temperature 为 null（非 -1.0）', d0.temperature === null || d0.temperature === undefined,
    'temperature=' + d0.temperature);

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
  if (!ws) { console.log('CDP 未就绪'); proc.kill(); process.exitCode = 1; return; }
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
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression: expression, awaitPromise: true, returnByValue: true });
    const rr = r.result || {};
    return rr.result && rr.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: WEB + '#/login' });
  await sleep(1500);
  await send('Runtime.evaluate', {
    expression: `localStorage.setItem('token', ${JSON.stringify(token)});
localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify({ role: 2, id: '1', loginName: 'admin' }))});`,
  });
  await send('Page.navigate', { url: WEB + '#/aiSettings' });
  await sleep(5000);

  const READ = `(() => {
    const node = document.querySelector('#app');
    const walk = (n, d) => {
      if (!n || d > 14) return null;
      if (n.controls && n.controls.maxTokens !== undefined) return n;
      for (const c of (n.$children || [])) { const hit = walk(c, d + 1); if (hit) return hit; }
      return null;
    };
    const vm = node && node.__vue__ ? walk(node.__vue__, 0) : null;
    const numInput = [...document.querySelectorAll('.el-input-number input')].map(i => i.value);
    return JSON.stringify({ controls: vm ? vm.controls : null, numInput: numInput });
  })()`;

  console.log('');
  console.log('== 2. 界面显示值 = 组件值（无夹取偏差） ==');
  const ui0 = JSON.parse(await evalJs(READ));
  const c0 = ui0.controls || {};
  record('未配置时组件保持默认 256（不是被夹出来的 1）', c0.maxTokens === 256, 'controls.maxTokens=' + c0.maxTokens);
  // 输入框顺序：0=temperature、1=maxTokens、2=retries
  const maxInput = ui0.numInput.length > 1 ? Number(ui0.numInput[1]) : NaN;
  record('DOM 数字输入与组件值一致', maxInput === c0.maxTokens, 'dom=' + maxInput + ' vue=' + c0.maxTokens);

  console.log('');
  console.log('== 3. 保存 300 / 0.5 后接口回读一致 ==');
  const saved = await api('/api/v2/ai/runtime/controls', {
    method: 'POST',
    body: JSON.stringify({ enabled: true, temperature: 0.5, maxTokens: 300, retries: 0, fallbackToRule: true }),
  });
  record('保存接口成功', String(saved.code) === '200', JSON.stringify(saved).slice(0, 120));
  const snap1 = await api('/api/v2/ai/runtime');
  const d1 = snap1.data || snap1;
  record('接口回读 maxTokens=300（未被打成 0/1）', d1.maxTokens === 300, 'maxTokens=' + d1.maxTokens);
  record('接口回读 temperature=0.5', Number(d1.temperature) === 0.5, 'temperature=' + d1.temperature);
  await send('Page.navigate', { url: WEB + '#/login' });
  await sleep(800);
  await send('Page.navigate', { url: WEB + '#/aiSettings' });
  await sleep(5000);
  const ui1 = JSON.parse(await evalJs(READ));
  const c1 = ui1.controls || {};
  const maxInput1 = ui1.numInput.length > 1 ? Number(ui1.numInput[1]) : NaN;
  record('重进界面回填 300/0.5（接口值=界面值）', c1.maxTokens === 300 && Number(c1.temperature) === 0.5 && maxInput1 === 300,
    JSON.stringify({ maxTokens: c1.maxTokens, temperature: c1.temperature, dom: maxInput1 }));

  // 复位为未配置，避免影响后续演示
  await api('/api/v2/ai/runtime/controls', {
    method: 'POST',
    body: JSON.stringify({ enabled: true, temperature: -1, maxTokens: 0, retries: 0, fallbackToRule: true }),
  }).catch(() => {});

  proc.kill('SIGKILL');
  await sleep(300);
  fs.rmSync(ud, { recursive: true, force: true });

  const failed = results.filter((r) => !r.pass);
  console.log('');
  console.log(failed.length ? '[FAIL] ' + failed.length + '/' + results.length + ' 项未过' : '[OK] ' + results.length + ' 项全过');
  process.exitCode = failed.length ? 1 : 0;
})();
