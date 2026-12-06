# B 线第二轮改造记录：性能收尾与联调准备

- 分支：`feat/perf-p2-integration`
- 基线：`round1-done`（`545a4fa`）
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-p2`（独立 worktree，主仓库 `main` 未动）
- 验证环境：Windows 11 / JDK 17.0.14 / Maven 3.9.16（离线仓）/ MySQL 8.0 / Redis 未启动（应用自动降级）/ 本机未安装 Docker
- 完成时间：2026-12-06

> 基线提示：`round1-done` 比主仓库 `main`（`22618ca`）少 3 个提交（`6243753`、`2224849`、`22618ca`）。本轮按提示词要求基于 tag 建分支，未把这 3 个提交带入；合并前需确认是否需要先同步 main。

## 0. 提交清单

| commit | 任务 | 内容 |
| --- | --- | --- |
| `a98e43d` | SEC-11 | 公开房源详情只返回 `state=1 and del_flag=0` |
| `d6ba9a7` | PERF-03 | `getDataCount` 36 条 COUNT → 4 条 GROUP BY |
| `f90f713` | PERF-04 | 租约 `mine` 真分页，移除 200 条截断 |
| `1db030e` | CMP-02 | mediaCheck 回调幂等/单向状态机/失败重试/MOCK 联调 |
| 随本记录提交 | M5 | runbook、联调手册、本记录、handoff、`.env.example`、demo-check |

## 1. M1 SEC-11：公开详情过滤未上架/软删

### 问题

`HouseResourceController.get` 与 `WeChatController.getHouseById` 直接调用 `HouseResourceService.get(id)`，只按主键查，未校验 `state`/`del_flag`，未上架或软删房源可被公开读取。

### 改法

- `HouseResourceDao.getPublic(id)` + XML：`where a.id=#{id} and a.del_flag=0 and a.state=1`，复用 `houseResourceCols` 与 `HouseResourceMap`。
- `HouseResourceService.getPublic(id)`：空 id/查不到返回 `null`；查到后 `fillPicsAndTags(singletonList(...))`，图片/标签/审核遮罩照常生效。
- 原 `get(id)` 保留给内部/管理端。
- `HouseResourceController.get`、`WeChatController.getHouseById` 改调 `getPublic`；为空返回 `code=200`、`data=null`、message=“房源不存在或已下架”。未改 HTTP 404，避免前端按 `code=200` 解析的既有逻辑被破坏。

### 文件

- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/dao/HouseResourceDao.java`
- `hrent-api/src/main/resources/mapper/hrent/HouseResourceDao.xml`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/HouseResourceService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/HouseResourceController.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/wechat/web/WeChatController.java`

### 验证

隔离库 `house_rent_perf2`：

| 数据 | 条件 | 结果 |
| --- | --- | --- |
| `P2H_PUB_ON` | `state=1/del=0` | 正常返回 id |
| `P2H_PUB_OFF` | `state=0` | `data=null`，message=“房源不存在或已下架” |
| `P2H_PUB_DEL` | `del=1` | 同上 |

- 编译通过；M1 只改白名单 5 个文件。
- 微信端 `getHouseById` 只做代码修改，未单独发请求验证（同一 service 方法，风险低）。

## 2. M2 PERF-03：36 条 COUNT 收敛为 4 条 GROUP BY

### 问题

`UserService.getDataCount` 对 12 区县 + 6 价格档 + 6 面积档各调一次 `findScaleCount`，再对最近 12 个月各调一次 `countApply`，共 36 条 SQL。

### 改法

- 新增 `StatsMapper` 4 个方法：
  - `countHouseByCounty(createBy)`：`GROUP BY county`，仅保留原 12 个区县；`createBy` 非空时加 `a.create_by=#{createBy}`。
  - `countHouseByPrice(createBy)`：`CASE WHEN money BETWEEN ...` 生成原 6 个价格档标签，`GROUP BY name HAVING name IS NOT NULL`。
  - `countHouseByArea(createBy)`：同样用 CASE 生成 `0-30 ... 101-150`。
  - `countApplyRentByMonth(from,to)`：`DATE_FORMAT(create_time,'%Y-%m')`；与原 `countApply` 一样不筛 `del_flag`。
