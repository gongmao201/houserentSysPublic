# B 线第二轮 Handoff：性能收尾与联调准备

- 分支：`feat/perf-p2-integration`
- 基线：`round1-done` = `545a4fa`
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-p2`
- 最新代码提交：`1db030e`（M4）；M5 文档/配置随分支最后一次提交
- 状态：M1–M4 已提交并实测；M5 文档与 `.env.example` 已完成，Docker 与干净 clone 未实测

## 1. 合并前必须先确认的基线差异

主仓库 `main` 当前 HEAD 为 `22618ca`，`round1-done` 指向 `545a4fa`，**tag 比 main 少 3 个提交**：

- `6243753` round1-p0p1
- `2224849`
- `22618ca`

本轮按提示词“基于 round1-done 新建分支”执行，因此这 3 个提交不在本分支。合并方需要二选一：

1. 先把 main 的 3 个提交合入/重放到本分支，再合并本分支；或
2. 确认这 3 个提交与本轮文件无冲突后，按现有顺序合并，再单独处理差异。

**不要直接 `git merge main` 后无脑推**，冲突热点见 §5。

## 2. 本轮交付

| 任务 | 状态 | commit | 交付 |
| --- | --- | --- | --- |
| M1 SEC-11 公开详情过滤 | ✅ | `a98e43d` | `getPublic` + 两个公开入口改调 |
| M2 PERF-03 统计聚合 | ✅ | `d6ba9a7` | 36→4 条 SQL，JSON 全等 |
| M3 PERF-04 租约真分页 | ✅ | `f90f713` | count + `LIMIT offset,size`，225 条验证 |
| M4 CMP-02 回调加固 | ✅ | `1db030e` | V50、幂等、状态机、重试、MOCK、审计日志、管理端只读 |
| M5 runbook/env | ⚠️ | 随分支最后一次提交 | 文档、`.env.example`、可选 demo-check；Docker 未实测 |

## 3. 需要 A 线（安全/支付）配合

1. **`HRENT_TRUSTED_PROXIES`**：`.env.example` 已新增空值占位；当前 B 线代码未使用，等 A 线接入真实代理后启用。A 线如已有同名变量，以 A 线实现为准。
2. **`TOKEN_SECRET`**：`.env.example` 改为 `change-me-32`，`TOKEN_REQUIRE_SECRET=true`。A 线若在本地用 `TOKEN_REQUIRE_SECRET=false` 调试，合并后不要把这个值带进共享 `.env`。
3. **支付 Mock**：`.env.example` 示例改为 `PAYMENT_MOCK_ENABLED=true`、`PAYMENT_MOCK_SECRET=change-me-random-32`，注释明确生产 false。Mock 支付还要求启动带 `--spring.profiles.active=dev`；A 线支付演示若依赖“默认关闭”，需在演示环境显式覆盖。
4. **真实微信支付商户号/证书**：本轮不接，A 线如要接真实支付，需要 `WECHAT_PAY_MCH_ID`、`WECHAT_PAY_API_V3_KEY`、`WECHAT_PAY_NOTIFY_URL` 和证书，当前未验证。

## 4. 需要 C 线（前端）配合

1. **公开详情空结果**：`HouseResourceController.get` 对未上架/软删返回 HTTP 200、`code=200`、`data=null`、message=“房源不存在或已下架”。前端不能只判断 HTTP 状态，需判断 `data == null` 并展示空态；不要按 404 处理。
2. **图片审核状态**：
   - `PENDING/REVIEW`：后端把 `pic.url` 换成 `/images/audit-pending.png`，并带 `auditStatus` 字段；前端可直接展示占位图。
   - `REJECT`：后端从 `picList` 剔除；前端不要假设图片数量固定。
   - `PASS` 或无审核记录：原样返回。
3. **租约分页**：`GET /api/v2/lease/mine?pageNo=&pageSize=` 现在返回真实 `count`，不再有 200 条上限；前端分页组件按 `count` 渲染总页数即可。
4. **管理端审核查询（可选展示）**：`GET /api/v2/pic-audit/admin/trace?traceId=...` 返回 `audit + logs`；需要管理员 token。C 线若要答辩展示，可加只读弹窗。
5. **MOCK 不是真实微信**：前端/答辩材料不要写“已通过微信内容安全验签”；只能写“MOCK 状态机联调通过”。

## 5. 冲突热点与合并建议

| 文件 | 冲突风险 | 建议 |
| --- | --- | --- |
| `HouseResourceService.java` | A/C 线可能也改图片/列表逻辑 | 保留 `getPublic` 与 `applyAuditMask`，不要回退 `get(id)` |
| `HouseResourceController.java` | 公开入口/管理端入口 | 确认 `get` 仍调 `getPublic`；管理端查询走 `findPage` |
| `WeChatController.java` | C 线小程序接口 | 确认 `getHouseById` 调 `getPublic`，空结果文案统一 |
| `UserService.java` | A 线可能改角色/统计 | 保留 `StatsMapper` 注入与 4 条聚合，勿恢复 36 次循环 |
| `V2Mapper.xml` / `LeaseService.java` | C 线租约页面/其他分页 | count 条件必须与列表 FROM/JOIN/WHERE 一致 |
| `PicAuditDao.java/.xml`、`MediaCheckCallbackController.java` | A 线安全回调 | 新链路已删除 `updateResultByTraceId`；如 A 线还有调用需改为 `updateResultIfAllowed` |
| `V50__pic_audit_callback.sql` | Flyway 版本冲突 | 本轮只用 V50；如别线也占 V50，必须重排并全库重跑 |
| `.env.example` | 各线都改 | 以本文件为基线合并，保留全部变量；不要提交真实 `.env` |

## 6. 真实环境无法在本轮验证的项

### 6.1 微信内容安全

- 真实 `mediaCheckAsync` 提交（需 AppID/AppSecret、额度、可用图片）。
- 安全模式 AES 解密（需真实 43 位 `EncodingAESKey`；代码已实现，未用真实密钥验证）。
- 微信后台回调 URL 可达性、HTTPS 证书链、IP 白名单。
- 微信实际重试节奏、真实报文字段（实现兼容 `event_id` / `Event` / `MsgId`，以真实报文为准）。
- 管理端红点/消息中心真实 UI（当前只落 `pic_audit_log` + WARN `[CMP-02][ADMIN-NOTIFY]`）。

### 6.2 支付

- 真实微信支付商户号、API v3 密钥、证书、回调验签；本轮只确认 Mock 开关与模板。
- `PAYMENT_MOCK_ENABLED=true` 依赖 dev profile 与自定义 secret；生产必须 false。

### 6.3 部署/环境

- 本机没有 Docker，`docker compose config` 未执行；只用 Python `yaml.safe_load` 静态解析了 `docker-compose.yml`（services/volumes 正常）。
- 未从干净 clone 完整执行 `docs/demo-runbook.md`；本轮在已有 worktree + 隔离库 `house_rent_perf2` 验证。
- Redis 未启动，JWT 吊销/AI 缓存走降级；未验证 Redis 可用时的行为。
- M2 管理端 ShowData 页面未做浏览器渲染验证，只验证后端 JSON。
- M1 微信 `getHouseById` 未单独发请求，只验证了管理端 `HouseResourceController.get`。

## 7. 验收证据位置

| 证据 | 位置 |
| --- | --- |
| M2 改前/改后 JSON | `%TEMP%\hrent-p2-run\stats-baseline.json`、`stats-new.json` |
| M4 启动/Flyway 日志 | `%TEMP%\hrent-p2-run\app4.out`、`app5.out` |
| M4 MOCK 数据 | 隔离库 `house_rent_perf2`：`pic_audit` / `pic_audit_event` / `pic_audit_log` |
| M3 测试数据 | `P2L01..P2L25`（`P2X%` 已清理） |
| 构建 jar | `hrent-p2\hrent-api\target\hrent-0.0.1-SNAPSHOT.jar` |

## 8. 复现/续跑命令

```powershell
# 看提交
git -C C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-p2 log --oneline -6

