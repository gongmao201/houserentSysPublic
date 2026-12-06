# B 线阶段三最小切片：户型图 2D 编辑器与 layout 存储

- 分支：`feat/layout-mvp`
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-layout-mvp`（独立 worktree）
- 基线：`c9cc8de`（B 线第二轮 tip，`feat/perf-p2-integration`）
- 代码提交：`045314e`（本文档随分支文档提交）
- 隔离：MySQL schema `house_rent_layout` / Redis DB 5 / 后端 `18091` / 管理端口 `19095`
- 验证环境：Windows 11 / JDK 17.0.14 / Maven 3.9.16（离线仓）/ MySQL 8.0 / Node 22.23.2
- 完成时间：2026-12-06

> 基线偏差：任务书写“第二轮合并后的 main（round2-done）”，但仓库没有 `round2-done` tag，也没有第二轮集成分支；`main` 仍为 `22618ca`，主工作区在 `feat/ui-p2`（`68f636d`）。为不伪造 tag，本 worktree 从 B 线第二轮最新 tip `c9cc8de` 创建。合并前必须由集成分支确认基线，见 handoff。

## 0. 完成度

| 项 | 状态 | 说明 |
| --- | --- | --- |
| B1 存储与接口 | ✅ | V70、实体/Dao/Service、GET/PUT、权限、CAS、服务端限制均完成 |
| B2 2D 网格编辑器 | ✅（逻辑/页面 harness） | 小程序原生 canvas 2D 页面、工具栏、门窗、留言、撤销/重做、保存/重载 |
| B2 微信开发者工具实机 | ⚠️ 未做 | 本机未找到微信开发者工具 CLI；用 Node 页面 harness 驱动真实 `editor.js` 验证 |
| B3 验收自查 | ✅ | 两房间保存/重载、403/409/400、撤销/重做、级联删除均有结果 |
| app.json 临时注册 | ✅ 已还原 | 临时把 `pages/layout/editor/editor` 加入 `pages`，验证后恢复，`git diff app.json` 为空 |
| 编辑器前端 18092 | ⚠️ 未起服务 | 小程序编辑器本身无 Web 端口；本机无 DevTools。见 §6 |
| docs/handoff | ✅ | 本文件 + `docs/changes/layout-mvp-handoff.md` |

## 1. 后端 B1

### 1.1 存储

- `V70__house_layout_json.sql`
  - 幂等补 `hrent_house_resource.layout_json TEXT NULL`。
  - `version` 列实际由 `V22__house_resource_version.sql` 提供；V70 用 `information_schema` + `PREPARE` 做幂等兜底，缺列时补 `INT NOT NULL DEFAULT 0`。
  - 已应用：`flyway_schema_history` 最新 `version=70, success=1`；实际列类型 `layout_json=text NULL`、`version=int NOT NULL DEFAULT 0`。
- `HouseResource`
  - 新增 `Integer version`、`String layoutJson`。
- `HouseResourceDao` / `HouseResourceDao.xml`
  - `getLayoutMeta(id)`：只查 `id/state/del_flag/create_by/version/layout_json`，不加载图片/标签。
  - `updateLayoutIfVersion(id, version, layoutJson, updateBy)`：
    `SET layout_json=?, version=version+1, update_by=?, update_time=NOW() WHERE id=? AND version=? AND del_flag=0`。
  - `resultMap` 映射 `version/layout_json`；普通 `houseResourceCols` 只加 `version`，**不**加 `layout_json`，避免列表查询放大。
  - `insert/update` 不写 `layout_json/version`，普通房源编辑不会覆盖户型或版本。

### 1.2 接口

文件：`HouseResourceController.java` 内嵌 `LayoutApiController`，映射 `/api/v2/house`。

| 方法 | 路径 | 权限 | 行为 |
| --- | --- | --- | --- |
| GET | `/{id}/layout` | 已上架 `state=1` 公开；未上架仅房东/管理员 | 返回 `{code,message,data:{version,layout},traceId}`；软删/不存在 404 |
| PUT | `/{id}/layout` | 仅房东/管理员 | body `{version,layout}`；CAS 成功版本 +1；冲突 409；软删/不存在 404 |

- 公开读（已上架且当前用户不是房东/管理员）会删除 `comments[].author`；房东/管理员保留完整留言作者。
- 权限判定：`role==2` 管理员，或 `create_by == 当前用户 id`。
- 响应沿用平台 v2 契约：**HTTP 200，业务结果放 `code`**（200/400/403/404/409/500），未改成 HTTP 状态码。
- `layout` 允许为 `null`（清空），也允许 `{}`。

### 1.3 服务端校验

| 校验 | 实现 | 返回 |
| --- | --- | --- |
| JSON 可解析/对象 | `ObjectMapper` + `layout.isObject()` | 400 |
| 大小 | 序列化后 UTF-8 字节数 `<= 65,535`（MySQL TEXT 上限；对外文案“64KB”） | 400 |
| 层级深度 | 递归 `depth <= 8` | 400 |
| 数量 | `walls<=200`、`doors<=50`、`windows<=50`、`rooms<=50` | 400 |
| 版本 | `version` 非负整数 | 400 |

> `TEXT` 最大 65,535 bytes，因此实际边界是 65,535 而非严格 64×1024=65,536；差 1 byte，见风险。

### 1.4 编译与启动

- `mvn -o -q -DskipTests package -f hrent-api/pom.xml`：`EXIT=0`。
- 启动参数（隔离）：
  - `DB_URL=jdbc:mysql://127.0.0.1:3306/house_rent_layout?...`
  - `DB_USERNAME=root` / `DB_PASSWORD=123456`
  - `REDIS_DATABASE=5`、`HRENT_PORT=18091`、`MANAGEMENT_PORT=19095`
  - `TOKEN_SECRET=layout-mvp-local-secret-32bytes!!`、`TOKEN_REQUIRE_SECRET=true`
  - `--spring.profiles.active=dev`