- `UserService` 注入 `StatsMapper`，`getDataCount` 重写：
  - 仅房东（`role==1`）取 `createBy=user.id`，其他角色为 `null`，等价旧逻辑。
  - 固定数组顺序输出区县/价格/面积，只加入非 0 档位，保持旧 JSON 结构。
  - 月份仍为“当前月往前 12 个月，再反转为 oldest→current”，缺失补 0。
  - 顶层 `LinkedHashMap` 保持 `add/price/area/month` 顺序。
  - `toCountMap` 兼容 `Long/BigInteger → int`。

### 文件

- `hrent-api/src/main/java/com/wt/hrentSystem/common/service/UserService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/dao/StatsMapper.java`
- `hrent-api/src/main/resources/mapper/api/StatsMapper.xml`

### 验证

1. 改前启动旧代码，调用 `POST /hrent/sysCommon/getDataCount`，保存 `%TEMP%\hrent-p2-run\stats-baseline.json`。
2. 改后再次调用，保存 `stats-new.json`。
3. Python `json.load` 整对象比较：`JSON_EQUAL=True`。
4. MyBatis SQL 日志：旧 36 条，新 **4 条**。
5. 返回规模：`add=12 / price=6 / area=6 / months=12`，逐项数值一致。

> 未跑管理端 ShowData 页面浏览器渲染，只验证后端 JSON；页面风险见 handoff。

## 3. M3 PERF-04：租约真分页

### 问题

`V2Mapper.findMyLeases` 固定 `LIMIT 200`，`LeaseService.mine` 再内存 `subList`；`total` 是截断后的条数，超过 200 条的数据永远看不到。

### 改法

- `V2Mapper.findMyLeases` 增加 `offset/limit`，SQL `LIMIT #{offset}, #{limit}`。
- 新增 `countMyLeases(userId,statusCode,isAdmin)`，FROM/JOIN/WHERE 与列表完全一致。
- `LeaseService.mine`：先 count 得 total；`offset=(pageNo-1)*pageSize`；`offset>=total` 返回空列表；否则按 offset/pageSize 查询并逐行 `toVo`；删除 `subList` 与“最多 200 条”注释。
- 返回结构 `PageResult.of(pageNo,pageSize,total,list)` 不变。

### 文件

