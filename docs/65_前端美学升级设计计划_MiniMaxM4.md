# 65 · 前端美学升级与页面重构设计计划（执行模型：MiniMax M4）

> 日期：2026-12-31 ｜ 范围：`hrent-web` 管理端（Web）｜ 不涉及：`hrent-wechat` 小程序、`hrent-preview3d` 沙盘、`hrent-api` 后端
> 基线：`docs/60`（前端美学 7.5 / 品牌表达 7.0 / 信息架构 7.5）、`docs/61`（四门禁常绿）、`design/tokens.json` v1.5.0
> 用法：本文既是设计规格，也是给 MiniMax M4 的施工图。 §6.3 的提示词可直接复制；§5 的逐页规格就是验收依据。

---

## 0. 一页速览

| 项 | 结论 |
| --- | --- |
| 升级主线 | 保留品牌资产（主色 `#0B6EF8`、三端同标），把「Element 默认皮肤 + 白底浅灰卡片」升级为有记忆点的产品级管理端：**深墨蓝侧栏 + 冷灰画布 + 纸白卡片 + 统一图表主题** |
| 目标 | 前端美学 7.5 → **≥ 8.5**（§7.3 自定 rubric，以证据复评）；**不改任何业务功能、接口、路由、权限** |
| 视觉定位 | **「澄明 · Deep Navy & Air」**：外框沉稳（深墨蓝），内容通透（冷灰底 + 纸白卡 + 大留白），颜色克制（品牌蓝只给交互与主数据） |
| 5 项关键动作 | ① Token 2.0（`design/tokens.json` v1.5.0 → v2.0.0）② 壳层统一（Header 改 flex、深色侧栏、页面动效、24px 内容留白）③ 公共组件补齐（`StatCard` / `ChartCard` / `chart.js`）④ 图表体系重塑（主题、选型规则、单点降级、去重）⑤ 逐页重构（P0 五页精改 + P1 十三页改造 + 长尾统一） |
| 6 个批次 | **B0** 设计基座 → **B1** 核心四页 → **B2** 财务/工单四页 → **B3** 评价/AI/内容六页 → **B4** 长尾九页 → **B5** 证据复拍与复评 |
| 估算 | ≈ **9.5 人日**（规划估算，非实测工时；不含等待评审） |
| 绿线 | 图标 0 失效 / 对比度 `--strict` 0 失败 / 业务代码 0 硬编码色 / 房源行高 ≤72px 且首屏 ≥10 行 / **0 新增 npm 依赖** / **0 新增 ECharts 图表模块**（继续只用已注册的 line/bar/radar/funnel） |

```mermaid
flowchart LR
  T["design/tokens.json v2.0.0<br/>唯一色值/字号/形态来源"] --> G["scripts/build-tokens.js"]
  G --> C1["styles/tokens.css（生成）"]
  G --> C2["styles/element-overrides.css（生成）"]
  U["styles/ui.css（手写，只引 var）"] --> P
  C1 --> P["组件层<br/>PageHeader / StatCard / ChartCard<br/>Header / MyMenu / ListState"]
  C2 --> P
  TH["utils/chartTheme.js + utils/chart.js"] --> P
  P --> V["23 个路由页面<br/>22 路由 + Login"]
  V --> GATE{"四门禁 + 新增断言"}
  GATE -- 红 --> T
  GATE -- 绿 --> SHOT["复拍 8 张截图 → 台账 → docs/60 复评行"]
```

---

## 1. 现状审计（2026-12-31 读码 + 12-11 复拍截图）

### 1.1 设计资产盘点

| 层 | 文件 | 现状（实测） | 结论 |
| --- | --- | --- | --- |
| 令牌源 | `design/tokens.json`（v1.5.0，149 行） | 颜色（brand / semantic / bg / text / border / overlay / state / rank）、字号、间距 s1–s9、圆角、阴影、布局常量 | **唯一来源可用**；缺侧栏、图表调色板两组；登录页缺高光/玻璃/描边 3 个 `overlay` 键；中性标签可复用现有 `state.surfaceMuted` / `state.bodyInk`（7.59:1），不必新增 |
| 生成器 | `scripts/build-tokens.js` | `buildTokensCss`（:35-119）+ 手写数组 `buildOverridesCss`（:121-212）；`cssVarName`（:28-33）自动把 camelCase 转 kebab | 颜色/字号/间距/圆角/阴影**加键即自动出变量**；Element 覆盖要改 `buildOverridesCss` 数组 |
| 生成产物 | `src/styles/tokens.css`、`src/styles/element-overrides.css` | 头部注明「自动生成，请勿手改」 | 严禁手改，只改源后 `npm run tokens` |
| 全局样式 | `src/App.vue:13-209` | 全局 `.page-head`（:76-104）、适老尺寸（:111-141）、图片骨架（:153-183）；`*{margin:0;padding:0}`（:48-51） | `.page-head` 已有全局版，但页面仍在各自重写（见 D2） |
| 动效 | `src/styles/motion.css` | 仅透明度 + 8px 位移，150–250ms，`prefers-reduced-motion` 降级；已定义 `.page-fade-*`（:21-34） | **已定义未启用**：`App.vue` 与 `Init.vue` 的 `<router-view>` 都没有 `<transition>` |
| 图表出口 | `src/utils/echarts.js` | 按需注册：line / bar / radar / funnel + tooltip / grid / legend / title + canvas 渲染器；`tokenColor()` 读 CSS 变量（:33-39） | 不许 `import * as echarts`；**饼图未注册**（`ShowData.vue:510` 注释已说明） |
| 布局壳 | `src/view/Init.vue` | 顶栏 56、侧栏 220/64（:146-148）、内容上限 1440（:286-290）、`.el-main` 为唯一滚动容器（:326-332）；≤1024 折叠 | 壳层结构合理，只需换肤 + 统一留白 |
| 公共组件（10 个） | `components/**` | `PageHeader`（1 KB，只包结构）、`ListState`、`MoneyText`、`StatusBadge`、`RatingBadge`、`HouseDetailDrawer`、`AiSuggestionPanel`、`TypewriterText`、`Header`、`MyMenu` | 骨架齐全，缺 **KPI 卡**、**图表卡**、**图表工厂** |
| 门禁 | `scripts/check-icons.js`、`check-contrast.py`、`check-web-colors.sh`、`measure-ui.js`、`pre-commit-check.py` | 图标白名单 282 个；对比度 10 组；色值门禁（行级 `color-ok` 豁免）；行高 ≤72 / 首屏 ≥10 行；pre-commit 联动前 4 项 | **所有改动必须让这些保持绿**；B0 再追加 16 组对比度（合计 26 组）+ 2 条量测断言 |
| 证据链 | `scripts/capture-readme-screenshots.js` → `stamp-manifest.py` → `check-ledger.py` → `check-readme-images.py` | 8 张管理端截图（`docs/images/readme/admin-*.png`） | 任何 UI 批次完成后必须重拍并同步台账 |

### 1.2 页面与组件清单（25 个 view 文件 = 22 路由页 + Login + 布局 Init + 面板 ApplyDetailPanel）

> 结构特征为 2026-12-31 扫描 `<template>` 的实测值；「评级」是本文对「是否具备产品感」的初判（A 达标 / B 合格但有模板感 / C 需重做）。

| 模块 | 页面（路由） | 文件（行数 / 样式 KB） | 结构特征 | 现状评级 | 批次 |
| --- | --- | --- | --- | --- | --- |
| 壳 | 布局（`/init`） | `view/Init.vue`（396 / 2.0） | 1 dialog（个人信息） | B | B0 |
| — | 登录（`/login`） | `view/Login.vue`（662 / 3.7） | 2 tabs，左 50% 品牌区 + 3D 渲染图 | B+ | B1 |
| 工作台 | 我的工作台（`/workbench`） | `view/Workbench.vue`（440 / 3.0） | 0 表 / 1 图表 / PageHeader | **C** | B1 |
| 找房 | 房源列表（`/houseManage`） | `view/house/HouseManage.vue`（2464 / 9.8） | 1 表 9 列 / 2 dialog / 筛选 chip | **B** | B1 |
| 找房 | 房源热度榜（`/hotRank`） | `view/v2/HotRank.vue`（359 / 3.5） | 领奖台 3 卡 + 1 表 / 2 PageHeader | B | B3 |
| 找房 | 智能推荐找房（`/aiRecommend`） | `view/v2/AiRecommend.vue`（435 / 3.0） | 搜索卡 + 双列推荐卡 | B- | B3 |
| 找房 | 我的收藏（`/collection`） | `view/Collection.vue`（323 / 2.2） | 卡片网格 / 2 PageHeader | B | B3 |
| 找房 | 我的看房申请（`/lookHouseApply`） | `view/apply/LookHouseApply.vue`（1003 / 1.9） | 1 表 8 列 / 1 dialog / 2 tabs | B- | B4 |
| 找房 | 我的租房申请（`/rentHouseApply`） | `view/apply/RentHouseApply.vue`（671 / 1.0） | 1 表 9 列 / 2 tabs | B- | B4 |
| 申请 | 申请详情面板（被上面两页复用） | `view/apply/ApplyDetailPanel.vue`（1300 / **13.5**） | 无表格，纯自定义面板，单文件样式最重 | B- | B4 |
| 资产 | 在租列表（`/houseRenting`） | `view/house/HouseRenting.vue`（210 / 0.3） | 1 表 10 列 | C+ | B4 |
| 资产 | 租金记录（`/rentRecord`） | `view/house/RentRecord.vue`（219 / 0.3） | 1 表 9 列 | C+ | B4 |
| 资产 | 租约管理（`/leaseManage`） | `view/v2/LeaseManage.vue`（543 / 0.9） | 1 表 7 列 / 2 dialog | B- | B2 |
| 资金 | 账单管理（`/billManage`） | `view/v2/BillManage.vue`（807 / 3.4） | 2 表 10 列 / 6 dialog / 待确认队列 | **B-** | B1 |
| 资金 | 押金与支付（`/fundManage`） | `view/v2/FundManage.vue`（364 / 1.7） | 3 表 18 列 / 3 tabs / 5 格 KPI | B- | B2 |
| 服务 | 报修工单（`/repairManage`） | `view/v2/RepairManage.vue`（769 / 2.9） | 1 表 7 列 / 1 dialog / 1 drawer / 状态 tabs | B- | B2 |
| 服务 | 评分管理（`/ratingManage`） | `view/v2/RatingManage.vue`（606 / 2.9） | 1 表 5 列 / 2 tabs / 雷达图 | B- | B3 |
| 内容 | 聊天纠纷审核（`/v2/chat-moderation`） | `view/v2/ChatModeration.vue`（299 / 1.4） | 卡片列表 | B- | B4 |
| 数据 | 数据洞察（`/showData`） | `view/ShowData.vue`（873 / 3.7） | **7 个图表容器** / 4 KPI / AI 洞察卡 | **C** | B1 |
| 消息 | 消息中心（`/messageCenter`） | `view/MessageCenter.vue`（531 / 3.1） | 1 图表 / 3 KPI / 列表 / 2 PageHeader | B- | B3 |
| 系统 | AI 配置中心（`/aiSettings`） | `view/v2/AiSettings.vue`（487 / 1.4） | 1 表 6 列 / 1 图表 / 多 panel | B- | B3 |
| 系统 | 用户管理（`/userManage`） | `view/UserManage.vue`（942 / 0.9） | 1 表 8 列 / 2 dialog | C+ | B4 |
| 系统 | 字典管理（`/dictManage`） | `view/house/DictManage.vue`（451 / 0.4） | 1 表 9 列 / 1 dialog / 2 tabs | C+ | B4 |
| 系统 | 图片管理（`/picManage`） | `view/PicManage.vue`（383 / 0.2） | 1 表 9 列 / 1 dialog | C+ | B4 |
| 系统 | 菜单管理（`/menuManage`） | `view/MenuManage.vue`（226 / 0.1） | 1 tab | C+ | B4 |

组件 10 个：`components/common/{Header,MyMenu,PageHeader,MoneyText,StatusBadge}.vue`、`components/{ListState,RatingBadge,HouseDetailDrawer,AiSuggestionPanel,TypewriterText}.vue`。

### 1.3 诊断：8 个把分数压在 7.5 的问题（每条带证据）

