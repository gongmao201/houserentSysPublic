# 演示 Runbook：从干净机器到可演示

- 适用：`feat/perf-p2-integration`（第二轮 B 线）
- 目标：不接真实微信支付/内容安全凭证，也能演示登录、房源、租约、账单、Mock 支付、mediaCheck MOCK 回调
- 约定：命令默认在仓库根目录执行；Windows 用 PowerShell，Linux/macOS 用 bash

## 0. 机器要求

| 组件 | 版本 | 用途 |
| --- | --- | --- |
| JDK | 17（必须） | 后端编译/运行 |
| MySQL | 8.0 | 业务库；Flyway 自动建表 |
| Node.js | 18 或 20 | Web 构建/开发服务器 |
| Maven | 3.9（或项目自带 `mvnw`） | 后端构建 |
| 微信开发者工具 | 最新稳定版 | 小程序预览（可选） |
| Docker | 可选 | 一键起 MySQL/Redis/API/Web |

端口约定（本机演示）：

- 后端：`8888`，context-path `/hrent`
- Web dev：`8080`
- 管理端 Web：`http://localhost:8888/hrent/web/index.html`（单进程模式）或 `http://localhost:8080/`（dev 模式）
- 本分支隔离验证实例用 `18086`；不要与 8888 同时启动同一个库。

## 1. 获取代码与环境变量

```powershell
git clone <repo-url> houserentSysPublic
cd houserentSysPublic
git checkout feat/perf-p2-integration

copy .env.example .env
# Linux/macOS: cp .env.example .env
```

编辑 `.env`，至少确认：

```ini
DB_URL=jdbc:mysql://127.0.0.1:3306/house_rent?useUnicode=true&characterEncoding=utf8&serverTimezone=GMT%2B8&useSSL=false&allowPublicKeyRetrieval=true
DB_USERNAME=root
DB_PASSWORD=<本机 MySQL 密码>
TOKEN_SECRET=<openssl rand -base64 32 生成，≥32 字节>
TOKEN_REQUIRE_SECRET=true
PAYMENT_MOCK_ENABLED=true          # 仅本地演示；生产 false
PAYMENT_MOCK_SECRET=<随机 32 位>
MEDIA_CHECK_MOCK_ENABLED=true      # 仅本地演示；生产 false
WECHAT_APP_ID=
WECHAT_APP_SECRET=mock-local-secret
WECHAT_AUDIT_TOKEN=
MEDIA_CHECK_CALLBACK_URL=
```

> `.env.example` 里的 `change-me-32` / `change-me-random-32` 只是占位符。`TOKEN_REQUIRE_SECRET=true` 会拒绝明显占位密钥，复制后必须改。

## 2. 建库并启动后端

### 2.1 建空库

```sql
CREATE DATABASE house_rent DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
```

不要手工建表：应用启动时 Flyway 会从 `V1__baseline_legacy_schema.sql` 跑到 `V50__pic_audit_callback.sql`。

### 2.2 构建并启动

```powershell
cd hrent-api
.\mvnw.cmd -DskipTests package
java -jar target\hrent-0.0.1-SNAPSHOT.jar --server.port=8888 --spring.profiles.active=dev
```

> `--spring.profiles.active=dev` 是 Mock 支付的前置条件（`PaymentService.mockAllowed()` 要求 dev profile）；内容安全 MOCK 不要求 dev，但本地演示建议一起带上。

Linux/macOS 把 `.\mvnw.cmd` 换成 `./mvnw`。

看到以下日志即成功：

```text
Successfully applied N migrations ... now at version v50
Started HrentApplication in ... seconds
```

健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:8888/actuator/health
# 若管理端口独立：Invoke-RestMethod http://127.0.0.1:9090/actuator/health
```

> 如果 `TOKEN_REQUIRE_SECRET=true` 启动失败，先检查 `TOKEN_SECRET` 是否仍是 `change-me` 或长度不足。

### 2.3 灌演示数据（可选但推荐）

```powershell
Get-Content hrent-api\src\main\resources\db\seed\seed_dev.sql -Raw |
  & 'D:\mysql\MySQL Server 8.0\bin\mysql.exe' -uroot -p --default-character-set=utf8mb4 house_rent
