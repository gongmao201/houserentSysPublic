# C 线 handoff（preview3d-mvp）

## 1. web-view 域名需求（集成阶段，人工执行）

小程序端承载方式按审查文档 §7.3：`<web-view>` 内嵌 H5。上线前需要：

- 一个 **https + ICP 备案** 的域名（或复用现有 hrent-web 线上域名），路径指向 preview3d 产物（如 `https://<域名>/preview3d/`）。
- 微信公众平台 → 开发管理 → **业务域名** 添加该域名，并上传校验文件。
- nginx/deploy 配置增加对应 location（本线红线未改部署文件）。
- Feature flag `FEATURE_PREVIEW3D_ENABLED` 默认 `false`，入口开启与关闭由集成阶段统一控制。

## 2. 静态产物发布路径（二选一）

- A：将 `hrent-web/public/preview3d/` 复制为 `hrent-web/static/preview3d/`，随现有 webpack 构建进 dist（本线不改 `build/**`，需人工执行或加发布脚本）。
- B：nginx 独立托管 `public/preview3d/`（与 web-view 域名方案天然配套）。

## 3. 入口注册

- 本轮三条线统一不改 `app.json` / router。需要入口时由集成阶段一次性添加：
  - 小程序：房源详情页加「3D 预览」cell → web-view 页（需新页面注册）。
  - Web 管理端：可选在房源列表操作列加预览链接（新路由）。

## 4. 与 B 线（户型图）的衔接点

- 本线**未读** B 的 layout JSON。接入时：§7.2 schema 的 `walls[]`（起终点+高度）可直接映射为 `room.js` 中 `BoxGeometry` 的 size/position/rotation——`createRoom()` 已将尺寸参数化为 `ROOM` 常量，替换为逐墙生成约 30 行改动。
- 门窗洞口、CSG、贴图流水线仍属后续素材线（§7.3 W7–8），本线未做也不应顺带做。

## 5. 与 A 线（聊天）

- 无耦合，无需求。

## 6. 发现的 A/B 线问题

- 无（本线未接触 A/B 代码面）。

## 7. 基线提醒

- `round2-done` tag 缺失（第二轮三线 `feat/ui-p2`、`feat/perf-p2-integration`、`feat/sec-p2-pay` 尚未合并）。集成负责人需先完成第二轮合并打 tag，再处理本线 rebase。
