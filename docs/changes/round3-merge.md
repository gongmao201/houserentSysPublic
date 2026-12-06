# Round3 集成合并记录（B → C → A）

- 日期：2026-12-06
- 仓库：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\houserentSysPublicNo.85-master`
- 集成分支：`release/round3`
- 目标分支：`main`
- 最终 tag：`round3-done`

## 1. 基线与前置门槛

| 项 | 结果 |
| --- | --- |
| `main` 基线 | `e5d0f13`，tag `round2-done` 存在 |
| `git pull --ff-only` | 失败：本地 `main` 与 `origin/main`（`ecd61ed Initial commit`）分叉，不可快进；未强拉/未改写远端 |
| `github` fetch | 首次连接被重置；推送前重试成功 |
| A `feat/chat-mvp` | `cf3beed`，worktree `..\hrent-chat-mvp` |
| B `feat/layout-mvp` | `e30781b`，worktree `..\hrent-layout-mvp` |
| C `feat/preview3d-mvp` | `aba33a7`，worktree `..\hrent-preview3d` |
| 三线文档 | A/B/C 的 `docs/changes/*.md` 与各自 handoff 均齐全 |
| 三线独立构建 | A/B/C 分别 `mvn -o -q -DskipTests package -f hrent-api/pom.xml` 全部通过 |
| 迁移号段 | A=`V60,V61`；B=`V70`；C 无迁移；无重叠 |
| 文件所有权 | A=`chat/**` + `ChatModeration.vue`；B=`HouseResource*` + `pages/layout/**`；C=`hrent-preview3d/**` + `public/preview3d/**`；无交叉 |

门槛构建日志：`logs/round3-gate-chat-build.log`、`logs/round3-gate-layout-build.log`、`logs/round3-gate-preview3d-build.log`。

## 2. 合并顺序与冲突

从 `main` 创建 `release/round3`，所有合并均在集成分支完成，未直接在 `main` 改代码。

| 顺序 | 操作 | 合并提交 | 冲突 |
| --- | --- | --- | --- |
| 1 | `git merge --no-ff feat/layout-mvp` | `e5172a9` | 0 |
| 2 | `git merge --no-ff feat/preview3d-mvp` | `e0dbb39` | 0 |
| 3 | `git merge --no-ff feat/chat-mvp` | `ae79076` | 0 |
| 4 | 集成收口提交 | `6cd86ca` | — |

**冲突清单：空。** B 的 `HouseResource*`、A 的 `chat/**` / `ChatModeration.vue`、C 的 `hrent-preview3d/**` 未发生文件交叉。

合并后构建：`logs/round3-build-after-b.log`、`logs/round3-webbuild-after-c.log`、`logs/round3-build-after-a.log` 均通过。

## 3. 集成收口落地

### 3.1 页面与入口

`hrent-wechat/app.json` 新增：

- `pages/chat/list`
- `pages/chat/room`
- `pages/layout/editor/editor`
- `pages/preview3d/webview`（C 的 web-view 容器页）

说明：任务书写的是 `pages/chat/list/list`、`pages/chat/detail/detail`，A 分支实际文件为 `pages/chat/list`、`pages/chat/room`，无 `detail` 页。本次按实际 handoff/文件注册，未臆造不存在的页面；如产品确需独立详情页，应另立变更。

### 3.2 Web 管理端

- `hrent-web/src/router/index.js`：新增异步路由 `/v2/chat-moderation`（`name=chatModeration`，`meta.roles=[2]`，chunk `chat-moderation`）。
- `hrent-web/src/components/common/MyMenu.vue`：新增“内容审核”分组及“聊天纠纷审核”菜单项，仅管理员可见。

### 3.3 配置集中化

- `hrent-wechat/config/path.js`：补 `v2ChatConversations`、`v2ChatPrefix`、`v2ChatPoll`、`v2HouseLayoutPrefix`。
- `hrent-wechat/config/host.js`：补 `preview3d.develop/trial/release`，`features.preview3dEnabled=false`。
- `hrent-wechat/pages/layout/editor/api.js`：改用 `config/path.js`，不再硬编码 `api/v2/house/...`。
- `hrent-api/src/main/resources/application.yml`：`chat-enabled`、`layout-mvp-enabled`、`preview3d-enabled` 均以环境变量覆盖，默认 `false`。
- `.env.example`：补三个 `FEATURE_*`，均 `false`。
- 两套 nginx 配置补 `location ^~ /preview3d/ { try_files $uri /static/preview3d/index.html; }`，位置在 `/hrent/` 反代之前。

### 3.4 3D 静态产物

- 唯一源与发布副本统一为：`hrent-web/static/preview3d/index.html`（Vite `outDir` 直写，当前约 485.6 KB / gzip 126 KB）。
- `hrent-web/public/preview3d/` 已删除（webpack 只拷 `static/`，保留 public 副本会双份漂移）。
- 随 webpack `CopyWebpackPlugin` 输出到 `dist/static/preview3d/index.html`。
- 本地 H5 地址：`http://127.0.0.1:8888/hrent/web/static/preview3d/index.html`（`host.js` develop）。
- 已接入真实户型：容器页传 `?houseId=`，H5 请求 `GET /api/v2/house/{id}/layout` 生成 walls/rooms/doors/windows；未保存户型时显示“演示房”角标，不冒充真实数据。

## 4. 合并后验证

### 4.1 构建与启动

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 最终后端构建 | `mvn -o -q -DskipTests package` exit 0 | `logs/round3-build-final.log` |
| 最终 Web 构建 | exit 0，webpack 3.12.0；`app` 约 831 KB；新增 `chat-moderation` chunk 约 6.21 KB；`static/preview3d/index.html` 461 KB | `logs/round3-webbuild-final-committed.log` |
| 小程序编译 | 微信开发者工具 CLI `preview` 成功，TOTAL 669.0 KB，生成预览二维码 | `logs/round3-wechat-preview-abs.log` |
| 最终 jar 启动 | 空库 `house_rent_round3` 启动成功，健康检查 HTTP 200 | `logs/round3-final-start.out` |
| 静态检查 | 新增页面 JS `node --check`、JSON `ConvertFrom-Json` 全部通过 | 本轮命令输出 |

### 4.2 Flyway

- 空库：`house_rent_round3`，首次启动应用 26 个迁移，`now at version v70`（3.573s）。
- 第二次启动：`Schema house_rent_round3 is up to date. No migration necessary.`
- checksum 稳定：

| 版本 | 第一次 | 第二次 |
| --- | --- | --- |
| V60 | 1991503137 | 1991503137 |
| V61 | 1270506088 | 1270506088 |
| V70 | 367627180 | 367627180 |

### 4.3 功能验收

测试实例：`house_rent_chat`（已有 V61 + A 数据），临时置三个 flag `true`，端口 18097/19097；测试数据库仅用于验收，未进入仓库。

| 场景 | 结果 |
| --- | --- |
| 两账号建会话 | bob 对 `H-CHAT-DEMO-1` 建/取会话成功，`code=200` |
| 互发消息 | bob 发送普通消息成功；alice 可读取 |
| 敏感词占位 | “来做刷单返利，日赚500”入库并标记 `isFlagged=1/moderationStatus=REVIEW`；alice 侧显示“消息审核中，暂时无法查看”（`contentHidden=true`），bob 侧可见原文 |
| 管理端 | `disputes` 返回标记消息；`WARN` → `status=1` 后仍可发言；`MUTE TENANT` → `status=2`，bob 发送 `code=403`、alice 不受影响；`UNMUTE` → `status=0` 恢复；`CLOSE` → `status=4` 双方发送均 `code=403` |
| 哈希链 | 改库前 `status=OK`；手工改 `content` 后 `status=TAMPERED`、`tamperedCount=1` 且精确返回消息 id；恢复原文后重新 `OK` |
| 户型保存/重载 | `H-CHAT-DEMO-1` 保存 2 rooms / 8 walls / 1 door / 1 window / 1 comment；owner GET 重载数量一致；version 0→1 |
| 户型权限/并发 | 租客 PUT `code=403`；旧 version PUT `code=409` |
| 3D 滑块调光 | Chrome 无头实测：canvas 存在、60 fps；方位 135°→0°、高度 45°→80° 后左右墙明暗互换，滑块标签实时更新 | 

证据：`logs/round3-accept-chat-1.json`、`round3-accept-chat-2.json`、`round3-accept-chat-3.json`、`round3-accept-layout.json`、`round3-3d-result.json`、`round3-3d-default.png`、`round3-3d-az0-el80.png`。

### 4.4 禁址与红线扫描

- 扫描范围：`hrent-api/src`、`hrent-wechat`、`hrent-web/src`、`hrent-web/config`、`deploy`、`hrent-preview3d` 源文件；共 1,541 个文件。
- 命中 48 处 / 16 个文件，均为集中配置默认值（`application.yml` 的 env 默认、`config/host.js`、nginx 反代/容器 DNS、prometheus 配置）或历史文档/样式；本轮新增代码未引入新的散落硬编码。
- 聊天控制器仅含 `GET`/`POST`（`/conversations`、`/messages`、`/poll`、`/disputes`、`/verify`、`/moderate`），**无消息 update/delete 接口**。
- 新增文件与 diff 未发现密钥/凭证入库；测试 token、密码、日志均在 `logs/`（gitignored），未提交。
- 三个 feature flag 默认值均 `false`：`FEATURE_CHAT_ENABLED`、`FEATURE_LAYOUT_MVP_ENABLED`、`FEATURE_PREVIEW3D_ENABLED`。

## 5. 保存为 main

- `release/round3` 集成收口提交：`6cd86ca`。
- 合并方式：`git checkout main && git merge --no-ff release/round3`。
- tag：`round3-done`。
- **已推送 GitHub**：合并代码提交 `d82cc29` 与 tag `round3-done` 已上传；本文档的推送记录随后补推。
- `origin`（GitCode）未推送：其 `origin/main` 仍与本地历史分叉，需单独确定远端策略。

## 6. 风险与遗留

1. **已有 B-only 库的 Flyway 顺序风险（P1）**：`house_rent_layout` 已先应用 V70，再启动合并包时 Flyway 报 `Detected resolved migration not applied to database: 60/61`。从 `round2-done` 的 V50 基线升级时按 V60→V61→V70 正常；若任何环境曾单独应用过 B 的 V70，必须先做基线修复/重建，不能直接升级，也不建议用 `outOfOrder=true` 掩盖。
2. **GitCode 远端未同步（P1）**：`origin/main` 为 `ecd61ed Initial commit`，与本地 `main` 分叉；本轮只按授权推送 GitHub，`origin`（GitCode）未推送，需单独处理远端策略。
3. **3D 上线前置未完成（P1）**：真实 `web-view` 需要 https + ICP 备案域名、微信业务域名校验；`host.js` 的 trial/release 为空，`features.preview3dEnabled=false`。本轮只验证 Chrome 本地 H5 与静态路径，未做真机 web-view。
4. **部署运行时未验（P2）**：机器未安装 Nginx/Docker；nginx 只做配置审阅与路径匹配，未做 `nginx -t`/容器启动验证。
5. **页面命名偏差（P2）**：任务书的 `pages/chat/list/list`、`pages/chat/detail/detail` 与实际 A 线 `pages/chat/list`、`pages/chat/room` 不一致；已按实际注册，独立详情页未实现。
6. **3D 产物体积（P3）**：单文件 461 KB（gzip 约 117 KB），web-view 首载可接受；后续可拆包优化。
7. **构建噪声**：Web 构建会令 `hrent-web/src/styles/tokens.css` 显示行尾变更，已不纳入提交；未污染集成 commit。

## 7. 结论

B→C→A 三次 `--no-ff` 合并均 0 冲突；集成收口、后端/ Web/ 小程序编译、空库 Flyway 重放、聊天/户型/3D 功能验收均通过。`main` 合并与 `round3-done` 按本记录执行；远端推送待单独授权。
