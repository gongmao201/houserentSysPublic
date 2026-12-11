#!/usr/bin/env node
/*
 * 图标校验：找出「类名写了、但 Element UI 里不存在、因此根本不渲染字形」的 el-icon-*。
 *
 * 为什么不能只查 DOM 节点：失效图标的 <i> 节点是存在的，只是没有 ::before 字形，
 * 所以「有没有 <i>」查不出来，必须校验类名是否在真实字体表里（docs/60 N2 的教训）。
 *
 * 两种模式：
 *   node scripts/check-icons.js --scan            静态扫源码，比对 Element UI 图标白名单
 *   node scripts/check-icons.js --route=/workbench 用 CDP 实测 ::before 的 content/font-family
 * 退出码：0 = 无失效图标；1 = 有失效图标（可直接挂 CI）。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..');

// Element UI 2.15 图标白名单：直接从 node_modules 的样式里抠，避免凭记忆列名单
function loadIconWhitelist() {
  const candidates = [
    path.join(ROOT, 'hrent-web/node_modules/element-ui/lib/theme-chalk/icon.css'),
    path.join(ROOT, 'hrent-web/node_modules/element-ui/packages/theme-chalk/src/icon.scss'),
  ];
  for (const f of candidates) {
    if (!fs.existsSync(f)) continue;
    const css = fs.readFileSync(f, 'utf8');
    const set = new Set();
    for (const m of css.matchAll(/\.el-icon-([a-z0-9-]+)\s*[:{]/g)) set.add('el-icon-' + m[1]);
    if (set.size > 50) return { set, source: f.replace(ROOT + path.sep, ''), exact: true };
  }
  return { set: new Set(), source: null, exact: false };
}

function walkVue(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkVue(p, out);
    else if (e.name.endsWith('.vue')) out.push(p);
  }
  return out;
}

function scan() {
  const { set, source, exact } = loadIconWhitelist();
  if (!exact) {
    console.log('[WARN] 找不到 element-ui 图标样式文件，无法建立白名单（先 npm install hrent-web）');
    console.log('       已尝试：hrent-web/node_modules/element-ui/lib/theme-chalk/icon.css');
    return 2;
  }
  console.log(`[白名单] 来自 ${source}，共 ${set.size} 个真实图标`);

  const files = walkVue(path.join(ROOT, 'hrent-web/src'), []);
  const bad = [];
  const used = new Set();
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      for (const m of line.matchAll(/\bel-icon-([a-z0-9-]+)/g)) {
        const cls = 'el-icon-' + m[1];
        used.add(cls);
        if (!set.has(cls)) bad.push({ file: path.relative(ROOT, f), line: idx + 1, cls, text: line.trim().slice(0, 90) });
      }
    });
  }
  console.log(`[扫描] ${files.length} 个 .vue，引用 ${used.size} 个不同图标类`);

  // 侧栏 icon 字段漏配的排查交给 CDP 模式做（静态扫分不清一级项与子项，会误报），
  // 这里只统计菜单里配了多少个 icon，便于对照 DOM 结果。
  const menuFile = path.join(ROOT, 'hrent-web/src/components/common/MyMenu.vue');
  if (fs.existsSync(menuFile)) {
    const n = (fs.readFileSync(menuFile, 'utf8').match(/\bicon\s*:\s*'el-icon-/g) || []).length;
    console.log(`[参考] MyMenu.vue 配置了 ${n} 个 icon 字段；一级项漏配请用 --route=/workbench 的 DOM 模式判定`);
  }

  if (!bad.length) {
    console.log('[OK] 全部图标类名真实存在');
    return 0;
  }
  console.log(`[FAIL] 失效图标 ${bad.length} 处：`);
  for (const b of bad) console.log(`  ${b.file}:${b.line}  ${b.cls}   ${b.text}`);
  return 1;
}

// ---------- CDP 模式：实测字形是否真的渲染出来 ----------
function getPageTarget(port) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/json' }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => {
        try {
          const t = JSON.parse(b).find((x) => x.type === 'page' && /localhost|127\.0\.0\.1/.test(x.url));
          t ? resolve(t) : reject(new Error('没有可连的页面 target'));
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket 连接失败')); });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      const ed = r.result.exceptionDetails;
      // 只报 text 会只剩一个 "Uncaught"，必须带上异常值才排得动
      const detail = (ed.exception && (ed.exception.description || ed.exception.value)) || ed.text || '未知异常';
      throw new Error(String(detail).split(String.fromCharCode(10))[0]);
    }
    return r.result && r.result.result ? r.result.result.value : undefined;
  };
  return { send, evaluate, close: () => ws.close() };
}

async function probe(route) {
  const port = Number((process.argv.find((a) => a.startsWith('--port=')) || '--port=9333').split('=')[1]);
  const base = (process.argv.find((a) => a.startsWith('--base=')) || '--base=http://127.0.0.1:8888/hrent').split('=').slice(1).join('=');
  const t = await getPageTarget(port);
  const c = await cdp(t.webSocketDebuggerUrl);

  // 未登录时路由守卫会把页面踢回 /login，侧栏压根不渲染，因此先拿真 token 注入。
  // 流程与 capture-readme-screenshots.js 一致：loginJson 拿 token，再用 token 换 loginData（守卫按 role 放行）
  const api = (p, opt) => new Promise((res, rej) => {
    const body = opt && opt.body ? opt.body : null;
    const req = http.request(base + p, Object.assign({ method: body ? 'POST' : 'GET' }, opt, body ? { headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, (opt && opt.headers) || {}) } : {}), (r) => {
      let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { res({ _raw: b }); } });
    });
    req.on('error', rej); if (body) req.write(body); req.end();
  });
  const r = await api('/user/loginJson', { body: JSON.stringify({ loginName: process.env.HRENT_LOGIN || 'admin', password: process.env.HRENT_PWD || '123456' }) });
  if (String(r.code) !== '200' || !r.data) { console.log('[FAIL] 登录失败：' + JSON.stringify(r).slice(0, 160)); c.close(); return 1; }
  const token = r.data;
  const me = await api('/user/getLoginData', { headers: { token } });
  const loginData = me && me.data ? me.data : { role: 2 };
  const WEB = base + '/web/index.html';
  await c.send('Page.navigate', { url: WEB + '#/login' }); // 先落到同源页面才能写 localStorage
  await new Promise((x) => setTimeout(x, 2500));
  await c.evaluate(`localStorage.setItem('token', ${JSON.stringify(token)});
    localStorage.setItem('loginData', ${JSON.stringify(JSON.stringify(loginData))}); 'ok'`);
  await c.send('Page.navigate', { url: WEB + '#' + route });
  await new Promise((x) => setTimeout(x, 4500));
  const res = await c.evaluate(`(() => {
    const seen = {};
    document.querySelectorAll('i[class*="el-icon-"]').forEach(el => {
      const cls = [...el.classList].find(x => x.startsWith('el-icon-'));
      if (!cls) return;
      const cs = getComputedStyle(el, '::before');
      const content = (cs.content || '').replace(/^"|"$/g, '');
      // 真实图标：::before 有非空 content 且 font-family 指向 element-icons
      const rendered = content && content !== 'none' && /element-icons/i.test(cs.fontFamily || '');
      if (!seen[cls]) seen[cls] = { rendered, count: 0, fontFamily: cs.fontFamily || '(空)' };
      seen[cls].count++;
    });
    const bad = Object.entries(seen).filter(([, v]) => !v.rendered).map(([k, v]) => k + ' ×' + v.count + ' fontFamily=' + v.fontFamily);
    // 一级菜单项：只取「最外层 .el-menu 的直接子元素」。Element UI 折叠分组的子项也在 DOM 里
    // （只是隐藏），用后代选择器会把它们误算成一级，故必须按 parentNode 收口，并只看可见项。
    const root = document.querySelector('.el-menu');
    const top = root ? [...root.children].filter(el => el.classList.contains('el-submenu') || el.classList.contains('el-menu-item')).map(el => {
      const box = el.getBoundingClientRect();
      const title = el.classList.contains('el-submenu') ? el.querySelector(':scope > .el-submenu__title') : el;
      const i = title ? title.querySelector(':scope > i') : null;   // 直接子 i，避开右侧展开箭头
      const hasGlyph = !!i && /el-icon-/.test(i.className) && (() => {
        const cs = getComputedStyle(i, '::before');
        return cs.content && cs.content !== 'none' && /element-icons/i.test(cs.fontFamily || '');
      })();
      return { text: String(((title && title.innerText) || el.innerText || '')).split(String.fromCharCode(10))[0].trim().slice(0, 12),
               hasGlyph, hasNode: !!i, visible: box.height > 0 };
    }) : [];
    const topVisible = top.filter(x => x.visible);
    const topMissing = topVisible.filter(x => !x.hasGlyph)
      .map(x => x.text + (x.hasNode ? '(有节点无字形)' : '(未配icon)'));
    return JSON.stringify({ total_classes: Object.keys(seen).length, bad, top_total: topVisible.length,
      top_missing: topMissing, top_all: topVisible.map(x => (x.hasGlyph ? 'OK  ' : 'MISS') + ' ' + x.text) });
  })()`);
  const parsed = JSON.parse(res);
  // 零渲染守卫：页面没起来 / 被踢回登录页时计数也是 0，若直接放行就是「假通过」
  const href = await c.evaluate('location.href');
  if (!parsed.total_classes && !parsed.top_total) {
    console.log(`[FAIL] 页面未渲染出任何图标节点（当前 URL: ${href}）——多半是登录态没生效或服务没起，` +
      `这不是「没有失效图标」，而是「没测到」。请先确认 8888 在跑且 --base 正确`);
    c.close();
    return 1;
  }
  console.log(`[CDP 实测 ${route}] 页面渲染 ${parsed.total_classes} 个图标类，一级菜单 ${parsed.top_total} 个（URL: ${href}）`);
  if (parsed.bad.length) {
    console.log('  无字形的类名：');
    for (const b of parsed.bad) console.log('    ' + b);
  } else {
    console.log('  页面内出现的图标类名全部有字形');
  }
  console.log(`  一级菜单项 ${parsed.top_total} 个，其中无可见字形：${parsed.top_missing.length ? parsed.top_missing.join('、') : '无'}`);
  if (process.argv.includes('--verbose') && parsed.top_all) {
    console.log('  逐项：' + parsed.top_all.join(' | '));
  }
  c.close();
  return parsed.bad.length || parsed.top_missing.length ? 1 : 0;
}

(async () => {
  const argRoute = process.argv.find((a) => a.startsWith('--route='));
  if (argRoute) process.exit(await probe(argRoute.split('=')[1]));
  process.exit(scan());
})();