| # | 问题 | 证据（文件:行 / 截图） | 影响面 |
| --- | --- | --- | --- |
| **D1** | **模板感**：白底顶栏 + 白底侧栏 + 浅灰卡片 + 1px 边框，整页只有「蓝按钮」一个记忆点；顶栏用 `float` 布局 | `Header.vue:242-298`（`float:left/right` + 手写 margin）；`MyMenu.vue:399-438`（白底菜单，子项激活只有蓝字）；`Init.vue:315-321`（`.el-aside` 背景 `--bg-card` + 右边框）；`docs/images/readme/admin-workbench.png` | 全站 |
| **D2** | **两套页头、四套卡片样式**：`PageHeader` 组件存在，但 8 个页面仍在 scoped 里重写 `.page-head`；`ShowData`/`MessageCenter` 各重写 `page-head / group-title / chart-card / kpi-card` 四套，`Workbench` 重写 2 套，`AiSettings` 重写 2 套 | `App.vue:76-104`（全局版）；`ShowData.vue:655-747`、`MessageCenter`、`Workbench.vue:309-433`、`AiSettings.vue`；`PageHeader.vue:16-18`（只复用全局类） | 10 个页面 |
| **D3** | **卡片只有一个表面层级**：页面 = 页头 + 筛选白卡 + 表格白卡，三块同权重白块叠罗汉；卡片靠 1px `#E5E7EB` 边框区分而非靠明度/阴影 | `element-overrides.css:67`；`ShowData.vue:741-747`；`Workbench.vue:321-333`；`admin-house-manage.png`（筛选卡与表格卡两张同款白卡） | 全站 |
| **D4** | **颜色当装饰、窄列硬塞**：房源标签用后端 `rgb` 直接铺高饱和底色，一行里同时出现橙/绿/蓝三种胶囊；评分列 112px 里塞了 5 星 + 分数 + 评数，被折成两行「3.（1 / 9 评」；规格列 `50㎡ · 4层 · …` 被截断 | `HouseManage.vue:126-135`（`:style="tag.rgb"`）、`:104-112`（规格截断）、`:117-121`；`RatingBadge.vue:94-127`；`admin-house-manage.png` 第 1–3 行 | 房源/列表类 |
| **D5** | **图表像 ECharts 默认示例**：没有主题，逐图手写 option；标题画在 canvas 里（`title.textStyle` 14px）；`smooth:true` 让 1 个点的数据画出「滑梯曲线」；**同一份数据并排画了柱状 + 折线两张图**；单点也占首屏 28% 高度 | `ShowData.vue:93-108`（双图）、`:552-588`（同数据两图 + `smooth:true` :582）、`:397/514/553/570/595`（canvas 内标题）；`Workbench.vue:248-266`（`smooth:true` :260）、`:427-438`（220px 高占满宽）；`admin-dashboard-1440.png`、`admin-workbench.png` | 数据页/工作台/消息/评分 |
| **D6** | **KPI 卡没有叙事**：4 张 104px 白卡只放「小标签 + 大数字 + 灰脚注」，没有同比/环比状态色、没有图形编码；工作台待办卡是 44px 色块图标 + 30px 数字，视觉与「常用操作」四张大卡等权，首屏一半被导航占掉 | `ShowData.vue:689-715`；`Workbench.vue:13-50`（两组四卡）、`:346-412`；`admin-workbench.png`、`admin-dashboard-1440.png` | 工作台/数据洞察/消息/押金 |
| **D7** | **细节不一致**：内联 `style=` 大量存在（看房 8 / 押金 7 / 租约 6 / 账单 6 / 图片 5 …）；账单「待确认队列」是 el-card + 自造栅格，下面列表是 el-table，两套行语言并排；弹窗圆角/间距/标题字号各自为政 | `LookHouseApply.vue`（8 处）、`FundManage.vue`（7）、`LeaseManage.vue`（6）、`BillManage.vue`（6）→ `BillManage.vue:27-82`（队列）对比 `:104-132`（表格）；`admin-lease-manage.png`、`admin-bill-queue.png` | 财务/申请/系统页 |
| **D8** | **密度已达标，但脆弱**：`measure-ui` 红线（行高 ≤72、首屏 ≥10 行）是 12-11 靠缩按钮、并字段换来的；字号/圆角/徽章一放大就可能回退。动效里定义的页面淡入从未启用 | `measure-ui.js:167-171`；`motion.css:21-34`；`Init.vue:12`（裸 `<router-view/>`） | 全站 |

### 1.4 已有资产：必须复用，不要重造

- `design/tokens.json` + `scripts/build-tokens.js`：**色值/形态唯一入口**，业务 `.vue` 里任何新颜色都先加 token。
- `PageHeader.vue`、`ListState.vue`、`MoneyText.vue`、`StatusBadge.vue`、`RatingBadge.vue`：保留 API，只换皮/修布局。
- `utils/echarts.js` 的 `tokenColor()` 与按需注册清单：图表配置一律从 token 取色。
- `docs/61` 建立的约束层：`check-icons.js --scan`、`check-contrast.py --strict`、`check-web-colors.sh`、`measure-ui.js --assert`、pre-commit 钩子。
- 截图流水线：`capture-readme-screenshots.js` → `stamp-manifest.py` → `check-ledger.py` → `check-readme-images.py`。

---

## 2. 目标、指标与边界

### 2.1 可度量目标

| 指标 | 现状（证据） | 目标 | 怎么量 |
| --- | --- | --- | --- |
| 整体美学 rubric | 7.5（docs/60 复评） | **≥ 8.5** | §7.3 评分表，复评留档 |
| 页面私有重复样式 | 8 页重写 `.page-head`；2 页各重写 4 类 | **0** | `grep -rn "\.page-head\s*{" src/view` = 0 |
| 图表统一主题 | 0 / 12 个图表实例走主题（全部手写 option） | **12 / 12** 走 `utils/chart.js` 主题 | `grep -rn "echarts.init(" src` 只允许命中 `utils/chart.js` |
| 同一数据重复出图 | 1 组（ShowData 柱+线） | **0** | 人工核对 + 截图 |
| 平滑误导 / 单点图 | `smooth:true` 2 处；单点图占 28% 首屏 | **0 / 0**（单点降级数字卡） | `grep -rn "smooth: *true" src` = 0；截图 |
| 硬编码色值 | 业务代码 0（门禁绿） | **0** | `bash scripts/check-web-colors.sh`（Git Bash） |
| 对比度 | 10 组全过 | 10 + **新增 16 组 = 26 组**全过 | `python scripts/check-contrast.py --strict` |
| 失效图标 | 0 | **0**（新增 `el-icon-*` 先过白名单） | `node scripts/check-icons.js --scan` |
| 密度红线 | 行高 55px、首屏 10 行 | 保持 **≤72px / ≥10 行** | `node scripts/measure-ui.js --assert` |
| 每页首屏实心按钮 | 房源 3 / 账单 1 | **≤ 1** | 新增 `measure-ui` 断言（§7.2） |
| 运行依赖 | — | **0 新增 npm 依赖 / 0 新增 ECharts 模块** | `package.json`、`utils/echarts.js` diff |

### 2.2 五条设计原则

1. **品牌延续，层级重做**：主色不动 `#0B6EF8`（白字 4.57:1，仅 0.07 余量，禁止调浅）；用「深墨蓝外壳 → 冷灰画布 → 纸白卡片」三级明度重建层次。
2. **一屏一个主角**：每页只有一个实心主行动（已有约定）和一个视觉焦点（主图 / 主卡 / 主列表）；其余降为 plain、text 或中性表面。
3. **颜色是信息不是装饰**：标签默认中性（灰底深灰字），状态色只表达状态；**一屏高饱和色块 ≤ 2**。
4. **图表先讲对再讲美**：同一数据只出一张图；稀疏数据不用折线平滑；标题/单位/口径写在 HTML 卡头，不画在 canvas 里。
5. **系统化，不逐页打补丁**：新样式先落 token → 全局类/公共组件 → 页面；同一视觉问题出现 2 次以上必须抽公共层。

### 2.3 边界（明确不做）

- 不升级 Vue 3 / Vite / Element Plus（docs/61 §4 结论）；不换 UI 库、不引第三方图标库、不引外链字体。
- 不改后端接口、数据库、路由、权限、请求逻辑（除纯展示字段格式化）。
- 不做深色模式（列入后续路线，不在本期）；不改小程序与 3D 沙盘。
- 不新增图表类型（不注册 pie / gauge / treemap）；不为了好看删功能或减信息量。
- 不触碰 `hrent-web/dist` 手工产物（只由 `npm run build` 生成）。

---

## 3. 设计语言 v2：「澄明 · Deep Navy & Air」

### 3.1 方向总述

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Shell 外壳层                                                           │
│  顶栏 Header 56px：纸白 #FFFFFF + 轻投影，左 logo mark 32 + 产品名 18/600 │
├──────────────────┬──────────────────────────────────────────────────────┤
│  Sidebar 220px   │  Canvas 画布  #F5F7FA（冷灰），四周 24px 留白         │
│  深墨蓝 #0B1F3A  │  ┌────────────────────────────────────────────────┐  │
│  （渐变到        │  │  Surface 纸白卡片 #FFFFFF  r12  shadow-card     │  │
│   #07182D）      │  │  页头（24/700）→ 筛选工具条 → 主体内容          │  │
│  图标 灰蓝       │  └────────────────────────────────────────────────┘  │
│  激活 = 品牌蓝   │  ┌────────────────────────────────────────────────┐  │
│  32px 高圆角胶囊 │  │  Inset 内嵌面 #F8FAFC / #F2F5F9（表头、队列行） │  │
│  折叠 64px       │  └────────────────────────────────────────────────┘  │
└──────────────────┴──────────────────────────────────────────────────────┘
```

**为什么是深色侧栏**：现在整屏都是白/浅灰，唯一的「重色」是按钮和数字，视线没有落点（D1）。把导航收进深墨蓝（`L≈0.02`），内容区保持通透（`#F5F7FA` / `#FFFFFF`），形成「沉稳外框 + 通透内容」的明度对比；深墨蓝同时与登录页左栏渐变端点 `brand.deep #06398C` 同色系，登录到工作台过渡时**品牌连续**。主色蓝仍然只出现在交互与主数据，不会变成「一片蓝」。

### 3.2 色彩系统（新增 token 全部进 `design/tokens.json` → `color` 组）

**保持不变**（品牌锚点，禁止为「好看」改值）：`brand.primary #0B6EF8`、`primaryHover #0958D9`、`deep #06398C`、`accent #D97706`、`warm #FF7A45`；`semantic.*`（`success #22C55E` 等）；`state.*` 现有 24 个状态色；`bg.page #F5F7FA`（`--text-muted` 在其上 4.64:1，低于 `#F4F6FB` 的 4.60，不为观感压线）。

**新增两组 + overlay 三个键**（共 16 组新对比度，均为 WCAG 2.1 公式实算，待写入 `check-contrast.py` 的 CASES：sidebar 4 + cat 6 + seq 5 + 中性标签 1）：

| 分组 | key | 值 | 用途 | 实测对比度 |
| --- | --- | --- | --- | --- |
| `color.sidebar` | `bg` | `#0B1F3A` | 侧栏底色（渐变起点） | — |
| | `bgDeep` | `#07182D` | 侧栏渐变终点 | — |
| | `hover` | `#14305A` | 菜单 hover 底 | 其上 `text #C7D2E5` = **8.61:1**（≥4.5） |
| | `activeBg` | `#0B6EF8` | 激活菜单胶囊底（复用品牌蓝） | 其上 `textActive #FFFFFF` = **4.57:1**（≥4.5） |
| | `text` | `#C7D2E5` | 一级/二级菜单默认文字 | on `bg` = **10.84:1** |
| | `textMuted` | `#8EA2BF` | 分组图标、折叠提示、次级说明 | on `bg` = **6.35:1** |
| | `textActive` | `#FFFFFF` | 激活文字 | on `activeBg` = **4.57:1** |
| | `border` | `#1C3355` | 侧栏内分隔线（装饰） | — |
| `color.chart` | `cat1` | `#0B6EF8` | 类别系列 1（=品牌蓝） | on 白 4.57:1（非文本需 ≥3） |
| | `cat2` | `#0D9488` | 类别系列 2 | 3.74:1 |
| | `cat3` | `#7C5CFC` | 类别系列 3 | 4.38:1 |
| | `cat4` | `#D97706` | 类别系列 4（=强调橙） | 3.19:1 |
| | `cat5` | `#E5484D` | 类别系列 5 | 3.91:1 |
| | `cat6` | `#64748B` | 类别系列 6（=信息灰蓝） | 4.76:1 |
| | `seq1`–`seq5` | `#06398C` / `#0A4FB8` / `#0B63E0` / `#0B6EF8` / `#2B80F5` | 顺序色阶：漏斗、热力、进度 | on 白 10.65 / 7.44 / 5.42 / 4.57 / 3.81:1（全部 ≥3） |
| | `grid` | `#EEF2F6` | 图表网格线（装饰） | — |
| | `axis` | `#D0D7E2` | 坐标轴线（装饰） | — |
| `color.state`（**复用，不新增**） | `surfaceMuted`（现有） | `#F2F5F9` | 中性标签底（替代高饱和标签） | — |
| | `bodyInk`（现有） | `#40505F` | 中性标签文字 | on `surfaceMuted` = **7.59:1**（≥4.5） |
| `color.overlay`（新增，仅登录页） | `glow` | `rgba(255, 255, 255, 0.14)` | 左栏右上径向高光 | 装饰，不承载文字 |
| | `glass` | `rgba(255, 255, 255, 0.08)` | 四条功能点玻璃卡底 | 装饰，文字仍用 `#FFFFFF` |
| | `stroke` | `rgba(255, 255, 255, 0.18)` | 玻璃卡 / 渲染图细描边 | 装饰 |

**使用纪律（写入 `styles/ui.css` 顶部注释，评审按此判）**：
- 品牌蓝只允许出现在：主按钮、链接、选中/激活态、主数据系列、进度条、焦点环。
- 语义四色只允许出现在状态胶囊、提示条、KPI 变化方向；**不得作为内容标签的整块底色**。
- 房源业务标签（有电梯 / 可养宠 / 距地铁≤500m …）统一中性胶囊：底 `--state-surface-muted`、字 `--state-body-ink`（7.59:1）；若后端 `tag.rgb` 非空，只把它用作胶囊左侧 6px 圆点（`:style="{ background: tag.rgb }"` 仅限该圆点，不再铺满整颗，行尾加 `color-ok`）。

### 3.3 形态 token 变更表（`design/tokens.json` v2.0.0）

