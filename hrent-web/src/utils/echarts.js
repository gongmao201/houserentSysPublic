/**
 * ECharts 唯一出口：按需注册，全站禁止 `import * as echarts from 'echarts'`。
 *
 * 为什么不用 `echarts/charts`、`echarts/components`、`echarts/renderers` 这三个聚合入口：
 *   它们是 `export * from './lib/export/xxx.js'`，会把全部图表/组件/渲染器一起打进包。
 *   webpack 3 没有 tree-shaking（也不认 package.json 的 sideEffects），实测按聚合入口引入后
 *   vendor chunk 里仍含 sankey/treemap/sunburst/candlestick/boxplot/gauge 等未注册图表。
 *   所以这里改为深层路径引入，只打包真正用到的模块：
 *     图表：line / bar / radar / funnel（各自 import 时已 use(install) 自动注册）
 *     组件：tooltip / grid / legend / title（同上）
 *     渲染器：installCanvasRenderer（需显式 use）
 */
import * as echarts from 'echarts/core';
import 'echarts/lib/chart/line.js';
import 'echarts/lib/chart/bar.js';
import 'echarts/lib/chart/radar.js';
import 'echarts/lib/chart/funnel.js';
import 'echarts/lib/component/tooltip.js';
import 'echarts/lib/component/grid.js';
import 'echarts/lib/component/legend.js';
import 'echarts/lib/component/title.js';
import { install as CanvasRenderer } from 'echarts/lib/renderer/installCanvasRenderer.js';

echarts.use([CanvasRenderer]);

export default echarts;

/**
 * 读取 tokens.css 里的颜色变量，供 ECharts 配置使用（图表配置不能写死十六进制色值）。
 * @param {string} name CSS 变量名，如 '--brand-primary'
 * @param {string} fallback 取不到时的兜底（仅在 tokens.css 未加载时生效）
 */
export function tokenColor(name, fallback) {
  if (typeof window === 'undefined' || !window.getComputedStyle) {
    return fallback;
  }
  const value = window.getComputedStyle(document.documentElement).getPropertyValue(name);
  return (value || '').trim() || fallback;
}
