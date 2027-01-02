#!/usr/bin/env node
/*
 * 图表规范门禁（docs/65 §7.2）：把「图表先讲对再讲美」里可静态检查的三条落成脚本。
 *
 *   1) echarts.init( 只允许出现在 hrent-web/src/utils/chart.js —— 页面直接 init 会绕过主题、
 *      不会进 store 做 resize/dispose（窗口一缩放就歪、切路由泄漏实例）。
 *   2) smooth: true 命中即红 —— 平滑曲线会把稀疏/双峰数据画成误导性的滑梯（docs/60 旧问题）。
 *   3) title: { 出现在 render* option 里给警告（非致命）—— 标题应写在 ChartCard 卡头，不画进 canvas。
 *
 * 用法：node scripts/check-chart-style.js
 * 退出码：0 = 通过（可带警告）；1 = 有红线违规。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'hrent-web/src');
const INIT_ALLOW = path.join('utils', 'chart.js');

function walk(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(vue|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

// 去掉注释，避免把「注释里举例的 echarts.init(」判成违规
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

function main() {
  const files = walk(SRC, []);
  const errors = [];
  const warnings = [];

  for (const f of files) {
    const rel = path.relative(ROOT, f);
    const raw = fs.readFileSync(f, 'utf8');
    const code = stripComments(raw);
    const lines = raw.split(/\r?\n/);

    const check = (re, onHit) => {
      code.split('\n').forEach((line, i) => {
        if (re.test(line)) onHit(i + 1, lines[i] ? lines[i].trim().slice(0, 100) : '');
      });
    };

    if (path.relative(SRC, f) !== INIT_ALLOW) {
      check(/\becharts\.init\s*\(/, (ln, t) => errors.push({
        file: rel, line: ln, rule: 'echarts.init 只允许在 utils/chart.js', text: t
      }));
    }
    check(/\bsmooth\s*:\s*true\b/, (ln, t) => errors.push({
      file: rel, line: ln, rule: 'smooth:true 禁止（稀疏/双峰数据会被画成误导曲线）', text: t
    }));
    // 只对图表 option 里的标题给警告（而非组件 prop / 主题里 title:{show:false} 这类合法写法）：
    // 命中行前 40 行出现过 setOption / series / 图型声明 / render* 函数，才认为是 option 对象
    check(/\btitle\s*:\s*\{/, (ln, t) => {
      if (/show\s*:\s*false/.test(t)) return;
      const near = lines.slice(Math.max(0, ln - 40), ln).join('\n');
      if (/setOption|series\s*:|type\s*:\s*['"](line|bar|funnel|radar|pie)['"]|function\s+render\w*\s*\(|render[A-Z]\w*\s*\(/.test(near)) {
        warnings.push({ file: rel, line: ln, rule: '图表 option.title 应收敛到 ChartCard 卡头', text: t });
      }
    });
  }

  console.log(`[chart-style] 扫描 ${files.length} 个文件（hrent-web/src/**/*.{vue,js}）`);
  warnings.forEach((w) => console.log(`  [WARN] ${w.file}:${w.line} ${w.rule}\n         ${w.text}`));
  if (errors.length) {
    errors.forEach((e) => console.log(`  [FAIL] ${e.file}:${e.line} ${e.rule}\n         ${e.text}`));
    console.log(`[FAIL] ${errors.length} 处图表规范违规，${warnings.length} 处警告`);
    return 1;
  }
  console.log(`[OK] 图表规范通过（0 违规，${warnings.length} 处警告）`);
  return 0;
}

process.exitCode = main();