| token | 现值 | v2.0.0 | 说明 |
| --- | --- | --- | --- |
| `font.sizePx.h1` | 22 | **24** | 页头标题 24/700，拉开与正文落差 |
| `font.sizePx.display` | 24 | **26** | 工作台问候语 / 大号展示 |
| `font.sizePx.kpi` | 30 | **32** | KPI 数字；同时把各页硬编码 `line-height: 36px` 改为 `1.2` |
| `font.largeSizePx` | kpi 32 / display 26 / h1 24 | **kpi 34 / display 28 / h1 26** | 适老模式必须继续比标准大一档；其余键不动 |
| `radius.card` | 8 | **12** | 卡片/弹窗/抽屉统一更大圆角（自动传导 `el-card`/`el-dialog`） |
| `radius.btn` | 6 | **8** | 按钮/输入框（Element 覆盖里输入框共用此值） |
| `radius.tag` | 4 | **6** | `el-tag` |
| `radius.section` | — | **16（新增）** | 登录品牌区图片、工作台欢迎条等大块面 |
| `shadow.card` | `0 1px 3px rgba(15,23,42,0.06)` | **`0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.05)`** | 双层柔和投影替代「边框感」 |
| `shadow.sidebar` | — | **`2px 0 12px rgba(7, 24, 45, 0.18)`（新增）** | 深色侧栏投在画布上的轻影 |
| `space.*` | s1–s9（4–48） | 不变 | 内容留白直接用 `--space-6`(24) |
| `layout.*` | 220/64/56/1280/1024/1440/48/52 | 不变 | 设计基线不变 |
| `motion`（`motion.css`） | ease/150/200/250/8px | 不变 | 只补「启用页面淡入」，不加新动画 |

> `build-tokens.js` 对 `color` / `font.sizePx` / `font.largeSizePx` / `space` / `radius` / `shadow` 都是**按 key 自动生成变量**（:43-82），所以上述颜色与形态变更**不用改 `buildTokensCss`**；只有 Element 级覆盖要扩 `buildOverridesCss`（:121-212）。

### 3.4 壳层（Shell）规格

#### 3.4.1 Header（`components/common/Header.vue`）
- **重写为 flex 布局**（替换 `float:left/right`，当前 `:242-298`）：`display:flex; align-items:center; height:56px; padding:0 12px 0 16px; gap:8px;`。
- 左：logo mark 32×32（现 34，`margin` 写死为居中，改 flex 后去掉 :263 的 margin）+ 产品名 `--font-h2`(18)/600 + 可选灰字分隔「管理端」（`--text-muted` 12px，仅宽屏显示）。
- 右（`margin-left:auto`）：通知铃（48×48 热区，el-badge 红点 + 圆角 hover `--bg-hover`）→ 适老切换（保留 72×40 按钮与 aria-pressed，改成胶囊样式，保留原 id/class 便于测试）→ 用户区（头像 32 + 姓名 `--font-sm` + caret，下拉保留「个人信息 / 退出登录」）。
- 底色 `--bg-card`，`border-bottom: 1px solid var(--border-light)`，`box-shadow: 0 1px 2px rgba(15,23,42,.04)`（不透明即可，不加 backdrop-filter，避免 GPU 开销）。
- **不改任何行为**：`getLoginData`、`getMessageCount` 定时器、`loginout`、`applyA11y` 原样保留。

#### 3.4.2 Sidebar（`MyMenu.vue` + `element-overrides.css` + `Init.vue`）
- 外侧 `.el-aside`：`background: linear-gradient(180deg, var(--sidebar-bg) 0%, var(--sidebar-bg-deep) 100%); border-right: 0; box-shadow: var(--shadow-sidebar);`（改 `Init.vue:315-324`）。
- `.myMenu` 背景改 `transparent`（`MyMenu.vue:399-402`）。
- **移除 `el-menu` 的三个颜色 prop**（`MyMenu.vue:7-9` 的 `background-color / text-color / active-text-color`）：Element 会把它们写成子项内联样式，压过 CSS 变量；改由 `element-overrides.css` 统一接管（必要时 `!important` 兜底）。
- 菜单视觉（元素级覆盖，写入 `buildOverridesCss` 的「菜单」段，替换当前 `:77-82`）：
  - `.el-menu` / `.el-submenu__title` / `.el-menu-item`：背景透明；文字 `var(--sidebar-text)`；图标 `var(--sidebar-text-muted)`，宽 20 居中。
  - hover：背景 `var(--sidebar-hover)`，文字 `var(--sidebar-text-active)`。
  - 激活（`.el-menu-item.is-active`）：背景 `var(--sidebar-active-bg)`，文字 `var(--sidebar-text-active)`，圆角 `var(--radius-btn)`，左右各留 8px 外边距 + 32px 行高胶囊；左侧 3px 白色/浅蓝竖条用 `::before` 可选（不依赖颜色区分，同时文字变白加粗，满足非颜色线索）。
  - 展开的父级 `.el-submenu.is-active > .el-submenu__title`：文字 `var(--sidebar-text-active)`。
  - 子项缩进交给 Element 默认内边距 + 覆盖层统一 40px 行高；**删除 `MyMenu.vue:424-430` 整段硬编码**（`height/line-height:48px`、`padding:0`、`min-width:170px`、`margin-left:30px`），否则折叠弹出层会被 `min-width:170px` 卡死。
  - 折叠态（64px）：只显示图标居中；`.el-menu--collapse` 下子菜单弹出层 `.el-menu--popup` 必须同步深色背景与文字（**需要在折叠状态实测，Element 2.x 弹出层挂在 menu 根节点下并继承内联背景色**）。
- 高度用 flex 撑满（去掉 `ul{height:100%}` 依赖）。

#### 3.4.3 Main 与页面节奏（`Init.vue` + `App.vue`）
- `.el-main`：`padding: var(--space-6)`（24px；≤1024 时 16px，替换现有 `Init.vue:292-296` 的 12px）；`background: var(--bg-page)`；滚动条细化（`scrollbar-width: thin` 可选）。
- 内容上限 `--content-max-width: 1440` 居中不变。
- **启用页面淡入**：`Init.vue:12` 改为
  ```html
  <transition name="page-fade" mode="out-in">
    <router-view :key="$route.path" />
  </transition>
  ```
  复用 `motion.css:21-34` 已有类；`prefers-reduced-motion` 已全局降级。
- 页面纵向节奏（全局类，写在 `styles/ui.css`）：
  - `.page-head`：`margin-bottom: var(--space-5)`（20px）；标题 24/700 `letter-spacing:-0.01em`；副标题 13px→用 `--font-caption`(12) 但 `margin-top: 6px`、`--text-muted`。
  - 分组标题 `.section-head`：`display:flex; align-items:baseline; gap:12px; margin: var(--space-6) 0 var(--space-3);` 标题 `--font-h2` 18/600；说明 12px `--text-muted`。
  - 卡片之间垂直间距统一 `var(--space-4)`(16)；同一行栅格 `el-row` 用 `gutter 16/20` 固定两种，不再出现 12/16/18/20 混用。

#### 3.4.4 表面三级（`styles/ui.css` 全局类）
```css
.surface      { background: var(--bg-card); border: 1px solid var(--border-light);
                border-radius: var(--radius-card); box-shadow: var(--shadow-card); }
.surface--inset { background: var(--bg-subtle); border-radius: var(--radius-btn);
                  box-shadow: none; border: 0; }           /* 表头、队列行、内嵌卡 */
.surface--hover:hover { box-shadow: var(--shadow-hover); transform: translateY(-2px); }
```
- 页面 = 画布上 1–3 块 `.surface`；**不再出现「白卡套白卡」**，内嵌块一律用 `--bg-subtle`/`--bg-hover` 的灰面。

#### 3.4.5 表格（`element-overrides.css`「表格」段，扩展现有 :23-29）
- 去竖线：页面 `<el-table>` 去掉 `border` 属性（账单 `BillManage.vue:104` 等处）；仅保留行分隔 `1px var(--border-light)`。
- 表头：`background: var(--bg-subtle)`；文字 `--text-secondary` 13/600；表头高 44px；表头底色圆角只给首尾列（可选）。
- 行：padding 10px 0（`--small` 8px）；hover `var(--bg-hover)`；选中/激活行左侧 3px 品牌蓝条（`row-class-name` 已有钩子可复用）。
- 操作列：文字/图标按钮统一 `--brand-primary`；删除类 `--color-danger`；**每行只允许一个非 plain 的状态推进按钮**。
- 数字列：右对齐 + `.tabular-nums`；金额一律 `MoneyText`；状态一律 `StatusBadge`（替代裸 `el-tag`，见 `BillManage.vue:116`、`HouseManage.vue:142-144`）。

#### 3.4.6 弹窗 / 抽屉
- `el-dialog`：`border-radius: var(--radius-card)`（已由 token 升到 12）；标题 `--font-h2` 600；内容区 `padding: 8px 24px 20px`；底部按钮右对齐，主按钮在最右；宽表单弹窗（房源 880px）保留 01–04 分节，节号做成 28px 圆角方片（品牌浅底 + 品牌字），标题 16/600，说明 12 灰。
- 小弹窗（440–560px）统一：`el-alert` 说明 → 表单 → footer；不再接受「仅一行纯文本」的详情弹窗（`BillManage.vue:147-180` 改为描述列表布局）。
- `el-drawer`：头部 18/600，body 左右 24px（已 20），底部操作统一。

#### 3.4.7 状态、空态、骨架（`ListState.vue` 换皮）
- `ListState` 骨架/失败/空三态改用 `.surface--inset` 灰面 + 图标 + 一句说明 + 一个动作按钮（保持现有 slots：`empty-action`）。
- 保持 `keep-content` 逻辑不变（工作台/消息中心图表用）。

#### 3.4.8 动效
- 只用 `motion.css` 已有变量；新增仅两条：路由淡入（3.4.3）、可点击卡片 hover `translateY(-2px)` + `shadow-hover`（已有 `.kpi-card,.task-card` 规则可延伸到 `.stat-card`）。
- 禁止：数字滚动动画、图表自动轮播、旋转 loading 之外的动效；全部受 `prefers-reduced-motion` 约束。

### 3.5 组件资产清单

| 组件 / 模块 | 动作 | 规格 | 主要使用方 |
| --- | --- | --- | --- |
| `components/common/PageHeader.vue` | 改造 | 新增可选 `eyebrow`（小号路径/栏目名，12px `--text-muted`）；结构复用全局类；动作插槽不变 | 全部 22 页（替换手写 `.page-head`） |
| `components/common/StatCard.vue` | **新增** | props：`label`、`value`、`unit`、`hint`、`tone`（brand/warning/info/danger/neutral，仅影响 36px 圆角图标底的浅色调）、`icon`、`clickable`；根类 `.stat-card`（复用 `.surface` + hover）；数字 `--font-kpi`/700/`tabular-nums`；可选 `delta` 插槽（如「较上月 +12%」带方向色） | Workbench、ShowData、MessageCenter、FundManage、RatingManage |
| `components/common/ChartCard.vue` | **新增** | props：`title`、`sub`、`height`（默认 260）、`loading`、`error`、`empty`、`emptyText`、`rows`、`compact`、`keepContent`；插槽 `actions`（右上角工具：分段控件/下拉）、默认插槽放 `<div class="chart-fill">`；内部复用 `ListState`；**标题是 HTML，不再用 ECharts title**；body 用行内 `:style="{height: height + 'px'}"` 定高 | ShowData、Workbench、MessageCenter、AiSettings、RatingManage |
| `utils/chart.js` | **新增** | `initChart(dom)`：首次调用注册/注入 `HRENT_THEME`；`renderChart(dom, option)`：封装「宽高为 0 时 rAF 重试一次」「DOM 变了先 dispose 再 init」「setOption(option, true)」「resize」四件事（把 `ShowData.vue:475-501` 与 `Workbench.vue:236-247` 的重复逻辑收口）；`disposeAll(map)` | 所有图表页 |
| `utils/chartTheme.js` | **新增** | 主题对象由 `tokenColor()` 读取 §3.2 的 `--chart-*` / 文本 token 拼装（附录 B） | `chart.js` |
| `styles/ui.css` | **新增（手写）** | 只允许 `var(--token)`：`.surface`、`.section-head`、`.filter-toolbar`、`.filter-chip`（中性/激活）、`.tag-chip`（中性胶囊）、`.chart-fill{width:100%;height:100%;min-height:180px}`（**全局类，规避 scoped slot 丢 scopeId 导致图表塌成 0 高，见 `ShowData.vue:860-872`**）、`.tag-chip`（中性胶囊：`--state-surface-muted` 底 + `--state-body-ink` 字）、表格内 `.cell-main/.cell-sub` 统一字号 | 全部页面；在 `main.js` 里排在 `element-overrides.css` 之后引入 |
| `components/RatingBadge.vue` | 改造 | 两行固定：第一行 5 星（12px）+ 分数 12/600；第二行「N 条评价」11–12px muted；列宽由 112 调 104；保证窄列不折行（`white-space:nowrap`，评数文案缩短为「3 条」）。 | 房源列表 |
| `components/ListState.vue` | 换皮 | 空/错/骨架使用 `.surface--inset`，文案不变 | 全站 |
| `components/common/MoneyText.vue` / `StatusBadge.vue` | 不动 | 已达标（`docs/61` 收口） | — |
| `components/HouseDetailDrawer.vue` | 适配 | 雷达图走 `utils/chart.js`；头部/图片区圆角 12；规格行用中性 chips | 房源/收藏/热度榜 |
| `components/AiSuggestionPanel.vue` / `TypewriterText.vue` | 微调 | 面板圆角/边框换 token；AI 角标统一 `--state-info-*` 弱色 | 房源/AI 推荐/账单 |
| `Header.vue` / `MyMenu.vue` | 改造 | §3.4.1 / §3.4.2 | 全站 |

> 图标继续用 Element 字体图标（`el-icon-*`）：任何新写的类名必须先过 `node scripts/check-icons.js --scan`（白名单来自 `element-ui/lib/theme-chalk/icon.css` 的 282 个）。

### 3.6 可访问性与适老模式

