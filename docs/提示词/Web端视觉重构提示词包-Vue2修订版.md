# Web 端视觉重构提示词包（Vue 2 修订版）

> 基线：当前 main。
>
> `hrent-web`
>
>  实测 vue 2.6.14 /element-ui 2.15.6 /echarts 5.3.1 /vue-router 3.5.2 /webpack 3 + vue-loader 13。
> 用途：
>
> **替换**
>
> 「Vue 3 + TypeScript + Element Plus」版提示词。原版在本仓库不可执行，原因见第一节。
> 不影响 
>
> `docs/提示词/`
>
>  下已有 4 份包（三模型并行、第二轮收尾），本包只管 Web 视觉层，不碰后端、小程序、部署。



***

## 一、直接投喂会跑偏的 7 处事实



| # | 原提示词的说法                                                   | 仓库实际（证据）                                                                                                                                                           | 直接投喂的后果                                                              |
| - | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 1 | Vue 3 + TypeScript + Element Plus                         | `hrent-web/package.json`：vue ^2.5.2（实装 2.6.14）、element-ui 2.15.6；无 ts-loader、无 TS 配置                                                                               | `<script setup>`、`defineProps`、`createApp`、`createRouter` 全部编译失败     |
| 2 | 新建 `styles/tokens.css`                                    | 已存在，文件头写明「由 scripts/build-tokens.js 自动生成，请勿手改」；源是 `design/tokens.json` v1.2.0；`predev`/`prebuild` 都会先跑 `npm run tokens`                                            | 手写版会被下次 `npm run dev` 覆盖；即使不覆盖，也与设计源分叉成两套令牌                          |
| 3 | 卡片圆角 12 / 按钮 8 / 成功 #10B981 / 底色 #F4F6F9 / 侧栏 232 / 顶栏 60 | `tokens.css`：`--radius-card:8px`、`--radius-btn:6px`、`--color-success:#22C55E`、`--bg-page:#F5F7FA`、`--sidebar-width:220px`、`--header-height:56px`                   | 圆角、绿色、底色与小程序端及存量页面全部对不上，出现两套视觉语言                                     |
| 4 | 组件里直接写 `#0B6EF8`                                          | `scripts/check-web-colors.sh` 对 \`src/\*\*/\*.vue                                                                                                                  | css                                                                  |
| 5 | 新建 `layout/MainLayout.vue`                                | 外壳是 `src/view/Init.vue`（`el-container` + `Header` + `MyMenu`），仓库没有 `layout/` 目录                                                                                    | 会造出第二个外壳，路由不挂载，整阶段白做                                                 |
| 6 | 导航合并为 4 大域                                                | `MyMenu.vue` 已按用户任务分 7 组：工作台 / 找房租房 / 房源与租约 / 账单与资金 / 工单与评价 / 内容审核 / 数据与系统，另有「更多」兜底                                                                                | 4 域是**回退**，且会丢 `userManage`、`menuManage`、`dictManage`、`picManage` 入口 |
| 7 | 重建适老开关，字号 +2px、控件 36→44px                                 | `Header.vue` 已实现：`localStorage.hrent_a11y` + `html[data-a11y]`；`App.vue` 的 `--touch-min`（48px，适老 52px）只包在 `(pointer: coarse), (max-width:1024px)` 里，桌面鼠标开适老时按钮高度不变 | 重复造开关会出现两个状态源；且 36→44 这套口径在本仓库不存在，照写会与 48/52 冲突                      |

另外两处「不需要新建」：`PageHeader` 对应的 `.page-head / .page-title / .page-sub / .page-actions` 已是 `App.vue` 全局类；`DataStateWrapper`、`AiCopilotBox` 已分别由 `ListState.vue`、`AiSuggestionPanel.vue` 承担 ——`ListState` 已含骨架屏、traceId 复制、空态引导三件套，`AiSuggestionPanel` 已含 `result.aiGenerated !== false` 的合规角标、`degraded` 降级提示、采纳 / 忽略事件。重写等于丢掉这些已有语义。

**结论**：阶段一不是「从零建底座」，而是「补 2 个薄组件 + 2 处向后兼容增补 + 1 处适老缺口」，现已全部落地（见第三节）。



***

## 二、公共约束块（每次开新会话，先发这一段）



```
【角色】
你是房屋租赁管理系统（仓库 houserentSysPublicNo.85）Web 端重构工程师，只改 hrent-web/src。

