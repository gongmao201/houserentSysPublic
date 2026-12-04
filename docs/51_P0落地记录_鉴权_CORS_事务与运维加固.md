# 51 · P0 落地记录：存量鉴权 / CORS / 账号脱敏 / fastjson / 账单事务 / 运维加固

> 日期：2026-12-04
> 依据：`docs/46_改进诊断与UIUX优化方案.md` §4.1 P0-1 ~ P0-6
> 结论：6 项 P0 已全部落到代码，后端编译通过、账单单测通过、Web 构建通过、22 条接口冒烟全过。
> 未做：P1（32 人天）与 P2，需要先确认文末三个业务决策。

---

## 一、一句话结论

演示能跑但"任何人可读写管理员数据"的最大风险已经堵住：存量 103 个接口现在必须带有效 token（公开端点白名单除外），无 token 写入/读取均返回 `code=600`；跨房东改房源返回 `403`；密码哈希不再出现在任何响应里，手机号按身份脱敏；账单主表与明细回到同一事务；Actuator 移到 127.0.0.1 内网端口，Swagger 生产默认 404。

---

## 二、改动清单

### P0-1 存量鉴权与去 admin 回退

| 文件 | 类型 | 说明 |
|---|---|---|
| `common/security/LegacyAuthInterceptor.java` | 新增 | 存量接口统一鉴权。白名单：登录/注册、微信匿名浏览、字典/图片/标签、静态、健康、Swagger 路径；其余必须带 `token` 或 `Authorization: Bearer`，并校验 Redis 吊销名单 |
| `common/config/WebMvcConfig.java` | 修改 | 注册拦截器（排除 `/api/v2/**`、`/images/**`、`/web/**`、`/actuator/**`、`/error`）；CORS 改为白名单 |
| `common/util/UserUtils.java` | 重写 | 删除"无 token 回退 admin(id=1)"；未登录返回匿名用户（id 空、role=0），`preInsert/preUpdate` 不会伪造 createBy；新增 `isAdmin()`、`isAuthenticated()` |
| `hrent/controller/HouseResourceController.java` | 修改 | `save`/`delete` 增加归属校验：非管理员修改/删除他人房源返回 `403` |

行为细节：
- 返回 `HTTP 200 + {"code":"600"}`，沿用存量前端约定（`hrent-web/src/network/core.js` 与小程序 `config/api.js` 都已按 body.code 跳登录/静默重登）。
- 存量 `@RequestMapping` 同时支持 GET/POST，因此按"路径最后一段动作名"判断读写（save/delete/upload/keepRoleMenu/...），不按 HTTP method。
- 三个开关：`LEGACY_AUTH_ENABLED`（总开关）、`LEGACY_AUTH_SHADOW`（只记日志不阻断）、`LEGACY_AUTH_ENFORCE_READS`（false 时只拦写接口）。默认 `true/false/true`。

### P0-2 CORS 白名单

| 文件 | 说明 |
|---|---|
| `WebMvcConfig.java` | 来源从 `hrent.cors.allowed-origins` 读取（逗号分隔），默认 `http://localhost:8080,http://127.0.0.1:8080`；显式来源 + `allowCredentials=true`；配置 `*` 时自动关闭 credentials 并告警 |
| `application.yml` | 新增 `hrent.cors.allowed-origins: ${HRENT_CORS_ORIGINS:...}` |
| `.env.example` | 新增 `HRENT_CORS_ORIGINS` |

### P0-3 JWT 密钥 / 密码 / 手机号

| 文件 | 说明 |
|---|---|
| `common/config/TokenSettings.java` | prod profile 或 `TOKEN_REQUIRE_SECRET=true` 时，密钥为空/占位符/含未解析 `${}` 直接启动失败；日志只输出是否配置与长度，不打印密钥 |
| `common/entity/User.java` | `password` 改为 `@JsonProperty(access = WRITE_ONLY)`：可登录传入，绝不回传 |
| `common/util/SensitiveUtils.java` | 新增手机号脱敏 `138****8000` |
| `common/controller/UserController.java` | `get` 本人/管理员看全量、其他人看脱敏；`findPage`/`findAll` 列表一律脱敏 |
| `wechat/web/WeChatController.java` | `getUserById`（小程序公开页）手机号脱敏 |
| `hrent-web/src/view/UserManage.vue` | 编辑前先 `getUser(id)` 取详情，避免把 `138****8000` 存回数据库 |

