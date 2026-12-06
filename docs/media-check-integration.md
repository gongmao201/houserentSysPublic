# mediaCheckAsync 联调手册（CMP-02 第二轮加固）

- 适用分支：`feat/perf-p2-integration`
- 回调入口：`POST /hrent/api/v2/pic-audit/callback`
- MOCK 入口：`POST /hrent/api/v2/pic-audit/mock-callback`（仅 `MEDIA_CHECK_MOCK_ENABLED=true`）
- 管理端只读查询：`GET /hrent/api/v2/pic-audit/admin/trace?traceId=...`（需管理员 token）

> 本文区分两件事：**MOCK 验签只证明请求来源与状态机**；**真实微信验签**必须在有 appId / AppSecret / EncodingAESKey / 公网 HTTPS 回调地址的环境单独验证。MOCK 通过不等于微信后台联调通过。

## 1. 真实环境需要准备什么

| 配置 | 用途 | 说明 |
| --- | --- | --- |
| `WECHAT_APP_ID` | 小程序 AppID | 安全模式解密后校验报文尾部 appId |
| `WECHAT_APP_SECRET` | 小程序 AppSecret | 调用 `mediaCheckAsync` 提交图片；也是 MOCK HMAC 的首选 secret |
| `WECHAT_AUDIT_TOKEN` | 回调签名 token | 与微信后台「开发管理 → 消息推送」的 Token 一致；明文模式校验 `signature`，安全模式校验 `msg_signature` |
| `WECHAT_ENCODING_AES_KEY` | 安全模式 AES 密钥 | 43 位；与 AppID 一起做 AES-256-CBC/PKCS7 解密 |
| `MEDIA_CHECK_CALLBACK_URL` | 公网回调地址 | 必须是微信可访问的 **HTTPS** 地址，例如 `https://demo.example.com/hrent/api/v2/pic-audit/callback` |
| `MEDIA_CHECK_MOCK_ENABLED` | MOCK 开关 | 生产必须 `false`；`true` 时额外暴露 mock 端点 |

其他前提：

1. 域名已备案/可被微信访问，证书链完整，TLS 1.2+。
2. 如微信后台要求 IP 白名单，把出口 IP 加入；回调入口不要加登录拦截。
3. 反向代理需保留原始 `Host`/`X-Forwarded-*`；当前签名只取 query 参数，不依赖代理头。
4. 数据库已执行到 `V50__pic_audit_callback.sql`（`pic_audit_event`、`pic_audit_log`、`pic_audit.event_id/fail_count/last_error`）。

## 2. 报文与状态机

### 2.1 微信回调报文（明文/解密后同构）

```json
{
  "trace_id": "wx-trace-xxxx",
  "event_id": "optional-event-id",
  "detail": [
    { "suggest": "risky", "label": 20002, "errcode": 87014 }
  ]
}
```

- `trace_id` 必填，用来反查 `pic_audit.trace_id`。
- `event_id` 可选；缺省时服务端用 `SHA-256(traceId|status|suggest|label|errcode)` 生成稳定幂等键。
- `detail` 可多条，取最严结果：任一 `errcode=87014` 或 `suggest=risky` → `REJECT`；全部 `pass` → `PASS`；其余 → `REVIEW`。

### 2.2 允许的状态迁移

| 当前状态 | 允许迁往 | 说明 |
| --- | --- | --- |
| `PENDING` | `PASS` / `REVIEW` / `REJECT` | 首次回调 |
| `FAILED` | `PASS` / `REVIEW` / `REJECT` | 上次处理异常，定时重放或微信重试 |
| `ERROR` | `PASS` / `REVIEW` / `REJECT` | 提交阶段超过重试上限后的兜底 |
| `REVIEW` | `REJECT` | 人工/二次回调升级 |
| `PASS` | 仅 `PASS` | 终态，重复视为幂等 |
| `REJECT` | 仅 `REJECT` | 终态，禁止回退成 PASS/REVIEW |

- 同状态重复：返回 `DUPLICATE`，不重复写状态。
- 非法回退（如 `REJECT → PASS`）：返回 `IGNORED`，写 `pic_audit_log`，不覆盖当前状态。
- `event_id` 在 `pic_audit_event` 有唯一键；已 `APPLIED/IGNORED` 的事件再次到达直接 `DUPLICATE`。

### 2.3 失败与补偿

- 处理异常：`pic_audit.status=FAILED`、`fail_count+1`、`last_error`；事件置 `FAILED`、`retry_count+1`。
- 定时任务每 60 秒扫描 `state=FAILED AND retry_count<5` 的事件，最多 20 条/轮，重放应用。
- 上传提交链路原有补偿保留：`PENDING` 且无 `trace_id` 超过 1 分钟、`retry_count<5` 的记录由 `findRetryCandidates` 重新提交。
- 队列满/无微信凭证：上传主流程不失败，记录保持 `PENDING` 并打 WARN（fail-open）。

## 3. MOCK 模式演示

