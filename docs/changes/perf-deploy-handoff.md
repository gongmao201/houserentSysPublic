# B 线 handoff：性能 / 部署 / 上传链路

- 分支：`feat/perf-deploy`（基线 `63c5cf6`，9 个提交，未 push）
- 工作区：`C:\Users\Administrator\Desktop\houserentSysPublicNo.85-master\hrent-perf`
- 配套记录：`docs/changes/perf-deploy.md`

## 1. 给 A 线（安全 / 并发 / AI 护栏）

### 1.1 指标契约（Prometheus）

`deploy/prometheus/alerts.yml` 已按下列指标名写规则，A 线埋点必须保持一致：

| 指标 | 类型 | 标签 | 用途 |
| --- | --- | --- | --- |
| `hrent_ai_calls_total` | Counter | 可选 | AI 调用总数，降级率分母 |
| `hrent_ai_degraded_total` | Counter | 可选 | 降级次数，降级率分子 |
| `hrent_ai_tokens_total` | Counter/Gauge | `scope="day"` | 当日 token 累计，预算告警 |
| `hrent_ai_http_errors_total` | Counter | `status="429"` | 上游限流次数 |

告警阈值：日 token >160000（预算 20 万的 80%）、降级率 >30% 持续 10 分钟、429 速率 >0 持续 5 分钟。修改 `AI_DAILY_TOKEN_BUDGET` 时同步改 `HrentAiDailyBudgetNearLimit` 的 160000。

### 1.2 数据库与包路径

- 新表 `pic_audit` 由 B 线 `V30__pic_audit.sql` 创建，A 线使用 V22–V29，不冲突；请不要改 `pic_audit` 结构与唯一键 `file_name`。
- 项目 `@MapperScan("com.wt.hrentSystem.*.dao")` 只扫一层，**DAO 必须放在 `com.wt.hrentSystem.<模块>.dao`**。本次 `PicAuditDao` 曾放 `api.v2` 导致启动 `NoSuchBeanDefinitionException`，已移到 `api.dao`。A 线新增 DAO 请遵循同一约定。

### 1.3 上传与审核

- `FileService` 新增 `upload(MultipartFile file, Integer scene, String refId)`；原 `upload(file)` 等价于 `scene=2, refId=null`，现有调用方无需改。
- 如果 A 线新增上传入口（例如账单凭证），请直接调用带 `scene/refId` 的重载，让图片进入 `pic_audit`；否则该入口不受内容安全保护。
- 当前全仓库只有 4 处 `MultipartFile` 调用 `FileService.upload`：v2 通用上传、房源图、图片管理、头像。**没有发现账单转账凭证的 MultipartFile 入口**，请确认该业务是否走 URL 字符串直存。
- 审核回调：`POST /api/v2/pic-audit/callback`。配置 `WECHAT_AUDIT_TOKEN` 后要求微信 `signature/timestamp/nonce` 参数；未配置则只按 `trace_id` 匹配。A 线如做统一签名过滤器，请把该路径加入白名单（微信服务器不带登录 token）。

### 1.4 环境变量

`.env.example` 已包含 `TOKEN_SECRET=change-me`、`TOKEN_REQUIRE_SECRET=true`、`TOKEN_LEGACY_SECRET`、`TOKEN_LEGACY_GRACE_DAYS`、`JWT_SECRET`（兼容旧名）。`docker-compose.yml` 会把 `TOKEN_REQUIRE_SECRET` 传进 api 容器；`TOKEN_SECRET` 通过 `env_file: .env` 注入。生产必须替换 `change-me`，否则按 A 线逻辑会拒绝启动。

## 2. 给 C 线（小程序 / Web）

### 2.1 列表图片字段变化

`Pic` 新增 `auditStatus` 字段，列表接口的 `picList` 可能出现三种情况：

| 审核状态 | 接口表现 |
| --- | --- |
| `PASS` 或无记录（历史图） | 原 URL，`auditStatus=PASS` |
| `PENDING` / `REVIEW` | URL 换成 `/images/audit-pending.png`，`auditStatus` 为对应值 |
| `REJECT` | 该图片**直接从 `picList` 移除**，前端拿不到 |

前端注意：

- 不要假设 `picList[0]` 一定存在；房源可能只剩 0 张图。需要空态占位。
- 占位图由后端静态资源提供（`/hrent/images/audit-pending.png`），前端无需新增素材。
- `auditStatus` 仅用于展示提示（如“审核中”），不要用它做权限判断。

### 2.2 上传约束

- 仍只接受 `jpg/jpeg/png/webp`，单文件 ≤5MB。
- 新增魔数校验：扩展名是 jpg 但内容不是 `FF D8 FF`、png 头不对、webp 不是 `RIFF....WEBP`，都会返回业务错误 `文件内容与扩展名不符，仅支持真实的 jpg / png / webp 图片`。
- 上传成功响应结构未变（仍返回 `url` 等字段），前端不需要改解析。

### 2.3 分页接口注意事项（既有问题，未改）

- `POST /hrent/houseResource/findPage` 与 `findByRole` 的 `pageNo`、`pageSize` 必须放在 JSON body 里，缺字段会 NPE 500。
- `findByRole`、`findViewedHousePage`、`findCollectionHousePage`、`findRentingHousePage` 没有 count 查询，返回 `count=0`；前端分页器需按“无总数/只做上一页下一页”处理。
- `describe` 过滤是精确等值匹配，不是模糊搜索；B 线已修掉该条件导致的 500。

