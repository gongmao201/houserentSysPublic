<template>
  <div class="list-state">
    <!-- 加载态：骨架屏（Element UI 2.15 内置 el-skeleton）；刷新且保留内容时不走这里 -->
    <div v-if="loading && !keepVisible" class="list-state__skeleton">
      <el-skeleton :rows="rows" animated></el-skeleton>
    </div>

    <!-- 错误态：错误条 + 重试 + traceId 复制 -->
    <div v-else-if="error" class="list-state__error">
      <el-alert type="error" :closable="false" show-icon :title="errorMessage">
        <div class="list-state__error-actions">
          <el-button size="mini" type="primary" icon="el-icon-refresh" @click="$emit('retry')">重试</el-button>
          <el-button
            v-if="traceId"
            size="mini"
            icon="el-icon-document-copy"
            @click="copyTraceId"
          >复制 traceId</el-button>
          <span v-if="traceId" class="list-state__traceid tabular-nums">{{ traceId }}</span>
        </div>
      </el-alert>
    </div>

    <!-- 空态：插画 + 引导操作（empty-action 具名 slot） -->
    <div v-else-if="empty" class="list-state__empty" :class="{ 'list-state__empty--compact': compact }">
      <el-empty :description="emptyText">
        <slot name="empty-action"></slot>
      </el-empty>
    </div>

    <!-- 正常态：刷新中可保留旧内容，只在顶部走一条进度线，避免整块表格/图表消失 -->
    <template v-else>
      <div v-if="loading" class="list-state__refresh" role="status" aria-live="polite">
        <span class="list-state__refresh-bar"></span>
      </div>
      <slot></slot>
    </template>
  </div>
</template>

<script>
/**
 * 列表/详情容器统一三态壳：加载骨架屏 / 错误条+重试+traceId / 空态引导。
 * 用法：<ListState :loading="loading" :error="loadErr" :empty="!loading && list.length === 0" @retry="loadList">
 *         <el-table ... />
 *       </ListState>
 */
export default {
  name: 'ListState',
  props: {
    loading: { type: Boolean, default: false },
    /**错误对象（v2 请求层 reject 出来的 Error，带 message/traceId）；无错误传 null */
    error: { type: Object, default: null },
    empty: { type: Boolean, default: false },
    emptyText: { type: String, default: '暂无数据' },
    /**骨架屏行数 */
    rows: { type: Number, default: 5 },
    /**
     * 刷新时保留旧内容。默认 false，与现有页面行为完全一致。
     * 打开后只有首次加载显示骨架，二次筛选/翻页改为顶部进度线，
     * 避免长表格与 ECharts 容器在每次查询时整块卸载重建。
     */
    keepContent: { type: Boolean, default: false },
    /**
     * 紧凑空态：图表卡片里 el-empty 默认 160px 插画 + 40px 上下留白，
     * 一屏出现 4~6 个空图表时整页几乎全是空白，这里降到 88px 插画。
     */
    compact: { type: Boolean, default: false }
  },
  data() {
    return {
      // 首次拿到数据后才允许「刷新保留内容」，否则首屏会先闪一个空表格
      hasRendered: false
    };
  },
  computed: {
    keepVisible() {
      return this.keepContent && this.hasRendered;
    },
    errorMessage() {
      if (!this.error) { return ''; }
      return this.error.message || '请求失败';
    },
    traceId() {
      return (this.error && this.error.traceId) || '';
    }
  },
  methods: {
    copyTraceId() {
      const text = this.traceId;
      const done = () => this.$message.success('traceId 已复制');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, () => this.fallbackCopy(text, done));
        return;
      }
      this.fallbackCopy(text, done);
    },
    fallbackCopy(text, done) {
      const input = document.createElement('textarea');
      input.value = text;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      try {
        document.execCommand('copy');
        done();
      } catch (e) {
        this.$message.warning('复制失败，请手动复制：' + text);
      }
      document.body.removeChild(input);
    }
  },
  mounted() {
    if (!this.loading) {
      this.hasRendered = true;
    }
  },
  watch: {
    loading: function (val) {
      // 任何一次加载结束都算「已有内容」，之后的刷新才可以保留旧画面
      if (!val) {
        this.hasRendered = true;
      }
    }
  }
};
</script>

<style scoped>
/*
 * [docs65-2.0.0] 三态统一「内嵌灰面」：骨架 / 空态都落在 --bg-subtle 灰面上，
 * 而不是直接摊在白卡或画布上——原来空态是一大块纯白，页面看起来像没加载完。
 * 错误态保留 el-alert 自带的语义红底，不套灰面。
 */
.list-state__skeleton {
  padding: var(--space-4);
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-btn);
}

.list-state__empty {
  padding: var(--space-4);
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-btn);
}

/* 紧凑空态：仅用于图表卡片，避免多个空图表把页面撑满 */
.list-state__empty--compact /deep/ .el-empty {
  padding: 12px 0;
}

.list-state__empty--compact /deep/ .el-empty__image {
  width: 88px;
  height: 88px;
}

.list-state__empty--compact /deep/ .el-empty__description {
  margin-top: 8px;
}

/* 刷新进度线：2px 高度，不占位、不推动下方内容 */
.list-state__refresh {
  height: 2px;
  margin-bottom: var(--space-2);
  overflow: hidden;
  border-radius: var(--radius-pill);
  background-color: var(--brand-primary-soft);
}

.list-state__refresh-bar {
  display: block;
  width: 40%;
  height: 100%;
  background-color: var(--brand-primary);
  animation: list-state-slide 1.1s ease-in-out infinite;
}

@keyframes list-state-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(250%); }
}

/* 尊重系统「减少动态效果」设置 */
@media (prefers-reduced-motion: reduce) {
  .list-state__refresh-bar {
    width: 100%;
    animation: none;
  }
}
.list-state__error-actions {
  margin-top: var(--space-2);
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.list-state__traceid {
  font-size: var(--font-caption);
  color: var(--text-muted);
  word-break: break-all;
}
</style>