【技术栈·硬约束】
- Vue 2.6.14 + Options API；Element UI 2.15.6；ECharts 5.3.1；vue-router 3.5.2；webpack 3 + vue-loader 13。
- 禁止：Vue 3 任何写法（createApp / createRouter / <script setup> / defineProps / defineEmits）、TypeScript、Element Plus、Tailwind、CSS-in-JS、引入任何新依赖。
- 允许：v-slot、.sync、scoped 样式、require.ensure 异步路由。

【开工前必读（不读完不许写代码）】
1. design/tokens.json —— 唯一色值/尺寸来源
2. hrent-web/src/styles/tokens.css —— 生成物，只读
3. hrent-web/src/App.vue —— .page-head/.page-title/.page-sub 全局类，及适老控件规则
4. hrent-web/src/constants/enums.js —— 状态与文案单一来源，禁止自造枚举
5. hrent-web/src/components/ListState.vue、AiSuggestionPanel.vue —— 现有 Props 契约
6. 本次要改的那个页面的完整文件

【样式红线】
- 颜色、字号、间距、圆角、阴影一律写 var(--token)。组件内出现 #hex / rgb() / hsl() 即判错——scripts/check-web-colors.sh 会 exit 1。
- 圆角只用 --radius-card(8) / --radius-btn(6) / --radius-tag(4) / --radius-pill(999)，不要写 12px。
- 需要新色（如登录页深色渐变端点）时：先改 design/tokens.json 再 npm run tokens，禁止直接改 styles/tokens.css 与 styles/element-overrides.css。
- 金额与指标数字加 .tabular-nums。

【不许动】
- 路由 path、meta.roles、接口路径与字段名（houseId、viewTimeRe、createBy.name 等原样保留）、角色 0=租客 / 1=房东 / 2=超管、状态机枚举值。
- AI 一律「仅建议、人工采纳才落库」，不得自动写业务数据。
- 不新建 layout/MainLayout.vue；外壳是 src/view/Init.vue。

【交互范式】
- 详情/审批 = el-drawer（560–680px，direction="rtl"）；录入 = el-dialog；废除 el-tabs 动态新增可关闭页签。
- 表格不用竖向 border；操作列「文字+图标」，超过 2 个收进 el-dropdown「更多」，禁止纯图标按钮无 title。

【输出格式】
- 一次只改一个文件的一个切片，改动 ≤400 行。
- 优先只输出 <template> 与 <style>；<script> 必须改时，先列「字段/方法 diff 清单」，再给完整 script。
- 结尾固定给三行：改了什么 / 没动什么 / 自查（路由·字段·角色·色值门禁）。
```



***

## 三、阶段一：底座（已完成，后续页面只读不改）

已落地并跑过 `npm run build`（26.5s，webpack 3 零报错），作为模块 A–D 的唯一样板：



| 文件                                  | 状态                               | 对外用法                                                                                                                      |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `components/common/StatusBadge.vue` | 新增                               | `<StatusBadge type="lease" :value="row.status" />`；type ∈ house /lease/repair /bill/review；文案取 enums，颜色自动映射，未知值回落 neutral |
| `components/common/PageHeader.vue`  | 新增                               | `<PageHeader title sub>` + `v-slot:actions`；自身零样式，全部复用 App.vue 全局类                                                        |
| `components/ListState.vue`          | 增补 `keep-content`                | 默认 false，现有页面行为不变；长列表 / 图表页传 `keep-content`，刷新时保留旧内容 + 顶部 2px 进度线                                                         |
| `components/AiSuggestionPanel.vue`  | 增补 `badge-text` / `confirm-hint` | 默认仍是「AI 建议」「需人工确认」，合规角标与降级提示逻辑未动                                                                                          |
| `App.vue`                           | 增补适老规则                           | `html[data-a11y="large"]` 下按钮 / 输入框热区取 `--touch-min`、表格行距加到 14px、抽屉与弹窗正文用 `--font-body`                                   |

补充说明：`ListState` 原有的骨架屏、traceId 复制、空态引导本来就齐全，所以这轮只加了「刷新保留内容」，没有重复造三态壳。

【阶段一之后，发给 DeepSeek 的第一条】



```
底座已存在，只做「替换」，禁止新建同类组件：StatusBadge、PageHeader、ListState、AiSuggestionPanel。

