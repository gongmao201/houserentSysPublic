# 房屋租赁系统改进诊断与 UI/UX 优化方案

> 依据：《房屋租赁管理系统开源项目调研报告》（下称“调研”，2026-12-04）
> 实测：`houserentSysPublicNo.85-master` 源码、`docs/00~45`、`design/tokens.json`、`hrent-api/sql/house_rent.sql`
> 日期：2026-12-04
> 口径：只做增量。存量 103 接口的 URL/参数/响应不改；存量页面路由/名称不改，只加 `meta` 与组件；v2 保持 `/api/v2` + HTTP 200 + `code`；`design/tokens.json` 只增 key，不改旧 key。
> v1.1（2026-12-04）：用户已确认三项决策：① 回归基线以 `docs/48` 为准；② OPPO Pad 5 Pro 13.2" 主要跑 Web 管理端、横屏；③ 押金由平台代管，微信支付/电子签本期只留路径与接口，用模拟支付演示。AI 扩展、DeepSeek 接入与资金链路设计见 `docs/49_AI增强与押金支付落地专项方案.md`。
> v1.2（2026-12-04）：AI P0、AI 五场景后端、押金账本/Mock 支付/电子签后端已落地并通过 50 个单测；本地 Flyway 实际应用 V12/V15/V16/V17（V13/V14/V18 未建，Flyway 允许跳号）。Web 管理端已新增 `/aiWorkbench` 与 `/fundManage` 两个页面并构建通过；小程序入口未接。验收证据见 `docs/50_AI与资金落地验收记录.md`。

## 0. 结论摘要

结论：本项目已越过“能跑”，卡在“能信”。v2 的租约、账单、报修、评分、文件已有状态机、幂等和越权校验；最大风险是存量 103 个接口无鉴权、无 token 时回退管理员。业务三缺口是押金无账本、计费无规则、合同缺签约前状态；UI 已有 tokens 和组件底子，下一步做角色化信息架构与真实 KPI，不做全量重写。

> AI 专项另有一个会直接导致不可用的 P0：项目仍配置 `deepseek-chat`，该模型名已于 2026-07-24 下线；须改 `deepseek-flash` 并显式传 `thinking.type=disabled`，单次输出压到 512 以内。详见 `docs/49` §1/§3.2/§4.1。

## 1. 实测基线：先对齐事实

| 层 | 实测 | 证据 |
|---|---|---|
| 后端 | Spring Boot 2.5.5 + JDK 8；21 个 Controller（存量 14 + v2 7 组）；v2 统一 `ApiResponse`，HTTP 恒 200 + `code`；`traceId` + 全局异常 | `pom.xml`、`api/v2/ApiResponse.java`、`ApiExceptionHandler.java` |
| 数据 | 26 张表（25 业务 + Flyway 历史）；V1~V11；种子 30 套房 / 41 条租约 / 90 条账单 / 50 条评价；2026-12-04 新增 V12/V15/V16/V17 后本地 current=17 | `docs/15`、`sql/house_rent.sql`、`flyway_schema_history` |
| Web | Vue 2.5 + Element-UI 2.15；17 个 `.vue`（15 条业务路由 + 登录/初始化）；`tokens.css` 是唯一十六进制色值来源（17 处），业务代码无散落 hex；源码 0 emoji | `hrent-web/src`、`router/index.js`、`tokens.css` |
| 小程序 | 原生 + Vant；20 个页面；`tokens.wxss`；详情页有 `map`；房东端无房源发布/编辑页 | `hrent-wechat/app.json`、`pages/` |
| 部署 | systemd + Nginx 80 + Prometheus 3 条告警；无 Docker Compose、无备份脚本、无 MinIO | `deploy/`、`scripts/` |
| 文档 | `docs/00~45` 完整，含 DDL、API 契约、W1~W9 验收记录 | `docs/` |

### 1.1 已达标，不要重复投入

- 统一响应、业务码、`traceId`、全局异常；v2 不吐堆栈/SQL。
- 租约状态白名单 + `version` 乐观锁 + `lease_log`；账单 `uk_renting_period` 唯一索引。
- Flyway 迁移 + `verify.sql` 20 项 + 回滚脚本；Actuator/Prometheus；OpenAPI。
- Redis token 吊销 + 降级；BCrypt 新哈希 + MD5 旧哈希双验；登录限流。
- 文件压缩/缩略图/扩展名白名单；小程序隐私协议页；MIT 许可证。
- 种子数据完整，演示不空场。

### 1.2 目标校准与边界

- 本文按“可答辩、可演示、可继续演进”校准，不按百万级并发；P0 是真风险，P1 是业务闭环，P2 是生产化。
- 唯一会改变存量未登录行为的改动是 P0-1：未登录写接口从“200 + 失败”变为“600”，这是修复目标；登录态下响应不变，且用 shadow + 白名单 + 灰度控制。
- 不换框架、不迁 Vue 3、不引入微服务、不为了对齐调研报告把 `BIGINT 分` 改回 `DECIMAL`。
- 不复制 GPL/LGPL 项目的代码、图标、截图、文案；只借鉴信息架构与交互模式，按本项目 tokens 重绘。

## 2. 任务 A：五维差距诊断

### A1 业务与数据模型

| 编号 | 调研依据 | 本项目现状（证据） | 差距 | 建议 | 优先级 |
|---|---|---|---|---|---|
| A1-1 | 调研 §4.5/§6.3：合同 11 态 + `contract_status_log`；多数项目只有 `status` | `hrent_house_renting.status` 0-3（ACTIVE/EXPIRED/TERMINATED/CANCELLED）；`LeaseService` 白名单流转 + `version` 乐观锁 + `lease_log`；`contract` 仅 varchar URL | 缺 DRAFT/PENDING_APPROVAL/PENDING_SIGN；无续租 `parent_id`；合同条款未结构化；到期无定时任务 | P1 新增 `lease_contract`（contract_no、lease_id、terms_json、signed_at、parent_contract_id）+ 4 个前置状态；`hrent_house_renting` 保留履约态；P2 接电子签 | P1 |
| A1-2 | 调研 §4.6：`billing_rule`（周期/基数/递增/免租/水电/滞纳金） | `BillService.createBill` 固定用 `renting.moneyFen`，`payableDate = period + "-05"`；`bill_item` 可手工追加；无规则表/滞纳金 | 所有合同同一账单日与计费方式；押一付三、免租期、年递增、水电分摊、滞纳金都表达不了 | P1 新增 `billing_rule`（contract_id、cycle_type、billing_day、base_fen、escalation_rate、free_days、utility_mode、late_fee_rate、effective_from/to）；默认规则=月付/5 日/固定租金，保证存量行为不变 | P1 |
| A1-3 | 调研 §4.6/§6.4：bill/bill_item/payment/deposit 分表，押金独立建账 | `hrent_rent` + `bill_item` + `uk_renting_period`；`deposit_fen` 只在 `hrent_apply_rent`/`hrent_house_resource`；无 deposit/payment 表 | 押金收取/扣款/退还无账本；退租结算靠备注；支付流水无表（线下凭证字段部分替代） | P1 新增 `deposit_ledger` + `deposit_deduction`；payment 表等在线支付再建；保留 `hrent_rent` 主表，不推翻 D3 | P1（押金）/P2（支付） |
| A1-4 | 调研 §4.6/§13.1 第 7 条：金额用 DECIMAL，禁止 DOUBLE/VARCHAR | 新表 `money_fen/deposit_fen/amount_fen/paid_fen` BIGINT 分；旧 `money/deposit` DOUBLE 只读；触发器 ROUND×100；接口层分 | 双单位并存（元/分）；旧接口仍出 double 元；前端多处 `fen2yuan`；无统一 Money 边界 | 不改为 DECIMAL（BIGINT 分更精确）；P1 统一 `MoneyUtils`，新接口只出分；旧接口加 `*Fen` 字段不改原字段；契约测试 `SUM(items)=amount_fen` | P1（口径）/P2（清理旧字段） |
| A1-5 | 调研 §4.5/§13.1：状态流转日志，审计可追溯 | 有 `lease_log`、`repair_log`；账单/押金/房源审核无日志；`sys_message` 只是通知 | 账单核销、押金扣退、房源审核不可追溯；纠纷无法还原操作链 | P1 新增 `bill_status_log`（bill_id、from、to、operator、reason、created_at）；P2 抽象 `biz_status_log` 统一四类单据；状态变更只走 service | P1 |
| A1-6 | 调研 §6.2：house + room，支持整租/合租 | `hrent_house_resource.rent_type` 0 整租/1 合租 + `people_num`；无 `room` 表；租约关联 house | 合租只能整套定价，不能按房间管理房态/租金/租客 | P2 新增 `room`（house_id、room_no、area、rent_fen、deposit_fen、status）；`hrent_house_renting.room_id` 可空；整租为空；双写+迁移脚本 | P2 |