# 编译
$env:JAVA_HOME='D:\java\jdk-17.0.14'
& 'C:\Users\Administrator\Desktop\.m2\apache-maven-3.9.16\bin\mvn.cmd' -o -q -DskipTests package `
  -f C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-p2\hrent-api\pom.xml

# 启动（隔离库/端口）
# DB_URL=jdbc:mysql://127.0.0.1:3306/house_rent_perf2...
# --server.port=18086 --management.server.port=19094
```

MOCK 回调签名样例见 `docs/media-check-integration.md` 第 3.2 节；演示全流程见 `docs/demo-runbook.md`。

## 9. 已知风险清单（按优先级）

1. **P0 合并基线**：`round1-done` 落后 main 3 个提交，直接合并可能丢修复；先确认。
2. **P1 真实微信未联调**：MOCK 通过不等于真实回调通过；上线前必须按 `docs/media-check-integration.md` 检查清单逐项验证。
3. **P1 Flyway 版本冲突**：V50 被占用时需重排；不要修改已执行的 V50。
4. **P2 状态机包含 REVIEW**：提示词只要求 PENDING→PASS/REJECT，当前保留 REVIEW→REJECT 升级；如产品要求严格二态需另开任务。
5. **P2 失败重放未做混沌测试**：仅用预置 FAILED 事件验证调度器。
6. **P2 `.env.example` 的 Mock 默认开启**：仅适合本地演示；生产复制后必须改 false。
