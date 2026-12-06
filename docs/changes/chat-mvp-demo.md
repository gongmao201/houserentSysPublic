# chat-mvp 3 分钟演示脚本

前置：后端已起（`house_rent_chat` / 端口 18090 / `FEATURE_CHAT_ENABLED=true`）；演示账号 alice(房东)/bob(租客)/carol(无关)/dave(超管) 已建，房源 `H-CHAT-DEMO-1` 归属 alice，bob 有看房申请关系。
下面 curl 的 `$B=http://127.0.0.1:18090/hrent`，token 用 `loginJson` 获取（演示前先登录四账号存 `$TK_*`）。

## 0:00–0:30 两账号建会话（+ 第三人被拒）

```bash
curl -s -X POST "$B/api/v2/chat/conversations" -H "token: $TK_bob" \
  -H "Content-Type: application/json" -d '{"houseId":"H-CHAT-DEMO-1"}'            # 200，返回 convId
curl -s -X POST "$B/api/v2/chat/conversations" -H "token: $TK_carol" \
  -H "Content-Type: application/json" -d '{"houseId":"H-CHAT-DEMO-1"}'            # 403 仅房东/有往来租客
curl -s "$B/api/v2/chat/$CONV/messages?limit=5" -H "token: $TK_carol"             # 403 无权访问该会话
```

## 0:30–1:15 互发 + 敏感词占位

```bash
curl -s -X POST "$B/api/v2/chat/$CONV/messages" -H "token: $TK_bob" \
  -H "Content-Type: application/json" -d '{"content":"你好，这套房还在吗？","clientMsgId":"cm-001"}'
curl -s -X POST "$B/api/v2/chat/$CONV/messages" -H "token: $TK_bob" \
  -H "Content-Type: application/json" -d '{"content":"来做刷单返利，日赚500","clientMsgId":"cm-002"}'
# alice 侧拉消息：cm-002 显示占位「消息审核中，暂时无法查看」(contentHidden=true)
curl -s "$B/api/v2/chat/$CONV/messages?limit=10" -H "token: $TK_alice"
```

## 1:15–2:00 管理端队列 → 警告/禁言/关闭

```bash
curl -s "$B/api/v2/admin/chat/disputes" -H "token: $TK_dave"                     # 标记消息 + ±5 上下文
curl -s -X POST "$B/api/v2/admin/chat/$CONV/moderate" -H "token: $TK_dave" \
  -H "Content-Type: application/json" -d '{"action":"WARN","reason":"演示警告"}'   # status=1，仍可发言
curl -s -X POST "$B/api/v2/admin/chat/$CONV/moderate" -H "token: $TK_dave" \
  -H "Content-Type: application/json" -d '{"action":"MUTE","targetRole":"TENANT"}' # status=2
curl -s -X POST "$B/api/v2/chat/$CONV/messages" -H "token: $TK_bob" \
  -H "Content-Type: application/json" -d '{"content":"还能说话吗","clientMsgId":"cm-004"}'  # 403 已被禁言
curl -s -X POST "$B/api/v2/admin/chat/$CONV/moderate" -H "token: $TK_dave" \
  -H "Content-Type: application/json" -d '{"action":"CLOSE","reason":"纠纷升级"}'   # status=4 双方禁发
```

## 2:00–2:40 手工改库 → verify 报 TAMPERED

```bash
mysql -uroot -p house_rent_chat -e \
  "UPDATE hrent_chat_message SET content='被篡改的内容' WHERE id='<cm-002 的消息 id>';"
curl -s "$B/api/v2/admin/chat/$CONV/verify" -H "token: $TK_dave"
# → {"ok":false,"status":"TAMPERED","tamperedIds":["<被改 id>"],"tamperedCount":1}
```

## 2:40–3:00 清库

```bash
mysql -uroot -p house_rent_chat < docs/changes/chat-demo-cleanup.sql
```

要点回顾：越权 403/空集 → 敏感词占位但入库 → 队列含上下文 → 警告/禁言/关闭生效 → 哈希链抓篡改 → 一键清库。