### P0-4 fastjson

| 文件 | 说明 |
|---|---|
| `pom.xml` | 1.2.71 → 1.2.83 |
| `common/config/FastjsonConfig.java` | 新增：启动时 `ParserConfig.setSafeMode(true)` + `setAutoTypeSupport(false)`，所有 `@type` 一律拒绝 |

### P0-5 账单事务边界

| 文件 | 说明 |
|---|---|
| `api/v2/BillCreateTxService.java` | 新增独立 bean，`createBill` 加 `@Transactional(rollbackFor = Exception.class)`，主表 + RENT 明细同生共死 |
| `api/v2/BillService.java` | `generate`/`monthlyGenerate` 改为通过注入的代理调用，删除原私有 `createBill`（原 `monthlyGenerate → this.createBill` 是自调用，事务不生效） |
| `test/BillCreateTxServiceTest.java` | 新增 3 条单测：正常写主表+明细、重复账期 409 不插入、明细失败向上抛 |
| `test/BillScheduleTest.java` | 改为验证 BillService 的分支与计数（generated/skipped/failed） |

### P0-6 运维与监控

| 文件 | 说明 |
|---|---|
| `application.yml` | Swagger 默认关闭（`SPRINGDOC_ENABLED=false`）；Actuator 独立管理端口 `127.0.0.1:9090`，健康详情 `never`；MyBatis 日志改 slf4j + INFO |
| `deploy/nginx.conf.example` | 新增 `/hrent/actuator/` deny（403）、Swagger 路径 404 兜底 |
| `deploy/prometheus/prometheus.yml` | 抓取目标改 `127.0.0.1:9090`，`metrics_path=/actuator/prometheus` |
| `.env.example` | 新增 `SPRINGDOC_ENABLED`、`MANAGEMENT_PORT`、`MANAGEMENT_ADDRESS`、`LEGACY_AUTH_*`、`TOKEN_REQUIRE_SECRET` |
| `scripts/p0_smoke.ps1` | 新增 22 条验收脚本，可重复执行 |

---

## 三、验收记录（实测）

### 3.1 后端

```powershell
cd hrent-api
.\mvnw.cmd -DskipTests compile      # BUILD SUCCESS
.\mvnw.cmd "-Dtest=BillScheduleTest,BillCreateTxServiceTest" test   # 9 tests, 0 failures
```

### 3.2 接口冒烟（独立实例 8901 / 管理端口 9101）

```powershell
pwsh -File scripts/p0_smoke.ps1
```

结果 **ALL PASS（22/22）**，关键项：

| 验收点 | 结果 |
|---|---|
| 无 token 调 `/houseResource/save` | `code=600` |
| 无 token 调 `/collection/delete` | `code=600` |
| 无 token 调 `/user/findPage`、`/houseResource/findPage` | `code=600` |
| 公开端点：`getBaseInfo` / `wechat/getHouseById` / `wechat/getUserById` | 200，且手机号 `138****8001` |
| `/user/get` 返回体 | 无 `password` 字段；他人看 admin 手机号为 `138****0000` |
| `/user/findPage` 列表 | 全部 `138****8000` 形式 |
| `Origin: https://evil.com` 预检 | 无 `Access-Control-Allow-Origin`（403） |
| `Origin: http://localhost:8080` | 回显 ACAO + `Allow-Credentials: true` |
| 主端口 `/hrent/actuator/prometheus` | 404 |
| 管理端口 `/actuator/prometheus` | 200（约 100 KB 指标） |
| `/v3/api-docs`、`/swagger-ui.html` | 404 |
| zhangsan 用自己 token 改 lisi 房源 | `code=403` |
| 带 token 调写接口 | 不再返回 600（通过鉴权） |

### 3.3 占位密钥启动失败

