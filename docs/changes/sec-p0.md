# sec-p0 · A 线（安全与一致性）变更记录

基线：`63c5cf6` · 分支：`feat/sec-p0` · 工作区：`hrent-sec`
契约：`rejectReason`（1–100 字必填）/ `aiGenerated: true` / AI 指标四件套

---

## M1 SEC-01 消息删除越权

**问题**
- `MessageDao.xml` delete 使用 `where 1=1 + <if id>`：空 id 软删全表 `sys_message`。
- `MessageController.delete` 无 id 校验、无归属校验，任意登录用户可删他人消息。
- `MenuDao.xml` / `DictDao.xml` 同款 `where 1=1` 删除。
- `findPersonalMessagePage` 无 LIMIT，个人消息全量回传。

**改法**
- 三处 delete：`where 1=1` → `where 1=0`（空参必须 0 行）。
- `MessageController.delete`：id 非空校验；仅收件人本人或管理员可删；错误返回沿用 `ResponseResult(ResponseCodeCanstants.FAILED, msg)`。
- `findPersonalMessagePage` 补 `limit #{page.start}, #{page.pageSize}`（PERF-02 中归本文件的一处）。

**文件**
- `hrent-api/src/main/resources/mapper/common/MessageDao.xml`
- `hrent-api/src/main/resources/mapper/common/MenuDao.xml`
- `hrent-api/src/main/resources/mapper/common/DictDao.xml`
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/MessageController.java`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `grep -A6 '<delete id="delete">'` 三文件 | ✅ 均为 `1=0` |
| 全仓 mapper grep `1=1` | ✅ 剩余命中均在 SELECT WHERE 或注释，无 delete 全表退化 |
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| 空 id 调 `/message/delete`（待联调） | 未验证：SQL 层 `1=0` 保证 0 行，Controller 另有 id 非空拦截 |
| 租客 A 删租客 B 消息（待联调） | 未验证：Controller 归属校验已落地 |

**风险**
- `UserDao.xml` / `HouseRentingDao.xml` / `HouseResourceDao.xml` / `TagDao.xml` 的 delete 已在前轮按 P0-09 修过（`1=0` 守卫），不在本线白名单，未改动。
- `CollectionDao.xml` 仍为物理 delete，属 M2 范围。

---

## M2 SEC-02 收藏越权

**问题**
- `CollectionController` get/findAll/save/delete 均无归属校验，A 可读/改/删 B 的收藏。
- `CollectionDao.xml` delete 为物理 `delete from`，V21 逻辑删除字段被旁路。
- `CollectionService.save` 遇 V21 `uk_collection_active` 冲突直接 500。

**改法**
- get：id 校验 + 仅本人或管理员可见。
- findAll：非管理员强制 `userId=当前登录人`（与 findPage 口径一致）。
- save：强制 `userId=当前人`；带 id 更新时校验旧记录归属；插入前按 (userId,houseId) 查重短路 + 捕获 `DuplicateKeyException` 幂等返回「已收藏」。
- delete：id 校验 + 归属校验；SQL 改逻辑删除 `update ... set del_flag=1`，并按 DAO 签名追加 `user_id` 兜底条件。
- 错误返回沿用 `ResponseResult(FAILED, msg)`。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/CollectionController.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/CollectionService.java`
- `hrent-api/src/main/resources/mapper/hrent/CollectionDao.xml`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| XML delete 改为 update+del_flag=1 | ✅ grep 确认 |
| A 读/改/删 B 收藏（待联调） | 未验证：Controller 归属校验 + SQL user_id 兜底已落地 |
| 重复收藏不 500（待联调） | 未验证：先查后插 + DuplicateKeyException 捕获已落地 |

**风险**
- `getByEntity` 在 CollectionDao.xml 无对应 statement，查重改用 `findList`（del_flag=0 语义与 V21 活跃收藏一致）。
- 超管可代管任意 userId；非超管 userId 一律覆盖为当前人。

---

## M3 SEC-03 租金记录越权

**问题**
- `RentController.save/delete` 无归属校验，A 可改/删 B 的 rent 记录。
- `RentDao.xml` update/delete 仅按 id 定位，无归属兜底。

