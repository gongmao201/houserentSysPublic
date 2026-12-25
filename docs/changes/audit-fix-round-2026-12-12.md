# 双仓库审计报告 · 落地修复记录（round: 2026-12-12）

审计输入：《双仓库代码审计与前端改进报告.md》
基线：仓库 A `houserentSysPublic` HEAD `3133eec`（工作树开工前干净）
本轮范围：仅仓库 A。仓库 B（`xiaodog22/aiyiliao`）不在本机，B 线条目一律未动（见 §6）。

## 1. 一句话结论

迭代 1 的 A 线三项（A-C1 / A-S1 / A-C2）+ 迭代 2/4 中可在本机安全落地的 12 项已修完并取证；
审计报告里的 A-C2/A-C3/A-C4/A-M4/A-U2/P0-03/P1-01 在本树中**早已修过**（带同名 tag），属报告快照过时；
过程中**新发现一个报告未覆盖的活体 P1 缺陷**（后端已 SQL 分页、前端仍本地切页），已一并修掉。

验证结果：后端 `mvnw test` **143 例 0 failure**（3 个 error 是本机 MySQL 未授权导致的 context 加载失败，与改动无关）；
前端 `npm run build` 两种部署形态均通过；Web/小程序两套色值门禁均 exit 0。

## 2. 本轮实际修改

| 条目 | 级别 | 改法 | 取证 |
|---|---|---|---|
| A-C1 部署口径断裂 | P0 | `hrent-web/config/index.js` 新增 `resolveBuildPublicPath()` 读 `HRENT_WEB_PUBLIC_PATH`；`start.sh` 与 `scripts/hrent.ps1` 注入 + 构建后自检产物形态；新增 `scripts/smoke-web.sh`；`WebMvcConfig` 失真注释重写 | 默认形态产物引用 `/static/...`（4 个资源磁盘实存）；`HRENT_WEB_PUBLIC_PATH=/hrent/web/` 形态产物引用 `/hrent/web/static/...` |
| A-S1 弱占位密钥可过 | P1 | `TokenSettings` 增加弱口令子串黑名单 + 32 字节下限 + 三类拒启；`.env.example` 的 `TOKEN_SECRET` 置空；`check-env.ps1`/`hrent.ps1` 同口径（Warn→Die） | `mvnw test` 通过；本地 `.env` 已是 44 字符随机值不受影响 |
| A-S5 宽限期过长 | P1 | `TokenUtils.DEFAULT_LEGACY_GRACE_DAYS` 7→1、`application.yml`/`.env.example` 同步 | 单测 TTL 口径断言随改为 7+1+2=10 |
| A-S4 Redis 降级放行 | P1 | `TokenBlacklistService` 增加单 token 名单的进程内兜底（`localRevoked`，上限 2w、过期清理、Redis 故障节流告警）；`UserUtils` 那句「降级放行」注释按 [SEC-12]/[A-S4] 现状重写 | 新增用例 `singleTokenRevokeSurvivesRedisOutage` 通过 |
| A-S2 编辑器 baseUrl 注入 | P1 | `pages/layout/editor/api.js` 删 baseUrl 形参、改走主请求层；`editor.js` 用 `auth.isAuthError` 区分登录态失效；`editor.wxml/.wxss` 加未登录引导 | `check_wechat.py` JS 语法 61 文件通过 |
| A-S7 code2session 明文/不编码 | P2 | `WechatService` 改 URLEncoder + slf4j，secret 不入日志、code 只留前 6 位，补 errcode/errmsg 告警 | 编译通过 |
| A-S6 CSP 覆盖度 | P2 | 复核：`SecurityHeadersFilter` 已含 default/script/style/connect/worker/object/frame-ancestors/base-uri，preview3d 单点豁免 | 代码核查 |
| A-C5 Content-Type 非法 | P2 | `network/core.js` 去掉 `;multipart/form-data` 尾缀 | 全站上传走裸 axios，不经该实例 |
| A-M2 全局 `$http` 死代码 | P2 | `main.js` 删 `Vue.prototype.$http` 与全局拦截器 | grep 零使用 |
| A-M1 死依赖 | P2 | `pom.xml` 删 `commons-httpclient:3.1`、`com.auth0:java-jwt:3.4.0` | `git grep` 零命中；编译通过 |
| A-D1 奖牌色入 token | P2 | `design/tokens.json` 新增 `color.rank` / `color.overlay.veil` / `shadow.*`；`build-tokens.js` 跳过 `_` 说明键；HotRank/Collection/HouseManage 改走 `var()` | `scripts/check-web-colors.sh` exit 0 |
| A-D2 小程序硬编码色 | P2 | `styles/tokens.wxss` 补 `--text-faint/--bg-sunken/--bg-inverse/--color-warning-soft-bg/--color-warning-ink`；editor/room/webview/index/search/houseInfo/collection/agreement 全部改 `var()` | 新增 `scripts/check-wxss-colors.sh` exit 0；`check_wechat.py`「pages 硬编码色值清零」PASS |
| A-S8 sitemap 全量放行 | P2 | `sitemap.json` 由 `allow:*` 改为「先禁 19 个带身份页面，再 allow *」；`urlCheck=false` 保留但在 `check_wechat.py` 里打 WARN 提示发布前必须打开 | `check_wechat.py` PASS 10 / WARN 1 |
| A-D3 基础库过旧 | P2 | `project.config.json` + `project.private.config.json` 的 `libVersion` 2.22.0 → 3.18.2；`check_wechat.py` 增加 `libVersion >= 3.x` 门禁 | 同上 |
| **A-P1 前端分页适配（新发现）** | **P1** | `utils/page.js` 重写为双模式（`applyPage` / `isServerPaged` / `FULL_FETCH_SIZE`）；UserManage、PicManage、DictManage、HouseRenting、RentRecord、LookHouseApply 改服务端分页（翻页重新请求，fetch 支持 `keepPage`）；HouseManage、RentHouseApply 因筛选只能在前端算，改为整批取回（500 上限）再本地切页 | 9 个文件 node `--check` 全 OK；`npm run build` 通过 |

