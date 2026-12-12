/**
 * 枚举与中文标签单一来源。
 *
 * 出处：docs/13_API接口规范.md §6.4「状态与枚举映射（前端不要自己造）」。
 * 存量接口是数字枚举（state 0/1/2），v2 是大写字符串枚举，两套在这里各归各的，
 * 页面模板里不再写魔法值。标签文案与各页现有实现保持一致（不改线上文案）。
 */

/**租约状态（v2 字符串枚举） */
export const LEASE_STATUSES = [
  { value: 'ACTIVE', label: '生效中' },
  { value: 'EXPIRED', label: '已到期' },
  { value: 'TERMINATED', label: '已退租' },
  { value: 'CANCELLED', label: '已解约' }
];

/**报修状态（v2 字符串枚举，状态机 CREATED → ACCEPTED → ON_SITE → COMPLETED → ACCEPTED_BY_TENANT） */
export const REPAIR_STATUSES = [
  { value: 'CREATED', label: '待接单' },
  { value: 'ACCEPTED', label: '已接单' },
  { value: 'ON_SITE', label: '上门中' },
  { value: 'COMPLETED', label: '已完成' },
  { value: 'ACCEPTED_BY_TENANT', label: '已验收' },
  { value: 'CANCELLED', label: '已取消' }
];

/**报修故障类型 */
export const REPAIR_TYPES = [
  { value: 'WATER', label: '水暖' },
  { value: 'ELECTRIC', label: '电路' },
  { value: 'DOOR_WINDOW', label: '门窗' },
  { value: 'APPLIANCE', label: '家电' },
  { value: 'OTHER', label: '其他' }
];

/**
 * 报修状态 → 可执行动作（与后端 RepairService.TRANSITIONS 一一对应）。
 *
 * 关于 cancel 的口径冲突（详见交付「风险与未决项」）：
 *   - docs/13 §4.4 接口表与 docs/23 T-03 写「仅 CREATED 可取消」；
 *   - 但后端实际 TRANSITIONS 允许 CREATED/ACCEPTED/ON_SITE/COMPLETED → CANCELLED，
 *     落地裁决 §3.4 明确「取消工单（现状保留）」；
 *   - 前端按「功能不减 + 仓库实际」保留 4 个非终态的取消入口。
 *     若 BE 后续把 edgeOf 收窄到仅 CREATED，再把下面三处 cancel 去掉即可。
 */
export const REPAIR_ACTIONS = {
  CREATED: [{ action: 'accept', label: '接单' }, { action: 'cancel', label: '取消' }],
  ACCEPTED: [{ action: 'arrive', label: '上门' }, { action: 'cancel', label: '取消' }],
  ON_SITE: [{ action: 'complete', label: '完成' }, { action: 'cancel', label: '取消' }],
  COMPLETED: [{ action: 'confirm', label: '验收' }, { action: 'cancel', label: '取消' }]
};

/**报修流转步骤（el-steps 用，顺序即状态机顺序） */
export const REPAIR_STEPS = ['CREATED', 'ACCEPTED', 'ON_SITE', 'COMPLETED', 'ACCEPTED_BY_TENANT'];

/**报修日志操作人角色（后端 RepairService.roleOf：ADMIN / LANDLORD / TENANT） */
export const REPAIR_OPERATOR_ROLES = [
  { value: 'ADMIN', label: '管理员' },
  { value: 'LANDLORD', label: '房东' },
  { value: 'TENANT', label: '租客' }
];

/**账单状态（UNPAID → MARKED → PAID，逾期为 OVERDUE） */
export const BILL_STATUSES = [
  { value: 'UNPAID', label: '待缴' },
  { value: 'MARKED', label: '租客已标记' },
  { value: 'PAID', label: '已到账' },
  { value: 'OVERDUE', label: '逾期' }
];

/**账单明细项类型（追加明细用；月租 RENT 由后端生成） */
export const BILL_ITEM_TYPES = [
  { value: 'WATER', label: '水费' },
  { value: 'ELECTRIC', label: '电费' },
  { value: 'PROPERTY', label: '物业费' },
  { value: 'OTHER', label: '其他' }
];

/**账单明细项类型（含月租，详情展示用） */
export const BILL_ITEM_TYPES_ALL = [{ value: 'RENT', label: '月租' }].concat(BILL_ITEM_TYPES);

/**线下缴费渠道 */
export const BILL_CHANNELS = [
  { value: 'offline_wechat', label: '线下微信' },
  { value: 'offline_alipay', label: '线下支付宝' },
  { value: 'offline_cash', label: '线下现金' }
];

