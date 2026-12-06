# C 线第二轮改动记录：前端 P2 收尾（UI-11~18）

分支：`feat/ui-p2`（基于 tag `round1-done`）。范围：`hrent-wechat/**`、`hrent-web/src/**`、本文档与截图目录。
第一轮（feat/ui-ux，UI-01~10、UI-14、UI-16/17/18 主体、SEC-16）已合入 main，本轮以**核对 + 补缺**为主，不重做。

## 提交列表

| Commit | 批次 | 内容 |
|---|---|---|
| 1faa216 | A | [UI-12][UI-13] 写死色值 token 化 + 无图兜底/字号全站统一 |
| c56f47a | B | [UI-15] logs 解除注册 + custom tabBar 冗余配置清理 |
| 6e9f8bd | C | [UI-17][UI-18] JSON 实例遮罩补齐 + FundManage 动作按钮防连点 |
| （本提交） | D | [UI-11] 仓库瘦身清单（只列不删） |
| （待补） | E | 回归验证与截图 |

## 批次 A：UI-12 写死色值 + UI-13 无图兜底

### A1 UI-12 色值 token 化

第一轮已清掉 myInfo.wxss 的 `#3b82f6`、custom-tab-bar 硬编码、recommend 的 `#B9C6D4`（grep 全仓 0 命中，token 文件除外）。本轮扫出并处理**残留 8 处 + 1 个真 bug**：

- **真 bug**：`--brand-danger` 被 [list.wxss](../../hrent-wechat/styles/list.wxss)、myInfo.wxss、message.wxss 三处引用，但 tokens.wxss 从未定义 → 无 fallback 的 `color: var(--brand-danger)` 实际渲染为继承色。已在 tokens 补定义 `--brand-danger: #EF4444`。
- [tokens.wxss](../../hrent-wechat/styles/tokens.wxss)：新增语义令牌 `--text-inverse #FFFFFF`、`--text-subtle #6B7280`、`--text-body #374151`、`--border-hairline #EEF0F3`（design/tokens.json 同步项写入 handoff）。
- 替换清单：
  - message.wxss L128/L314 `#FFFFFF` → `var(--text-inverse)`
  - agreement.wxss L54 `#374151` → `var(--text-body)`
  - index.wxss L197 `#6B7280` → `var(--text-subtle)`
  - recommend.wxss L263 `#9CA3AF` → `var(--text-muted)`
  - list.wxss L134 `#EEF0F3` → `var(--border-hairline)`、L159 `#6B7280` → `var(--text-subtle)`、L242 `#fff` → `var(--text-inverse)`、L243 删除失效 fallback `#E64340`
- 验收 grep：`pages|styles|components|custom-tab-bar` 下 wxss/wxml/js 全部 0 处写死 hex（json 配置不支持 CSS 变量，保留字面量 `#F7F8FA` 等）。

### A2 UI-13 无图兜底统一

第一轮已建 `styles/noimg.wxss`（`.house-noimg` 统一插画），index/collection/viewed/renting/handleViewApply/handleRentApply 已接入。本轮补两处不一致：

- **search 页**（漏网）：wxml L118 原为文字兜底「暂无图片」→ 改 `class="card-cover house-noimg"`；wxss 引入 noimg.wxss，删除 `.card-cover-empty`。
- **recommend 页**：`.cover-empty` 复制了一份同源 base64 → 删除本地副本，改 `@import styles/noimg.wxss` + wxml 用 `house-noimg`。
- 标题/副文字号统一 28rpx/600、24rpx `var(--text-subtle)`：index（原 32rpx/500、26rpx）、search（原 30rpx、副文 --text-muted）、collection（原 32rpx、26rpx）、recommend（原 30rpx）；styles/list.wxss 第一轮已是目标值。
- collection 卡第一轮已补 `var(--app-shadow-card)`，无需再动。
- 验收：全站房源卡无图时同一插画；`grep -rn "暂无图片\|cover-empty" hrent-wechat/pages` 仅剩 collection 的尺寸容器类。

## 批次 B：UI-15 logs 遗留页

