/**
 * 金额换算单一实现。
 * 后端金额字段以「分」为整数存储（moneyFen），展示层统一从这里换算，
 * 禁止在页面里散落 (x / 100).toFixed(2) 副本——副本一旦精度口径不一致，
 * 列表和详情会出现「同一笔账单两个数」。
 */

/** 分 → 元字符串，固定两位；空值返回 '0.00' */
export function fen2yuan(fen) {
  if (fen === null || fen === undefined || fen === '') {
    return '0.00';
  }
  const n = Number(fen);
  if (isNaN(n)) {
    return '0.00';
  }
  return (n / 100).toFixed(2);
}

/** 分 → 元字符串，整数不带小数（列表/卡片报价用，避免「3200.00/月」） */
export function fen2yuanShort(fen) {
  if (fen === null || fen === undefined || fen === '') {
    return '0';
  }
  const n = Number(fen) / 100;
  if (isNaN(n)) {
    return '0';
  }
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/** 分 → 元数值（参与二次计算时用，不要拿字符串算） */
export function fen2yuanNumber(fen) {
  const n = Number(fen);
  return isNaN(n) ? 0 : n / 100;
}

/** 元 → 分（整数），非法输入抛错而不是静默传 NaN 给后端 */
export function yuan2fen(yuan) {
  const n = Number(yuan);
  if (yuan === '' || yuan === null || yuan === undefined || isNaN(n) || n < 0) {
    throw new Error('金额必须是非负数');
  }
  return Math.round(n * 100);
}
