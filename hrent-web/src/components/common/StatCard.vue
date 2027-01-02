<template>
  <div
    class="stat-card surface"
    :class="[toneClass, { 'stat-card--clickable': clickable, 'stat-card--dense': dense }]"
    :role="clickable ? 'button' : null"
    :tabindex="clickable ? 0 : null"
    :aria-label="clickable ? ariaLabel : null"
    @click="onClick"
    @keydown.enter.prevent="onClick"
    @keydown.space.prevent="onClick"
  >
    <span v-if="icon" class="stat-card__icon" aria-hidden="true"><i :class="icon"></i></span>

    <span class="stat-card__body">
      <span class="stat-card__label">{{ label }}</span>
      <span class="stat-card__value-row">
        <span class="stat-card__value tabular-nums">{{ value }}</span>
        <span v-if="unit" class="stat-card__unit">{{ unit }}</span>
      </span>
      <span v-if="hint || $slots.default" class="stat-card__hint">
        <slot>{{ hint }}</slot>
      </span>
    </span>

    <i v-if="clickable" class="stat-card__arrow el-icon-arrow-right" aria-hidden="true"></i>
  </div>
</template>

<script>
/**
 * 统一指标卡（KPI / 待办 / 概览数字）。
 *
 * [docs65-2.0.0] 之前工作台、数据洞察、消息中心、押金、评分五处各写一套
 * 「小标签 + 大数字 + 灰脚注」的白卡，尺寸与色调互不一致；这里收成一个组件。
 *
 * 语义色调只影响左侧图标底的浅色块，数字永远用 --text-primary，
 * 避免「一屏出现四种彩色数字」把视线打散。
 *
 * 用法：
 *   <StatCard label="待审核申请" :value="8" icon="el-icon-s-check" tone="warning" clickable @click="go" />
 *   <StatCard label="房源总数" :value="60" unit="套" hint="较上月 +12%" />
 */
const TONES = ['brand', 'success', 'warning', 'danger', 'info', 'neutral'];

export default {
  name: 'StatCard',
  props: {
    label: { type: String, required: true },
    /** 主数字；传字符串可保留调用方自己的格式化（千分位/小数位） */
    value: { type: [String, Number], default: '' },
    unit: { type: String, default: '' },
    /** 脚注一行；也可用默认插槽放更复杂的说明 */
    hint: { type: String, default: '' },
    icon: { type: String, default: '' },
    tone: {
      type: String,
      default: 'brand',
      validator: function (v) {
        return TONES.indexOf(v) >= 0;
      }
    },
    /** 整卡可点：自动补 role/tabindex/Enter/Space */
    clickable: { type: Boolean, default: false },
    /** 长金额（7 位以上）用小一档字号，避免撑破卡片 */
    dense: { type: Boolean, default: false }
  },
  computed: {
    toneClass: function () {
      return 'stat-card--' + this.tone;
    },
    ariaLabel: function () {
      return this.label + '：' + this.value + (this.unit ? ' ' + this.unit : '') + (this.hint ? '，' + this.hint : '');
    }
  },
  methods: {
    onClick: function (event) {
      if (this.clickable) {
        this.$emit('click', event);
      }
    }
  }
};
</script>

<style scoped>
.stat-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4);
  box-sizing: border-box;
  text-align: left;
}

.stat-card--clickable {
  cursor: pointer;
}

.stat-card__icon {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-btn);
  font-size: var(--font-h2);
}

.stat-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
  flex: 1 1 auto;
}

.stat-card__label {
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.4;
}

.stat-card__value-row {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
}

.stat-card__value {
  font-size: var(--font-kpi);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}

.stat-card--dense .stat-card__value {
  font-size: var(--font-h2);
}

.stat-card__unit {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.stat-card__hint {
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.5;
}

.stat-card__arrow {
  flex: 0 0 auto;
  align-self: center;
  font-size: var(--font-caption);
  color: var(--text-muted);
}

/* 语义色调只染图标底块 */
.stat-card--brand .stat-card__icon {
  background-color: var(--brand-primary-soft);
  color: var(--brand-primary);
}

.stat-card--success .stat-card__icon {
  background-color: var(--state-success-bg);
  color: var(--state-success-text);
}

.stat-card--warning .stat-card__icon {
  background-color: var(--state-warning-bg);
  color: var(--state-warning-text);
}

.stat-card--danger .stat-card__icon {
  background-color: var(--state-danger-bg);
  color: var(--state-danger-text);
}

.stat-card--info .stat-card__icon {
  background-color: var(--state-info-bg);
  color: var(--state-info-text);
}

.stat-card--neutral .stat-card__icon {
  background-color: var(--state-neutral-bg);
  color: var(--state-neutral-text);
}
</style>