1. 逐页把 el-tag 状态徽章换成 StatusBadge，并删掉页面里自写的状态中文（文案统一由 constants/enums.js 提供）。
   首批：HouseManage（房源 state）、LeaseManage（租约 status）、BillManage（账单 status）、RepairManage（工单 status）、RatingManage（评价 status）。
2. 长列表页给 ListState 加 keep-content：HouseManage、BillManage、RepairManage、UserManage。
3. 页头是「标题 + 说明 + 右侧按钮」结构的，换成 PageHeader，并删掉页面内重复的 .page-head 样式副本。

每页只改 template（及删除重复 style），script 不动；一次一页。
```

> 顺带修掉一处存量门禁红灯：
>
> `ChatModeration.vue`
>
>  原有 10 行硬编码色值（#fff / #ebeef5 / #909399 / #f56c6c 等），已逐一换成 
>
> `var(--bg-card)`
>
> 、
>
> `var(--border-base)`
>
> 、
>
> `var(--text-muted)`
>
>  等令牌。门禁现在是真正的 OK，之前是红的。



***

## 四、模块 A：登录 + 工作台 + 消息中心 + 数据洞察



```
沿用公共约束与阶段一的 StatusBadge / PageHeader / ListState。逐个文件改，一次一个。

A1. src/view/Login.vue（564 行）
- 保持左右 5:5。左侧渐变需要深色端点时，先给 design/tokens.json 增 color.brand.deep（建议 #06398C）并 npm run tokens，再在组件里写 var(--brand-deep)；不要直接写 #06398C。
- 右侧表单卡片纯白、留白 ≥ --space-7；「账号登录 / 房东注册」用 el-tabs 但只做二选一（不是动态新增页签），切换不重置已填账号。
- 保留 7 天记住账号（只存登录名）、首次登录强制改密流程的现有逻辑，不要改接口调用。

A2. src/view/Workbench.vue（410 行）
- 顶部：随小时变化的问候语 + 数据更新时间 + 刷新按钮。
- 4 个 KPI 卡：待审核申请、待确认账单（租客视角为待缴账单）、进行中工单、未读消息。数字 --font-kpi + .tabular-nums + 字重 700，整卡可点击带参跳转。
- 快捷工作流：4 个图标磁贴，指向已有路由。
- 近 7 天消息趋势：ECharts 5.3.1 平滑面积图，用 src/utils/echarts.js 的既有封装；必须 window resize 自适应 + beforeDestroy dispose。

A3. src/view/MessageCenter.vue（477 行）
- 顶部 3 卡：未读数、总量、分类分布。
- 列表加「未读 / 已读」分段器：用 el-radio-group + button 样式实现，不要引新组件库。
- 点击未读项即时标记已读并从当前列表平滑移出，失败要回滚并把该条放回原位。

A4. src/view/ShowData.vue（726 行）
- 4 个经营 KPI：房源总数、空置率、周期成交量、平均服务评分（数字 .tabular-nums）。
- AI 经营洞察卡：管理员可点「生成洞察」，双列展示「经营诊断」/「建议动作」，用 AiSuggestionPanel 承载，明确标注只读聚合、不自动执行。
- 多粒度（小时/日/月/年）双图联动（柱 + 折线）、房源分布三联图、报修 5 阶段漏斗。三张图都要 resize + dispose。

输出：4 个文件完整代码，图表初始化与销毁写在 methods 里并注明生命周期。
```



***

## 五、模块 B：房源 + AI 找房 + 看房 / 租房申请



```
本模块的核心是把 el-tabs 动态详情页签全部改为「表格 + 右侧抽屉」。

B1. src/view/house/HouseManage.vue（2212 行）—— 必须切三刀，一次只要一个
  第一刀：列表壳。PageHeader（含发布按钮）+ 单行筛选（状态/户型/关键词/重置）+ 极简表格（封面缩略图 --radius-btn、房源主副双行、户型面积、右对齐等宽租金、评分、标签胶囊、StatusBadge(type="house")、操作列超过 2 个收进「更多」）+ 分页。不要动详情与弹窗。
  第二刀：详情抽屉。仓库已有 components/HouseDetailDrawer.vue，先读它的 Props/事件再扩展，不要另建第二个抽屉。宽度 560px，含轮播、价格与状态、6 项参数网格、五维评分雷达（HOUSE_DIMENSIONS）、评价列表、底部吸顶操作栏。
  第三刀：发布/编辑弹窗（880px）。分区块：位置（腾讯地图选点，沿用现有 key 与弹窗集成）/ 租金户型 / 图片 ≤6 张 / 标签多选 + 房源文案生成（走 AiSuggestionPanel，采纳后才写入表单字段）。