- 新增 **16 组**对比度进入 `check-contrast.py` 的 `CASES`（sidebar 4 组 ≥4.5；chart `cat1–6` 6 组非文本 ≥3.0；`seq1–5` 5 组 ≥3.0；中性标签 `bodyInk` on `surfaceMuted` 1 组 ≥4.5；现有 10 组不动，合计 26 组）。全部用实算值，不写「大概」。
- 适老模式 `html[data-a11y="large"]`：字号阶梯按 §3.3 同步抬高；深色侧栏文字不变（字号已随 token 放大）；所有新控件沿用 `--touch-min`（48/52）。
- 非颜色线索：激活菜单既变底色也变白加粗；状态胶囊保留圆点 + 文案；图表每根柱直接标数值并保留 tooltip。
- 焦点：所有可点击卡片/按钮保留 `:focus-visible { box-shadow: var(--focus-ring) }`；不要 `outline:none` 后不补样式。

---

## 4. 数据可视化体系与图表安排

### 4.1 全站图表清单（12 个图表实例，现状 → 目标）

| # | 位置 | 文件:行 | 图型 | 现状问题 | 目标 |
| --- | --- | --- | --- | --- | --- |
| 1 | 工作台「近 7 天消息量」 | `Workbench.vue:52-67`、`:236-267` | line + area | 全宽 220px，只有 1 个非零点仍画平滑曲线；占首屏约 1/3 | ① 非零点 ≤1 时**降级为「数字卡 + 7 日点阵」**（不画图）；② ≥2 时用柱/折线规则图（§4.2）；③ 高度 180px，与右侧快捷入口并排（§4.5.2） |
| 2 | 数据洞察 趋势（柱） | `ShowData.vue:552-569` | bar | 与 #3 同数据并排两张图 | **合并为一张主图**，图型按规则自动或手动切换（柱/线分段控件） |
| 3 | 数据洞察 趋势（折线） | `ShowData.vue:570-588` | line | 同上；`smooth:true` 双峰被画成陡峭滑梯 | 删除独立折线图；主图内 `smooth:false` |
| 4 | 数据洞察 房源地址占比 | `ShowData.vue:506`、`:511-543` | bar | 普通竖柱，默认蓝，无占比标注 | 横向条形（按数量降序，`containLabel` 容纳中文类目），柱端标「数量 / 占比%」 |
| 5 | 数据洞察 房源价格占比 | 同上 `:507` | bar | 同上；X 轴标签旋转 30° | 同上（横向条形后不再旋转标签） |
| 6 | 数据洞察 房源面积占比 | 同上 `:508` | bar | 同上 | 同上 |
| 7 | 数据洞察 小区在售套数 | `ShowData.vue:394-425` | 横向 bar | 已是对的方向；无主题、无 top3 强调 | 走主题；Top3 用 `cat1` 实色、其余 `seq5/seq4` 弱化或统一 `cat1` + Top3 加粗标签；数值直标 |
| 8 | 数据洞察 报修漏斗 | `ShowData.vue:590-613` | funnel | 5 段默认配色、图例压底、标签压在色块上 | 用 `seq1→seq5` 色阶；标签移到右侧（深色字）；右侧配「相邻阶段转化率」列表（用现有 5 个计数相除，**不新增接口**） |
| 9 | 消息中心 消息趋势 | `MessageCenter.vue`（renderTrend） | line | 同 #1 风险（单点平滑） | 与 #1 共用同一降级规则 + 主题 |
| 10 | 评分管理 评分维度 | `RatingManage.vue:77` | radar | 默认样式 | 主题：`splitArea` 用 `--brand-primary-soft` 交替，`axisName` `--text-secondary` |
| 11 | 房源详情抽屉 雷达 | `HouseDetailDrawer.vue:327-333` | radar | 默认样式 | 同上 |
| 12 | AI 配置中心 用量 | `AiSettings.vue:365-378` | bar | 默认柱状 | 主题 + 横向条形（类目为场景名） + 数值直标 |

> 约束：以上全部可在现有已注册模块（line / bar / radar / funnel）内完成，**不新增 ECharts 模块、不引第二套图表库**。所有图表 di 容器统一 `<div id="…" class="chart-fill"></div>`。

### 4.2 图表选型规则（先判数据，再选图型）

```mermaid
flowchart TD
  A["要表达什么"] --> B{"随时间变化?"}
  B -- 否 --> C{"比较类别 / 排名?"}
  C -- 是 --> D["横向条形<br/>降序 · ≤10 项 · 柱端直标数值"]
  C -- 否 --> E["构成 / 占比"]
  E --> F["横向条形 或 100% 堆叠条<br/>不新增饼图"]
  B -- 是 --> G{"时间序列里非零点个数"}
  G -- "≤ 1" --> H["不画图：数字卡 + 迷你点阵<br/>（禁止平滑曲线）"]
  G -- "≥2 且 非零占比 < 20%" --> I["柱状图<br/>离散事件不连线"]
  G -- "非零占比 ≥ 20%" --> J["折线图<br/>smooth:false + 品牌浅底面积"]
```

| 数据任务 | 图型 | 规则（可检查） |
| --- | --- | --- |
| 单指标随时间 | 折线 | 仅当非零占比 ≥ 20%；`smooth: false`；`showSymbol` 仅点数 ≤ 14 时开启；面积用 `--brand-primary-soft` |
| 稀疏事件（如 30 天里只有 2 天有成交） | 柱状 | 非零点 ≥2 且占比 <20%；不连线 |
| 单点/全零 | **不画图** | 数字卡显示最新值/峰值 + 7 日（或对应粒度）点阵条；保留「查看明细」链接 |
| 类别对比/排名 | 横向条形 | 降序；最多 10 项；类目名不旋转（`containLabel:true`）；数值直标 |
| 构成/占比 | 横向条形或堆叠条 | 不引饼图；总数与百分比由 tooltip + 标签给出 |
| 流程转化 | 漏斗 | 仅用于有严格先后顺序的阶段（如报修 5 态）；标签在色块外 |
| 多维评分 | 雷达 | ≤6 维；维度名 `--text-secondary` |

### 4.3 ECharts 主题规范（`HRENT_THEME`，草案见附录 B）

| 部件 | 取值 |
| --- | --- |
| `color` | `[--chart-cat1 … --chart-cat6]`（由 `tokenColor()` 解析为实色） |
| 文本 / 轴标签 | `--text-muted`（白底 4.97:1），12px；坐标轴刻度/轴线：`axisLine.show=false`（类目轴）或 `--chart-axis`；`splitLine` 仅数值轴，`--chart-grid`，虚线 `[4,4]` |
| 网格 | `grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true }`（组内所有图一致） |
| tooltip | 白底 `--bg-card`、边框 `--border-light`、`textStyle` 13px `--text-primary`、`axisPointer: shadow/line`、`extraCssText` 用 `var(--shadow-floating)` 与 `var(--radius-btn)` |
| legend | 右上或底部一行，12px `--text-secondary`，`icon: 'roundRect'`，`itemWidth: 10`，`itemHeight: 6` |
| bar | `barMaxWidth: 22`；竖柱 `borderRadius: [6,6,0,0]`，横条 `[0,6,6,0]`；标签 12px `--text-secondary` |
| line | `lineStyle.width: 2.5`；`symbol: 'circle'`，`symbolSize: 6`；`smooth: false`；`areaStyle` 仅 `--brand-primary-soft`；**emphasize 不放大 symbol 超过 9** |
| radar | `symbolSize: 4`；`splitNumber: 4`；`splitArea` 交替浅底；`axisName` `--text-secondary` 12px |
| funnel | `color: [seq1..seq5]`；`label.position: 'right'`，深色字 `--text-primary`；`gap: 2`；`sort: 'none'`（保持状态顺序，不自动降序——**修正现行 `sort:'descending'` 会打乱 待接单→已验收 流程语义的问题**） |

**三条禁令（可脚本化检查）**：
1. 不在 option 里写 `title`（标题由 `ChartCard` 的 HTML 头部承担；`canvas` 里不出现图表标题）。
2. 不写 `smooth: true`（全仓 0 处）。
3. 同一数据不出现在两张图里（代码评审 + 页面截图核对）。

### 4.4 三态与降级规则

| 状态 | 触发 | 展示 |
| --- | --- | --- |
| loading | 请求中 | `ChartCard` 内 `ListState` 骨架（保持现有 v-if 语义：先撤骨架 → `$nextTick` → 渲染） |
| empty | 无数据 / 全零 | 灰面内空态文案 + 可选动作；**不渲染空坐标系** |
| single | 非零点 ≤1 | 数字卡 + 点阵（无 canvas）；文案给「近 7 天共 N 条」+ 峰值日期 |
| error | 接口失败 | 错误文案 + 「重试」（复用 `ListState` retry） |
| 窗口变化 | resize | `renderChart` 内部统一监听/销毁（页面不再各写一遍 `window.addEventListener('resize')`） |

### 4.5 页面级图表排布（一屏一主图）

#### 4.5.1 数据洞察 `/showData`（当前 7 图 → 目标 6 图 + 1 个转化率列表）

```text
┌ 数据洞察 ─────────────────────────────────────── 数据更新时间 17:57:12  [刷新] ┐
├──────────────┬──────────────┬──────────────┬──────────────────────────────────┤
│ 房源总数 60   │ 当前空置率    │ 近30天成交 17 │ 平均服务评分 4.0                  │  StatCard ×4（112px 高，含 2 行脚注）
├─────────────────────────────────────────────┴──────────────────────────────────┤
│  趋势分析（主图，span 16，高 340）                    │  AI 经营洞察（span 8，同高）    │
│  [按小时|按日|按月|按年]  [成交申请 ▾]  [柱|线]        │  一句话看懂经营 → [生成洞察]     │
│  ── 单张图表：按 §4.2 自动选型；稀疏→柱，连续→折线 ──   │  洞察 / 建议动作 两栏列表        │
├────────────────────────────────────────────────────────────────────────────────┤
│  房源基本信息（ChartCard ×3 等宽 span 8，高 268）                                │
│  房源地址占比        房源价格占比           房源面积占比                         │
│  横向排序条形 + 占比标签（不再旋转 X 轴、不再默认蓝竖柱）                          │
├─────────────────────────────────────────┬──────────────────────────────────────┤
│  小区热度榜（横向条形，Top10）span 12     │  榜单表（排名/小区/区位/套数/均价/核验分）│
├─────────────────────────────────────────┴──────────────────────────────────────┤
│  报修工单转化：漏斗（span 12，seq 色阶，标签在右） │ 阶段转化率列表（span 12，由5个计数推导）│
└────────────────────────────────────────────────────────────────────────────────┘
```

- 首屏（1440×900）必须看到：4 个 KPI + 趋势主图上半部分 + AI 洞察卡（与现版相比，不再有「两张同款趋势图各占半屏」的浪费）。
- 删除：`trendLine` 容器与 `renderTrend` 里的折线 option（`ShowData.vue:101-107`、`:570-588`）；改为 `trendChart` 单容器 + `chartType: 'auto' | 'bar' | 'line'`。
- 保留：`ListState` 的 `v-if` 骨架顺序（`ShowData.vue:312-319`、`:447-456` 的注释说明是历史空白图 bug 的修复，不得回退）；高度改由 `ChartCard` 的 `:style` 设定，不再依赖 `ShowData.vue:860-872` 的非 scoped 兜底（B0 删掉兜底前必须在 B1 验收中确认图表非空）。

#### 4.5.2 工作台 `/workbench`

```text
┌ 下午好，系统管理员 ─────────────────────────────── 更新时间 17:56:54  [刷新] ┐
├──────────────┬──────────────┬──────────────┬──────────────────────────────────┤
│ 待审核申请 8  │ 待确认账单 28 │ 进行中工单 11 │ 未读消息 0                      │  StatCard ×4（可点击 → 带筛选深链）
├──────────────┴──────────┬───┴──────────────┴──────────────────────────────────┤
│ 近 7 天消息量（span 16）  │ 快捷入口（span 8，纵向 4 行紧凑列表）               │
│ 非零点 ≤1 → 数字卡 + 点阵 │ 房源管理 / 租约管理 / 账单管理 / 数据洞察 →         │
│ 否则按规则绘柱/折线(180px)│ 每行：小图标 + 标题 + 副文案 + 右箭头               │
└─────────────────────────┴────────────────────────────────────────────────────┘
```

- 把「常用操作」从 4 张 160px 大卡（`Workbench.vue:35-50`）压成右侧列表：首屏从「两组等权卡片」变成「待办（数据）+ 趋势/入口（信息）」，**首屏总高降低 ≈180px**。
- 待办卡仍保留 `role=button` / `tabindex` / Enter/Space 键盘处理（`Workbench.vue:17-21`）与深链 `query`（`Workbench.vue:133-163`）。

#### 4.5.3 消息中心 / 评分管理 / AI 配置中心

- **消息中心**：KPI 行不变（未读 / 总量 / 类型分布，改用 `StatCard`），「类型分布」从灰底 chips 改为 **100% 堆叠横条**（数据来自既有 `stats/message/categories`，每段用 `cat1..cat6`，下方 legend 带数量）；消息趋势套用单点降级；消息列表项加「未读圆点 + 标题加粗 + 时间右对齐」三列节奏。
- **评分管理**：4 张指标卡改 `StatCard`（`metric-row`，`RatingManage.vue:26-31`）；左侧雷达走主题 + 大分数（display 字号）；右侧 8 项核验仍为 2×4 复选格，选中态统一品牌浅底 + 品牌描边；底部 tabs 换成卡片内分段。
- **AI 配置中心**：`panel`（连接配置 / 控制参数 / Token 账本 / 场景占比）统一 `.surface` + `.section-head`；用量图改横向条形 + 主题；Token 数字用 `tabular-nums`。

---

