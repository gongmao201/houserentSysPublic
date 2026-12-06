# C 线改动记录：UI/UX 与前端可用性

分支：`feat/ui-ux`（基于基线 63c5cf6）。范围：`hrent-wechat/**`、`hrent-web/src/**`、`hrent-web/config/index.js`。
每批次独立 commit，可单独 cherry-pick / revert。

## 提交列表

| Commit | 批次 | 内容 |
|---|---|---|
| 1 | A | UI-02/03/04/14、SEC-16 确定性 bug |
| 2 | B | CMP-01 双端 AI 合规角标 |
| 3 | C | UI-08 拒绝原因全链路（前端部分）+ 审批按钮 loading |
| 4 | D | 小程序审美体系 D1-D8 |
| 5 | E | 列表与筛选可用性 E1-E4 |
| 6 | F | Web 存量页 P2（UI-16/17/18/11/12/13） |

## 批次 A：确定性 bug

### [UI-02] 站内信断链修复
- `hrent-wechat/pages/index/houseInfo/houseInfo.js`
  - `this.$network.addMessage(params)`（`$network` 全仓未定义，必抛异常）→ 新增 `sendOwnerMessage()` 统一走 `api.post(path.path.changeMessage, params)`（即 `message/save`，项目已有封装）。
  - 看房/租房两处申请提交成功后的房东站内信均改走该方法；失败打 `console.log('站内信发送失败/异常', ...)`，不再空 catch 吞错。
- 验证：申请提交后房东消息中心应收到「新增看房申请/新增租房申请」；控制台无 `$network is not undefined` 报错。

### [UI-03] 日期硬编码
- 同文件：wxml 中看房日期 `start="2022-03-01" end="2023-01-01"`、租期 `end="2030-01-01"` 全部移除。
- JS 注入：`viewDateStart/viewDateEnd`（今天 ~ +90 天）、`rentDateStart/rentDateEnd`（今天 ~ +5 年），`formatDate()` 统一 `yyyy-MM-dd`。
- 验证：打开预约弹窗，日期选择器可选今天起 90 天内；租房弹窗可选 5 年内；选 2022 年不可能。

### [UI-04] getMonth 0 基
- `onLoad` 中 `startDate` 原来拼 `myDate.getMonth()`（0 基、不补零）。改为 `formatDate(new Date())`，月/日补零。
- 验证：`startDate` 形如 `2026-12-06` 而非 `2026-11-6`。

### [UI-14] 申请防连点
- `Sure()`/`Sure2()` 增加 `viewSubmitting/rentSubmitting` 守卫；请求在途时按钮置灰（`.btn-disabled`）并显示「提交中…」；`catch` 分支复位守卫并 toast 报错。
- 删除 `rentVisiable` 死代码（wxml 的 i-modal、`sureRent/cancelRent`、data 字段、json 组件注册一并移除）。
- 验证：连点「确定」只发一次请求；无 `rentVisiable` 残留引用。

### [SEC-16] Web 生产 sourceMap
- `hrent-web/config/index.js`：`productionSourceMap: true → false`。
- 验证：`npm run build` 产物 dist 中无 `.map` 文件。

## 批次 B：AI 合规角标（CMP-01）

- 小程序 `pages/ai/recommend.js/.wxml/.wxss`：
  - JS 读取响应级 `data.aiGenerated`，**字段缺失默认 true（合规优先）**。
  - hint 行与每张推荐卡的 AI 理由末尾渲染 `〖AI生成内容〗`，样式 24rpx `#9CA3AF`。
- Web `src/view/v2/AiRecommend.vue`：computed `aiGenerated`（缺失默认渲染），每张推荐卡理由末尾加 `el-tag size="mini" type="info" effect="plain"`。
- Web `src/components/AiSuggestionPanel.vue`：结果区（话术/分派等所有经该面板的 AI 输出）统一在 result slot 后渲染角标，按 `result.aiGenerated !== false` 判断。
- 验证：AI 选房结果、催缴话术、报修分派建议均可见角标；后端删掉 aiGenerated 字段时角标仍显示。