### A2 架构与安全

| 编号 | 调研依据 | 本项目现状（证据） | 差距 | 建议 | 优先级 |
|---|---|---|---|---|---|
| A2-1 | 调研 §7.1/§13.1 第 6 条：JWT + Redis 黑名单，统一认证 | v2 `V2Context` 严格 600；`TokenBlacklistService` Redis + 降级；存量 `UserUtils` 无 token 回退 admin id=1；无拦截器 | 存量 103 接口实际无鉴权；未登录可读写管理员数据；v2/legacy 双轨 | P0 新增 `LegacyAuthInterceptor`，先 shadow log 再 enforce；白名单 login/register/wechat/静态/健康；写接口先强制；`UserUtils` 去掉 admin fallback（仅 test profile 可开） | P0 |
| A2-2 | 调研 §13.1 第 1 条：服务端校验数据归属 | v2 `assertOwner`/role 校验；存量 `ApplyView/ApplyRent` 保存/删除无归属校验；`findPage` 无 currentUser 时返回全部；前端按钮门控 | 直接调接口可审批他人申请；房东/租客数据范围未在 SQL 强制 | P0 写接口加 `assertOwner`；P1 列表 SQL 强制 currentUser + `@DataScope`；前端门控保留但不作为安全边界；复用 `scripts/w9_authz_check.py` 回归 | P0（写）/P1（读） |
| A2-3 | 调研 §4.7/§13.1 第 2 条：回调验签、金额校验、幂等、对账 | 无在线支付；线下转账 + 凭证 + 房东确认；`channel/voucher_pic/confirm_at`；无 callback | 当前不适用；二期接微信支付时缺 payment 表/验签/金额/幂等/对账 | P2 设计 `payment`/`payment_refund`；统一 `PaymentCallbackService`；未接入前文档明确“无在线支付” | P2 |
| A2-4 | 调研 §7.3/§13.1 第 5 条：禁止 `*` + credentials | `WebMvcConfig` `allowedOriginPatterns("*")` + `allowCredentials(true)` + all headers/methods | 任意站点可带 cookie 调接口；CSRF/数据泄露 | P0 改 `HRENT_CORS_ORIGINS` 环境变量，默认 `http://localhost:8080`；生产同源 Nginx 反代；`Vary: Origin`；禁止 `*` + credentials | P0 |
| A2-5 | 调研 §4.6/§13.1 第 8 条：账单幂等唯一索引 | `uk_renting_period` 唯一；`generate` 预查；`monthlyGenerate` 捕获 DuplicateKey；`version` 乐观锁 | `monthlyGenerate` 无事务边界：bill 插入成功、item 失败会留孤儿账单；`get()` SUM 校验会 500 | P0 抽取 `BillCreateTxService.create()` 加 `@Transactional`，`monthlyGenerate` 走代理；失败回滚；加对账 SQL `bill left join bill_item`；日志带 traceId | P0 |
| A2-6 | 调研 §2.2/§13.1：fastjson CVE、旧依赖、暴露面 | Boot 2.5.5/JDK 8；fastjson 1.2.71；mybatis starter 1.3.0；commons-httpclient 3.1；Actuator health/info/prometheus/metrics 公开；Swagger 开；MyBatis StdOut | 已知反序列化 CVE；旧依赖无补丁；监控/文档公开；SQL 日志泄露 | P0 fastjson 升 1.2.83 + 关闭 autoType；P1 Actuator 仅内网/加 basic auth，Swagger 生产关闭，日志 INFO；P2 Boot 2.7.18/JDK 17 需回归 | P0（fastjson）/P1（暴露面）/P2（升级） |
| A2-7 | 调研 §7.1/§13.1 第 4/7 条：默认口令、密钥、敏感字段 | `.env.example` `TOKEN_SECRET=change-me...`；`TokenSettings` 只 warn；`User.password` 无 `@JsonIgnore`；`/user/get`/`getLoginData` 返回 User；手机号明文 | 未配置密钥时用内置 fallback，可伪造 token；密码哈希可外泄；手机号未脱敏 | P0 生产 profile 下 secret 为空/占位符启动失败；`User.password` 加 `@JsonIgnore`；列表手机号脱敏；日志脱敏 | P0 |
| A2-8 | 调研 §7.1/§7.2：access+refresh、401/600 处理 | token 7 天，无 refresh；v2 logout 吊销；小程序无退出入口；Web 600 跳转；小程序本地存 token | 长 token 泄露窗口；无 refresh；多端下线依赖 Redis 有效 | P1 access 2h + refresh 7d；Redis `login:user:{id}:version`，改密/禁用递增版本；统一 600 跳转；小程序静默刷新 | P1 |

### A3 双端完整度