## 5. 逐页改版规格

### 5.1 批次划分与工作量（规划估算）

| 批次 | 范围 | 目标 | 估算 |
| --- | --- | --- | --- |
| **B0 设计基座** | tokens v2.0.0、`ui.css`、`chartTheme.js`、`chart.js`、`StatCard`、`ChartCard`、`PageHeader`、`Header`、`MyMenu`、`Init`、`element-overrides` 扩写、`check-contrast` 加 8 组 | 全站换肤一次到位；不改任何业务逻辑 | 1.5 天 |
| **B1 核心四页** | Workbench、HouseManage、ShowData、Login（+ BillManage 队列/表格） | 首屏第一印象与最高频操作 | 2.5 天 |
| **B2 财务/工单** | BillManage 收尾、LeaseManage、RepairManage、FundManage | 资金与工单链路视觉统一 | 2.0 天 |
| **B3 评价/AI/内容** | RatingManage、AiRecommend、HotRank、Collection、MessageCenter、AiSettings | 卡片化页面与图表页统一 | 1.5 天 |
| **B4 长尾** | LookHouseApply、RentHouseApply、ApplyDetailPanel、HouseRenting、RentRecord、UserManage、DictManage、PicManage、MenuManage、ChatModeration | 去「默认 Element 感」：无边框表格、统一工具栏/弹窗 | 1.5 天 |
| **B5 证据与复评** | 构建 → 重拍 8 张截图 → 压缩 → `stamp-manifest` → 台账 → `docs/60` 复评行 → `CHANGELOG` | 闭环 | 0.5 天 |
| 合计 | | | **9.5 人日** |

### 5.2 P0 / 核心页详细规格

#### 5.2.1 工作台 `view/Workbench.vue`

| 项 | 规格 |
| --- | --- |
| 现状 | 4 待办卡（44px 色块图标 + 30px 数字）+ 4 常用操作大卡（居中图标 + 标题 + 副文）+ 全宽 220px 单点平滑图；无纵向节奏控制 |
| 目标版式 | §4.5.2 线框：一行 `StatCard`×4 → 左 16 栏消息卡 + 右 8 栏快捷入口列表 |
| 具体改动 | ① 待办卡换 `StatCard`（icon 36px 圆角 10、浅色调底 `--brand-primary-soft` 等、数字 32/700、label 14/600、hint 12 muted、右上 `el-icon-arrow-right` 12 muted）；② 常用操作改右侧紧凑列表（行高 48、hover `--bg-hover`、`surface` 卡片包住）；③ 消息趋势改 `ChartCard` + 单点降级；④ 页面根 class 保留 `.workbench`；⑤ 删除本页重复的 `.group-title` / `.chart-card` 定义，改用全局 `.section-head` / `.surface` |
| 不动 | `loadTodos`、`loadTrend`、`go/goPath`、`todoCards` 的 path/query、`pageTitle` 问候逻辑 |
| 验收 | 首屏 1440×900 内：4 张待办 + 快捷入口 + 消息卡完整可见；非零点 ≤1 时无 `<canvas>`；`measure-ui --route=/workbench` 的 `.chart-card` 高度 ≤ 240；截图复评 |

#### 5.2.2 房源管理 `view/house/HouseManage.vue`

| 项 | 规格 |
| --- | --- |
| 现状 | 筛选卡（chip）+ 表格白卡；9 列；标签 `:style="tag.rgb"` 高饱和；评分列两行折行；规格截断；实心按钮 3 个（发布 / 行内审核 success / …） |
| 筛选区 | 合并为一张 `.surface` 工具条（padding 12 16）：三行 chip 改为「状态 / 户型 / 检索」同一栅格，行距 8；chip 默认：`background: var(--bg-subtle); color: var(--text-secondary); border: 1px solid var(--border-light); border-radius: var(--radius-pill); height: 28px; padding: 0 12px`；激活：`background: var(--brand-primary); color: var(--text-inverse); border-color: transparent; font-weight:600`（白字 on 品牌蓝 = 4.57:1）；搜索框宽 240；「共 10 套」用 `--text-muted` 12 右对齐；`重置` 降为 text 按钮。保留 `filter-chip` 类名/`aria-pressed`/URL 同步逻辑不动（`docs/61` 探针 `probe-todo-deeplinks.js` 依赖筛选行为） |
| 表格列（目标 9 列不变，总宽适配 1280） | `#` 44（12 muted）｜封面 72（56×40，圆角 8，`el-image` fit cover + 骨架/失败兜底保留）｜房源 min-width 210：主行 14/600（地址，`title` 全文），`新上` 改为行首 6px 品牌圆点 + 10px 品牌字（不占评分列、不做大标签）；副行 12 muted：`区 · 小区 · 房东`（`rowMeta` 现有逻辑）｜规格 136：第一行户型 13/600；第二行 12 muted 三槽 `面积 · 楼层 · 整租/合租`，**仅最后一槽允许省略**（`min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap`），必要时列宽提到 144 保证 1440 下不截断｜租金 156 右对齐：`MoneyText`（14/700）+ `/月` 12 muted；第二行 `¥28.0/㎡/月` 12 muted；`已核验` 改为：`el-icon-circle-check` 13px `--state-success-text` + 12px 文字（不用绿色 el-tag 块）｜评分 104：`RatingBadge` 两行固定（星 12 + 分 12/600 / 「3 条」11 muted），`white-space:nowrap`｜标签 168：中性 `.tag-chip`（`--state-surface-muted` 底 `#F2F5F9`、`--state-body-ink` 字 `#40505F`、7.59:1、高 22、圆角 6、11px），最多 2 个 + `+N`；若 `tag.rgb` 存在，只渲染 6px 圆点 `:style="{ background: tag.rgb }"`（该行 `color-ok` 豁免）｜状态 92：`StatusBadge type="house"` 替代 `el-tag`（统一圆点胶囊）｜操作 148：详情/审核/编辑/删除 4 个图标按钮，审核在 `state==0` 时用 `--state-success-text` 文字色而非实心 success；行内仅允许 1 个强调按钮 |
| 行高 | 保持 56–64px（`padding 8px 0`，封面 40 高）；首屏 ≥10 行 |
| 发布/编辑弹窗 | 保留 01–04 分节与全部字段；节号方片、标题 16/600、说明 12 muted；`label-position="top"` 保留；底部提示 + 取消/保存（保存为唯一实心）；宽度 880 不变；「图片区」封面角标改品牌蓝底白字 11px |
| 地图弹窗 | 仅换 token（圆角/按钮/提示条），不动逻辑 |
| 验收 | `measure-ui --assert` 行高 ≤72、首屏 ≥10 行、首屏实心按钮 ≤1；`RatingBadge` 单行不折行（截图）；标签视觉仅中性胶囊（截图）；`check-web-colors.sh` 绿；`probe-todo-deeplinks.js` 仍全过 |

#### 5.2.3 数据洞察 `view/ShowData.vue`
见 §4.5.1。另：
- KPI 卡换 `StatCard`（高 112，label 12 muted、value `--font-kpi`/700、foot 12 muted；`平均服务评分` 空值显示「暂无评价」而非 `—`——对应 `docs/60` R3）。
- AI 洞察卡：标题行（18/600 + 右侧 `AI 建议 · 不自动执行` 弱色标签），空态文案保留；「生成洞察」为该卡唯一实心按钮；洞察/建议两栏加序号圆点（品牌浅底）。
- 移除本页 scoped 的 `.page-head/.group-title/.chart-card/.kpi-card` 重复定义，改引全局类；保留 `ShowData.vue:860-872` 的非 scoped 兜底直到 B1 验收通过（B1 完成后删除）。
- 图表渲染统一走 `renderChart()`；`getDataCount/loadDashboard/loadFunnel/loadAreas/loadTrend` 的数据与顺序不动；仅 `renderTrend` 改为单图。

#### 5.2.4 登录页 `view/Login.vue`
- 左栏：`linear-gradient(150deg, var(--brand-deep) 0%, var(--brand-primary) 100%)` 保留；加一层纯 CSS 的右上角径向高光 `radial-gradient(circle at 85% 12%, var(--overlay-glow), transparent 46%)`；3D 图圆角 `--radius-section`(16) + `--shadow-floating` + 细描边 `1px solid var(--overlay-stroke)`；四条功能点改 2×2 玻璃卡片（`background: var(--overlay-glass)`、`border: 1px solid var(--overlay-stroke)`、图标 16、文字 14 `#FFFFFF`）；底部版本/端名 12px。**所有 rgba 都走 §3.2 新增的 3 个 overlay token，不在 Login.vue 里写死。**
- 右栏：`form-box` 宽 440、`padding: 40px 36px`、`--radius-section`(16)、`--shadow-floating`；页签居中（保留）；标题 24/600 居中；输入框高 44；登录按钮 48 高 `--font-h2`；「记住登录状态（7 天）」保留。
- 不动：所有登录/注册/改密/记住账号逻辑（`handleLogin`、`forceChangePassword`、`restoreRememberedLogin`）。
- 验收：1440×900 左栏无 150px 以上空洞；失败降级（图 404 隐藏 figure）保留；`admin-login.png` 重拍。

#### 5.2.5 账单管理 `view/v2/BillManage.vue`
- 页头：统一 `PageHeader`；主行动只留「生成账单」（现有）；「刷新」「手动月结」plain/默认。
- **待确认队列**（`:27-82`）：从「el-card 套 el-card」改为一张强调面板 `.surface` + 左侧 3px `--color-warning` 竖条（或浅暖底 `--state-warning-bg` 的 12% 面积区）：头部「待确认队列 + N 笔待核销」；表头与行改用 `.surface--inset` 交替、列宽与下方表格列对齐；金额 `MoneyText`；凭证 36×36 圆角 6；行操作「核验并确认已缴」为 `plain primary`（不每行实心）；行间 8px；空态/骨架保留 `ListState`。
- 查询条（`:85-95`）：并入工具条样式（label 12 muted、控件高 32、间距 12），「查询」保持 `plain`。
- 主表（`:104-132`）：去 `border`；列：账期 100 ｜ 房源 min ｜ 应收 120 右 ｜ 已收 120 右 ｜ 状态 110（`StatusBadge type="bill"`）｜ 应缴日 110 ｜ 操作 260；操作列按状态展示：`明细`（text）`追加明细`（text）`标记已缴`（plain）`确认到账`（plain primary）`催缴话术`（text + 魔法棒图标）。
- 6 个弹窗统一 §3.4.6 规格；`账单明细` 从 `<p><b>` 拼接改为 `.kv-grid` 两列描述（新增全局类）。
- 验收：`measure-ui --route=/billManage` 首屏实心按钮 ≤1；`queue-row` 与表格列视觉对齐（截图）；截图 `admin-bill-queue.png` 重拍。

### 5.3 P1 页面改造清单

| 页面 | 改什么（按优先级） | 关键文件/行 | 验收 |
| --- | --- | --- | --- |
| 租约管理 | 页头统一；`filter-bar` 换工具条类；表格去 border、状态用 `StatusBadge type="lease"`、金额 `MoneyText`；2 个 dialog 换皮；去掉页内重写的 `.page-head` | `LeaseManage.vue:3-15`、表格列、样式段 | 首屏 ≥10 行保持；无 scoped `.page-head` |
| 报修工单 | 状态 tabs 改「分段胶囊 + 数量」（保持 `statusTab` 值不变）；`list-card` 换 `.surface`；抽屉/弹窗换皮；流程提示条（待接单→已验收）改步骤条样式 | `RepairManage.vue` 页头、`el-tabs.status-tabs`、`el-card.list-card` | 状态切换筛选行为不变；截图 |
| 押金与支付 | 5 格 `kpi-grid` 改 `StatCard`×5（`span` 等分，数字 `--font-kpi` 但长金额自动降为 `--font-h2`）；3 个 tab 内容统一 `.surface` + 工具条；去掉样式段里的内联 `style=` | `FundManage.vue` `kpi-grid`、`toolbar`、3 tabs | 内联 style ≤2；金额不折行 |
| 评分管理 | 4 指标卡 → `StatCard`；雷达走主题；8 项核验 checkbox 边框卡片化（选中品牌浅底）；评价表去 border；tabs 分段 | `RatingManage.vue:26-31`、`:77`、`:107-109`、`:144-150` | `canvas` 存在且有尺寸；截图 |
| AI 推荐 | 搜索卡改「搜索 hero」：输入高 44 + 主按钮；意图 chips 改中性胶囊（品牌圆点）；结果卡统一 `.surface` + hover；匹配度进度条换主题色并右对齐百分比；AI 角标弱化 | `AiRecommend.vue:10-46`、`:81-112` | 双列 1440 下等高；`TypewriterText` 流式不变 |
| 房源热度榜 | 领奖台 3 卡统一金/银/铜（`--rank-*`）弱化为顶部 3px 色条 + 奖牌数字，不整卡染色；卡片 radius 12；表格去 border；「热度」进度条用 `--brand-primary` | `HotRank.vue:21-85` | 金/银/铜可辨但不刺眼（截图）；`rank` token 继续用 |
| 我的收藏 | 卡片网格：封面 16:10、价格浮层用 `--overlay-veil`、圆角 12、标题 14/600 两行截断；meta 用中性胶囊；卡片操作改 hover 显现（键盘 focus 时也显示）；分页样式统一 | `Collection.vue:20-58`、样式段 | hover/focus 均可操作；截图 |
| 消息中心 | 卡片化 KPI；类型分布改堆叠条；趋势走降级 + 主题；列表项改三列节奏（未读点/标题+正文/时间），已读降透明度不降对比到 4.5 以下 | `MessageCenter.vue:10-107` | 取消 scoped 重复的 4 类定义；`keep-content` 保留 |
| AI 配置中心 | 各 `panel` 统一 `.surface` + `.section-head`；用量图改横条主题；Token 表去 border；表单标签/输入间距统一；控制参数区保留原校验逻辑（`docs/60` N6 修复不得回退） | `AiSettings.vue:365-378` 等 | `probe-ai-controls.js` 8/8；无 scoped `.page-head` |
| 聊天纠纷审核 | 卡片列表换 `.surface` + 状态 `StatusBadge`；分页统一 | `ChatModeration.vue` | 截图 |

