/**
 * Design Tokens 生成脚本（零 npm 依赖，只用 fs/path）。
 *
 * 输入：design/tokens.json
 * 输出：hrent-web/src/styles/tokens.css
 *       hrent-web/src/styles/element-overrides.css
 *
 * 为什么需要 element-overrides.css：
 *   Element UI 2.x 的 theme-chalk 是 SCSS 编译期产物，组件样式不读 CSS 变量
 *   （--el-color-primary 是 Element Plus 的机制），所以只能用「运行时类覆盖 + tokens.css」双轨。
 *
 * 用法（在 hrent-web 目录下）：npm run tokens
 */
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(__dirname, '..');
var SRC = path.join(ROOT, 'design', 'tokens.json');
var OUT_DIR = path.join(ROOT, 'hrent-web', 'src', 'styles');

function readTokens() {
  return JSON.parse(fs.readFileSync(SRC, 'utf8'));
}

/**tokens.json 里的分组名 → CSS 变量前缀（语义色按设计文档叫 --color-*） */
var GROUP_ALIAS = { semantic: 'color' };

function cssVarName(group, key) {
  // color.brand.primaryHover -> --brand-primary-hover
  var name = (GROUP_ALIAS[group] || group) + '-' + key;
  name = name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  return '--' + name;
}

function buildTokensCss(t) {
  var lines = [];
  lines.push('/**');
  lines.push(' * 由 scripts/build-tokens.js 自动生成，请勿手改。');
  lines.push(' * 来源：design/tokens.json（version ' + t.meta.version + '）');
  lines.push(' */');
  lines.push(':root {');

  var colorGroups = t.color || {};
  Object.keys(colorGroups).forEach(function (group) {
    var bucket = colorGroups[group] || {};
    Object.keys(bucket).forEach(function (key) {
      // 以 _ 开头的键视为「设计说明」，只留在 tokens.json 里，不生成 CSS 变量
      if (key.charAt(0) === '_') {
        return;
      }
      // [A11Y-P1-6] --text-muted 的历史值是 #9CA3AF：白底 2.54:1、页面底 #F5F7FA 2.44:1，
      // 不达 WCAG AA 的 4.5:1，且全站 82 处引用它（辅助说明 / 表格副行 / 时间戳）。
      // 现为 #667085：白底 4.97:1、#F5F7FA 4.64:1。没有取 #6B7280，因为它在 #F5F7FA 上
      // 恰好 4.50:1，卡在阈值上，任何取整都会变成不达标。改值请同步 design/tokens.json。
      lines.push('  ' + cssVarName(group, key) + ': ' + bucket[key] + ';');
    });
  });

  var sizes = (t.font && t.font.sizePx) || {};
  Object.keys(sizes).forEach(function (key) {
    lines.push('  --font-' + key + ': ' + sizes[key] + 'px;');
  });
  lines.push('  --font-family: ' + t.font.family + ';');

  var space = t.space || {};
  Object.keys(space).forEach(function (key) {
    lines.push('  --space-' + key.replace(/^s/, '') + ': ' + space[key] + 'px;');
  });

  var radius = t.radius || {};
  Object.keys(radius).forEach(function (key) {
    lines.push('  --radius-' + key + ': ' + radius[key] + 'px;');
  });

  var shadow = t.shadow || {};
  Object.keys(shadow).forEach(function (key) {
    if (key.charAt(0) === '_') {
      return;
    }
    lines.push('  --shadow-' + key + ': ' + shadow[key] + ';');
  });

  var layout = t.layout || {};
  lines.push('  --sidebar-width: ' + layout.sidebarWidth + 'px;');
  lines.push('  --sidebar-collapsed-width: ' + layout.sidebarCollapsed + 'px;');
  lines.push('  --header-height: ' + layout.headerHeight + 'px;');
  lines.push('  --layout-min-width: ' + layout.minWidth + 'px;');
  lines.push('  --tablet-breakpoint: ' + layout.tabletBreakpoint + 'px;');
  lines.push('  --content-max-width: ' + layout.contentMaxWidth + 'px;');
  lines.push('  --touch-min: ' + layout.touchMin + 'px;');
  lines.push('  --focus-ring: ' + ((t.shadow && t.shadow.focusRing) || '0 0 0 3px rgba(11, 110, 248, 0.24)') + ';');

  lines.push('}');

  var largeSizes = (t.font && t.font.largeSizePx) || null;
  if (largeSizes) {
    lines.push('');
    lines.push('/* 适老模式：Header 的「适老/标准」切换写入 html[data-a11y="large"] */');
    lines.push('html[data-a11y="large"] {');
    Object.keys(largeSizes).forEach(function (key) {
      lines.push('  --font-' + key + ': ' + largeSizes[key] + 'px;');
    });
    if (layout.largeTouchMin) {
      lines.push('  --touch-min: ' + layout.largeTouchMin + 'px;');
    }
    lines.push('}');
  }
  lines.push('');
  lines.push('html, body {');
  lines.push('  font-family: var(--font-family);');
  lines.push('  color: var(--text-primary);');
  lines.push('  background-color: var(--bg-page);');
  lines.push('}');
  lines.push('');
  lines.push('/* 金额与指标数字等宽对齐 */');
  lines.push('.tabular-nums { font-variant-numeric: tabular-nums; }');
  lines.push('');
  return lines.join('\n');
}

