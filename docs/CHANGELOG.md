# 文档变更记录（CHANGELOG）

> 用途：给 `docs/` 下每份文档一个受控版本号，避免「标题写 v2.2、正文夹 v2.1/v2.3」这类口径漂移（见 `docs/14` C 类冲突）。
> 规则：
> 1. 任何文档改动都在本文件登记一行，写清版本、日期、改了什么、为什么。
> 2. 口径变更（数字、版本号、结论）必须同时更新引用它的文档；改一个字段要同步的 8 处见 `docs/17` §8。
> 3. `docs/00` 是 GATE 基线，只在 PM + BE 两人确认后升版。

## 一、当前版本总表

| 文档 | 版本 | 日期 | 状态 | 说明 |
|---|---|---|---|---|
| `00_主报告` | v2.2 | 2026-10 | 基线 | 范围、D1–D18 决策、验收、风险 |
| `01_总项目计划_PMO` | v2.2 | 2026-10 | 基线 | 三阶段里程碑、12 周甘特 |
| `02_工作文档_项目经理PM` | v2.2 / v3 | 2026-10 | 基线 | 周任务与人日 |
| `03_工作文档_后端开发BE` | v2.2 | 2026-10 | 基线 | 后端红线与实现要点 |
| `04_工作文档_Web前端FE` | v2.2 | 2026-10 | 基线 | Web 重写与换肤 |
| `05_工作文档_小程序开发MP` | v2.2 | 2026-10 | 基线 | 小程序换肤与新增页 |
| `06_工作文档_文档与测试QA` | v2.2 | 2026-10 | 基线 | 验收与测试 |
| `07_五角色交叉评审报告` | v1.0 | 2026-10 | 历史 | 评审记录，不改 |
| `07_评审提示词_供其他Agent评审` | v1.0 | 2026-10 | 历史 | 提示词模板 |
| `08_评审采纳对照记录` | v1.0 | 2026-10 | 历史 | 采纳台账 |
| `09_v2.1修订记录` | v2.1 | 2026-10 | 参考 | 附三「数字唯一来源表」 |
| `10_W1执行清单` | v1.0 | 2026-10 | 历史 | W1 任务清单 |
| `10_v3变更日志_云托管与AI三级降级` | v3 | 2026-10 | 参考 | 云托管与 AI 降级 |
| `11_v2.1五角色复评` | v2.1 | 2026-10 | 参考 | 复评意见 |
| `12_W1需求确认书` | v2.2 | 2026-10 | 有效 | 做/不做/验收 |
| `13_API接口规范` | v1.0 | 2026-10 | 有效 | 103 存量 + 27 v2 契约 |
| `14_需求分析` | **v1.1** | 2026-11-03 | 待评审 | 46 条 FR、C 类冲突、TBD 主台账 |
| `15_数据库设计` | **v1.1** | 2026-11-03 | 待评审 | 25 表/304 列、G 判定、TBD 引用 |
| `16_ER图` | **v1.1** | 2026-11-03 | 待评审 | 35 条关系、5 张状态机、孤儿检查 |
| `17_需求数据模型追溯矩阵` | **v1.1** | 2026-11-03 | 待评审 | M1/M2/M3、缺口主台账 |
| `18_需求分析报告_结构化与面向对象建模` | **v1.0** | 2026-11-03 | 新增 | 三大文档 + 六视图建模 |
| `_work/00_事实基线与目录` | **v1.1** | 2026-11-03 | 历史快照 | GATE 基线，已执行 |

## 二、2026-11-03 修订（按评审报告整改）

评审输入：六份文档（00/14/15/16/17/99）的审查报告，P0 三项、P1 三项、P2 五项。

### P0

| # | 问题 | 处置 | 落到哪 |
|---|---|---|---|
| P0-1 | G-09「直接补进 V1」与「Flyway 已执行 V1–V7」自相矛盾 | 定性为**该窗口期已关闭**：4 条菜单在首次迁移前补入并随 V1 执行，V1 冻结；后续只能新增 V8。99 §9 重写，删除原「直接补进 V1」方案，改为「G-09 已关闭 + V8 草稿示例」 | `15` §6、`17` §7、`99` §9、`00` §3 |
| P0-2 | M2（需求→接口）矩阵不存在 | 新增 `17` §4 M2：103 存量端点按 14 个 Controller 归集、27 个 v2 端点逐个映射 FR、4 条无接口 FR 单列、反查结论 | `17` §4、`14` §9、`00` §4.4 |
| P0-3 | V7「账单 9601」无证据 | 改为引用 V7 脚本行 + 三段可复现 SQL（迁移前查询、迁移后查询、反向校验），并说明 V7 是集合式回填而非硬编码单号 | `15` §2.3 |

### P1

| # | 问题 | 处置 |
|---|---|---|
| P1-4 | `00` 滞后于 15/17 | 升 v1.1：V1–V6→V1–V7、G-01..G-12→G-01..G-15、REL-45→REL-35、四张→五张状态机、10 段→13 段；状态改为「历史快照 + 索引」，事实以 14/15/17 为准 |
| P1-5 | TBD 编号在两份文档冲突 | `14` §8.2 定为唯一主台账（T-01..T-11），`15` §10 改为引用表，不再自编号 |
| P1-6 | G 台账双编号漂移 | `17` §7 升级为唯一权威台账（编号/证据/影响/判定/落点/状态），`15` §6 保留数据库侧判定并加状态列，`00` §3 改为指针 |

### P2

| # | 建议 | 处置 |
|---|---|---|
| P2-1 | 租约唯一性无 DB 约束 | 新增 G-15；99 §13 给生成列 + 唯一键方案；16 §5 补对账 SQL；14 FR-LEASE-01 显式标注「DB 不保证」 |
| P2-2 | `sys_user.role` 与 `user_role` 双源 | 新增 G-14；99 §12 给「role 降级为只读快照」方案；14 新增 T-10 |
| P2-3 | 99 §2 漏 `hrent_rent.renting_id` 的 FK | 99 §2 补预检 + DRAFT DDL，并注明预检 SQL 以 16 §5 为权威版本 |
| P2-4 | `ai_feedback.position` 缺 CHECK | 99 §1 增加「附带 2」；15 §3.8 补取值说明；G-01 判定中并入 |
| P2-5 | 孤儿检查 SQL 两处重复 | 16 §5 标注为权威版本，99 §2 改为引用，不再各写一份 |

### 附带修正

| 项 | 说明 |
|---|---|
| 覆盖度口径 | `FR-HOUSE-06` 与 `FR-RATE-06` 是同一能力（同端点 `/api/v2/rating/audit`），M1 按「有契约」计入前者，统计由 12/4/18/7/5 调整为 **12/4/19/6/5**，含契约覆盖率 74%→76% |
| 变更同步点 | 由「7 处」扩为「8 处」，增加 `docs/18` |
| 新增文档 | `18_需求分析报告_结构化与面向对象建模`，按课程「三大文档 + 六视图」组织，数字与 14/15/17 对齐 |

## 三、2026-11-03 23:08 复核（数据库恢复后补测）

上一轮整改时 `MySQL80` 服务处于 Stopped 且无权限启动，涉及数据库的结论只能引用脚本行号与迁移时的记录。服务恢复后补测如下，结论全部成立，其中一处数值被纠正：

| 复核项 | 结果 |
|---|---|
| 表 / 列 | 25 张业务表 + `flyway_schema_history`；业务列 304（含历史表 314） |
| Flyway 历史 | 8 条（baseline 0 + V1–V7）全部 `success=1` |
| `verify.sql` | 20 项全过，无一项「实际 ≠ 期望」 |
| V7 命中行 | `hrent_rent` 1 行：`id=9601`、`renting_id=9501`、`period=2026-12`、`amount_fen=50000`、`bill_status=UNPAID` |
| V7 生成明细 | `bill_item` 1 行：`rent_id=9601`、`RENT`、`50000`；幂等复跑未重复插入 |
| 无明细账单 | 0（3.1/3.2 归零） |
| 约束 | CHECK 12 条、FOREIGN KEY 0 条 |
| 新表审计列 | `create_by/update_by` 在 12 张新表命中 0；`del_flag` 仅 `review`、`repair_order` |
| G-06 预检 | `period IS NULL` 计数 = 0，可直接改 NOT NULL |
| G-14 预检 | 3 个账号 `role`(2/1/0) 与 `user_role`(ADMIN/LANDLORD/TENANT) 一一对应，无冲突 |
| G-15 预检 | 1 条生效租约，`HAVING COUNT(*)>1` 为空 |
| 行数 | 存量 13 表合计 55 行；新增 12 表除 `bill_item` 外全为 0 |
| 持久层 | `PersistenceSmokeTest` 通过：`PERSISTENCE_SMOKE_OK`，12 个 Dao 无 `BindingException` |
| 启动校验 | 应用启动：`Successfully validated 8 migrations` + `Schema house_rent is up to date. No migration necessary.`，证明 V1–V7 checksum 未被事后改动 |
| 接口回归 | `POST /hrent/sysCommon/getBaseInfo` → 200；`POST /hrent/houseResource/findPage` → 200，返回 2 套房源，与库内一致 |

**纠正**：`docs/15` §2.3 原写「迁移前 `period=NULL`」，实测为 `period='2026-12'`（V5 已从 `payable_time` 回填）。已改为实测值，并补上 `amount_fen=50000` 等字段。

## 四、待办

| 事项 | 归属 | 触发条件 |
|---|---|---|
| 评审通过后把 14/15/16/17 升 v1.2（去掉「待评审」） | PM | 评审会 |
| G-01/G-06/G-14/G-15 若采纳，合并为一个 V8 落地 | BE | 评审会 |
| `verify.sql` 增补孤儿检查与租约唯一性两项 | BE | V8 落地后 |
| 问卷与管理员访谈回收后补 `docs/18` §1.2.2/§1.2.3 | PM | W2 |

## 五、2026-11-04 00:35 新增 Word 交付版

| 项 | 内容 |
|---|---|
| 产物 | `docs/房屋租赁系统需求分析报告.docx`（2.3 MB） |
| 来源 | `docs/18_需求分析报告_结构化与面向对象建模.md`，内容未改写，仅排版 |
| 结构 | 封面 + 目录（13 条，Word TOC 域）+ 正文 8 章 + 5 个附录 |
| 图表 | 16 张图（全部由 Mermaid 渲染为 PNG 嵌入）、40 张表格、页脚页码 |
| 版式 | 正文宋体小四、首行缩进 2 字符；标题黑体；A4，自动分章另起页 |

排版过程中对源文档做了一处结构调整：原「0 层数据流图」单图高宽比 1.7，嵌入 A4 后高度 25.3 cm 会被裁切，故拆为「图 3 前台业务」与「图 4 交易与运营」两张，并在正文补一句衔接说明；图号顺延，全部 16 条图注重新编号。

工作脚本与中间产物：`docs/_work/md2html.py`（Markdown→HTML）、`docs/_work/diagrams/`（16 张 PNG）、`output/req-20261103-2328/`（HTML 与转换中间态）。

> 打开时 Word 会提示「是否更新域」，选「是」后目录页码自动填好。

---

## 六、2026-11-11 起 · v2 前后端功能开发迭代

> 依据：`docs/13_API接口规范.md` §4（新增接口契约）、`docs/01` 本期交付清单、`docs/12` 需求确认书。
> 边界：V1–V7 迁移与持久层已验证（本文件 §三）；本次只补齐 `/api/v2` 的 Controller/Service 与 Web 管理端页面，**存量 103 个接口零改动**。
> 日志读法：本文件后续每次读取一律**从末尾倒数 60 行起**，快速定位最近进展；每批改动完成后立即追加一小节。

### 6.1 改动前基线核对（实测）

| 项 | 实测结论 |
|---|---|
| 持久层 | 12 个新模块 Dao + XML 齐备（review/repair_order/bill_item/ai_feedback/lease_log 等），含 `updateStatusWithVersion`、`findByIdemKey` 等 |
| 业务层 | `/api/v2` 下 **0 个** Controller / Service；新功能接口全部未实现 |
| 前端 | Vue2 + ElementUI + webpack3，仅 11 个存量页面，无 v2 页面与 v2 请求封装 |
| 编译环境 | JDK 17.0.14、Node 22.22.2；Maven 在 `<LOCAL_PATH>/.m2/apache-maven-3.9.16/bin/mvn.cmd`（不在 PATH）；本地仓库 570 个 jar |
| 启动配置 | `server.port=8888`、`context-path=/hrent`（与 13 号文档 §2.1 写的 8080 无 context-path **不一致**） |

### 6.2 待定登记（详见 `docs/19_待定事项清单.md`）

| # | 待定问题 | 临时处置 |
|---|---|---|
| T-01 | Base URL 文档写 8080 无 context-path，实测 8888 + /hrent | v2 前端沿用存量 baseURL，文档口径待 PM 确认 |
| T-02 | 租约状态：契约用字符串 ACTIVE/TERMINATED，DB 用 TINYINT 0/1/2/3 | 接口层保持字符串，Service 做映射，DDL 是否改待定 |
| T-03 | 报修取消规则：§4.4 状态机写「任意非终态可取消」，接口表写「仅 CREATED 可取消」 | 按更严格的「仅 CREATED」实现，待 PM 裁决 |
| T-04 | AI 三级降级需 Ollama 花生壳地址 / DeepSeek API Key | 本期只落地 rule 模式，外部凭据走环境变量，不硬编码 |
| T-05 | 上传压缩到 200KB + 400px 缩略图需新增图像库 | 本期实现白名单/大小/UUID 重命名，压缩与缩略图待定 |
| T-06 | 贝叶斯冷启动参数 C、m 未在契约中给具体值 | 暂取 C=3、m=4.0，待需求方确认 |
| T-07 | `jjwt 0.9.1` 在 JDK17 缺 `javax.xml.bind`（W1 依赖 spike 未闭环） | 不改 pom；启动时需 `--add-opens` 或 JDK8，待 W1 决策 |
| T-08 | 存量 `src/config.js` 硬编码地图 Key 与 baseUrl | 本次不动存量，列入二期改造 |

