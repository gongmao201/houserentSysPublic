# B 线 Handoff：户型图 MVP（feat/layout-mvp）

- 分支：`feat/layout-mvp`
- 基线：`c9cc8de`（B 线第二轮 tip）
- 代码提交：`045314e`；本 handoff 随文档提交
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-layout-mvp`
- 状态：B1/B3 已实测；B2 页面逻辑/保存重载已用 Node 页面 harness 验证；未做微信开发者工具实机
- 交付记录：`docs/changes/layout-mvp.md`

## 1. 合并前必须先处理基线

任务书写的是“第二轮合并后的 main（round2-done）”，但仓库实际：

- `git tag --list 'round2*'` 为空；
- `main` = `22618ca`（round1）；
- 主工作区在 `feat/ui-p2`（`68f636d`），且 `hrent-web/src/styles/tokens.css` 有未提交修改；
- `feat/perf-p2-integration` = `c9cc8de`、`feat/sec-p2-pay` = `a35c388`、`feat/ui-p2` = `68f636d` 均未合入 main。

本分支从 `c9cc8de` 建，因为它是 B 线第二轮最新 tip，包含 `HouseResourceService.getPublic` 和 SEC-11。**不要直接把这个分支当成“第二轮合并结果”**。合并方需先确认：

1. 先把 `feat/ui-p2`、`feat/sec-p2-pay`、`feat/perf-p2-integration` 合成第二轮集成分支/tag；或
2. 明确本轮只交付 B 线切片，按 `c9cc8de` 单独评审，后续再重放。

## 2. 本轮改动文件

后端（白名单内）：

- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/entity/HouseResource.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/dao/HouseResourceDao.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/HouseResourceService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/HouseResourceController.java`
- `hrent-api/src/main/resources/mapper/hrent/HouseResourceDao.xml`
- `hrent-api/src/main/resources/db/migration/V70__house_layout_json.sql`

前端（白名单内）：

- `hrent-wechat/pages/layout/editor/layout-model.js`
- `hrent-wechat/pages/layout/editor/api.js`
- `hrent-wechat/pages/layout/editor/editor.js`
- `hrent-wechat/pages/layout/editor/editor.wxml`
- `hrent-wechat/pages/layout/editor/editor.wxss`
- `hrent-wechat/pages/layout/editor/editor.json`

未改：聊天包、`app.json`、router、3D H5、部署、V60–V69。`docs/changes/layout-mvp.md`、本文件为新增记录。

## 3. 给集成/前端（C 线）的接口契约

### GET `/hrent/api/v2/house/{id}/layout`

- 已上架 `state=1`：公开可读；未上架：仅 `create_by` 房东或 `role=2` 管理员。
- 软删/不存在：HTTP 200，`code=404`。
- 成功：HTTP 200，`code=200`，`data={version, layout}`。
- 公开读会删除 `comments[].author`；owner/admin 保留。
- `layout` 可能为 `null`（未编辑过）或对象。

### PUT `/hrent/api/v2/house/{id}/layout`

- 仅房东/管理员；其他角色 `code=403`。
- body：`{"version": 3, "layout": {...}}`；`version` 是数据库乐观锁版本，不是 layout 内部的 `version`。
- 成功：`code=200`，`data={version: 4, layout: ...}`。
- 旧版本：`code=409`；软删/不存在：`code=404`。
- 校验失败：`code=400`（对象/大小/深度/数量/version）。
- **HTTP 始终 200**（平台 v2 契约）；调用方必须读 `code`。

### 服务端限制

- 序列化后 UTF-8 `<= 65,535 bytes`（TEXT 上限；文案写 64KB）。
- 深度 `<=8`。
- `walls<=200`、`doors<=50`、`windows<=50`、`rooms<=50`。
- 不做几何全量校验。

## 4. 必须手动补的页面注册

本分支**没有改** `hrent-wechat/app.json`。集成时在 `pages` 中加入：

```json
"pages/layout/editor/editor"
```

页面参数：

```text
/pages/layout/editor/editor?houseId=P2H_PUB_ON&baseUrl=http://127.0.0.1:18091/hrent/
```

`baseUrl` 可省略，默认 `app.globalData.baseUrl`；token 取 `wx.getStorageSync('token')`。未登录可读已上架房源，但不能保存。

临时验证已做并还原：加入后 `pages` 20→21，6 个页面文件存在；`git diff app.json` 为空。**提交前不要再把 app.json 带入。**

## 5. 需要 A 线（聊天/支付）注意