### 3.1 启动参数

```powershell
$env:MEDIA_CHECK_MOCK_ENABLED='true'
$env:WECHAT_APP_SECRET='mock-p2-secret-2026'   # MOCK HMAC secret，可用任意本地值
$env:WECHAT_APP_ID=''
$env:WECHAT_ENCODING_AES_KEY=''
# 其余 DB/TOKEN 配置按 demo-runbook
java -jar hrent-api/target/hrent-0.0.1-SNAPSHOT.jar --server.port=18086
```

启动日志应出现：

```text
[CMP-02] mediaCheck MOCK 模式已开启：仅验证 HMAC 与状态机，不代表真实微信验签通过
```

### 3.2 签名规则

- Header：`X-Mock-Timestamp`（Unix 秒）、`X-Mock-Signature`（hex 小写）
- 签名原文：`timestamp + "\n" + body`
- 算法：`HMAC-SHA256(secret, 原文)`；secret 优先 `WECHAT_APP_SECRET`，为空回退 `WECHAT_AUDIT_TOKEN`
- 时间窗：服务端时间 ±300 秒

PowerShell 发送示例：

```powershell
$ts = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
$body = '{"trace_id":"p2-trace-demo","event_id":"p2-event-demo-1","detail":[{"suggest":"risky","label":20002,"errcode":87014}]}'
$secret = 'mock-p2-secret-2026'
$h = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($secret))
$sig = [BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes("$ts`n$body"))).Replace('-','').ToLower()
Invoke-WebRequest -Method Post `
  -Uri 'http://127.0.0.1:18086/hrent/api/v2/pic-audit/mock-callback' `
  -Headers @{ 'X-Mock-Timestamp' = "$ts"; 'X-Mock-Signature' = $sig } `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body)) -UseBasicParsing
```

### 3.3 实测结果（2026-12-06，隔离库 `house_rent_perf2`）

| 场景 | 请求 | 响应 | 数据库结果 |
| --- | --- | --- | --- |
| 首次 87014 违规 | `p2-event-reject-002` | `APPLIED` | `pic_audit.status=REJECT`，事件 `APPLIED`，日志 `APPLIED + ADMIN_NOTIFY` |
| 重复同一事件 | 同一 `event_id` | `DUPLICATE` | 状态不变，事件仍 `APPLIED` |
| 违规后回退 PASS | `p2-event-pass-after-reject` | `IGNORED` | 状态保持 `REJECT`，日志记录 `非法状态迁移 REJECT -> PASS` |
| REVIEW 升级 REJECT | `p2-event-reject-003` | `APPLIED` | `REVIEW → REJECT`，再回退 PASS 为 `IGNORED` |
| 定时重放 | 预置 `FAILED` 事件 | 60 秒内自动完成 | `PENDING → PASS`，事件 `APPLIED` |
| 上传无凭证 | `POST /api/v2/file/upload` | `code=200` | `pic_audit.status=PENDING`，日志 WARN fail-open |
| 违规图从详情消失 | 房源关联该图后回调 | `APPLIED` | 详情 `picList` 从占位图变为空 |

> 失败重放是用「预置 FAILED 事件」验证调度器，不是注入数据库异常；真实 DB 抖动路径未做混沌测试。

## 4. 真实微信无法在本轮验证的项

1. 真实 `mediaCheckAsync` 提交（需要 AppID/AppSecret 与可用额度）。
2. 微信安全模式 AES 解密（需要真实 43 位 EncodingAESKey 与 AppID；代码已实现但未用真实密钥验证）。
3. 微信后台回调 URL 可达性、HTTPS 证书、IP 白名单。
4. 微信侧重试节奏与 `event_id` 实际字段（实现兼容 `event_id` / `Event` / `MsgId`，以真实报文为准）。
5. 管理端红点/消息中心的真实 UI 通知（当前只落 `pic_audit_log` 与 WARN 标记 `[CMP-02][ADMIN-NOTIFY]`）。

## 5. 上线前检查清单

- [ ] `MEDIA_CHECK_MOCK_ENABLED=false`，mock 端点拒绝（`errcode=40400`）。
- [ ] `WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_AUDIT_TOKEN`、`WECHAT_ENCODING_AES_KEY` 均已配置，且不是示例值。
- [ ] `MEDIA_CHECK_CALLBACK_URL` 为公网 HTTPS，微信后台「消息推送」已保存并启用。
- [ ] `V50` 已在目标库执行；`pic_audit_event` / `pic_audit_log` 存在。
- [ ] 用真实图片提交一次，确认 `trace_id` 落库；用微信真实回调确认 `PASS/REVIEW/REJECT`。
- [ ] 人为重复回调一次，确认 `DUPLICATE` 且状态不重复写。
- [ ] 检查日志无 `未配置 WECHAT_APP_ID/WECHAT_ENCODING_AES_KEY` WARN。
- [ ] 确认 `pic_audit_log` 可按 `trace_id` 查询，管理端只读接口仅管理员可访问。