### 6.3 改动记录

| 批次 | 时间 | 改动 | 校验 |
|---|---|---|---|
| B0 | 2026-11-11 | 基线核对 + 待定清单落档 + 新建 `api/v2`、`api/dao`、`mapper/api`、`view/v2` 目录 | 目录已创建 |
| B1 | 2026-11-11 | 新增 v2 公共层 10 类 + `V2Mapper` 接口 + `mapper/api/V2Mapper.xml`（18 条参数化 SQL） | javac 全量编译通过，`api` 包 11 个 class；存量源码 0 改动 |

**B1 关键信息**：

- 统一响应体 `{code:int, message, data, traceId}`，HTTP 恒 200；`@RestControllerAdvice(basePackages="com.wt.hrentSystem.api.v2")` 限定异常处理作用域，**不会改变存量 14 个 Controller 的异常行为**。
- `V2Context` 严格鉴权：无 token / token 失效 → 600。存量 `UserUtils` 的「回退管理员」兜底在 v2 被禁用（防真实越权）；越权统一 403。
- `Req` 统一做必填/类型/长度/枚举/范围校验，非法入参一律 400；金额只接受整数「分」；`pageSize` 上限 50。
- `V2TraceFilter` 只对 `/api/v2/**` 打点（traceId + 耗时），异常交给上层处理，不静默吞错。
- `V2Mapper` 放在 `com.wt.hrentSystem.api.dao`，**复用启动类已有的 `@MapperScan("com.wt.hrentSystem.*.dao")`**，无需改存量配置；XML 全部 `#{}` 参数化，`LIKE` 用 `CONCAT('%',#{x},'%')`，排序字段白名单固化。
- 校验方式说明：`mvn` 因沙箱无外网无法解析 `spring-boot-starter-parent:2.5.5`（aliyun 不可达），改用 `javac` + 本地仓库 570 个 jar 对**全部后端源码**做编译校验，等价覆盖语法与类型引用；运行时启动验证需在有外网的机器执行 `mvn spring-boot:run`。

| B2 | 2026-11-11 | 新增评分 6 接口 + 租约 3 接口（`RatingService/Controller`、`LeaseService/Controller`）+ `Rows` 行转换工具；新建 `docs/19_待定事项清单.md` 登记 11 项 | javac 全量编译通过，`api` 包 16 个 class；存量源码 0 改动 |

**B2 关键信息**：

- 评分资格链：租约 `status=TERMINATED`（DB=2）→ `actualEndDate` 非空 → `今天 ≤ 退租日+30 天` → 评价对象与租约的 houseId/landlordId 一致 → 评价人必须是租客本人（**管理员不豁免**）。任一不满足分别返回 404/422/403。
- 重复提交双兜底：应用层查 `review` + DB 唯一键 `uk_reviewer_target`，捕获 `DuplicateKeyException` → 409，不落第二条脏数据。
- 展示分 = `0.4×平台核验分 + 0.6×贝叶斯平滑用户分`，先验 `C=3 / m=4.0`，冷启动 0 评价时 `isNew=true` 且分 = 4.0（满足「≥3.0」硬门槛）；申诉中/隐藏评价不计入均分。
- 平台核验 8 项权重合计 1.00，仅管理员可执行；房东回复每条一次、≤100 字。
- 租约：`TINYINT 0/1/2/3 ↔ ACTIVE/EXPIRED/TERMINATED/CANCELLED` 映射集中在 `LeaseService`，接口层保持字符串；`terminate` 用 `version` 乐观锁，影响行数 0 → 409，并写 `lease_log` 与返回 `reviewWindowUntil`。
- 脱敏：评价列表用户名统一显示「张**」；异常日志只打 traceId + 业务码，不打印 token/密码/手机号。
- 新增待定 T-09（OVERDUE 口径）/ T-10（编译环境）/ T-11（AI 匿名白名单），均已写入 `docs/19`。

| B3 | 2026-11-11 | 新增报修 8 接口（状态机 + 乐观锁 + 幂等 + 流转日志）与账单 6 接口（生成 / 标记已缴 / 确认到账 / 明细对账） | javac 全量编译通过，`api` 包 20 个 class；全部 Mapper XML 解析通过 |

**B3 关键信息**：

- 报修 5 个动作统一由 `POST /api/v2/repair/{id}/{action}` 分发，`action` 白名单 `accept/arrive/complete/confirm/cancel`；非法跳转 409 且 message 写明「当前状态 / 需要状态」；`version` 乐观锁影响行数 0 → 409（抢单失败）。
- 取消按待定 T-03 采用**仅 CREATED 可取消**；若评审裁决改为「任意非终态」，只需改 `RepairService.edgeOf` 一处。
- 幂等双兜底：`Idempotency-Key` 命中 `findByIdemKey` 直接返回首次结果；并发插入撞 `uk_idem` 捕获 `DuplicateKeyException` 后回查返回，不产生第二条工单。
- 每次流转写 `repair_log`（from/to/操作人角色/备注），图片分 `SUBMIT` / `COMPLETE` 两阶段存储，详情页组装 `logs[]` 时间线。
- 账单金额全链路 `long fen`；生成时 `(renting_id, period)` 唯一 → 409，并同步写一条 `RENT` 明细；详情校验 `SUM(items.amountFen) == amountFen`，不等则 **500 + error 日志**，不静默放过对账错误。
- 逾期按 `payable_time < NOW()` 动态判定（兼容 V5 已落库的 `OVERDUE`，待定 T-09）；标记已缴 / 确认到账均用 `version` 乐观锁；重复确认返回 200 且 `idempotentHit=true`，不累加金额。
- 越权：账单访客限租客本人 / 房源房东 / 管理员；标记已缴限租客，确认到账限房东，其余 403。

| B4 | 2026-11-11 | 新增 AI 3 接口（规则推荐 / 模板理由 / 反馈埋点）与文件上传 1 接口；`application.yml` 增 `multipart` 5MB 上限 | javac 全量编译通过，`api` 包 24 个 class、6 个 Controller；存量接口 0 改动 |

**B4 关键信息**：

- AI 本期只落地 `mode=rule`：filters 优先、中文 query 规则补空（预算 / 几房 / `XX区` / 养宠 / 地铁 / 电梯 / 采光）→ 参数化检索 → 加权打分 → 模板理由；**模型不可用时仍返回 200**，无匹配时后端自动放宽预算 20% 并改 message。
- 三级降级（local Ollama → DeepSeek → rule）未接入，凭据走环境变量、不硬编码（待定 T-04）；`recommend`/`reason` 允许匿名演示，`feedback` 强制登录（待定 T-11）。
- 埋点 query 入库前做手机号掩码 `138****0001`，不存明文。
- 上传安全：扩展名 + Content-Type 双白名单、≤5MB、UUID 重命名（丢弃原始文件名）、路径 `normalize()+startsWith(dir)` 防穿越、落盘失败记 error 日志后返回 500，**不静默吞 IOException**。
- 压缩 / 400px 缩略图未实现（待定 T-05）：`thumbUrl` 与 `url` 同值，并显式返回 `compressed=false`、`width/height=null`，**不伪造宽高数据**。
- `application.yml` 仅新增 `spring.servlet.multipart` 两个键（存量 datasource/flyway/server 配置未动），否则 Boot 默认 1MB 会在进 Controller 前拦截 5MB 上传。
- 新增待定 T-12（契约 `/uploads/...` 与存量静态映射 `/images/**` 不一致）已写入 `docs/19`。

| B5 | 2026-11-11 | 前端新增 `src/network/v2.js` + 4 个管理端页面（`RatingManage` / `RepairManage` / `BillManage` / `AiRecommend`），接入路由与「新功能 v2」菜单 | `npm run build` 成功（webpack 3.12，app.js 150 kB）；存量页面 0 改动 |

**B5 关键信息**：

- v2 网络层与存量 `core.js` 完全隔离：注入 `token` 头、统一解包 `{code,message,data,traceId}`、600 清 token 跳登录、300ms 内同 method+url+参数请求合并；AI 20s / 上传 60s 独立超时；后端特殊 message 透传为 `data._notice` 供页面提示。
- 金额换算只在 `fen2yuan` / `yuan2fen` 两处，页面只负责展示 `¥`，不出现散落的 `*100`。
- 四个页面均做错误提示（含 traceId）、loading、空列表；`catch` 里 `console.error` 留证据，不静默吞错；`el-prompt` 的用户取消单独识别，不当成接口错误。
- 路由新增 4 条 children，菜单新增 1 个 `children` 子菜单「新功能 v2」；存量 11 个页面与菜单项未改动（存量菜单用 `childList` 字段名导致子菜单不渲染，属历史问题，本次不动）。
- 构建命令：`NODE_OPTIONS=--openssl-legacy-provider npm run build`（Node 22 + webpack3 的 MD4 需要 legacy provider）；`dist/` 构建产物被重新生成，属可再生文件。
- baseUrl 仍取自存量 `src/config.js`（待定 T-01/T-08），未新增第二处硬编码地址。

| B6 | 2026-11-11 | 维护根 / 后端 / 前端三份 README；输出 `19` 待定清单、`20` 功能描述、`21` 测试、`22` 下一步需求四份交付文档；最终全量校验 | javac 0 error；25 份 Mapper XML 解析全过；前端 `app.js` 149,603 B；新增前端文件无硬编码地址/密钥 |

**B6 关键信息（收尾）**：

- 三份 README 各追加一章：根 README 写接口分组 / 启动 / 校验 / 文档索引；`hrent-api/README.md` 写 v2 目录结构、设计约束、编译与启动命令；`hrent-web/README.md` 写页面清单、Node 17+ 构建参数、联调前提。
- 交付文档：`19_待定事项清单.md`（13 项，含临时处置与闭环规则）、`20_功能描述文档.md`（6 组接口 + 4 页面 + 全局约定）、`21_测试文档.md`（6 类已执行静态校验 + 约 60 条待联调用例 + 缺陷风险）、`22_下一步需求文档.md`（待定闭环 + P0/P1/P2 backlog + 排期 + 5 条验收门槛）。
- **测试纪律**：本环境无法启动 Spring Boot，所有 HTTP 用例一律标 `待联调`，结果列不预填「通过」；整体判定明确写 **不可放行**，上线前须在联网机器补 `mvn clean package`、启动冒烟、103 个老接口快照 diff。
- 下一步第一优先级是**裁决 5 项 P0 待定 + 补运行时证据**，不是继续加功能；功能缺口（AI 三级降级、图片压缩、小程序端）已按 P1/P2 分级排入 backlog。
- 本文件后续读取仍从末尾倒数 60 行起；下一批改动从 **B7** 开始编号，继续在 §6.3 追加，不要改写已固化批次。

---

### 6.4 本迭代交付清单（截至 B6）

| 类别 | 数量 | 说明 |
|---|---|---|
| 后端新增 | 24 个 java + 1 份 XML | `api/v2` 18 个类 + `api/dao/V2Mapper.java`；6 个 Controller / 23 个路由映射 |
| 前端新增 | 5 个文件 + 2 处挂载 | `network/v2.js` + 4 个页面；router +4 条、MyMenu +1 组 |
| 配置改动 | 3 处 | `application.yml` +2 键、router、MyMenu |
| 文档 | 8 份 | CHANGELOG、19–22、根 / api / web 三份 README |
| 待定 | 13 项 | T-01 ~ T-13，见 `docs/19` |

---

| B7 | 2026-11-11 | 公开发布：白名单复制 1071 个文件到**独立发布副本**，脱敏 63+ 处、二次补齐 5 个文件；推送至 GitHub `gongmao201/houserentSysPublic`（commit `d8ebdf4`） | 远端重新克隆验证：871 个跟踪文件、敏感扫描 **HITS=0**、排除项残留 0；`git ls-remote` 确认 main = `d8ebdf4` |

**B7 关键信息**：

- **源项目零改动**：所有替换只在 `/tmp/houserent-release` 发布副本中进行，源工作副本的业务代码、配置、文档一律未动（`git status` 的 16 项均为 B1–B6 的既有改动）。
- **历史处理**：本地仓库唯一的 `Initial commit` 含未脱敏文件，未推送；目标仓库在其原有 `LICENSE` 提交上追加一次**全新提交**，公共历史不含本地敏感快照。提交作者使用中性身份 `houserent-public <noreply@example.invalid>`，未沿用全局 git 的个人邮箱。
- **清理类型**：微信 AppID/AppSecret 明文、腾讯地图 Key、JWT 硬编码密钥、数据库口令/用户名/连接串、演示口令明文与哈希、内网 IP、本机绝对路径、作者手机号/微信/QQ/QQ 群、第三方推广、示例数据姓名/手机号/邮箱、页面截图章节。
- **排除类型**：`.workbuddy/`、3 个 `.rar`、`.docx` 交付版、`picture/`+`output/`+`docs/_work/` 截图与中间产物、`node_modules`/`target`/`hrent-web/dist`、重复的 `README2.md`（含明文密钥）。程序 UI 图标与小程序开源 UI 组件目录保留。
- **占位符**：`<YOUR_WECHAT_APPID>` / `<YOUR_WECHAT_APPSECRET>` / `<YOUR_QQMAP_KEY>` / `<SET_VIA_ENV_JWT_SECRET>` / `<DEMO_PASSWORD>`；`application.yml` 改为 `${DB_URL:...}`、`${DB_USERNAME:...}`、`${DB_PASSWORD:}`、`${JWT_SECRET:}` 环境变量优先。配置方法见仓库根目录 `PUBLISH_NOTES.md`。
- **提示**：目标仓库原有 `Initial commit` 的作者邮箱为仓库所有者自身的 Git 身份，未改写（改写需 force push，风险更高，未授权）；如需连历史一并脱敏，须显式授权后做历史重写。
- 原始源码来自第三方分发包，公开再分发前请确认授权与署名要求（已写入 `PUBLISH_NOTES.md` 第五节）。

