/**
 * 统计粒度相关的公共常量与格式化（数据看板、消息中心共用）。
 *
 * 后端 /api/v2/stats/trend 只接受下面这些 granularity / range 取值，
 * 前端也只暴露同样的白名单，避免出现「前端能选、后端 400」的组合。
 */

/**时间粒度：小时 / 日 / 月 / 年 */
export const GRANULARITIES = [
  { value: 'hour', label: '按小时', range: '24h', xAxisFormat: 'hour' },
  { value: 'day', label: '按日', range: '30d', xAxisFormat: 'day' },
  { value: 'month', label: '按月', range: '12m', xAxisFormat: 'month' },
  { value: 'year', label: '按年', range: '5y', xAxisFormat: 'year' }
];

/**时间范围（按当前粒度自动搭配，这里只给可选项） */
export const RANGES = [
  { value: '24h', label: '最近 24 小时' },
  { value: '7d', label: '最近 7 天' },
  { value: '30d', label: '最近 30 天' },
  { value: '12m', label: '最近 12 个月' },
  { value: '5y', label: '最近 5 年' }
];

/**统计指标 */
export const METRICS = [
  { value: 'apply', label: '成交申请' },
  { value: 'message', label: '消息' },
  { value: 'repair', label: '报修工单' }
];

/**消息类型（与后端 message_name 对齐；空值归 OTHER） */
export const MESSAGE_CATEGORIES = {
  BILL_OVERDUE: '账单逾期',
  HOUSE_AUDIT: '房源审核',
  REPAIR: '报修进度',
  RENT_APPLY: '租房申请',
  SYSTEM: '系统通知',
  OTHER: '其他'
};

/**消息类型 → 中文 */
export function messageCategoryLabel(key) {
  return MESSAGE_CATEGORIES[key] || key || '其他';
}

/**按粒度取默认 range */
export function defaultRange(granularity) {
  const hit = GRANULARITIES.filter(function (g) { return g.value === granularity; })[0];
  return hit ? hit.range : '30d';
}

/**
 * 把后端返回的桶标签（yyyy-MM-dd HH:00 / yyyy-MM-dd / yyyy-MM / yyyy）
 * 格式化成 x 轴展示文本。
 * @param {string} label 后端桶标签
 * @param {string} granularity hour/day/month/year
 */
export function formatBucketLabel(label, granularity) {
  const s = String(label || '');
  if (granularity === 'hour') {
    // yyyy-MM-dd HH:00 → HH:00
    const m = s.match(/(\d{2}:\d{2})$/);
    return m ? m[1] : s;
  }
  if (granularity === 'day') {
    const m = s.match(/^\d{4}-(\d{2}-\d{2})$/);
    return m ? m[1] : s;
  }
  return s;
}

/**
 * tooltip 完整标签（不截断）。
 */
export function fullBucketLabel(label) {
  return String(label || '');
}
