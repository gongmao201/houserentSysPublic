<template>
  <span class="money-text tabular-nums" :title="fullText">{{ display }}</span>
</template>

<script>
/**
 * [docs61-2.3] 金额统一展示组件：币种符号 + 千分位 + 右对齐 + 等宽数字。
 *
 * 账单 / 租约 / 房源三处原先各写各的（`¥ 1234.5`、裸数字、无千分位），
 * 同一业务里两种口径会被评审当成「金额没设计过」。这里收成一个组件，
 * 页面只传 fen 或 yuan，格式规则集中在本文件。
 */
export default {
  name: 'MoneyText',
  props: {
    /** 金额（分），优先级高于 yuan */
    fen: { type: [Number, String], default: null },
    /** 金额（元），存量接口按元返回时用 */
    yuan: { type: [Number, String], default: null },
    /** 币种符号，传空串则只显示数字 */
    currency: { type: String, default: '¥' },
    /** 空值占位 */
    placeholder: { type: String, default: '—' }
  },
  computed: {
    /** 统一换算成分；拿不到有效数值返回 null */
    valueFen() {
      if (this.fen !== null && this.fen !== undefined && this.fen !== '') {
        const n = Number(this.fen);
        return isNaN(n) ? null : Math.round(n);
      }
      if (this.yuan !== null && this.yuan !== undefined && this.yuan !== '') {
        const n = Number(this.yuan);
        return isNaN(n) ? null : Math.round(n * 100);
      }
      return null;
    },
    /** 千分位 + 两位小数（不含币种） */
    formatted() {
      if (this.valueFen === null) {
        return '';
      }
      const sign = this.valueFen < 0 ? '-' : '';
      const abs = Math.abs(this.valueFen);
      const parts = (abs / 100).toFixed(2).split('.');
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return sign + parts.join('.');
    },
    display() {
      if (this.valueFen === null) {
        return this.placeholder;
      }
      return this.currency ? this.currency + ' ' + this.formatted : this.formatted;
    },
    /** tooltip 补精确到分的口径，核对账单时不用心算 */
    fullText() {
      if (this.valueFen === null) {
        return '';
      }
      return this.valueFen / 100 + ' 元（' + this.valueFen + ' 分）';
    }
  }
};
</script>

<style scoped>
.money-text {
  display: inline-block;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