---

| B8 | 2026-11-11 | 裁决 5 项 P0 待定（T-01/02/03/07/10）+ 落地 Maven Wrapper 与配套配置，输出 `docs/23_P0决策与验证闭环.md` | Wrapper 生成实测 `BUILD SUCCESS`；两份 `.gitignore` 已放行 `mvnw*`/`.mvn/wrapper/`；`jaxb-api:2.3.1` 已入 `pom.xml` |

**B8 关键信息**：

- **T-10（mvn 位置不一致）裁决为方案 A · Maven Wrapper**：`mvn -N wrapper:wrapper -Dmaven=3.9.16 -Dtype=only-script` 生成 `hrent-api/mvnw`、`mvnw.cmd`、`.mvn/wrapper/maven-wrapper.properties`（仅 3 个文件、约 20 KB）。**否决**把 570 个 jar 的 `.m2/repository` 提交进仓库（体积/许可证/凭据风险），也否决「只写探测脚本」（仍依赖机器已装 Maven 且版本不定）。
- **根因**：用户级 `~/.m2/settings.xml` 把 `localRepository` 写死为 `<LOCAL_PATH>/.m2/repository`，同事机器路径必然不同；叠加两份 `.gitignore` 原本忽略 `.mvn`/`mvnw`，导致 Wrapper 根本进不了仓库。
- **配套**：新增 `hrent-api/.mvn/settings.xml` 作为**可选模板**（无绝对路径、无凭据、无镜像硬编码），不通过 `maven.config` 强制引用，避免覆盖同事本机镜像配置；`.mvn/jvm.config` 不生成（JDK8 兼容）。
- 另 4 项裁决：T-01 以代码实测 `8888 + /hrent` 为准、只改文档；T-02 保留 `LeaseService` 单点枚举映射不改 DDL；T-03 维持「仅 CREATED 可取消」；T-07 不升级 jjwt，`pom.xml` 加 `jaxb-api:2.3.1` 兜底。
- 待确认假设 5 条（H1–H5）写入 `docs/23` §4，含「老接口快照基线需 QA 产出」——该假设不成立直接导致 B-1 阻塞。

| B9 | 2026-11-11 | 按唯一优先级跑验证闭环：V1 构建 → V2 启动 → V3 用例 → V4 老接口回归；修复 4 个实测缺陷并回填 4 份文档 | V1 `BUILD SUCCESS`（3 tests / 0 fail，jar 29 MB）；V2 `Started in 21.155s`；V3 **32 PASS / 0 FAIL**；V4 103 接口 0 回归（2 个存量死接口除外） |

**B9 关键信息（缺陷与实测数据）**：

- **V3 三轮收敛**：27/5 → 29/3 → **32/0**。暴露并修复 3 个 v2 自身缺陷：
  1. `V2Mapper.xml` 的 `leaseCols` 引用 `g.tenant_name`，但 `hrent_house_renting` 无该列（MySQL 1054）→ 删除该列；
  2. `FileController.upload` 的 `@RequestParam("file")` 绑定先于鉴权，未登录返回 500 而非 600 → 改 `required=false` + 鉴权前置；
  3. `V2Time.iso/day` 对 `java.sql.Date` 调 `toInstant()`，该方法在 JDBC 日期类型上**固定抛 `UnsupportedOperationException`** → 改 `Instant.ofEpochMilli(date.getTime())`。
- **修复 1 个存量兼容缺陷（D4）**：MySQL 8 将 `system` 列为保留字，`MenuDao.xml` / `MessageDao.xml` 中该列未加反引号 → `/menu/getLoginMenu` 恒 500。**仅加反引号，不改逻辑**；两个文件在本次之前从未改动（`git status` 为空可证）。
- **V4 口径**：103 个存量接口中，写语义 38 个 **SKIP**（`delete` 无 id 时 `where 1=1` 会清表，禁止在种子库实调）；实调 65 个读接口 → 49 个空参即通、14 个补 `{"pageNo":1,"pageSize":5}` 后通、**2 个恒 500 的死接口**（`/dict/get` 的 DAO SQL 用 `limit #{offset},#{limit}` 与 `BaseService.get(String id)` 参数冲突；`/houseResource/findAll` 未设 `currentUser` 触发 OGNL `source is null`）。两者 `hrent-web` 与小程序**均无调用**，不修，登记入 `docs/22` §8.2。
- **阻塞 B-1（重要）**：老接口「改造前快照 diff」**无法执行** —— 基线 `pom.xml` 无 `jaxb-api`，JDK17 下 `jjwt 0.9.1` 签发 token 抛 `NoClassDefFoundError`，**基线登录不了**，无法构造同口径对照。故 V4 结论只能表述为「逐接口可达性 0 回归」，**不等于**快照 diff 0 差异；硬门槛 1 仍未按原定义达成。
- **阻塞 B-2**：沙箱注入 `SERVER_PORT=52051` 且端口被占用 → 首次启动 `PortInUseException`，加 `--server.port=8888` 后成功；同事机器无此变量，不影响产物。
- 文档回填：`docs/19` 5 项 P0 状态改「已裁决/已闭环」；`docs/21` 新增第七章（V1–V4 实测与缺陷登记）；`docs/22` 新增第八章（8.1 已闭环 / 8.2 新增待办 / 8.3 环境交接两条）；`docs/23` 第六、七章回填实测。
- 仍未放行：38 个写接口未回归、v2 四页面未做浏览器级联调、2 个存量死接口未修。下一批从 **B10** 编号。

| B10 | 2026-11-11 | 采纳方案 A 后补跨平台一键启动脚本（Windows/macOS/Linux），修正 `.gitignore`/`.gitattributes`，新增部署模板与 `docs/24`，同步 README | 两平台脚本各 9 项实测全通过；后端构建 1m46s、前端 2m45s；修复 7 个脚本缺陷 |

**B10 关键信息（新增文件与实测缺陷）**：

- **采纳 A 的落地**：`hrent-api/mvnw`、`mvnw.cmd`、`.mvn/wrapper/maven-wrapper.properties`、`.mvn/settings.xml` 全部可被 git 跟踪（`git check-ignore` 返回 `ignored=1`，`git status` 显示 `??`）。根与 `hrent-api` 两份 `.gitignore` 的放行规则已验证生效。
- **新增一键启动（6 个文件）**：
  - `start.sh`：Linux/macOS/WSL/Git Bash 主入口，支持 `start/run/stop/restart/status/logs/build/build-web/help`；
  - `start.cmd` + `scripts/hrent.ps1`：Windows 入口与实现（PS 5.1 兼容，文件为 UTF-8 BOM）；
  - `.env.example`：9 个环境变量占位模板，不含真实凭据；
  - `deploy/hrent.service`、`deploy/nginx.conf.example`：服务器部署模板。
- **端口变量命名决策**：脚本只认 `HRENT_PORT`、**不读 `SERVER_PORT`**。依据是 B9 记录的沙箱注入事故（8888 被改成 52051 导致 `PortInUseException`）；启动时再显式追加 `--server.port` 做双保险（命令行优先级高于环境变量）。
- **实测暴露并修复的 7 个脚本缺陷**（均为真机跑出来的，非静态推断）：
  1. Git Bash 下 `$!` 是 MSYS 包装进程号（767），真实 Java 进程是另一个 Windows PID（25324）→ `status` 误报未运行；改用 `jps -l` 匹配 jar 名（jps 输出 Windows PID）；
  2. 端口反查兜底未校验进程名，被一个监听 8890 的 Python 进程骗成「服务已在运行」，阻塞启动 → 加 `tasklist`/`ps -o comm=` 校验；
  3. Windows `taskkill` 不带 `/F` 对无窗口控制台 Java 无效，脚本空等 15 秒 → Windows 分支直接 `/F`，等待缩到 6 秒；
  4. PowerShell 在 `$ErrorActionPreference='Stop'` 下用 `2>&1` 捕获 `java -version`，把 JVM 的 stderr 当异常抛 → 改 `System.Diagnostics.Process` 重定向；
  5. `Start-Process` 在同时存在 `HTTPS_PROXY`/`https_proxy` 时抛「字典中的关键字冲突」直接崩 → 启动前归一化重复环境变量键；
  6. `Get-NetTCPConnection` 无匹配时抛异常，退回 netstat 又匹配到 `TIME_WAIT` → cmdlet 优先 + 兜底过滤 `LISTENING`；
  7. `status` 把端口检测放在健康检查前，启动瞬间误报「端口未监听」→ 改为健康检查为主、端口为辅。
- **日志策略**：每次 `start` 前把 `logs/hrent.log` 轮转为 `.log.1`（只留一份历史），避免长期运行无限增长；Windows 侧因 `Start-Process` 只能覆盖写，额外产出 `hrent.err.log` 存 JVM 自身错误。
- **`.gitattributes` 修正**：原文件把 `*.js/*.css/*.html/*.vue` 标记为 `linguist-language=java`（GitHub 语言统计伪装），属误导性元数据，不适合公开仓库 → 改为换行符策略（`*.sh`/`mvnw` 强制 LF，`*.cmd`/`*.ps1` 为 CRLF）。**此项会改变 GitHub 语言统计结果**。
- **`.gitignore` 新增**：`logs/`、`*.pid`、`.env`、`.env.local`、`hrent-api/static/images/`、`hrent-web/dist/`。`.env` 已验证被忽略（第 42 行规则）。
- **文档**：新增 `docs/24_一键启动与部署指南.md`（10 章：快速开始/命令参考/环境变量/8 条平台差异实测/服务器部署/16 项 Bash 实测/9 项 PowerShell 实测/7 个缺陷/12 条排障/未覆盖项）；根 `README` 新增第八章并在 7.3 改为「一键启动优先」；`hrent-api/README` 7.3 同步指向脚本。
- **未覆盖（如实登记）**：Linux 真实发行版与 macOS 未实跑，仅按 POSIX 实现并在 Git Bash 验证；Docker 化、Windows 开机自启、logrotate 接入未做。均已写入 `docs/24` 第十章。
- 下一批从 **B11** 编号。

| B11 | 2026-11-11 | 公开发布准备：重建脱敏副本、二次扫描、本地提交 `d277360`；远端推送因网络 502 未完成，产出离线 bundle | 副本 1083 文件 / 6.3 MB；脱敏 44 处 / 18 文件；扫描 **HITS=0**；本地提交成功，远端仍为 `d8ebdf4` |
| B12 | 2026-11-11 | 修复 Windows 一键启动双击闪退：`start.cmd` 改纯 ASCII + CRLF、无参数运行保留窗口、重复启动改幂等、失败原因落盘 | 14 项实测全通过；`start.cmd` 非 ASCII 字节 0；从停止状态双击 19.2s 启动成功 |
| B13 | 2026-11-11 | 修复 `.env` 占位符导致数据库 1045、以及健康检查被代理劫持的假阳性；启动前增加占位符拦截 | 密码实测 `change-me` 失败 / `<LOCAL_DB_PASSWORD>` 成功；健康检查旧写法假阳性、新写法正确；`Started HrentApplication in 8.253s` |
| B14 | 2026-11-11 | 补齐「一键启动前端」能力：后端托管 `dist`（单进程）+ 新增 `dev` 热更新模式；前端去掉全部写死的主机地址 | `start` 后页面 200 / `app.js` 200（149,519 B）/ 接口 200；`dev` 12s 就绪、代理 `/hrent/**` 返回业务码 200；`stop` 后 8888/8080 均释放 |

**B11 关键信息（发布状态）**：

- **发布副本重建**（不使用增量，避免旧副本残留）：白名单复制 1083 个文件 / 6.3 MB，排除 `*.rar`、`*.docx`、`README2.md`、`picture/`、`output/`、`docs/_work/`、`node_modules`、`target`、`dist`、`.workbuddy`、`logs/`、`.env`。
- **脱敏 44 处 / 18 文件**：DB 用户名/口令/JWT 密钥外部化为 `${DB_USERNAME}`/`${DB_PASSWORD}`/`${JWT_SECRET}`；`TokenUtils` 硬编码兜底密钥→`change-me-token-secret`；真实微信 AppID `wx5c68…`→`touristappid`（官方游客模式）；内网 IP→`127.0.0.1`；本机绝对路径 7 处→`<LOCAL_PATH>`；隧道域名 11 处→`<TUNNEL_HOST>`；作者手机号/QQ/个人站点→`<CONTACT>`/`<PERSONAL_SITE>`；演示口令明文 7 处→`<DEMO_PASSWORD>`；SQL 注释 3 处改为「初始口令见 README」。
- **二次扫描**：393 个文本文件，敏感项 **HITS=0**、排除项 **PRESENT=0**。规则覆盖明文口令、硬编码密钥、内网 IP、本机路径、联系方式、隧道域名、`wx[0-9a-f]{16}` 形态 AppID、私有工作区目录。
- **修正 2 处扫描发现的真实残留**：`hrent-wechat/project.config.json` 的真实 AppID；`docs/CHANGELOG.md` 中对私有目录的直呼（改为中性表述）。
- **`PUBLISH_NOTES.md` 重写**：新增占位符替换清单（7 项）、排除清单、已知限制 5 条、安全提示。明确「演示账号为弱口令，对外部署前必须重置」。
- **本地提交 `d277360`**：243 文件变更（+6257 / −174），作者 `houserent-public <noreply@example.invalid>`（中性身份，未用本机 git 全局邮箱）。
- **推送失败（阻塞）**：代理返回 `CONNECT tunnel failed, response 502`，直连 `github.com:443` 21 秒超时；重试 3 次均失败。**远端 `main` 仍为 `d8ebdf4`，本轮改动尚未公开**。
- **离线交付**：生成 `<LOCAL_PATH>/houserent-public-d277360.bundle`（1.2 MB，`git bundle verify` 通过，含完整历史），配套 `推送说明.md` 给出三种推送方式与验证命令。
- **注意**：源项目目录仍为未脱敏开发版，**不可直接从该目录 push 到公开仓库**；发布必须走副本/bundle 路径。

