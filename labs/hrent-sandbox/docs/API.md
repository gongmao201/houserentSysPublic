# API 契约

Base URL：`http://127.0.0.1:8000/api/v1`

所有请求/响应使用 JSON，字段为 camelCase（后端 Pydantic 通过 `toCamel` 别名生成）。时间均为 UTC ISO 8601，例如 `2026-12-05T18:17:00Z`。

## 错误结构

```json
{
  "detail": {
    "code": "VERSION_CONFLICT",
    "message": "服务端已更新到 v2，请刷新或合并后再保存",
    "currentVersion": 2,
    "latest": {}
  }
}
```

| HTTP | code | 场景 |
| ---: | --- | --- |
| 404 | `LAYOUT_NOT_FOUND` | 户型未保存 |
| 404 | `TENANT_NOT_FOUND` | 租客不存在 |
| 404 | `THREAD_NOT_FOUND` | 线程不存在 |
| 404 | `REPAIR_NOT_FOUND` | 工单不属于该线程 |
| 404 | `EVIDENCE_NOT_FOUND` | 证据不存在 |
| 409 | `VERSION_CONFLICT` | 户型版本冲突 |
| 409 | `INVALID_REPAIR_TRANSITION` | 报修状态跳级/回退 |
| 409 | `RENT_ALREADY_PAID` | 本期已支付仍确认收租 |
| 409 | `NOT_A_TENANT` | 看房客户产生租金动作 |
| 409 | `PROSPECT_CANNOT_REPAIR` | 看房客户提交报修 |
| 422 | `LAYOUT_ID_MISMATCH` | URL id 与 body data.id 不一致 |
| 422 | `FLOORPLAN_INVALID` | 户型结构校验失败，附 `issues` |
| 422 | `EMPTY_MESSAGE` | 空消息 |

## 1. 健康检查

`GET /health`

```json
{ "status": "ok", "service": "landlord-sandbox", "timestamp": "2026-12-06T13:20:00Z" }
```

## 2. 户型

### `GET /layouts/{layoutId}`

响应：

```json
{
  "layoutId": "wutong-co-living-02",
  "version": 1,
  "data": {
    "schemaVersion": 5,
    "id": "wutong-co-living-02",
    "name": "梧桐里 · 合租公寓 02",
    "version": 1,
    "canvas": { "width": 2000, "height": 2000, "snap": 50 },
    "rooms": [
      { "id": "room-a101", "name": "A-101", "x": 320, "y": 280, "width": 560, "height": 500, "functionType": "bedroom" }
    ],
    "walls": [],
    "doors": [],
    "windows": [],
    "furniture": [
      { "id": "furn-a101-bed", "type": "bed", "name": "A-101 双人床", "x": 420, "y": 410, "width": 150, "height": 200, "rotation": 0, "roomId": "room-a101" }
    ],
    "comments": [],
    "utility": { "points": [], "routes": [] },
    "updatedAt": "2026-12-05T10:10:00Z"
  },
  "updatedAt": "2026-12-05T10:10:00Z"
}
```

`data.version` 与响应的 `version` 相同，均以服务端为准。`furniture` 为必填数组；旧数据迁移时补 `[]`。家具 `(x, y)` 是中心点，`width × height` 是平面尺寸（cm），`rotation` 顺时针 0–359°，`roomId` / `wallId` 可为空。

`utility` 自 `schemaVersion=5` 起为必填：`points[]` 为水的进/出点、电、燃气落点，`routes[]` 连接两个 point，`kind` 为 `water / drain / electric / gas`，`status` 为 `OK / LEAK / BROKEN`。读取 `schemaVersion<=4` 的旧行时，服务端补 `{"points":[],"routes":[]}` 并在响应中升为 5；PUT 旧版本 payload 返回 422，未知大于 5 的版本拒绝。

### `PUT /layouts/{layoutId}`

请求：

```json
{
  "version": 1,
  "data": {
    "schemaVersion": 5,
    "id": "wutong-co-living-02",
    "name": "梧桐里 · 合租公寓 02",
    "version": 1,
    "canvas": { "width": 2000, "height": 2000, "snap": 50 },
    "rooms": [],
    "walls": [],
    "doors": [],
    "windows": [],
    "furniture": [],
    "comments": [],
    "utility": { "points": [], "routes": [] },
    "updatedAt": "2026-12-05T10:10:00Z"
  }
}
```

规则：

