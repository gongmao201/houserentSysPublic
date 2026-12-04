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
  font-family: 'Avenir', Helvetica, Arial, sans-serif;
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
