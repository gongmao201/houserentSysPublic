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

/*
 * 适老模式（html[data-a11y="large"]）的尺寸补齐。
 * 下面那段 @media 只覆盖粗指针/窄屏，桌面鼠标用户打开适老开关时控件并不会变大，
 * 属于「字号变大了但点不中」的缺口，这里用显式选择器补上，热区取 --touch-min。
 */
html[data-a11y="large"] .el-button,
html[data-a11y="large"] .el-button--mini,
html[data-a11y="large"] .el-button--small {
  min-height: var(--touch-min);
  padding-top: 0;
  padding-bottom: 0;
}

html[data-a11y="large"] .el-input__inner,
html[data-a11y="large"] .el-textarea__inner,
html[data-a11y="large"] .el-select .el-input__inner {
  min-height: var(--touch-min);
}

/* 纯图标按钮没有文字撑宽，单独给最小宽度，否则 24px 宽仍然点不中 */
html[data-a11y="large"] .el-button > i:only-child {
  min-width: calc(var(--touch-min) - var(--space-2));
}

/* 表格行跟着控件变高，行高不跟着涨会出现图标压字 */
html[data-a11y="large"] .el-table td.el-table__cell,
html[data-a11y="large"] .el-table th.el-table__cell {
  padding-top: 14px;
  padding-bottom: 14px;
}

/* 抽屉正文在适老模式下用正文字号，不再沿用 Element UI 的 14px */
html[data-a11y="large"] .el-drawer__body,
html[data-a11y="large"] .el-dialog__body {
  font-size: var(--font-body);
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