- `hrent-api/src/main/java/com/wt/hrentSystem/api/dao/V2Mapper.java`（白名单偏差，见 §6）
- `hrent-api/src/main/resources/mapper/api/V2Mapper.xml`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/LeaseService.java`

### 验证

25 条租约 `P2L01..P2L25`，`pageSize=10`：

| 页 | 条数 | 首/尾 |
| --- | --- | --- |
| 1 | 10 | `P2L25 .. P2L16` |
| 2 | 10 | `P2L15 .. P2L06` |
| 3 | 5 | `P2L05 .. P2L01` |

三页 `count=25`。追加 200 条临时租约 `P2X001..P2X200`（总 225）后：page1=10、page21=10（首条 `P2X025`）、`count=225`；每次请求 SQL 为 count + `LIMIT ?, ?` 两条。随后已删除 `P2X%`，库内恢复 25 条。

## 4. M4 CMP-02：mediaCheckAsync 回调联调准备

### 4.1 数据与实体

`V50__pic_audit_callback.sql`：

- `pic_audit` 增加 `event_id VARCHAR(128)`、`fail_count INT DEFAULT 0`、`last_error VARCHAR(500)`、唯一键 `uk_pic_audit_event(event_id)`。
- `pic_audit_event`：`event_id` 唯一键，保存 `payload`、目标状态、suggest/label/errcode、source、state（NEW/APPLIED/FAILED/IGNORED）、retry_count、last_error。
- `pic_audit_log`：event_id、trace_id、file_name、from/to_status、action、detail、create_time，trace/时间索引。

新增 `PicAuditEvent`、`PicAuditLog` 实体；`PicAudit` 增加 `STATUS_FAILED`、`eventId`、`failCount`、`lastError`。

### 4.2 回调处理

- `PicAuditService.handleCallback(traceId,status,suggest,label,errcode,eventId,payload,source)`：
  - `trace_id` 空 → `IGNORED`。
  - `event_id` 缺省用 `SHA-256(traceId|status|suggest|label|errcode)` 生成 `auto-...`。
  - `pic_audit_event.event_id` 唯一；已 `APPLIED/IGNORED` 的重复事件直接 `DUPLICATE`。
  - 状态机：`PENDING/FAILED/ERROR → PASS|REVIEW|REJECT`；`REVIEW → REJECT`；`PASS/REJECT` 终态；回退/跨级非法迁移 → `IGNORED` 并写日志。
  - `updateResultIfAllowed` 用 `status in (...)` 做原子条件更新，避免并发覆盖。
  - 异常：`markCallbackFailed` 置 `FAILED`、`fail_count+1`、`last_error`；事件置 `FAILED` 并递增 `retry_count`。
  - `@Scheduled(fixedDelay=60s, initialDelay=90s)` 扫描 `findRetryEvents(20,5)` 重放，最多 5 次。
  - `REJECT` 写 `ADMIN_NOTIFY` 日志并打 WARN `[CMP-02][ADMIN-NOTIFY]`。
- 管理端只读：`GET /api/v2/pic-audit/admin/trace?traceId=` 返回 `audit + 最近 50 条 logs`，仅管理员。

### 4.3 控制器

- 真实回调 `POST /api/v2/pic-audit/callback`：
  - 明文：`signature/timestamp/nonce` SHA1；`wechat.audit-token`（`WECHAT_AUDIT_TOKEN`）为空时按现状放行。
  - 密文：`msg_signature/timestamp/nonce` SHA1；用 `WECHAT_APP_ID` + `WECHAT_ENCODING_AES_KEY` 做 AES-256-CBC/PKCS7 解密，并校验报文尾部 appId；缺 key/appId 只 WARN 返回 ok，不伪造验签通过。
- MOCK `POST /api/v2/pic-audit/mock-callback`：仅 `MEDIA_CHECK_MOCK_ENABLED=true` 开放；HMAC-SHA256(`timestamp + "\n" + body`)，secret 优先 `WECHAT_APP_SECRET`、回退 `WECHAT_AUDIT_TOKEN`；时间窗 ±300 秒；`source=MOCK`。
- 旧 `updateResultByTraceId` 与 `applyCallbackResult` 已删除，新链路只走状态机。

### 4.4 验证结果

`V50` 首次启动成功：`Migrating schema house_rent_perf2 to version "50 - pic audit callback"` → `Successfully applied 1 migration`。

| 场景 | 请求 | 响应 | 落库 |
| --- | --- | --- | --- |
| 未匹配 trace | `p2-trace-reject-001`（当时无 trace） | `IGNORED` | 事件 IGNORED，日志记录原因 |
| 首次 87014 | `p2-event-reject-002` | `APPLIED` | `pic_audit REJECT`；事件 APPLIED；日志 APPLIED+ADMIN_NOTIFY |
| 重复同一事件 | 同 `p2-event-reject-002` | `DUPLICATE` | 状态不变 |
| REJECT 后 PASS | `p2-event-pass-after-reject` | `IGNORED` | 保持 REJECT；日志“非法状态迁移 REJECT -> PASS” |
| REVIEW→REJECT | `p2-event-reject-003` | `APPLIED` | REVIEW→REJECT；再 PASS 仍 IGNORED |
| 失败重放 | 预置 `p2-event-retry-001`（state=FAILED） | 60 秒内自动完成 | `PENDING → PASS`，事件 APPLIED |
| 无凭证上传 | `POST /api/v2/file/upload` | `code=200` | `pic_audit PENDING` + WARN fail-open |
| 违规图从详情/列表消失 | 房源关联该图后 87014 | `APPLIED` | 详情 `picList` 由占位图变为空；`findPage` 同房源 `picListCount=0` |
| 管理端只读 | `GET /admin/trace` | `errcode=0` | 返回 audit + 4 条日志 |

MOCK 结果汇总：`APPLIED / DUPLICATE / IGNORED / FAILED 重放` 均符合预期；**未调用真实微信接口**。

### 4.5 风险与未验证

- 真实微信 `mediaCheckAsync` 提交、真实 AES 解密、HTTPS 回调可达性、IP 白名单均未验证（无真实 appId/secret/EncodingAESKey/公网域名）。
- 失败重放用预置 FAILED 事件验证调度器，未注入数据库异常/网络异常做混沌测试。
- `markCallbackFailed` 的 SQL 分支未在真实异常中触发；代码已编译、启动、事件重放路径已验证。
- `REVIEW` 状态保留（第一轮已有），与提示词“PENDING→PASS/REJECTED”相比更宽松，但对 `REVIEW→REJECT` 仍单向；若产品要求去掉 REVIEW 需另开任务。

## 5. M5：演示 runbook 与环境模板

### 改法

- 新增 `docs/demo-runbook.md`：干净机器 clone → `.env` → 建库 → Flyway → 后端 → Web → 小程序 → 账号 → 种子 → Mock 支付 → mediaCheck MOCK → FAQ。
- 新增 `docs/media-check-integration.md`：真实环境配置、签名/AES、状态机、MOCK 演示、无法验证项、上线检查清单。
- 更新 `.env.example`：
  - `TOKEN_SECRET=change-me-32`、`TOKEN_REQUIRE_SECRET=true`
  - `PAYMENT_MOCK_ENABLED=true`（注释生产 false）、`PAYMENT_MOCK_SECRET=change-me-random-32`
  - `WECHAT_APP_ID=`、`WECHAT_APP_SECRET=`、`WECHAT_AUDIT_TOKEN=`、`WECHAT_ENCODING_AES_KEY=`
  - `MEDIA_CHECK_CALLBACK_URL=`、`MEDIA_CHECK_MOCK_ENABLED=true`
  - `HRENT_TRUSTED_PROXIES=`
- 新增 `scripts/demo-check.ps1`（可选）：检查 JDK/端口/env/健康/登录，并打印演示清单。

### 验证

- 用脚本比对 `application.yml` 的全部 `${VAR}`：50 个占位符，`.env.example` 无缺失；无重复键。
- `.env.example` 不含真实密钥，全部为 `change-me*` 或空值。
- `docker-compose.yml` 用 Python `yaml.safe_load` 静态解析通过：services=`mysql,redis,api,web`，volumes=`mysql-data,redis-data,upload-data`。
- **未执行 `docker compose config`**：本机没有 Docker（`docker` 命令不存在），只能做 YAML 静态解析；见 handoff。
- **未从干净 clone 完整走一遍 runbook**：本轮在已有 worktree/隔离库验证，命令按实际脚本与配置整理；见 handoff。
- `scripts/demo-check.ps1` 已在隔离实例（`http://127.0.0.1:18086`，管理端口 19094）执行：JDK、MySQL 3306、后端端口、健康检查、管理员登录均 OK；因 worktree 无 `.env`，`.env` 项按预期 FAIL（退出码 1）。脚本语法与探测链路已验证。

