# Round 1 集成合并报告（A → B → C）

- 集成分支：`integration/round1`
- 集成基线：`63c5cf6`（《三模型并行改造提示词包.md》指定的 main 审查基线）
- 完成时间：2026-12-06 11:50（Asia/Shanghai）
- 收尾状态（2026-12-06 12:45）：`main` 已重置到 `545a4fa`，旧 main 备份为 `backup/main-before-round1`；P0/P1 收尾改动提交 `6243753`，tag `round1-p0p1`；后端测试 57/57，Windows 一键启动闭环通过。
- 结论：A/B/C 三条线全部合入；编译、启动、各线冒烟通过；`round1-a`、`round1-ab`、`round1-done` 三个 tag 已打。
- 集成期间 Git 冲突 0；发现并最小修复 2 个跨线契约缺陷（只改 A 线 2 个文件，未改 B/C 业务代码）。

## 一、基线异常说明（先看）

本地 `main` 不是三条线的共同祖先：

- `main` = `ba5091b`，只有 2 个提交（`Initial commit` + 工作区快照），是孤立历史；
- `git merge-base main feat/sec-p0` 为空，`main` 与 A/B/C 无共同祖先；
- 三条线均从 `63c5cf6` 分出，契约文档也明确“审查基线：main 分支 63c5cf6”。

因此本次 `integration/round1` 从 `63c5cf6` 建立，未改动 `main`。若发布流程以 `main` 为唯一入口，需要 owner 确认：是把 `main` 重定向到 `63c5cf6`，还是把 `integration/round1` 合入现有 `main`。这是流程风险，不是代码冲突。

## 二、分支与提交

| 线 | 源分支 | 源 tip | 合并提交 | Tag | 线内提交数 |
|---|---|---|---|---|---|
| A 安全与一致性 | `feat/sec-p0` | `f28df71` | `a5b9027` | `round1-a` | 11 |
| B 性能与部署 | `feat/perf-deploy` | `e3929dd` | `090cc23` | `round1-ab` | 10 |
| C 前端体验 | `feat/ui-ux` | `560fe9c` | `b3f6aee` | — | 7 |
| 集成契约修复 | — | — | `8eeaa98` | — | 1 |
| 本报告 | — | — | 报告提交 | `round1-done` | 1 |

合并命令：

```bash
git switch -c integration/round1 63c5cf6
git merge --no-ff feat/sec-p0      -m "merge: A 线 feat/sec-p0 合入 integration/round1 (round1-a)"
git merge --no-ff feat/perf-deploy -m "merge: B 线 feat/perf-deploy 合入 integration/round1 (round1-ab)"
git merge --no-ff feat/ui-ux       -m "merge: C 线 feat/ui-ux 合入 integration/round1 (round1-done)"
```

## 三、逐线合并记录

### A 线（`feat/sec-p0` → `round1-a`）

- 合并：`--no-ff`，0 冲突；35 个文件，+1460 / -91。
- 编译：`mvn -o -DskipTests -f hrent-api/pom.xml clean package`，BUILD SUCCESS。
- 启动：Flyway 连续执行 V22、V23，schema 到 **v23**；Tomcat 18080（业务）/ 19080（管理）；`Started HrentApplication in 12.028 seconds`。
- 冒烟：14 项 PASS。
  - 空 id 删除消息 → 业务失败，`sys_message` 活跃行数 31 → 31 不变；
  - 伪造 `userId=SEEDT2` 查收藏 → 仍只返回本人（SEEDT1）3 条；
  - 个人租房申请 → 只返回本人 2 条；
  - 拒绝不传原因 → 400「拒绝原因不能为空」，申请状态未被误改；
  - AI 推荐 → 200，`aiGenerated=true`；
  - `hrent_ai_calls_total` 在真实 AI 调用后可见。
- 补充验证：不设 `TOKEN_SECRET` 启动 → 退出码 1，日志明确指出 `TOKEN_SECRET`；`AiGuardrailTest` 5/5 通过。
- Tag：`round1-a` → `a5b9027`。

### B 线（`feat/perf-deploy` → `round1-ab`）