- 健康检查：`http://127.0.0.1:19095/actuator/health` = `UP`。
- 隔离 Redis：`D:\Redis\redis-server.exe` 使用临时 dir/dbfilename 启动在 `6379`，`SELECT 5` 写入 `hrent:layout:probe=ok` 成功；本应用 `REDIS_DATABASE=5`。布局接口本身不依赖 Redis。

## 2. 前端 B2

### 2.1 文件

- `hrent-wechat/pages/layout/editor/layout-model.js`：纯 JS 模型，无 `wx` 依赖。
- `hrent-wechat/pages/layout/editor/api.js`：`GET/PUT` 封装，页面 query `baseUrl` 可覆盖，默认 `app.globalData.baseUrl`。
- `hrent-wechat/pages/layout/editor/editor.js`：canvas 2D、事件、工具栏、保存/重载。
- `editor.wxml` / `editor.wxss` / `editor.json`：页面结构/样式/配置。
- 未引第三方 UI 库，未改 `app.json`、router、聊天包、3D H5。

### 2.2 交互

- 坐标系：`cm`，`grid.snap=50`（0.5m），`bounds=[0,0,2000,2000]`；画布按容器自适应缩放。
- 工具栏：选择 / 画墙 / 门 / 窗 / 删除 / 留言，另有撤销、重做、重载、保存。
- 画房间：拖拽矩形，松手按吸附后的两个对角点生成 4 条墙 + 1 个房间；最小 0.5m×0.5m。
- 门窗：门/窗宽度档 90/120cm；先点选墙（或直接点墙），再点墙上的位置；洞口 offset 按投影并夹在墙长内。
- 删除：点选墙/门/窗/房间/留言；删墙时级联删除该墙上的 `doors/windows`。
- 留言：点击画布打开输入框，确认后写入 `comments[]`，随整包 `layout` 保存。
- 撤销/重做：`LayoutHistory` 固定容量快照；保存/重载后初始化新历史。
- 保存：`PUT /api/v2/house/{id}/layout`，body `{version, layout}`；成功后更新本地 version。
- 重载：`GET /api/v2/house/{id}/layout`，替换本地 layout 与 version。

### 2.3 JSON 结构

严格按审查文档 §7.2：

```json
{
  "version": 1,
  "grid": { "unit": "cm", "snap": 50, "bounds": [0, 0, 2000, 2000] },
  "walls": [],
  "doors": [],
  "windows": [],
  "rooms": [],
  "comments": []
}
```

外墙/内墙均用 `{id, from:[x,y], to:[x,y], thickness, height}`；门 `{id, wallId, offset, width, height, swing}`；窗 `{id, wallId, offset, width, height, sill}`；房间 `{id, name, polygon, floor}`；留言 `{id, position:[x,y], height, author, text, createdAt}`。服务端只做结构/数量/深度限制，不做几何全量校验。

### 2.4 页面注册（handoff）

提交前 `app.json` 未改。临时验证时执行过：

1. 备份 `app.json`。
2. 在 `pages` 末尾加入 `"pages/layout/editor/editor"`，页面数 20→21，6 个页面文件均存在。
3. 恢复备份；`git diff --exit-code -- app.json` 退出码 0。

集成时需要手动把该路径加入 `app.json` 的 `pages`（或由 router 配置生成），否则页面无法打开。

### 2.5 前端验证结果

- Node 模型测试（临时脚本，不提交到小程序包）：`LAYOUT_MODEL_TESTS=PASS`。
  - 覆盖：吸附、两房间、门/窗、级联删除、hitTest、撤销/重做、留言删除。
- 页面级 harness（临时脚本，加载真实 `editor.js`，用 `wx` 桩访问 18091）：
  - `INITIAL_LOAD version=2 walls=0`
  - `SAVE version=3 status=已保存，版本 v3`
  - `RELOAD version=3 walls=8 rooms=2 doors=1 windows=1 comments=1`
  - `PAGE_HARNESS=PASS`
  - 该 harness 通过真实页面事件完成：画两房间 → 放门 → 放窗 → 加留言 → 撤销/重做 → 删墙级联 → 保存 → 重载，并断言重载 layout 与保存前深比较一致。