| 编号 | 调研依据 | 本项目现状（证据） | 差距 | 建议 | 优先级 |
|---|---|---|---|---|---|
| A3-1 | 调研 §5.1/§5.2：Web 后台 vs 小程序用户端职责 | Web 15 routes（含租客/房东/管理员页）；Mini 20 页（含租客 + 房东审批 + 账单/报修/AI）；同账号两端都能进 | 账单/报修双端重复；角色入口不清；Web“新功能 v2”菜单对租客也展示；Mini 房东缺房源管理 | P1 明确“Web=管理/房东作业台，Mini=租客自助+房东轻作业”；角色化首页；重复功能保留但主入口唯一；菜单按角色裁剪 | P1 |
| A3-2 | 调研 §2.1 Daoke-Homestay：租客/房东/管家三角色 | `sys_user.role` 单 INT + `user_role` 表；`V2Context.roles` fallback；前端 0/1/2；无管家/中介；`scope_id` 未用 | 一人多角色有表无切换 UI；无管家/中介；数据范围未落地 | P2 增加 `ROLE_AGENT`/`ROLE_STEWARD`，`user_role.scope_id` 做小区/楼栋范围；Web 角色切换器；API 返回多角色 | P2 |
| A3-3 | 调研 §5.1 + yyzwz/rental-wechat：房屋登记、我的房屋、租客登记、GPS、图片上传 | Mini 有 `pages/apply/handle` 审批、`userInfo/renting` 租约列表、`message`；无房源发布/编辑、无 GPS 选点、无租客登记；房源图片只在 Web 上传 | 房东不能移动端发布/维护房源；不能现场拍照+定位；租客登记缺失 | P1 新增 `pages/house/list`、`pages/house/edit`；`wx.chooseLocation` + `wx.chooseMedia`（3-6 张）；状态 chips；复用 v2 file upload；审核流走 Web | P1 |
| A3-4 | 调研 §5.2 + 写字楼租赁系统：表格工具栏、批量催款、租金统计 | HouseManage 仅行内操作；BillManage 待确认队列逐笔；无 `el-table` selection；无批量审核/催缴/导出 | 30+ 房源审核、90+ 账单催缴效率低；无 CSV 导出 | P1 加 selection + 批量通过/上架/下架；账单批量催缴（站内信）+ CSV；部分成功报告；审计日志 | P1 |
| A3-5 | 调研 §3.2：评价窗口、`actual_end_date` 触发 | v2 `LeaseService.terminate` 支持 30 天窗口 + `review` 唯一键；Web 有 LeaseManage/RatingManage；Mini `renting` 只是列表，无退租/评价入口 | 租客端无法退租/评价，30 天窗口形同虚设；房东也需 Web | P1 Mini 租约详情：状态时间线 + 退租确认 + 评价入口（倒计时）；按对象维度（房源 5 维/房东 4 维）+ 文字 + 匿名；提交后展示；申诉入口 | P1 |
| A3-6 | 调研 §9.4：订阅消息授权 | `sys_message` 站内信 + 逾期通知；无订阅消息 | 不打开小程序收不到；账单逾期触达弱 | P2 微信一次性订阅消息：账单到期/报修状态/退租确认；授权后发送；失败回落站内信 | P2 |

### A4 部署与运维

| 编号 | 调研依据 | 本项目现状（证据） | 差距 | 建议 | 优先级 |
|---|---|---|---|---|---|
| A4-1 | 调研 §8.3/§9.1：HTTPS、HSTS、证书 | `deploy/nginx.conf.example` 只 listen 80；certbot 在注释；无 301/HSTS；SSE location 正确 | 生产未强制 HTTPS；小程序 release 不可用；无 HSTS/OCSP | P1 加 443 + 80→301；certbot；HSTS；TLS1.2+；`ssl_stapling`；域名从 env 注入；SSL Labs A | P1 |
| A4-2 | 调研 §8.4：Docker Compose 一键拉起 | 无 compose；systemd + 手工 MySQL/Redis；`.env` + start 脚本 | 环境不一致；新成员上手慢；无健康检查/依赖顺序；CI 无法一键起 | P1 `docker-compose.yml`（mysql8、redis7、api、nginx；可选 prometheus/grafana）；healthcheck；volumes；`.env`；保留 systemd 作为备选 | P1 |
| A4-3 | 调研 §8.2（迁移与版本）：Flyway/Liquibase，禁止手工改生产表 | V1-V11；baseline 0；validate；clean-disabled；`verify.sql` 20 项；rollback 脚本 | 无 CI 迁移测试；`out-of-order=false`；V11 demo admin 密码是生产风险；rollback 手工 | P2 CI 起 MySQL 容器跑 V1-V11 + verify.sql；禁止修改已应用迁移；V12+ 只前进；每季 rollback 演练 | P2 |
| A4-4 | 调研 §8.4（备份与监控）：每日全量 + binlog，3 条告警 | Prometheus + 3 alerts + Actuator；仓库内无备份脚本；无 Grafana/Loki；无异地；无恢复演练 | 数据丢失风险；告警无接收端；日志无聚合；RTO/RPO 未验证 | P1 `deploy/backup.sh`（mysqldump 每日 + binlog + 7 天保留 + 每周异地）；systemd timer；Alertmanager webhook；Grafana；恢复演练 | P1 |
| A4-5 | 调研 §3.4/§13.1：MinIO 私有桶 + 签名 URL | 本地 `static/images`；`FileService` 压缩/缩略图；无对象存储；无备份 | 单机磁盘；扩容/迁移难；合同附件无私有读 | P2 `FileStorage` 接口；local 默认，MinIO profile；签名 URL；生命周期；迁移脚本 | P2 |
| A4-6 | 调研 §8.4：日志聚合、业务指标 | `V2TraceFilter` traceId；MyBatis StdOut；无 JSON；无业务指标 | 生产日志量大；无法按 traceId 聚合；无账单生成/失败/逾期率指标 | P1 logback JSON + MDC traceId；关闭 StdOut；Micrometer counter（bill/repair/rating）；Grafana | P1 |

### A5 合规

| 编号 | 调研依据 | 本项目现状（证据） | 差距 | 建议 | 优先级 |
|---|---|---|---|---|---|
| A5-1 | 调研 §10：GPL/LGPL 传染性、LICENSE/NOTICE | MIT；依赖多为 Apache/MIT；无第三方清单/NOTICE；素材来源未登记 | 许可合规材料缺失；商用尽调会被问 | P2 `THIRD_PARTY_NOTICES.md`；`mvn license`/`npm license-checker`；素材来源表；保留 MIT | P2 |
| A5-2 | 调研 §13.2：敏感个人信息加密、最小化、授权、审计 | 收手机号/openid/姓名/头像；无身份证；有协议页；密码 BCrypt；手机号明文；Web 列表展示；无同意记录；无注销/导出 | 未分级/加密/脱敏；无授权记录；无注销/数据导出；日志可能含手机号 | P1 数据分级；手机号/邮箱 AES-GCM 加密；UI 脱敏；首登同意 + 版本；注销/导出申请；日志脱敏；留存策略 | P1 |
| A5-3 | 调研 §9.1/§9.2：request/upload/download 域名、MP_verify、HTTPS、备案 | `config/env.js` TRIAL_HOST/RELEASE_HOST 为空；无 `MP_verify_*.txt`；appid 为 `<YOUR_WECHAT_APPID>` 占位符；开发工具可绕过 | release 无法请求；域名未备案/白名单；校验文件缺失；上传域名未配 | P0（发布）填 release host；小程序后台配 4 类域名；`MP_verify_*.txt` 放 `hrent-api/src/main/resources/static/` 或 Nginx root；HTTPS 验证；P1（演示） | P0（发布）/P1（演示） |
| A5-4 | 调研 §9.4/§13.2：隐私协议、订阅消息授权 | `pages/userInfo/agreement` 静态文本；无 `__usePrivacyCheck__`；无首启同意；`getUserProfile/getPhoneNumber` 有授权 | 微信隐私合规未满足；无同意记录；协议版本未管理 | P1 `__usePrivacyCheck__` + `wx.requirePrivacyAuthorize`；隐私弹窗 + 链接；记录 userId/version/timestamp；协议更新；撤回入口 | P1 |
| A5-5 | 调研 §10/§13.2：电子签名法、房源核验、合同备案、押金监管 | `contract` 仅 URL；无电子签；房源审核 8 项；无合同备案；押金无监管 | 合同法律效力不足；房源真实性有审核但无核验；押金无监管 | P2 第三方电子签（实名/时间戳/哈希）+ PDF 归档；房源核验字段；按地方政策合同备案；押金监管账户如适用 | P2 |
| A5-6 | 调研 §9/§10：ICP、类目、支付商户 | 无在线支付；无 ICP/域名；无房产类目 | 不能公开运营；支付/类目未具备 | P2/外部：ICP + 小程序类目 + 商户号 + 支付合规；未取得前只做内部演示 | P2/阻塞 |