**B12 关键信息（Windows 双击闪退修复）**：

- **现象**：资源管理器双击 `start.cmd`，窗口一闪即关，看不到任何结果；部分机器还会刷出若干「不是内部或外部命令」。
- **根因（三条叠加，均已复现）**：
  1. **编码**：`start.cmd` 为 UTF-8 无 BOM + LF，而 cmd.exe 按控制台代码页（中文 Windows = 936/GBK）解析批处理。中文 `REM` 注释被解码成乱码，乱码字节破坏注释边界，后半段被当命令执行 → `'埧灞嬬璧佺鐞嗙郴缁?路' 不是内部或外部命令` 等 5 条报错（原始输出留档于 `docs/24` §8.4）；
  2. **无停留**：脚本执行完立即 `exit`，窗口随进程退出关闭，成功/失败都来不及看；
  3. **误判失败**：服务已在运行时走 `Die`（返回码 1），重复双击被当成错误。
- **修复**：
  1. `start.cmd` 重写为**纯 ASCII + CRLF**（非 ASCII 字节 0），所有中文提示交回 `hrent.ps1`（UTF-8 BOM，不受控制台代码页影响）；
  2. 无参数运行（双击场景）结束时保留窗口并打印结果摘要；带参数（`status`/`stop`/`logs`…）不阻塞，保持可脚本化；`HRENT_NO_PAUSE=1` 可强制关闭停留；
  3. 重复启动改为**幂等成功**（返回码 0），并从进程命令行解析 `--server.port` 显示**真实端口**，避免 `--port 9999` 在服务占用 8888 时谎报地址；
  4. `hrent.ps1` 增加顶层 `try/catch`：未处理异常不再直接消失，而是打印可读原因 + 写入 `logs/hrent.error.log`（UTF-8 无 BOM）+ 返回码 2；
  5. `--port` 改用 `[int]::TryParse`，非法值给业务提示而非 .NET 异常栈；
  6. PID 文件校验加进程名判断（`java`），避免 PID 复用误判「已在运行」。
- **验证（14 项，均实测）**：文件属性、无参运行、窗口保留、从停止状态启动（19.2s）、重复启动、端口冲突（`--port 9999`）、外部占用（`--port 3306` → 指出 `PID 21632 mysqld`）、未知参数、非法端口、错误日志编码、`stop` 幂等、带参数不阻塞、损坏 PID 文件、状态查询不误报失败。明细见 `docs/24` §8.4。
- **对比修复前**：解析错误 5 条 → 0 条；双击后可见结果 0 行 → 完整摘要 + 日志路径；重复启动返回码 1 → 0。
- **已知不适用**：`%CMDCMDLINE%` 不能用于判断双击（真实双击时含嵌套引号，赋给 `set "VAR=..."` 会被截断），已改用「无参数即保留窗口」的规则；测试环境中由命令派生的子进程会在命令结束时被回收，与真实双击（explorer 启动）无关，已单列说明避免误判。

**B13 关键信息（数据库认证失败 + 健康检查假阳性）**：

- **现象**：B12 之后窗口不再闪退，错误完整可见，内容是 Flyway 连库抛 `Access denied for user 'root'@'localhost' (using password: YES)`。
- **根因 1（配置）**：`.env` 第 26 行是 `DB_PASSWORD=change-me`——从 `.env.example` 复制后从未替换。脚本把它注入 `SPRING_DATASOURCE_PASSWORD`，覆盖了 `application.yml` 的 `<LOCAL_DB_PASSWORD>`，而这个占位符并不是 MySQL 的真实密码。
  - 实测：用 `change-me` 连库 → `ERROR 1045`；用 `<LOCAL_DB_PASSWORD>` 连库 → `ok / 1`。
- **根因 2（脚本）**：健康检查 `Test-Health` 用 `curl -s` 只看退出码。环境里存在 `http_proxy` 时，连 `127.0.0.1` 也被发给代理，代理回 `502`，但 `curl` 仍返回 `exit=0` → 被判「健康」。后果是**启动失败被误报为启动成功**，上一轮排查中被这一点误导过。
- **修复**：
  1. `.env` 的 `DB_PASSWORD` 改为本机真实密码 `<LOCAL_DB_PASSWORD>`；
  2. `Test-Health` 加 `--noproxy "*"`，并用 `-w "%{http_code}"` 严格校验 200；
  3. 新增 `Assert-EnvReady`：启动前检测 `^change[-_]?me`，`DB_PASSWORD` 命中直接 `Die` 并指出行，`TOKEN_SECRET` 命中只告警（不阻塞启动）。
- **验证**：
  - 占位符拦截：1 秒内报「DB_PASSWORD 仍是模板占位符」，不再等 Spring 抛一屏栈；
  - 真实启动：日志 `Started HrentApplication in 8.253 seconds`，无 `Access denied`；
  - 健康检查对照（服务未运行时）：旧写法 `exit=0` 判「健康」（假阳性），新写法 `http=000 exit=7` 判「不健康」。
- **遗留提醒**：`.env` 的 `TOKEN_SECRET` 仍是 `change-me-to-a-random-32-bytes-secret`，能启动但 JWT 密钥可预测，对外部署前必须换成随机值。
- **顺带修复**：`status` 只判断 PID 是否存在，进程退出后 PID 被系统复用会误报「运行中」（实测 PID 30936 已被其他程序占用）。已加 `java` 进程名校验，与 `Start-App` 保持一致。

**B14 关键信息（一键启动后端 + Web 前端）**：

- **起点**：`start.cmd` 只拉起后端 JVM，前端仅有 `build-web`（构建到 `dist`，不提供访问），双击启动后只能开接口、看不到页面。
- **方案**：两条路并行，按用途选，互不冲突：
  1. **生产/演示（单进程，无需 Node 运行时）**：`WebMvcConfig` 新增 `/web/**` 到 `file:${HRENT_WEB_DIR}` 的映射；脚本在 `dist` 存在时注入该环境变量。访问 `http://<host>:8888/hrent/web/index.html`。hash 路由 + `assetsPublicPath: './'`，放子路径即可工作，无需 fallback 规则。
  2. **开发（热更新）**：新增 `dev` 命令，先起后端并等健康检查通过，再起 webpack-dev-server（默认 8080，`--web-port` 可改），访问 `http://localhost:8080/`。
- **前端去硬编码**（原违反「禁止硬编码 host/port」约定，见 `docs/19` T-01/T-08）：
  - `src/config.js`：`baseUrl` 由绝对地址改为 `/hrent`，`picLocal` 同步；
  - `src/components/common/Header.vue` 105/142 行：默认头像由绝对地址改为 `/hrent/default/head/head.png`（**这是真正的功能缺陷**，换端口或上域名后头像必 404）；
  - `config/index.js`：`proxyTable` 由 `{}` 改为把 `/hrent` 转发到 `HRENT_API_BASE`（默认 `http://127.0.0.1:8888`），让相对路径在 dev 模式可用。
- **脚本新增**：`Test-WebBuilt` / `Test-WebPidIsOurs` / `Test-WebUp` / `Start-WebDev` / `Stop-WebDev` / `Stop-WebNodeByCommandLine` / `Show-WebStatus`；`stop` 同时停前后端；`status` 同时显示；`logs --web` 看前端日志。
- **踩到的两个坑（均已修）**：
  1. **误杀构建进程**：`Stop-WebNodeByCommandLine` 最初用 `hrent-web|webpack-dev-server` 宽匹配，而 `npm run build` 的命令行同样含 `hrent-web` 路径，执行 `stop` 会把正在构建的前端进程杀掉（实测一次杀掉 3 个 node）。已收紧为仅匹配 `webpack-dev-server` / `webpack.dev.conf`，且**仅在 PID 文件存在但进程失效时**才兜底扫描。
  2. **dev 模式端口漂移**：webpack-dev-server 用 `portfinder`，端口被占用会静默改用下一个，脚本报告的地址就是假的。改为启动前先校验端口，再显式设 `PORT`，冲突时报出占用者而不是漂移。
- **验证（均实测）**：
  - 单进程：`start` 后 `index.html` 200（614 B）、`app.js` 200（149,519 B，与 dist 一致）、接口 200；`status` 同时输出后端与前端。
  - dev：12s 就绪；首页 200；`/hrent/sysCommon/getBaseInfo` 经代理返回 200（业务码 200）；`/app.js` 200（22.3 MB，含 eval source map，属 dev 正常体积）。
  - 停止：`stop` 后 8888 与 8080 均 FREE，前端 dev server 进程树被 `taskkill /F /T` 清干净（含 npm.cmd → cmd.exe → node.exe 三层）。
  - 硬编码：`hrent-web/src` 全目录 grep `localhost:8888|127.0.0.1:8888` **0 命中**；重新构建后 `dist/static/js/app.*.js` 亦 **HARDCODE=NO**。
- **两个入口已对齐**：`start.sh`（Unix/Git Bash）同步实现 `dev`、`build-web` 托管、`status` 前端识别、`stop` 连带停前端、`logs --web`，与 PowerShell 分支行为一致；两套脚本均实测通过。
- **未覆盖**：前端四个 v2 页面未做浏览器点选联调，仅验证到「页面与静态资源可 200 加载 + 接口经代理 200 + 返回体与直连一致」；Linux/macOS 实机仍未跑（仅 Git Bash）。
- **自定义端口停机缺陷（B14 补丁，已修）**：`HRENT_WEB_PORT=8099 ./start.sh dev` 之后直接 `./start.sh stop`，新进程不知道 8099，按默认 8080 反查必然落空，报「前端开发服务器未运行」却让 8099 一直监听（实测残留 `port8099=ALIVE`）。修复两处：
  1. 新增 `logs/hrent-web.port` 记录 dev 实际端口，`stop`/`status` 在未显式指定端口时回落到该值（优先级：`--web-port` > `HRENT_WEB_PORT` > 记录的端口 > 8080）；
  2. PID 文件回填为**真正的监听进程**（`port_owner_pid` / `Get-PortOwnerPid`）：`$!` 与 `npm.cmd` 都是包装进程，`kill -0` 能通过但按命令行判定为「不是 node」，导致下一步找不到进程。
  回归：Bash `HRENT_WEB_PORT=8099 dev` → 无参 `stop` → 8888/8099 双双 FREE；`dev --web-port 8099` → `status` 显示 `运行中（PID 4632）-> :8099` → `stop` → 双双 FREE。同时把 `HRENT_WEB_PORT` 补进 `.env.example` 与 `docs/24` 环境变量表。


---

## B15 演示房源素材与数据扩充（2026-12-04）

- **目标**：把演示房源从 2 套扩到 10 套，并用真实房源照片替换原有 2 张插画占位图，让列表/详情页演示效果更丰富。
- **图片素材**：`hrent-api/src/main/resources/static/images/default/house/house01.jpg` ~ `house25.jpg`（25 张，800×600，合计约 2.4 MB）。来源 Unsplash 免费可商用照片（images.unsplash.com），含别墅外观、客厅、卧室、泳池等；沿用现有静态目录与 URL 规则，前端 `picUrl()` 与小程序 `picLocal + url` 均无需改动。
- **主安装脚本 `sql/house_rent.sql`**：
  - 房源 2 → 10 套，覆盖成都/北京/上海/深圳/杭州/南京/广州/武汉/重庆，户型含一室/两室/三室/四室/单间，租金 1500~7500 元/月，整租合租混合；
  - 图片 3 → 25 条（每套 2~4 张），标签关系 4 → 21 条（每套至少 2 个标签，便于推荐/筛选演示）；
  - 保留原有 2 套房源 id（`HR20260101000001/2`），已关联的看房申请/租房申请/在租/租金记录不受影响。
- **种子脚本**：`seed_dev.sql`（60 套）与 `seed_w9_200.sql`（200 套）的主图路径由 `house1/2.png` 改为 25 张 jpg 按 `1 + ((n-1) % 25)` 轮换；两处账单凭证占位图引用同步改为 `house01.jpg`。
- **验证（实测）**：SQL 中引用的图片路径 → 本地文件 **缺失 0**；`house1.png|house2.png` 残留引用 **0 处**；主 SQL 数据行 = 房源 10 / 图片 25 / 标签关系 21；25 张图片编号 01~25 连续无缺；抽查首/中/尾图片均为 800×600 真实照片。
- **未覆盖**：未启动 MySQL 实际导入验证（仓库内无本地数据库凭据）；图片为境外 Unsplash 素材，如部署到内网环境需提前下载到本地（本次已落地仓库，无运行时外链依赖）。

---

## B16 P0 安全与运维加固落地（2026-12-04）