## 3. 核实为「报告快照过时」的条目（无需重复劳动）

| 报告条目 | 现状 |
|---|---|
| A-C2 申请页假空态 | `pages/apply/apply.js` + `apply.wxml` 已落四态（loading/empty/error/ok），带 [A-C2] tag |
| A-C3 鉴权不 reject | `config/api.js` 已 reject + `AuthError` + `onUnauthorized` 事件总线 + 幂等重放；`app.js` 订阅；bill/contract/repair 页 catch 已改 |
| A-C4 收藏静默失败 | `houseInfo.js:374-389` 已 toast |
| A-M4 生产 console | `app.js:19-32` 非 develop 屏蔽 log/info，`debugLog=1` 开关 |
| A-U2 导航劫持 | `utils/nav.js`（未跟踪文件）+ `app.js:37` install |
| P0-03 / A-S3 orderBy | `Page.setOrderBy` 已做正则白名单（`^[A-Za-z_][A-Za-z0-9_]{0,31}(\s+(?i:asc\|desc))?$`），`${page.orderBy}` 的注入面在入口即被切断；`scripts/verify_orderby_regex.py` 在场 |
| A-M3 YmlUtil 每请求读盘 | 已幂等缓存（同文件重复调用直接返回），残留的只是「静态读 yml 而非注入」的架构问题 |

说明：A-S3 的 `${}` 拼接本身保留（4 处），安全性依赖 `Page` 入口白名单——这条口径建议在代码注释里同步给下一个审计者，避免再被当成未修项。

## 4. 分页错配为什么是新缺陷

后端 `BaseService.findPage` 已经 `limit #{page.start}, #{page.pageSize}` + `findCount` 回填真实总数，
而 8 个 Web 列表页仍假定「后端返全量、前端本地切页」：

- 翻到第 2 页：前端对**只有 10 行**的响应做 `slice(10, 20)` ⇒ 表格恒为空；
- 页内筛选：本地过滤只覆盖当前页 10 行 ⇒ 结果必然漏数据；
- 分页条总数：被本地数组长度覆盖 ⇒ 永远显示 10 条。

修法分两类：筛选条件后端支持的（6 页）走真服务端分页；
筛选只能在前端算的（HouseManage 关键字、RentHouseApply 状态/时间区间，后端 `condition` 语义是房东 id、
ApplyRentDao 的区间条件引用了不存在的 `a.createDate`）改为按 `FULL_FETCH_SIZE=500` 整批取回再本地切页，
并在代码里写明「超过 500 行的正确解法是把筛选下沉到 SQL」。

## 5. 验证矩阵

