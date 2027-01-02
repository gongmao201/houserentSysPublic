/**
 * ECharts 主题（唯一出口）。
 *
 * [docs65-2.0.0] 之前 12 个图表实例各写各的 option，像 ECharts 默认示例；
 * 现在所有颜色/字号都从 tokens.css 的 CSS 变量读取，图表与界面用同一套色。
 *
 * 约束：
 *   1) 禁止在这里写色值字面量（scripts/check-web-colors.sh 会拦），只能 tokenColor()；
 *   2) 主题对象每次调用都重建：tokenColor 读的是「当前」CSS 变量，
 *      适老模式/主题切换后不跟随会串色；
 *   3) 不启用 canvas 内标题（title.show=false）：标题由 ChartCard 的 HTML 卡头承担，
 *      否则同一句话会在卡头和画布里各出现一次。
 */
import { tokenColor } from './echarts';

/** 读 token；取不到时返回 undefined，交给 ECharts 自己的默认值（不写死兜底色） */
function c(name) {
  return tokenColor(name) || undefined;
}

export function buildHrentTheme() {
  const cats = [
    c('--chart-cat1'),
    c('--chart-cat2'),
    c('--chart-cat3'),
    c('--chart-cat4'),
    c('--chart-cat5'),
    c('--chart-cat6')
  ].filter(Boolean);

  const theme = {
    backgroundColor: 'transparent',
    textStyle: {
      fontFamily: c('--font-family'),
      color: c('--text-secondary')
    },
    title: { show: false },
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    categoryAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: c('--text-muted'), fontSize: 12, hideOverlap: true },
      splitLine: { show: false }
    },
    valueAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: c('--text-muted'), fontSize: 12 },
      splitLine: { show: true, lineStyle: { color: c('--chart-grid'), type: 'dashed' } }
    },
    tooltip: {
      backgroundColor: c('--bg-card'),
      borderColor: c('--border-light'),
      borderWidth: 1,
      textStyle: { color: c('--text-primary'), fontSize: 13 },
      extraCssText: 'box-shadow: var(--shadow-floating); border-radius: var(--radius-btn);'
    },
    // 不设 top/right：图例位置由各图自己给（主题里写死 top:0 会和图表自己的 bottom:0 叠加，
    // 两个方向同时被约束时 ECharts 会把图例盒拉成整屏高）
    legend: {
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 6,
      textStyle: { color: c('--text-secondary'), fontSize: 12 }
    },
    bar: {
      barMaxWidth: 22,
      itemStyle: { borderRadius: [6, 6, 0, 0] }
    },
    line: {
      // 禁止 smooth：稀疏数据上的平滑曲线会画出并不存在的「趋势」
      smooth: false,
      symbol: 'circle',
      symbolSize: 6,
      lineStyle: { width: 2.5 }
    },
    radar: {
      symbolSize: 4,
      splitNumber: 4,
      axisName: { color: c('--text-secondary'), fontSize: 12 },
      splitLine: { lineStyle: { color: c('--chart-grid') } },
      splitArea: { areaStyle: { color: [c('--bg-card'), c('--brand-primary-soft')] } },
      axisLine: { lineStyle: { color: c('--chart-grid') } }
    },
    funnel: {
      gap: 2,
      // 标签放到色块外侧，避免压在色块上读不清
      label: { position: 'right', color: c('--text-primary'), fontSize: 12 }
    }
  };

  if (cats.length) {
    theme.color = cats;
  }
  return theme;
}