## 3. 任务 B：UI/UX 优化方案

### 3.1 现有界面盘点

| 端/页面 | 现状 | 主要问题 |
|---|---|---|
| Web 登录/Init | `el-container` + 220px 侧栏 + 56px Header；用户下拉、消息铃 | 无面包屑；侧栏不可折叠；平板竖屏 1024 会横向滚动 |
| Web 数据看板 `ShowData` | 4 个 KPI（含空置率）+ 6 张 ECharts 图 | “本月成交/平均评分”仍标注暂无接口；缺收缴率、账龄、到期；空置率与出租率口径未统一 |
| Web 房源 `HouseManage` | `page-head` + 筛选卡 + 表格 + 抽屉；表格 `height=600` | 无批量选择/审核/导出；固定高度在大屏浪费；类名与 v2 页不一致 |
| Web 账单 `BillManage` | 待确认队列 + 筛选 + 表格；凭证缩略图 | 做得好；缺账龄桶、批量催缴、CSV；按钮偏小 |
| Web 租约 `LeaseManage` | 状态标签 + 行内动作 | 无时间线/到期日历；续租入口弱 |
| Web 报修/评分 | 报修 5 步 `el-steps` + 抽屉；评分雷达图 | 交互完整；评分缺审核队列/申诉 |
| Mini 首页 | 搜索 + 标签栏 + 房源卡 | 无筛选/排序；Tab 文字 20rpx（约 10px）偏小 |
| Mini 房源详情 | 轮播 + 价格 + 信息 + 地图 + 房东卡 + 底部双按钮 | 完整；缺“同小区/同价位”；底部安全区需复核 |
| Mini 我的 | 头像 + 4 宫格 + 单元格 | 租客视角为主；房东无“我的房屋/租客登记”；角色切换缺失 |
| Mini 账单/报修 | Tab + 月份分组 + 状态标签；报修多图上传 | 结构好；缺账龄/逾期解释；上传失败重试弱 |
| Mini AI 推荐 | 偏好 chips + 结果卡 | 文案“30 秒”与后端结构化 <1s 目标不一致；结果缺“为什么推荐” |

### 3.2 参考项目 → 对应页面 → 改造动作

> 只借鉴模式，不复制代码/素材。RuoYi 系为 MIT/商业双版本，Daoke 许可待核，lx164 为 LGPL+禁商用，yyzwz 为 GPL-3.0；直接拷贝会有许可污染。

| 参考项目（调研出处） | 可借鉴的界面点（3~5 条） | 本项目对应页面 | 具体改造动作 | 优先级/人天 |
|---|---|---|---|---|
| RuoYi-Vue-Pro / Element Plus（调研 §2.1 项目表、§3.2 后台） | ① 左侧两级菜单 + 面包屑 + 多标签页<br>② 查询表单/表格/分页三段式<br>③ 表格工具栏（批量选择、导出、列设置）<br>④ 统一详情抽屉 560/640<br>⑤ KPI 卡 + 图表卡栅格 | `MyMenu.vue`、`Header.vue`、`HouseManage.vue`、`BillManage.vue`、`ShowData.vue` | ① Header 下加 `AppBreadcrumb`（≤3 级），菜单按“房源/租约/账单/工单/评价/系统”6 组重排；② 抽 `PageHeader/FilterBar/DataTableCard`，统一 `page-head/filter-bar/list-card`；③ `el-table` 加 selection + 批量通过/上架/下架 + CSV；④ 抽屉统一 560（详情）/640（表单），底部固定操作条；⑤ KPI 卡含环比/趋势，替换“暂无统计接口” | P1 / 4.0 |
| Daoke-Homestay（调研 §2.1 项目表、§5 多角色） | ① 租客/房东/管家分角色首页<br>② 房东工作台待办（待确认申请/待收租/待处理报修）<br>③ 租客首页“我的租约/本月账单”<br>④ 多身份切换 | `ShowData.vue`、`MyMenu.vue`、`store/index.js`；Mini `myInfo`、`message` | ① `role` 从 store 取，`ShowData` 渲染 `TenantHome/LandlordHome/AdminHome`；② 房东 3 张待办卡，点击带筛选参数跳转；③ 租客 2 张卡（租约/账单）+ 报修入口；④ `user_role` >1 才显示切换器，否则隐藏 | P1 / 3.0 |
| lx164/house（调研 §2.1 项目表、§9 小程序） | ① 首页分类 tab + 卡片流（封面/标题/标签/价格）<br>② 详情轮播/价格卡/信息卡/地图/房东卡/底部双按钮<br>③ 房贷计算器工具页<br>④ 公告/公司介绍<br>⑤ 隐藏管理入口（不借鉴） | Mini `pages/index`、`pages/index/houseInfo`；新增 `pages/tool/calculator` | ① 搜索下加 sticky 筛选/排序（区域/价格/户型/排序），保留 tagbar；② 卡片 16:9 封面、2 行标题、3 个标签、价格右对齐、“新上”角标、骨架屏；③ 详情加“同小区/同价位”3 卡 + 安全区底栏；④ 计算器等额本息/等额本金，纯前端；⑤ 管理入口用角色登录，不做 5 连击 | P1 / 3.0（计算器 1.0） |
| yyzwz/rental-wechat（调研 §2.1 项目表、§5.1 小程序） | ① 房屋登记（地址 + GPS + 图片）<br>② 我的房屋（状态/房间/租客）<br>③ 租客登记/查询<br>④ 手机号一键登录<br>⑤ 多图上传预览 | Mini 新增 `pages/house/list`、`pages/house/edit`、`pages/tenant/list`；Web `HouseManage` | ① `wx.chooseLocation` 回填 lat/lng/address；`wx.chooseMedia` 3-6 张，压缩后走 v2 file；② 房屋列表 status chips（审核中/已发布/已租/下架）+ 编辑/上下架；③ 租客只读列表（姓名脱敏/租期/账单状态）；④ 房东认证用 `getPhoneNumber`，管理员仍账号密码；⑤ 上传组件统一预览/删除/进度 | P1 / 4.0 |
| 写字楼/商铺租赁系统（React + Ant Design，调研 §2.1 项目表、§5.2 功能模块） | ① 租赁 BI 看板（出租率/租金/逾期/到期）<br>② 租金统计按月/项目<br>③ 合同/催款工作台<br>④ 批量催款函导出<br>⑤ 租赁剖面图（改为小区/楼栋分布） | `ShowData.vue`、`BillManage.vue`、`LeaseManage.vue` | ① 4 KPI：出租率（由现有空置率换算）、当月应收/实收/收缴率、逾期金额/笔数、30 天内到期租约；② 12 个月应收/实收柱线图 + 收缴率；③ 账龄桶 0-7/8-30/31-60/60+；④ 批量催缴站内信 + CSV；⑤ 用小区/楼栋分布替代剖面图，ECharts treemap/bar | P1 / 2.5 |

