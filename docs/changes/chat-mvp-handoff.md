# chat-mvp 交接（B/C 与集成方）

## 需要集成方做的注册（本线按红线未改）

1. 小程序 `hrent-wechat/app.json` pages 数组追加（本线未改 app.json）：
   - `"pages/chat/list"`
   - `"pages/chat/room"`
2. Web 路由 `hrent-web/src/router`（本线未改 router）为 `view/v2/ChatModeration.vue` 注册管理端菜单项（建议放「内容审核」分组，仅 role=2 可见）。
3. 部署侧：`.env.example` 建议补 `FEATURE_CHAT_ENABLED`（默认 false）；本线未改部署与 .env.example（红线）。

## 本线产出

- 后端：`com.wt.hrentSystem.chat.*`（entity/dao/service/controller）+ `mapper/chat/*.xml` + V60/V61 + `ChatRelationDao`
- 配置：`hrent.feature.chat-enabled`（FEATURE_CHAT_ENABLED，默认 false 时聊天接口 403、数据保留）
- 小程序：`pages/chat/list.*`、`pages/chat/room.*`、`config/path.js` 聊天路径
- Web：`view/v2/ChatModeration.vue`、`network/v2.js` chat 三接口
- 测试：`ChatHashChainTest`/`ChatModerationCheckerTest`/`ChatServiceTest`/`ChatAdminServiceTest` 共 33 用例
- 文档：`docs/changes/chat-mvp.md`、`chat-mvp-demo.md`、`chat-demo-cleanup.sql`

## 接口速查（token 只走 header）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | /api/v2/chat/conversations?page=&pageSize= | 我的会话 |
| POST | /api/v2/chat/conversations {houseId} | get-or-create（须与房源有在租/申请关系） |
| GET | /api/v2/chat/{convId}/messages?before=&after=&limit= | 时间轴拉取（游标为消息 id，默认 20） |
| POST | /api/v2/chat/{convId}/messages {content, clientMsgId} | 发文本（幂等；禁言/关闭拒绝） |
| GET | /api/v2/chat/poll?after=&limit= | 跨会话批量拉新（轮询） |
| GET | /api/v2/admin/chat/disputes | 纠纷队列（±5 上下文） |
| GET | /api/v2/admin/chat/{convId}/verify | 哈希链校验（tamperedIds） |
| POST | /api/v2/admin/chat/{convId}/moderate {action,targetRole?,reason?} | WARN/MUTE/UNMUTE/CLOSE |

## B/C 协作边界

- B（布局工程）与 C（3D H5）零文件交集；聊天入口挂点由 B 在小程序 tabBar/个人中心决定，本线只提供页面路径。
- 若后续接真实内容安全 API：替换点在 `ChatModerationChecker.check()` 单一出口，消息结构与审核状态机不变。
