#!/usr/bin/env node
/**
 * 发布前仓库卫生检查（零依赖，Node 14+）。
 *
 * 用法：node scripts/check-release-hygiene.js
 * CI 里作为独立步骤跑，任一项失败退出码 1。
 *
 * 覆盖本轮复核发现的“可复现/泄露”类问题：
 *   1. 小程序 miniprogram_npm 是否入库（fresh clone 能否直接编译）
 *   2. project.config.json 是否仍用真实 appid
 *   3. 仓库内是否出现真实 appid 形态（wx + 16 位十六进制）
 *   4. 管理端 CSP 是否残留 unsafe-eval
 *   5. 3D 产物是否只有一份（static/preview3d，不允许 public/preview3d 回潮）
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];

function exists(p) {
  return fs.existsSync(path.join(root, p));
}

function read(p) {
  return fs.readFileSync(path.join(root, p), 'utf8');
}

// 1) 小程序可复现构建
if (!exists('hrent-wechat/miniprogram_npm/@vant/weapp')) {
  errors.push('缺少 hrent-wechat/miniprogram_npm/@vant/weapp：fresh clone 无法编译。请在小程序目录执行 npm i + 开发者工具「构建 npm」并提交产物。');
}

// 2) 真实 appid
try {
  const cfg = JSON.parse(read('hrent-wechat/project.config.json'));
  if (!cfg.appid || cfg.appid !== 'touristappid') {
    errors.push('hrent-wechat/project.config.json 的 appid 不是 touristappid（当前：' + (cfg.appid || '空') + '）');
  }
} catch (e) {
  errors.push('无法解析 hrent-wechat/project.config.json：' + e.message);
}

// 3) 全仓真实 appid 形态（排除 node_modules / .git / target / dist）
const APPID_RE = /\bwx[0-9a-f]{16}\b/;
function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (['node_modules', '.git', 'target', 'dist', 'miniprogram_npm'].includes(name)) continue;
    const full = path.join(dir, name);
    const stat = fs.lstatSync(full);
    if (stat.isDirectory()) walk(full, out);
    else if (stat.size < 2 * 1024 * 1024 && /\.(json|js|md|yml|yaml|xml|sql|html|example)$/.test(name)) out.push(full);
  }
  return out;
}
for (const file of walk(root, [])) {
  const text = fs.readFileSync(file, 'utf8');
  if (APPID_RE.test(text)) {
    warnings.push('疑似真实 appid：' + path.relative(root, file));
  }
}

// 4) CSP
try {
  const csp = read('hrent-api/src/main/java/com/wt/hrentSystem/common/security/SecurityHeadersFilter.java');
  // [B20] 只检查「生效的代码」，先剥注释：类里的注释写着「故不收 'unsafe-eval'」，
  // 旧实现用全文 includes 会把这句说明判成「CSP 回退」，导致检查长期假红、被无视。
  const cspCode = csp.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  if (cspCode.includes("'unsafe-eval'")) {
    errors.push('SecurityHeadersFilter 仍包含 unsafe-eval，CSP 收紧被回退。');
  }
} catch (e) {
  warnings.push('未找到 SecurityHeadersFilter.java，跳过 CSP 检查');
}

// 5) 3D 单出口
if (exists('hrent-web/public/preview3d')) {
  errors.push('hrent-web/public/preview3d 仍存在：3D 产物应只保留 hrent-web/static/preview3d（webpack 只拷 static/）。');
}
if (!exists('hrent-web/static/preview3d/index.html')) {
  errors.push('缺少 hrent-web/static/preview3d/index.html：请先在 hrent-preview3d 执行 npm run build。');
}

if (warnings.length) {
  console.warn('⚠ 警告：');
  warnings.forEach((w) => console.warn('  - ' + w));
}
if (errors.length) {
  console.error('✗ 发布卫生检查未通过：');
  errors.forEach((e) => console.error('  - ' + e));
  process.exit(1);
}
console.log('✓ 发布卫生检查通过（' + warnings.length + ' 条警告）');