function buildOverridesCss(t) {
  return [
    '/**',
    ' * 由 scripts/build-tokens.js 自动生成，请勿手改。',
    ' * Element UI 2.15 运行时主题覆盖（Element UI 不消费 --el-* 变量，只能覆盖选择器）。',
    ' * 引入顺序：element-ui/lib/theme-chalk/index.css 之后。',
    ' */',
    '',
    '/* ---------- 按钮 ---------- */',
    '.el-button { border-radius: var(--radius-btn); }',
    '.el-button--primary { background-color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-button--primary:hover, .el-button--primary:focus { background-color: var(--brand-primary-hover); border-color: var(--brand-primary-hover); }',
    '.el-button--primary:active { background-color: var(--brand-primary-hover); border-color: var(--brand-primary-hover); }',
    '.el-button--primary.is-disabled, .el-button--primary.is-disabled:hover { background-color: var(--brand-primary); border-color: var(--brand-primary); opacity: 0.45; }',
    '.el-button--success { background-color: var(--color-success); border-color: var(--color-success); }',
    '.el-button--warning { background-color: var(--color-warning); border-color: var(--color-warning); }',
    '.el-button--danger { background-color: var(--color-danger); border-color: var(--color-danger); }',
    '.el-button--text { color: var(--brand-primary); }',
    '.el-button--text:hover { color: var(--brand-primary-hover); }',
    '',
    '/* ---------- 链接 / 文字 ---------- */',
    '.el-link--primary { color: var(--brand-primary); }',
    '.el-link--primary:hover { color: var(--brand-primary-hover); }',
    '',
    '/* ---------- 表格：紧凑 + 表头浅底 ---------- */',
    '.el-table th.el-table__cell { background-color: var(--bg-subtle); color: var(--text-secondary); font-weight: 600; }',
    '.el-table td.el-table__cell, .el-table th.el-table__cell { padding: 10px 0; }',
    '.el-table--small td.el-table__cell, .el-table--small th.el-table__cell { padding: 8px 0; }',
    '.el-table--border, .el-table--border th.el-table__cell, .el-table--border td.el-table__cell { border-color: var(--border-light); }',
    '/* [docs65-2.0.0] 行分隔线与表格底线统一走 --border-light，不再靠竖线切格子 */',
    '.el-table td.el-table__cell { border-bottom-color: var(--border-light); }',
    '.el-table::before { background-color: var(--border-light); }',
    '.el-table--enable-row-hover .el-table__body tr:hover > td.el-table__cell { background-color: var(--bg-hover); }',
    '.el-table .el-button + .el-button { margin-left: var(--space-3); }',
    '.el-table .cell { line-height: 1.5; }',
    '',
    '/* ---------- 分页 ---------- */',
    '.el-pagination.is-background .el-pager li:not(.disabled).active { background-color: var(--brand-primary); }',
    '.el-pagination.is-background .el-pager li:not(.disabled):hover { color: var(--brand-primary); }',
    '',
    '/* ---------- 表单控件 ---------- */',
    '.el-input__inner, .el-textarea__inner { border-radius: var(--radius-btn); }',
    '.el-input.is-active .el-input__inner, .el-input__inner:focus, .el-textarea__inner:focus { border-color: var(--brand-primary); }',
    '.el-select .el-input.is-focus .el-input__inner { border-color: var(--brand-primary); }',
    '.el-checkbox__input.is-checked .el-checkbox__inner, .el-checkbox__input.is-indeterminate .el-checkbox__inner { background-color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-checkbox__input.is-checked + .el-checkbox__label { color: var(--text-primary); }',
    '.el-radio__input.is-checked .el-radio__inner { background-color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-radio__input.is-checked + .el-radio__label { color: var(--text-primary); }',
    '.el-switch.is-checked .el-switch__core { background-color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-slider__bar { background-color: var(--brand-primary); }',
    '.el-slider__button { border-color: var(--brand-primary); }',
    '',
    '/* ---------- Tabs / Steps / Timeline ---------- */',
    '.el-tabs__item.is-active { color: var(--brand-primary); }',
    '.el-tabs__active-bar { background-color: var(--brand-primary); }',
    '.el-tabs__item:hover { color: var(--brand-primary); }',
    '.el-step__head.is-process { color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-step__title.is-process { color: var(--brand-primary); }',
    '.el-step__head.is-finish { color: var(--brand-primary); border-color: var(--brand-primary); }',
    '.el-step__title.is-finish { color: var(--brand-primary); }',
    '.el-step__line-inner { background-color: var(--brand-primary); }',
    '.el-timeline-item__node { background-color: var(--brand-primary); }',
    '.el-timeline-item__tail { border-left-color: var(--border-base); }',
    '',
    '/* ---------- 标签 / 徽章 / 进度 ---------- */',
    '.el-tag { border-radius: var(--radius-tag); }',
    '.el-tag--primary { background-color: var(--brand-primary-soft); border-color: var(--brand-primary-soft); color: var(--brand-primary); }',
    '.el-progress-bar__inner { background-color: var(--brand-primary); }',
    '.el-rate__icon.hover { color: var(--brand-accent); }',
    '.el-rate__decimal, .el-rate__icon { color: var(--brand-accent); }',
    '',
    '/* ---------- 卡片 / 弹窗 / 抽屉 ---------- */',
    '/* [docs65-2.0.0] 卡片边框改用更浅的 --border-light，层次交给 --shadow-card（双层柔和投影） */',
    '.el-card { border-radius: var(--radius-card); border-color: var(--border-light); box-shadow: var(--shadow-card); }',
    '.el-card.is-always-shadow, .el-card.is-hover-shadow:hover { box-shadow: var(--shadow-hover); }',
    '.el-dialog { border-radius: var(--radius-card); box-shadow: var(--shadow-floating); }',
    '.el-dialog__title { color: var(--text-primary); font-size: var(--font-h2); font-weight: 600; }',
    '/* [docs65 §3.4.6] 弹窗内边距统一：头 20/24/12、体 8/24/20、脚 12/24/20。',
    '   Element 默认 .el-dialog__body 是 padding:30px 20px、字号 14px #606266，标题下空洞且左右偏窄；',
    '   这里只收内边距与字色，弹窗宽度/结构由各页面自己决定。 */',
    '.el-dialog__header { padding: var(--space-5) var(--space-6) var(--space-3); }',
    '.el-dialog__body { padding: var(--space-2) var(--space-6) var(--space-5); color: var(--text-primary); font-size: var(--font-sm); }',
    '.el-dialog__footer { padding: var(--space-3) var(--space-6) var(--space-5); }',
    '.el-drawer { box-shadow: var(--shadow-floating); }',
    '.el-drawer__header { color: var(--text-primary); font-size: var(--font-h2); font-weight: 600; margin-bottom: var(--space-4); }',
    '/* Element UI 2.15 的 .el-drawer__body 只有 flex:1;overflow:auto，没有任何内外边距，内容会左右贴边 */',
    '.el-drawer__body { padding: 0 var(--space-5); overflow-x: hidden; }',
    '/* outside 指示器默认白色，落在白底上只剩当前项可见，看起来像一条错位的短线 */',
    '.el-carousel__indicators--outside button { background-color: var(--text-muted); }',
    '',
    '/* ---------- 菜单（深墨蓝侧栏，docs65 §3.4.2） ---------- */',
    '/* MyMenu.vue 不再传 background-color / text-color / active-text-color：',
    '   Element 会把它们写成子项内联样式压过 CSS 变量，去掉后由这里统一接管。',
    '   选择器都带 .el-menu 前缀，是为了压过 Element 自带的 .el-submenu .el-menu-item（同级 0,2,0）。 */',
    '.el-menu { border-right: 0; background-color: transparent; }',
    '.el-menu .el-menu-item,',
    '.el-menu .el-submenu__title,',
    '.el-submenu .el-menu-item {',
    '  height: 40px;',
    '  line-height: 40px;',
    '  color: var(--sidebar-text);',
    '  background-color: transparent;',
    '}',
    '.el-menu .el-menu-item i, .el-menu .el-submenu__title i { color: var(--sidebar-text-muted); }',
    '/* 子菜单项：Element 自带 .el-submenu .el-menu-item{padding:0 45px;min-width:200px}，',
    '   右内边距 45px + 最小宽 200px 在 220px 侧栏里会把文字挤窄并逼出横向滚动条；',
    '   左内边距由 Element 的内联 paddingLeft 决定（每层 +20），这里只收右内边距与最小宽。 */',
    '.el-menu .el-menu-item { padding-right: var(--space-3); min-width: 0; }',
    '/* 非折叠态才做胶囊：折叠态 64px 宽里加左右外边距会把 24px 图标挤出去 */',
    '.el-menu:not(.el-menu--collapse) .el-menu-item,',
    '.el-menu:not(.el-menu--collapse) .el-submenu__title {',
    '  margin: 2px var(--space-2);',
    '  border-radius: var(--radius-btn);',
    '}',
    '.el-menu .el-menu-item:hover,',
    '.el-menu .el-submenu__title:hover,',
    '.el-menu .el-menu-item:focus {',
    '  background-color: var(--sidebar-hover);',
    '  color: var(--sidebar-text-active);',
    '}',
    '.el-menu .el-menu-item:hover i, .el-menu .el-submenu__title:hover i { color: var(--sidebar-text-active); }',
    '/* 激活态：底色 + 白字 + 加粗，非颜色线索同时成立（不只靠蓝色区分） */',
    '.el-menu .el-menu-item.is-active {',
    '  background-color: var(--sidebar-active-bg);',
    '  color: var(--sidebar-text-active);',
    '  font-weight: 600;',
    '}',
    '.el-menu .el-menu-item.is-active i { color: var(--sidebar-text-active); }',
    '.el-menu .el-submenu.is-active > .el-submenu__title,',
    '.el-menu .el-submenu.is-opened > .el-submenu__title { color: var(--sidebar-text-active); }',
    '.el-menu .el-submenu.is-active > .el-submenu__title i,',
    '.el-menu .el-submenu.is-opened > .el-submenu__title i { color: var(--sidebar-text-active); }',
    '/* 折叠态弹出层：可能挂在 body 上，必须同步深色，否则白底弹层配浅色文字读不出来 */',
    '.el-menu.el-menu--popup { background-color: var(--sidebar-bg); border-color: var(--sidebar-border); border-radius: var(--radius-btn); box-shadow: var(--shadow-floating); padding: var(--space-1) 0; }',
    '.el-menu.el-menu--popup .el-menu-item { background-color: transparent; margin: 0; border-radius: 0; }',
    '.el-menu.el-menu--popup .el-menu-item:hover { background-color: var(--sidebar-hover); }',
    '/* 触屏 / 窄屏仍按 App.vue 的热区规则放大（此处重申，避免被上面的 40px 覆盖） */',
    '@media (pointer: coarse), (max-width: 1024px) {',
    '  .el-menu .el-menu-item,',
    '  .el-menu .el-submenu__title,',
    '  .el-submenu .el-menu-item {',
    '    height: auto;',
    '    min-height: var(--touch-min);',
    '    line-height: var(--touch-min);',
    '  }',
    '}',
    '',
    '/* ---------- 空态 / 骨架 / 描述列表 ---------- */',
    '.el-empty__description p { color: var(--text-muted); }',
    '.el-skeleton__item { background-color: var(--bg-hover); }',
    '.el-descriptions__label { color: var(--text-secondary); }',
    ''
  ].join('\n');
}

function main() {
  var tokens = readTokens();
  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }
  var tokensPath = path.join(OUT_DIR, 'tokens.css');
  var overridesPath = path.join(OUT_DIR, 'element-overrides.css');
  fs.writeFileSync(tokensPath, buildTokensCss(tokens), 'utf8');
  fs.writeFileSync(overridesPath, buildOverridesCss(tokens), 'utf8');
  console.log('[tokens] generated:');
  console.log('  ' + path.relative(ROOT, tokensPath));
  console.log('  ' + path.relative(ROOT, overridesPath));
}

main();