1. `data.id` 必须等于 URL 的 `layoutId`，否则 422。
2. 服务端校验墙体引用、开口 wallId、offset clamp、门宽、房间边界、家具尺寸/旋转/引用等。
3. 若行不存在，创建版本 1；若存在，服务端用单条条件 `UPDATE ... WHERE layout_id = ? AND version = ?` 完成版本比对与写入。
4. 若条件更新 `rowcount=0` 且行已存在，返回 409，`detail.latest` 为完整最新户型，供前端合并。
5. 成功响应同 `GET`，`data.version` / `updatedAt` 使用服务端新值。

PowerShell 示例：

```powershell
$body = Get-Content .\shared\floorplan.starter.json -Raw | ConvertFrom-Json
$payload = @{ version = $body.version; data = $body } | ConvertTo-Json -Depth 20
Invoke-RestMethod -Method Put -Uri 'http://127.0.0.1:8000/api/v1/layouts/wutong-co-living-02' `
  -ContentType 'application/json' -Body $payload
```

## 3. 租客

### `GET /tenants`

返回 `TenantSummary[]`，按租金状态与最近消息排序：

```json
[
  {
    "id": "tenant-chen",
    "name": "陈志远",
    "role": "tenant",
    "roomId": "room-a102",
    "roomLabel": "A-102",
    "monthlyRentCents": 360000,
    "rentStatus": "OVERDUE",
    "rentDueDate": "2026-12-05",
    "paidAt": null,
    "leaseStart": "2026-01-01",
    "leaseEnd": "2026-12-31",
    "avatarTone": "#B5654F",
    "threadCount": 1,
    "openRepairCount": 1,
    "lastMessageAt": "2026-12-05T17:17:00Z",
    "lastMessagePreview": "哥，这个月工资晚两天到，8 号前一定补上，可以吗？"
  }
]
```

### `GET /tenants/{tenantId}/threads`

```json
{
  "tenant": {},
  "threads": [
    {
      "id": "thread-chen",
      "tenantId": "tenant-chen",
      "title": "12 月租金与门锁报修",
      "type": "rent",
      "createdAt": "...",
      "updatedAt": "...",
      "messages": [
        {
          "id": "msg-...",
          "threadId": "thread-chen",
          "sender": "tenant",
          "kind": "text",
          "content": "...",
          "flags": [],
          "meta": {},
          "createdAt": "..."
        }
      ]
    }
  ],
  "repairs": [
    {
      "id": "repair-chen-lock",
      "threadId": "thread-chen",
      "tenantId": "tenant-chen",
      "roomId": "room-a102",
      "title": "门锁转动发涩",
      "faultType": "door_lock",
      "urgency": "MEDIUM",
      "description": "...",
      "status": "IN_PROGRESS",
      "createdAt": "...",
      "updatedAt": "...",
      "resolvedAt": null,
      "history": [{ "type": "created", "at": "..." }]
    }
  ]
}
```

## 4. 追加消息 / 业务动作

### `POST /threads/{threadId}/messages`

请求：

```json
{
  "sender": "landlord",
  "content": "已受理，师傅今天下午上门。",
  "kind": "text",
  "meta": { "channel": "web" },
  "clientRequestId": "landlord-message-7f3c...",
  "effects": {
    "repair": { "ticketId": "repair-chen-lock", "status": "IN_PROGRESS" },
    "rent": { "action": "REMIND" }
  }
}
```

可选身份头：`X-Actor-Role: landlord|tenant`、`X-Actor-Id: tenant-xxx`。请求头角色必须与 `sender` 一致；租客 `X-Actor-Id` 必须等于线程租客；不带头的单机演示会退回 `sender` 作为角色，但 `sender=system` 仍一律 403。

字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| sender | `tenant` \| `landlord` \| `system` | `system` 由外部提交一律 403；生产必须由会话推导 |
| content | string | 1–2000 字符，去首尾空白后不可为空 |
| kind | `text` \| `rent_notice` \| `rent_paid` \| `repair_update` \| `system` \| `viewing` | 租客只能 `text`；阻断时服务端强制回退为 `text` |
| meta | object | 附加信息，合法 effects 写入 `meta.effects`；被抑制时写 `effectsSuppressed` |
| clientRequestId | string | 8–80 字符；同线程重复请求返回首次消息，不重复落库 |
| effects.repair | `{ ticketId, status }` | 仅房东可携带；仅允许 `IN_PROGRESS` / `RESOLVED`，必须符合状态机 |
| effects.rent | `{ action: REMIND \| CONFIRM_PAYMENT }` | 确认收租会把租客状态改为 `PAID` |

响应：

```json
{
  "message": {
    "id": "msg-...",
    "threadId": "thread-chen",
    "sender": "landlord",
    "kind": "repair_update",
    "content": "已受理，师傅今天下午上门。",
    "flags": [],
    "moderation": {
      "action": "RETAIN",
      "score": 0,
      "threshold": 40,
      "blockThreshold": 75,
      "ruleHits": [],
      "displayContent": "已受理，师傅今天下午上门。",
      "evidenceId": null,
      "reasons": ["正常内容"]
    },
    "evidenceId": null,
    "meta": { "effects": { "repair": { "ticketId": "repair-chen-lock", "status": "IN_PROGRESS" } } },
    "createdAt": "..."
  },
  "tenant": {},
  "repairs": [],
  "evidence": null
}
```

命中截断/阻断时：

```json
{
  "message": {
    "content": "【因触发非正常内容规则已截断】",
    "flags": [
      { "rule": "phone", "label": "疑似手机号", "severity": "high", "excerpt": "【原文已封存】", "start": 0, "end": 0 }
    ],
    "moderation": {
      "action": "BLOCK",
      "score": 76,
      "threshold": 40,
      "blockThreshold": 75,
      "ruleHits": [{ "label": "站外引流 / 私下交易", "excerpt": "【原文已封存】" }],
      "displayContent": "【因触发非正常内容规则已截断】",
      "evidenceId": "ev-..."
    },
    "evidenceId": "ev-..."
  },
  "evidence": { "id": "ev-...", "trigger": "MODERATION", "action": "BLOCK", "originalContent": "..." }
}
```

- `content` 是展示文本；原文只存在于 `evidence.originalContent` 与数据库 `messages.content`。
- `TRUNCATE / BLOCK` 不执行 `effects`，因此不会出现“消息被拦截但租金已确认”的部分成功。
- `moderation.ruleHits[].excerpt` 对截断/阻断消息脱敏为 `【原文已封存】`；`FLAG / RETAIN` 保留命中片段与字符区间。

失败：

- `sender=system`、跨角色头、跨租客头：403 `SYSTEM_ACTOR_FORBIDDEN` / `ACTOR_SENDER_MISMATCH` / `ACTOR_TENANT_MISMATCH`。
- 租客携带 effects 或非 text kind：403 `TENANT_EFFECTS_FORBIDDEN` / `TENANT_KIND_FORBIDDEN`。
- 工单不在当前线程：404 `REPAIR_NOT_FOUND`。
- 状态跳级：409 `INVALID_REPAIR_TRANSITION`，附 `currentStatus`。
- 已支付还确认收租：409 `RENT_ALREADY_PAID`。
- 看房客户产生租金动作：409 `NOT_A_TENANT`。

## 5. 创建报修

### `POST /threads/{threadId}/repairs`

请求：

```json
{
  "title": "卫生间上水管持续渗水",
  "faultType": "plumbing",
  "urgency": "HIGH",
  "description": "从昨晚开始滴水，地面已经积水，希望今天上门。",
  "roomId": "room-b201",
  "clientRequestId": "repair-7f3c..."
}
```

约束：

- `title` 2–60 字符；
- `description` 2–600 字符；
- `faultType`：`plumbing | electricity | aircon | door_lock | other`；
- `urgency`：`LOW | MEDIUM | HIGH`；
- 看房客户（`role=prospect`）返回 409；
- `clientRequestId` 8–80 字符；同线程重复请求返回首次工单；
- `roomId` 尚未强制等于租客当前房间；若不一致，服务端接受工单但自动生成 `REPAIR_CONFLICT` 证据，生产应改为直接拒绝；
- 描述命中 `BLOCK / TRUNCATE` 时**不创建工单**，提交证据后返回 422 `REPAIR_CONTENT_BLOCKED`，`detail.evidenceId` 指向授权证据；普通工单卡片与时间线只出现「未生成工单」占位文案。

阻断响应示例：

```json
{
  "detail": {
    "code": "REPAIR_CONTENT_BLOCKED",
    "message": "报修描述触发内容规则，未生成工单",
    "evidenceId": "ev-...",
    "messageId": "msg-..."
  }
}
```

响应：

```json
{
  "repair": {
    "id": "repair-...",
    "status": "PENDING",
    "history": [{ "type": "created", "at": "..." }]
  },
  "message": {
    "sender": "system",
    "kind": "repair_update",
    "content": "租客提交报修工单 · 卫生间上水管持续渗水 · 水电 · 高优先级"
  },
  "repairs": []
}
```

工单与系统消息同事务写入。

## 6. 纠纷纯证据

### `GET /threads/{threadId}/evidence`

查询该会话的证据列表，等价于 `GET /evidence?threadId=...`。

### `GET /evidence`

Query：

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `threadId` | string? | 按会话过滤 |
| `repairId` | string? | 按报修单过滤 |
| `limit` | int? | 默认 50，1–200 |
| `offset` | int? | 默认 0 |

响应：

```json
{
  "items": [
    {
      "id": "ev-34edfabd252e",
      "threadId": "thread-su",
      "tenantId": "tenant-su",
      "repairId": null,
      "messageId": "msg-...",
      "trigger": "MODERATION",
      "status": "SEALED",
      "action": "BLOCK",
      "riskScore": 76,
      "threshold": 40,
      "subjectRoles": ["tenant", "landlord"],
      "ruleHits": [
        { "rule": "phone", "label": "疑似手机号", "severity": "high", "action": "TRUNCATE", "guidance": "...", "excerpt": "【原文已封存】", "start": 0, "end": 0 }
      ],
      "originalContent": "【原文已封存】",
      "displayContent": "【因触发非正常内容规则已截断】",
      "contextBefore": [
        { "id": "msg-...", "sender": "tenant", "content": "【上下文已脱敏】", "createdAt": "..." }
      ],
      "contextAfter": [],
      "note": "自动证据包：联系方式变体、站外引流 / 私下交易、疑似微信号、疑似手机号",
      "createdAt": "2026-12-06T14:23:47Z",
      "createdBy": "SYSTEM_MODERATION",
      "previousHash": "GENESIS",
      "headHash": "5b3cd5c1458f7edf...",
      "chain": [],
      "chainLength": 3,
      "contextBeforeCount": 1,
      "contextAfterCount": 0,
      "redacted": true
    }
  ],
  "count": 1
}
```

### `GET /evidence` / `GET /threads/{threadId}/evidence`

列表默认返回摘要：`originalContent` 为「原文已封存」、`ruleHits.excerpt` 脱敏、`chain` 为空，仅保留 `chainLength`、`contextBeforeCount`、`contextAfterCount` 与 `redacted=true`。需要原文/上下文时必须走单条证据接口并显式授权。

### `GET /evidence/{evidenceId}`

默认返回脱敏详情（原文、上下文内容、命中片段均替换为占位符）。需要原文时额外带：

```http
GET /api/v1/evidence/ev-xxx?includeRaw=true
X-Actor-Role: landlord
X-Evidence-Access: raw
```

缺少 raw 授权返回 403 `EVIDENCE_RAW_FORBIDDEN`；租客视角不允许读取原文。

### `POST /threads/{threadId}/evidence`

手动升级纠纷或补录证据：

```json
{
  "trigger": "DISPUTE",
  "repairId": "repair-su-pipe",
  "note": "租客与房东对维修责任存在争议"
}
```

`trigger`：`DISPUTE | REPAIR_CONFLICT | RENT_CONFLICT | MANUAL`。服务端会对当前线程最近消息做快照，并生成新的 `EVIDENCE_CREATED → MESSAGE_SNAPSHOT → EVIDENCE_SEALED` 链。手动证据仅限房东角色（`X-Actor-Role: landlord`）。

### `GET /evidence/{evidenceId}/export`

```http
Content-Type: application/json; charset=utf-8
Content-Disposition: attachment; filename="evidence-ev-34edfabd252e.json"
X-Content-SHA256: 5b3cd5c1458f7edf...
X-Canonical-SHA256: 8c1e...
X-Integrity-Digest: 5b3cd5c1458f7edf...
Cache-Control: no-store
```

需要 `X-Actor-Role: landlord` + `X-Evidence-Access: raw`；否则 403。

响应体为证据对象加：

```json
{
  "integrity": {
    "algorithm": "SHA-256",
    "verified": true,
    "digest": "5b3cd5c1458f7edf...",
    "canonicalDigest": "8c1e...",
    "fileDigestPolicy": "sha256(response-bytes)"
  }
}
```

`digest` 是证据链 `headHash`；`canonicalDigest` 是对不含 `integrity` 的导出 JSON 做 canonical SHA-256；`X-Content-SHA256` 是**实际响应字节**的 SHA-256，可用 `hashlib.sha256(response.content)` 直接复算。`verified` 只证明内部链与当前正文字段一致，不等同于法律存证或第三方时间戳。

### 触发场景

| trigger | 自动/手动 | 条件 |
| --- | --- | --- |
| `MODERATION` | 自动 | 消息 `TRUNCATE / BLOCK` |
| `REPAIR_CONFLICT` | 自动/手动 | 报修房间与租客档案不一致，或描述被截断/阻断 |
| `RENT_CONFLICT` | 手动 | 收租沟通争议 |
| `DISPUTE` | 手动 | 房东点击“升级” |
| `MANUAL` | 手动 | 补录证据 |

## 7. 导出

### `GET /threads/{threadId}/export`

需要 `X-Actor-Role: landlord` + `X-Evidence-Access: raw`；否则 403 `EVIDENCE_RAW_FORBIDDEN`。

响应头：

```http
Content-Type: application/json; charset=utf-8
Content-Disposition: attachment; filename="thread-thread-chen-export.json"
X-Content-SHA256: 5f0d...        # 实际响应字节摘要
X-Canonical-SHA256: 7a2c...      # canonical JSON 摘要
X-Integrity-Digest: 7a2c...
Cache-Control: no-store
```

响应体：

```json
{
  "schemaVersion": 1,
  "exportedAt": "2026-12-06T13:30:00Z",
  "tenant": {},
  "thread": { "messages": [] },
  "repairs": [],
  "evidence": [],
  "summary": {
    "messageCount": 2,
    "flaggedMessageCount": 0,
    "repairCount": 1,
    "evidenceCount": 0,
    "evidenceReturned": 0,
    "evidenceTruncated": false,
    "repairStatuses": { "PENDING": 0, "IN_PROGRESS": 1, "RESOLVED": 0 },
    "checksumScope": "canonical-json-excluding-integrity;file-digest=sha256(response-bytes)"
  },
  "integrity": {
    "algorithm": "SHA-256",
    "digest": "7a2c...",
    "canonicalDigest": "7a2c...",
    "fileDigestPolicy": "sha256(response-bytes)",
    "evidenceTruncated": false
  }
}
```

证据超过单页 200 条时，`summary.evidenceReturned` 会小于 `summary.evidenceCount`，且 `evidenceTruncated=true`；导出包不会把“截断”伪装成完整。

校验方法（Python，与后端 canonical 规则完全一致）：

```python
import hashlib
import json
import urllib.request