### 3.3 统一视觉规范 v1.1（tokens 只增不改）

| 类别 | 现有 token | v1.1 建议 | 用法 |
|---|---|---|---|
| 主色 | `brand.primary #0B6EF8` | 保留；新增 `brand.text #0958D9` | 主色用于填充/按钮；正文链接用深色，保证对比度 |
| 辅助色 | `brand.accent #FF9500` | 保留 | 只用于徽标/评分/重点图标，不用于正文 |
| 语义色 | success `#22C55E`、warning `#F59E0B`、danger `#EF4444`、info `#64748B` | 保留填充；新增 `successText #15803D`、`warningText #B45309`、`dangerText #B91C1C`、`infoText #475569` | 标签底色用原色，文字用 Text 变体 |
| 中性色 | text `#1F2937/#4B5563/#9CA3AF` | 新增 `text.mutedStrong #6B7280` | `#9CA3AF` 只用于禁用/装饰；说明文字用 `#6B7280` |
| 数据色 | 无 | 6 色：`#0B6EF8`、`#14B8A6`、`#8B5CF6`、`#FF9500`、`#22C55E`、`#64748B`；负值 `#B91C1C` | 图表固定顺序；同时标数值，不只靠颜色 |
| 间距 | s1~s6 = 4/8/12/16/20/24 | 新增 s7=32、s8=40、s9=48 | 4px 基础栅格；页面 24，卡片 20/24，表格单元 12×16 |
| 字号 Web | 12/14/16/20/28 | 新增 18（适老正文）、24（二级标题）、32（大屏 KPI） | 行高 1.5；金额/指标 `tabular-nums` |
| 字号 Mini | h1 36 / h2 32 / body 32 / caption 26 / price 40 rpx | 新增 30（适老说明）、44（适老标题）、48（适老价格） | 正文不低于 26rpx；适老模式 36rpx |
| 圆角 | card 8 / btn 6 / tag 4 / pill 999 | 保留；Mini 16/12/8/1998rpx | 不一次性改全站，新增组件用新值 |
| 阴影 | card / floating / soft | 新增 `focusRing: 0 0 0 3px rgba(11,110,248,.24)` | 键盘/触控焦点可见 |
| 图标 | Element 图标字体 + Vant 图标 + PNG tabBar/性别图标 | 统一 24px 网格、1.5px 描边；Web 标准图标保留 Element，业务图标用 SVG sprite；Mini 标准用 Vant，业务用 iconfont/@3x PNG；tabBar 必须 PNG；禁用 emoji | 图标颜色继承文字；同一页面不混用三套风格 |
| 布局 | sidebar 220 / header 56 / minWidth 1280 | 新增 `tabletBreakpoint 1024`、`contentMaxWidth 1440`、`sidebarCollapsed 64` | 1024 宽侧栏折叠；内容居中，不无限拉伸 |

> 关于“统一 SVG”：Web 可统一为 SVG sprite；小程序 `tabBar.iconPath` 只接受 PNG/JPG，且 `<image>` 对 SVG 支持不稳定。因此跨端统一的是 **24px 网格、1.5px 描边、同一色板与同一语义**，不是强行同一文件格式；页内业务图标优先 SVG/iconfont，tabBar 用 @3x PNG；emoji 全端禁用。

**对比度实测（WCAG 2.1）**

| Token | 白底 | 页面底 `#F5F7FA` | 判定 | 替代 |
|---|---|---|---|---|
| `#0B6EF8` | 4.57:1 | 4.25:1 | 仅大字/图标；正文不合格 | `#0958D9`（6.16 / 5.74） |
| `#FF9500` | 2.20:1 | 2.05:1 | 装饰/填充 | 不作为文字 |
| `#22C55E` | 2.28:1 | 2.12:1 | 填充 | `#15803D`（5.02 / 4.67） |
| `#F59E0B` | 2.15:1 | 2.00:1 | 填充 | `#B45309`（5.02 / 4.68） |
| `#EF4444` | 3.76:1 | 3.51:1 | 填充 | `#B91C1C`（6.47 / 6.03） |
| `#9CA3AF` | 2.54:1 | 2.37:1 | 仅禁用 | `#6B7280`（4.83 / 4.50） |

### 3.4 Web 管理端 vs 小程序的设计原则差异

| 维度 | Web 管理端（B 端） | 小程序（C 端） |
|---|---|---|
| 目标 | 效率、批处理、可审计 | 单手完成一件事、状态可见 |
| 信息密度 | 高；表格 12-14px，行高 48-56 | 低；一屏一个主任务，正文 32rpx |
| 导航 | 侧栏 + 面包屑，≤3 级；可折叠 | 底部 Tab ≤4 + 页面栈 ≤3；常驻返回 |
| 主操作 | 工具栏 + 行内按钮；支持键盘 | 底部固定主按钮；拇指热区 |
| 状态表达 | 标签 + 表格列 + 筛选 | 步骤条/时间线 + 大白话 + 下一步 |
| 数据展示 | 表格 + 分页 + 汇总行 | 卡片流 + 骨架屏 + 上拉加载 |
| 反馈 | 抽屉/弹窗/Toast；可撤销 | Toast/半屏弹窗；失败可重试 |
| 触控 | ≥48px；主操作 ≥56px | ≥88rpx；主操作 ≥96rpx |
| 性能 | 分页/懒加载；P95 <500ms | 首屏 <2s；图片 ≤200KB；骨架屏 |
| 可访问性 | 焦点环、键盘、200% 缩放 | 系统字体缩放、安全区、对比度 |

### 3.5 适老化与大屏（OPPO Pad 5 Pro 13.2" 等）

| 项目 | Web 管理端 | 小程序 | 大屏落地 |
|---|---|---|---|
| 触控热区 | ≥48×48px；主操作 ≥56px | ≥88rpx（44px）；主操作 ≥96rpx | 横屏按钮不小于 48px，间距 ≥16px |
| 字号 | 正文 16px；表格 ≥14px；适老 18px | 正文 32rpx；适老 36rpx；说明 ≥30rpx | 支持系统 1.15x，不截断 |
| 对比度 | 正文 ≥4.5:1；关键数字 ≥7:1 | 同左 | 避免高亮反光；深色文字为主 |
| 导航层级 | ≤3 级 + 面包屑 | ≤3 层 + 返回 | 侧栏可折叠，不隐藏一级入口 |
| 布局 | 1280 设计；1024 断点折叠侧栏 | 手机 750rpx；平板 `max-width:720px` 居中 | 内容最大 1440px，不拉满 13.2" |
| 表格 | 行高 48-56；固定表头；横向滚动 | 不适用 | 表格字号不小于 14px |
| 焦点 | 3px focus ring；键盘可达 | 不适用 | 外接键盘可用 |
| 动效 | 150ms；尊重 reduced motion | 200ms；不过度动画 | 减少大面积视差 |