B2. src/view/v2/AiRecommend.vue（434 行）
- 大号自然语言搜索框 + 可折叠高级筛选 + 意图条件芯片。
- 双列推荐卡：匹配度进度条、命中标签、AI 推荐理由用现有 components/TypewriterText.vue（不要重写打字机）、合规角标。
- 点卡片静默埋点后 router.push('/houseManage?houseId=xxx')，房源页读 query 自动开抽屉。

B3. 申请三件套
- src/view/apply/LookHouseApply.vue（992 行）、src/view/apply/RentHouseApply.vue（627 行）：统一「时间范围筛选 + 表格 + 右侧抽屉」，去掉动态页签。
- src/view/apply/ApplyDetailPanel.vue（1299 行）：这是两个页面共用的详情，改一次两页同时生效——优先改它。内容：16:9 图集、租金与押金高亮卡、申请人信息、纵向时间轴（提交 → 审核 → 押金支付）、审批操作（通过 / 填写原因驳回）。

说明：HouseManage 一次要 2212 行必然截断，三刀之间用「继续上一刀的表格结构，现在只做抽屉」衔接。
```



***

## 六、模块 C：租约 + 账单 + 押金支付 + 报修



```
所有状态流转按钮只按 enums.js 的映射渲染，不允许出现当前状态不允许的动作。

C1. src/view/v2/LeaseManage.vue（464 行）+ src/view/house/HouseRenting.vue（187 行）
- 租约为主线：状态机 ACTIVE → EXPIRED / TERMINATED / CANCELLED，StatusBadge(type="lease")，操作列只放当前状态允许的流转动作。
- HouseRenting 定位改为「生效中租约的只读视图」：保留路由与列表（菜单和权限都指向它），不再叠加删除等写操作；顶部加一句引导到租约管理。不要删路由。

C2. src/view/v2/BillManage.vue（737 行）+ src/view/house/RentRecord.vue（196 行）
- 账单页顶部给房东/管理员加「待确认核销队列」卡：租客上传的转账凭证缩略图 + 大图预览 + 一键核验到账；租客视角改为清晰的线下转账指引条。
- 弹窗：生成账单、追加水电杂费（明细合计与应收不一致时必须拦住并提示差额）、管理员幂等月结、租客标记已缴。
- 催缴话术走 AiSuggestionPanel（多语气 + 一键复制），只生成不发送。
- RentRecord 保持只读流水，与账单页用同一套状态文案，不要第二套。

C3. src/view/v2/FundManage.vue（363 行）
- 顶部「演示环境 · 平台代管 Mock」警示条（--state-warning-*）。
- 分段切换：押金账本（5 项资金 KPI + 流水 + 扣款申请/确认）、Mock 支付订单（真实签名回调与退款演示）、模拟电子签。
- 分段控件用 el-radio-group 按钮组，不要引新库。

C4. src/view/v2/RepairManage.vue（752 行）
- 顶部状态筛选栏带数字徽标，状态取 REPAIR_STATUSES（6 个）+ 全部。
- 右侧 520px 抽屉：el-steps 用 REPAIR_STEPS（CREATED→ACCEPTED→ON_SITE→COMPLETED→ACCEPTED_BY_TENANT）、现场图片、处理时间线。
- 抽屉内嵌 AI 智能分诊（紧急度 / 故障分类 / 安全提示），走 AiSuggestionPanel，不自动改单。
- 取消入口按 REPAIR_ACTIONS 现状保留 4 个非终态，不要收窄成仅 CREATED。
```



***

## 七、模块 D：AI 配置 + 聊天审核 + 字典 + 图片（仅 role===2）



```
D1. src/view/v2/AiSettings.vue（483 行）
- 顶部服务状态徽标 + 一行安全提示：API Key 仅存后端内存、不回显明文。
- 左「连接配置」：Base URL、密码态 Key、模型名、连通性测试与耗时；右「控制参数」：启用开关、温度、Max Tokens、失败降级、思考模式。
- 底部 Token 用量表格 + 各场景占比图（ECharts，resize + dispose）。