url = "http://127.0.0.1:8000/api/v1/threads/thread-chen/export"
request = urllib.request.Request(
    url,
    headers={"X-Actor-Role": "landlord", "X-Evidence-Access": "raw"},
)
response = urllib.request.urlopen(request)
raw = response.read()
payload = json.loads(raw.decode("utf-8"))
integrity = payload.pop("integrity")
canonical = json.dumps(
    payload,
    ensure_ascii=False,
    sort_keys=True,
    separators=(",", ":"),
).encode("utf-8")
print("file digest matches:", hashlib.sha256(raw).hexdigest() == response.headers["X-Content-SHA256"])
print("canonical matches:", hashlib.sha256(canonical).hexdigest() == response.headers["X-Canonical-SHA256"])
```

后端 canonical 规则：递归按键名字典序排序、数组保持顺序、紧凑分隔符（`,` 与 `:` 无空格）、UTF-8 编码。前端导出使用相同规则（`modules/gameplay/export.ts`）。

## 8. CORS

允许来源：

- `http://127.0.0.1:5173`
- `http://localhost:5173`
- `http://127.0.0.1:4173`
- `http://localhost:4173`

暴露响应头：`Content-Disposition`、`X-Content-SHA256`、`X-Canonical-SHA256`、`X-Integrity-Digest`。

