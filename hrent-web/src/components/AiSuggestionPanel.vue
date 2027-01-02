<template>
  <div class="ai-panel">
    <div class="ai-panel__head">
      <div class="ai-panel__title">
        <i class="el-icon-magic-stick"></i>
        <span>{{ title }}</span>
        <el-tag size="mini" type="warning">{{ badgeText }}</el-tag>
      </div>
      <span v-if="desc" class="ai-panel__desc">{{ desc }}</span>
    </div>

    <div class="ai-panel__body">
      <!-- 生成中：骨架态，不用大面积动画 -->
      <div v-if="loading" class="ai-panel__loading">
        <el-skeleton :rows="2" animated></el-skeleton>
      </div>

      <!-- 失败：可重试，且提示可降级为手动操作 -->
      <div v-else-if="error" class="ai-panel__error">
        <span class="ai-panel__error-text">{{ error }}</span>
        <el-button size="mini" type="primary" plain icon="el-icon-refresh" @click="$emit('retry')">重试</el-button>
        <span class="ai-panel__error-hint">{{ fallbackHint }}</span>
      </div>

      <!-- 已有结果 -->
      <div v-else-if="result" class="ai-panel__result">
        <slot name="result" :result="result"></slot>
        <!-- [CMP-01] AI 合规角标：字段缺失也渲染（合规优先） -->
        <div v-if="result.aiGenerated !== false" class="ai-panel__badge">
          <el-tag size="mini" type="info" effect="plain">〖AI生成内容〗</el-tag>
        </div>
        <div class="ai-panel__confirm">
          <span v-if="confirmHint" class="ai-panel__hint">{{ confirmHint }}</span>
          <el-button size="mini" type="primary" plain @click="$emit('adopt', result)">采纳</el-button>
          <el-button size="mini" @click="$emit('ignore')">忽略</el-button>
          <span v-if="adopted" class="ai-panel__adopted">已人工确认</span>
          <span v-if="degraded" class="ai-panel__degraded">AI 服务不可用，已降级为规则结果</span>
        </div>
      </div>

      <!-- 未生成 -->
      <div v-else class="ai-panel__empty">
        <slot name="empty"></slot>
        <span v-if="!hasEmptySlot" class="ai-panel__muted">{{ emptyText }}</span>
      </div>
    </div>
  </div>
</template>

<script>
/**
 * AI 建议面板（业务页内嵌 AI 的统一交互壳）。
 *
 * 统一规范：
 *   - AI 产出一律标记为「建议」，必须由人工点【采纳】才落到业务数据；
 *   - 加载用骨架态，失败给重试入口并提示可手动处理；
 *   - 后端降级（degraded=true）时明确告知用户这是规则兜底结果。
 */
export default {
  name: 'AiSuggestionPanel',
  props: {
    title: { type: String, required: true },
    desc: { type: String, default: '' },
    loading: { type: Boolean, default: false },
    error: { type: String, default: '' },
    result: { type: Object, default: null },
    adopted: { type: Boolean, default: false },
    degraded: { type: Boolean, default: false },
    emptyText: { type: String, default: '点击下方按钮生成 AI 建议' },
    fallbackHint: { type: String, default: 'AI 服务暂时不可用，可继续手动填写' },
    /**角标文案，默认「AI 建议」；分诊/催缴等场景可改写，但不要改成非建议类表述 */
    badgeText: { type: String, default: 'AI 建议' },
    /**操作区提示，默认「需人工确认」；传空串可隐藏 */
    confirmHint: { type: String, default: '需人工确认' }
  },
  computed: {
    hasEmptySlot() {
      return !!this.$slots.empty;
    }
  }
};
</script>

<style scoped>
.ai-panel {
  padding: var(--space-3) var(--space-4);
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-light);
  /* [docs65-2.0.0] 原来写的 --radius-md 在 tokens 里不存在（兜底 6px 生效），
     改用真实变量 --radius-btn，与 ui.css 的 .surface--inset 内嵌灰面保持同一圆角 */
  border-radius: var(--radius-btn);
}

.ai-panel__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.ai-panel__title {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.ai-panel__title i {
  color: var(--brand-primary);
}

.ai-panel__desc {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.ai-panel__body {
  margin-top: var(--space-3);
}

.ai-panel__loading {
  padding: var(--space-2) 0;
}

.ai-panel__error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.ai-panel__error-text {
  font-size: var(--font-caption);
  color: var(--color-danger);
}

.ai-panel__error-hint,
.ai-panel__muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.ai-panel__confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.ai-panel__badge {
  margin-top: var(--space-2);
}

.ai-panel__hint {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.ai-panel__adopted {
  font-size: var(--font-caption);
  color: var(--color-success);
}

.ai-panel__degraded {
  font-size: var(--font-caption);
  color: var(--color-warning);
}
</style>