**改法**
- Controller：更新/删除前用 `findList(id + currentUser)` 做归属校验（mapper 已按角色过滤，空集=无权）；新建要求登录。
- `RentDao.xml` update/delete 追加归属兜底：租客 `tenant_id=#{currentUser.id}`，房东 join `hrent_house_renting`→`hrent_house_resource.create_by`；管理员（role=2）不加限制；currentUser 为空时不阻断内部调用。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/RentController.java`
- `hrent-api/src/main/resources/mapper/hrent/RentDao.xml`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| A 改/删 B 的 rent（待联调） | 未验证：Controller 归属校验 + SQL 兜底已落地 |

**风险**
- `RentService` 不在白名单，归属校验放在 Controller + DAO 兜底，未改 Service。

---

## M4 SEC-04 看房申请 save 直通

**问题**
- `ApplyViewService.save` 直通 `super.save`，A 可把 B 的看房申请改成任意状态。
- 审计文档写 canAccess 在 Service 127-141 行，实际在 `ApplyViewController`（行号漂移，按实际代码修）。

**改法**
- `ApplyViewService.save`：新建强制 `applyUserId=当前人`、`state=0`、`isHandle=0`；更新先 `canAccess`（本人/房源房东/管理员，与 Controller 同名方法同语义，Service 内私有副本）。
- 字段剥离：申请人本人更新时剥离 `state/isHandle`（禁自助审批）；房东/管理员可改 `state`（审批/拒绝路径，M9 rejectReason 也走这里）；`applyUserId/houseId` 一律剥离。
- Controller.save 捕获 `IllegalArgumentException` 返回 `400`（与 ApplyRentController 口径一致）。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/ApplyViewService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/ApplyViewController.java`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| A 把 B 的申请改成任意状态（待联调） | 未验证：canAccess + state 剥离已落地 |

**风险**
- M4 原文要求「更新时剥离 state」与 M9「ApplyView 走 save 拒绝路径（state=2）」冲突；按「申请人剥离 state、房东/管理员可改 state」化解，M9 在此基础上接 rejectReason。

---

## M5 SEC-05 租客横向泄漏

**问题**
- `ApplyRentDao.xml` / `ApplyViewDao.xml` 的 `findPersonalViewApplyPage` 只按 `isHandle`/`state` 过滤，无归属条件：租客 A 可拉全站申请。
- 无 LIMIT，全量回传。

**改法**
- 租客（role=0）：`and apply_user_id = #{currentUser.id}`。
- 房东（role=1）：`and house_id in (select id from hrent_house_resource where del_flag=0 and create_by=#{currentUser.id})`（列名核对为 `create_by`）。
- 管理员（role=2）不加归属限制。
- 末尾补 `limit #{page.start}, #{page.pageSize}`。
- Controller 已 `setCurrentUser`，Service 未覆盖，确认链路完整。

**文件**
- `hrent-api/src/main/resources/mapper/hrent/ApplyRentDao.xml`
- `hrent-api/src/main/resources/mapper/hrent/ApplyViewDao.xml`

**验证**
| 命令/用例 | 结果 |
|---|---|
| XML 解析 | ✅ 两文件 well-formed |
| 归属条件 + limit grep | ✅ 已落地 |
| 租客 A 调 findPersonal* 只返回自己（待联调） | 未验证 |

**风险**
- 状态过滤仍依赖 `currentUser.role`；currentUser 为空时状态分支在 MyBatis OGNL 可能报错（存量行为，归属条件已 null-safe）。

---

## M6 SEC-06 微信新用户明文密码

**问题**
- `WechatService.buildNewWechatUser`：MD5 失败 fallback 明文 openId 作 password。
- 存量微信账号 password 可能是明文 openId 或 MD5(openId)。

**改法**
- 新用户：`BCrypt(UUID.randomUUID())` + `pwd_algo=bcrypt`；BCrypt 失败直接抛异常让登录失败（无明文 fallback）。
- 存量升级：登录成功路径检测 `login_name like 'wx_%'` 且 password 非 BCrypt（明文 openId / MD5(openId) / 其他旧值）→ 立即 `BCrypt(随机值)` 覆盖。
- 不执行批量改密；只读 SQL 清单见下，供 DBA 评估。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/wechat/service/WechatService.java`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| 明文 fallback grep | ✅ `user.setPassword(openId)` 已删除 |
| 新用户 password 为 BCrypt（待联调） | 未验证 |

**只读 SQL 清单（供 DBA 评估，不执行）**
```sql
-- 1) 盘点：微信账号中 password 疑似明文 openId / MD5 / 非 BCrypt
SELECT id, login_name, LEFT(password, 12) AS pwd_prefix, pwd_algo
FROM sys_user
WHERE del_flag = 0
  AND login_name LIKE 'wx_%'
  AND (password IS NULL
       OR password = open_id
       OR UPPER(password) = UPPER(MD5(open_id))
       OR pwd_algo IS NULL
       OR pwd_algo <> 'bcrypt');