生产需改为白名单域名 + 凭证策略，不要使用通配符。

## 9. 交互式文档

启动后访问 <http://127.0.0.1:8000/docs>，可以直接发请求验证所有契约。Pydantic 模型会显示 camelCase 字段与枚举约束。

## 10. 经营闭环接口

所有经营接口与既有接口共用 camelCase 契约；金额仍为「分」整数。

### `GET /operations/state`

返回当前试营业会话、今日任务、账本汇总、SLA 汇总。

```json
{
  "session": { "id": "session-demo", "day": 1, "totalDays": 3, "status": "ACTIVE", "startedAt": "2026-12-07T02:00:00Z", "settledAt": null },
  "tasks": [
    {
      "id": "task-d1-rent",
      "day": 1,
      "code": "D1_RENT_COLLECT",
      "kind": "RENT",
      "title": "追回 A-102 逾期房租",
      "description": "先确认租客承诺，再执行收租。",
      "targetId": "tenant-chen",
      "reward": 30,
      "penalty": 12,
      "status": "OPEN",
      "progress": "仍未到账",
      "completedAt": null,
      "failedAt": null
    }
  ],
  "ledger": { "period": "2026-12", "chargedCents": 1020000, "paidCents": 660000, "outstandingCents": 360000, "paidRatio": 0.65, "overdueCount": 1 },
  "sla": { "openCount": 2, "breachedCount": 2, "dueSoonCount": 0, "highOpenCount": 1 },
  "relations": { "averageTrust": 50, "lowTrustCount": 0 },
  "evidenceCount": 1,
  "snapshotCount": 0,
  "caseCount": 0,
  "lastSettlement": null
}
```

