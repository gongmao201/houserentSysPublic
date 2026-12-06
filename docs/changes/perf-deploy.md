# B 线改造记录：后端性能 / 部署 / 上传链路

- 分支：`feat/perf-deploy`
- 基线：`63c5cf6`
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-perf`（独立 worktree，主仓库未改动）
- 验证环境：Windows 11 / JDK 17.0.14 / Maven 3.9.16（本地离线仓）/ MySQL 8.0.41 / Redis 未启动（应用自动降级）/ Docker 未安装
- 提交数：9（M1–M7 各 1 个 + 施工中发现问题的 2 个修复提交）

> **事实源说明**：提示词包指定的《houserentSysPublic_审查改进文档.md》在仓库、附件与工作区中均不存在（`git ls-files` 与全盘文件名检索均无结果）。本记录按提示词包第四节 M1–M7 的细则和现有代码实际内容执行，行号以实际文件为准；提示词包中的示例 Dockerfile/compose 未直接照抄，均按仓库实际路径、端口与构建方式重写。

## 0. 提交清单与构建基线

| commit | 任务 | 内容 |
| --- | --- | --- |
| `400ccfe` | PERF-01 | 房源列表图片/标签改批量回填，消除 N+1 |
| `ffd27b2` | PERF-02 | 房源分页查询补 LIMIT，count 条件与列表对齐 |
| `5b2ae4d` | CONC-04 | HikariCP 连接池参数对齐生产基线 |
| `7a205cc` | DEP-01/02 | 容器化四件套 + `.env.example` 全量变量 |
| `645ea01` | CMP-02 | 图片内容安全审核：上传登记、异步检测、回调与列表占位 |
| `c29fc0d` | SEC-14/15 | 上传魔数校验，删除零引用 `FileUpLoadUtils` |
| `a895e65` | CMP-04 | AI 日预算、降级率、429 持续告警 |
| `1b64b7d` | CMP-02 fix | `PicAuditDao` 移到 `api.dao`，匹配 `@MapperScan` 单层扫描 |
| `19aa3cf` | PERF-02 fix | 修复 `describe` 过滤列名引用错误导致的 500 |

构建命令（离线）：

```powershell
$env:JAVA_HOME='D:\java\jdk-17.0.14'
& 'C:\Users\Administrator\Desktop\.m2\apache-maven-3.9.16\bin\mvn.cmd' -o -Dtest=FileServiceTest `
  -f 'C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-perf\hrent-api\pom.xml' package
```

结果：`EXIT=0`；产出 `hrent-api/target/hrent-0.0.1-SNAPSHOT.jar`（50,057,076 字节）。

运行基线（隔离库 `house_rent_perf`，端口 18082 / 管理 19090）：

- Flyway 校验 20 条迁移，`Current version: 30`，`Schema is up to date`。
- `/actuator/health` 返回 `{"status":"UP","groups":["liveness","readiness"]}`。
- 启动耗时 `Started HrentApplication in 14.342 seconds`（含 Flyway 与连接池初始化）。
- Redis 未启动时 JWT 吊销名单查询降级为放行并打 WARN，不影响启动与登录。

> 运行期 SQL 日志注意：`LOGGING_LEVEL_COM_WT_HRENTSYSTEM_HRENT_DAO=DEBUG` 环境变量不会命中 MyBatis 的 logger（Spring 把环境变量转成小写，包名 `com.wt.hrentSystem` 大小写敏感）。必须用 JVM 参数 `-Dlogging.level.com.wt.hrentSystem.hrent.dao=DEBUG`，否则看不到 `==> Preparing:`。

## 1. M1 PERF-01：列表 N+1 批量回填

### 问题

`HouseResourceService` 的 6 个列表方法在 for 循环内逐条调用 `picService.findByHouseId`、`tagService.findByHouseId`。10 条/页时：1 条主查询 + 1 条 count + 10 条图片 + 10 条标签 = 22 条 SQL，随页大小线性增长。

### 改法

