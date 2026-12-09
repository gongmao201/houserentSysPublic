<template>
  <span v-if="displayText" class="status-badge" :class="'status-badge--' + tone">
    <span class="status-badge__dot" aria-hidden="true"></span>
    <span class="status-badge__text">{{ displayText }}</span>
  </span>
</template>

<script>
/**
 * 业务状态胶囊（带 6px 圆点）。
 *
 * 文案一律取 constants/enums.js，组件内不再写第二份中文，避免同一状态
 * 在列表、抽屉、小程序三处叫法不一致。
 * 颜色只走 --state-*-bg / --state-*-text，业务页面不需要判断状态色。
 *
 * 用法：
 *   <StatusBadge type="lease" :value="row.status" />
 *   <StatusBadge type="house" :value="row.state" text="已出租 · 已核验" />
 */
import {
  HOUSE_STATES,
  LEASE_STATUSES,
  REPAIR_STATUSES,
  BILL_STATUSES,
  REVIEW_STATUSES,
  labelOf
} from '../../constants/enums';

const LISTS = {
  house: HOUSE_STATES,
  lease: LEASE_STATUSES,
  repair: REPAIR_STATUSES,
  bill: BILL_STATUSES,
  review: REVIEW_STATUSES
};

/**
 * 状态 → 语义色调。
 * 正向终态 success、进行中 brand、待处理 warning、异常 danger、其余 neutral。
 * 未知值统一 neutral，不抛错、不渲染空白（后端新增枚举时不至于把列表打挂）。
 */
const TONES = {
  house: { 0: 'warning', 1: 'success', 2: 'brand' },
  lease: { ACTIVE: 'brand', EXPIRED: 'neutral', TERMINATED: 'neutral', CANCELLED: 'neutral' },
  repair: {
    CREATED: 'warning',
    ACCEPTED: 'brand',
    ON_SITE: 'brand',
    COMPLETED: 'success',
    ACCEPTED_BY_TENANT: 'success',
    CANCELLED: 'neutral'
  },
  bill: { UNPAID: 'warning', MARKED: 'brand', PAID: 'success', OVERDUE: 'danger' },
  review: { PUBLISHED: 'success', APPEALING: 'warning', HIDDEN: 'neutral' }
};

export default {
  name: 'StatusBadge',
  props: {
    type: {
      type: String,
      required: true,
      validator: function (v) {
        return Object.prototype.hasOwnProperty.call(LISTS, v);
      }
    },
    /** 原始枚举值：存量数字枚举（house）与 v2 字符串枚举都支持 */
    value: { type: [String, Number], default: '' },
    /** 覆盖文案；不传则按 type + value 从 enums 取 */
    text: { type: String, default: '' }
  },
  computed: {
    normalized() {
      if (this.value === '' || this.value === null || this.value === undefined) {
        return '';
      }
      if (this.type === 'house') {
        return Number(this.value);
      }
      return String(this.value).toUpperCase();
    },
    tone() {
      const map = TONES[this.type] || {};
      return map[this.normalized] || 'neutral';
    },
    displayText() {
      if (this.text) {
        return this.text;
      }
      if (this.normalized === '') {
        return '';
      }
      const label = labelOf(LISTS[this.type] || [], this.normalized);
      return label === undefined || label === null || label === '' ? '—' : label;
    }
  }
};
</script>

<style scoped>
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  max-width: 100%;
  padding: 2px var(--space-2);
  border-radius: var(--radius-pill);
  font-size: var(--font-caption);
  line-height: 1.5;
  white-space: nowrap;
  vertical-align: middle;
}

.status-badge__dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: currentColor;
}

.status-badge__text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-badge--success {
  background-color: var(--state-success-bg);
  color: var(--state-success-text);
}

.status-badge--brand {
  background-color: var(--state-brand-bg);
  color: var(--brand-primary);
}

.status-badge--warning {
  background-color: var(--state-warning-bg);
  color: var(--state-warning-text);
}

.status-badge--danger {
  background-color: var(--state-danger-bg);
  color: var(--state-danger-text);
}

.status-badge--neutral {
  background-color: var(--state-neutral-bg);
  color: var(--state-neutral-text);
}
</style>