## 3. 部署与运维

### 3.1 端口

| 服务 | 宿主机 | 容器内 | 说明 |
| --- | --- | --- | --- |
| web | `${WEB_PORT:-18080}` | 80 | 唯一对外页面入口 |
| api | 不映射 | 8888 / 9090 | 9090 为 actuator，仅容器网络 |
| mysql | `127.0.0.1:${MYSQL_HOST_PORT:-13306}` | 3306 | 仅本机可连 |
| redis | `127.0.0.1:${REDIS_HOST_PORT:-16379}` | 6379 | 仅本机可连 |

### 3.2 新增/关键环境变量

- 数据库：`DB_URL`、`DB_USERNAME`、`DB_PASSWORD`、`DB_NAME`、`MYSQL_ROOT_PASSWORD`、`MYSQL_HOST_PORT`
- Redis：`REDIS_HOST`、`REDIS_PORT`、`REDIS_PASSWORD`、`REDIS_DATABASE`、`REDIS_HOST_PORT`
- 端口：`HRENT_PORT`、`WEB_PORT`、`MANAGEMENT_PORT`、`MANAGEMENT_ADDRESS`
- 安全：`TOKEN_SECRET`、`TOKEN_REQUIRE_SECRET`、`TOKEN_LEGACY_*`、`LEGACY_AUTH_*`、`HRENT_CORS_ORIGINS`
- 微信内容安全：`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_AUDIT_TOKEN`
- 对外地址：`HRENT_PUBLIC_HOST`、`HRENT_API_BASE`、`HRENT_MP_HOST`、`VUE_APP_QQMAP_KEY`
- AI：`AI_MODE`、`AI_LOCAL_*`、`AI_DEEPSEEK_*`、`DEEPSEEK_API_KEY`、`AI_DAILY_TOKEN_BUDGET`、`AI_USER_DAILY_TOKEN_BUDGET`
- 账单/支付：`BILL_*`、`PAYMENT_*`、`WECHAT_PAY_*`

完整清单见 `.env.example`（61 个键，覆盖 `application.yml` 全部 50 个 `${VAR}`）。

### 3.3 卷与备份

- `mysql-data`：数据库，必须备份。
- `redis-data`：AOF，可重建但保留更快。
- `upload-data`：上传图片，挂到容器 `/app/static/images`，**必须持久化**；删卷会导致历史图片 404。

### 3.4 Prometheus

- 抓取目标：`api:9090`，job 名建议 `hrent-api`。
- 规则文件：`deploy/prometheus/alerts.yml`，需挂载到 Prometheus 并 reload。
- 指标路径：`/actuator/prometheus`（management 端口 9090，容器内网）。

## 4. M5 未完成部分（第二轮优先）

1. **真实微信联调**：需要小程序 appId/appSecret、公网 HTTPS 回调地址、微信后台“消息推送”配置；当前只用模拟 body 验证了状态机与列表遮罩。
2. **安全模式解密**：微信后台若为安全模式，回调是 `Encrypt` 密文，目前只 WARN 返回 ok，不更新状态。需要接 `WXBizMsgCrypt` 或改明文/兼容模式。
3. **账单凭证入口确认**：未发现 MultipartFile 入口；若走 URL 直存，需要补上传 hook 或单独审核。
4. **压力与限流验证**：队列 10000、1620/min、162000/day 是代码配置，未做并发压测与令牌桶边界测试。
5. **人工复审**：没有管理端“重新提交/人工通过/人工拒绝”接口；`REVIEW` 目前只能等回调或改库。
6. **多实例**：队列与令牌桶是 JVM 内内存态，多实例会各自计数；补偿能兜底 PENDING，但限流不是全局的。

## 5. Docker 未验证清单（本机无 Docker）

- `docker compose config` 语法/变量展开
- `hrent-api` 镜像构建（Maven 在线依赖、jar 名、curl 安装）
- `hrent-web` 镜像构建（node14 + npm6 对 lockfileVersion 3 的兼容性、Node 14 下 webpack3 构建）
- 四服务启动顺序与健康检查（MySQL 40s start_period、api 90s、web 依赖 api healthy）
- nginx 变量上游与 `/hrent/` 反代、SSE 透传、`/actuator` 403
- `deploy.sh` 的 compose v2/v1 分支、`.env` 缺失提示、`/healthz` 等待
- 卷持久化与容器重启后的数据保留

## 6. 跨线发现（只记录，未动手）

1. `HouseResourceController.findPage/findByRole` 用 body 的 `pageNo/pageSize` 直接 `new Page<>`，缺字段 NPE 500；建议加默认值或参数校验（归 Controller，B 线白名单外）。
2. `findByRole`、足迹、收藏、在租四个列表无 count，`Page.count=0`；前端需适配或后端补 count。
3. `describe` 过滤条件原来写成 `` `a.describe` ``，MySQL 报 `Unknown column`；B 线已在 `HouseResourceDao.xml` 修为 `` a.`describe` `` 并提交 `19aa3cf`。
4. 项目 `@MapperScan` 只扫一层包，新增 DAO 必须放 `com.wt.hrentSystem.<模块>.dao`。
5. `hrent-web/package-lock.json` 是 lockfileVersion 3，而 Dockerfile 用 node14（npm6）；首次镜像构建若失败，优先改为 `node:18` 构建或先升级 lockfile。
