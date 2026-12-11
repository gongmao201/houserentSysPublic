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
  /*
   * [UI-P1-4] 原来是 text-align: center（脚手架遗留）。
   * 后果不是"整页居中"那么明显，而是隐蔽的：页头的 .page-title 是块级元素，
   * 盒子宽度被同一 flex 项里更长的 .page-sub 撑开（如 156px 盒装 90px 标题），
   * 于是标题文字被居中，比自己的副标题右移约 33px —— 实测 房源管理 标题 293px / 副标题 260px。
   * 账单页因为 .page-head 显式写了 left 才没这个现象，两套页头由此看起来对不齐。
   * 这里统一回左对齐；确实需要居中的局部（按钮、空态、登录页）各自已有显式 text-align。
   */
  text-align: left;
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

/*
 * [UI-P1-5] 图片占位与失败兜底（全局，供各页 el-image 的 placeholder / error 插槽复用）。
 * 背景：el-image 在 src 未返回前是一片空白，列表缩略图与详情大图在弱网下会先闪白再出图；
 * 房源图走 /hrent/images 下发的本地文件，首屏并发十几张时这个白屏是可感知的。
 * 用法：
 *   <el-image :src="...">
 *     <div slot="placeholder" class="img-skeleton"></div>
 *     <div slot="error" class="img-fallback"><i class="el-icon-picture-outline"></i></div>
 *   </el-image>
 */
.img-skeleton {
  width: 100%;
  height: 100%;
  background: linear-gradient(100deg, var(--bg-subtle) 35%, var(--bg-hover) 50%, var(--bg-subtle) 65%);
  background-size: 220% 100%;
  animation: img-skeleton-shimmer 1.3s ease-in-out infinite;
}

@keyframes img-skeleton-shimmer {
  from { background-position: 160% 0; }
  to { background-position: -60% 0; }
}

/* 动效规范要求尊重系统「减少动态效果」设置，骨架屏不应该成为例外 */
@media (prefers-reduced-motion: reduce) {
  .img-skeleton {
    animation: none;
    background: var(--bg-hover);
  }
}

.img-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-subtle);
  color: var(--text-muted);
  font-size: 20px;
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
