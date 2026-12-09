<template>
  <div class="page-head">
    <div class="page-head__main">
      <div class="page-title">{{ title }}</div>
      <div v-if="sub" class="page-sub">{{ sub }}</div>
    </div>
    <div v-if="$slots.actions" class="page-actions">
      <slot name="actions"></slot>
    </div>
  </div>
</template>

<script>
/**
 * 统一页头（标题 + 一句话说明 + 右侧主操作）。
 *
 * 样式直接复用 App.vue 里的全局 .page-head / .page-title / .page-sub / .page-actions，
 * 组件本身不复制任何字号与颜色——否则适老模式和以后的视觉调整要改两处。
 * 这个组件只解决「每个页面重复写 6 行结构」的问题。
 *
 * 用法：
 *   <PageHeader title="房源列表" sub="按状态与户型筛选，点击行查看详情">
 *     <template v-slot:actions>
 *       <el-button type="primary" icon="el-icon-plus">发布房源</el-button>
 *     </template>
 *   </PageHeader>
 */
export default {
  name: 'PageHeader',
  props: {
    title: { type: String, required: true },
    sub: { type: String, default: '' }
  }
};
</script>
