<template>
  <div class="list-state">
    <!-- 加载态：骨架屏（Element UI 2.15 内置 el-skeleton） -->
    <div v-if="loading" class="list-state__skeleton">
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
    <div v-else-if="empty" class="list-state__empty">
      <el-empty :description="emptyText">
        <slot name="empty-action"></slot>
      </el-empty>
    </div>

    <!-- 正常态 -->
    <slot v-else></slot>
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
    rows: { type: Number, default: 5 }
  },
  computed: {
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
  }
};
</script>

<style scoped>
.list-state__skeleton {
  padding: var(--space-4) 0;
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