- `PicDao/TagDao` 新增 `findByHouseIds(List<String>)`；XML 用 `<foreach>` 拼 `in`，并保留 `order by house_id, id` 维持原单条查询的排序语义。
- `PicService/TagService` 增加批量方法，空集合直接返回 `emptyList`，不发起 SQL。
- `HouseResourceService.fillPicsAndTags(list)`：一次查询后按 `houseId` 分组回填，空列表/全空 id 短路。
- 替换 6 个调用点：`findPage`、`findHouseByConditionPage`、`findByRole`、`findViewedHousePage`、`findCollectionHousePage`、`findRentingHousePage`。

### 文件

- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/dao/PicDao.java`、`TagDao.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/PicService.java`、`TagService.java`、`HouseResourceService.java`
- `hrent-api/src/main/resources/mapper/hrent/PicDao.xml`、`TagDao.xml`

### 验证命令

```powershell
# 1) 带 mapper DEBUG 启动后登录
POST http://127.0.0.1:18082/hrent/user/login   form: loginName=admin&password=123456
# 2) 调用列表（注意 pageNo/pageSize 必须放在 JSON body 里，Controller 直接 new Page(body.pageNo, body.pageSize)）
POST http://127.0.0.1:18082/hrent/houseResource/findPage
Header: token
Body: {"pageNo":1,"pageSize":10}
# 3) 统计本次请求窗口内日志的 "Preparing:" 行数
```

### 结果（实测）

| 调用 | 返回 | SQL 条数 | 构成 |
| --- | --- | --- | --- |
| `findPage` 1×10 | 10 条，`count=10` | **5** | 主查询 + count + 图片批量 + 标签批量 + `pic_audit` 批量 |
| `findByRole` 1×10 | 10 条 | **4** | 主查询 + 图片批量 + 标签批量 + `pic_audit` 批量（该接口无 count） |
| `findViewedHousePage` 1×5 | 0 条（无足迹数据） | **1** | 仅主查询，无图片/标签可回填 |

前后对比（10 条/页）：

| 接口 | 改前（按旧实现逐条循环推算） | 改后实测 | 说明 |
| --- | --- | --- | --- |
| `findPage` | 22 条 | **5 条** | 剔除 CMP-02 新增的审核批量查询后为 4 条，满足 ≤4 的验收口径 |
| `findByRole` | 21 条 | **4 条** | 剔除审核查询后为 3 条 |

> “改前”是按旧代码每条房源查一次图片、一次标签推算的，没有回退旧 commit 重新压测；改后数字来自 MyBatis 实际日志。

### 风险

- `in` 列表随 `pageSize` 增长；`Page` 已有 500 上限，单页最多 500 个 id，当前可接受，但 500 个 id 的 `IN` 需要继续观察执行计划。
- 4 个列表接口（`findByRole`、足迹、收藏、在租）本来就没有 count 查询，返回 `count=0`，属于既有行为，本次未改；前端分页组件需按“无总数”处理（已写入 handoff）。
- 排序依赖 `order by house_id, id`；后续若产品要求自定义图片排序，需要同步修改 XML。

## 2. M2 PERF-02：分页 LIMIT 与 count 对齐

### 问题

`HouseResourceDao.xml` 的 `findByRolePage`、`findViewedHousePage`、`findCollectionHousePage`、`findRentingHousePage` 没有 `limit`，会把符合条件的所有行查回内存再分页；同时 `countHouseByCondition` 漏了 `describe` 条件，列表按描述过滤后总数会偏大。

### 改法

- 4 个 select 各补 `<if test="page != null">limit #{page.start}, #{page.pageSize}</if>`；`findPage` 与 `findHouseByConditionPage` 原本已有 limit，全文件共 6 处。
- `countHouseByCondition` 补 `describe` 条件，与列表 where 保持一致。
- 施工中发现所有 `describe` 条件写成 `` `a.describe` ``，MySQL 会把它当作一个名为 `a.describe` 的列，带描述过滤的请求直接 `Unknown column 'a.describe'` 500。统一改为 `` a.`describe` ``（4 处），单独提交 `19aa3cf`。

### 文件

- `hrent-api/src/main/resources/mapper/hrent/HouseResourceDao.xml`