```

Linux/macOS：

```bash
mysql -uroot -p --default-character-set=utf8mb4 house_rent < hrent-api/src/main/resources/db/seed/seed_dev.sql
```

`seed_dev.sql` 是幂等开发种子，只清 `SEED*` 前缀，不影响 Flyway 版本表。

## 3. 启动 Web

### 方式 A：单进程演示（推荐，不需要 Node 常驻）

```powershell
cd hrent-web
npm install
$env:NODE_OPTIONS='--openssl-legacy-provider'   # Node 17+ 需要
npm run build
cd ..
# 后端会自动把 hrent-web/dist 映射到 /hrent/web/**
```

访问：`http://localhost:8888/hrent/web/index.html`

### 方式 B：前后端分离开发（热更新）

```powershell
# 终端 1：后端 8888
# 终端 2：
cd hrent-web
npm install
npm run dev
```

访问：`http://localhost:8080/`。代理目标由 `hrent-web/config/index.js` 指向 `HRENT_API_BASE`，默认 `http://127.0.0.1:8888`。

## 4. 登录账号

| 角色 | 登录名 | 口令 | 说明 |
| --- | --- | --- | --- |
| 管理员 | `admin` | `123456` | 后台全部菜单 |
| 房东 | `lisi` | `123456` | 12 套房（seed_dev 数据） |
| 租客 | `liuyang` | `123456` | 5 条租约（seed_dev 数据） |

首次登录后 `PasswordUtils` 会把 MD5 口令静默升级为 bcrypt，属正常现象。

## 5. Mock 支付演示

前提：`.env` 中 `PAYMENT_MOCK_ENABLED=true`、`PAYMENT_MOCK_SECRET` 非空且非默认值，启动参数带 `--spring.profiles.active=dev`（或环境变量 `SPRING_PROFILES_ACTIVE=dev`）。

### 5.1 页面路径

1. 用租客 `liuyang/123456` 登录 Web/小程序。
2. 打开「我的账单」，选择一笔 `UNPAID` 账单。
3. 点击支付 → 选择 Mock 收银台 → 确认支付。
4. 回到账单列表，状态应变为 `PAID`；管理端「账单管理」可看到支付流水。

### 5.2 API 路径（页面不可用时的兜底）

```powershell
# 1) 登录拿 token
$login = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8888/hrent/user/login' `
  -Body @{loginName='liuyang';password='123456'} `
  -ContentType 'application/x-www-form-urlencoded'
$token = $login.data

# 2) 创建 Mock 支付订单（bizId 换成真实账单 id）
$order = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8888/hrent/api/v2/payment/orders' `
  -Headers @{token=$token} -ContentType 'application/json' `
  -Body '{"bizType":"BILL","bizId":"<billId>","channel":"MOCK"}'
$order.data | ConvertTo-Json -Depth 6

# 3) 用返回的 outTradeNo + mockToken 确认支付
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8888/hrent/api/v2/payment/mock/pay' `
  -Headers @{token=$token} -ContentType 'application/json' `
  -Body (@{ outTradeNo=$order.data.outTradeNo; token=$order.data.mockToken } | ConvertTo-Json)
```

预期：`status=PAID`；重复调用返回 `duplicated=true`，不会重复入账。

## 6. mediaCheck MOCK 演示（87014 → 图片消失）

前提：`MEDIA_CHECK_MOCK_ENABLED=true`，`WECHAT_APP_SECRET` 作为 MOCK HMAC secret。

### 6.1 上传一张图

管理端「图片管理」上传，或 API：

```powershell
curl.exe -s -X POST 'http://127.0.0.1:8888/hrent/api/v2/file/upload' `
  -H "token: $token" -F "file=@C:\demo\violation.jpg;type=image/jpeg"
