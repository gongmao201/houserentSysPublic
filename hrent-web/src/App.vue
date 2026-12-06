<template>
  <div id="app">
    <router-view/>
  </div>
</template>

<script>
export default {
  name: 'App'
}
</script>

<style>
/*
 * 视口锁定：整页高度交给 #app → Init 的 .app-shell 撑满 100vh，
 * 滚动只发生在 el-main 内，body 不再出现第二条纵向滚动条。
 */
html,
body,
#app {
  height: 100%;
}

/* Element UI 自带 body 14px，会盖住 tokens 的正文基线；这里显式提到 16/18px */
html body {
  font-size: var(--font-body);
  line-height: 1.6;
}

#app {
  /* [UI-D7] 字体统一走 token，不再写死 Avenir */
  font-family: var(--font-family);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-align: center;
  color: var(--text-primary);
  /*margin-top: 60px;*/
}

*{
  margin: 0;
  padding: 0;
}

/* 正文与控件基线：正文 16px（适老模式 18px 由 tokens.css 覆盖） */
.el-main {
  font-size: var(--font-body);
  line-height: 1.6;
}

.el-button {
  min-height: 40px;
}

/*
 * 统一页面头部（标题 + 说明 + 右侧操作）。
 * 房源列表 / 消息中心 / 数据洞察等页面各自复制了一份同样的样式，
 * 这里收敛成全局类，新页面直接用，避免每个 .vue 都写一遍。
 * 用法：
 *   <div class="page-head">
 *     <div>
 *       <div class="page-title">租金记录</div>
 *       <div class="page-sub">一句话说明这个页面能做什么</div>
 *     </div>
 *     <div class="page-actions">…按钮…</div>
 *   </div>
 */
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-4);
  text-align: left;
}

.page-title {
  font-size: var(--font-h1);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.3;
}

.page-sub {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.5;
}

.page-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-shrink: 0;
}

/* 触控设备/平板：所有可点控件至少 48px 高，满足 docs/46 P1-8 */
@media (pointer: coarse), (max-width: 1024px) {
  .el-button,
  .el-button--mini,
  .el-button--small {
    min-height: var(--touch-min);
    padding-top: 0;
    padding-bottom: 0;
  }
  .el-input__inner,
  .el-textarea__inner,
  .el-select .el-input__inner {
    min-height: 42px;
  }
  .el-menu-item,
  .el-submenu__title {
    min-height: var(--touch-min);
    line-height: var(--touch-min);
  }
  .el-pagination button,
  .el-pager li {
    min-width: 40px;
    min-height: 40px;
  }
}
</style>