- [app.json](../../hrent-wechat/app.json)：pages 移除 `pages/logs/logs`；grep 全项目（排除 dist/weui_dist/miniprogram）确认零路由引用。
- app.js：删除 onLaunch 里模板遗留的 `logs` 存储写入（logs 页专用，解除注册后为死代码）。
- tabBar：`custom: true` 下 `color/selectedColor/backgroundColor/borderStyle` 与 list 内 `iconPath/selectedIconPath` 均无效 → 一并移除，仅保留 pagePath+text。图标实际由 custom-tab-bar/index.js 自绘引用，不受影响。
- **红线遵守**：`pages/logs/` 目录 4 个文件未删除，列入批次 D 清单待人工确认后 `git rm -r`。
- 验收：app.json `ConvertFrom-Json` 通过；开发者工具编译待人工确认（本环境无小程序 CLI）。

## 批次 C：UI-16/17/18 Web 存量页核对补缺

### C1 UI-16 七页（核对结论：第一轮已全部落地，本轮 0 改动）

逐项 grep 验证：UserManage/PicManage/DictManage/HouseRenting/RentRecord/LookHouseApply/RentHouseApply 的 icon-only 按钮均有 `title` + 删除类均有行级 `:loading`；UserManage/PicManage 均有「重置」；PicManage 类型下拉 `clearable`、上传 `:http-request="doUpload"` + `el-skeleton` 骨架。

### C2 UI-17 全屏 Loading（补一个真遗漏）

- 第一轮只改了**表单实例**（form）的拦截器；[core.js](../../hrent-web/src/network/core.js) 中 **JSON 实例 `instanceJson` 仍无条件 `openLoading('json')`** → v2 页面大量 GET 列表（走 requestJson）依然被全屏遮罩打断。
- 本轮：instanceJson 请求拦截同样走 `shouldShowLoading`（GET 不遮罩、写操作保留），响应/错误拦截按 `__uiLoading` 标记精确关闭。

### C3 UI-18 v2 表单（核对 + 补 3 个动作按钮）

- 五个表单 `:rules` + 提交 `:loading` 第一轮已落地（RepairManage/BillManage/RatingManage/LeaseManage/FundManage，grep 验证通过）。
- 本轮补 [FundManage.vue](../../hrent-web/src/view/v2/FundManage.vue) 三个无防连点的动作按钮：模拟支付 `payCurrent`、退款 `refundCurrent`、模拟签署 `signEsign` → 各加 `loading.pay/refund/sign` 守卫 + `:loading`。沿用现有「模拟支付（走签名回调）」按钮与 Mock 提示，未新造支付接口。

## 批次 D：UI-11 仓库瘦身清单（只列不删，待人工确认）

引用检查命令模板（PowerShell，在仓库根执行）：

```powershell
# <关键词> 替换为文件名（不含扩展名）或目录名；排除构建产物目录
git grep -n "<关键词>" -- "hrent-wechat" ":(exclude)hrent-wechat/dist" ":(exclude)hrent-wechat/weui_dist" ":(exclude)hrent-wechat/miniprogram"
```

| # | 路径 | 文件数 | 体积 | 引用检查结论（本轮已实测） | 建议动作 |
|---|---|---|---|---|---|
| 1 | `hrent-wechat/images/button/`（btn_activity 等 9 张） | 9 | 65.8 KB | 9 个文件名 grep 0 引用 | `git rm -r` 删除 |
| 2 | `hrent-wechat/images/icon/state/`（不通过/已处理/已申请/已结束/申请中/申请成功.png，中文文件名） | 6 | 109.4 KB | grep 0 引用 | `git rm -r` 删除（中文名对 URL 编码不友好，本就不该用） |
| 3 | `hrent-wechat/images/icon/icon_apply.png`、`icon_apply_select.png` | 2 | — | grep 0 引用（tabBar 用 icon_message/icon_my 等，非此二图） | `git rm` 删除 |
| 4 | `hrent-wechat/pages/logs/` | 4 | 0.7 KB | 批次 B 已解除注册，全项目 0 引用 | `git rm -r` 删除 |
| 5 | `hrent-wechat/weui_dist/`（weui 组件示例构建产物，含 debug 页） | 96 | 785.5 KB | 业务代码 0 引用；已在 project.config.json packOptions.ignore | `git rm -r` 删除；`.gitignore` 加 `hrent-wechat/weui_dist/` |
| 6 | `hrent-wechat/miniprogram/`（重复的 npm 构建副本：miniprogram_npm + package.json） | 461 | 559.3 KB | 业务代码 0 引用；根目录已有 package.json + miniprogram_npm/；已在 packOptions.ignore | `git rm -r` 删除；`.gitignore` 加 `hrent-wechat/miniprogram/` |
| 7 | `hrent-wechat/dist/`（iView weapp） | 201 | 141.5 KB | **仍被 5 个页面引用**（myInfo/collection/search/houseInfo 的 `$Toast/$Message`，`require('../../dist/base/index')`） | **不可删**。中期：页面迁到 Vant 的 `wx.showToast/showModal` 后再删（见 handoff） |

