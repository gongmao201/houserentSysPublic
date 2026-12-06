# sec-p2-pay · A 线（安全长尾与支付演示）改造记录

基线：`round1-done`（545a4fa）· 分支：`feat/sec-p2-pay` · worktree：`hrent-sec2`
环境口径：schema `house_rent_sec2` / Redis DB 4 / 端口 18085 · Flyway 仅 V40–V49

---

## M1 SEC-08 XFF 伪造绕过 IP 限流

**问题**
- `UserController.clientIp`（P1-08 注释处）与 `LegacyAuthInterceptor.clientIp` 都直接取
  `X-Forwarded-For` 第一段，无来源校验：任意直连客户端伪造 XFF 即可换 IP 桶，绕过登录限流
  （同 IP 5 次/分钟），且审计日志 IP 失真。两处实现是复制粘贴，口径一致但都不安全。

**改法**
- 新增 `common/security/ClientIpResolver`（共享组件，两处复用同一套逻辑）：
  - 新配置 `hrent.trusted-proxies`（逗号分隔 CIDR，默认空，env `HRENT_TRUSTED_PROXIES`）。
  - 仅当 `request.getRemoteAddr()` 命中可信代理 CIDR 时才解析 XFF 第一段；
    直连或来源不可信一律返回 remoteAddr——伪造 XFF 不改变 LoginThrottle 的 IP 桶。
  - XFF 第一段先做 IP 字面量校验（严格字符集 + 四段十进制/IPv6，杜绝 DNS 查询），
    非法（999.1.1.1、主机名、带端口、注入）回退 remoteAddr。
  - 不读 X-Real-IP 等未约定头。
- `UserController.clientIp` / `LegacyAuthInterceptor.clientIp` 均改为委托 `clientIpResolver.resolve(request)`。
- `application.yml` 仅在 `hrent:` 段新增 `trusted-proxies` 一行。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/common/security/ClientIpResolver.java`（新增）
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/UserController.java`（clientIp 委托）
- `hrent-api/src/main/java/com/wt/hrentSystem/common/security/LegacyAuthInterceptor.java`（同上）
- `hrent-api/src/main/resources/application.yml`（hrent.trusted-proxies 一行）
- `hrent-api/src/test/java/com/wt/hrentSystem/security/ClientIpResolverTest.java`（新增，7 用例）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| `./mvnw test -Dtest=ClientIpResolverTest` | ✅ 7/7（直连伪造忽略/空配置忽略/CIDR 生效/非法回退/缺省回退/IPv6/字面量校验） |
| 直连伪造 X-Forwarded-For 不改变 LoginThrottle 桶 | ✅ 单测覆盖逻辑；行为等价 remoteAddr |
| 来自可信代理的 XFF 生效 | ✅ 单测覆盖（10.0.0.0/8 命中取 XFF 首段） |
| 现有 10 次/15 分钟账号锁定不受影响 | ✅ LoginThrottle 未改，仅换 IP 口径 |
| 真实 HTTP 10 次锁定联调 | 未验证（需起服务，验收清单见 handoff） |

**风险**
- 生产走 nginx/NATAPP 时必须把代理地址配进 `HRENT_TRUSTED_PROXIES`，否则 XFF 不生效（默认安全方向）。
- IPv4-mapped IPv6（::ffff:x.x.x.x）与 IPv4 CIDR 长度不同不互相命中；代理环境建议直接配 IPv4 CIDR。

---

## M2 SEC-12 改密后旧 token 仍有效

**问题**
- `UserController.changePassword` 更新密码后不吊销任何 token：改密前签发的旧 token（含泄漏的）继续可用 7 天。
- `TokenUtils.sign` 已带 `iat`（提示词假设「未 setIssuedAt」已过时，以代码为准）；老 token 无 iat。
- 吊销名单只有单 token 粒度（logout 用），无用户级吊销。

**改法**
- `TokenUtils.issuedAtSeconds(token)`（新增）：取 `iat`；无 iat 的老 token 按 `exp - expireDays` 估算（sign 的 exp=iat+expireMillis 可精确还原）；无法解析返回 -1。
- `TokenBlacklistService`：
  - `revokeAllOfUser(userId)`：写 `hrent:jwt:revoke-user:<userId>` → revokeAt（epoch 秒），TTL = expire-days + legacy-grace + 2 天（覆盖一切存量 token 残余寿命）。
  - `isRevokedOfUser(token)`：`iat <= revokeAt` 即拒；无法判定签发时间安全方向拒绝。
  - `isRevoked(token)` 融合单 token 黑名单 + 用户级吊销 —— LegacyAuthInterceptor / V2Context / UserUtils 三个鉴权入口共用同一结果（V2Context/UserUtils 不在白名单，未改动即被覆盖）。
