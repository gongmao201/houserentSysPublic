# Round 1 集成合并报告（A → B → C）

- 集成分支：`integration/round1`
- 集成基线：`63c5cf6`（《三模型并行改造提示词包.md》指定的 main 审查基线）
- 完成时间：2026-12-06 11:50（Asia/Shanghai）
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

### 4.3 非冲突但需关注

- `design/tokens.json` 未包含 C 线新增的 `--brand-warm`、`--app-space-7`；`npm run build` 的 `prebuild` 会重生成 `hrent-wechat/styles/tokens.wxss` 并覆盖这两个 token。本次构建用 `--ignore-scripts` 规避，未改 C 线产物。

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
- 汇总：`logs/round1-startup-all.log`
- 辅助：`logs/round1-a-jwt-failfast.log`、`logs/round1-build-final.log`、`logs/round1-c-webbuild.log`

关键启动行：

| 阶段 | Flyway | 端口 | 启动耗时 |
|---|---|---|---|
| A | `Successfully applied 2 migrations ... now at version v23` | 18080 / 19080 | 12.028 s |
| A+B | `Migrating ... to version "30 - pic audit"`，`now at version v30` | 18080 / 19080 | 12.026 s |
| A+B+C+修复 | `Schema house_rent_round1 is up to date. No migration necessary.` | 18080 / 19080 | 19.304 s |

运行库为 `house_rent_round1`（从 `house_rent` 克隆：15 个用户、60 套房、基线 v21），验证的是 **v21 → v23 → v30** 的增量迁移路径，不是空库重建。

## 七、剩余风险

### P0（发布前必须处理）

1. **并发审批未压测（CONC-01）**：A 线声称用 Redis 锁 + DB CAS 防超卖，但本次 Redis 未启动，50 线程并发审批未执行；目前只有单线程冒烟。建议预发启动 Redis，用 50 并发对同一房源审批，断言“仅 1 个成功、其余 409/业务失败、房源只产生 1 条在租记录”。
2. **真实外部依赖未验证**：本地无 `DEEPSEEK_API_KEY`，AI 全部走规则兜底；微信 `mediaCheckAsync` 未真实调用，87014 回调用 mock trace 验证。上线前需配置真实 key，各跑 1 次真实 AI 调用与图片审核回调。
3. **`main` 指向不明确**：本地 `main` 是孤立快照，若 CI/CD 默认构建 `main`，会得到不含 A/B/C 的旧树。需 owner 确认 `main` 的最终指向，或在发布流水线显式使用 `integration/round1`。

### P1（建议本轮修复/下轮前置）

4. **token 生成覆盖风险**：`design/tokens.json` 缺 `brand-warm`、`app-space-7`；任何人执行常规 `npm run build` 都会覆盖 `tokens.wxss`，导致 C 线暖橙 token 丢失。需补 tokens.json 或调整 `prebuild`。
5. **Docker / Nginx 未运行验证**：本机无 Docker、无 Nginx；`docker-compose.yml` 只做了 YAML 解析（4 服务/3 卷），未执行 `docker compose config`，Nginx 反代配置未做 `nginx -t`。
6. **小程序未真机编译**：未安装微信开发者工具 CLI，只有静态检查（JS/JSON/页面/组件注册），未做 DevTools 编译、预览与真机回归。
7. **AI 指标懒注册**：`hrent_ai_tokens_total`、`hrent_ai_http_errors_total{status="429"}`、`hrent_ai_degraded_total` 只在首次事件后出现；空流量时 Prometheus 查不到序列，告警不会触发。属可接受的懒注册，但需知悉。
8. **Web 包体积**：vendor 916 KB、app 1.01 MB，webpack 已告警；不影响功能，但首屏性能需关注。

### P2（记录）

9. **上传目录**：本机验证时上传落盘到仓库根 `static/`（已清理）；容器部署由 `upload-data` 卷承接，非容器运行需确保工作目录可写。
10. **测试库为克隆库**：`house_rent_round1` 仅用于本轮验证；生产执行 V22/V23/V30 前需备份并按 Flyway 正常流程迁移。

## 八、交付物

- 分支：`integration/round1`
- Tag：`round1-a`（`a5b9027`）、`round1-ab`（`090cc23`）、`round1-done`（本报告提交，含 `8eeaa98`）
- 报告：`docs/changes/integration-round1.md`
- 启动日志：`logs/round1-a.log`、`logs/round1-ab.log`、`logs/round1-done.log`、`logs/round1-startup-all.log`
- 冒烟日志：`logs/round1-a-smoke.log`、`logs/round1-ab-smoke-a-regression.log`、`logs/round1-c-smoke.log`、`logs/round1-done-smoke-a.log`
- 构建日志：`logs/round1-build-final.log`、`logs/round1-c-webbuild.log`