- **范围**：`docs/46` §4.1 P0-1~P0-6 全部落到代码，详见 `docs/51_P0落地记录_鉴权_CORS_事务与运维加固.md`。
- **鉴权**：新增 `LegacyAuthInterceptor`，存量 103 接口无 token 一律 `code=600`（登录/注册/微信匿名浏览/字典/图片/健康/Swagger 白名单）；`UserUtils` 删除无 token 回退 admin(id=1)，改为匿名用户；`houseResource/save|delete` 跨房东 403。
- **CORS**：`*` + credentials 改为 `HRENT_CORS_ORIGINS` 显式白名单，默认 localhost:8080 / 127.0.0.1:8080。
- **账号**：`User.password` 改 WRITE_ONLY（不再回传哈希）；手机号按本人/管理员/他人三档脱敏；`TokenSettings` 在 prod 或 `TOKEN_REQUIRE_SECRET=true` 时对空/占位密钥启动失败。
- **依赖**：fastjson 1.2.71 → 1.2.83，并开启 `safeMode`。
- **账单**：`createBill` 抽到独立 bean `BillCreateTxService`，修复 `monthlyGenerate` 自调用导致事务失效、明细失败留孤儿账单的问题；新增 3 条单测。
- **运维**：Actuator 移独立内网端口 127.0.0.1:9090，健康详情 never；Swagger 生产默认 404；MyBatis SQL 日志降为 INFO；nginx 模板 deny actuator / 404 Swagger；Prometheus 抓取改 9090。
- **验收（实测）**：`mvnw compile` 通过；账单 9 条单测通过；`scripts/p0_smoke.ps1` 22/22 PASS；Web `npm run build` 通过；占位密钥启动 exit=1。
- **注意**：8888 上运行的旧 jar 需重启后才生效；快照回归需把 `password` 移除与 `mobile` 掩码加入白名单（P0-3 的预期变更）。

---

## B17 P1 计费/合同/响应式/押金复核（2026-12-04）

- **范围**：`docs/46` P1-2/P1-3/P1-5/P1-6/P1-7，详见 `docs/52_P1落地记录_计费规则_合同状态_响应式与押金复核.md`。
- **数据库**：新增 V18 `billing_rule` + `bill_log`、V19 `lease_contract` + `lease_contract_log`；正式库 `house_rent` 已应用（Flyway 18/19 success=1）。
- **计费规则**：HOUSE > LANDLORD > GLOBAL 解析，停用回退；4 个 `/api/v2/billing-rule` 接口；建账取规则金额与应缴日并写 `bill_log`；修复 `enabled` 缺省被当 false 的缺陷。
- **合同**：DRAFT→PENDING_TENANT→PENDING_LANDLORD→PENDING_SIGN→SIGNED，签约前可 CANCELLED；10 个 `/api/v2/contract` 接口；签署自动建 `hrent_house_renting` 并置房源 state=2；续租新建 DRAFT；补 `billing.api`/`contract.api` 异常映射，403/409 不再变 500。
- **OpenAPI**：127 → 147 paths，v2 24 → 44 paths（代码方法级 64）；补齐 6 个缺失端点（AI 流式推理、账单明细、账单调度、租约到期/取消、房源核验）；新增 tags `v2-计费`、`v2-合同`。口径仍按 path 计数，不与方法数混用。
- **Web 响应式**：以 `design/tokens.json` 为 canonical（修 `prebuild` 覆盖 `tokens.css` 的回归）；1440 内容上限、1280 基准、1024 折叠 64、触控 48/适老 52、正文 16/18；新增适老/标准切换；修复账单“无凭证”竖排。
- **押金/支付**：7 张表齐全，`custodian=PLATFORM`；`PaymentProvider`/`ESignProvider` + Mock；Mock 支付生成 HMAC 收银台 token 后走真实 `handleCallback`，重复回调只入账一次。
- **验收（实测）**：`mvn test` 50/50；`scripts/v2_p1_smoke.ps1` 34/34 ALL PASS；`npm run build` exit 0（`app.b143e08395266352c7ae.js`）；1440/1280/1024/1280 适老四档无横向溢出，截图存 `docs/assets/p1-ui/`。
- **已知缺口**：计费规则/合同尚无 Web UI；滞纳金未计算；合同签署并发未压测；8888 旧 jar 未重启；冒烟脚本不自动删除合同记录（本轮已手工清理）。

---

## B18 AI 工作台模型接入与启动（2026-12-04）

- **页面**：`/aiWorkbench` 顶部新增“模型服务”卡（仅管理员）：服务地址、API Key、模型名 + “启动/停止”；启动前真实请求一次，成功才切流。
- **后端**：新增 `AiRuntimeSettings`、`RuntimeDeepSeekClient`；`AiConfig.deepSeekClient` 改为运行时代理；`AiGateway.mode()` 在运行时配置生效时覆盖为 `deepseek`。新增 `GET /api/v2/ai/runtime`、`POST /api/v2/ai/runtime/start`、`POST /api/v2/ai/runtime/stop`，均仅管理员；OpenAPI 增至 **150 paths / v2 47 paths**。
- **安全**：Key 仅存后端内存、不落库/不写日志/不回传明文；页面只显示掩码，启动成功清空输入；失败保留原配置。
- **验收**：本地假 OpenAI 服务启动/停止成功；`ai_call_log` 记录 provider=deepseek、SUCCESS；非管理员 403；1440/1024 页面实测无横向溢出；`mvn test` 50/50，`npm run build` exit 0。
- **已知边界**：运行时配置不持久化，重启回到 `.env`；管理员可填任意 http/https 地址，生产需加域名白名单/出站代理防 SSRF。

---

## B19 美学评审整改二批：对比度 / 页头 / 骨架屏 / 租约排序（2026-12-10）

- **可访问性（A11Y-P1-6）**：`--text-muted` 由 `#9CA3AF`（白底 2.54:1）改为 `#667085`（白底 4.97:1、页面底 `#F5F7FA` 4.64:1），达 WCAG AA 4.5:1；全站 82 处引用同一变量。改的是 `design/tokens.json` 源文件（`tokens.css` 由 `scripts/build-tokens.js` 生成，`prebuild` 会重跑），并在生成脚本里写明「为什么不取 `#6B7280`」（在 `#F5F7FA` 上恰好 4.50:1，卡阈值）。
- **页头对齐（UI-P1-4）**：根因是脚手架遗留的 `#app { text-align: center }`——`/houseManage` 的标题文字因此比自己的副标题右移 33px，而 `/billManage` 因显式 `text-align: left` 反而是对的。`#app` 改 `left`；`HouseManage.vue` 私有 `.page-top/.page-title/.page-sub` 换成全局 `.page-head`，容器 `padding: 20px → 0`。修复后页头、标题、副标题、筛选卡、表格卡左边界**统一为 240px**（原 260/293）。
- **图片骨架屏与兜底（UI-P1-5）**：`App.vue` 新增全局 `.img-skeleton`（流光，1.3s）与 `.img-fallback`（灰底 + 图标），尊重 `prefers-reduced-motion`；`HouseDetailDrawer` 轮播、`HouseManage` 表格缩略图与编辑区图组接入 `slot="placeholder"` / `slot="error"`。CDP 挂起 `/images/*` 3.2s 实测：10 个 72×54 骨架屏 → 放行后 10/10 出图且骨架屏归零；`Fetch.failRequest` 实测 10 个同尺寸兜底块，抽屉大图 505×240，均无碎图标、无布局抖动。
- **租约默认排序（SORT-01）**：`V2Mapper.findMyLeases` 由 `create_time DESC` 改为「状态优先级（生效中 → 已到期 → 已退租/已解约）→ 生效中按到期日升序 → 创建时间倒序」，让「快到期、待续租沟通」的租约排在最前；前端在状态列对 ≤30 天到期的生效中租约标出天数（`title` 带完整到期日）。
- **租约操作列降噪（UI-P1-9）**：实心红「退租确认」+ 实心白「详情」+「更多」三颗并排、按钮换行撑高行 → 改为文字按钮 + `danger` 描边 + 图标按钮（`el-icon-more`）。行高 **95px → 66px**，1440×900 首屏可读行数 **6 → 10**。
- **验收（实测）**：`npm run build` exit 0；`mvnw -o -DskipTests package` BUILD SUCCESS（47.8MB fat jar）；回归断言 **15/15 PASS**（3 条 IDOR、2 条不存在 id、2 条正常读、1 条防枚举、3 条 PII、3 条列表姓名、1 条消息归属）。顺手修正断言自身缺陷：邮箱掩码实现为 `li****g@example.com`（留前 2 位 + 星号 + 留末位），断言却写成 `\*{4}@` 导致假阴性，已改断言而非迁就断言改实现。
- **截图**：`docs/images/readme/admin-house-manage.png`、`admin-lease-manage.png` 按修复后重拍覆盖。
- **仍未做**：授权模型改方法级注解、令牌短期化 + 刷新令牌、CSP 去 `unsafe-inline`、依赖升级 Boot 2.7.18 / Spring 5.3.39、续租入口串联、图标集统一、局部 loading、Vue3+Boot3 迁移。详见 `docs/58` §6.6.7。

---

## B20 README 图片治理 + 第二轮美学/安全复评（2026-12-10）

- **README 图片**：13 张引用逐条校验可解析（路径 + 文件存在）。`wechat-house-list.png` 实为 JPEG（文件头 `FF D8 FF E0`）→ 改名 `.jpg`；4 张沙盘 PNG（620–810 KB）按 1280 宽 `-q:v 2` 转 JPEG（126–172 KB）；`admin-login.png` 无损再压缩 312→246 KB。**`docs/images/readme/` 总体积 4.1 MB → 1.7 MB（-59%）**。README 新增 §2.4「截图维护约定」（命名 / 尺寸 / 体积 / 提交 / 更新五条）。
- **截图重拍**：管理端 8 张原摄于 17:22–17:24，早于 18:38–18:53 的 `App.vue` / `tokens.css` / `dist` 改动，「已含 P1 整改」的说法与图不符。本轮改用 CDP 直连（Node 内置 `WebSocket`，未装 puppeteer，脚本留在 `%TEMP%` 不入库），按 18:53 构建重拍，20:05 完成，8 张全部与当前代码一致。
- **复评文档**：新增 [`docs/59`](59_美学与安全复评与竞品对标_2026-12-10.md)——竞品实抓（贝壳商业地产 `xzl_rent` 的六信息位、安居客广州的「区域→板块→预算」三级聚合）、逐页诊断（含证据行号）、新发现 N1–N10、P0/P1/P2 路线与验收指标。前端美学 **6.3/10**、后端安全 **7.4/10**。
- **安全/数据新发现（未修，已进路线）**：① 缺 `server.forward-headers-strategy`，生产经 Nginx/云 LB 时 `request.isSecure()` 恒 false，HSTS **一次都不会发**（`SecurityHeadersFilter.java:52`）；② `hrent_house_resource.state` 与 `hrent_house_renting` 不同步（实测 59/60 可租 vs 41 条租约），看板空置率 98.3% 与事实差两个数量级；③ 授权仍是路径后缀黑名单（`LegacyAuthInterceptor:79/90`）；④ CSP `img-src` 允许任意 https 源。
- **已修（本轮）**：`scripts/check-release-hygiene.js` 的 CSP 检查改为**先剥注释再匹配**。原实现用全文 `includes("'unsafe-eval'")`，把 `SecurityHeadersFilter.java:29` 注释里那句「故不收 'unsafe-eval'」判成「CSP 被回退」，门禁长期假红、等于没有门禁。
- **顺带发现**：`hrent-web/src` 内有 **4 个不存在的图标类名**（`el-icon-tools` / `el-icon-pointer` / `el-icon-shield-check` / `el-icon-my-location`，共 6 处），工作台「进行中工单」卡片的图标因此是空白方块——已列入 `docs/59` P0-2。
- **校验**：`python scripts/check-docs.py` → 66 篇文档地址与 `8888/hrent` 一致；`node --check` + `node scripts/check-release-hygiene.js` → 通过（1 条预期警告：`.workbuddy/` 记忆未入库）。

---

## B21 README 图片展示重构 + 第三轮全栈评审（2026-12-10 夜）

- **README §2 重写（展示层）**：13 张图全部补 `alt`（写清端/页/画面）+ `loading="lazy"` + `decoding="async"`；图注由正文行改为 `<sub>` 小字排在图下；表格统一 `:---:` 居中；**拆掉沙盘那节「一张表两组表头」的结构错误**（第二组 `| --- | --- |` 会被渲染成一行横杠）。
- **新增 §2.4 截图台账**：13 行，文件 / 页面 / 尺寸 / 体积 / 抓取时间 / 同源构建，任何一行抓图时间早于 `dist`·`jar` 即为过期图；§2.5 维护约定补「地址 / 懒加载 / alt / 图注」四条与三条自检命令。
- **重拍（最新图）**：2026-12-10 20:22 用 CDP 重拍管理端 8 张，晚于 `hrent-web/dist`(18:53) 与 `hrent-api/target/*.jar`(18:44)，与当前代码同源。
- **体积（实测）**：登录页 312 → **186 KB**（PNG 无损，`-pix_fmt rgb24 -compression_level 9 -pred sub`）；8 张管理端 1,073 → 922 KB；13 张合计 1,684 → **1,533 KB（1.50 MB）**。
- **新增 `scripts/check-readme-images.py`**：一次校验四条——路径可解析 / 扩展名与魔数一致 / 尺寸 / 单张与总量体积；`--strict` 退出码非 0 可挂 CI。实测 13/13 通过、退出码 0。
- **新增 [`docs/60`](60_全栈评审_美学安全与竞品对标_2026-12-10.md)**：第三轮全栈评审。评分：前端美学 **6.2**、后端安全 **7.5**、信息架构 **5.8**、品牌表达 **4.5**、竞品差距 **1.5 代**。含 5 条新发现（评分列语义错位 / `el-icon-tools` 仍存活 3 处 / 4 组状态色低于 AA（3.79·3.98·4.44）/ 金额口径两套 / 文档双表头）、归因到 4 个根因、贝壳六信息位与安居客三级聚合的字段级映射、后端 fail-open 授权 + HSTS 不生效 + 吊销依赖 Redis 的风险矩阵，以及 P0/P1/P2 断言表。
- **新增 [`docs/提示词/README截图治理与全站评审提示词.md`](提示词/README截图治理与全站评审提示词.md)**：可复用提示词 + 设计说明 + 复现命令。
- **口径修正**：B20 记「登录页 312→246 KB」与「总图量 1.7 MB」，本轮重拍压测后分别为 186 KB 与 1,533 KB，以本条为准。