补充规则：

- 所有 hover 交互必须有 tap 等价；不允许“只有鼠标才能完成”的操作。
- 不允许用纯颜色表达状态；标签同时给文字/图标。
- 不允许 <24rpx 的正文；说明文字不低于 26rpx，适老 30rpx。
- 1024 宽竖屏不能横向滚动；侧栏折叠为 64px 图标栏，筛选区换行。
- 小程序平板：`app.json` 加 `resizable: true`，页面容器 `max-width:720px; margin:0 auto`；在 375/390/768/1024 四档验收。
- 13.2" 大屏优先横屏；一屏不超过 3 个主操作，避免“满屏按钮”。

### 3.6 UI 实施顺序

1. 先落 tokens v1.1 + 5 个基础组件，不改页面结构。
2. 再做角色化 IA 与三套首页，解决“谁该看到什么”。
3. 然后补真实 KPI/账龄/到期报表，替换占位。
4. 再做批量操作与表格工具栏。
5. 再做小程序房东端与租约/评价闭环。
6. 最后做适老化/大屏逐页验收，避免一次性全站改字号导致溢出。

## 4. 任务 C：可执行优化路线图

### 4.1 P0 立即修（1 周内，4.5 人天；v1.1 含 AI 为 7.0 人天）

| 编号 | 改动文件/模块 | 动作 | 验收标准 | 人天 | 风险与规避 |
|---|---|---|---|---|---|
| P0-1 | `common/config/WebMvcConfig.java`、新增 `common/security/LegacyAuthInterceptor.java`、`common/util/UserUtils.java`、`hrent-web/src/network/*`、`hrent-wechat/config/api.js` | 注册拦截器；白名单 login/register/wechat/静态/健康；先 shadow 7 天；写接口先 enforce；`UserUtils` 去掉 admin fallback | 无 token 调 `/houseResource/save` 返回 code 600；跨房东改他人房源返回 403；103 条接口快照 diff=0（白名单 traceId/时间戳） | 2.0 | 老客户端无 token 被打断：先 shadow + 白名单 + 请求层统一注入 token；按接口灰度 |
| P0-2 | `WebMvcConfig.java`、`.env.example`、`application.yml` | `HRENT_CORS_ORIGINS` 逗号分隔；默认 `http://localhost:8080`；`Vary: Origin`；生产同源关闭 CORS | `Origin: https://evil.com` 无 ACAO；允许域有 ACAO + credentials；OPTIONS 200 | 0.5 | 开发 proxy 失效：保留 localhost；文档写清 |
| P0-3 | `TokenSettings.java`、`User.java`、`UserController.java`、`UserManage.vue` | prod profile secret 为空/占位符启动失败；`@JsonIgnore password`；手机号 `138****8000`；日志脱敏 | `/user/get` 无 password；启动日志无 secret；列表手机号脱敏 | 0.5 | 老前端依赖 password 字段：改为显式 DTO，字段只增不减 |
| P0-4 | `pom.xml`、新增 `common/config/FastjsonConfig.java` | 1.2.71→1.2.83；`autoTypeSupport=false`；`safeMode=true` | 依赖树无 1.2.71；autoType 测试被拒；回归通过 | 0.5 | 序列化差异：固定 `SerializerFeature`；新代码用 Jackson |
| P0-5 | `api/v2/BillService.java`、新增 `api/v2/BillCreateTxService.java` | `createBill` 抽到独立 bean 加 `@Transactional`；`monthlyGenerate` 走代理；失败回滚 | 强制 item 插入异常，bill 行数不变；重复月结不重复；对账 SQL 0 行 | 0.5 | self-invocation 失效：必须跨 bean；加单测 |
| P0-6 | `application.yml`、`deploy/nginx.conf.example`、`deploy/prometheus/prometheus.yml` | Actuator 只开 health/info，prometheus 仅内网；Swagger 生产 `false`；MyBatis 日志 INFO | 公网 `/actuator/prometheus` 403；内网 200；Swagger 404 | 0.5 | Prometheus 抓不到：保留内网 listen/allow；灰度 |

> AI 专项 P0（P0-7~P0-9：DeepSeek 模型名/思考模式、Token 预算、PII 脱敏）见 `docs/49` §4.1，合计 2.5 人天；与本表 4.5 人天合计 P0 为 7.0 人天。

### 4.2 P1 本迭代（3 人并行约 2.5 周，32 人天 + 20% buffer；v1.1 含 AI/模拟支付为 40 人天、约 3.5 周，见下注）

