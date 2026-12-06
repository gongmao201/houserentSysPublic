# C 线第二轮交接（feat/ui-p2）：待人工确认项与跨线协作点

基线 tag `round1-done`。第一轮交接见 `docs/changes/ui-handoff.md`（其中跨线契约仍然有效，本文只列增量）。

## 1. 待人工确认的删除操作（UI-11，红线：本线不删）

清单全文在 `docs/changes/ui-p2.md` 批次 D。确认后执行：

```powershell
git rm -r hrent-wechat/images/button hrent-wechat/images/icon/state hrent-wechat/pages/logs hrent-wechat/weui_dist hrent-wechat/miniprogram
git rm hrent-wechat/images/icon/icon_apply.png hrent-wechat/images/icon/icon_apply_select.png
# 并在 .gitignore 追加：
#   hrent-wechat/weui_dist/
#   hrent-wechat/miniprogram/
```

注意：`hrent-wechat/dist/`（iView weapp）**不可删**——myInfo/collection/search/houseInfo 等 5 页仍 `require('../../dist/base/index')` 使用 `$Toast/$Message`。

## 2. 需要其他线配合

| 项 | 需要谁 | 说明 |
|---|---|---|
| `design/tokens.json` + `scripts/build-tokens.js` 同步 | 掌握 design/ 的人（建议 A 线或人工） | 本轮又给 `hrent-wechat/styles/tokens.wxss` 新增 5 个令牌（`--brand-danger/--text-inverse/--text-subtle/--text-body/--border-hairline`），第一轮还加过 `--brand-warm` 等 3 个。`npm run tokens` 会覆盖丢失，**必须回填 tokens.json**。Web 侧 tokens.css 由脚本生成、内容一致，无冲突。 |
| iView dist 迁移 | B 线或后续迭代 | 把 5 个页面的 `$Toast/$Message` 迁到 Vant/原生 API 后，才能删 `hrent-wechat/dist/`（瘦身清单 #7 的前置）。 |
| 后端问题 | A/B 线 | ① **18086 实例 Mock 支付通道未配置**：`POST /api/v2/payment/orders`（channel=MOCK）返回 `422 MOCK_PAY_NOT_CONFIGURED`，管理端「模拟支付（走签名回调）」演示链路走不通，请掌握该实例配置的人开启 MOCK 通道。② 其余第一轮遗留项见 ui-handoff.md §1，口径不变。 |
| 后端 CORS 白名单 | 部署负责人 | 默认 `HRENT_CORS_ORIGINS` 只含 8080；各线用非 8080 dev 端口直连后端会被 403。本轮已在 `hrent-web/config/index.js` dev 代理统一改写 Origin 解决（前端侧），后端无需改动，但知悉此行为差异。 |

## 3. 小程序验证清单（本环境无微信开发者工具，需人工编译确认）

1. 编译通过，路由列表无 `pages/logs/logs`；
2. app.json tabBar 精简后（custom:true 仅保留 pagePath+text）自定义 tabBar 正常渲染、图标不缺；
3. 首页/搜索/收藏/AI 推荐/看过的/正在租/处理申请各页：无图房源显示统一插画（非文字「暂无图片」）；
4. 搜索页房源卡标题 28rpx、副文 24rpx 灰；
5. 协议页正文、消息页按钮颜色无异常（token 化后）。

## 4. 本轮回归口径（Web 已自动验证部分见 ui-p2.md 批次 E）

- 列表页（GET）切换不再出现全屏遮罩，页面局部 loading 承接——**重点验证 v2 五个页面**（本轮补了 instanceJson 的 UI-17 遗漏，第一轮只改了 form 实例）。
- FundManage：模拟支付/退款/模拟签署连点只发一次请求，按钮有 loading。
- 第一轮验收口径（ui-handoff.md §3）全部不回退：暖橙 #FF7A45、卡片描边、空态组件、字体栈、AI 角标、拒绝原因、Mock 支付提示文案。