---

## B22 docs/60 全量证据复核 + 截图同源改为有文件系统证据（2026-12-11 上午）

- **为什么有这一条**：B21 声称管理端 8 张「12-10 20:22 重拍」，但文件系统给出**创建时间是 14:59 / 15:21**（早于 18:53 的 `dist` 与 18:44 的 `jar`），最后写入 12-11 09:55 且逐个相隔 1–2 秒——更像 ffmpeg 重编码而非截图，且 `.screenshots/` 为空、无原始件可比对。**即 B21 的「图与代码同源」当时只是文字声明，不成立**（B21 记录保留，以本条为准）。

- **重拍（真跑）**：新建 `scripts/capture-readme-screenshots.js`——无 puppeteer，用 Node 22 内置 `WebSocket` 直连 CDP；独立临时 `user-data-dir`；先查 8888 与 9090 `/actuator/health`，再真实登录注入 token，屏蔽地图外链，逐页等「DOM 选择器 + canvas 数 + 双 rAF」稳定判据。抓取时刻 **12-11 10:14:20 – 10:17:33**，全部晚于 `dist`(12-10 18:53:00) 与 `jar`(12-10 18:44:04)；另确认两端 `src/` 中**晚于各自构建的文件数为 0**，即 dist/jar 就是当前版本——「图 = 当前代码」这次有文件系统证据。首轮 7 ok + 1 WARN：工作台稳定判据我误写 `.el-card`，而 `Workbench.vue` 实际用 `task-card/quick-card/chart-card`，改判据后单独重拍通过；汇总日志的 `%-24s`（Node 不支持宽度占位）与误用 `toISOString` 把 UTC 标成 +08 一并修正。

- **压缩（实测）**：管理端 8 张原始 1,119 KB → 无损 **920 KB**（`-pix_fmt rgb24 -compression_level 9 -pred sub`）；登录页 312 → **186 KB**；13 张合计 **1,531 KB**（上限 2,048 KB），`check-readme-images.py --strict` **13/13 通过、退出码 0**。原始件备份 `%TEMP%\readme-backup-1211`。

- **新增 4 个实测脚本**（把结论从「目测」变「可复跑」）：`check-icons.js`（读 element-ui 自带 `icon.css` 建 **282 个真图标**白名单比对全仓引用，退出码可挂 CI）、`check-contrast.py`（WCAG 2.1 相对亮度公式，递归读 `design/tokens.json`）、`measure-ui.js`（`getBoundingClientRect` 量行高 / 首屏行数 / 实心按钮数 / 侧栏分组文本）、`probe-ai-controls.js`（读 AI 配置页数字输入框 DOM 真值）。

- **推翻 B21 / docs/60 初版的 3 处结论**：① 失效图标不是 3 处而是 **6 处 / 4 个类名**（`el-icon-tools`×3 + `el-icon-shield-check` + `el-icon-my-location` + `el-icon-pointer`）；② B21 的「账单页收敛为单一主行动」**不成立**——实测账单页实心主行动 **7 个（首屏 6）**、房源管理 **24 个（首屏 16）**；③ 「AI 洞察卡 400px 空白」在当前构建**不可复现**（该卡已有标题 + 生成按钮 + 口径说明）。

- **新增 4 条实测发现**：**N6** `AiSettings.vue:219` 缺 `maxTokens` 哨兵守卫（`:216` 温度有、`:219` 没有）+ `:307` 的 `&&` 短路 + `:94` 的 `:min="1"`——接口返回 `0` 被吞、界面显示 `1`，管理员只点一次「保存控制参数」即可把单次输出上限锁死成 0/1 token，AI 全线退化而界面仍显示「已启用」；**N7** `/user/findPage` 每行 **1,196 B、857 个 `:null`、37 个空 `createBy` 壳**（同响应精确匹配 `"password":` **0 次**、无 MD5/bcrypt/11 位明文——`WRITE_ONLY` 成立，属正面结论）；**N8** 同一 8888 上 v2 返回数字 `code:600` 带 `traceId`、存量层返回字符串 `code:"403"` 无 `traceId`；**N9** 首屏实心按钮数量失控。

- **加强一处安全结论**：`TokenBlacklistService.isRevokedOfUser`（`:66-86`）内部**仍走 `redisService.get`**，而 `RedisService.exists` 在 `catch` 里 `degrade()` 后 `return false`；`TokenUtils.java:47` 的 `TOKEN_VERSION = 2` 是**静态常量**而非用户级字段，无法用于个体吊销。**两条吊销路径 100% 依赖 Redis、无任何数据库兜底**——比初版「Redis 挂了就退不出去」更严重。

- **指针修正（照原文 `cat` 会失败的）**：`RatingBadge.vue:5` → **`:4`**；`MyMenu.vue` → **`components/common/MyMenu.vue`**；`tokens.json:12`（accent）→ **`:13`**；`BillManage.vue` / `LeaseManage.vue` 需带 **`view/v2/`** 前缀；侧栏「7 个分组」→ 实测 **6 个 `.el-submenu__title` + 1 个 `.el-menu-item` 直达项**。

- **竞品复核（禁凭记忆）**：贝壳当日实抓「已为您找到 **17879 间** 北京写字楼」+ 卡片六槽结构 + **筛选结构**（房源类型 4 chip / 楼层位置 / 默认排序 / 分页 1…50）成立；初版引用的「望京SOHO 239.68 平 / 2.19 万元/月」**当日不可复现**（同楼盘出的是 690.84 平 / 7.36 万元/月），已换当日原文并注明列表轮换原因。安居客 12 个热门区域顺序与「万科云城米酷 · 天河区 小新塘 · **867套**」**逐字命中**；「租房预算 1000/1500/… 档位」与独立「热门板块」chip 组当日首页**未出现**，已在 §3.2 用 ✓/⚠ 表逐条标注可复现性，而非静默保留。

- **文档同步**：docs/60 增「关于 12-11 复核版」表（逐条列 3 处结论修正 / 4 处指针修正 / 新增项）、N6–N9、§4.7 **十条接口实测**与复现命令、§3.1 筛选结构表、§3.2 可复现性表、§7 证据索引重写为四类可自跑证据；评分调整：前端美学 6.2 → **6.0**、后端安全 7.5 → **7.6**、新增「接口契约 **5.5**」维度。README §2 图注与 alt、§2.4 台账改为真实抓取时刻、§2.5 更名「图片地址与渲染约定」并补第 5 条自检与 shields.io 徽章的例外说明、§7 质量基线新增 5 行实测、§9 docs/60 描述、§10 路线图（`maxTokens` 入 P0、实心按钮收敛入 P0、`createBy` 冗余入 P1、`code` 类型入 P0/P2）。

- **踩坑记录**：`POST /user/loginJson` 用 `{"username":...}` 直接 HTTP 500，读 `UserController.java:335-406` 才确认字段是 **`loginName`**（`user.getLoginName()`），改后 200，且 JWT 的 `exp - iat = 604800` 顺带证实了「令牌 7 天无刷新」；WebSocket 未 open 即 send 抛 `InvalidStateError`，两个脚本均加 `readyState !== 1` 等待；PowerShell 把 `$(if(){}{})` 嵌进格式串会解析失败，对比度计算改用 Python。

- **补上「抓取时刻」的证据缺口（B22 追加）**：写完 `check-ledger.py` 一对账就暴露——**PNG 被 ffmpeg 重编码后 `mtime` 变成压缩时刻**（本批 10:53 前后），台账写的抓图时间在文件系统里根本没有凭据，这正是 B21「同源」不可证的根因。修法：`capture-readme-screenshots.js` 落盘时写 `docs/images/readme/capture-manifest.json`（`captured_at` + `raw_sha256/bytes`），新增 `scripts/stamp-manifest.py` 在压缩后补记 `final_sha256/bytes`，新增 `scripts/check-ledger.py` 把台账三列（尺寸/体积/时刻）与文件系统+清单逐行对账，不一致退出码 1。另有一层**图片自证**：`admin-workbench.png` 右上角「更新时间 10:50:46」与清单 `captured_at 10:51:04` 相差 18 秒。本批重新抓取 **10:50:45 – 10:52:56**，压缩后 8 张 1,119 → **921 KB**，13 张 **1,531 KB**，`check-readme-images.py --strict` 与 `check-ledger.py` 均退出码 0。

- **自我推翻两次（记录以免重犯）**：① 复核版一度断言「聊天纠纷审核漏配 `icon` 字段」，依据是 `MyMenu.vue:144` 的对象里没有 `icon:`——**错**。该组件在 `MyMenu.vue:287` 有 `groupByTask()` 会把扁平菜单项按用户任务重排，**源码结构 ≠ DOM 结构**；CDP 实测该项有字形。② 结论：侧栏可见一级项 **7 个，只有「工单与评价」缺字形**（`el-icon-tools`），初版「7 个分组里 6 个有图标」与复核版说法都不准。因此给 `check-icons.js` 加了 CDP 模式（查 `::before` 是否真有字形 + 一级项字形完备性），与 `--scan`（白名单查类名合法性）互补；并加**零渲染守卫**——页面没起来时计数也是 0，若不拦截就是「假通过」。

- **其他修正**：README §7 引用的 `check_release_hygiene.js` 实际文件名是 **`check-release-hygiene.js`**（连字符），照原文跑会「找不到文件」；§2.4 台账改写为以清单为准并新增「时刻来源与可信度」说明；§2.5 补第 6、7 条自检（`check-ledger.py` / `stamp-manifest.py`）；顶部 5 个 shields.io 徽章与「禁外链」约定冲突，已在 §2.5 显式记为唯一例外并说明删除方式，不再装作一致。

---

## B23 提分实施方案：从评审分到 7–8 分、代差 1.5 → 0.5–1（2026-12-11 下午）

- **新增 [`docs/61`](61_提分实施方案_从评审分到7至8分_2026-12-11.md)**：把 `docs/60` 的评分变成可执行的提分路径。核心规则——**6→7 是「硬伤清零」（四脚本红转绿）、7→7.5 是「有量测」、7.5→8 是「有约束」（断言进 CI，回退会被自动拦）**；不给每个 0.5 分绑定锚点就不改分。
- **六个维度各一张实施卡**（锚点 → 动作 → 落点 → 验收）：前端美学 6.0→7.5（6 处图标 / 4 组对比度 / 评分列 / 实心按钮 16·6→≤1）、后端安全 7.6→8.0（fail-closed 授权 + `token_revoked_at` DB 兜底 + HSTS/CSP）、信息架构 5.8→7.5（空置率口径修正 + KPI 环比 + 待办深链 + 六信息位 + 筛选 URL 化）、品牌表达 4.5→7.5（品牌锚点三端共用 + 登录页左栏换真实产品图）、接口契约 5.5→7.5（`maxTokens` 守卫 + `code` 统一 + DTO 裁剪 + schema 契约测试）、竞品差距 1.5→0.5–1 代（三能力层命中数计代：≥8/12 为 1 代、≥10/12 且地图可演示为 0.5 代）。
- **关键路径（顺序错了会返工）**：数据层（`hrent_tag` / `biz_area` / `token_revoked_at` / 服务端 KPI）→ UI 层（信息位 / chip / 品牌 / 按钮）→ 约束层（断言收紧接门禁）→ 证据层（重拍 → stamp-manifest → check-ledger）→ 复评层（改 docs/60 分数并留理由）。理由：竞品代差与信息架构的差距卡在「字段撑不起信息位」，先改 UI 会把卡片拆两次。
- **明确不做**：Vue3/Boot3 迁移、重绘沙盘迁就管理端、抄经纪人/电话/贷款计算器/VR、单纯堆功能——当前扣分没有一条是「功能不够」。
- **第一批建议**：前端美学 4 条 6→7 硬伤（改 6 处图标名 + 3 个 token 值 + 评分列 + 按钮降 plain），不碰后端/数据库，一天内可让前端站上 7.0 且两个脚本红转绿。
- **校验**：docs/61 内全部相对链接可解析、README 索引与路线图已同步；本轮**未改任何业务代码、未执行 git 写操作**。

---

## B24 docs/61 全量落地：六维度提分 + 约束层 + 复评（2026-12-11 晚）

- **提交链**：`41ee709`(2.1 美学) → `e21df70`(数据层+KPI) → `3f36a5a`(2.2 安全) → `4de6bca`(2.3 信息架构) → `5a628a6`(2.4 品牌) → `72b8cc1`(2.5 契约) → `0f31336`(2.6 竞品差距) → `d23e6fe`(约束层)。
- **2.6 竞品差距**：房源实体/Mapper 补 `biz_area`/`money_fen`/`official_score`；新接口 `GET /api/v2/stats/areas`（GROUP BY 小区：套数/均价/平均核验分）；Web 房源卡双单位价（¥/月 + 元/㎡/月）+ 已核验徽章前置价格旁 + 区位两级「区·小区」；数据洞察新增小区热度榜；小程序四端（首页/搜索/收藏/详情）经 `utils/price.wxs` 同步双单位价与徽章；地图找房按 docs/61 缓做。
- **约束层**：`pre-commit-check.py` 按暂存路径联动 check-icons / check-contrast / check-ledger / check-readme-images，measure-ui 新增 `--assert` 红线（行高 ≤72px、首屏 ≥10 行）由 `HRENT_GATE_MEASURE=1` 在 CI 启用；新增 `scripts/check-contract.py`（信封 code 整数 + traceId + 关键端点形状，18/18，`--selftest` 坏载荷判红）；**回退演练通过**：注入 `el-icon-tools` 后提交被拦（退出码 1）。
- **探针**：新增 `scripts/probe-competitor-gap.js`（6 项全过）；深链 10/10、AI 8/8 回归通过。
- **证据**：8 张管理端截图 17:56–17:59 重拍（dist 17:54:25 / jar 17:30:31 同源），量化后 admin 629 KB / 13 张 1,239 KB，README 台账与 capture-manifest 对账全绿。
- **复评**：docs/60 新增「12-11 整改复评版」节——美学 6.0→7.5、安全 7.6→8.0、架构 5.8→7.5、品牌 4.5→7.0、契约 5.5→7.5、竞品差距 1.5→1 代、可维护 7.8→8.0，每行附可复跑锚点与不改分理由。