| 编号 | 改动文件/模块 | 动作 | 验收标准 | 人天 | 风险与规避 |
|---|---|---|---|---|---|
| P1-1 | `V12__deposit_ledger.sql`、`deposit/*`、`DepositService.java`、`api/v2/DepositController.java`、`v2/DepositManage.vue`、Mini `pages/userInfo/renting` 押金卡片（不新增页） | `deposit_ledger` + `deposit_transaction` + `deposit_deduction`；租约生效生成应收；平台代管；退租扣款/退款；状态 PENDING_PAYMENT/HELD/DEDUCTION_PENDING/REFUNDED；详见 `docs/49` §3.8/§4.2 | 新建租约→PENDING_PAYMENT；收款→HELD；退租扣 200 元示例→refundable=received-200；退款→REFUNDED；SUM 对账 0 | 3.0 | 存量 `deposit_fen` 口径不一致：迁移脚本 + 双写 1 个版本；以合同为准 |
| P1-2 | `V13__billing_rule.sql`、`bill/entity/BillingRule.java`、`BillService.java`、`BillScheduler.java`、`BillManage.vue` | 规则字段；默认规则=月付/5 日/固定租金；`payableDate` 按 billing_day；免租期跳过；滞纳金按日 0.05% 封顶 20%（建议值，待确认）；`bill_status_log` 记录 UNPAID→MARKED→PAID→VOID | 规则 billing_day=10 生成 10 日账单；免租期不生成；逾期 30 天滞纳金=应收×0.05%×30（封顶）；日志 3 条 | 4.0 | 改变存量账单日：默认规则保持 5 日；先 dry-run 对比 90 条种子账单 |
| P1-3 | `V14__lease_contract.sql`、`lease/entity/LeaseContract.java`、`LeaseService.java`、`LeaseManage.vue` | `lease_contract`（contract_no、lease_id、terms_json、signed_at、parent_contract_id、status）；状态 DRAFT→PENDING_APPROVAL→PENDING_SIGN→ACTIVE；续租生成新合同 | 非法流转 409；续租 parent_contract_id 正确；存量 41 条租约回填 ACTIVE；列表可按状态筛选 | 4.0 | 双表状态不一致：以 lease_contract 为签约态、renting 为履约态；定时对账 |
| P1-4 | `MyMenu.vue`、`router/index.js`、`store/index.js`、`ShowData.vue`、Mini `myInfo.*`、`app.json` | 菜单 6 组；`meta.roles`；ShowData 分 Tenant/Landlord/Admin；Mini myInfo 按角色 4 宫格；房东待办 3 卡 | 租客/房东/管理员登录后落地页正确；无权限菜单不渲染；直达 URL 403；Mini 角色切换后 4 宫格变化 | 3.0 | 现有路由 name 不能改：只加 meta；角色 fallback 保持 |
| P1-5 | `design/tokens.json`、`scripts/build-tokens.js`、`hrent-web/src/styles/*`、新增 `components/common/PageHeader.vue`、`FilterBar.vue`、`DataTableCard.vue`、`StatusTag.vue`、`EmptyState.vue`、`hrent-wechat/styles/tokens.wxss` | 只增 token；生成 Web CSS + Mini WXSS；5 个组件；统一 page-head/filter/table；图标规范 | `npm run tokens` 幂等；6 个关键页视觉回归通过；双端 token 值一致（单位换算后）；无 emoji | 4.0 | Element UI 2.x 不消费 CSS 变量：运行时覆盖 + 组件封装；token 改动只增不改 |
| P1-6 | `api/v2/StatsController.java`、`StatsService.java`、`V2Mapper.xml`、`ShowData.vue` | 4 个接口：overview/rent-trend/aging/expiring；SQL 聚合；ECharts 4 图 | 4 个数字与 SQL 误差 <1%；P95<500ms；刷新 2s 内；无“暂无统计接口” | 2.5 | 大表聚合慢：加索引/按账期预聚合；缓存 60s |
| P1-7 | `HouseManage.vue`、`BillManage.vue`、`api/v2/HouseController`/`BillController` | `el-table` selection；批量通过/上架/下架；批量催缴；CSV 导出；部分成功报告 | 选 20 条批量通过，成功 20/失败 0；失败项有原因；审计 20 条 | 1.5 | 批量接口超时：分批 50 条 + 事务边界；幂等 |
| P1-8 | `tokens.json`、`element-overrides.css`、`app.wxss`、`custom-tab-bar`、关键页 wxss | 触控 48/88rpx；字号 16/32rpx；mutedStrong；表格行高 56；平板断点 1024；Mini max-width 720px | 1024 宽无横向滚动；200% 缩放可用；对比度脚本 0 fail；热区审计 0 fail | 2.0 | 全局字号变大导致溢出：逐页验收；只改关键页 |
| P1-9 | `docker-compose.yml`、`deploy/nginx.conf.example`、`deploy/backup.sh`、`deploy/hrent.service` | mysql8/redis7/api/nginx；healthcheck；443+301+HSTS；每日备份+7 天保留+异地 | `docker compose up -d` 4 容器 healthy；HTTP→HTTPS 301；备份恢复到新库 30min 内 | 3.0 | Windows Docker 性能：文档给 WSL2；生产仍可 systemd |
| P1-10 | `app.json`、`pages/userInfo/agreement.*`、新增 `components/privacy/*`、`UserController.java` | `__usePrivacyCheck__`；首启隐私弹窗；记录 userId/version；手机号脱敏；注销入口 | 首启必须同意；拒绝后不采集；记录可查；手机号 `138****8000` | 1.5 | 微信审核规则变化：按最新文档；保留协议版本 |
| P1-11 | `ApplyViewController.java`、`ApplyRentController.java`、`HouseResourceController.java`、`RentController.java`、新增 `common/security/DataScope.java` | 写接口 assertOwner；列表强制 currentUser；房东只看自己房源；管理员例外显式 | 租客 A 改 B 的申请 403；房东 A 看 B 的账单 403；管理员 200；`w9_authz_check.py` 全过 | 2.0 | 误伤管理员/演示账号：角色白名单 + 回归脚本 |
| P1-12 | `TokenUtils.java`、`AuthController.java`、`hrent-web/src/network/*`、Mini `config/api.js` | access 2h + refresh 7d；Redis 版本号；改密/禁用递增；600 静默刷新一次 | access 过期自动刷新；改密后旧 refresh 失效；多端下线 1 次生效 | 1.5 | 老 token 兼容：双验期保留；refresh 只对新 token 签发 |

> `docs/49` 在 P1 新增 AI 五场景、AI UI 组件、模拟支付/押金平台代管、电子签接口，合计 40 人天（3 人并行约 3.5 周）。若必须保持 2.5 周，按 `docs/49` §4.6 的方案 B 裁剪，不要压测支付/押金的对账时间。

### 4.3 P2 后续（下一季度起）

> 迁移编号以 `docs/49` 附录 C 为准：V12 deposit、V13 billing、V14 contract、V15 payment、V16 esign、V17 ai_call_log、V18 room；本表 P2-2/P2-4 的编号为原始草案，执行时按此顺序。**2026-12-04 实际只创建并应用 V12/V15/V16/V17；V13/V14/V18 仍未建，后续补文件时不得改已应用脚本。**

| 编号 | 改动文件/模块 | 动作 | 验收标准 | 人天 | 风险与规避 |
|---|---|---|---|---|---|
| P2-1 | `FileService.java`、`FileStorage.java`、`docker-compose.yml` | local/MinIO 双实现；签名 URL；生命周期 | 切换 profile 无代码改动；私有桶不可匿名读；迁移 100% | 3.0 | 迁移漏文件：先双读双写；校验 MD5 |
| P2-2 | `payment/*`、`V15__payment.sql`（docs/49）、`PaymentCallbackService.java` | 商户号；JSAPI 下单；回调验签/解密/金额/幂等；日对账 | 重复回调只入账 1 次；金额不符拒绝；对账差异 0 | 8-10 | 资质/商户号未就绪：先做沙箱；回调日志留全 |
| P2-3 | `contract/*`、第三方 e-sign | 实名/意愿/时间戳/哈希；PDF 归档；验签 | 合同哈希可验；签署状态可查；归档不可篡改 | 6-8 | 供应商锁定：抽象 `ESignProvider`；存证双份 |
| P2-4 | `V18__room.sql`（docs/49）、`RoomService.java`、`HouseManage` | house+room；合租按间；迁移脚本 | 一套合租房可拆 3 间；房态/租金/租客独立；整租兼容 | 5.0 | 存量租约关联 house：room_id 可空；双写 1 版 |
| P2-5 | `user_role`、`DataScope`、菜单 | ROLE_AGENT/STEWARD；scope_id；切换器 | 管家只看授权小区；越权 403；菜单随角色 | 5.0 | 角色爆炸：先 2 个新角色；权限矩阵文档化 |
| P2-6 | `.github/workflows/ci.yml`、`scripts/snapshot.sh` | 后端测试/前端 build/迁移/接口快照 | PR 必过；快照 diff 可审；迁移从零可跑 | 3.0 | 快照噪声：白名单 traceId/time；只比结构 |
| P2-7 | `hrent-web` | Vue3/Vite 评估；分批迁移 | 单页试点；构建时间下降；无功能回归 | 15-20 | Element UI→Plus API 差异：先评估 20 个组件；不一次切 |
| P2-8 | Mini `subscribe/*`、`MessageService` | 模板申请；授权；发送；回落 | 授权率可见；发送成功率 >95%；失败落站内信 | 2.0 | 模板审核被拒：准备 3 套文案；只发必要消息 |
| P2-9 | `billing_rule`、`BillService` | 阶梯水电/佣金；规则版本 | 阶梯边界正确；版本可追溯；重算可回滚 | 4.0 | 规则复杂：先做 2 档；加单元测试 |
| P2-10 | 外部 | ICP、类目、备案、合同备案 | 证照齐全；域名可访问；类目通过 | 外部 | 政策变化：预留 4-8 周；先内部演示 |