D2. src/view/v2/ChatModeration.vue（298 行）
- 信息流卡片：敏感词命中标签、会话元信息、上下文 ±5 条（命中行用 --state-danger-bg 浅底高亮）。
- 操作：警告 / 禁言租客 / 禁言房东 / 解除禁言 / 关闭会话（关闭后仅允许重新开启）。
- 独立「哈希链校验」按钮，行内显示校验结果，不弹大窗。

D3. src/view/house/DictManage.vue（443 行）
- 去掉动态新增页签，改「筛选表格 + 新增/编辑弹窗」，字段与接口不变。

D4. src/view/PicManage.vue（375 行）
- 缩略图表格（不是纯图标列表），按类型（轮播图/房源/头像）筛选，状态开关即时启停，支持小程序轮播图上传。

四个页面都在 router 里带 meta.roles:[2]，改动时不要碰守卫逻辑。
```



***

## 八、切片顺序与单次体积



| 顺序 | 切片                              | 行数        | 建议刀数                |
| -- | ------------------------------- | --------- | ------------------- |
| 0  | 阶段一 5 个文件                       | 已完成       | —                   |
| 1  | Workbench / MessageCenter       | 410 / 477 | 各 1                 |
| 2  | Login                           | 564       | 1                   |
| 3  | ShowData                        | 726       | 2（KPI+AI 卡 / 三张图）   |
| 4  | HouseManage                     | 2212      | **3**（列表 / 抽屉 / 弹窗） |
| 5  | ApplyDetailPanel                | 1299      | 2（上半信息 / 时间轴 + 审批）  |
| 6  | LookHouseApply / RentHouseApply | 992 / 627 | 各 1                 |
| 7  | AiRecommend                     | 434       | 1                   |
| 8  | BillManage / RentRecord         | 737 / 196 | 2 + 1               |
| 9  | LeaseManage / HouseRenting      | 464 / 187 | 各 1                 |
| 10 | RepairManage                    | 752       | 2（筛选 + 表格 / 抽屉）     |
| 11 | FundManage                      | 363       | 1                   |
| 12 | AiSettings / ChatModeration     | 483 / 298 | 各 1                 |
| 13 | DictManage / PicManage          | 443 / 375 | 各 1                 |

单次超过 400 行改动就一定会偷懒 —— 这是本仓库 2200 行页面的实际教训，不是保守估计。



***

## 九、验收门禁（每完成一个模块跑一次）



```
cd hrent-web
npm run tokens                          # 除非改过 design/tokens.json，否则 git diff src/styles 必须为空
bash ../scripts/check-web-colors.sh     # 必须输出 OK；Windows 用 Git Bash 执行
npm run build                           # webpack 3 必须零报错
```

2026-12-07 基线：`npm run tokens` 后 `styles/` 与 `design/` 零 diff；色值门禁在修掉 `ChatModeration.vue` 的 10 行硬编码后转绿；`npm run build` 26.5s 通过。也就是说，**现在任何一次门禁失败都一定是本次改动引入的**，不要怀疑历史包袱。

人工三查：



1. 全站搜 `el-tabs` —— 只允许登录页的二选一和必要的内容分组，不允许 `editable` / `@tab-add` / `@tab-remove` 动态页签。

2. 顶栏切「适老」——`html[data-a11y="large"]`、正文 18px、控件 52px，刷新后仍是 large（`localStorage.hrent_a11y`）。

3. 用 0 / 1 / 2 三个账号各走一遍：租客看不到管理入口，`/aiSettings` 手输 URL 被守卫弹回工作台，AI 面板只能「采纳」不能自动落库。



***

## 十、DeepSeek 偷懒时的纠偏句式



* 截断：「只输出 B1 第一刀的 template 与 style，不要附带 script，不要注释省略号。」

* 换栈：「注意这是 Vue 2.6，禁止  与 defineProps；用 props 选项与 this.\$emit。」

* 硬编码色值：「把组件里所有 # 开头的颜色换成 var (--token)，没有对应令牌的先列出来，我去改 design/tokens.json。」

* 改坏字段：「script 里 data 字段与接口调用原样保留，只允许改 template 和 style；如需改 script，先给 diff 清单等我确认。」

* 造新组件：「仓库已有 HouseDetailDrawer / ListState / AiSuggestionPanel / TypewriterText / RatingBadge，先读再用，不要新建同名能力的组件。」