-- 2) 批量升级模板（需 DBA 在评估后显式执行；不可逆，先备份）
-- UPDATE sys_user
-- SET password = '<bcrypt-of-random-uuid>', pwd_algo = 'bcrypt'
-- WHERE id = ? AND login_name LIKE 'wx_%';
```

**风险**
- 微信账号 password 不参与密码登录，随机值升级不影响微信 code 登录。
- 非 `wx_` 前缀账号不动，避免误伤普通用户 MD5 存量。

---

## M7 SEC-07 JWT 占位符

**问题**
- `token.require-secret` 默认 `false`：不设 TOKEN_SECRET 时用内置开发密钥启动，占位符可上生产。

**改法**
- `application.yml` token 段：`require-secret` 默认改为 `true`（`TOKEN_REQUIRE_SECRET=true`）。
- `TokenSettings` 的 `@Value` 默认值同步改为 `true`（防止 yml 被覆盖后回退到不安全默认）。
- 启动失败错误已含变量名：`TOKEN_SECRET` / `TOKEN_REQUIRE_SECRET`；dev 显式 `TOKEN_REQUIRE_SECRET=false` 放行。
- 空串、`<SET_VIA_ENV_JWT_SECRET>` 占位符、未解析 `${` 均判非法。

**文件**
- `hrent-api/src/main/resources/application.yml`（仅 token 段）
- `hrent-api/src/main/java/com/wt/hrentSystem/common/config/TokenSettings.java`（默认值一字）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| 配置默认值 grep | ✅ require-secret 默认 true |
| 不设 TOKEN_SECRET 启动失败（待联调） | 未验证：TokenSettings 非法+requireSecret 抛 IllegalStateException |
| 错误信息含变量名 | ✅ 源码确认含 TOKEN_SECRET / TOKEN_REQUIRE_SECRET |

**风险**
- 本地不设 TOKEN_SECRET 且不显式关闭时，开发环境也会启动失败（预期内，属默认安全）。
- handoff：`.env.example` 需补 `TOKEN_SECRET=change-me`、`TOKEN_REQUIRE_SECRET=true`（该文件归 B 线）。

---

## M8 CONC-01 一房两租

**问题**
- `ApplyRentService.createRenting`：先插在租记录再按人数置 `state=2`，无锁无版本，并发下可一房两租。
- `HouseResourceDao.xml` 归 B 线，不能改 → 需独立乐观锁 mapper。

**改法**
- **V22**：`hrent_house_resource` 加 `version INT NOT NULL DEFAULT 0`。
- **新增** `mapper/security/HouseRentLockDao.xml` + `HouseRentLockDao` + `HouseRentLockDto`：
  - `selectLockState(id)`：读 state+version（不扩 HouseResource 实体）。
  - `tryMarkRented(id, version, operatorId)`：`update ... set state=2, version=version+1 where id=? and version=? and state=1`，affected!=1 即失败。
- **RedisService** 增 `setIfAbsent(key, value, ttl)`（SETNX+TTL，失败降级返回 false）。
- **ApplyRentService**：
  - `approve` / `changeDepositState`：`Redis setIfAbsent("lock:house:{houseId}:rent", 5s)` 包住事务；finally 释放。
  - Redis 不可用（熔断窗口）→ 跳过锁，纯 DB 乐观锁兜底。
  - `createRenting`：最后名额（`num+1 >= peopleNum`）**先 CAS 再插单**；CAS 失败抛 `IllegalStateException` → Controller 映射 409，`@Transactional` 回滚整单（含在租记录）。
  - 租满（`num >= peopleNum`）直接 409，不再写 state。

**文件**
- `hrent-api/src/main/resources/db/migration/V22__house_resource_version.sql`（新增）
- `hrent-api/src/main/resources/mapper/security/HouseRentLockDao.xml`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/dao/HouseRentLockDao.java`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/entity/HouseRentLockDto.java`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/common/service/RedisService.java`（+setIfAbsent）
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/ApplyRentService.java`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| mapper XML well-formed | ✅ |
| 50 线程并发抢最后名额（待联调） | 未验证：CAS 语义 `state=1 and version=?` 保证仅 1 成功 |
| Redis 断开不超卖（待联调） | 未验证：降级纯 DB，CAS 仍在 |

**风险**
- Redis 锁在 finally 释放，可能早于事务提交（提示词要求 finally）；真实兜底靠 DB CAS，极端窗口下锁失效不影响正确性。
- 多人合租（peopleNum>1）中间名额的并发插单依赖 Redis 锁串行；Redis 断开时中间名额理论上可短暂超卖，最后名额（CAS）仍受保护。
- `HouseResourceService.update` 不再用于置已租，改走 HouseRentLockDao，避免改 B 线文件。

---

## M9 UI-08 拒绝原因（后端）

**问题**
- 拒绝申请无原因字段，租客不知道被拒理由；跨线契约要求 `rejectReason`。

**改法**
- **V23**：`hrent_apply_view`、`hrent_apply_rent` 各加 `reject_reason VARCHAR(200) NULL`。
- 实体 `ApplyRent.rejectReason` / `ApplyView.rejectReason`（Lombok @Data 自动 getter/setter），resultMap + cols + insert + update 全链路映射，查询接口原样返回。
- `ApplyRentController {id}/reject` 接收 `rejectReason` → `ApplyRentService.reject(id, current, rejectReason)`：必填、trim 后 1-100 字，落库。
- ApplyView 拒绝走 save（state=2）路径：房东/管理员设置 state=2 时 `rejectReason` 必填 1-100 字（M4 已允许房东改 state）。
- 历史数据 `reject_reason=NULL` 不报错。

**跨线契约（三线必须一致）**
- 字段名：`rejectReason`（JSON）/ `reject_reason`（DB）
- 类型：字符串，1–100 字，拒绝时必填
- 查询接口原样返回

**文件**
- `hrent-api/src/main/resources/db/migration/V23__apply_reject_reason.sql`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/entity/ApplyRent.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/entity/ApplyView.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/dao/ApplyRentDao.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/ApplyRentService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/service/ApplyViewService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/ApplyRentController.java`
- `hrent-api/src/main/resources/mapper/hrent/ApplyRentDao.xml`
- `hrent-api/src/main/resources/mapper/hrent/ApplyViewDao.xml`

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| mapper XML well-formed | ✅ |
| 不传原因拒绝返回业务错误（待联调） | 未验证：Service 层已拦截 |
| 租客查询能看到原因（待联调） | 未验证：cols 已含 reject_reason |

**风险**
- ApplyView 的 state 映射此前依赖自动映射，本次显式补上 `state` resultMap 条目。

---

## M10 CMP-03/01/04 AI 护栏 + 标识 + 指标

**问题**
- AI 输出无敏感词过滤，可输出违规内容。
- 前端无法区分 AI 生成内容（合规需角标）。
- 无 AI 调用/降级/token/429 指标，B 线无法做 Prometheus 告警。

**改法**
- **AiGuardrail**（`ai/llm`，新增）：本地敏感词 DFA（Trie），命中整段替换 `TEMPLATE_TEXT` + `degraded=true` + 审计日志；`registerWords` 预留外挂词库接口；不引外部云依赖。
- **统一出口**：`AiService.recommend/reason` 与 `AiScenarioService.listingCopy/collectionScript/repairTriage`（含规则 fallback）返回前过护栏。
- **aiGenerated=true**：上述所有响应新增（跨线契约，C 线角标）；命中时另置 `degraded=true`。
- **AiMetrics**（新增）：Micrometer 四指标 —
  - `hrent_ai_calls_total`（每次调用）
  - `hrent_ai_degraded_total`（护栏替换/规则降级）
  - `hrent_ai_tokens_total{scope="day"}`
  - `hrent_ai_http_errors_total{status="429"}`（从上游错误串解析 HTTP 状态码）
  - Meter 名不带 `_total`，由 Prometheus registry 补齐，避免 double 后缀。
- 指标埋点挂在 `AiGateway.record`（统一调用账本入口）。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/ai/llm/AiGuardrail.java`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/ai/llm/AiMetrics.java`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/ai/llm/AiGateway.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/AiService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/api/v2/AiScenarioService.java`
- `hrent-api/src/test/java/com/wt/hrentSystem/security/AiGuardrailTest.java`（新增）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| `./mvnw -q test -Dtest=AiGuardrailTest` | ✅ 5 个用例全过（命中替换/列表过滤/指标名） |
| 命中敏感词返回模板 + degraded 计数 | ✅ 单测覆盖 |
| 正常输出不受影响 | ✅ 单测覆盖 |
| `/actuator/prometheus` 可见指标（待联调） | 未验证：AiMetrics 已注册，需启动后抓取确认 |

**风险**
- 敏感词库为演示级最小集，生产需扩充；`registerWords` 可外挂。
- `hrent_ai_degraded` 在多个字段命中时会计多次（按字段计）；告警侧可按 rate 聚合。
- SSE 首帧 `templateReasonItems` 未包 guardOut（List 返回）；增强后走 `reason`/`reasonOutcome` 已覆盖。