## 批次 C：拒绝原因全链路（前端）

跨线契约：`rejectRentApply {id}/reject` body 带 `rejectReason`；`ApplyView` 走现有 save 拒绝路径带 `rejectReason`。
注意：**代码现状看房申请拒绝为 state=3**（提示词包写 state=2，与 VIEW_STATUS 冲突，按代码现状执行，见 handoff）。

- 小程序 `pages/apply/handle/handleViewApply.js/.wxml`：拒绝改为自定义弹窗（textarea，必填、maxlength=100、`{{n}}/100` 计数器、提交中防连点），提交 `{id, state:3, rejectReason}`。
- 小程序 `pages/apply/handle/handleRentApply.js/.wxml`：同弹窗，提交走 `{id}/reject` 端点 body `{rejectReason}`。
- 小程序 `pages/userInfo/message/message.js/.wxml`：消息页内联审批的拒绝同样走原因弹窗（view→save+rejectReason，rent→reject+rejectReason）。
- 小程序 `pages/apply/apply.wxml` + `styles/list.wxss`：列表状态行下展示 `拒绝原因：xxx`（24rpx 灰字，`null` 不显示）。
- Web `src/view/apply/RentHouseApply.vue`：驳回 `$confirm` → `$prompt`（textarea、inputValidator 必填+≤100 字），`$network.rejectRentApply(id, reason)` 带上 body。
- Web `src/network/index.js`：`rejectRentApply(id, rejectReason)` 透传 body。
- Web `src/view/apply/LookHouseApply.vue`：拒绝同样 `$prompt` 必填原因（提交 `state:3 + rejectReason`，替代原 `remake` 字段）；通过/另选/拒绝三按钮加 `:loading="submitting"` 防连点；详情区新增拒绝原因灰字行。
- Web `src/view/apply/ApplyDetailPanel.vue`：驳回节点 desc 优先显示 `rejectReason`。
- 验证：双端拒绝必须填原因才能提交；租客端申请列表/详情能看到拒绝原因；历史数据（无字段）不报错。

## 批次 D：小程序审美体系

- **D1** `pages/index/search/search.wxss`：删除 1-181 行遗留段（Georgia/Courier New、`35px !important`、重复 `.price`），wxml 实际只用新令牌段类名；`.btn` 统一 80rpx 高、12rpx 圆角；字体栈走 `--app-font-family`。
- **D2** `styles/tokens.wxss`：新增 `--brand-warm:#FF7A45`、`--brand-warm-soft`、`--app-space-7:64rpx`；`--bg-page` 统一 `#F7F8FA`（`app.json` window backgroundColor 同步）。首页价格 40rpx/700 暖橙、`/月` 24rpx `#6B7280`。
  - 注意：生成源 `design/tokens.json` 与 `scripts/build-tokens.js` 在 C 线白名单外，未同步（见 handoff）。
- **D3** 首页 `pages/index/index.*`：
  - 房源卡改左右结构：封面 264×198rpx + 信息列。
  - 新增 Banner swiper 690×240rpx，数据源 `path.findAllPic`（`/pic/findAllJson`），取前 5 张，无数据整块隐藏，失败静默。
  - `onPageScroll` 实现搜索区 88→64rpx 折叠吸顶（250ms 过渡，scrollTop>80 触发）。