- `changePassword` 成功后调用 `revokeAllOfUser`；当前 token 一并失效，返回话术改「密码已更新，请重新登录」；Redis 不可用时 WARN 不静默。
- TokenUtils 保持静态无 Redis（按约束）；比对逻辑全在 TokenBlacklistService。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/common/util/TokenUtils.java`（+issuedAtSeconds）
- `hrent-api/src/main/java/com/wt/hrentSystem/common/service/TokenBlacklistService.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/UserController.java`（changePassword 接入）
- `hrent-api/src/test/java/com/wt/hrentSystem/security/TokenUserRevocationTest.java`（新增，6 用例）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| `./mvnw test -Dtest=TokenUserRevocationTest` | ✅ 6/6（旧 token 吊销/不影响 B/新 token 可用/无 iat 估算/单 token 黑名单/TTL 口径） |
| 改密前旧 token → 401/600（待联调） | 未验证：isRevoked 融合路径已覆盖三入口 |
| A 改密不影响 B | ✅ 单测覆盖 |

**风险**
- 用户级吊销键依赖 Redis；Redis 不可用时降级为不拦截（与既有黑名单口径一致），WARN 已记。
- JWT 同秒签发无 jti 会生成同串 token（单测已规避）；生产上无 jti 仅影响「同秒双登录」场景的黑名单粒度，用户级吊销不受影响。
- 老 token 无 iat 估算依赖 expire-days 未被中途改小；若运维改小 expire-days，估算会偏早 → 更安全方向（多拒不漏放）。

---

## M3 SEC-13 站内信任意收件人 + 无频控

**问题**
- `MessageController.save` 直通 `messageService.save`：任何登录用户可给任意收件人发信，
  可传 `receiverType=1` 冒充「系统通知」，无任何频控（垃圾消息/钓鱼/轰炸）。
- 更新路径无归属校验，可篡改他人消息内容（顺带堵上）。

**改法**（全部收敛在白名单内 MessageController，未新增主源码文件、未改 MessageDao/RedisService）
- **收件人收紧**：非管理员强制 `receiverType=0`（禁冒充系统通知）；收件人必填、不能发给自己；
  仅当双方存在业务关联才放行——`hrent_house_renting`（租客↔房源房东）或
  `hrent_apply_rent` / `hrent_apply_view`（申请人↔房源房东），双向判定。
  无关联返回 `403`。关联查询异常按无关联处理（安全方向）。
- **管理员**：可发系统通知（receiverType=1）与任意收件人，`log.info` 审计留痕（sender/receiverType/receiverId/title）。
- **频控**：单发送人 20 条/分钟。Redis `INCR` + 首次 `EXPIRE 60s`；
  Redis 不可用时降级进程内本地窗口计数并 `WARN`；超限返回业务错误「发送过于频繁」。
- **更新归属**：带 id 的 save 仅允许本人（createBy）或管理员修改。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/MessageController.java`
- `hrent-api/src/test/java/com/wt/hrentSystem/security/MessageSendGuardTest.java`（新增，6 用例）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw test -Dtest=MessageSendGuardTest` | ✅ 6/6（无关联 403/关联放行/非管理员强制 receiverType=0/第 21 条拒/管理员任意/禁自发） |
| A 给无业务关系 C 发消息（待联调） | 未验证：hasBusinessRelation 三表判定已落地 |
| 管理员系统通知不受影响 | ✅ 单测覆盖 |

**风险**
- 业务关联用「申请人↔房源 create_by（房东）」口径；若运营把 house.create_by 用作运营账号而非房东，会误判——与 findPersonal* 的 role 过滤口径一致。
- 频控按发送人计数；Redis 降级窗口为进程内，多实例部署时各实例独立计数（提示词允许本地降级）。
- MessageDao 的 receiver_type 为 INTEGER 而实体是 String，沿用存量写法未改。

---

## M4 模拟支付验收（不重写支付）

**问题**
- 支付编排（订单→渠道→回调→入账→退款）第一轮已按 P0-06 修过（dev 门禁 + 默认密钥启动拒绝 +
  eventId 幂等 + 金额服务端 + WECHAT 422），但**零测试覆盖**，且无答辩材料证明「模拟支付」边界。

**改法（只补缺口，未重写支付编排）**
- 通读 fund/**（PaymentService/MockPaymentProvider/WechatPaymentProvider/PaymentProperties/FundController）
  与 FundManage.vue（只读）：确认页面已带「演示环境·未接真实商户号/CA」「模拟支付（走签名回调）」标注。
- 新增 `fund/PaymentMockTest.java`（Mockito 单测，13 用例，覆盖验收 8 项）：
  1) 非 dev 开 Mock → 启动 IllegalStateException + mockPay 422；
  2) PAYMENT_MOCK_SECRET 默认值 → 启动失败 + 422；
  3) 同 eventId 重复回调 → duplicated=true 只入账一次（含 DuplicateKeyException 竞态幂等）；
  4) 回调金额≠订单金额 → 422，markPaid 不被调用；
  5) 过期订单 → 422 + markExpired；
  6) 非付款人 → 403；
  7) 部分退款 422 / 全额退款 SUCCESS + applyRefund 金额一致；
  8) WECHAT 未配置 → 422（createOrder 与 callback 双入口），验签未实现恒 false。
  附加：MOCK 错签名 422、mockPay 全链路 happy path（mock=true、duplicated=false、押金入账）。
- 新增 `docs/payment-demo.md`：3 分钟答辩脚本（含「先用默认密钥启动失败」演示点）、配置项、
  模拟/真实边界、无牌照说明、真实接入清单、可执行 curl 脚本。

**文件**
- `hrent-api/src/test/java/com/wt/hrentSystem/fund/PaymentMockTest.java`（新增）
- `docs/payment-demo.md`（新增）
- fund/** 主源码零改动（勘察后确认设计已满足，按「不推翻重写」约束未动）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw test -Dtest=PaymentMockTest` | ✅ 13/13 |
| 8 项验收逐一对应 | ✅ 用例 1-8 全覆盖（见上） |
| FundManage.vue 模拟支付标注 | ✅ 已有（只读确认：「演示环境·未接真实商户号/CA」+ mock notice） |
| 页面与文档明确「模拟支付，无真实资金」 | ✅ 页面已有 + payment-demo.md 开篇口径 |
| 按文档从零可复现（起服务走 HTTP 脚本） | 未验证：本机无联调环境；curl 脚本已写入 payment-demo.md §7 |