- 合并：`--no-ff`，0 冲突；33 个文件，+2188 / -172。
- `application.yml`：Git 自动合并成功，人工逐段复核：A 的 `token.require-secret` 与 B 的 Hikari 段同时保留。
- 编译：BUILD SUCCESS。
- 启动：Flyway 执行 V30（pic_audit），schema 到 **v30**；Tomcat 18080/19080；`Started ... in 12.026 seconds`。
- 冒烟：
  - Hikari 运行参数：`maximum-pool-size=20`、`minimum-idle=5`；配置中 `max-lifetime=1740000`、`idle-timeout=300000`、`keepalive-time=30000`、`connection-timeout=10000`；
  - 房源列表 SQL 恰好 **4 条**（主查询 + count + 图片 + 标签），列表 SQL 含 `limit ?, ?`；无 N+1；
  - 伪造 `.webp` 文本上传 → 400「文件内容与扩展名不符」；真实 PNG → 200，落盘并登记 pic_audit；
  - 模拟微信 87014 回调 → `REJECT / risky / label=20002 / errcode=87014`，重复回调幂等；
  - `FileServiceTest` 4/4 通过；
  - `docker-compose.yml` YAML 解析通过：4 个服务（mysql/redis/api/web）、3 个卷；`alerts.yml` 共 6 条规则（含 3 条 AI 告警）。
  - A 线冒烟在 A+B 合并态回归：全部 PASS。
- Tag：`round1-ab` → `090cc23`。

### C 线（`feat/ui-ux` → `round1-done`）

- 合并：`--no-ff`，0 冲突；90 个文件，+1631 / -519。
- 后端编译：BUILD SUCCESS（C 未改后端）。
- Web 构建：`npm run build --ignore-scripts`（跳过 prebuild 的 token 重生成），webpack 3.12.0，16052 ms，BUILD 成功；`dist` 无 `.map`，`tokens.wxss` 未被改动，包内存在「AI生成内容」角标。
- 小程序静态编译检查：
  - `app.json` 20 个页面，`.js/.json/.wxml` 无缺失；
  - 129 个 JS `node --check` 全部通过；
  - 99 个 JSON 解析通过（`package-lock.json` 的 PowerShell `ConvertFrom-Json` 误报，Python `json.load` 验证合法）；
  - 12 个使用 `<empty-state>` 的页面全部正确注册组件；
  - `#3b82f6` 残留 0；`Georgia`、`35px !important` 仅存在于注释。
- 契约冒烟：15 项 PASS。首次跑出 2 个契约缺陷，修复后复跑全绿（见下节）。
- Tag：`round1-done` → 本报告提交（包含 `8eeaa98` 修复）。

## 四、冲突清单及裁决

### 4.1 Git 冲突

**0 个。** 三次 `git merge --no-ff` 均由 `ort` 策略自动完成。

`application.yml` 虽由 A、B 两侧修改，但修改区域不同：A 改 `token.require-secret`，B 改 `spring.datasource.hikari.*`，自动合并后人工逐段核对，两段均完整保留。

### 4.2 跨线契约缺陷（非 Git 冲突，2 项，已最小修复）

| # | 现象 | 实测证据 | 裁决 | 修复文件 | 复验结果 |
|---|---|---|---|---|---|
| 1 | 小程序用 JSON 提交 `rejectReason`，A 的 `/applyRent/{id}/reject` 只接 form 参数 | 修复前 `POST` JSON `{"rejectReason":"房屋已出租"}` → 400「拒绝原因不能为空」 | 按契约“body 带 rejectReason”，后端同时兼容 form 与 JSON；Web 原 form 路径不变 | `hrent-api/.../ApplyRentController.java` | JSON → 200、state=2、原因落库；form → 200；空原因 → 400；列表回显正确 |
| 2 | 看房拒绝实际状态是 `state=3`，A 仅在 `state=2` 校验原因；且 `state=2` 是“房东另选时间”，会被误判 | 修复前 state=3 空原因不报错；state=2 无原因反而 400 | 按实际状态机：2=另选时间、3=已拒绝；原因校验改到 3 | `hrent-api/.../ApplyViewService.java` | state=3 空原因 → 400、合法 → 200 且落库；state=2 无原因 → 200；列表回显正确 |

- 修复提交：`8eeaa98`。
- 影响面：只改 A 线 2 个文件（32 行增、4 行删），未改 B/C 业务代码，不属于“三条线一起改”。
- 备注：Web 端本来就是 form 提交，修复前 Web 可用、小程序不可用；修复后双端都可用。

### 4.3 非冲突但需关注（本轮已校正）

- **token 覆盖风险不成立**：读 `scripts/build-tokens.js` 确认它只写 `hrent-web/src/styles/tokens.css` 与 `element-overrides.css`，不写 `hrent-wechat/styles/tokens.wxss`。实测 `npm run build` 前后 `tokens.wxss` SHA256 完全一致（`EA48F339...CFF69`）。
- 已在 `design/tokens.json` 补 `color.brand.warm` / `warmSoft`，让 Web 端也有暖橙变量；`--app-space-7`（64rpx）是微信端专用档，继续手工维护。`tokens.wxss` 头注释已改为“微信端手工维护”，避免误导。