- **未做**：微信开发者工具打开页面、真机/模拟器截图、WXML 视觉走查。本机未找到 DevTools CLI；页面 harness 不能替代视觉验收。

## 3. B3 验收自查

隔离库 `house_rent_layout`，测试房源：

| id | 条件 | 用途 |
| --- | --- | --- |
| `P2H_PUB_ON` | `state=1/del=0/create_by=1` | 公开读、保存/重载、冲突 |
| `P2H_PUB_OFF` | `state=0/del=0/create_by=P2U_LANDLORD` | 未上架权限 |
| `P2H_PUB_DEL` | `del=1` | 404 |

| 验收项 | 结果 |
| --- | --- |
| 两房间 + 一门一窗 + 一留言保存后重读 | `P2H_PUB_ON` version 3：8 walls / 2 rooms / 1 door / 1 window / 1 comment；owner GET 与保存 payload 深比较一致 |
| 公开读作者过滤 | 公开 GET 200，`comments[0]` 无 `author`；admin/owner GET 200，`author=true` |
| 非房东 PUT | 租客 PUT `P2H_PUB_ON` → `code=403`，版本不变 |
| 未上架 GET | 房东 `code=200`；租客/无 token `code=403`；管理员 `code=200` |
| 软删/不存在 | `code=404` |
| 版本冲突 | 当前 version=3，旧 version=2 PUT → `code=409`，版本仍为 3 |
| 64KB | 66,189 bytes payload → `code=400`“layout 不能超过 64KB” |
| 深度 | 9 层嵌套 → `code=400`“布局层级不能超过 8 层” |
| 数量 | walls=201 / doors=51 / windows=51 / rooms=51 → 分别 `code=400` |
| 近边界 | 60,000 bytes `meta` 保存/读取成功（version 0→1，读回长度 60,000），再清空 version 2 |
| 撤销/重做 | 模型测试 + 页面 harness 均通过 |
| 删墙级联 | 模型测试 + 页面 harness：删上墙后 door=0、window=1；撤销恢复 door=1 |
| app.json 还原 | `git diff app.json` 为空 |

证据位置：`%TEMP%\hrent-layout-run\`（`layout-final-owner.json`、`layout-final-public.json`、`app.out`、token 文件、harness 脚本）；隔离库 `house_rent_layout`。

## 4. 风险

1. **基线偏差**：无 `round2-done` tag，本分支基于 `c9cc8de`。合并前必须确认是否先同步主仓 `feat/ui-p2`/`main` 的第二轮集成分支；直接合并可能漏掉 `68f636d` 的 UI 改动。
2. **未实机**：没有微信开发者工具/真机验证；canvas 2D 的视觉、触摸坐标、WXML 布局只在 Node harness + 代码审查层面验证。上线前至少用 DevTools 打开一次并保存/重载。
3. **`app.json` 未提交**：页面路径没有进入分支（按任务要求提交前还原）。集成时必须手动注册，否则页面不可达。
4. **64KB 边界**：实际为 65,535 bytes（TEXT 上限），与严格 64KiB 差 1 byte。
5. **权限语义**：v2 用 HTTP 200 + 业务 `code`，不是 HTTP 403/409/400。前端/测试必须读 `code`；若验收脚本按 HTTP 状态码断言会误判。
6. **并发**：CAS 只保证 layout 写入乐观锁；普通房源编辑（`save/update`）不碰 version，二者不会互相触发 409，但也不会保护房源其他字段的并发。
7. **几何**：不做全量几何校验；重叠房间、墙重合、门窗越界等由前端/产品约束，服务端只保结构和上限。
8. **Redis**：布局接口不依赖 Redis；本机 Redis 已用隔离目录启动，但未验证多实例/持久化策略；合并环境需确认 `REDIS_DATABASE=5` 不与 A/C 线冲突。
9. **18092**：本轮没起 Web 服务。小程序编辑器是原生页面，不需要 18092；如答辩需要浏览器预览，需要另做 H5 壳/代理（见 handoff）。

## 5. 复现

```powershell
# 后端编译
mvn -o -q -DskipTests package -f hrent-api/pom.xml

# 启动（示例，实际使用隔离 DB/Redis/端口）
java -jar hrent-api/target/hrent-0.0.1-SNAPSHOT.jar `
  --spring.profiles.active=dev
# 环境变量见 §1.4

# 页面 harness（临时脚本，不在仓库内）
node "$env:TEMP\hrent-layout-run\editor-harness.js"
```

前端页面路径：`hrent-wechat/pages/layout/editor/editor`；打开参数示例：

`/pages/layout/editor/editor?houseId=P2H_PUB_ON&baseUrl=http://127.0.0.1:18091/hrent/`