**风险**
- 单测用 Mockito 模拟 FundRepository/DepositService，SQL 层（event_id 唯一键、order 状态机 UPDATE）
  的真实约束需联调环境验证（V 阶段迁移已含唯一键，见 hrent_payment_callback.event_id）。
- `mockPay` 的订单 expireAt 校验依赖 `LocalDateTime.parse` 固定格式（yyyy-MM-dd HH:mm:ss），
  存量格式未变；若运维改时间格式会解析失败→500（存量行为，未改）。

---

## M5 补第一轮未完成项（SEC-09 / SEC-10）

**判定**
- 查 `docs/changes/sec-p0-handoff.md`：第一轮无 SEC-09/SEC-10 记录（第一轮只做了 SEC-01~07/CONC-01/UI-08/CMP），
  两者均未做 → 本轮补齐。

### SEC-09 注册限流 / 合并入口

**问题**
- 双注册入口：`/user/register`（有 P0-01 校验）与 `/sysCommon/register`（**直通 `userService.register`，
  无校验无限流**）——攻击者可脚本批量注册（刷房东账号、垃圾房源）。
- 两入口行为不一致，校验逻辑双份。

**改法**
- **合并入口**：`SysCommonController.register` 改为委托 `UserController.Register(user, request)`，
  校验/限流/角色强制只有一份（`userService.register` 内部强制 role=1，未改 UserService）。
- **注册限流**：同 IP 5 次/小时（Redis INCR + 首次 EXPIRE 3600s；Redis 不可用降级本地窗口 + WARN），
  超限返回业务错误。IP 取自 ClientIpResolver（与 SEC-08 同口径，伪造 XFF 不换桶）。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/UserController.java`
- `hrent-api/src/main/java/com/wt/hrentSystem/common/controller/SysCommonController.java`（仅 SEC-09）
- `hrent-api/src/test/java/com/wt/hrentSystem/security/RegisterThrottleTest.java`（新增，4 用例）

### SEC-10 getByEntity 归属校验

**问题**
- `ApplyRentController.getByEntity` / `ApplyViewController.getByEntity`：任意登录用户传任意字段组合
  （如对方 userId + houseId）即可探测/读取他人申请单——横向越权读。

**改法**
- 两个 `getByEntity` 加归属校验：管理员 / 申请人本人 / 房源房东（house.create_by）可见，否则 403；
  查不到返回 null（不泄露存在性）。与既有 get/findPersonal* 口径一致。

**文件**
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/ApplyRentController.java`（仅 getByEntity）
- `hrent-api/src/main/java/com/wt/hrentSystem/hrent/controller/ApplyViewController.java`（仅 getByEntity）

**验证**
| 命令/用例 | 结果 |
|---|---|
| `./mvnw -q compile -DskipTests` | ✅ 通过 |
| `./mvnw test -Dtest=RegisterThrottleTest` | ✅ 4/4（首次放行/第 6 次拒/参数缺失拒/Redis 宕本地限流） |
| 全量 `./mvnw test` | ✅ 90/93；3 例（HrentApplicationTests×2/PersistenceSmokeTest×1）报 `Access denied for user 'root'`——本机 MySQL 无密码连接失败，环境问题非代码 |
| A 调 getByEntity 读 B 的申请（待联调） | 未验证：canSeeApply 已落地 |

**风险**
- **白名单越界声明**：ApplyRentController/ApplyViewController 不在本轮白名单，但 M5 明令「本轮补齐 SEC-10」
  且两文件不在红线（B/C 线不碰）；改动仅限 getByEntity 两方法 + 一个私有校验 + 注入 HouseResourceService，
  已按最小面实施。若判越权可 `git revert` 本 commit 的这两个 hunk。
- 注册限流阈值 5 次/小时/IP 为经验值（提示词未给数）；多实例时 Redis INCR 全局准，本地降级窗口仅进程内。
- UserService 未改（红线）；注册的角色强制依赖存量 `userService.register` 内部 role=1。