## 五、验证矩阵

| 验证项 | A | A+B | A+B+C+修复 |
|---|---|---|---|
| 后端编译 | PASS | PASS | PASS |
| 启动 / Flyway | PASS（v23） | PASS（v30） | PASS（up to date） |
| A 线冒烟 | 14 PASS | 14 PASS | 14 PASS |
| B 线冒烟 | — | 关键项 PASS | 未回归（后端未再改 B 文件） |
| C 线契约冒烟 | — | — | 15 PASS |
| 单元测试 | `AiGuardrailTest` 5/5 | `FileServiceTest` 4/4 | — |
| Web build | — | — | PASS（16052 ms） |
| 小程序静态检查 | — | — | 20 页面 / 129 JS / 12 空态页面 PASS |

关键命令：

```bash
# 后端
mvn -o -DskipTests -f hrent-api/pom.xml clean package
# Web（必须跳过 prebuild，避免覆盖 C 线 token）
cd hrent-web && npm run build --ignore-scripts
# 后端启动环境
DB_URL=jdbc:mysql://127.0.0.1:3306/house_rent_round1?...
HRENT_PORT=18080 MANAGEMENT_PORT=19080 REDIS_DATABASE=7 TOKEN_REQUIRE_SECRET=true
java -jar hrent-api/target/hrent-0.0.1-SNAPSHOT.jar
```

## 六、全量启动日志

三阶段完整日志：

- `logs/round1-a.log`（A 线）
- `logs/round1-ab.log`（A+B）
- `logs/round1-done.log`（A+B+C+修复）
- `logs/p1-startup2.log`（P0/P1 修复后，Redis DB7 + 外部 mock）
- `logs/p1-oneclick-start2.log`（一键 start：自动 Redis + 自动托管 dist）
- 汇总：`logs/round1-startup-all.log`
- 辅助：`logs/round1-a-jwt-failfast.log`、`logs/round1-build-final.log`、`logs/round1-c-webbuild.log`

关键启动行：

| 阶段 | Flyway | 端口 | 启动耗时 |
|---|---|---|---|
| A | `Successfully applied 2 migrations ... now at version v23` | 18080 / 19080 | 12.028 s |
| A+B | `Migrating ... to version "30 - pic audit"`，`now at version v30` | 18080 / 19080 | 12.026 s |
| A+B+C+修复 | `Schema house_rent_round1 is up to date. No migration necessary.` | 18080 / 19080 | 19.304 s |

运行库为 `house_rent_round1`（从 `house_rent` 克隆：15 个用户、60 套房、基线 v21），验证的是 **v21 → v23 → v30** 的增量迁移路径，不是空库重建。

## 七、main 合并与 P0/P1 收尾（2026-12-06）

### 7.1 main 合并

- 旧 `main` 为孤立快照 `ba5091b`，与三条线无共同祖先；直接 merge 会产生数百个 add/add 冲突。
- 处理：先建备份分支 `backup/main-before-round1`（`ba5091b`），再 `git switch main` + `git reset --hard integration/round1`。
- 当前 `main` = `545a4fa`（与 `integration/round1` 一致，含 A/B/C + 契约修复 + Round1 报告）；未 push，`main...origin/main [ahead 81, behind 1]`。
- 该方式没有生成新的 merge commit，但完整保留 Round1 的三个 `--no-ff` 合并提交与 tag；旧 main 可随时从备份分支恢复。

### 7.2 P0 处理结果

| 项 | 结果 | 证据 |
|---|---|---|
| 并发审批 | 50 线程同一申请：1 个 `200`、49 个 `409`；`deposit=3200` 只写一次 | `logs/p0-concurrency.json` / `logs/p0-concurrency.log` |
| 最后名额 | 50 线程同一房源押金：1 个 `200`、49 个 `409`；`hrent_house_renting` 仅 1 条，房源 `state=2/version=1` | 同上 |
| Redis 锁 | 测试使用 `127.0.0.1:6379/db7`，结束后 `lock:house:*` 为空 | `redis-cli -n 7 keys` |
| DeepSeek 路径 | 本地 mock `/v1/chat/completions` 返回 200；接口 `mode=llm`、`aiGenerated=true`、tokens=18 | `logs/mock_external.log`、`/actuator/prometheus` |
| 微信路径 | 本地 mock `/cgi-bin/token` + `/wxa/media_check_async` 均命中；`pic_audit` 写入 `MOCK_WX_TRACE`，状态 `PENDING` | `logs/mock_external.log`、`pic_audit` 表 |

