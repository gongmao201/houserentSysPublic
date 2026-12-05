<template>
  <span class="rating-badge">
    <span v-if="loading || failed" class="rating-badge__none">—</span>
    <el-tag v-else-if="isNew" type="primary" size="mini">新上房源</el-tag>
    <span v-else class="rating-badge__score">
      <el-rate
        :value="displayScore"
        :max="5"
        disabled
        :allow-half="true"
        class="rating-badge__stars"
      ></el-rate>
      <span class="rating-badge__num tabular-nums">{{ displayScore.toFixed(1) }}</span>
      <span class="rating-badge__count">（{{ reviewCount }} 评）</span>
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
    isNew() {
      return !!(this.summary && this.summary.isNew);
    },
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
}
.rating-badge__none {
  color: var(--text-muted);
}
.rating-badge__score {
  display: inline-flex;
  align-items: center;
}
.rating-badge__stars {
  display: inline-block;
  line-height: 1;
}
.rating-badge__num {
  margin-left: var(--space-1);
  font-weight: 600;
  color: var(--text-primary);
}
.rating-badge__count {
  margin-left: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
