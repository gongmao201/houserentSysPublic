# sec-p0-handoff · A 线交付给 B/C 线的配合项

基线：`63c5cf6` · 分支：`feat/sec-p0` · 日期：2026-12-06

---

## 1. 跨线契约（三线必须一致）

### 1.1 拒绝原因 `rejectReason`
| 项 | 值 |
|---|---|
| JSON 字段名 | `rejectReason` |
| DB 列名 | `reject_reason`（V23，两表均已加） |
| 类型 | 字符串，**1–100 字，拒绝时必填** |
| 申请表 | `hrent_apply_view` / `hrent_apply_rent` |
| 查询返回 | 实体原样返回（历史 NULL 不报错） |
| C 线用法 | 拒绝弹窗输入原因，提交带 `rejectReason`；列表/详情展示 |

### 1.2 AI 标识 `aiGenerated`
| 项 | 值 |
|---|---|
| 字段名 | `aiGenerated`（boolean） |
| 哪些响应 | recommend / reason / listingCopy / collectionScript / repairTriage（含规则 fallback） |
| C 线用法 | **字段缺失时也要渲染「〖AI生成内容〗」角标**（合规优先） |
| 附加 | 命中敏感词时另有 `degraded=true`，文案已替换为模板 |

### 1.3 AI 指标（A 埋点，B 告警）
| Prometheus 指标 | 含义 |
|---|---|
| `hrent_ai_calls_total` | AI 调用总次数（含降级/缓存） |
| `hrent_ai_degraded_total` | 护栏替换 / 规则降级次数 |
| `hrent_ai_tokens_total{scope="day"}` | 当日 token 用量 |
| `hrent_ai_http_errors_total{status="429"}` | 上游 HTTP 错误（429=限流） |

指标名 Micrometer 自动补 `_total`；Meter 名未带 `_total` 后缀。
出口：`GET :9090/actuator/prometheus`。

---

## 2. 给 B 线（性能/部署）的配合项

### 2.1 `.env.example`（B 线文件，A 不改）
请补齐（与 M7 默认安全一致）：
```
TOKEN_SECRET=change-me
TOKEN_REQUIRE_SECRET=true
# 本地开发若不设 TOKEN_SECRET，必须显式：
# TOKEN_REQUIRE_SECRET=false
```
不设 `TOKEN_SECRET` 且 `TOKEN_REQUIRE_SECRET` 未显式关 → 启动失败（错误信息含变量名）。

### 2.2 Flyway 号段占用
- **已用：V22、V23**（V22=house_resource.version，V23=reject_reason）
- B 线继续用 **V30–V39**，勿占用 V22–V29。

### 2.3 告警规则（M7 of B 线）
请基于上述四指标写：
1. AI 日预算 80%：`hrent_ai_tokens_total{scope="day"}` 对阈值
2. 降级率 >30%：`rate(hrent_ai_degraded_total[5m]) / rate(hrent_ai_calls_total[5m])`
3. 429 连续 5 分钟：`hrent_ai_http_errors_total{status="429"}`

### 2.4 启动验证顺序建议
A 的 V22/V23 与 B 的 V30+ 按序执行；Docker 全量启动后确认 Flyway 迁移全部 applied。

---

## 3. 给 C 线（前端）的配合项

1. **rejectReason**：拒绝弹窗必填、≤100 字、带计数器；查询结果展示。
2. **aiGenerated 角标**：AI 推荐/理由/话术响应尾部加「〖AI生成内容〗」；字段缺失也渲染。
3. `degraded=true` 时可额外提示「内容已过滤，以房源页为准」（可选）。

---

## 4. A 线发现、但不动手的别线问题（仅记录）

| 文件 | 问题 | 归属 |
|---|---|---|
| `HouseResourceDao.xml` | tag_id `${item.id}` 拼接注入（审计 P0-04）；标签过滤 | B 线 |
| `FileUpLoadUtils.java` | 存量上传无魔数/大小限制 | B 线 |
| `UserDao.xml` | orderBy `${page.orderBy}` 注入面（Page 已做白名单，建议 B 复核所有 `${orderBy}`） | B 线 |
| `.env.example` | 缺 TOKEN_SECRET / TOKEN_REQUIRE_SECRET（见上） | B 线 |

---

## 5. 联调清单（合并后）

1. 空 id 调 `/message/delete` → 0 行删除
2. 租客 A 删/改 B 的 collection/rent/apply → 403/空
3. 不设 TOKEN_SECRET 启动失败；设置后启动成功
4. 微信新用户 password=BCrypt
5. 50 线程抢最后名额：1 成功 49×409；Redis 断开仍不超卖
6. 拒绝必须带 rejectReason；租客可见
7. AI 输出均有角标；命中敏感词返回模板 + degraded 计数 +1
8. `/actuator/prometheus` 可见四指标