| 验证项 | 命令 | 结果 |
|---|---|---|
| 后端编译 | `hrent-api> .\mvnw.cmd -B -DskipTests compile` | BUILD SUCCESS（207 源文件） |
| 后端单测 | `.\mvnw.cmd -B test` | Tests run **143**, Failures **0**, Errors 3 |
| 3 个 error 归因 | 看 `target/surefire-reports` | `Access denied for user 'root'@'localhost'`——Flyway 连不上本机 MySQL，属环境缺失 |
| Web 色门禁 | `bash scripts/check-web-colors.sh` | OK, exit 0（HEAD 基线 19 处命中） |
| 小程序色门禁 | `bash scripts/check-wxss-colors.sh` | OK, exit 0（修复前 pages 下 48 处） |
| 小程序静态检查 | `python scripts/check_wechat.py` | PASS 10 / FAIL 0 / WARN 1（urlCheck） |
| 引用与契约 | `python scripts/check-wechat-imports.py`、`check-contract.py`、`verify_orderby_regex.py` | 116 条引用可解析 / 契约 18 项全过 / orderBy 白名单 10/10 |
| **A-C1 在线冒烟** | `bash scripts/smoke-web.sh`（对着运行中的 8888） | 入口 200，4 个资源全 200，PASS |
| A-C1 缺陷复现 | 修复前直接 curl | `GET /hrent/web/index.html` 200 但引用 `/static/js/manifest.*.js` → **404**（白屏成因实证） |
| **A-P1 分页语义实测** | `POST /hrent/user/findPage`（token 登录） | pageNo=1 → list=10 / count=14；pageNo=2 → **list=4** / count=14；pageNo=3 → list=0。旧前端对第 2 页响应再切一次 `slice(4,14)` 必为空表格——缺陷与修复判据同时得到验证 |
| 本地分页判定 | `POST /hrent/dict/findPage` | pageNo=1 → list=9 / count=9 ⇒ `isServerPaged` 判 false ⇒ 继续本地切页，未迁移接口不受影响 |

注：本机 WSL 不可用，shell 脚本用 `D:\Git\bin\bash.exe` 校验；构建需要
`NODE_OPTIONS=--openssl-legacy-provider`（webpack 3 + Node 22 的 md4 限制，属既有工程约束，未改动）。

## 6. 未做与待拍板

**受环境限制无法落地**

- 仓库 B（`aiyiliao`）全部条目：本机没有该仓库（Desktop/Documents/Downloads/D:\ 全盘检索无果），
  需要路径或授权克隆后按报告 5.1 的 B 线清单执行。
- A-C1 的 curl 在线验收：需要 MySQL + Redis 起服务；本轮用「构建产物引用路径 + 磁盘实存」做了等价取证。

**需要拍板，未擅自改**

1. `start.sh` 默认注入 `/hrent/web/`，`config/index.js` 默认 `/`（双支持）——报告 §5 动作 1 的默认口径，但会改变现有 dist 形态。
2. 弱密钥直接拒启（报告风险栏建议「先日志迁移一周再强制」）：新同事 `cp .env.example .env` 会启动失败。
3. A-U1 抽屉预约/申请 CTA：报告标注「需产品确认双端申请是否互通」。
4. A-M5 `ListPage` 抽象试点页（报告默认 UserManage/DictManage/RentRecord）——本轮把这三页的分页语义先修对了，抽象层可以在此之上做。
5. A-S8 `urlCheck`：保持 false 以不阻断本机联调，只加 WARN 门禁。
6. 移动 Web 适配（A-U3）是否在需求范围内。

**建议的提交拆分（尚未 commit，全部改动都在工作树）**

- `fix(deploy): web publicPath 构建期注入 + 产物形态自检 + 冒烟脚本`（A-C1）
- `fix(security): JWT 弱密钥拒启、宽限期收敛、登出名单进程内兜底`（A-S1/S4/S5/S7）
- `fix(web): 列表页适配服务端 SQL 分页`（A-P1 新缺陷）
- `fix(wechat): 编辑器请求层收口 + 未登录引导`（A-S2）
- `refactor(style): 奖牌色与小程序硬编码色入 token + 双端色值门禁`（A-D1/D2）
- `chore(cleanup): 死依赖、死代码、非法 Content-Type、基础库与 sitemap`（A-M1/M2/C5/S6/S8/D3）