**并发测试中发现并修复的真实 P0 缺陷**：`hrent_house_renting.create_time` 为 `DATETIME(0)`，MySQL 严格模式拒绝带毫秒的 `java.util.Date`，导致最后名额事务在插入在租记录时整体回滚。最小修复：`HouseRentingService.save` 在落库前把 `startTime/endTime/createDate/updateDate` 截到秒；复跑 50 线程通过。

### 7.3 P1 处理结果

| 项 | 处理 | 验证 |
|---|---|---|
| AI 指标懒注册 | `AiMetrics` 构造时预注册 calls/degraded/tokens/429 四个 Counter | 空流量 `/actuator/prometheus` 可见四个 0 值；AI 调用后 `calls=1`、`tokens=18` |
| 微信 endpoint 硬编码 | `WxMediaCheckClient` 增加 `${wechat.endpoint}`，默认官方域名；`.env.example` 增 `WECHAT_ENDPOINT` | mock 验证 token 与 media_check_async 均走配置地址 |
| token 覆盖误判 | 确认 `build-tokens.js` 不写 `tokens.wxss`；补 `brand.warm` 并修正注释 | 构建前后 `tokens.wxss` hash 一致 |
| Web 首屏包体 | 10 个低频/重表单页改 `require.ensure` 异步分包 | `app` 1,011,803 B → 830,341 B（-17.9%），新增 10+ chunk |
| 传输压缩 | Spring `server.compression` + Nginx `gzip/gzip_static` | 房源分页响应 47,939 B → 1,998 B（gzip） |
| 部署静态校验 | 新增 `scripts/validate_deploy.py`，覆盖 compose/nginx/prometheus/alerts | 28 项 PASS（Docker/Nginx 运行时仍未安装） |
| 小程序静态校验 | 新增 `scripts/check_wechat.py`，覆盖 20 页面/JSON/JS/空态注册/旧蓝色残留 | 6 项 PASS（DevTools 未安装） |
| 一键启动 | Windows 自动 Redis、dist 缺失自动构建、`--skip-redis`/`--no-web`、status 显示 Redis | `start → status → stop` 闭环、重复 start 幂等；删除 dist 后 `start --no-build` 自动构建 16.9s，页面 200 |
| 后端回归 | `mvn -o test` 全量 | **57/57 PASS**（含 ApplicationContext、PersistenceSmoke、AiGuardrail、FileService 等） |

### 7.4 剩余风险

- **P0（发布前建议补）**：真实 DeepSeek key 与真实微信 appid/secret 未配置，本轮只验证到 mock 网络路径；上线前各跑 1 次真实调用与真实回调。
- **P1（环境限制）**：本机无 Docker、Docker Compose、Nginx、微信开发者工具 CLI；只有静态 YAML/配置校验与小程序 `node --check`，没有 `docker compose config`、`nginx -t`、DevTools 编译/真机。
- **P1（部署）**：`main` 未 push，远端仍是旧历史；推送需 owner 确认是否 force-push/替换远端 main。
- **P2（记录）**：测试库 `house_rent_round1` 为克隆库；上传验证残留已清理。容器部署由 `upload-data` 卷承接上传目录。
- **P2（平台差异）**：本轮自动 Redis / dist 自动构建只落在 Windows `start.cmd` + `scripts/hrent.ps1`；Linux `start.sh` 未同步，仍按原逻辑启动。

## 八、交付物

- 分支：`main`（Round1 基线 `545a4fa`，P0/P1 代码提交 `6243753`，随后文档与 nginx 注释修正）、`integration/round1`、`backup/main-before-round1`
- Tag：`round1-a`（`a5b9027`）、`round1-ab`（`090cc23`）、`round1-done`（`545a4fa`）、`round1-p0p1`（`6243753`）
- 报告：`docs/changes/integration-round1.md`
- 启动日志：`logs/round1-a.log`、`logs/round1-ab.log`、`logs/round1-done.log`、`logs/round1-startup-all.log`
- 冒烟日志：`logs/round1-a-smoke.log`、`logs/round1-ab-smoke-a-regression.log`、`logs/round1-c-smoke.log`、`logs/round1-done-smoke-a.log`
- 构建日志：`logs/round1-build-final.log`、`logs/p1-build2.log`、`logs/p1-webbuild.log`
- P0/P1 日志：`logs/p0-concurrency.log`、`logs/p0-concurrency.json`、`logs/p1-deploy-check.log`、`logs/p1-wechat-check.log`、`logs/p1-oneclick-start2.log`
- 脚本：`scripts/mock_external.py`、`scripts/p0_concurrency_smoke.py`、`scripts/validate_deploy.py`、`scripts/check_wechat.py`