### 验证命令

```powershell
POST /hrent/houseResource/findPage        Body: {"pageNo":1,"pageSize":5}
POST /hrent/houseResource/findPage        Body: {"pageNo":2,"pageSize":5}
POST /hrent/houseResource/findByRole      Body: {"pageNo":1,"pageSize":10}
POST /hrent/houseResource/findViewedHousePage Body: {"pageNo":1,"pageSize":5}
POST /hrent/houseResource/findPage        Body: {"pageNo":1,"pageSize":10,"describe":"性能测试房源1"}
# 每条请求后统计日志中的 "Preparing:"，并检查 SQL 末尾是否有 limit ?, ?
```

### 结果（实测）

- `findPage` 第 1 页（size=5）返回 `PERF_H01..H05`，第 2 页返回 `PERF_H06..H10`，各 5 条，无重复、无越界。
- `findByRole` 返回 10 条，SQL 末尾为 `limit ?, ?`。
- `findViewedHousePage` 返回 0 条，SQL 末尾同样带 `limit ?, ?`（证明不是先全量再内存截断）。
- `describe="性能测试房源1"` 返回 1 条且 `count=1`；`describe="ZZZ"` 返回 0 条且 `count=0`，列表与总数一致。

### 风险

- `pageSize` 上限依赖 `Page` 的 500 限制，接口层没有额外校验；若有人直接构造超大 pageSize，仍会生成大 `IN` 查询与大结果集。
- 4 个无 count 的列表接口仍返回 `count=0`（见 M1 风险）。
- `describe` 条件是精确等值匹配（`=`），不是模糊搜索；这是原有语义，本次只修语法错误，未改产品行为。

## 3. M3 CONC-04：HikariCP 参数

### 问题

连接池使用默认值（最大 10、`max-lifetime=0` 永不过期），长连接可能拿到 MySQL 已关闭的“僵尸连接”，数据库不可达时默认 30s 连接超时又会和网关 60s 超时对撞成 504。

### 改法（仅 `application.yml` 的 hikari 段）

| 参数 | 值 | 目的 |
| --- | --- | --- |
| `maximum-pool-size` | 20 | 提升并发上限 |
| `minimum-idle` | 5 | 保持基础热连接 |
| `connection-timeout` | 10000 | 10s 快速失败，避免拖到网关超时 |
| `idle-timeout` | 300000 | 5 分钟回收空闲连接 |
| `max-lifetime` | 1740000 | 29 分钟，小于 MySQL 默认 `wait_timeout=30min` |
| `keepalive-time` | 30000 | 30s 心跳，防中间设备清空空闲连接 |

保留原有 `pool-name: hrent-pool` 与 `connection-init-sql: SET time_zone = '+08:00'`。

### 文件

- `hrent-api/src/main/resources/application.yml`（仅 hikari 段，未整文件格式化）

### 验证命令

```powershell
Invoke-RestMethod http://127.0.0.1:19090/actuator/metrics/hikaricp.connections.max
Invoke-RestMethod http://127.0.0.1:19090/actuator/metrics/hikaricp.connections.min
```

### 结果（实测）

- `hikaricp.connections.max = 20`
- `hikaricp.connections.min = 5`
- 启动日志连接池名 `hrent-pool` 正常。

### 风险

- 20 是“单实例”上限；多实例部署时总连接数要按实例数 × 20 预留，别超过 MySQL `max_connections`。
- `max-lifetime` 依赖 MySQL `wait_timeout` 保持默认 30 分钟；如果运维把 `wait_timeout` 调小，需要同步下调。

## 4. M4 DEP-01/02：Docker Compose 四件套与 .env.example

### 问题

仓库只有本机直跑方式，没有容器编排、镜像构建、反向代理与统一环境变量模板，部署依赖人工改配置，容易漏变量、端口冲突。

### 改法