### 4.4 回归与验收门槛

| 类别 | 门槛 | 工具/证据 |
|---|---|---|
| 存量接口 | 103 条快照 diff=0（白名单 traceId/时间戳）；写接口用固定种子数据，请求前后各查一次；字段只增不改 | `docs/13` 清单 + `docs/06` 快照方法 |
| v2 | 全量 v2 接口 smoke；HTTP 200 + code；异常不吐堆栈 | Postman/Newman |
| Web | `npm run build` 通过；6 关键页 1280/1440/1024 无 console error；Lighthouse a11y ≥90 | Chrome DevTools |
| Mini | 20 页编译；375/390/768/1024 无 console error；首屏 <2s | 微信开发者工具 |
| DB | 最新迁移（当前 V1-V17，V13/V14 未建，Flyway 允许跳号）从零可跑；`verify.sql` 20/20；rollback 演练 | MySQL 容器 |
| 安全 | 无 token 600；跨归属 403；CORS 白名单；password 不返回；actuator 403 | curl 脚本 |
| AI | `deepseek-chat` 0 命中；请求体 `thinking.type=disabled`；单请求≤512；拔 key 仍 200 规则降级；P95<3s | 抓包/单测 + `/api/v2/ai/usage` |
| 资金 | 押金 `SUM(transaction)=ledger`；Mock 支付重复回调只入账 1 次；金额不符 422；prod profile mock 404 | Postman/Newman + SQL 对账 |
| 适老 | 对比度 0 fail；触控热区 0 fail；200% 缩放可用 | axe/Lighthouse + 手工 |
| 运维 | compose 4 容器 healthy；备份恢复到新库 30min 内；告警可送达 | `docker compose ps` + 恢复演练 |

### 4.5 排期建议

> v1.1 含 AI 五场景、押金平台代管、模拟支付/电子签接口，P1 由 2.5 周调整为 3.5 周；详细排期以 `docs/49` §4.5 为准。

- D1-D3：P0-1~P0-9 全部完成，冻结功能开发；先跑存量快照与越权脚本。
- W1：P1-1/2/10 后端账本与安全并行；P1-11/12 AI 五场景与 UI 并行；P1-5 前端 UI Kit。
- W2：P1-3/4/6/13，合同、角色首页、真实 KPI、模拟支付；押金页面联调。
- W3：P1-7/8/9/14/15，适老、部署、隐私、AI 观测、电子签接口；联调。
- W3.5：20% buffer、全量回归、13.2" 横屏与 200% 缩放验收、答辩彩排。
- P2 下一季度：先 MinIO/CI，再真实微信支付/电子签；支付未获商户号前不启动。

## 5. 待确认清单

### 5.1 已确认（2026-12-04，回填后不再按“默认假设”执行）

| # | 事项 | 已确认口径 |
|---|---|---|
| 1 | “103 接口 / 11 页面”口径 | 以 `docs/48` 为准：103 + 11 是改造前基线；17 `.vue` / 15 路由 / 20 小程序页是改造后现状；v2 代码 30 / 文档 27 / OpenAPI 24，OpenAPI 补 6 个缺失端点；新增端点单独 smoke |
| 2 | OPPO Pad 5 Pro 13.2" 主要端与方向 | 主要跑 Web 管理端，横屏；1280 设计、1440 内容上限、1024 折叠侧栏；小程序平板适配降为次要 |
| 3 | 本期是否接真实微信支付/商户号 | 不接；只留 `PaymentProvider` 路径、接口、配置和 `MockPaymentProvider`；模拟支付走真实回调链路 |
| 4 | 押金由谁收取、扣款谁确认 | 平台代管（`custodian=PLATFORM`）；房东发起扣款、租客确认、管理员仲裁；本期不收平台服务费 |
| 5 | 电子签是否硬性要求 | 本期只留 `ESignProvider` + `MockESignProvider`，不做 CA/实名；页面标注“模拟签署，不具备法律效力” |

### 5.2 仍待确认（不臆造，按默认假设推进）

| # | 待确认 | 影响 | 默认假设 |
|---|---|---|---|
| 6 | 房东是否必须在小程序发布房源？还是 Web 发布、小程序只管理？ | 小程序房东端范围 | 小程序做“我的房屋”列表/编辑/上下架；发布审核走 Web |
| 7 | 是否需要管家/中介角色与小区数据范围？ | P2-11 是否启动 | 本期不做；`user_role.scope_id` 预留 |
| 8 | 生产域名、ICP、小程序类目是否已就绪？ | A5-3/A5-6 能否发布 | 未就绪；只做本地/内网演示，release 域名留空 |
| 9 | 评价维度、C/m 参数、30 天窗口是否最终？ | 评价 UI 与统计口径 | 按 `docs/17`/`docs/32` 现有参数，不改 |
| 10 | 账单主表继续扩展 `hrent_rent`，还是新建独立 bill 表？ | P1-2 迁移风险 | 保留 `hrent_rent` + `bill_item`，只加 `billing_rule`/`bill_status_log`；不双写账单主表 |
| 11 | 平台代管押金是否收服务费？ | `deposit_ledger` 是否加 `fee_fen` | 本期不收；如收，单独账单，不从本金静默扣 |
| 12 | AI 日预算 200K、单用户 20K 是否接受？ | 成本/限流 | 接受；超限规则降级，可在 `application.yml` 调 |
| 13 | 合同解释是否允许传条款原文？ | P2-3 范围/合规 | 只传标准条款编号 + 脱敏条款文本，不传合同全文/当事人信息 |
| 14 | 小程序是否新增独立“押金”页？ | 20 页基线 | 优先嵌入 `pages/userInfo/renting`；若答辩需要再加 1 页并更新 `docs/48` |
| 15 | Mock 支付入口对哪些角色可见？ | 演示/安全 | 仅 demo profile + 租客/管理员；生产 404 |

## 6. 一句话总结：最该做的 3 件事

1. **先修 P0 安全与 AI 配置**：存量无 token 回退 + `deepseek-chat` 已下线，这两件事会让系统“看似能跑、实际不可信/不可用”。
2. **把押金—计费—合同做成三本可对账的账，并用 Mock 支付跑通真实回调**：P1-1/2/3 + `docs/49` 资金专项；没有对账不要谈支付。
3. **AI 只做 5 个高频场景，统一网关、Token 账本与降级**：选房、文案、催缴、分诊、看板；合同解释/评价摘要/FAQ 放 P2，全部人工确认。