/**评价状态 */
export const REVIEW_STATUSES = [
  { value: 'PUBLISHED', label: '已发布' },
  { value: 'APPEALING', label: '申诉中' },
  { value: 'HIDDEN', label: '已隐藏' }
];

/**平台核验 8 项（键名与后端 /api/v2/rating/audit 的 items 一致） */
export const AUDIT_KEYS = [
  'photoReal', 'addressVerified', 'facilityMatch', 'priceReasonable',
  'contractUploaded', 'safetyChecked', 'depositRuleClear', 'noComplaint'
];

export const AUDIT_LABELS = {
  photoReal: '照片真实',
  addressVerified: '地址可核验',
  facilityMatch: '设施一致',
  priceReasonable: '价格合理',
  contractUploaded: '合同已上传',
  safetyChecked: '消防安全',
  depositRuleClear: '押付规则',
  noComplaint: '无投诉'
};

/**
 * 平台核验 8 项权重与通过线（抄录自后端 RatingService.AUDIT_WEIGHTS / AUDIT_CORE_KEYS / AUDIT_PASS_SCORE）。
 * 仅用于前端「实时预览核验分」，最终分数以 POST /rating/audit 的返回值为准。
 */
export const AUDIT_WEIGHTS = {
  photoReal: 0.20,
  addressVerified: 0.20,
  facilityMatch: 0.15,
  priceReasonable: 0.15,
  contractUploaded: 0.10,
  safetyChecked: 0.10,
  depositRuleClear: 0.05,
  noComplaint: 0.05
};

/**核心项：任一不通过即不予上架（避免靠权重凑分绕过照片/地址/消防） */
export const AUDIT_CORE_KEYS = ['photoReal', 'addressVerified', 'safetyChecked'];

/**上架审核通过线：8 项加权 ≥ 3.00 且核心项全通过 */
export const AUDIT_PASS_SCORE = 3.0;

/**
 * 本地预览核验结果：Σ(权重 × 5)，保留两位；核心项全过且 ≥3.00 视为通过。
 * @param {Object} items 8 项布尔映射（键名与 AUDIT_KEYS 一致）
 */
export function auditPreview(items) {
  const src = items || {};
  let score = 0;
  let hit = 0;
  AUDIT_KEYS.forEach(function (key) {
    if (src[key]) {
      score += AUDIT_WEIGHTS[key] * 5;
      hit += 1;
    }
  });
  const rounded = Math.round(score * 100) / 100;
  const corePassed = AUDIT_CORE_KEYS.every(function (key) { return !!src[key]; });
  return {
    score: rounded,
    hit: hit,
    total: AUDIT_KEYS.length,
    corePassed: corePassed,
    passed: corePassed && rounded >= AUDIT_PASS_SCORE
  };
}

/**AI 推荐标签键 → 中文（与 AiRecommend 表单现有 checkbox 文案一致） */
export const AI_TAG_LABELS = {
  pet: '养宠',
  metro: '近地铁',
  elevator: '电梯',
  sunny: '采光'
};

/**房源评分维度（房源对象） */
export const HOUSE_DIMENSIONS = {
  decoration: '装修',
  location: '地段',
  costPerformance: '性价比',
  landlordCoop: '房东配合',
  noise: '隔音'
};

/**房东评分维度 */
export const LANDLORD_DIMENSIONS = {
  responseSpeed: '响应速度',
  repairSpeed: '维修速度',
  depositRefund: '押金退还',
  communication: '沟通态度'
};

/**存量房源状态（数字枚举，HouseResource.state） */
export const HOUSE_STATES = [
  { value: 0, label: '审核中' },
  { value: 1, label: '已发布' },
  { value: 2, label: '已出租' }
];

/**存量出租类型（数字枚举，HouseResource.rentType） */
export const RENT_TYPES = [
  { value: 0, label: '整租' },
  { value: 1, label: '合租' }
];

/**枚举 → 中文标签；无匹配时原样返回（与 view/v2/common.js 的 enumLabel 行为一致） */
export function labelOf(list, value) {
  const hit = (list || []).filter(function (x) { return x.value === value; });
  return hit.length ? hit[0].label : value;
}

/**
 * 值是否命中枚举定义。
 * labelOf 对未知值会「原样返回」，所以不能用「标签非空」判断状态是否认识：
 * 后端下发数字 9 时会渲染出一个只有“9”的标签，比空标签更让人困惑。
 */
export function hasEnum(list, value) {
  return (list || []).filter(function (x) { return x.value === value; }).length > 0;
}
