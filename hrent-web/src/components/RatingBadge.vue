<template>
  <span class="rating-badge">
    <!-- [docs61-2.1 N1] 「新上」不再占用评分列（改挂房源列角标），本组件只表达评分 -->
    <span v-if="loading || failed" class="rating-badge__none">—</span>
    <span v-else class="rating-badge__score">
      <span class="rating-badge__line">
        <el-rate
          :value="displayScore"
          :max="5"
          disabled
          :allow-half="true"
          class="rating-badge__stars"
        ></el-rate>
        <span class="rating-badge__num tabular-nums">{{ displayScore.toFixed(1) }}</span>
      </span>
      <span class="rating-badge__count tabular-nums">{{ reviewCount }} 条评价</span>
    </span>
  </span>
</template>

<script>
/**
 * 房源评分徽章：列表页评分列。
 * 数据走 Vuex rating module（TTL 5 分钟），同页同房源只请求一次；
 * 评分接口失败/无数据时降级为「—」，不阻塞列表渲染（v2 未联调模块兜底要求）。
 */
export default {
  name: 'RatingBadge',
  props: {
    houseId: { type: [String, Number], required: true },
    // [P2-03] 列表页批量下发的评分快照：有值时不再单发请求
    preloaded: { type: Object, default: null }
  },
  data() {
    return {
      loading: true,
      failed: false,
      summary: null
    };
  },
  computed: {
    displayScore() {
      const v = this.summary && this.summary.displayScore;
      return v === null || v === undefined ? 0 : Number(v);
    },
    reviewCount() {
      return (this.summary && this.summary.reviewCount) || 0;
    }
  },
  methods: {
    load() {
      // [P2-03] 批量下发命中：直接用，避免每行一个 /rating/house/{id} 请求
      if (this.preloaded) {
        this.summary = this.preloaded;
        this.loading = false;
        this.failed = false;
        return;
      }
      this.loading = true;
      this.failed = false;
      this.$store.dispatch('rating/fetch', this.houseId).then(res => {
        this.summary = res || null;
        this.loading = false;
      }).catch(() => {
        this.summary = null;
        this.failed = true;
        this.loading = false;
      });
    }
  },
  mounted() {
    this.load();
  },
  watch: {
    houseId: function () {
      this.load();
    },
    preloaded: function () {
      this.load();
    }
  }
};
</script>

<style scoped>
.rating-badge {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}
.rating-badge__none {
  color: var(--text-muted);
}
/* 两行结构：星级+分数一行，评数单独一行；避免窄列里被拆成「3.（1 / 0 9评）」
   [docs65-2.0.0] 评分列固定 104px：第一行 5 星(12px) + 分数必须一行放下，
   所以去掉 el-rate__item 的默认外边距，并禁止任何折行。 */
.rating-badge__score {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  white-space: nowrap;
  line-height: 18px;
}
.rating-badge__line {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  white-space: nowrap;
}
.rating-badge__stars {
  display: inline-block;
  line-height: 1;
  flex-shrink: 0;
}
.rating-badge__stars /deep/ .el-rate__item {
  margin-right: 0;
}
.rating-badge__stars /deep/ .el-rate__icon {
  font-size: 12px;
  margin-right: 1px;
}
.rating-badge__num {
  margin-left: 4px;
  flex-shrink: 0;
  font-size: var(--font-caption);
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.rating-badge__count {
  font-size: var(--font-caption);
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