合计可立即删除：**578 文件 / ~1.5 MB**（#1~#6）；#7 需先做组件迁移。
当前 `.gitignore` 已有 `/dist/`（根级）、`hrent-web/dist/`、`hrent-wechat/miniprogram_npm/`；缺 `hrent-wechat/weui_dist/`、`hrent-wechat/miniprogram/`。

## 批次 E：回归与验证

### 构建与静态验证

- Web：`npm run build` **通过**（webpack 3.12，Build complete，exit 0）；产物 dist 无任何 `.map`（SEC-16 不回退）。
- 小程序：无 CLI，改动文件 `node --check`（app.js）与 `ConvertFrom-Json`（app.json）通过；开发者工具编译需人工确认（见 handoff §3）。
- 第一轮审美体系抽查未回退：`--brand-warm #FF7A45`、卡片描边 `var(--border-hairline)`、empty-state 组件、`--app-font-family` 字体栈均在位。

### Web 回归（dev 18087 + 代理指向 18086 后端，admin 登录）

| 截图 | 内容 | 结论 |
|---|---|---|
| [01-workbench.jpg](screens/p2/01-workbench.jpg) | 工作台主链路入口 | ✅ 正常 |
| [02-fund-manage.jpg](screens/p2/02-fund-manage.jpg) | 押金与支付页（Mock 提示文案在位） | ✅ 正常 |
| [03-fund-pay-orders.jpg](screens/p2/03-fund-pay-orders.jpg) | 管理端支付订单列表 | ⚠️ 列表空，见下 |
| [04-ai-recommend.jpg](screens/p2/04-ai-recommend.jpg) | AI 推荐页 | ⚠️ 未能验证角标（LLM 后端未配置，推荐流程走不通） |
| [05-lookhouse-apply.jpg](screens/p2/05-lookhouse-apply.jpg) | 看房申请列表 | ⚠️ 18086 库无申请数据，拒绝原因回显未能验证 |
| [06-list-empty-state.jpg](screens/p2/06-list-empty-state.jpg) | 列表空态组件 | ✅ 正常 |
| [07-user-manage.jpg](screens/p2/07-user-manage.jpg) | 用户管理（重置按钮、列表） | ✅ 正常 |

- **UI-17 实测**：userManage/列表页 GET 加载期间 `body > .el-loading-mask` 不存在（evaluate 验证 fullMask=false），全屏遮罩不再打断列表切换；写操作遮罩保留。
- **发现并修复的联调阻塞**：dev 代理透传浏览器 Origin（18087）被后端 CORS 白名单（默认仅 8080）拒绝返回 403 → `hrent-web/config/index.js` 代理统一改写 Origin 为后端地址（仅影响开发代理，生产同源部署不受影响）。

### 未能验证项（如实标注）

1. **Mock 支付成功页**：18086 后端 `POST /api/v2/payment/orders`（channel=MOCK）返回 `422 MOCK_PAY_NOT_CONFIGURED`，Mock 通道未配置，演示链路走不通 → 已写入 handoff 交 A/B 线处理；前端按钮与提示文案核对无回退。
2. **小程序端截图**（首页/搜索/详情/无图兜底/空态/AI 角标/拒绝原因）：本环境无微信开发者工具，全部标记「未能验证」，验证口径写入 handoff §3。
3. **拒绝原因 Web 回显**：18086 库无已拒绝申请数据，未能实测（第一轮代码已核对在位）。
4. 双端主链路全量回归（搜索→…→评价）：依赖可用后端数据，未能完整执行；已完成 Web 端可测部分。