任务状态由后端事实评估：`OPEN / DONE / FAILED`。完成条件包括工单受理/完结、租客 `PAID`、发出看房确认、创建对应房间快照、关闭案卷、账本应收清零等；前端不得直接写任务状态。

### `POST /operations/settle-day`

请求：

```json
{ "day": 1 }
```

单事务内冻结当天任务、计算分数/等级、写入唯一 `daily_settlements` 并推进 `game_sessions.day`。重复结算已结算日返回已有快照并标记 `alreadySettled=true`；结算非当前天返回 `409 INVALID_SETTLEMENT_DAY`。

```json
{
  "id": "settle-1",
  "day": 1,
  "score": 58,
  "grade": "C",
  "taskResults": [
    {
      "taskId": "task-d1-rent",
      "code": "D1_RENT_COLLECT",
      "title": "追回 A-102 逾期房租",
      "status": "DONE",
      "reward": 30,
      "penalty": 0,
      "progress": "房租已确认到账"
    }
  ],
  "bonuses": ["租约账本已对平 +10"],
  "penalties": ["SLA 超时 -10"],
  "nextDay": 2,
  "completed": false,
  "alreadySettled": false,
  "createdAt": "2026-12-07T11:30:00Z"
}
```

### `GET /tenants/{tenantId}/ledger`