### 5.4 长尾管理页统一处理（B4，模式化改动）

| 页面 | 统一动作 | 验收 |
| --- | --- | --- |
| 看房申请 / 租房申请 | 页头换 `PageHeader`；表格去 border；申请详情面板用统一时间线/键值对字号；dialog 换皮；内联 style 清理到 ≤2 | 列表首屏行数不降；截图 |
| 申请详情面板 `ApplyDetailPanel.vue`（13.5KB 样式） | 不重写结构；只做三件事：字号走 token、颜色走 token、卡片表面走 `.surface/.surface--inset`；按钮圆角随 token | `check-web-colors.sh` 绿；与列表页边距一致 |
| 在租列表 / 租金记录 | 表头浅底、去 border、状态 `StatusBadge`、金额 `MoneyText`、`page-head` 统一 | 截图 |
| 用户管理 / 字典管理 / 图片管理 / 菜单管理 | 工具条统一（搜索 + 主行动 plain 化）；表格去 border、表头浅底；dialog 换皮；图片管理网格圆角 12 | 每页首屏实心按钮 ≤1；截图 |

---

## 6. 实施计划（MiniMax M4 执行手册）

### 6.1 路线与依赖

```mermaid
flowchart LR
  B0["B0 设计基座<br/>tokens v2 · 壳层 · 公共组件"] --> B1["B1 核心四页<br/>Workbench · HouseManage<br/>ShowData · Login(+账单)"]
  B1 --> B2["B2 财务/工单<br/>Bill 收尾 · Lease · Repair · Fund"]
  B1 --> B3["B3 评价/AI/内容<br/>Rating · AiRecommend · HotRank<br/>Collection · Message · AiSettings"]
  B2 --> B4["B4 长尾<br/>申请 · 资产 · 系统管理"]
  B3 --> B4
  B4 --> B5["B5 证据<br/>build → 重拍 → 台账 → 复评"]
  B5 --> DONE["docs/60 复评行 + CHANGELOG"]
```

关键路径：**B0 → B1 → B5**。B2/B3 可在 B1 验收后并行；B4 只依赖 B0（可提前做，但排在后面避免与 B2/B3 抢文件）。

**原则**：每个批次独立可回滚（一次提交或一个 PR），批内按页面原子提交；**每批必须先跑门禁再提交**；回退任一页面不得影响其他页面（公共层只在 B0 动一次）。

### 6.2 批次任务卡

#### B0 · 设计基座（唯一允许改公共层的批次）

- **改动文件**：`design/tokens.json`（v1.5.0 → v2.0.0）、`scripts/build-tokens.js`（仅改 `buildOverridesCss` 的菜单/表格/卡片/标签/弹窗段）、`scripts/check-contrast.py`（`CASES` 追加 16 组：sidebar 4 + cat 6 + seq 5 + 中性标签 1）、`hrent-web/src/styles/ui.css`（新增）、`hrent-web/src/main.js`（引入 ui.css）、`hrent-web/src/utils/chartTheme.js`（新增）、`hrent-web/src/utils/chart.js`（新增）、`hrent-web/src/components/common/{PageHeader,StatCard,ChartCard,Header,MyMenu}.vue`、`hrent-web/src/view/Init.vue`、`hrent-web/src/components/ListState.vue`（换皮）、`hrent-web/src/components/RatingBadge.vue`。
- **完成定义（DoD）**：
  1. `cd hrent-web && npm run tokens` 生成两份 css 无报错；`tokens.css` 含 `--sidebar-*`（8 个）、`--chart-cat1..6`、`--chart-seq1..5`、`--chart-grid/axis`、`--state-tag-bg/tag-text`、`--radius-section`、`--shadow-sidebar`。
  2. `npm run build` 成功，`dist` 无新增 chunk 体积异常（与改前对比 ±5% 以内，因未新增 echarts 模块）。
  3. 登录 → 工作台 → 房源 → 账单 四页人工过一遍：侧栏深色、菜单展开/折叠/弹出子菜单文字可读、顶栏无换行错位、适老切换仍生效。
  4. 门禁：`node scripts/check-icons.js --scan`=0、`python scripts/check-contrast.py --strict`=0（含新 CASES）、`bash scripts/check-web-colors.sh`=0（Git Bash）、`python scripts/pre-commit-check.py` 无新违规。
- **回滚**：`git revert` 本批提交；`tokens.json` 版本号回 1.5.0 重跑 `npm run tokens`。

#### B1 · 核心四页（+ 账单）
- 文件：`view/Workbench.vue`、`view/house/HouseManage.vue`、`view/ShowData.vue`、`view/Login.vue`、`view/v2/BillManage.vue`（+ 必要时 `components/HouseDetailDrawer.vue` 适配主题）。
- DoD：§5.2.1–5.2.5 各页验收全过；`measure-ui.js --assert`（启动 8888 + 无头 Chrome）输出 `[OK] 红线全部达标`；`ShowData` 页面首屏 canvas 数 = 目标图数（趋势 1 + 结构 3；首屏 ≥1）；工作台单点场景无 canvas；`probe-todo-deeplinks.js` 全过。
- 回滚：按页面 revert；`ShowData.vue:860-872` 兜底在验收前不得删。

#### B2 · 财务/工单
- 文件：`view/v2/{BillManage(收尾),LeaseManage,RepairManage,FundManage}.vue`。
- DoD：每页首屏实心按钮 ≤1；表格无 `border` 属性（grep）；内联 `style=` 数：FundManage ≤2、LeaseManage ≤2、RepairManage ≤2；截图人工核对列对齐/金额右对齐/状态胶囊。
- 回滚：按页面 revert。

#### B3 · 评价 / AI / 内容
- 文件：`view/v2/{RatingManage,AiRecommend,HotRank,AiSettings}.vue`、`view/{Collection,MessageCenter}.vue`、`components/HouseDetailDrawer.vue`。
- DoD：`echo "grep 检查"`：`grep -rn "echarts.init(" src` 只命中 `utils/chart.js`；`grep -rn "smooth: *true" src` = 0；`grep -rn "\.page-head\s*{" src/view` = 0；`probe-ai-controls.js` 8/8；MessageCenter 单点降级分支有实现。
- 回滚：按页面 revert。

#### B4 · 长尾
- 文件：§5.4 全部页面（按页面逐个提交）。
- DoD：`grep -rn "\.page-head\s*{" src/view` = 0；内联 style 仅剩功能性（如 `:style` 动态绑定不计）；`check-web-colors.sh`=0；每页与 B0 壳层一致（截图抽检 6 页）。
- 回滚：按页面 revert。

#### B5 · 证据与复评
1. `cd hrent-web && npm run build`（生成 dist）。
2. 启动后端 + 静态站点（`scripts/start` 或 README §5 三步启动；8888 健康检查 200、9090 health UP）。
3. `node scripts/capture-readme-screenshots.js` 重拍 8 张 → 压缩（沿用现有 ffmpeg 流程）→ `python scripts/stamp-manifest.py` → `python scripts/check-ledger.py` → `python scripts/check-readme-images.py --strict`。
4. 四门禁 + `measure-ui.js --assert` 全绿后，在 `docs/60` 新增「12-31 美学升级复评版」表：每维度写「分数变化 + 哪个锚点变绿 + 证据」；`docs/CHANGELOG.md` 追加条目；README §3.2 设计基线同步 token v2.0.0 描述（侧栏深墨蓝、圆角 12、字号阶梯）。

### 6.3 MiniMax M4 提示词模板（可直接复制）

**通用前置（每个会话第一条消息都带）**：

```text
你是本仓库（房屋租赁管理系统 HouseRent，Vue 2.5 + Element UI 2.15 + webpack 3，无 TypeScript）的前端实现工程师。
本次只做「管理端 hrent-web 的视觉与版面升级」，技术方案见 docs/65 对应章节。

硬约束（违反任何一条即视为失败）：
1. 不许改后端接口、路由、权限、请求参数、业务分支、数据结构；不许改 index.html/CSP 相关；不许新增 npm 依赖；不许引入外链字体/图标库/CDN。
2. 颜色/字号/圆角/阴影只能引用 design/tokens.json 生成的 CSS 变量（var(--xxx)）；业务 .vue 内不得新写 hex / rgb() / rgba() / hsl()；确需豁免仅限第三方入参并在行尾加 color-ok 注释。禁止手改 styles/tokens.css 与 styles/element-overrides.css。
3. 图标只能用 Element UI 2.15.6 存在的 el-icon-* 类名（改完必须通过 node scripts/check-icons.js --scan）。
4. ECharts 只能走 src/utils/chart.js 的 renderChart()/initChart()；只能用已注册的 line/bar/radar/funnel；禁止 smooth:true；禁止在 option 里写 title；禁止直接 import echarts。
5. 不许出现「同一数据两张图」；单点/全零时间序列必须走数字卡 + 点阵降级，不得画平滑曲线。
6. 保持既有功能细节：键盘可达（role/tabindex/Enter/Space）、aria-*、加载/失败/空三态、URL 筛选同步、适老模式 html[data-a11y=large]、prefers-reduced-motion。
7. 不改与任务无关的代码；不重排 import；不删除既有注释（可在其上追加）。
8. 输出：先给「改动清单 + 风险点」，再给完整文件内容或精确 diff；最后列出你执行过的自检命令与结果（不要声称没跑过的命令已通过）。

项目事实：
- 布局壳 src/view/Init.vue；全局样式 src/App.vue；设计变量 src/styles/tokens.css（生成）；仪表覆盖 src/styles/element-overrides.css（生成）；共享类 src/styles/ui.css（手写）。
- 公共组件：components/common/{PageHeader,StatCard,ChartCard,Header,MyMenu,MoneyText,StatusBadge}.vue、components/{ListState,RatingBadge,HouseDetailDrawer}.vue。
- 门禁命令（仓库根目录）：node scripts/check-icons.js --scan；python scripts/check-contrast.py --strict；node scripts/measure-ui.js --assert（需 8888 服务）；bash scripts/check-web-colors.sh（Git Bash）。
```

**B0 任务提示（第二条消息）**：

```text
任务：执行 docs/65 §3 与 §6.2 的 B0「设计基座」。
请严格按 docs/65 §3.2、§3.3、§3.4、§3.5 修改以下文件（只列文件与要点，细节以 docs/65 为准）：
1) design/tokens.json：meta.version→2.0.0、meta.updatedAt→2026-12-31、补 _note；新增 color.sidebar（8 键）、color.chart（cat1-6/seq1-5/grid/axis）、color.overlay（glow/glass/stroke，仅登录页用）；**不新增 state.tag*，中性标签复用现有 state.surfaceMuted 与 state.bodyInk**；调整 font.sizePx（h1 24、display 26、kpi 32）与 largeSizePx（h1 26、display 28、kpi 34）；radius（card 12、btn 8、tag 6、新增 section 16）；shadow.card 改双层、新增 shadow.sidebar。
2) scripts/build-tokens.js：只改 buildOverridesCss 的「菜单/表格/卡片/标签/弹窗」段，使其使用 --sidebar-*/--radius-*/--shadow-* 变量；不要改 buildTokensCss 的逻辑。
3) scripts/check-contrast.py：CASES 追加 16 组——sidebar 4（text/bg、textMuted/bg、textActive/activeBg、text/hover）、chart cat1-6（3.0 非文本）、chart seq1-5（3.0 非文本）、中性标签（bodyInk on surfaceMuted，4.5）。
4) 新增 hrent-web/src/styles/ui.css（只允许 var()）：.surface/.surface--inset/.surface--hover、.section-head、.filter-toolbar、.filter-chip(.is-active)、.tag-chip、.chart-fill、.cell-main/.cell-sub、.kv-grid；并在 main.js 的 element-overrides.css 之后引入。
5) 新增 hrent-web/src/utils/chartTheme.js 与 chart.js（按 docs/65 §3.5 与附录 B；initChart 负责注入主题，renderChart 负责宽高重试/dispose/setOption/resize）。
6) 新增 components/common/StatCard.vue、ChartCard.vue；改造 PageHeader.vue、Header.vue（float→flex）、MyMenu.vue（去颜色 props）、Init.vue（el-main padding 24、page-fade 过渡）、ListState.vue、RatingBadge.vue（两行固定不折行）。
输出要求：按「文件 → 改动摘要 → 完整内容」逐个给出；最后给出 npm run tokens 的预期输出与自查清单。
```

**单页任务模板（B1–B4 每页复制一次）**：

```text
任务：按 docs/65 §5.2.X（或 §5.3/§5.4 对应行）重构 hrent-web/src/view/【页面文件】。
只允许修改：该页面 .vue（+ 该页专用的子组件/抽屉，如 docs/65 指明）。
步骤：
1) 先读：docs/65 对应小节、该 .vue 全文、src/styles/ui.css、src/components/common/{PageHeader,StatCard,ChartCard}.vue、src/utils/{chart.js,chartTheme.js}、design/tokens.json（当权限/接口/business 逻辑与视觉无关时一律不动）。
2) 先输出一份「保留清单」（你不改的逻辑：方法名、接口调用、query 参数、键盘/aria、三态）与「改动清单」，等我确认「开始」后再给代码（如直接要求输出代码，则先给清单再给完整文件）。
3) 完成后逐条对 docs/65 该页的验收项自检，并给出你实际运行的命令（check-icons / check-contrast / check-web-colors）结果；measure-ui 若无法运行请明确说明「未运行」而不是编造通过。
禁止：改业务逻辑；改路由；改接口；新增依赖；新增 ECharts 模块；写死颜色；删除既有注释/兜底。
```

