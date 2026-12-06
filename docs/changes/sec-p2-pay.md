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