- 根目录 `docker-compose.yml`：`mysql` / `redis` / `api` / `web` 四服务。
  - MySQL `127.0.0.1:${MYSQL_HOST_PORT:-13306}:3306`，Redis `127.0.0.1:${REDIS_HOST_PORT:-16379}:6379`，均只绑本机。
  - Web `${WEB_PORT:-18080}:80`，是唯一对外页面入口。
  - API 不映射宿主机端口，只走容器网络；健康检查打容器内 `9090/actuator/health`。
  - 卷：`mysql-data`、`redis-data`、`upload-data`（挂到 `/app/static/images`）。
  - `api` 等 MySQL/Redis 健康后再启动；`web` 等 api 健康后启动。
- `hrent-api/Dockerfile`：`maven:3.9-eclipse-temurin-17` 构建 → `eclipse-temurin:17-jre-jammy` 运行，装 curl 供健康检查，jar 固定为 `hrent-0.0.1-SNAPSHOT.jar`。
- `hrent-web/Dockerfile`：`node:14-bullseye` 构建（`npm install`，因 lockfileVersion 3 无法用 npm6 的 `npm ci`）→ `nginx:1.25-alpine` 托管 `/app/dist`。
- `deploy/nginx.container.conf`：静态站点 + `/hrent/` 反代到 `api:8888`；用 Docker 内置 DNS `127.0.0.11` + 变量上游，避免 api 重启后 IP 变化导致 502；`/healthz` 本地返回 200，`/actuator` 403，swagger 404。
- `deploy.sh`：兼容 `docker compose` v2 与 `docker-compose` v1；支持 `up/ps/logs/stop/down/restart`；按 key 读取 `.env`（不 `source`，避免 `BILL_MONTHLY_CRON=0 5 0 1 * ?` 这种含空格值被 shell 拆开）；等待 Web `/healthz`。
- `.env.example`：按脚本从 `application.yml` 提取全部 `${VAR}` 后逐项补齐，共 61 个键，覆盖 50 个不同变量，缺失 0；新增 `TOKEN_SECRET=change-me`、`TOKEN_REQUIRE_SECRET=true`、`MYSQL_ROOT_PASSWORD`、`MYSQL_HOST_PORT`、`WEB_PORT`、`WECHAT_AUDIT_TOKEN`、AI 与支付相关变量。

### 文件

- `docker-compose.yml`
- `hrent-api/Dockerfile`
- `hrent-web/Dockerfile`
- `deploy/nginx.container.conf`
- `deploy.sh`
- `.env.example`

### 验证命令与结果

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| Compose YAML 语法 | Python `yaml.safe_load('docker-compose.yml')` | `YAML_OK` |
| 环境变量完整性 | 提取 `application.yml` 的 `${VAR}` 与 `.env.example` 键比对 | 50 个变量 / 61 个键 / 缺失 0 |
| Dockerfile jar 名 | 对照 `mvn package` 产物 | `hrent-0.0.1-SNAPSHOT.jar` 一致 |
| `docker compose config` | 需要 Docker | **未执行（本机未安装 Docker）** |
| `./deploy.sh` 全新启动 | 需要 Docker | **未执行** |
| nginx 配置语法 | 需要 nginx 镜像 | **未执行** |

### 风险 / 未能验证

- 本机没有 Docker（`docker` 命令不存在），M4 只完成静态校验；镜像构建、四服务联动、健康检查、卷持久化、nginx 反代均未实测。
- `hrent-web` 用 `node:14` + npm6 执行 `npm install`，而仓库 lockfile 是 v3；npm6 可能忽略 lock 重新解析依赖，构建结果不保证与本地一致，首次构建需重点验证（见 handoff）。
- 镜像 tag 未固定到 digest，生产建议按发布版本固定。
- `upload-data` 是单机卷；多实例部署需要换成共享存储或对象存储，否则图片只在单实例可见。

## 5. M5 CMP-02：图片内容安全审核

### 问题

上传入口没有内容安全审核，违规图片（涉黄、涉政等）可直接落盘并展示，存在合规风险。

### 改法

