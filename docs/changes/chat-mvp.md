# chat-mvp：聊天 + 纠纷检测 MVP（阶段三独立线）

- 分支：`feat/chat-mvp`（worktree `..\hrent-chat-mvp`，基线 tag `round2-done` = e5d0f13）
- 隔离：schema `house_rent_chat` / Redis DB 4 / 端口 18090 / Flyway 仅 V60–V61（占用 V60–V69 段，不占 V70+）
- 红线：不改 B 布局工程、C 3D H5、app.json/router、部署与 .env.example；未做图片/PDF/WebSocket/真实内容安全 API/消息 update-delete/token 放 URL

## 哈希口径差异（契约为准）

审查文档 §7.1 verify 伪代码为 `sha256(prev + self + content)`，与本契约 `self_hash = SHA-256(prev_hash + senderId + content)` 口径不一致。
**本线按契约实现**：`prev_hash`（64 个 0 为创世）+ `senderId` + `content` 的 UTF-8 字节做 SHA-256，小写十六进制 64 位。校验接口逐条重算，不一致记录进 `tamperedIds`。差异在此登记，未回改审查文档。

## 数据层（V60/V61）

| 问题 | 改法 | 验证 |
| --- | --- | --- |
| 表结构与现有 id 类型混用风险 | 对齐现有 `VARCHAR(32)`（UUID 去横线）；V60 `hrent_conversation`（uk_conv house+landlord+tenant、version 乐观锁）；V61 `hrent_chat_message`（append-only、`KEY(conversation_id, created_at)`、`uk_client_msg` 幂等、prev/self hash 链） | 建表用 `CREATE TABLE IF NOT EXISTS`，Flyway checksum 稳定；启动 25 个迁移全部 applied |
| created_at 同秒并列影响游标 | `create_time DATETIME(3)` 毫秒精度 + (create_time,id) 复合游标 | 轮询/E2E 无漏消息 |

## 后端（接口 + 审核 + 哈希链 + 管理端）

| 问题 | 改法 | 验证 |
| --- | --- | --- |
| 会话越权 | get-or-create 仅「该房源房东/租客」：发起方须与房源有在租/租房申请/看房申请关系（`ChatRelationDao.countHouseRelations` 单条计数 SQL），房东本人/管理员不可发起；会话与消息仅双方可见 | E2E：无关系 carol 建会话 403；房东自建 400；carol 拉会话消息 403、列表空集；get-or-create 幂等同 id |
| 关系判定误拒合法租客（实测） | 初版走 `hrent 实体 findList` 富化链路，历史 `view_time` 短格式（`2026-12-10 10:00`）无法转 Timestamp → 整条 findList 抛出 → 吞掉后 fail-closed 误拒。改为 count SQL（不水化实体）；catch 补 `log.error`（禁止静默吞错） | 单测 33/33；E2E bob（有看房申请）建会话 200 |
| 敏感词消息 | 本地 DFA（`ChatModerationChecker`，复用 AiGuardrail 词表兜底）：命中仍入库（电子证据）+ `is_flagged/flag_reason/moderation_status=REVIEW`；接收方看到占位「消息审核中，暂时无法查看」（`contentHidden`），发送方可见原文 | E2E：发送 200 标记入库；alice 端占位；bob 端原文；admin 队列见原文 |
| 消息幂等 | `clientMsgId` 经 `uk_client_msg` 去重，重复提交 `dedup=true` 返回已存在消息 | E2E：重发 cm-002 → dedup=true，库内 1 行 |
| 无删改端点 | 控制器仅 GET/POST；无 @PutMapping/@DeleteMapping | 残余扫描 0 命中 |
| 哈希链 | 发送事务内对会话行锁（`getForUpdate`）串行化，链不并行分叉；`verify` 逐条重算，输出 tamperedIds | E2E：改库前 OK；手工 UPDATE content 后 status=TAMPERED 精确报出被改 id |
| 管理端 | `/api/v2/admin/chat/disputes`（标记消息 ±5 上下文）、`/{convId}/verify`、`/{convId}/moderate`（WARN/MUTE(TENANT\|LANDLORD)/UNMUTE/CLOSE，version 乐观锁）；状态 0/1/2/3/4 迁移后写系统通知消息 | E2E：WARN→1 禁告可发；MUTE 租客→2 发送 403 且房东不受影响；UNMUTE→0；CLOSE→4 双方 403 |
| poll SQL 歧义（实测） | `findSince` 双表 join 且 select 列无表前缀 → `Column 'id' ambiguous` 500；改 IN 子查询保持单表 select | E2E：poll 200 返回增量 |
| ApiExceptionHandler 未覆盖 chat 包 | basePackages 增加 `com.wt.hrentSystem.chat` | 异常返回统一 v2 JSON（traceId） |

## 前端

- 小程序 `pages/chat/list`（会话列表）+ `pages/chat/room`（消息气泡、5s 轮询增量、clientMsgId 幂等发送、禁言/关闭输入区禁用）；`config/path.js` 增加聊天路径。
- Web `view/v2/ChatModeration.vue`（纠纷队列 + ±5 上下文 + 警告/禁言/解禁/关闭 + 哈希链校验结果内联）；`network/v2.js` 增加 chatDisputes/chatVerify/chatModerate。
- **未改 app.json 与 web router**（红线）：入口注册见 `docs/changes/chat-mvp-handoff.md`。

## 验收对照

| 验收项 | 结果 |
| --- | --- |
| 两用户建会话互发文本，第三人 403/空集 | ✅ A1–A6 |
| 敏感词入库 + 接收方占位；管理端队列 ±5 上下文 | ✅ B2/B4、C1 |
| 警告/禁言/关闭生效；禁言用户发消息被拒 | ✅ C3–C9b |
| 哈希链校验发现手工改库；无消息删除接口 | ✅ D1–D3、F1 |
| 迁移可重复执行；测试数据一键清理 | ✅ IF NOT EXISTS + `docs/changes/chat-demo-cleanup.sql` |

## 风险

1. 「仅该房源房东/租客」按“发起方须与房源有在租/申请关系”实现（对齐 SEC-13 业务关系口径）；若产品侧要放开「纯咨询」，需再加白名单开关（改法集中在 `ChatService.hasHouseRelation`）。
2. 警告/禁言/关闭会写入系统通知消息（sender_role=2，无 clientMsgId）；计入消息总数与哈希链，属设计内证据。
3. 敏感词为本地 DFA（契约明确不做真实内容安全 API）；词表随 AiGuardrail 兜底，命中率依赖词表维护。
4. 轮询 5s 间隔为体验/负载折中；大会话量下建议游标分页拉取（接口已支持 before/after）。
5. E2E 期间出现过两类数据层坑（实体 Date 反序列化、join 列歧义），均已按上表修复并有单测/E2E 覆盖；遗留 hrent 实体层同类隐患（其他页面 findList 遇脏格式数据同样会抛）不属本线范围，已登记。