## 6. 偏差与需要合并方确认

1. `V2Mapper.java` 不在提示词白名单（白名单只列 `LeaseService.java`、`V2Mapper.xml`），但 M3 要求“V2Mapper 增加 count”，属必要修改。
2. `PicAuditDao` 实际路径是 `api/dao/PicAuditDao.java`，提示词白名单写的是 `api/v2/PicAuditDao.java`；以实际包结构为准。
3. 新增 `PicAuditEvent.java`、`PicAuditLog.java` 不在白名单“新增”列表，但 M4 幂等/日志必需。
4. `.env.example` 额外增加 `WECHAT_ENCODING_AES_KEY`（提示词配置清单未列，但安全模式 AES 解密必需）。
5. `MEDIA_CHECK_*`、`WECHAT_AUDIT_TOKEN`、`WECHAT_ENCODING_AES_KEY` 走 `@Value` 默认值/环境变量，不写入 `application.yml` 的 `hrent/token` 段，符合红线。
6. `V50` 为唯一新迁移，未占用 V40–V49。

## 7. 构建与运行基线

- 最终构建：`mvn -o -q -DskipTests package`，`EXIT=0`，jar 约 50 MB。
- 启动：`java -jar ... --server.port=18086 --management.server.port=19094`，`Started HrentApplication in 12.082 seconds`，Flyway `now at version v50`。
- 最终实例 PID 26696，日志 `%TEMP%\hrent-p2-run\app5.out`；M4 验证数据仍在隔离库 `house_rent_perf2`。