1. **表**：`V30__pic_audit.sql` 新建 `pic_audit`，字段含 `file_name`（唯一键）、`pic_url`、`scene`、`ref_id`、`status`（PENDING/PASS/REVIEW/REJECT/ERROR）、`suggest`、`label`、`errcode`、`trace_id`、`retry_count`，并建 `status`、`trace_id` 索引。
2. **上传挂钩**：`FileService` 新增 `upload(file, scene, refId)` 重载，原 `upload(file)` 委托为 `scene=2, refId=null`，现有调用方零改动；落盘成功后 `enqueueAudit`，内部 try/catch，写库或入队失败只 WARN，不影响上传结果（fail-open）。
3. **异步队列**：`PicAuditService` 有界队列 10000，单线程 worker；令牌桶按微信 1800/min、18 万/day 的 90% 限流（1620/min、162000/day）；队列满/限流/失败保持 PENDING，`@Scheduled` 每分钟补偿 `retry_count<=5` 的任务；未配置微信凭证只打一次 WARN。
4. **微信客户端**：`WxMediaCheckClient` 缓存 `access_token`，调用 `mediaCheckAsync`，返回 `trace_id` 回写。
5. **回调**：`MediaCheckCallbackController` `POST /api/v2/pic-audit/callback`，按 `trace_id` 更新；多策略取最严（任一 `risky`/`87014` → REJECT，全部 pass → PASS，其余 REVIEW）；配置 `wechat.audit-token` 时校验 SHA1 签名，未配置则只按 trace_id 匹配；安全模式密文未解密，只 WARN 并返回 ok，避免微信无限重试。
6. **展示遮罩**：`HouseResourceService.applyAuditMask`：REJECT 从 `picList` 剔除；PENDING/REVIEW 把 URL 换成 `/images/audit-pending.png` 并带 `auditStatus`；PASS 或无审核记录（历史图）原样返回。占位图 240×180 灰底，放在 `static/images/audit-pending.png`。

### 文件

- `hrent-api/src/main/resources/db/migration/V30__pic_audit.sql`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/PicAudit.java`、`PicAuditService.java`、`WxMediaCheckClient.java`、`MediaCheckCallbackController.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/dao/PicAuditDao.java`
- `hrent-api/src/main/resources/mapper/audit/PicAuditDao.xml`
- `hrent-api/src/main/resources/static/images/audit-pending.png`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/FileService.java`、`hrent/entity/Pic.java`、`hrent/service/HouseResourceService.java`

### 验证命令

```powershell
# 隔离库建数据后启动，确认表存在
mysql -uroot -p*** -D house_rent_perf -e "SHOW TABLES LIKE 'pic_audit'; SELECT file_name,status,trace_id FROM pic_audit;"
# 列表接口观察占位与剔除
POST /hrent/houseResource/findPage  Body: {"pageNo":1,"pageSize":10}
# 模拟微信回调（无 WECHAT_AUDIT_TOKEN 时免签名）
POST /hrent/api/v2/pic-audit/callback
Body: {"trace_id":"PERFTRACE1","detail":[{"suggest":"review","label":20002,"errcode":0}]}
Body: {"trace_id":"PERFTRACE1","detail":[{"suggest":"risky","label":20002,"errcode":87014}]}
```

### 结果（实测，隔离库造数）

造数：10 条房源 `PERF_H01..H10`、12 条图片（H01 首图 `testpending.jpg`、H02 首图 `testreject.jpg`）、`pic_audit` 中 `testpending.jpg=PENDING`、`testreject.jpg=REJECT`。

- 列表返回 10 条，`count=10`。
- H01 的 `picList` 2 条，首图 URL 变为 `/images/audit-pending.png`，`auditStatus=PENDING`。
- H02 的 `picList` 从 2 条变 1 条，`testreject.jpg` 不再返回，只剩 `/images/p4.jpg`。
- 模拟回调 `review`：`pic_audit.status` 由 `PENDING` 变为 `REVIEW`，`suggest=review`、`label=20002`。
- 模拟回调 `risky`/`87014`：状态变 `REJECT`；再次调列表，H01 的 `picList` 从 2 条变 1 条（违规图被剔除）。
- 单测中 `PicAuditService` 为 null 时上传仍成功，日志仅 WARN `[CMP-02] 图片审核登记失败（fail-open）`，符合不阻塞上传的设计。