```json
{
  "tenantId": "tenant-chen",
  "period": "2026-12",
  "chargedCents": 360000,
  "paidCents": 0,
  "outstandingCents": 360000,
  "status": "OVERDUE",
  "entries": [
    { "id": "ledger-tenant-chen-2026-12-charge", "tenantId": "tenant-chen", "threadId": null, "period": "2026-12", "entryType": "CHARGE", "amountCents": 360000, "occurredAt": "2026-12-05T00:00:00Z", "note": "2026-12 月租金账单", "messageId": null }
  ]
}
```

`GET /operations/ledger` 返回全量账本汇总，结构同 `PortfolioLedger`。

### `GET /scene-snapshots`

查询参数：`roomId`、`tenantId`、`repairId`、`caseId`、`limit`（默认 20，最大 100）。返回列表含 `imageDataUrl` 与 `imageDigest`。

### `POST /scene-snapshots`

```json
{
  "layoutId": "wutong-co-living-02",
  "roomId": "room-b201",
  "tenantId": "tenant-su",
  "repairId": "repair-su-pipe",
  "caseId": null,
  "cameraPreset": "birdseye",
  "floorLevel": "middle",
  "timeOfDay": 15.5,
  "azimuth": 208.1,
  "elevation": 77,
  "imageDataUrl": "data:image/png;base64,...",
  "caption": "B-201 现场快照"
}
```

服务端校验：必须是 `data:image/png|jpeg;base64,`、解码后 ≤ 2.5 MB、关联房间/租客/工单存在；`imageDigest = SHA-256(图片字节)`。

### 案卷

- `GET /threads/{threadId}/disputes`：线程案卷列表，含关联证据/快照 ID 和事件流。
- `POST /threads/{threadId}/disputes`：`{ title, repairId?, evidenceId?, snapshotId?, note? }`，自动写入 `CREATED / EVIDENCE_LINKED / SNAPSHOT_LINKED` 事件。
- `GET /disputes/{caseId}`：案卷详情。
- `POST /disputes/{caseId}/link`：`{ evidenceId?, snapshotId?, note? }`，重复关联返回 409。
- `POST /disputes/{caseId}/resolve`：`{ decision, note, compensationCents? }`；`decision ∈ COMPROMISE / TENANT_WIN / LANDLORD_WIN / WITHDRAWN`；结案后不可重复结案。

### 报修扩展字段

`RepairTicket` 新增：

```json
{
  "assignee": "李师傅",
  "slaHours": 4,
  "slaDueAt": "2026-12-07T06:00:00Z",
  "slaState": "BREACHED",
  "estimatedCostCents": 12000,
  "actualCostCents": 13800,
  "resolutionNote": "更换上水管接头，闭水测试通过。"
}
```

`POST /threads/{threadId}/messages` 的 `effects.repair` 可携带 `assignee / estimatedCostCents / actualCostCents / resolutionNote`；非法状态跳转仍返回 `422`。

### 租客关系与即时反应

`Tenant` 新增 `trustScore / anxietyScore / satisfactionScore / mood`，`mood ∈ calm / pleased / anxious / upset`。

消息成功产生业务副作用时，响应附带：

```json
{
  "reaction": {
    "tenantId": "tenant-chen",
    "tone": "positive",
    "text": "行，我今晚先转一半，明早补齐。",
    "trustDelta": 5,
    "anxietyDelta": -4,
    "satisfactionDelta": 4,
    "mood": "calm"
  }
}
```