```

上传成功响应包含 `data.url`（如 `/images/xxxx.jpg`）。无微信凭证时 `pic_audit` 记录为 `PENDING`，日志 WARN，上传本身不失败。

### 6.2 绑定 trace_id（仅本地演示）

MOCK 回调按 `trace_id` 反查记录；真实环境 `trace_id` 由微信提交接口返回。本地手工指定：

```sql
-- 取最近一张待审图
SELECT file_name, status, trace_id FROM pic_audit ORDER BY create_time DESC LIMIT 1;
UPDATE pic_audit SET trace_id='p2-trace-demo' WHERE file_name='<上一步的 file_name>';
```

### 6.3 发送 87014 回调

完整签名脚本见 `docs/media-check-integration.md` 第 3.2 节。核心参数：

```powershell
$body = '{"trace_id":"p2-trace-demo","event_id":"p2-event-demo-1","detail":[{"suggest":"risky","label":20002,"errcode":87014}]}'
```

请求 `POST /hrent/api/v2/pic-audit/mock-callback`，预期响应 `{"errcode":0,"result":"APPLIED"}`。

### 6.4 验证

```sql
SELECT status, event_id FROM pic_audit WHERE trace_id='p2-trace-demo';       -- REJECT
SELECT event_id, state FROM pic_audit_event WHERE event_id='p2-event-demo-1'; -- APPLIED
SELECT action, detail FROM pic_audit_log WHERE trace_id='p2-trace-demo';      -- APPLIED / ADMIN_NOTIFY
```

把该图关联到房源后，公开详情/列表不再返回这张图（`picList` 为空或过滤掉）；PENDING 阶段则返回 `/images/audit-pending.png` 占位图。

同一 `event_id` 再发一次 → `DUPLICATE`；REJECT 后再发 PASS → `IGNORED`，状态不回退。

## 7. 小程序（可选）

1. 微信开发者工具导入 `hrent-wechat`。
2. 修改 `app.js` 顶部 `HOST` 为 `http://127.0.0.1:8888`（真机改为局域网 IP/域名）。
3. 详情安全域名/不校验合法域名按开发者工具本地设置处理。
4. 没有 `WECHAT_APP_ID/SECRET` 时，微信一键登录会明确报“未配置”，用账号密码登录即可。

## 8. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 启动报 `TOKEN_SECRET` 占位/太短 | `.env` 仍是 `change-me-32` | 换成随机 ≥32 字节，或本地临时 `TOKEN_REQUIRE_SECRET=false` |
| Flyway 报 checksum/migration 冲突 | 连到了旧库或改过已执行迁移 | 换空库 `house_rent_demo`，不要改历史 V 文件 |
| 登录 600 / 未登录 | 请求头没带 `token` | 登录响应 `data` 即 token，放到 header `token` |
| 上传返回“仅支持 jpg...” | 文件 Content-Type 不是 image/* | 用 `curl -F "file=@x.jpg;type=image/jpeg"` 或浏览器上传 |
| Mock 支付 422 `MOCK_PAY_DISABLED` | 开关未开/非 dev/secret 为空 | 检查 `PAYMENT_MOCK_ENABLED`、profile、`PAYMENT_MOCK_SECRET` |
| MOCK 回调 40001 | HMAC 不对或时间戳超 300 秒 | 重算签名；确认 secret 与服务端一致 |
| MOCK 回调 40400 | `MEDIA_CHECK_MOCK_ENABLED=false` | 本地演示设为 true 后重启 |
| 图片一直 PENDING | 未配置真实微信凭证 | 正常 fail-open；配置凭证后由补偿任务提交 |
| 端口 8888 被占用 | 已有实例 | `start.cmd stop` 或换 `--server.port=18086` |

## 9. 停止与清理

```powershell
# 脚本方式
.\start.cmd stop

# 手动方式
Get-NetTCPConnection -LocalPort 8888 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# 清演示数据（保留表结构）
mysql -uroot -p house_rent < hrent-api\src\main\resources\db\seed\reset_dev.sql
```

> 生产演示前把 `PAYMENT_MOCK_ENABLED`、`MEDIA_CHECK_MOCK_ENABLED` 改为 `false`，并替换所有 `change-me*` 占位符。