### 风险 / 未完成

- **真实微信链路未联调**：没有 appId/appSecret，也没有公网可访问的回调地址；`mediaCheckAsync` 的请求格式与回调字段只按公开文档实现，未对真实微信验证。
- **安全模式密文未解密**：微信后台若开启安全模式，回调 body 是 `Encrypt`，当前只 WARN 并返回 ok，不会更新状态；需要在微信后台改明文/兼容模式，或后续接入 `WXBizMsgCrypt`。
- **图片可访问性**：`buildMediaUrl` 依赖 `file.visitLocal` 或 `ip:port/hrent/images`，必须是微信能从公网访问的地址；本地 127.0.0.1 只能占位。
- **上传入口覆盖**：全仓库只有 4 处 `MultipartFile` 调用 `FileService.upload`（v2 通用上传、房源图、图片管理、头像）。没有发现“账单转账凭证”的 MultipartFile 入口；若该入口走 URL 字符串直接入库，则不在审核链路内，需要 A/C 线确认（已写入 handoff）。
- 队列在 JVM 内存中，多实例各自排队；补偿查询能兜底 PENDING，但没有分布式去重。
- 没有“人工复审/重新提交”的管理接口；`REVIEW` 状态目前只能等下一次回调或人工改库。

## 6. M6 SEC-14/15：魔数校验与死代码清理

### 问题

原逻辑靠 `ImageIO.read` 解码失败来判断图片合法性，伪造扩展名的文本可能绕过或产生不确定行为；`common/util/FileUpLoadUtils.java` 已无引用但仍在仓库。

### 改法

- `FileService.validateMagic(raw, ext)`：读字节后、`ImageIO` 前校验
  - jpg/jpeg：`FF D8 FF`
  - png：`89 50 4E 47 0D 0A 1A 0A`
  - webp：`RIFF`（偏移 0）+ `WEBP`（偏移 8）
  - 其他扩展名或长度 <12 直接拒绝，统一抛 `ApiException.bad("文件内容与扩展名不符，仅支持真实的 jpg / png / webp 图片")`。
- 删除 `common/util/FileUpLoadUtils.java`；`grep` 确认无引用后，移除 `UserController`、`HouseResourceController`、`PicController` 三处未使用的 import（仅 import 行，未改业务逻辑；这三个文件不在白名单，但不删 import 无法通过编译，已在 handoff 说明）。
- `FileServiceTest` 新增 `textDisguisedAsWebpIsRejected`、`webpHeaderIsAcceptedAsOriginal`。

### 文件

- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/FileService.java`
- `hrent-api/src/test/java/com/wt/hrentSystem/FileServiceTest.java`
- 删除 `hrent-api/src/main/java/com/wt/hrentSystem/common/util/FileUpLoadUtils.java`
- `UserController.java`、`HouseResourceController.java`、`PicController.java`（仅删 import）

### 验证命令

```powershell
& mvn.cmd -o -Dtest=FileServiceTest -f hrent-api\pom.xml test
```

### 结果（实测）

- `FileServiceTest` 通过（`EXIT=0`）；伪造 webp 的文本字节被拒，带正确 RIFF/WEBP 头的 webp 被接受。
- 全量 `mvn package` 成功，无 `FileUpLoadUtils` 引用错误。

### 风险

- 只支持 jpg/jpeg/png/webp；gif、bmp、heic 等即使真实也会被拒，这是原有 `EXTS` 白名单决定的，未扩大范围。
- 魔数只校验文件头，不校验完整文件结构；真正的恶意构造仍需配合图片解码与内容安全审核。
- `raw.length < 12` 的统一门槛会让极小的合法 jpg（理论上可能小于 12 字节）被拒，实际业务图片不会这么小。

## 7. M7 CMP-04：Prometheus AI 告警

### 问题

只有可用性告警，没有 AI 成本与降级告警，日预算打满、上游 429、降级率升高都无法提前发现。

### 改法

在 `deploy/prometheus/alerts.yml` 新增 `hrent-ai-guardrail` 组 3 条：

| 告警 | 表达式 | 阈值/持续 |
| --- | --- | --- |
| `HrentAiDailyBudgetNearLimit` | `sum(hrent_ai_tokens_total{job="hrent-api", scope="day"})` | >160000，持续 5m（预算 20 万的 80%） |
| `HrentAiDegradedRateHigh` | 降级速率 / 调用速率 | >30%，持续 10m，且调用速率 >0.01 |
| `HrentAiHttp429Sustained` | `sum(rate(hrent_ai_http_errors_total{job="hrent-api", status="429"}[5m]))` | >0，持续 5m |

文件顶部同时注明指标契约：`hrent_ai_calls_total`、`hrent_ai_degraded_total`、`hrent_ai_tokens_total{scope="day"}`、`hrent_ai_http_errors_total{status}`，与 A 线约定一致。

### 文件

- `deploy/prometheus/alerts.yml`（原有 3 条可用性告警保留，共 6 条）

### 验证命令与结果

```powershell
python -c "import yaml; yaml.safe_load(open('deploy/prometheus/alerts.yml',encoding='utf-8')); print('YAML_OK')"
```

- 结果：`YAML_OK`。
- `promtool` 本机不可用，**未执行 `promtool check rules`**。

### 风险

- 预算阈值 160000 是硬编码，修改 `AI_DAILY_TOKEN_BUDGET` 时必须同步改告警表达式。
- 规则假设 Prometheus 抓取 job 名为 `hrent-api`、连接池标签 `pool="hrent-pool"`；实际抓取配置需对齐（handoff 已列）。
- 只提供规则文件，没有 Prometheus 服务端配置与抓取目标；需要在部署侧挂载并 reload。

## 8. 验收对照

| 项 | 验收标准 | 结果 |
| --- | --- | --- |
| M1 | 10 条/页 SQL ≤4（count+主+图+标签） | ✅ 实测 5 条（含 CMP-02 审核查询）；剔除审核为 4 |
| M2 | 每页最多 10 条、有 LIMIT、count 一致 | ✅ 1×5 与 2×5 各 5 条；SQL 带 `limit`；describe 过滤 1/1、0/0 |
| M3 | 池参数与清单一致 | ✅ 指标 20/5，配置值逐项一致 |
| M4 | `docker compose config` 通过；无 Docker 给静态校验与未验证项 | ⚠️ YAML/变量静态校验通过；Docker 相关全部未执行 |
| M5 | mock 87014 后图片不出现在列表；队列满不抛异常；无凭证上传正常 | ✅ mock 回调与列表剔除已实测；队列满/无凭证为代码级保障，未做压力注入 |
| M6 | 伪造 webp 被拒、三格式通过、编译无引用错误 | ✅ 单测通过、全量编译通过 |
| M7 | `promtool check rules` 通过（如可用） | ⚠️ YAML 解析通过；promtool 不可用，未执行规则语义校验 |

## 9. 未完成与风险汇总

1. **Docker 全链路未验证**：本机无 Docker，`docker compose config`、镜像构建、`deploy.sh` 启动、nginx 反代、健康检查、卷持久化均未实测。
2. **微信内容安全未联调**：无真实凭证与公网回调地址；安全模式密文未解密。
3. **M5 压力场景未验证**：队列满、令牌桶打满、微信超时/失败后的补偿重试只有代码逻辑与单测级覆盖，没有并发压测。
4. **4 个列表接口无 count**：`findByRole`、足迹、收藏、在租仍返回 `count=0`，前端分页需按“无总数”处理。
5. **`pageNo/pageSize` 必填**：`HouseResourceController.findPage/findByRole` 直接 `new Page<>(body.getPageNo(), body.getPageSize())`，body 缺字段会 NPE 500（既有问题，未改 Controller）。
6. **账单凭证入口未确认**：未发现该入口的 MultipartFile；若走 URL 直存，审核链路覆盖不到。
7. **事实源缺失**：原计划依据的《houserentSysPublic_审查改进文档.md》不存在，本记录按提示词包细则执行，可能与原文档编号/行号有偏差。