1. 本轮没有改聊天包、`app.json`、router；A 线聊天页面注册不会被本分支影响。
2. 本分支只新增 `HouseResource` 的 `version/layoutJson` 字段和 `/api/v2/house/**` controller；不改变现有 `/houseResource/**` 的 save/delete 行为。
3. 普通房源 `insert/update` 不写 `layout_json/version`，不会覆盖户型；如果 A 线以后改 `HouseResource` 的通用保存 SQL，不要顺手把 `layout_json` 加进去。
4. `V70` 只占 V70；A 线如也用 V70，必须重排并全库重跑。

## 6. 需要 C 线（3D/前端）注意

1. 3D 预览不要读 `HouseResource` 普通列表/详情里的 `layoutJson`；本分支故意不在 `houseResourceCols` 查 `layout_json`，只通过 `GET /api/v2/house/{id}/layout` 读。
2. 公开读没有 `comments[].author`；3D 场景不要依赖作者字段。
3. 户型坐标单位是 `cm`，`grid.snap=50`，`bounds=[0,0,2000,2000]`；墙是 `from/to` 线段，不是多边形。
4. 本分支不做 3D、不引 Three.js、不做 PBR/贴图/CSG/室内 mapping；C 线如要联动，另立分支读同一 JSON。

## 7. 冲突热点

| 文件 | 风险 | 建议 |
| --- | --- | --- |
| `HouseResource.java` | A/C 线也可能加字段 | 保留 `version/layoutJson`，不要回退 |
| `HouseResourceDao.xml` | 普通列 SQL 被其他线改 | 保留 `getLayoutMeta`/`updateLayoutIfVersion`，不要把 `layout_json` 加进 `houseResourceCols` |
| `HouseResourceController.java` | 文件末尾内嵌 `LayoutApiController` | 合并时保留 `/api/v2/house` 路由；不要把它移到 `api.v2` 包（异常处理 basePackages 不同） |
| `app.json` | 本分支未改 | 集成时手动加页面；不要从本分支合并 app.json |
| `V70__house_layout_json.sql` | Flyway 版本冲突 | 与 A/C 线协调 V70；如冲突重排并全库重跑 |

## 8. 未验证/环境限制

1. **微信开发者工具未打开**：本机未找到 `cli.bat`；没有真机/模拟器截图、WXML 视觉走查、真实触摸事件验证。
2. **页面 harness 的边界**：Node harness 用 `wx` 桩和真实 `editor.js`，验证了事件→model→API→重载；canvas 绘制函数只被调用，未做像素级检查。
3. **18092 未起服务**：小程序编辑器无 Web 端口；如果答辩需要浏览器预览，需要另做 H5 壳或静态代理，不在本轮范围。
4. **Redis**：本机已用 `D:\Redis` 临时目录启动 6379，DB5 写入探针成功；未验证多实例/持久化。布局接口本身不依赖 Redis。
5. **64KB 边界**：实际 65,535 bytes（TEXT 上限），不是严格 64KiB。
6. **几何**：重叠房间、墙重合、门窗越界不拦；只保结构/上限。
7. **权限**：v2 是 HTTP 200 + `code`；验收脚本不要按 HTTP 403/409 断言。

## 9. 证据与复跑

| 证据 | 位置 |
| --- | --- |
| 编译 jar | `hrent-layout-mvp/hrent-api/target/hrent-0.0.1-SNAPSHOT.jar` |
| 后端日志/健康 | `%TEMP%\hrent-layout-run\app.out`；`http://127.0.0.1:19095/actuator/health` |
| 最终 owner/public GET | `%TEMP%\hrent-layout-run\layout-final-owner.json`、`layout-final-public.json` |
| 早期保存 payload | `%TEMP%\hrent-layout-run\layout-put.json` |
| token | `%TEMP%\hrent-layout-run\admin.token`、`tenant.token`、`landlord.token` |
| 页面 harness | `%TEMP%\hrent-layout-run\editor-harness.js` |
| 隔离库 | `house_rent_layout`，Flyway 70 |

复跑：

```powershell
mvn -o -q -DskipTests package -f hrent-api/pom.xml
node "$env:TEMP\hrent-layout-run\editor-harness.js"
```

若 harness 已丢，按 `docs/changes/layout-mvp.md` §2.5 的流程重写：`wx` 桩 + 真实 `editor.js`，至少覆盖画两房间、门窗、留言、撤销/重做、删墙级联、保存/重载。

## 10. 建议合并顺序

1. 先确认第二轮集成分支/tag（当前不存在）。
2. 合并本分支代码（不要带 `app.json`）。
3. 在集成环境手动加 `pages/layout/editor/editor`。
4. 用 DevTools 打开 `P2H_PUB_ON`，保存一次并重载，确认 canvas 视觉与触摸。
5. 用租客 token 调 PUT 确认 403；用旧 version 确认 409；用大 payload/深嵌套确认 400。
6. 最后再决定是否把 V70 与 A/C 线迁移版本统一重排。