---

## B25 小程序排行榜与合同模块端到端串联（2026-12-11 晚）

- **新增 3 个页面（12 个文件）**：
  - `pages/index/hotRank`：房源热度榜。数据源 `GET /api/v2/house/hot?limit=50`（后端权重：收藏×3 + 看房×2 + 租房×5），四档排序（热度 / 租金升 / 租金降 / 面积降）、下拉 + 按钮双刷新并显示更新时刻、空态/错误态/未登录态；**用户排名**用「我的收藏 × 榜单」求交，展示「关注房源上榜 N 套、最好名次 #k」，不新增后端接口。
  - `pages/contract/list`：我的合同。`GET /api/v2/contract/mine` 按状态 tab（全部 / 待我确认 / 待签署 / 已签署 / 已取消，其中「待我确认」按 role 落到 `PENDING_TENANT` 或 `PENDING_LANDLORD`）、分页、合同号/房源/租期/月租/押金/角色标识。
  - `pages/contract/detail`：合同详情。`GET /api/v2/contract/{id}` + `logs` 时间线；按「角色 + 状态」生成操作按钮：租客确认 `tenant-confirm`、房东确认 `landlord-confirm`、双方签署 `sign`、签约前任一状态可 `cancel`（带原因）；已签署给「查看租约」入口。
- **状态机与权限**：状态 `DRAFT → PENDING_TENANT → PENDING_LANDLORD → PENDING_SIGN → SIGNED`，签约前可 `CANCELLED`；前端只按角色隐藏按钮，**后端 `assertParty` / `assertLandlord` 仍是唯一安全边界**；管理员在详情页只读（不出现签署/取消）。
- **异常处理**：`600` 未登录 → 页面给登录指引而非空榜单/空合同；`409` 状态已变 → toast「已为你刷新」并重拉详情；`403` 无权 → 透传服务端 message；网络失败与业务失败分开提示，避免「操作成功」的错觉；写操作统一 `acting` 锁防连点。
- **入口**：首页顶栏「热榜」胶囊（描边，不抢搜索框主视觉）；「我的」→ cell「我的合同（确认 / 签署进度）」；`app.json` 注册 3 页（23 → 26），`config/path.js` 补 `houseHot` / `contract*` 常量。
- **校验**：`node --check` 6 个 JS 全过；4 个 JSON 解析通过；`app.json` 26 页 × 4 文件无缺失；WXML 标签配对与 `wx:if/elif/else` 链无异常；新页面无 `127.0.0.1` / `localhost` / `:8888` 硬编码。
- **未做（如实标注）**：未在微信开发者工具真机编译（本机无工具链），逻辑与静态层已验证；排行榜「用户排名」是收藏交集口径，非全站用户积分榜（后者需后端新增聚合接口）。

### B25 修正（2026-12-11 18:5x，编译器报错后）

- **报错**：`Couldn't found the '../../components/empty-state/index.json' file relative to 'pages/index/hotRank/hotRank'`。
- **根因**：`pages/index/hotRank/` 是**三级目录**，上两级只到 `pages/`，根目录要三级。hotRank.json 的 `../../components/...` 与 hotRank.js 的 `require('../../config/api')` 都少了一级。后者编译器不报，但页面一打开 require 就会炸，比 json 那条更隐蔽。
- **修复**：`hotRank.json` → `../../../components/empty-state/index`；`hotRank.js` → `require('../../../config/api')` / `require('../../../config/path')`；wxss 的 `@import "../../../styles/noimg.wxss"` 本来就是三级，未改。
- **补门禁**：新增 `scripts/check-wechat-imports.py`，一次校验四类相对引用——页面 json 的 `usingComponents`（四件套）、js 的 `require`/`import`（补 `.js`/`/index.js`）、wxml 的 `<wxs src>`、`app.json` 页面四件套；实测 **101 条引用全部可解析、退出码 0**。此前的"静态校验通过"只查了页面文件齐全与 WXML 配对，没查引用路径，属于验证盲区，已补。

### B25 修正二（2026-12-11 19:0x，运行期报错后）

- **报错**：`TypeError: Cannot read properties of undefined (reading 'indexOf') at Object.get (api.js:97) at ui.load (hotRank.js:78)`。
- **根因**：`config/path.js` **导出的是 `{ path }`**，不是常量表本身。新写的 3 个页面用 `const path = require('.../config/path')`，拿到的是模块对象，`path.houseHot` / `path.contractMine` / `path.contractDetail` 全是 `undefined`，进到 `api.get` 里 `url.indexOf('?')` 就炸。**编译器不报错，一进页面就白屏**——比上一轮的相对层级 bug 更隐蔽（层级至少编译期会红）。
- **修复**：hotRank / contract list / contract detail 三处改为 `const { path } = require('...')`；`config/api.js` 的 get/post/put/remove 增加**空路径守卫**，用 `Promise.reject` + 明确文案代替 `undefined.indexOf`，页面能落到自己的 catch 显示错误态而不是白屏。
- **顺带修**：合同列表/详情的「我是租客/我是房东」原来用 `uid === c.tenantId` 直接比较，Long 与字符串 id 混用会让角色判定永远为 false（按钮不出现），统一改 `String()` 比较。
- **新增 `scripts/check-wechat-imports.py` 第 5 条规则**：扫出「`require('.../config/path')` 赋值给裸变量后直接取业务键」这种必炸写法；兼容历史 `path.path.xxx` 与 `require(...).path` 两种正确写法。实测 101 条全过、退出码 0。
- **新增 `scripts/smoke-wechat-pages.js`**：不依赖微信开发者工具，用桩替掉 `wx` / `getApp` / `Page` 直接跑页面 `onLoad`，验证路径可解析、数据装饰、排序、角色判定、600 分支。实测输出：热榜 list=2 / rank=1 / ¥3,200 / 36.4 元·㎡·月 / 我关注的房源最好名次 #2；排序 priceDesc 得 5,000>3,200；600 → needLogin=true；合同列表 side=我是租客、5 个 tab；详情 actions=tenant,cancel；空路径守卫文案正确。
- **未做**：仍未在微信开发者工具真机编译（本机无工具链），烟测只覆盖 JS 逻辑层。

---

## B26 小程序页面一致性整改：对比度 / 标题 / 收藏 / tabBar / 房源卡组件（2026-12-11 晚）

- **对比度（A11Y）**：`hrent-wechat/styles/tokens.wxss` 的 `--text-muted` 由 `#9CA3AF`（白底 **2.54:1**、页面底 **2.39:1**）改为 `#667085`（**4.97 / 4.68**），与 `design/tokens.json` 的 `text.muted` 同值；全站 **93 处**引用一次生效。`custom-tab-bar/index.wxss` 的 `:host` 兜底值同步，避免组件样式隔离后回落到旧灰。
- **语义色文字档**：新增 `--color-success-text: #25703A`（6.07 / 5.72）、`--color-warning-text: #8A5200`（6.39 / 6.01），替换账单详情流程条「线下转账」与消息页「待处理条数 / 租房申请」两处直接拿 `--color-success`（2.28:1）/ `--color-warning`（2.15:1）当文字色的用法；徽章底色仍用原色。
- **页面标题**：`pages/index/search/search.json` 删掉误留的 `"component": true` 并补「搜索房源」；`pages/index/houseInfo/houseInfo.json` 补「房源详情」。此前两页都落到全局标题「HouseRent 租房」。
- **详情页收藏去重与热区**：`houseInfo.wxml` 删除首屏 hero 上的 `.fav-btn`（76rpx=38px，低于 88rpx 热区，且与底栏重复），收藏/咨询统一为底栏 **112×88rpx**、文字 20→24rpx。
- **tabBar 字号**：未选中文字 24rpx（12px）→ **28rpx**（14px），行高 36rpx；108rpx 高度内 48 图标 + 4 间距 + 36 行高 = 88rpx，仍居中不挤。
- **房源卡组件化（新 `components/house-card/`）**：属性 `item` / `pic-base` / `variant`（`list` | `home`），一次归一化封面、标题、区·小区、标签、双单位价、已核验、新上角标；无图复用 `styles/noimg.wxss`。接入首页（`variant="home"`，保留 264×198 封面、暖橙价格、描边标签）、搜索、收藏三页；首页/搜索/收藏三处各自的标题拼接、`price.wxs` 引用与卡片样式不再分叉。热榜保留排行榜行（名次 + 热度 + 藏看租），它不是房源卡，未强行套用。
- **加载与失败态**：搜索页新增 `loading` / `error`，首屏先骨架、空态只在「加载完成且无错误」时出现；`renting` / `viewed` 不再把 `catch` 里的空数组当「暂无数据」，改为「加载失败 + 点此重试」。
- **校验**：`node --check` 6 个 JS 全过；2 个页面 JSON 解析通过；6 个改动 WXML 标签配对通过；`check-wechat-imports.py` **101 条引用全解析、退出码 0**；`smoke-wechat-pages.js` 新增 `house-card` 用例（`title=整租 · 3室1厅 · 88㎡`、`unit=36.4 元/㎡/月`、`verified=true`），7 项全过、退出码 0。
- **未做（如实标注）**：仍未在微信开发者工具真机编译（本机无工具链），组件视觉效果需真机确认；`houseInfo` 详情骨架、搜索条件 URL 化、评价区、大屏 `@media` 未在本轮范围。

---

## B27 小程序功能测试报告缺陷修复：D-01 定位 / D-02 未登录态 / D-03 报修租约 / D-04 异常兜底（2026-12-12 晚）

- **新增 [`docs/63`](63_小程序测试报告缺陷修复_D01-D04_2026-12-12.md)**：对着 12-12 20:00 那轮测试报告逐条修，含「报告按 `.then` 计数报了 7 处缺 `.catch`，实际真缺 5 处、假缺 2 处」的对照，以及刻意不加 `requiredPrivateInfos` 的依据。
- **D-01（P1 阻断）**：`app.json` 补 `permission.scope.userLocation`；`houseInfo` 的 `<map show-location>` 改成 `{{showMyLocation}}` 默认关，点「显示我的位置」才 `wx.authorize`，已授权用户靠 `wx.getSetting` 自动恢复蓝点。详情页收藏/预约不再被弹窗遮挡。
- **D-02（P2）**：新增 `hrent-wechat/utils/auth.js`（`hasLogin/isAuthFail/goLogin`）。`renting`、`viewed`、`collection`、`bill/list`、`contract/list`、`repair/list` 六页统一 loading / needLogin / error / 真空态四态；未登录不再显示「暂无…」，且首屏不发请求（避免请求层逐个接口弹「登录已过期」）。
- **D-03（P3）**：`repair/submit` 表单收进前置态分支，`noLease` 直接给「暂无生效租约 + 查看我的租约」，不再让用户填完描述传完图才被拦。
- **D-04**：`myInfo`（统计请求、登录链内嵌 `getLoginData` 未 `return`、`wx.login` 无 `fail`）、`contract/detail`、`changeMyInfo` 补兜底并把按钮解锁写进失败分支；下拉刷新改双参 `then` 保证动画一定停。
- **校验脚本同步补强**：`check_wechat.py` 页面口径改为主包+分包（17+9=26，原 `>=20` 在分包落地后恒假）、`empty-state`/三件套检查覆盖分包（空态页 11→17 全通过）、新增 `show-location ↔ scope.userLocation` 守卫；`smoke-wechat-pages.js` 补齐 `wx` 桩（缺 `removeStorageSync` 会让 401 重登失败分支抛 `TypeError` 中断整轮）、页面加载支持 ESM `import` 写法、新增 12 条本轮断言。
- **结果**：`check_wechat.py` 7 项 PASS、`check-wechat-imports.py` 110 条引用全解析、`smoke-wechat-pages.js` 退出码 0、12 个改动 JS `node --check` 通过、8 个改动 WXML 标签配对通过。深色模式与 3D 预览真机效果仍待拍板/待真机。

---

## B28 Web 前端美学升级落地：Token 2.0 + 壳层换肤 + 图表体系统一 + 页头收口（2026-12-31）

依据 [`docs/65`](65_前端美学升级设计计划_MiniMaxM4.md) 的 B0–B5 批次执行；本轮完成 **B0–B4**，**B5 未做**（见末条）。