被 `BLOCK` / `TRUNCATE` 的消息不执行收租、报修、看房等 effects；不会伪装成已生效的业务动作。

## 11. 看房预约接口

前缀 `/api/v1/tour-bookings`。时段固定为 `周六上午 10:00`、`周六下午 15:00`、`工作日晚间 19:30`；每个户型每个时段容量 `2`，只统计 `PENDING / CONFIRMED`。

### `GET /tour-bookings/slots?layoutId=`

```json
[
  { "slot": "周六上午 10:00", "taken": 1, "capacity": 2, "available": true }
]
```

只返回余量，不暴露其他租客称呼。

### `POST /tour-bookings`

请求同时接受 camelCase（参观页）与 snake_case（脚本）：

```json
{
  "layoutId": "wutong-co-living-02",
  "layoutName": "梧桐里 · 合租公寓 02",
  "slot": "周六上午 10:00",
  "name": "王先生",
  "note": "想先看采光"
}
```

- `201`：返回 `TourBooking`，状态 `PENDING`。
- `404 LAYOUT_NOT_FOUND`：户型不存在。
- `409 TOUR_SLOT_FULL`：该时段已有 2 组活跃预约。
- `409 TOUR_DUPLICATE`：同一户型同一时段已有同称呼预约。

### `GET /tour-bookings?layoutId=&status=`

房东列表，按 `PENDING → CONFIRMED → CANCELLED`、同状态按创建时间倒序。`status` 可选。

### `PATCH /tour-bookings/{id}`

```json
{ "status": "CONFIRMED" }
```

允许 `PENDING/CONFIRMED → CANCELLED` 或 `PENDING → CONFIRMED`；已取消不能改回，返回 `409 TOUR_CLOSED`。

`PENDING → CONFIRMED` 在同一次 `immediate_transaction` 内写入一条服务端 `system` 消息到最近的 `type=viewing` 线程，正文包含确认时段。响应额外带：

```json
{
  "notifiedThreadId": "thread-zhou",
  "systemMessageId": "msg-xxxx"
}
```

重复确认不重复写消息，两个字段返回 `null`；找不到 viewing 线程时也返回 `null`，不伪造通知对象。普通 `/threads/{threadId}/messages` 仍拒绝外部 `sender=system`。

### `GET /tour-bookings/{id}`

租客凭预约号回查状态，返回单个 `TourBooking`（字段同创建响应）。未知/已清理的 id 返回 `404`：

```json
{ "detail": { "code": "TOUR_NOT_FOUND", "message": "看房预约不存在，可能已被清理" } }
```

不提供按称呼批量查询，避免枚举他人预约；参观页每 15 s 用该接口刷新 `PENDING → CONFIRMED / CANCELLED`。

## 12. 智能逻辑 system 提示

### `POST /threads/{threadId}/system-notice`

需要 `X-Actor-Role: landlord`；租客视角返回 `403 ACTOR_ROLE_FORBIDDEN`。这是服务端生成的系统提示唯一入口，普通 `/messages` 接口声明 `sender=system` 仍返回 `403 SYSTEM_ACTOR_FORBIDDEN`。

```json
{
  "content": "智能逻辑报警：管段「route-l1」检测到泄漏，已触发警报。请尽快登记水电报修。",
  "source": "smart-logic",
  "meta": { "routeId": "route-l1", "sensor": "water_leak" },
  "clientRequestId": "smart-leak-route-l1-abc123"
}
```

请求体不接受 `sender / kind / effects`。服务端固定写入 `sender=system`、`kind=system`，并把 meta 追加为：

```json
{
  "routeId": "route-l1",
  "sensor": "water_leak",
  "source": "smart-logic",
  "systemGenerated": true,
  "businessEffects": false
}
```

响应用 `Message` 而不是消息变更包：没有 `tenant / repairs / reaction / evidence`，明确表示该提示不携带经营副作用。`clientRequestId` 在 `threadId` 内幂等，重复请求返回同一条消息；内容为空返回 `422 EMPTY_MESSAGE`，未知线程返回 `404 THREAD_NOT_FOUND`。

`Floorplan.smart` 随 `GET/PUT /layouts/{layoutId}` 一起读写，不做独立接口；schemaVersion 仍为 5，`smart` 省略时按 `{nodes:[],edges:[]}` 处理。保存时后端会校验节点 subtype/type 一致、房间存在、边界内、边端点存在、不得自环、传感器不得作输入、执行器不得作输出，并拒绝含环图（`422 FLOORPLAN_INVALID`，issues 含“闭环”）。

## 13. 经营决策接口