**上下文投喂清单（每批只给这些，控制 token）**：

| 批次 | 必读文件 |
| --- | --- |
| B0 | `design/tokens.json`、`scripts/build-tokens.js`、`scripts/check-contrast.py`、`src/App.vue`、`src/main.js`、`src/view/Init.vue`、`components/common/{Header,MyMenu,PageHeader}.vue`、`styles/{tokens.css,element-overrides.css,motion.css}`、`components/{ListState,RatingBadge}.vue` |
| 每页 | 该页 `.vue` 全文 + `src/styles/ui.css` + `PageHeader.vue` + `StatCard.vue` + `ChartCard.vue` + 该页用到的子组件（如 `HouseDetailDrawer`、`AiSuggestionPanel`） |
| 图表页 | 另加 `src/utils/{echarts.js,chart.js,chartTheme.js}`、`src/utils/stats.js`（ShowData/MessageCenter） |

### 6.4 风险与回滚

| # | 风险 | 触发点 | 缓解 / 检查 |
| --- | --- | --- | --- |
| R1 | 深色侧栏被 Element 内联样式压住，或折叠态弹出子菜单仍是白底 | `MyMenu.vue:7-9` 三个颜色 props；`.el-menu--popup` | 去掉 props 由 `element-overrides` 接管 + `!important` 兜底；B0 DoD 里强制实测「展开 / 折叠 / 折叠后 hover 弹出」三种状态 |
| R2 | token 一改全站同时变，出现没预料到的对比度或换行 | `radius.card 8→12`、`h1 22→24`、`kpi 30→32`、`shadow.card` | B0 先跑 `check-contrast` 新 CASES；B0 完成后抽 6 页截图核对；`line-height:36px` 等硬编码行高同步改为无单位 |
| R3 | 房源行高被徽章/标签撑破 → `measure-ui --assert` 失败 | 标签 22px 高、评分两行 | 行内所有块高度 ≤ 40px；B1 必跑 `measure-ui --assert` |
| R4 | 图表 slot 高度塌成 0（历史 `FIX-trend-blank` 同因） | Vue 2 scoped slot 丢 scopeId | 统一全局 `.chart-fill{height:100%}` + `ChartCard` 行内高度；保留 `ShowData.vue:860-872` 直到验收 |
| R5 | 截图台账失配（图旧于构建 / 体积超限） | B5 忘记重拍或压缩 | 按 B5 固定顺序执行；`check-ledger.py`、`check-readme-images.py --strict` 为硬门 |
| R6 | 工作量失控（单页越改越多） | 页面内顺手改业务/加功能 | 每页只做 §5 清单里的条目；发现清单外问题记入 `docs/19_待定事项清单.md`，不在本批次修 |
| R7 | 颜色门禁/图标门禁被绕过心态 | 有人往行尾加 `color-ok` 或换不存在的图标 | 评审 diff 时 `color-ok` 新增必须说明理由；`check-icons --scan` 必须 0 |
| R8 | 适老模式被新字号打断（large 不再大于标准） | 只改 `sizePx` 忘改 `largeSizePx` | B0 用脚本对比两套值：每个 key 的 large ≥ base + 2px |
| R9 | 折叠侧栏下页面宽度变化导致表格挤压 | 1024 断点折叠 64px | B2–B4 抽检 1024 宽度截图 |

---

## 7. 验收门与评分

### 7.1 现有门禁（每批提交前必须全绿）

| 命令（仓库根目录） | 通过标准 | 何时触发 |
| --- | --- | --- |
| `node scripts/check-icons.js --scan` | 退出码 0（无不在 282 白名单内的 `el-icon-*`） | pre-commit 自动 |
| `python scripts/check-contrast.py --strict` | 退出码 0（10 + 16 = 26 组全达标） | pre-commit 自动 |
| `bash scripts/check-web-colors.sh`（Git Bash） | 退出码 0（业务代码零硬编码色值；仅 `color-ok` 豁免行） | 手动 / CI |
| `node scripts/measure-ui.js --assert` | `[OK] 红线全部达标`（房源行高 ≤72px、首屏 ≥10 行） | 需 8888 服务；`HRENT_GATE_MEASURE=1` 时 pre-commit 自动 |
| `python scripts/pre-commit-check.py` | 无地址硬编码 + 联动门禁全过 | 提交时 |
| `cd hrent-web && npm run build` | 构建成功，无新增 chunk 告警 | 每批 |
| `python scripts/check-ledger.py` / `check-readme-images.py --strict` | 台账一致 / 图片红线通过 | 改 README 或截图时（B5） |

### 7.2 新增 / 收紧的断言（B0 写入）

| 位置 | 断言 | 说明 |
| --- | --- | --- |
| `check-contrast.py` CASES | +16 组：sidebar 4 组（≥4.5）、chart `cat1–6` 6 组 + `seq1–5` 5 组（≥3.0 非文本）、中性标签 `bodyInk on surfaceMuted` 1 组（≥4.5）；合计 26 组 | 值与 §3.2 表一致 |
| `measure-ui.js --assert` | 每页首屏 `.el-button--primary:not(.is-plain), .el-button--danger:not(.is-plain)` 的 `inViewport ≤ 1`（对 `/workbench`、`/houseManage`、`/billManage`、`/showData` 生效） | 现状房源 3，需要收敛到 1（只留「发布房源」） |
| `measure-ui.js` SPECS | `/showData` 图表容器数 = 6（趋势 1 + 结构 3 + 小区 1 + 漏斗 1），不存在 `#trendLine`，首屏可见 canvas 1–2 个；`/workbench` `.chart-card` 高度 ≤240 | 防止回归成 7 图/大图 |
| 新增 `scripts/check-chart-style.js`（建议，可选） | 扫描 `hrent-web/src`：`echarts.init(` 只允许在 `utils/chart.js`；`smooth:\s*true` 命中即红；`title:\s*\{` 出现在 render* option 里给出警告 | 轻量静态检查，零依赖 |
| `check-web-colors.sh` | 保持；新增 `color-ok` 行需在 PR 描述说明 | — |

### 7.3 视觉验收评分表（10 分制，复评时逐项打分并留证据）

| 维度 | 权重 | 5 分（8.5–9 档）标准 | 现状（7.5） |
| --- | --- | --- | --- |
| 品牌一致性 | 1.5 | 登录→壳层→内容主色/圆角/字体完全一致；登录页与工作台过渡像同一产品 | 主色统一，壳层无记忆点 |
| 层级与留白 | 1.5 | 三级表面清晰；页头/分组/卡片节奏一致；首屏有唯一焦点 | 卡片同权重、页面无焦点 |
| 色彩克制 | 1.0 | 一屏高饱和色块 ≤2；业务标签全中性；语义色只表状态 | 标签三色并排 |
| 图表专业度 | 1.5 | 12/12 走主题；无重复图/平滑误导/单点图；标题在卡头；数值直标 | 0/12 主题，1 组重复图，2 处平滑 |
| 组件一致性 | 1.0 | 页头/卡片/工具条/弹窗/表格全走公共层；0 处页面私有重复定义 | 8 页重写 page-head |
| 状态完整度 | 1.0 | loading/empty/error/single/disabled 均有设计且统一 | 单点/空值处理不一致 |
| 可访问性 | 1.0 | 所有新色对过 AA；适老模式可用；键盘/focus 可见 | 已达标，需保持 |
| 信息密度 | 1.5 | 首屏 ≥10 行、行高 ≤72、每页实心按钮 ≤1、首屏有决策信息 | 达标但脆弱 |

目标总分 ≥ 8.5；复评记录写入 `docs/60`（沿用「不静默改分、每个 0.5 分绑定可复跑锚点」的规矩）。

### 7.4 截图复拍流程（B5 + 任意 UI 批次后）

```text
1. cd hrent-web && npm run build
2. 启动后端 8888（健康检查 200）+ 9090 actuator UP；按 README 5.2 起静态站点
3. node scripts/capture-readme-screenshots.js        # 重拍 8 张 admin-*.png
4. 按现有流程压缩（PNG 无损，单张 ≤300KB，合计 ≤2048KB）
5. python scripts/stamp-manifest.py                 # 补 final_sha256
6. python scripts/check-ledger.py                   # README 台账 vs 文件系统
7. python scripts/check-readme-images.py --strict   # 路径/魔数/尺寸/体积 四条
8. README §3.2 设计基线同步为 v2.0.0 描述
```

---

## 8. 待确认事项（请先拍板，再交给 MiniMax M4）

| # | 决策 | 选项 | 建议 |
| --- | --- | --- | --- |
| Q1 | 侧栏是否改深墨蓝 | **A. 深墨蓝侧栏（本文方案）** / B. 保持白底侧栏，只精修圆角与间距 | **A**：记忆点与层级收益最大，且与登录页 `brand.deep` 同色系；改造成本集中在 `MyMenu` + `element-overrides` 菜单段 |
| Q2 | 是否接受字号整体抬一档（h1 22→24、display 24→26、kpi 30→32） | A. 接受（按本文） / B. 保持原字号只调颜色与形态 | **A**：当前「模板感」一半来自标题不够立；已核算适老档同步 +2 |
| Q3 | 是否允许新增 `src/styles/ui.css` 与 2 个公共组件（StatCard / ChartCard） | A. 允许 / B. 只用现有文件改 | **A**：不新增依赖、不改构建链；否则 D2/D3 只能继续复制粘贴 |
| Q4 | 登录页左栏是否允许加纯 CSS 光晕/玻璃卡片（需新增 3 个 overlay token：glow / glass / stroke） | A. 允许（更品牌化） / B. 保持纯渐变 + 渲染图 | **A**（成本约 0.2 天，视觉提升明显），3 个 rgba 写进 tokens 的 `color.overlay` |
| Q5 | 是否把新增断言（§7.2）接进 `measure-ui --assert` 与 pre-commit/CI | A. 接入（推荐，防回退） / B. 只做视觉验收不接门禁 | **A**：沿用 `docs/61`「断言进钩子」的做法，回退会被自动拦住 |

> **12-31 执行确认**：用户授权「Q1–Q5 自行决定」，已按 **A / A / A / A / A** 全部落地：Q1 深墨蓝侧栏（`--sidebar-*`）；Q2 字号抬档（h1 24 / display 26 / kpi 32，适老 26/28/34）；Q3 新增 `src/styles/ui.css`、`StatCard.vue`、`ChartCard.vue`；Q4 登录页光晕 + 玻璃卡（`color.overlay` 3 个 token）；Q5 新断言已写入 `measure-ui.js --assert`（共 13 条），`check-chart-style.js` 已进 `scripts/pre-commit-check.py` 的 `GATES`。

---

## 9. 实施决策与偏差记录（12-31 收口）

计划与落地不完全一致的地方逐条记录，**保留哪些偏差、为什么**：