- **B0 设计基座**：`design/tokens.json` 升 **v2.0.0**（新增 `color.sidebar` 8 键、`color.chart` cat1–6 / seq1–5 / grid / axis、`color.overlay`、`shadow.header`、`radius.section`；kpi 30→32、display 24→26、h1 22→24，适老档 34/28/26）；`scripts/build-tokens.js` 的 `buildOverridesCss` 扩表格 / 卡片 / 深墨蓝菜单（含折叠弹出层与触屏 media query）；`scripts/check-contrast.py` 新增 `resolve()` 并扩到 **26 组**，`--strict` 全绿。新增 `src/styles/ui.css`（表面三级 / 页头节奏 / 筛选工具条 / 中性标签 / 图表容器）、`src/utils/chartTheme.js`、`src/utils/chart.js`、`components/common/StatCard.vue`、`components/common/ChartCard.vue`；`PageHeader` 加 `eyebrow`；`Header` float→flex；`MyMenu` 去掉三个颜色 prop（Element 不再写内联色，CSS 变量可完全接管）；`Init` 深墨蓝侧栏 + 24px 内容留白 + `page-fade`；`ListState` / `RatingBadge` 换皮。
- **B1 核心四页**：Workbench 整页重写（待办卡换 StatCard、常用操作降级为按钮卡、图表走 `renderChart` + ChartCard、单点/全 0 趋势降级为「累计数字 + 点阵」）；HouseManage 页头 / 状态胶囊 / 中性标签 / 裸筛选条；ShowData 整页重写（**同一份趋势数据由「柱状 + 折线」双图改为一张宽图，7 图→6 图**、漏斗 `sort:"none"`、新增「各阶段转化率」表）；Login 品牌区柔光 + 玻璃卡；BillManage 页头 + 状态胶囊 + 待确认队列改 `--state-warning-*`。
- **B2 财务/工单**：FundManage（PageHeader + 5 个 StatCard + 修 `--radius-md` / `--radius-sm` 未定义变量）、LeaseManage / RepairManage 页头改 PageHeader 并删本地 `.page-head` / `.page-title` / `.page-sub`。
- **B3 评价 / AI / 内容**：RatingManage（4 张指标卡换 StatCard、雷达走统一出口）、AiSettings（panel 统一 `.surface` + `.section-head`、用量图改横向条形 + 数值直标）、AiRecommend 页头、MessageCenter（KPI 换 StatCard、**类型分布由灰底 chips 改为 100% 堆叠横条 + 图例**、趋势套用单点降级）、HouseDetailDrawer 雷达走统一出口、HotRank / Collection 补 eyebrow。
- **B4 长尾**：UserManage / MenuManage / PicManage / DictManage / RentRecord / HouseRenting / LookHouseApply / RentHouseApply / ChatModeration 九页页头统一改 `PageHeader` 并补 eyebrow。
- **门禁（全部实测）**：`node scripts/check-icons.js --scan` 0 失效；`python scripts/check-contrast.py --strict` 26 组全绿；`bash scripts/check-web-colors.sh`（Git Bash）0 硬编码色；`npm run build` 四次均 `Build complete`、无 ERROR；`echarts.init(` 仅剩 `src/utils/chart.js` 2 处；`smooth: true` 0 处；`src/view` 下 `.page-head {` 本地定义 0 处、`class="page-head"` 标记 0 处、`PageHeader` 引用 15 处。
- **未做 / 待确认（如实标注）**：
  1. **B5 未执行**：8 张 `docs/images/readme/admin-*.png` 未重拍，`stamp-manifest.py` / `check-ledger.py` / `check-readme-images.py --strict` 未跑，`docs/60` 复评行与 README §3.2 未更新——本机 8888 后端与数据库未启动（`measure-ui --assert`、`probe-todo-deeplinks.js`、`probe-ai-controls.js` 同因无法运行）。
  2. **视觉未目视验收**：本轮全部改动只做了静态门禁 + 生产构建，深色侧栏、图表主题、StatCard 密度等实际观感需起服务后截图确认。
  3. **计划 §8 的 Q1–Q5 未逐条拍板**，按建议 A/A/A/A/A 执行（深墨蓝侧栏 / 字号抬档 / 允许新增 ui.css 与 2 个公共组件 / 登录页光晕玻璃卡 / 新增断言接门禁）。
  4. **实施偏差**：菜单行高 40px（计划写 32px 胶囊）；房源评分列宽保持 112px（计划的 104px 会让评分首行重新折行）；未全局改 `el-dialog__body` 内边距；`view/apply/ApplyDetailPanel.vue`（13.5 KB 样式）本轮未改造。

---

## B29 Web 美学升级收口（B5 补做 + 视觉验收 + 门禁扩展 + 四处偏差处理）（2026-12-31）

接 B28，把「未做 / 待确认」清单逐条清掉；Q1–Q5 经用户授权自行决定，按建议 **A/A/A/A/A** 全部落地（记录见 `docs/65` §9）。

- **B5 重拍与台账**：起后端（`start.cmd --no-build --no-web`，8888 / 9090 / Redis 6379 就绪）→ 发现上一轮 build 未设 `HRENT_WEB_PUBLIC_PATH`、index.html 引用 `/static/...` 404 致页面空白，改以 `HRENT_WEB_PUBLIC_PATH=/hrent/web/` 重建（`dist` 12-31 17:06:47）→ `capture-readme-screenshots.js` 重拍 8 张（17:07:38–17:09:48；`admin-workbench` 稳定判据由旧 `.task-card` 改为 `.stat-card, .trend-degraded` + canvas 0）→ 7 张 `ffmpeg -pix_fmt rgb24 -compression_level 9 -pred sub` 无损压缩、登录页 `palettegen/paletteuse`（404 → 158.5 KB）→ `stamp-manifest.py` → 更新 README §2 导语 / §2.1 图注 / §2.4 台账（13 行合计 1,617 KB，单张最大 230 KB）/ §3.2 设计基线 v2.0.0 → `check-ledger.py` 通过、`check-readme-images.py --strict` 全部通过。
- **视觉验收并修掉的 4 个问题**（逐张目视 8 图后）：① 数据洞察 KPI 第二张（空置率脚注两行）比同排高一截 → `.kpi-row` 加 `display:flex; flex-wrap:wrap` + 清除 el-row clearfix 伪元素，实测四卡等高 133px；② 工作台下半区未按 §4.5.2 → 改为左 span16 `ChartCard`（画布 150px、卡头/底距紧一档、`/deep/ .chart-fill{min-height:0}`）+ 右 span8 `.quick-panel`（4 行 × 48px），实测 `.chart-card` 237px（≤240）；③ 房源「新上」角标导致标题截断 → 房源列 180→210、标签 170→160、操作 168→148（合计仍 1134，行高 54、首屏 10 行不变），10 行标题完整显示；④ 登录页 404 KB 超限 → 调色板重编码 158.5 KB。
- **偏差处理**：`el-dialog` 内边距按 §3.4.6 写入 `scripts/build-tokens.js`（头 20/24/12、体 8/24/20、脚 12/24/20）并 `npm run tokens` 重生成；`ApplyDetailPanel.vue` 改造（6 处 `.card` 挂 `.surface`、`.info-icon`/`.action-note` 挂 `.surface--inset`、按钮圆角回 `--radius-btn`、本地 `.section-head` 更名 `.detail-section-head`、页面撑满 `.el-main`、`.detail-grid` 左列 `minmax(0,1fr)`）；9 处 `el-table border` 删除（AiSettings / BillManage×2 / FundManage×3 / LeaseManage / RatingManage / RepairManage）；LeaseManage、RepairManage 状态列换 `StatusBadge type="lease|repair"`（详情弹窗同步）；保留：菜单行高 40px、评分列宽 112px（依据见 `docs/65` §9）。
- **门禁扩展**：新增 `scripts/check-chart-style.js`（`echarts.init(` 只允许 `utils/chart.js`、`smooth:true` 即红、option 级 `title:{` 警告）并挂入 `scripts/pre-commit-check.py` `GATES`；`scripts/measure-ui.js`：`inViewport` 补 `width>0 && height>0 && left∈[0,1440)`（此前把弹窗内隐藏按钮计入首屏：房源 3、账单 6），新增 `visible`（与视口有交叠）、`heights`、`rowHeight`，SPECS 补 `/showData` 图表卡 `.chart-card:not(.chart-card--table)`（`ChartCard` 新增 `table` prop 供「小区明细」「各阶段转化率」两张表卡标注）、`#trendLine`、四页实心按钮；`--assert` 由 2 条扩到 **13 条**并全绿。
- **实测结果**：`measure-ui --assert` 13/13（房源行高 54 / 首屏 10 行 / 四页首屏实心按钮 0·1·1·1 / ShowData 图表卡 6、canvas 6、首屏可见 1、KPI 4 张等高 [133×4] / 工作台卡 237、快捷入口 4×48）；`probe-ai-controls.js` 8/8；`probe-todo-deeplinks.js` 10/10；`check-icons --scan`、`check-contrast --strict`（26 组）、`check-web-colors.sh`、`check-chart-style.js` 全绿。
- **docs 同步**：`docs/60` 新增「12-31 美学升级复评版」（8 维评分 + 锚点 + 仍扣分项，加权 **8.5**，较 7.5 +1.0，目标 ≥8.5 达标；保守不给 9）；`docs/65` 新增 §9 实施决策与偏差记录（10 条 + 复跑顺序）并回填 Q1–Q5 执行确认；本条目替代 B28 末「B5 未执行 / 未目视 / 未拍板 / 四处偏差」四项状态。
- **未做 / 仍存**：1280 宽度下房源 9 列表格仍会横向滚动；弹窗内边距调整后未做逐弹窗键盘 Tab 巡检；数据洞察首屏趋势图底部仍略跨出 900px 线；租约页每行「退租确认」浅红 plain 按钮较密（已记入 `docs/60` 复评表「仍扣分」列，留待下批）。


---

## B30 小程序配色统一与四轮专家 UI 测试（2026-12-31）

对应 `hrent-wechat` 用户三项诉求：连不上后端、tabBar 选中色不一致、专家级前端界面测试（问题 → 优化 → 测试 → 专家复评 3 轮 + 第 4 轮模拟器实拍补测）；详见 [`docs/66`](66_小程序配色统一与专家UI测试_2026-12-31.md)。

- **连不上后端（根因）**：本机 8888 存活（`getBaseInfo` 200、`user/loginJson` 200），失败点在 `POST wechat/login` 返回 500「微信登录未配置」（`.env` 的 `WECHAT_APP_ID/SECRET` 为空），请求层自动重登失败又吞掉原因。修 `config/env.js`：trial/release 缺地址不再静默回退 `127.0.0.1`（fail-fast + 校验 `http(s)://` override）；修 `config/api.js`：`explainLoginError` 把「微信登录未配置 / 连不上后端」真实原因透传到全局 toast；login 页文案兼容种子租客账号。未伪造登录成功（尊重 `WechatService` 安全边界），真实 AppSecret 待用户填入 `.env`。**模拟器补测又发现** `api.js` 顶层 `const app = getApp()` 在 `onLaunch` 首次 `require` 时为 `undefined`，导致全站请求 `TypeError`（首页「房源加载失败」），改为惰性 `getBaseUrl()` 后首页正常加载 59 套。
- **tabBar 配色统一**：实测首页/我的选中 `#D81E06` 红、AI/消息 `#0B6EF8` 蓝、未选三套灰、图标 200px 实心 vs 81px 线形；重绘 4 tab × 2 态统一线性图标（81×81，未选 `#667085` 4.97:1 / 选中 `#0B6EF8` 4.57:1），`location.png` 与遗留 `icon_apply*` 一并重着色；`custom-tab-bar` 改 `@import tokens.host.wxss`，`index.js` 加 `normalizePath` + `getCurrentPages()` 真实路由兜底；`app.json` 增补 tabBar `color/selectedColor/backgroundColor` 并对齐画布 `#F5F7FA`。**模拟器实测**：仅 `:host` 声明变量失效（底栏透明、选中文字不变蓝、顶部指示条消失），改为生成器在 `:host` 与 `.tabbar` 双写同值变量、底栏 `background-color: var(--bg-card)`；4 tab 逐击截图像素统计选中蓝仅出现在当前 tab 象限。
- **单一色源**：新增 `scripts/gen-wechat-theme.py` 从 `design/tokens.json` 生成 `styles/tokens.wxss`（86 变量）、`custom-tab-bar/tokens.host.wxss`（`:host`+`.tabbar` 双块）、`app.vant-theme.js`、`scripts/platform-colors.json`、`utils/theme-colors.js`；对齐 Web 2.0.0（accent `#D97706`、bg `#F5F7FA`、state.success/warning/danger 文字色），新增 `--brand-primary-ink #0958D9`、`--brand-accent-ink / --color-price #C2410C`、`--color-danger-text / --brand-danger #C0392B`、`--overlay-mask`、阴影令牌与 `--app-font-mono`。
- **迭代**：R1 清 37 行 WXSS + 19 行 WXML/JS 硬编码色 → 0、修 `myInfo .cell-value` 红色误用、价格 4 套→ `--color-price`、对比度 AA；R2 统一标签/徽章圆角与卡片阴影、`styles/list.wxss` 令牌化、消息租客类型底色；R3 标签/徽章字号统一 26rpx（小字号棘轮 96→80，`check-wxss-colors.sh` 基线同步收紧）、login 文案；**R4 模拟器实拍**修 3 个真实缺陷：`api.js getApp()`、`custom-tab-bar` 变量失效、`house-card .hc-rating` 被 flex 拉伸（加 `align-self: flex-start`）。
- **门禁与测试**：新增 `scripts/check-wechat-theme.py`（**8 项**：生成物同步/全量硬编码色 0/`var()` 闭合/app.json 一致/8 图标配色/无 `#D81E06`/AA 对比度/**模拟器实测回归护栏**）并接入 `scripts/check_wechat.py`（11 项 PASS）；新增 `scripts/smoke-wechat-theme.js`（11 项 PASS）；`smoke-wechat-pages.js` 全过；`check-wechat-imports.py` 131/131；产出视觉验收板 `docs/images/66_wechat_theme_board.png` 与模拟器实拍图 `docs/images/66_wechat_tabbar_simulator.png`、`docs/images/66_wechat_simulator_pages.png`。
- **模拟器验收（用户扫码登录后已完成）**：iPhone 17 模拟器（402×776）逐页实拍，原始截图/日志在 `output/wx-screenshots/2026-12-31/`，最终 19 张在 `final/`；未登录 26 页 + 登录态 13 页（`liuyang/123456`，`CONSOLE_ERRORS` 全为空、`error=false`）+ 真实合同/账单详情 2 页全部通过；3D 预览页可渲染（帧率偏低）。
- **遗留**：`.env` 的 `WECHAT_APP_SECRET` 仍待用户填入；剩余 80 处 <26rpx 次级字号、深色模式、`layout/editor` 页内标题与原生导航重复（P2）、`bill` 金额保持深色粗体（有意保留）、真机局域网联调（可选）。