- **D4** 我的页 `pages/userInfo/myInfo.*`：新增「安心租」承诺卡（160rpx 高、shield 48rpx、3 条承诺文案）；4 宫格图标改 48rpx 面性（idcard/bill/tools/star）；`myInfo.wxss` 全部 `var(--brand-primary, #3b82f6)` 硬回退值清除。
- **D5** 卡片层级：收藏页 `.card` 补 `var(--app-shadow-card)`；`styles/list.wxss` `.house-row` 加 `1rpx solid #EEF0F3` + 16rpx 圆角；标题 28rpx/600、副文 24rpx `#6B7280`。
- **D6** 状态 tag 面性小图标（20rpx，颜色随 tag 文字色）：账单 4 态（clock-o/chat-o/checked/warning）、报修 6 态（含 tools 扳手），`bill/list|detail`、`repair/list` 的 STATUS 映射加 `icon` 字段并在 `van-tag` 内渲染。
- **D7** 报修 FAB 改 96rpx 圆形主题色 + 44rpx 白色面性图标 + `--app-shadow-floating`；协议页排版对齐规范（章节 30rpx/600、正文 28rpx/1.7 `#374151`、段距 24rpx）；`custom-tab-bar/index.wxss` 去硬编码色值改 CSS 变量（page 级规则可共享 tokens.wxss 变量）；Web `App.vue` 字体统一 `var(--font-family)`。
- **D8** 空态统一：
  - 新增 `components/empty-state/`（image/title/desc/actionText + `bind:action`）。
  - 4 张 480×360 插画（`images/svg/empty-house|collection|message|bill.svg`），以 base64 data URI 写入组件 WXSS `background-image`（规避小程序 `<image>` SVG 兼容问题），暖橙+浅灰圆角几何，无文字。
  - 替换 11 处空态：首页、搜索、申请列表、处理看房、处理租房、账单、报修、收藏、消息、正在租、看过的、AI 推荐（含原 6 处纯文字空态）。
- 验证：微信开发者工具编译无报错；首页滚动观察折叠吸顶；断网/空数据页均显示插画+说明+按钮。

## 批次 E：列表与筛选可用性

- **E1 (UI-07)** `pages/index/search/*`：已选条件渲染为列表上方 chips（出租类型/面积/租金/标签/区域），点 `×` 单独清除并立即刷新；抽屉「清空」按钮直接触发刷新（`clearAndSearch`）；空结果空态带「清空筛选，看看全部房源」按钮。
- **E2 (UI-05/06) 文案改写**：
  - 处理租房：押金按钮 →「登记押金已收 ¥xx」/「标记押金未收」，按钮上方加说明行「线下收到押金后再登记；系统只记录状态，不发起扣款」。
  - 账单详情：标记已缴按钮上方加 ①线下转账→②标记已缴→③房东确认 三步流程条。
  - 申请列表：三态状态卡各加一句 24rpx 灰字解释（`statusTip()`）。
  - 房源详情查重病句 → 弹窗新文案 +「去取消/去查看」直达 `/pages/apply/apply`。
  - 消息卡：右侧新增「···」更多按钮 → ActionSheet 删除（长按入口保留），提示文案同步。
  - 我的页：「切换账号/退出登录」拆为「房东/管理员登录」+「退出登录」（清 token/loginData、回首页）；未登录不再 `$Message` 弹错，页面内已有登录引导卡。
  - 报修 tabs 五组：全部/待处理/进行中(ACCEPTED+ON_SITE)/待验收/已完成。后端 `v2/repair/mine` 仅支持单状态（后端归 A 线），「进行中」拉全量后本地过滤，已在 handoff 记录。
- **E3 (UI-09)** 处理看房页申请人显示「姓名 · 138****0000」（`applyUserName/applyUser.name` + 电话脱敏），无姓名回退 openId 前缀。
- **E4 (UI-10)** AI 推荐卡真实封面：`coverUrl || picList[0]`，经 `picLocal` 拼接；无图用空态插画占位。
- 验证：筛选后 chips 可见可单独删除；报修五组 tab 切换正确；未登录进我的页无弹窗报错；AI 结果卡有封面图。

## 批次 F：Web 存量页（P2）

- **F1 (UI-16) 7 页操作列**：
  - `UserManage.vue`：查询旁补「重置」（清空条件+时间区间并刷新）；删除按钮行级 `:loading`。
  - `PicManage.vue`：类型下拉 `clearable`；补「重置」；删除按钮补 `title` + 行级 `:loading`；上传由 `:action` 自动提交改为 **手动 `:http-request`**（前端校验类型/大小 → FormData 直传 `/pic/uploadPic`），上传中显示 `el-skeleton` 骨架。
  - `DictManage.vue`、`house/RentRecord.vue`、`house/HouseRenting.vue`、`apply/LookHouseApply.vue`、`apply/RentHouseApply.vue`：icon-only 按钮补 `title` 悬浮提示 + 行级 `:loading`（LookHouseApply/RentHouseApply 的「处理」按钮原缺 title，已补）。
