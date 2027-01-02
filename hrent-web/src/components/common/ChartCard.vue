<template>
  <section class="chart-card surface" :class="{ 'chart-card--table': table }">
    <header class="chart-card__head">
      <div class="chart-card__titles">
        <h3 class="chart-card__title">{{ title }}</h3>
        <p v-if="sub" class="chart-card__sub">{{ sub }}</p>
      </div>
      <div v-if="$slots.actions" class="chart-card__actions">
        <slot name="actions"></slot>
      </div>
    </header>

    <div class="chart-card__body" :style="bodyStyle">
      <ListState
        :loading="loading"
        :error="error"
        :empty="empty"
        :empty-text="emptyText"
        :rows="rows"
        :compact="compact"
        :keep-content="keepContent"
        @retry="$emit('retry')"
      >
        <slot></slot>
      </ListState>
    </div>
  </section>
</template>

<script>
/**
 * 图表卡：HTML 卡头（标题/口径/工具）+ 固定高度画布 + 三态壳。
 *
 * [docs65-2.0.0] 解决三件事：
 *   1) 标题不再画进 canvas（原来 option.title 与卡片标题重复，且字号不跟 token）；
 *   2) 画布高度由组件用行内 style 设定，页面不再靠 scoped 样式兜底
 *      （slot 内容拿不到父组件 scopeId，scoped 高度会命中不到 → 图表塌成 0 高）；
 *   3) loading / error / empty 统一走 ListState，页面不用各写一遍骨架。
 *
 * 用法：
 *   <ChartCard title="趋势分析" sub="按日统计" :height="340" :loading="loading" :empty="!rows.length" @retry="load">
 *     <template v-slot:actions><el-radio-group v-model="granularity" size="mini">…</el-radio-group></template>
 *     <div id="trend" class="chart-fill"></div>
 *   </ChartCard>
 */
import ListState from '../ListState';

export default {
  name: 'ChartCard',
  components: { ListState },
  props: {
    title: { type: String, required: true },
    sub: { type: String, default: '' },
    /** 画布高度（px）；传 'auto' 则不限定高度（表格类内容用） */
    height: { type: [Number, String], default: 260 },
    loading: { type: Boolean, default: false },
    error: { type: Object, default: null },
    empty: { type: Boolean, default: false },
    emptyText: { type: String, default: '暂无数据' },
    rows: { type: Number, default: 3 },
    compact: { type: Boolean, default: true },
    keepContent: { type: Boolean, default: false },
    /**
     * [docs65 §7.2] 卡片里放的是明细表而不是图表（height="auto"）时置 true：
     * 根节点多一个 .chart-card--table，`measure-ui` 统计「图表容器数」时据此排除，
     * 避免把「小区明细」「各阶段转化率」两张表卡算成图表。
     */
    table: { type: Boolean, default: false }
  },
  computed: {
    bodyStyle: function () {
      if (this.height === 'auto' || this.height === '' || this.height === null) {
        return null;
      }
      return { height: this.height + 'px' };
    }
  }
};
</script>

<style scoped>
.chart-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chart-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.chart-card__titles {
  min-width: 0;
}

.chart-card__title {
  margin: 0;
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
}

.chart-card__sub {
  margin: var(--space-1) 0 0;
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.5;
}

.chart-card__actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}

.chart-card__body {
  position: relative;
  padding: 0 var(--space-4) var(--space-4);
  box-sizing: border-box;
}

/*
 * ListState 的根节点默认高度 auto，插槽里的 .chart-fill{height:100%} 会塌成 min-height。
 * 这里把三态壳撑满画布区，图表才能拿到「卡头以下、卡片内边距以上」的完整高度。
 */
.chart-card__body /deep/ .list-state {
  height: 100%;
}
</style>