```powershell
$env:TOKEN_SECRET=''; java -jar ... --token.require-secret=true
# exit=1；IllegalStateException: token.secret 未配置或仍为占位符……
```

### 3.4 Web 构建

```powershell
cd hrent-web; npm run build   # Build complete（app.js 404 KB / vendor 892 KB）
```

---

## 四、上线步骤与回滚

1. **先备份**：数据库 + `hrent-web/dist`（本次已重新构建 dist）。
2. **停旧进程**：当前 8888 运行的还是旧 jar，必须重启才生效；`scripts/hrent.ps1 stop` → `start`。
3. **看 7 天日志**：`grep "\[auth\]"` 确认 600/403 是否误伤真实页面。
4. **回滚开关**（无需回滚代码）：
   - 误伤读接口 → `LEGACY_AUTH_ENFORCE_READS=false`；
   - 误伤写接口/老客户端未带 token → `LEGACY_AUTH_SHADOW=true`（只记日志）；
   - Swagger 调试 → `SPRINGDOC_ENABLED=true`；
   - 监控抓不到 → `MANAGEMENT_ADDRESS=0.0.0.0`（配防火墙）或改 `MANAGEMENT_PORT`。

> 注意：Actuator 已不在 8888/hrent 下，旧的"探活 /hrent/actuator/health"脚本需要改到 `127.0.0.1:9090/actuator/health`。仓库内 `start.cmd`/`hrent.ps1` 未使用该路径，无需改。

---

## 五、风险与遗留

| 项 | 说明 | 处理 |
|---|---|---|
| 读接口全量拦截 | 默认 `ENFORCE_READS=true`，比 docs/46"先拦写"更严；老页面若有匿名读会跳登录 | 已验证登录页、小程序首页/详情、公开字典均正常；出问题用开关降级 |
| 越权只覆盖房源 | `houseResource/save`、`delete` 已 403；租约/申请/账单的完整数据域仍是 P1-11 | 按路线图排期，不在 P0 硬塞 |
| Swagger 路径公开 | 关闭时 404；dev 打开时无鉴权 | 生产由 nginx 兜底 404，dev 仅本机 |
| 手机号全量脱敏 | 管理员列表也是掩码，编辑走详情接口 | 已改 `UserManage.vue`；其他页面若直接读列表手机号需复查 |
| fastjson 1.2.83 | 本机首次构建需联网下载（已成功缓存） | 离线环境需预置到 `.m2` |
| 快照 diff 口径 | P0-3 会让 `/user/get` 少 `password`、`/user/findPage` 手机号变掩码，这是**预期变更**；103 快照不能直接按字节 diff=0 | 回归脚本白名单需加：`password` 移除、`mobile` 掩码；其余字段才要求 diff=0 |
| `getBaseInfo` 返回 `${HRENT_PUBLIC_HOST:...}` 字面量 | 历史 `YmlUtil` 读原始 YAML 的遗留问题，非本次引入 | 建议纳入 P1 配置读取统一（未改，避免扩大范围） |

---

## 六、仍待确认（来自 docs/46 §5）

1. **回归基线**：`docs/48` 已解释 103（存量端点）/17（.vue）/15（路由）/20（小程序页）是四类口径，不再冲突。本次冒烟覆盖 P0 行为，不等于 103 全量快照；正式回归需要确认基线脚本是否用 `w3_smoke.py`。
2. **OPPO Pad 5 Pro 13.2"**：跑 Web 管理端还是小程序？横屏还是竖屏？决定 1024 断点与平板容器优先级（P1-8）。
3. **押金与支付**：押金由房东收取还是平台代管？本期是否接微信支付/电子签？决定 P1-1 押金状态机与 P2 支付/合同范围。

---

## 七、下一步（建议）

- 先做 P1-11 数据域（租约/申请/账单的 assertOwner），把"跨房东 403"从房源扩到全业务；
- 再做 P1-1/2/3 三本账（押金、计费、合同），这是从课程作业到可交付的分水岭；
- UI 侧按 P1-4/5 先角色化 IA + tokens，不重写页面。