- **F2 (UI-17) 全屏 Loading 可配置**：`src/network/core.js` 请求拦截器按方法区分——GET（列表/读取）不再开全屏遮罩（页面局部 loading/skeleton 承接），POST/PUT/DELETE 等写操作保留遮罩；响应/错误拦截按 `__uiLoading` 标记精确关闭，避免计数泄漏。
- **F3 (UI-18) v2 表单 rules**：五个弹窗表单加 `ref + :rules + prop`，错误定位到字段，替代 toast/后端报错兜底：
  - `RepairManage.vue` 新建报修（houseId/description 必填）；
  - `BillManage.vue` 生成账单（rentingId/period 必填）+ 添加费用项（金额必填 + `数字最多两位小数` 正则）；
  - `RatingManage.vue` 提交评价（leaseId/targetId 必填）；
  - `LeaseManage.vue` 退租（actualEndDate 必填）；
  - `FundManage.vue` 扣款（金额必填+格式、reason 必填；原表单无 `:model`，已补）。
- **F4 (UI-11) 冗余素材清理清单（只列不删，人工确认后处理）**：
  - 零引用素材 **17 个**（扫描 `hrent-wechat/images/**`，排除 `dist/`、`weui_dist/`、`miniprogram/` 与页面/组件引用）：
    `images/1.png`、`images/2.png`、`images/3.png`、`images/4.png`、`images/5.png`、`images/6.png`、
    `images/icon/icon1.png`、`images/icon/icon2.png`、`images/icon/icon3.png`、
    `images/icon/icon_my.png`、`images/icon/icon_my_select.png`、
    `images/icon/icon_seach.png`、`images/icon/icon_select_seach.png`、
    `images/icon/icon_workBench.png`、`images/icon/icon_workBench_select.png`、
    `images/icon/message.png`、`images/icon/message_select.png`
    （注：`images/svg/empty-*.svg` 4 个为 C 线新增插画源文件，base64 内嵌于 WXSS，属有意保留的源资产。）
  - 冗余目录：`hrent-wechat/dist` 201 文件、`hrent-wechat/weui_dist` 96 文件、`hrent-wechat/miniprogram` 461 文件，合计 **758 文件**。
    其中 `dist`（iView weapp 组件）仍被 houseInfo/changeMyInfo 等页引用，**不可删**；`weui_dist`、`miniprogram` 未发现引用，可整体删除（待确认）。
- **F5 (UI-12/13) 色值与无图兜底**：
  - `myInfo.wxss` 残留 `#fff` ×2 → `var(--bg-card)`；5 个页面 json 的 `backgroundColor #F5F7FA` → `#F7F8FA`（与 tokens 统一，json 不支持 CSS 变量故写字面量）。
  - 房源卡 4 种无图兜底统一为一种插画（`styles/noimg.wxss` 的 `.house-noimg`，与 empty-state 同源 base64）：首页 `cover-placeholder`、收藏 `cover-empty`、处理看房/处理租房/看过的/正在租 4 页 `_pic` 回退（JS 置空 + wxml `wx:if/wx:else`）。
- 验证：Web `npm run build` 通过（见 ui-handoff §5）；图片按钮 hover 有提示、点击有 loading；GET 列表请求不再全屏遮罩；v2 弹窗必填项红字定位报错。

## 验证汇总

- `node --check`（.mjs 模式）：全部改动 JS 文件语法通过。
- Web：`npm run build` 两次通过（批次 E 后、批次 F 后），产物无 `.map`（SEC-16 验证）。
- 小程序：无 CLI 构建，以语法检查 + JSON 校验 + 微信开发者工具编译为准（JSON 全部 `ConvertFrom-Json` 通过，BOM 已清除）。