| # | 项 | 计划 | 实际 | 决策与依据 |
| --- | --- | --- | --- | --- |
| 1 | 侧栏菜单行高 | §3.4.2 前文「激活胶囊 32px 行高」 | **40px**（胶囊 margin `2px 16px`，`@media(pointer:coarse),(max-width:1024px)` 下 `height:auto; min-height:--touch-min`） | 保留 40px。同节后文写「覆盖层统一 40px 行高」，且 32px 不满足适老触控热区（48 / 52）；`build-tokens.js` 菜单段已固化，改回需同时改触控规则，收益为负 |
| 2 | 房源评分列宽 | §5.2.2 `104px` | **112px** | 保留 112px。104px 扣左右各 10px 单元格内边距只剩 84px，而「星 12px ×4 + 评分 14px」首行约 87–89px，适老档 caption 14px 更宽，会重新折行（违背「两行固定、不折行」验收）；同批把房源列由 180 → 210、标签 170 → 160、操作 168 → 148，10 行标题全部完整显示且行高仍 54px、首屏仍 10 行 |
| 3 | 弹窗内边距 | §3.4.6 内容区 `8px 24px 20px` | **已按计划落码**（`build-tokens.js` 生成 `.el-dialog__header { padding: 20 24 12 }` / `.el-dialog__body { padding: 8 24 20; color: --text-primary; font-size: --font-sm }` / `.el-dialog__footer { padding: 12 24 20 }` → `npm run tokens` 重生成 `element-overrides.css`） | 首轮漏做，本轮补齐；未逐弹窗人工巡检，只做过编译、对比度、目视页面与探针回归 |
| 4 | `ApplyDetailPanel.vue`（13.5 KB 样式） | 卡片走 `.surface` / `.surface--inset`、按钮圆角随 token、与列表页同边距 | **本轮补齐**：6 处 `.card` 加挂 `.surface`（本地 `.card` 表面规则删除）、`.info-icon` / `.action-note` 加挂 `.surface--inset`；按钮圆角 `--radius-card` → `--radius-btn`；本地 `.section-head` 更名 `.detail-section-head` 避免与 `ui.css` 全局分组标题同名；页面 `width:1200px; margin:0 auto; padding:4px 18px 40px` → `width:100%; padding:0 0 --space-6`；`.detail-grid` 左列 `760px` → `minmax(0,1fr)`，窄屏 340px 侧栏 | 保留「顶栏面包屑 + 双列 + 底部时间线」信息结构，未改交互；仅做表面与圆角 token 化 |
| 5 | 工作台布局与消息卡高度 | §4.5.2 左 span16 图表 + 右 span8 快捷入口纵向列表（行高 48）；线框示意画布 180px；§5.2.1 验收 `.chart-card` ≤240px | **按 §4.5.2 改版**：4 张待办 `StatCard` 保留；下半区 `el-row.wb-split`（`xs/sm=24`, `md/lg=16+8`），左 `ChartCard :height="150"` + 局部 `min-height:0`（全局 `.chart-fill` 180px 兜底在此解除）+ 卡头/底部内边距各紧一档，右 `.quick-panel`（4 行 × 48px，行间 1px 分隔，hover 提亮 + 箭头位移）；实测 `.chart-card` = **237px**，快捷入口 4 行 | 服从「≤240」验收：180px 画布 + 66px 卡头 + 16px 底距 + 2px 边框 = 264px 会超线，画布取 150px 后 237px；150px 内降级态（数字 + 点阵 + 提示）仍完整可读（截图 `admin-workbench.png` 可证） |
| 6 | 登录页功能点 | §5.2.4 四条功能点 2×2 玻璃卡片 | **1×4 单张玻璃卡**（圆角、`--overlay-glass` 底、`--overlay-stroke` 描边） | 2×2 在 1440×900 左栏会挤压 3D 沙盘图的展示高度；单卡四行在实拍中与品牌标题 / 沙盘图形成稳定的纵向节奏，未改文案与数据 |
| 7 | 登录页截图压缩 | 通用 `ffmpeg -pred sub` | 登录页改 `palettegen/paletteuse`（256 色 + sierra2_4a），404 → **158.5 KB** | `-pred sub` 无损重编码后仍 334 KB，超「单张 ≤300 KB」红线；调色板重编码为 PNG 索引色（非 JPEG），目视无可见损失 |
| 8 | 数据洞察「图表容器数 = 6」 | §7.2 断言 `.chart-card` 数 = 6 | `ChartCard` 新增 `table` prop（根节点多 `.chart-card--table`），「小区明细」「各阶段转化率」两张表卡置 `table`；断言选择器 `.chart-card:not(.chart-card--table)` = 6，canvas = 6 | 6 张真图表卡 + 2 张表卡共用 `ChartCard` 壳（HTML 卡头 + 三态 + 高度 auto）；不改组件结构、不复制卡头样式，用类名区分语义后断言即精确 |
| 9 | 首屏可见 canvas 的口径 | §7.2「首屏可见 canvas 1–2 个」 | `measure-ui` 新增 `visible`（与 900px 视口有交叠，即 `top<900 && bottom>0`）；`inViewport` 仍保留「完整落入 900px」用于行数与按钮 | 趋势画布 284px 高、top 647 → bottom 931，完整落入为 0，但首屏明明显露出图表主体；按「有交叠」计实测 1 个，与「首屏 ≥1（DoD）」一致；同时给 `inViewport` 补 `width>0 && height>0 && left∈[0,1440)`，把弹窗内隐藏按钮（尺寸 0）从首屏计数中剔除（房源 3 → 1、账单 6 → 1） |
| 10 | README 图注旧事实 | 按新截图重写 | 8 条图注全部重写：`更新时间 17:07:57`、工作台降级 0 条 + 点阵、趋势单图、空置率 83.3% / 评分 4.0、房源列宽与 210 / 评分 112、租约 StatusBadge、账单 28 笔待核销与首屏 1 个实心按钮、AI 未配置显示默认 256（旧「max_tokens 夹成 1」缺陷已修） | 旧图注里的「仍占首屏约 28%…平滑曲线」「已知缺陷 maxTokens 0→1」「行高 55 / 65px」等均已不成立，不改就是文档说谎 |

**复跑顺序（任意后续 UI 批次照此执行）**

```powershell
cd hrent-web; $env:HRENT_WEB_PUBLIC_PATH="/hrent/web/"; npm run build; cd ..
node scripts/check-chart-style.js
python scripts/check-contrast.py --strict
node scripts/check-icons.js --scan
node --experimental-websocket scripts/probe-ai-controls.js
node --experimental-websocket scripts/probe-todo-deeplinks.js
node --experimental-websocket scripts/measure-ui.js --assert
node scripts/capture-readme-screenshots.js      # 退出码 2 = 有 WARN（本批仅登录页 >300KB，压缩后消除）
# ffmpeg 压缩 8 张（登录页 palettegen/paletteuse，其余 -pred sub）后：
python scripts/stamp-manifest.py
python scripts/check-ledger.py
python scripts/check-readme-images.py --strict
```

---

## 附录 A · `design/tokens.json` v2.0.0 追加/修改片段（草案）

```json
{
  "meta": { "version": "2.0.0", "updatedAt": "2026-12-31" },
  "color": {
    "sidebar": {
      "_note": "深墨蓝侧栏：与 brand.deep 同色系；activeBg 复用品牌蓝，对比度见 docs/65 §3.2",
      "bg": "#0B1F3A",
      "bgDeep": "#07182D",
      "hover": "#14305A",
      "activeBg": "#0B6EF8",
      "text": "#C7D2E5",
      "textMuted": "#8EA2BF",
      "textActive": "#FFFFFF",
      "border": "#1C3355"
    },
    "chart": {
      "_note": "图表专用色：cat* 为类别系列（白底非文本对比度均 ≥3:1），seq* 为顺序色阶（漏斗/热力），grid/axis 仅装饰",
      "cat1": "#0B6EF8", "cat2": "#0D9488", "cat3": "#7C5CFC",
      "cat4": "#D97706", "cat5": "#E5484D", "cat6": "#64748B",
      "seq1": "#06398C", "seq2": "#0A4FB8", "seq3": "#0B63E0", "seq4": "#0B6EF8", "seq5": "#2B80F5",
      "grid": "#EEF2F6", "axis": "#D0D7E2"
    },
    "overlay": {
      "_note": "登录页品牌区专用（叠加在 brand 渐变上）：glow 右上径向高光，glass 功能点玻璃卡底，stroke 玻璃卡/渲染图细描边",
      "glow": "rgba(255, 255, 255, 0.14)",
      "glass": "rgba(255, 255, 255, 0.08)",
      "stroke": "rgba(255, 255, 255, 0.18)"
    }
  },
  "font": {
    "sizePx": { "kpi": 32, "display": 26, "h1": 24 },
    "largeSizePx": { "kpi": 34, "display": 28, "h1": 26 }
  },
  "radius": { "card": 12, "btn": 8, "tag": 6, "section": 16 },
  "shadow": {
    "card": "0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.05)",
    "sidebar": "2px 0 12px rgba(7, 24, 45, 0.18)"
  }
}
```

> 说明：上面片段只列新增/改动键，落地时必须与现有 `tokens.json` 完整合并（保留所有未列出的键与 `_note`）。`color.overlay` 三个键追加到现有 overlay 组（保留 dark/darkStrong/brandVeil/veil）；`color.state` 不动——中性标签复用现有 `state.surfaceMuted`（→ `--state-surface-muted`）与 `state.bodyInk`（→ `--state-body-ink`）；`font.sizePx` / `largeSizePx` 只改这 3 个键，其余不动。

## 附录 B · `utils/chartTheme.js` 与 `utils/chart.js` 草案

```js
// utils/chartTheme.js
import { tokenColor } from './echarts';

export function buildHrentTheme() {
  const c = (name) => tokenColor(name);
  return {
    color: [c('--chart-cat1'), c('--chart-cat2'), c('--chart-cat3'), c('--chart-cat4'), c('--chart-cat5'), c('--chart-cat6')],
    backgroundColor: 'transparent',
    textStyle: { fontFamily: c('--font-family'), color: c('--text-secondary') },
    title: { show: false }, // 禁止 canvas 内标题：标题由 ChartCard 的 HTML 卡头承担
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    categoryAxis: {
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: c('--text-muted'), fontSize: 12, hideOverlap: true },
      splitLine: { show: false }
    },
    valueAxis: {
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: c('--text-muted'), fontSize: 12 },
      splitLine: { show: true, lineStyle: { color: c('--chart-grid'), type: 'dashed' } }
    },
    tooltip: {
      backgroundColor: c('--bg-card'), borderColor: c('--border-light'), borderWidth: 1,
      textStyle: { color: c('--text-primary'), fontSize: 13 },
      extraCssText: 'box-shadow: var(--shadow-floating); border-radius: var(--radius-btn);'
    },
    legend: { top: 0, right: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 6, textStyle: { color: c('--text-secondary'), fontSize: 12 } },
    bar: { barMaxWidth: 22, itemStyle: { borderRadius: [6, 6, 0, 0] } },
    line: { smooth: false, symbol: 'circle', symbolSize: 6, lineStyle: { width: 2.5 } },
    radar: {
      symbolSize: 4, splitNumber: 4,
      axisName: { color: c('--text-secondary'), fontSize: 12 },
      splitLine: { lineStyle: { color: c('--chart-grid') } },
      splitArea: { areaStyle: { color: [c('--bg-card'), c('--brand-primary-soft')] } },
      axisLine: { lineStyle: { color: c('--chart-grid') } }
    },
    funnel: { gap: 2, label: { position: 'right', color: c('--text-primary'), fontSize: 12 } }
  };
}
```

```js
// utils/chart.js
import echarts from './echarts';
import { buildHrentTheme } from './chartTheme';

let themed = false;
function ensureTheme() { if (!themed) { themed = true; } return buildHrentTheme(); }

/** 统一出口：所有页面只允许用 renderChart / disposeCharts */
export function renderChart(elOrId, option, store, key) {
  const dom = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  if (!dom) { return null; }
  // 宽高为 0（骨架刚撤 / 容器未展开）时延后一帧重试一次，避免 0 高画布不自愈
  if (!dom.clientWidth || !dom.clientHeight) {
    if (dom.dataset.hrentRetried) { return null; }
    dom.dataset.hrentRetried = '1';
    window.requestAnimationFrame(function () { renderChart(dom, option, store, key); });
    return null;
  }
  const old = store[key];
  if (old && old.getDom() !== dom) { old.dispose(); delete store[key]; } // DOM 重建后旧实例失效
  if (!store[key]) {
    let inst;
    try { inst = echarts.init(dom, ensureTheme()); }        // ECharts 支持直接传主题对象
    catch (e) { inst = echarts.init(dom); }                  // 兜底：极端情况下不带主题也不白屏
    store[key] = inst;
  }
  store[key].setOption(option, true);
  store[key].resize();
  return store[key];
}

export function disposeCharts(store) {
  Object.keys(store || {}).forEach(function (k) { if (store[k]) { store[k].dispose(); } });
  Object.keys(store || {}).forEach(function (k) { delete store[k]; });
}
```

> 落地注意：① 若当前 `echarts/core` 的 `init(dom, themeObject)` 不接受对象，改为 `echarts.registerTheme('hrent', buildHrentTheme())` 后再 `init(dom, 'hrent')`（在 B0 用真页面验证，不以文档代替实测）；② 主题对象应由函数每次构建（取实时 CSS 变量），不要模块加载时冻结，避免适老/主题切换后不跟随。

## 附录 C · 全量文件改动清单（按批次）

| 批次 | 新增 | 修改 | 删除/收敛 |
| --- | --- | --- | --- |
| B0 | `src/styles/ui.css`、`src/utils/chartTheme.js`、`src/utils/chart.js`、`components/common/StatCard.vue`、`components/common/ChartCard.vue` | `design/tokens.json`、`scripts/build-tokens.js`、`scripts/check-contrast.py`、`src/main.js`、`src/view/Init.vue`、`src/components/common/{PageHeader,Header,MyMenu}.vue`、`src/components/{ListState,RatingBadge}.vue`（+ 重生成 `tokens.css`、`element-overrides.css`） | 各页手写 `.page-head/.group-title/.chart-card/.kpi-card` 样式段（B1–B4 逐页删） |
| B1 | — | `view/Workbench.vue`、`view/house/HouseManage.vue`、`view/ShowData.vue`、`view/Login.vue`、`view/v2/BillManage.vue` | `ShowData.vue:101-107` 折线容器、`:570-588` 折线 option；`ShowData.vue:860-872` 兜底；Workbench `.quick-card` 大卡样式 |
| B2 | — | `view/v2/{BillManage,LeaseManage,RepairManage,FundManage}.vue` | 内联 style；`el-table border` 属性 |
| B3 | — | `view/v2/{RatingManage,AiRecommend,HotRank,AiSettings}.vue`、`view/{Collection,MessageCenter}.vue`、`components/HouseDetailDrawer.vue` | 页面内重复样式；旧 resize 监听（统一进 `chart.js`） |
| B4 | — | §5.4 的 10 个页面 `.vue` | 内联 style / scoped `.page-head` |
| B5 | — | `docs/60`（复评行）、`docs/CHANGELOG.md`、`README.md`（§3.2）、`docs/images/readme/admin-*.png`、`capture-manifest.json` | — |

## 附录 D · 术语

| 术语 | 含义 |
| --- | --- |
| Token / 令牌 | `design/tokens.json` 里的设计变量，经 `npm run tokens` 生成 `--xxx` CSS 变量；全站唯一来源 |
| 三级表面 | Shell（深墨蓝侧栏）→ Canvas（`#F5F7FA` 画布）→ Surface（纸白卡片）/ Inset（内嵌灰面） |
| 单点降级 | 时间序列非零点 ≤1 时不画图，改「数字卡 + 点阵」，避免用平滑曲线假装趋势 |
| 一屏一主图 | 单个页面首屏只允许一张主图（ShowData 趋势主图），其余为辅助小图或表 |
| 门禁 | `check-icons` / `check-contrast` / `check-web-colors` / `measure-ui --assert` / `pre-commit-check.py` |
| 证据链 | 构建 → 重拍 8 张截图 → 压缩 → `stamp-manifest` → `check-ledger` → 复评行 |