前缀 `/api/v1/decisions`，不改变 `/api/v1` 契约版本，`schemaVersion` 仍为 5。现金、租金全部用整数分；试营业起始现金 `300000`，日固定支出 `120000`。

### `GET /decisions/state?layoutId=`

返回 `sessionDay / totalDays / cashCents / projectedEndCents / failureReason / pricing / applicants / currentEvent / recap`。中途首次接入决策台时，已过去日期按 `120000/天` 补记支出；没有挂牌价时 `rent=0`，需先保存房源档案。

`pricing` 以 `area_m2 × 8000` 分为市场基准，给出需求分、预计候选人数、预计成交天数与“低于市场 / 贴近市场 / 高于市场 / 显著高于市场”结论。

### `POST /decisions/applicants/generate`

Body `{ "layoutId": "wutong-co-living-02" }`。删除当前 OPEN 候选后按最新挂牌价重生成；已签约则原样返回，不再生成。

### `POST /decisions/applicants/{id}/accept`

Body `{ "roomLabel": "B-202" }`。`willAccept=false` 返回 `409 APPLICANT_REFUSED`；已签约返回 `409 ALREADY_LEASED`；非 OPEN 返回 `409 APPLICANT_NOT_OPEN`；未知候选 `404 APPLICANT_NOT_FOUND`。签约事务内创建 `tenant-app-*`、线程、system 入住消息、CHARGE/PAYMENT 账本，现金增加 `min(挂牌价, 预算)`，其余 OPEN 置 REJECTED。

### `POST /decisions/events/{id}/resolve`

Body `{ "choice": "A" | "B" }`。原子写事件、现金、信任；重复处理 `409 EVENT_ALREADY_RESOLVED`，未知事件 `404 EVENT_NOT_FOUND`。现金 `<0` 写入 `failureReason="试营业现金透支"`。

### 日终结算

`POST /operations/settle-day` 的 `DaySettlement` 新增：

```json
{
  "cashCents": -240000,
  "dailyCostCents": 120000,
  "failed": true,
  "failureReason": "试营业现金透支",
  "decisionRecap": [{
    "eventId": "event-session-trial-3d-3",
    "title": "热水器忽冷忽热",
    "chosenLabel": "更换点火组件",
    "alternativeLabel": "调水压凑合",
    "chosenCashDeltaCents": -180000,
    "alternativeCashDeltaCents": -50000,
    "chosenTrustDelta": 8,
    "alternativeTrustDelta": -6,
    "cashDifferenceCents": 130000,
    "trustDifference": -14
  }]
}
```

失败时等级为 `F`、经营分扣 20、`nextDay=null`、`completed=true`；`decisionRecap` 用“替代方案 − 已选方案”给出机会差，先处理事件再点结算。



## 14. 实验室探针接口

前缀 `/api/v1/lab`。所有响应沿用 `ApiModel` 的 camelCase 别名。

### `GET /lab/scenarios`

返回可用场景配置摘要：

```json
[
  {
    "id": "default",
    "title": "三日试营业",
    "totalDays": 3,
    "startingCashCents": 300000,
    "dailyCostCents": 120000,
    "marketRatePerSqmCents": 8000,
    "eventCount": 3,
    "applicantCount": 4
  }
]
```

场景目录可用 `LAB_SCENARIO_DIR` 覆盖；默认场景用 `LAB_SCENARIO` 指定。

### `POST /lab/probes`

```json
{ "probeId": "digital-twin", "scenarioId": "default", "seed": "seed-a" }
```

返回 201 + `LabProbeRun`。`sessionId` 复用当前 `game_sessions`；空库首次启动才按 `scenarioId` 创建。

### `POST /lab/probes/{runId}/events`

```json
{
  "runId": "probe-...",
  "kind": "action",
  "name": "layout.saved",
  "payload": { "version": 116 },
  "durationMs": 42
}
```

结束后的探针返回 409 `PROBE_ALREADY_FINISHED`；URL 与 `runId` 不一致返回 422 `PROBE_RUN_MISMATCH`。

### `POST /lab/probes/{runId}/finish`

```json
{ "notes": "改图后报告刷新慢", "metrics": { "rating": 3 } }
```

返回 `probe-export-v1`：

```json
{
  "contractVersion": "probe-export-v1",
  "run": {},
  "events": [],
  "summary": {
    "eventCount": 3,
    "eventCounts": { "view.changed": 1 },
    "apiErrors": 0,
    "metrics": { "apiAvgMs": 18 }
  }
}
```

### `GET /lab/probes/{runId}`

同导出结构；不存在返回 404 `PROBE_NOT_FOUND`。

### `GET /lab/probes?limit=20`

按开始时间倒序返回最近运行。
