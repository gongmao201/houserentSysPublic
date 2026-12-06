# C 线交接：跨线契约、验收口径与联调注意事项

分支 `feat/ui-ux` @ 基线 63c5cf6。合并顺序建议：A 线（后端）→ C 线 → B 线（AI，依赖 A 线字段）。

## 1. 跨线契约（需要后端/其他线保证）

### 1.1 rejectReason（批次 C）
- `POST /applyRent/{id}/reject`：body `{ "rejectReason": "..." }`，1-100 字必填（前端已强制，后端需二次校验）。
- 看房申请拒绝走现有 `applyView/save`：body `{ id, state: 3, rejectReason }`。
  - ⚠️ 提示词包写「state=2」，但代码现状 VIEW_STATUS 中 2=房东另选时间、3=已拒绝，前端按 **state=3** 提交拒绝。请 A 线确认 ApplyView 实体/表加 `rejectReason` 列时按此口径。
- 查询回显：`applyView/findPage`、`applyRent/findPage`（小程序）与 Web 对应接口需在列表/详情 VO 中带出 `rejectReason`。前端对 `null`（历史数据）已兼容不显示。
- Web `LookHouseApply` 原拒绝写 `remake` 字段，本次改传 `rejectReason`；若后端只存 `remake`，请 A 线做字段映射或两者都落。

### 1.2 aiGenerated（批次 B）
- AI 推荐/理由/话术接口响应体（data 层）带 `aiGenerated: true`。
- 前端合规优先：字段缺失时**仍然渲染**角标。后端上线该字段即可，无需前端改动。

### 1.3 申请人姓名/电话（批次 E3）
- 小程序看房申请列表（`applyView/findPage`）期望字段：`applyUserName` 或 `applyUser.name`、`applyUserPhone` 或 `applyUser.phone`。
- Web 已有 `applyUserName` 用法，请 A 线统一补齐小程序侧同款字段。

### 1.4 AI 推荐封面（批次 E4）
- `ai/recommend/houses` 列表项期望带 `coverUrl` 或 `picList[]`（含 `url`）。缺失时前端显示占位插画，不报错。

### 1.5 报修多状态过滤（批次 E2-7）
- 前端「进行中」tab 需要 `status=ACCEPTED,ON_SITE` 组合过滤；当前 `v2/repair/mine` 仅支持单状态，前端临时用「拉全量+本地过滤」兜底。
- 建议 A 线：`status` 支持逗号分隔多值（`r.status in (...)`），届时前端改回单请求（`repair/list.js` 中已注释标记）。

## 2. 白名单外遗留项（未动，需人工裁决）

| 项 | 说明 |
|---|---|
| `design/tokens.json` + `scripts/build-tokens.js` | 批次 D2 直接改了生成的 `hrent-wechat/styles/tokens.wxss`（新增 `--brand-warm`、`--app-space-7`、`--bg-page` 改值）。下次任何人跑 `npm run tokens` 会覆盖丢失，**必须先把这些令牌补进 tokens.json 与生成脚本**。 |
| `hrent-web/src/network/index.js` | 批次 C 改了 `rejectRentApply(id, rejectReason)` 签名，属白名单内（src/**），仅提示 B 线若并行改过该文件需合并。 |
| 消息删除接口 | 小程序沿用既有 `api.remove('message/delete?id=')`，未在 path.js 新增常量（保持最小改动）。 |

## 3. 验收口径（逐条可测）

1. **UI-02**：租客提交看房/租房申请 → 房东消息中心收到站内信；控制台无 `$network undefined`。
2. **UI-03/04**：预约弹窗日期只能选今天~+90 天；租期只能选今天~+5 年；默认开始日期 `yyyy-MM-dd` 补零。
3. **UI-14**：连点确定只发一次 POST；请求期间按钮置灰「提交中…」。
4. **SEC-16**：`npm run build` 后 dist 无 `.js.map`。
5. **CMP-01**：AI 结果（小程序推荐卡/Web 推荐卡/话术面板/分派面板）均显示 `〖AI生成内容〗`；删掉 aiGenerated 字段仍显示。
6. **UI-08**：双端拒绝必填原因（≤100 字、计数器）；租客端列表+详情可见原因；历史 null 数据不显示不报错。
7. **D 系列**：搜索页无遗留字体/!important；首页左右卡+Banner+滚动折叠；我的页安心租卡；账单/报修状态 tag 带图标；报修 FAB 圆形；空态 11 处全部为插画组件。
8. **E 系列**：筛选 chips 可单独 × 删除并刷新；「清空」直接刷新；报修五组 tab；押金按钮「登记」语义+说明行；账单详情三步流程条；未登录进我的页无弹窗；退出登录清 token 回首页。

## 4. 联调注意事项

- 小程序无自动化构建，请在微信开发者工具中编译 `hrent-wechat/`，重点看：
  - 新组件 `components/empty-state` 的 12 处 `usingComponents` 相对路径；
  - `custom-tab-bar/index.wxss` 改用 CSS 变量后，确认基础库版本 ≥2.10（tokens.wxss 需在 app.wxss 全局引入才生效，若 tab 颜色失效请回退该文件）。
- Web 端 `AiSuggestionPanel` 角标位于 result slot 之后，若调用方 slot 内容有固定高度容器，注意视觉间距。
- 后端未上线 `rejectReason` 前的过渡：前端照常提交该字段，后端忽略即等价于旧行为（拒绝仍生效，仅原因不落库），可分步合并。
- 报修「进行中」tab 在数据量大时本地过滤会有分页空洞，属已知兜底，待 1.5 后端能力就绪后消除。

## 5. 验证记录

- 小程序 14+4 个改动 JS：`node --check`（ESM 模式）全部通过。
- Web 构建：`npm run build` **两次均通过**（批次 A-E 后一次、批次 F 后一次，exit 0，Build complete）。
  产物中无任何 `.js.map`/`.css.map`（SEC-16 生效）。
- JSON 配置（页面 json/app.json）：语法校验通过；PowerShell 重写引入的 BOM 已清除。
- 小程序请在微信开发者工具中做最终编译确认（本环境无小程序 CLI）。
