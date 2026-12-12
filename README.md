> **公开版本说明**：本仓库是脱敏后的公开发布副本，不含任何真实密钥、访问令牌、账号口令、
> 连接配置、个人身份信息与业务隐私数据。配置中的密钥与连接串均为占位符，部署前请按
> [PUBLISH_NOTES.md](./PUBLISH_NOTES.md) 自行配置。业务代码逻辑与原始工作副本一致。

<div align="center">

# 房屋租赁管理系统 · HouseRent

**面向租客、房东与平台管理员的三角色租赁业务系统**<br/>
Spring Boot + Vue 2 + 微信小程序 · 含 v2 业务闭环、AI 配置与推荐、3D 户型沙盘原型

![Java](https://img.shields.io/badge/Java-8%20%2F%2017-007396?logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-2.5.5-6DB33F?logo=springboot&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-2.5-42B883?logo=vue.js&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-5.7%2B-4479A1?logo=mysql&logoColor=white)
![WeChat](https://img.shields.io/badge/WeChat-MiniProgram-07C160?logo=wechat&logoColor=white)

</div>

## 目录

- [1. 项目定位](#1-项目定位)
- [2. 界面预览](#2-界面预览)
- [3. 功能地图](#3-功能地图)
- [4. 技术架构](#4-技术架构)
- [5. 快速开始](#5-快速开始)
- [6. 目录结构](#6-目录结构)
- [7. 工程与质量基线](#7-工程与质量基线)
- [8. 安全与上线必读](#8-安全与上线必读)
- [9. 文档索引](#9-文档索引)
- [10. 路线图](#10-路线图)

---

## 1. 项目定位

这不是一套只有 CRUD 的课程设计。项目从最初的房源发布 / 看房预约 / 租房申请出发，逐步补齐了**租赁业务真正会遇到的闭环**：评价与申诉、租约状态机、报修工单、按月账单与线下核销、押金托管与支付回调、电子签、站内 IM 与内容审核。

三件在同类系统里少见、值得单独说明的事：

1. **存量系统改造而非重写**：存量 103 个接口、11 个存量页面零改动保留，新增 v2 接口独立前缀 `/api/v2`，统一 `{code, message, data, traceId}` 契约，新旧两套鉴权与错误码并存且互不污染。
2. **AI 是增强，不是命门**：本地模型 → DeepSeek → 规则模板三级降级，模型全挂仍返回 200；预算护栏、数据脱敏、事实护栏、全链路 `ai_call_log` 与 token 指标都在代码里。
3. **房东模拟器 / 3D 户型沙盘**（`labs/hrent-sandbox`）：Vue 3 + Three.js + FastAPI 的独立原型，把「户型设计 → 3D 空间漫游 → 租客线上参观 → 预约看房」串成一条可演示链路，是主系统之外的产品探索。

规模：后端 203 个 Java 文件（约 2.0 万行）、222 个路由映射；Web 端 35 个 Vue 文件（约 1.65 万行）；小程序与 3D 实验室各自独立构建。

## 2. 界面预览

> 截图来自本机真实运行（`java -jar` + 演示种子数据 + 无头 Chrome 经 CDP 抓取），统一归档在 `docs/images/readme/`，只做无损重编码、不做视觉修饰。重拍由 `node scripts/capture-readme-screenshots.js` 驱动：先校验 8888 与 9090 健康，再用真实 `/user/loginJson` 取 token（不伪造登录态），逐页等到稳定判据（DOM 选择器 + canvas 数）才落盘，因此每张图的抓取时刻可复现、可追溯。
> 管理端 8 张为 **2026-12-11 17:56–17:59 重拍**，晚于 12-11 17:54:25 构建的 `hrent-web/dist` 与 17:30:31 打包的 `hrent-api/target/*.jar`；并已核对 `hrent-web/src`、`hrent-api/src` 均无晚于该构建的源文件，故图与当前代码同源。本批截图包含 [`docs/61`](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md) 前五批整改：§2.1 前端美学（失效图标、状态色对比度、评分列与「新上」解耦、实心按钮收敛）、§2.3 数据看板 KPI 服务端聚合（空置率按生效租约反查）与信息架构第二轮（工作台待办深链、房源筛选 chip + URL 化、金额统一 MoneyText、行高压缩）、§2.4 品牌表达（登录页左栏换内置 3D 户型沙盘渲染图，替换原 55% 留白）、§2.5 接口契约（响应码数字化 + traceId、AI 控制参数 null 化、用户列表 DTO 裁剪）、§2.6 竞品差距（房源卡双单位价 ¥/月 + 元/㎡/月、已核验徽章前置价格旁、区位两级「区·小区」、数据洞察新增小区热度榜）；沙盘 4 张为 12-10 20:01 实拍、小程序 1 张为微信开发者工具 12-06 抓取，两端未参与本轮重拍，图注里保留各自日期。
>
> **图片地址约定**：全部使用「仓库相对路径 + `<img>` 显式宽度」，不用 `![]()`、不用图床、不用外链 CDN——相对路径在 GitHub、GitCode、本地 Typora / VS Code 预览下都能直接渲染，仓库克隆即可离线看图。截图必须随仓库一起提交（`docs/images/readme/` 一旦被 `.gitignore` 或漏 `git add`，线上就是碎图）。当前 13 张合计 **1,239 KB（1.21 MB）**：管理端为 PNG（界面以文字与细线为主，无损更清晰），沙盘与小程序为 JPEG（大面积照片与 3D 光影，同等观感下体积约为 PNG 的 1/5）。
>
> **展示约定**：每张图带 `loading="lazy"`（首屏之后才解码，13 张图不抢带宽）、`decoding="async"`、可读的 `alt`（图挂了也能知道是哪一页哪一屏）、以及 `<sub>` 小字图注——图注排在图下，不和正文抢字号。

### 2.1 管理端（Web）

> 8 张 · 7 张 1440×900 + 1 张 1024×768（小屏对照）· PNG · 2026-12-11 17:56–17:59 抓取

| **工作台 · 登录后首页** | **登录页** |
| :---: | :---: |
| <img src="docs/images/readme/admin-workbench.png" alt="管理端工作台：待我处理四张卡片显示 8 待审核申请、28 待确认账单、12 进行中工单、0 未读消息，常用操作四宫格，底部近 7 天消息量折线；四张卡图标全部正常渲染" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/admin-login.png" alt="管理端登录页：左侧深蓝品牌区与四条能力摘要，右侧账号登录与房东注册双页签、记住登录状态 7 天" width="100%" loading="lazy" decoding="async"> |
| <sub>「待我处理」四卡直达待审申请 8 / 待核账单 28 / 进行中工单 11 / 未读消息 0；页面右上角「更新时间 17:56:54」即本图抓取时刻的自证（清单记 17:57:11，差 17 秒是加载到截图的间隔）。原「工单与评价」菜单与 KPI 卡图标位的空白方块（失效类名 `el-icon-tools`，[`docs/60` N2](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)）已按 [`docs/61` §2.1](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md) 换成 `el-icon-s-tools`，本图图标全部正常。「近 7 天消息量」卡仍占首屏约 28%，7 天里只有 12-05 一个非零点却画平滑曲线，留待信息架构批次处理</sub> | <sub>左侧品牌区 + 右侧双页签，记住登录 7 天；品牌标由横版组合标精裁为方形 mark（顶栏 34px、登录页 48px），图缺失时降级为 CSS 字面标；左栏中部按 [`docs/61` §2.4](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md) 换入内置 3D 户型沙盘渲染图作视觉锚点（替换原 55% 留白），功能点贴底</sub> |

| **数据洞察 · 1440 基准** | **数据洞察 · 1024 折叠侧栏** |
| :---: | :---: |
| <img src="docs/images/readme/admin-dashboard-1440.png" alt="数据洞察页 1440 宽：四张 KPI、AI 经营洞察入口、趋势双图、三张分布图" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/admin-dashboard-1024.png" alt="数据洞察页 1024 宽：侧栏折叠为图标栏，KPI 与图表不换行" width="100%" loading="lazy" decoding="async"> |
| <sub>四张 KPI 实测值：房源总数 60 / 当前空置率 **83.3%** / 近 30 天成交 17 / 平均服务评分 **4.0**。空置率已改走服务端聚合 `GET /api/v2/stats/dashboard`：分母 = 已审核房源（state 1/2，共 60 套），在租 = 存在生效租约（status=0 且未过期，10 套），与 DB 直查逐位一致——替换了原先「pageSize:1000 拉全量 + 按 `state` 客户端统计」得出的 98.3% 失真口径（[`docs/60` §2.3](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md) 的矛盾已消除）。成交卡脚注补环比（本月 17 vs 上月 0 →「—」）；趋势支持小时 · 日 · 月 · 年切换（柱状 + 折线双图），下方三张分布图</sub> | <sub>侧栏收成图标栏，四列 KPI 与两列趋势图不换行，横轴标签从 2 天一档自动抽稀为 3 天一档、不压字</sub> |

| **房源管理** | **租约管理** |
| :---: | :---: |
| <img src="docs/images/readme/admin-house-manage.png" alt="管理端房源管理列表：筛选区为状态与户型两行 chip 加检索框，结果总数「共 10 套」；表格井号、封面、房源、规格、租金元、评分、标签、状态、操作共九列，租金显示 ¥ 千分位，首屏完整 10 行" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/admin-lease-manage.png" alt="管理端租约管理列表：租约号、房源、租客与房东真实姓名、月租元（¥ 千分位）、租期、状态、操作七列，状态列全为生效中绿色标签" width="100%" loading="lazy" decoding="async"> |
| <sub>[`docs/61` §2.3](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md) 第二轮（本图可见）：状态下拉改 **chip**（状态 / 户型两组 + 检索框），筛选写进 URL——可分享、可回退、再点一次单个撤销，右侧「共 N 套」实时结果数；金额统一走 `MoneyText`（¥ + 千分位 + 右对齐 + 等宽数字）；行高压到 55px、房源列三行并两行，`measure-ui` 实测首屏完整可见 **10** 行（验收线 ≥10）。上一批整改保留：「评分」列星级 + 分数、「新上」角标在房源列、首屏实心按钮仅「发布房源」1 个、标签全部来自 V80 可验证条件字典</sub> | <sub>状态机驱动（生效中 → 已到期 / 已退租 / 已解约），副标题声明默认「生效中优先、最快到期在前」；租客与房东显示真实姓名 + 内部编号双行，月租列与账单同口径走 `MoneyText`（¥ 千分位右对齐），表头实测 7 列、行高 65px、首屏完整可见 **10** 行。**注意**：种子数据租期一律 2027-09-05 到期（距今约 9 个月），故「30 天内到期标天数」的分支在本图中未触发</sub> |

| **账单核销队列** | **AI 配置中心** |
| :---: | :---: |
| <img src="docs/images/readme/admin-bill-queue.png" alt="账单核销队列：待确认队列置顶，账期、房源、租客、应收、凭证、操作六列" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/admin-ai-settings.png" alt="AI 配置中心：服务地址与 API Key 测试连通，右侧温度与降级参数" width="100%" loading="lazy" decoding="async"> |
| <sub>「待确认队列」置顶并给出 28 笔待核销，队列表头实测六列（账期 / 房源 / 租客 / 应收 / 凭证 / 操作），金额统一走 `MoneyText`（¥ + 千分位 + 右对齐等宽数字），首屏完整可见 10 条。原「全页 7 个实心按钮、6 个在首屏」的主行动未收敛问题（[`docs/60` N9](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)）已修复：本图首屏实心仅剩「生成账单」1 个，刷新 / 手动月结 / 核验并确认已缴全部降为浅色</sub> | <sub>服务地址 / API Key / 模型名先测连通再启用；Key 只存后端内存、不回显明文（接口实测 `/api/v2/ai/runtime` 返回 `keyMasked:""`，全响应无 `password` 字段与哈希串）。**已知缺陷**：接口未配置时返回哨兵值 `maxTokens:0` / `temperature:-1.0`，温度端有 `>= 0` 守卫而 maxTokens 端没有，导致 `el-input-number` 把 0 夹成界面上的「1」——管理员此时点「保存控制参数」会把单次输出上限写成 1 token（详见 [`docs/60` N6](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)）</sub> |

### 2.2 微信小程序（租客端）

> 1 张 · 243×527 · JPEG · 2026-12-06 微信开发者工具抓取（未参与本轮重拍）

<p align="center">
  <img src="docs/images/readme/wechat-house-list.jpg" alt="微信小程序房源列表页：顶部搜索框、五个筛选标签、大图房源卡片" width="243" loading="lazy" decoding="async">
  <br/>
  <sub>搜索「小区、地铁、商圈」+ 全部 / 养宠 / 近地铁 / 有电梯 / 采光好 筛选，卡片为大图 + 标题 + 户型面积 + 价格</sub>
</p>

### 2.3 房东模拟器 / 3D 户型沙盘（labs）

> 4 张 · 1280×853 · JPEG · 2026-12-10 20:01 实拍（labs 独立构建，未参与本轮管理端重拍）

| **2D 户型工坊** | **3D 空间漫游** |
| :---: | :---: |
| <img src="docs/images/readme/sandbox-floorplan.jpg" alt="2D 户型工坊：50cm 模数墙线、门窗家具、房间语义属性面板" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/sandbox-3d-space.jpg" alt="3D 空间漫游：户型 JSON 转三维、日照角度与室内灯光联动" width="100%" loading="lazy" decoding="async"> |
| <sub>50cm 模数墙线、门窗家具、房间语义与属性面板，输出可持久化的结构化 JSON</sub> | <sub>户型 JSON 实时转 3D；日照角度 / 楼层切换 / 邻栋遮挡 / 室内灯光联动，房间可点选</sub> |

| **租客视角参观** | **探针工作台（验收埋点）** |
| :---: | :---: |
| <img src="docs/images/readme/sandbox-guest-booking.jpg" alt="租客视角参观：只读漫游与第一人称行走，进房给出采光面积家具摘要" width="100%" loading="lazy" decoding="async"> | <img src="docs/images/readme/sandbox-probe.jpg" alt="探针工作台：记录假设与操作，统计 API 平均耗时 P95 与错误数" width="100%" loading="lazy" decoding="async"> |
| <sub>只读漫游 + 第一人称行走，进房给出采光 / 面积 / 家具摘要，可「下一站」继续</sub> | <sub>记录假设 → 操作 → API 平均耗时 / P95 / 错误数，一键导出 JSON 报告</sub> |

> 截图的复现方式、启动参数与账号见 [5. 快速开始](#5-快速开始)；界面问题清单见 [`docs/58`](docs/58_前端美学与后端安全评审_2026-12-10.md)，竞品对标复评见 [`docs/59`](docs/59_美学与安全复评与竞品对标_2026-12-10.md)，本轮（全栈视角 + 改版规格）见 [`docs/60`](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)。

### 2.4 截图台账（本轮 13 张，共 1,239 KB）

台账的作用只有一个：**让你在换图之前就知道哪张已经过期**。抓图时间早于 `dist` / `jar` 的那一行，就是过期图。

> **时刻的来源与可信度**（这是上一版踩过的坑，这版补上了）：PNG 经 ffmpeg 无损重编码后，文件 `mtime` 会变成**压缩时刻**而不是抓图时刻，所以 mtime 不能当抓图证据。本表抓取时刻取自 `docs/images/readme/capture-manifest.json` 的 `captured_at`（由抓取脚本在落盘那一刻写入），并由 `python scripts/check-ledger.py` 与表格逐行对账——清单缺失或时刻对不上即为校验失败。清单同时记 `raw_*`（原图）与 `final_*`（提交进仓库这一版）两组哈希，「何时截的」与「提交的是哪版」不再互相冒充。

| 文件 | 页面 | 尺寸 | 体积 | 抓取时间（北京时间） | 同源构建 |
| :---: | :---: | :---: | :---: | :---: | :---: |
| `admin-login.png` | 登录页 | 1440×900 | 126 KB | 12-11 17:56:53 | dist 12-11 17:54:25 / jar 17:30:31 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-workbench.png` | 工作台 | 1440×900 | 50 KB | 12-11 17:57:11 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-dashboard-1440.png` | 数据洞察 | 1440×900 | 63 KB | 12-11 17:57:30 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-dashboard-1024.png` | 数据洞察（小屏对照） | 1024×768 | 47 KB | 12-11 17:57:49 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-house-manage.png` | 房源管理 | 1440×900 | 123 KB | 12-11 17:58:07 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-lease-manage.png` | 租约管理 | 1440×900 | 87 KB | 12-11 17:58:26 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-bill-queue.png` | 账单核销 | 1440×900 | 66 KB | 12-11 17:58:44 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `admin-ai-settings.png` | AI 配置中心 | 1440×900 | 67 KB | 12-11 17:59:03 | 同上 （未参与本轮：12-12 17:42 构建未重拍，见 docs/63） |
| `sandbox-floorplan.jpg` | 2D 户型工坊 | 1280×853 | 172 KB | 12-10 20:01:29 | labs 独立构建（未参与本轮重拍） |
| `sandbox-3d-space.jpg` | 3D 空间漫游 | 1280×853 | 135 KB | 12-10 20:01:26 | labs 独立构建（未参与本轮重拍） |
| `sandbox-guest-booking.jpg` | 租客视角参观 | 1280×853 | 126 KB | 12-10 20:01:31 | labs 独立构建（未参与本轮重拍） |
| `sandbox-probe.jpg` | 探针工作台 | 1280×853 | 153 KB | 12-10 20:01:33 | labs 独立构建（未参与本轮重拍） |
| `wechat-house-list.jpg` | 小程序房源列表 | 243×527 | 25 KB | 12-06 18:24:11 | 微信开发者工具（未参与本轮重拍） |

> 管理端 8 张原始 **1,221 KB → 629 KB**（`ffmpeg palettegen/paletteuse` 调色板重编码；登录页 365 → 126 KB，文字零损失，故未转 JPEG）。13 张合计 **1,239 KB**，单张最大 **172 KB**（沙盘图），均在「单张 ≤300 KB、总量 ≤2 MB」红线内。两端 `src/` 中晚于各自构建的文件数为 **0**，即 `dist` / `jar` 就是当前代码版本。

### 2.5 图片地址与渲染约定

截图是文档资产，不是装饰。这一节把「地址怎么写、属性怎么带、图注怎么排」定成硬规则，避免出现「README 指向一个不存在的文件」这类最常见的碎图事故。

**为什么坚持仓库相对路径，而不是图床或外链**

1. **可离线**：`git clone` 即可看图，评审、答辩、内网演示不依赖任何外部站点；
2. **不腐链**：图床有访问策略变更、签名过期、防盗链三类失效模式，本仓库历史上就出现过「`.png` 实际是 JPEG、部分渲染器直接碎图」的事故（现已由魔数校验挡住）；
3. **可追溯**：图片与代码同仓同版本，截图能与某个 commit / 某次构建对齐，这是「截图台账」能成立的前提；
4. **渲染一致**：`<img>` 显式宽度在 GitHub、GitCode、Typora、VS Code 预览下表现稳定，而 `![]()` 无法控制宽度，两张不同宽高比的图并排就会错位。

| 项 | 约定 |
| :---: | :---: |
| 地址 | 只用仓库相对路径 `docs/images/readme/xxx.png`；禁图床、禁外链 CDN、禁 `![]()` 语法 |
| 适用范围 | 本节约定针对**界面截图**（`docs/images/readme/`）。文档顶部 5 个 `img.shields.io` 技术栈徽章是**唯一例外**：非本项目产物、无法本地化，仅作装饰；该服务不可用时只在顶部渲染成一行 alt 文字，不影响正文任何截图。要去掉这唯一的外部依赖，删掉顶部那 5 行即可 |
| 目录 | 只用 `docs/images/readme/`，一个页面一张，不建子目录、不放运行时上传图 |
| 命名 | `端-页面-状态.png`：`admin-workbench.png`、`admin-dashboard-1024.png`、`sandbox-3d-space.jpg` |
| 尺寸 | 管理端 1440×900；小屏对照 1024×768；沙盘 1280×853；小程序 243×527。同组两图宽高比必须一致 |
| 属性 | 每张 `<img>` 必带 `width`（表格内 100%、单图固定像素）+ `alt`（写清「哪一端 + 哪一页 + 画面里有什么」，图挂了也能读懂）+ `loading="lazy"` + `decoding="async"` |
| 图注 | 统一用 `<sub>小字</sub>` 排在图下一行，不占正文字号；alt 负责「图挂了读什么」，图注负责「该看哪里」，两者不重复 |
| 表格 | §2 内含图片或短单元格的表，分隔行统一 `:---:` 居中对齐；§3 起的长文本表保持左对齐（居中长句会跳字）。**禁止**一张表里放两组表头（第二组 `| --- |` 会被渲染成一行横杠） |
| 体积 | 单张 ≤ 300 KB，13 张合计 ≤ 2 MB。照片 / 3D 类用 JPEG（`-q:v 2`），文字界面用 PNG |
| 提交 | 必须 `git add docs/images/readme/`，并在 `git status` 里确认没有落在忽略规则内 |
| 更新 | 换图同时改 §2.1–2.3 的小标题日期、图注与 §2.4 台账（写清「哪一版构建、哪一轮整改」），否则读者无法判断图是否过期 |

> 重拍与压缩（本仓库实际用法，`ffmpeg` 已够用，无需装 ImageMagick）：
> ```bash
> node scripts/capture-readme-screenshots.js                     # 健康检查 + 真实登录 + CDP 重拍 8 张
> # 照片 / 3D 转 JPEG：
> ffmpeg -y -i in.png -vf "scale=1280:-1:flags=lanczos" -q:v 2 out.jpg
> # 文字界面无损再压（8 张实测 1,119 KB → 920 KB；登录页 312 → 186 KB，画质零损失）：
> ffmpeg -y -i in.png -pix_fmt rgb24 -compression_level 9 -pred sub out.png
> ```
> 关键在 `-pred sub` + `-compression_level 9`。**不要**为了体积把文字界面转成 JPEG——白底黑字会出现振铃，反而更糊。

> 提交前一分钟的自检（下面几条都能跑过再 push）：
> ```bash
> # 1) 路径 + 魔数 + 尺寸 + 体积，四条一次过（有问题是退出码 1，可挂 CI）
> python scripts/check-readme-images.py --strict
> # 2) 时效：截图必须晚于当前构建（早于 dist / jar 即为过期图）
> ls -l hrent-web/dist/index.html hrent-api/target/*.jar docs/images/readme/admin-workbench.png
> # 2b) 台账对账：README 写的尺寸/体积/抓取时刻 vs 文件系统 + 清单，不一致退出码 1
> python scripts/check-ledger.py
> # 2c) 压缩后补记真实哈希（重拍 + ffmpeg 之后必跑，否则清单的 final_* 会落后于仓库里的图）
> python scripts/stamp-manifest.py
> # 3) 本地链接：README 里的相对链接是否都能打开
> python -c "import re,os;t=open('README.md',encoding='utf-8').read();print([u for u in re.findall(r'\]\(([^)#]+)\)',t) if not u.startswith('http') and not os.path.exists(u)] or '全部可打开')"
> # 4) 色值对比度：状态色是否仍达 WCAG AA（同样退出码可挂 CI）
> python scripts/check-contrast.py --strict
> # 5) 图标类名：比对 element-ui 自带图标表，拦住「类名写了但字形不渲染」
> node scripts/check-icons.js --scan
> ```


## 3. 功能地图

| 角色 | 已有能力 |
| --- | --- |
| **租客**（role=0） | 登录注册、房源搜索与筛选、房源热度榜（小程序 + Web）、收藏、看房预约、租房申请、我的租约、电子合同（列表 / 详情 / 确认 / 签署 / 取消）、账单与 Mock 支付、报修工单、评价与申诉、站内消息 / IM、个人信息 |
| **房东**（role=1） | 数据看板、房源发布与上下架、在租列表、租金记录、看房与租房申请审批、账单生成与核销、报修处理、合同发起与签署（小程序端可确认 / 签署 / 取消）、押金扣减与结算、AI 文案 / 催缴话术 |
| **管理员**（role=2） | 房东全部能力 + 用户 / 菜单 / 字典 / 图片管理、评分核验与申诉仲裁、内容审核队列、AI 运行时配置与用量账本、平台级对账与核验 |

### 3.1 v2 业务闭环（统一前缀 `/api/v2`）

| 域 | 关键能力 | 设计要点 |
| --- | --- | --- |
| 评价 `rating` | 提交评价、房源/房东评分、回复、申诉、平台核验 | 退租后 30 天窗口；评价人 × 对象 × 租约唯一 |
| 租约 `lease` | 详情、我的租约、到期、解约、退租确认 | 状态机 + 日志，禁止跨状态跳转 |
| 报修 `repair` | 创建、列表、详情时间线、5 个状态动作 | 幂等键 + 完工照片 + 流转日志 |
| 账单 `bill` | 按月生成、我的账单、明细对账、标记已缴、确认到账 | 金额单位为**分**；唯一键防重；乐观锁 409 |
| 押金/支付 `deposit` / `payment` | 押金台账、扣减确认、结算、订单、回调、退款 | 金额只信服务端；`event_id` 唯一；重复回调只入账一次 |
| 合同 `contract` | DRAFT → 待租客 → 待房东 → 待签署 → 已签署 | 签署成功才写入在租与房源状态 |
| AI `ai` | 推荐、理由（含 SSE 流式）、文案、催缴、分诊、经营洞察、用量 | 三级降级 + 预算护栏 + 脱敏 + 人工确认 |
| 文件 `file` | 图片上传（≤5MB，UUID 重命名，服务端压缩 + 缩略图） | 扩展名 + Content-Type + **魔数**三重校验 |
| 聊天 `chat` | 会话、消息、纠纷队列、哈希链校验、警告 / 禁言 | 哈希链保证消息不可抵赖 |

统一响应体 `{code, message, data, traceId}`；请求头 `token: <jwt>`；分页 `pageNo/pageSize/count/list`。完整契约见 [`docs/13_API接口规范.md`](docs/13_API接口规范.md)，逐条用例见 [`docs/21_测试文档.md`](docs/21_测试文档.md)。

侧边栏自 2026-12-07 起按**任务分组**组织（工作台 / 找房租等 / 房源与租约 / 账单与资金 / 工单与评价 / 聊天纠纷审核 / 数据与系统），v2 页面落在对应分组下：账单与资金 → 账单管理、资金管理、租约管理；工单与评价 → 报修工单、评分管理；数据与系统 → 数据洞察、AI 推荐、AI 配置中心。前端请求层 `hrent-web/src/network/v2.js` 独立封装（token 注入、错误解包、600 跳登录、300ms 去重、写接口幂等键）。

### 3.2 设计基线（Web）

`design/tokens.json` 是唯一色值 / 字号 / 间距来源，由 `scripts/build-tokens.js` 生成 `styles/tokens.css` 与 Element UI 覆盖层：

- 主色 `#0B6EF8`，强调橙 `#FF9500`，状态四色独立；
- 正文 16px / 适老 18px，控件热区 48px / 适老 52px；
- 1440 内容上限、1280 设计基准、1024 折叠侧栏；
- 动效只做透明度与 8px 内位移，统一 150–250ms，尊重 `prefers-reduced-motion`；
- 顶栏内置「适老 / 标准」切换，持久化到 `localStorage`。

## 4. 技术架构

```mermaid
flowchart LR
  T[租客] --> MP[微信小程序 hrent-wechat]
  L[房东 / 管理员] --> WEB[Web 管理端 hrent-web<br/>Vue 2 + Element UI]
  MP -->|token / JSON| API[hrent-api<br/>Spring Boot 2.5.5]
  WEB -->|token / JSON| API
  API --> DB[(MySQL 5.7+<br/>Flyway V1–V70)]
  API -. 可选增强 .-> REDIS[(Redis<br/>令牌吊销 / 缓存)]
  API --> FS[(本地 images<br/>上传与压缩)]
  API --> AI[AI 三级降级<br/>本地模型 / DeepSeek / 规则]
  API --> PROM[Prometheus<br/>127.0.0.1:9090]
  LAB[labs/hrent-sandbox<br/>Vue 3 + Three.js + FastAPI] -. 原型验证 .-> API
```

| 模块 | 技术 | 职责 |
| --- | --- | --- |
| `hrent-api` | Spring Boot 2.5.5、Spring MVC、MyBatis、MySQL、Flyway、JJWT、Redis（可选）、Actuator / Prometheus | 全部业务接口、鉴权、账单调度、AI 网关、支付与文件 |
| `hrent-web` | Vue 2.5、Vue Router 3、Vuex 3、Element UI 2.15、ECharts 5、axios | 管理端与房东端；hash 路由，构建产物可由后端单进程托管 |
| `hrent-wechat` | 微信原生小程序 + Vant Weapp | 租客端浏览、预约、申请、账单、报修、IM |
| `hrent-preview3d` | 静态 H5 | 小程序内嵌 3D 预览入口 |
| `labs/hrent-sandbox` | Vue 3 + TS + Pinia + Canvas 2D + Three.js / FastAPI + SQLite | 户型工坊、3D 漫游、租客参观、探针验收原型 |

## 5. 快速开始

### 5.1 环境要求

JDK 8 或 17、MySQL 5.7+、Node.js 14+（Node 17+ 构建需 `NODE_OPTIONS=--openssl-legacy-provider`）、微信开发者工具。**不需要预装 Maven**，仓库自带 Maven Wrapper（固定 3.9.16）。

### 5.2 三步启动

```bash
# 1) 首次：复制环境变量模板，填写数据库口令与 JWT 密钥
cp .env.example .env          # Windows: copy .env.example .env

# 2) 一键启动（自动判断是否需构建 → 尝试拉起 Redis → 后台启动 → 健康检查）
./start.sh                    # Linux / macOS / WSL / Git Bash
start.cmd                     # Windows（双击即可，窗口保留结果）

# 3) 常用命令
./start.sh status             # 运行状态 + 健康检查
./start.sh logs -f            # 跟踪日志（Ctrl+C 退出）
./start.sh stop               # 停止（含前端）
./start.sh restart            # 重启
./start.sh build              # 仅构建后端
./start.sh build-web          # 仅构建前端到 hrent-web/dist
./start.sh dev                # 后端 + 前端开发服务器（热更新）
./start.sh help               # 全部命令
```

Windows 侧额外行为：自动定位 `D:\Redis\redis-server.exe` / `C:\Redis\redis-server.exe` / `REDIS_SERVER`，未运行时拉起且 `stop` 只停脚本自己启动的实例；找不到 Redis 只告警并降级纯 DB；`hrent-web\dist` 缺失且已装依赖时自动执行 `build-web`；支持 `--skip-redis` 与 `--no-web`；`status` 同时显示 Redis、后端、前端状态；重复 `start` 幂等。

> 维护约定：`start.cmd` 必须保持**纯 ASCII + CRLF**。cmd.exe 按控制台代码页（中文 Windows 为 GBK）解析批处理，中文注释会乱码并被拆成命令执行——这正是历史版本双击闪退的根因。中文提示一律写在 `scripts/hrent.ps1`（UTF-8 BOM）。

### 5.3 访问入口

| 用途 | 命令 | 地址 |
| --- | --- | --- |
| 生产 / 演示（单进程） | `start` | `http://localhost:8888/hrent/web/index.html` |
| 开发（热更新） | `dev` | `http://localhost:8080/` |
| 健康检查 | — | `http://127.0.0.1:9090/actuator/health`（**独立管理端口，不带 `/hrent` 前缀**；实测返回 `{"status":"UP","groups":["liveness","readiness"]}`。写成 `8888/actuator/health` 或 `8888/hrent/actuator/health` 都是 404，`9090/hrent/actuator/health` 会被鉴权拦截返回 600） |

后端启动时若 `hrent-web/dist` 存在，会通过 `HRENT_WEB_DIR` 映射到 `/hrent/web/**`，**一个 Java 进程同时提供页面与接口**，服务器不必额外装 Nginx。前端为 hash 路由 + `assetsPublicPath: './'`，放在子路径下可直接工作。

### 5.4 演示账号

| 角色 | 登录名 | 口令 |
| --- | --- | --- |
| 超级管理员 | `<DEMO_ACCOUNT>` | `<DEMO_PASSWORD>` |
| 房东 | `lisi` / `zhangsan` / `wangwu` | `<DEMO_PASSWORD>` |
| 租客 | `liuyang` / `chenjing` / `sunli` | `<DEMO_PASSWORD>` |

种子口令统一，完整账号清单与数据口径见 [`docs/47_账号清单与真实姓名种子.md`](docs/47_账号清单与真实姓名种子.md) 与 [`docs/57_测试登录账号.md`](docs/57_测试登录账号.md)。**对外部署前必须修改管理员口令并关闭 Mock 支付。**

### 5.5 手动启动（不用脚本时）

1. 后端构建：`cd hrent-api && ./mvnw clean package`（跳过测试加 `-DskipTests`）。
   - 若本机 `~/.m2/settings.xml` 把 `localRepository` 写死成别人的绝对路径，改用项目模板：`./mvnw -s .mvn/settings.xml clean package`。
2. 启动：`java -jar target/hrent-0.0.1-SNAPSHOT.jar --server.port=8888`（JDK 17 另需 `--add-opens java.base/java.lang=ALL-UNNAMED --add-opens java.base/java.math=ALL-UNNAMED`）。服务实际为 `http://localhost:8888/hrent`（`application.yml` 的 `port` + `context-path`，与 `docs/13` 写的 8080 无 context-path 的差异见 `docs/23` T-01）。
3. 前端：`cd hrent-web && npm install && npm run dev`；Node 17+ 构建需 `NODE_OPTIONS=--openssl-legacy-provider npm run build`。
4. 数据库：Flyway 自动执行迁移；种子数据见 `hrent-api/src/main/resources/db/seed/`。

## 6. 目录结构

```text
houserentSysPublicNo.85-master/
├── hrent-api/            # Spring Boot 后端（Java 203 files）
│   └── src/main/resources/
│       ├── db/migration/  # Flyway V1–V70
│       ├── db/seed/       # 演示 / 压测种子
│       ├── mapper/        # MyBatis XML
│       └── static/images/ # 房源图与默认头像
├── hrent-web/            # Vue 2 管理端（src/view、components、styles）
├── hrent-wechat/         # 原生微信小程序
├── hrent-preview3d/      # 小程序内嵌 3D H5
├── labs/hrent-sandbox/   # 房东模拟器 / 户型沙盘原型（Vue 3 + Three.js + FastAPI）
├── design/tokens.json    # 设计令牌唯一来源
├── deploy/               # systemd / nginx / prometheus 模板
├── docs/                 # 需求、接口、数据库、测试、决策与运维文档
│   └── images/readme/    # README 截图（本文件引用）
├── scripts/              # 一键启动、校验、冒烟、mock
├── start.cmd / start.sh  # 一键启动入口
└── docker-compose.yml
```

## 7. 工程与质量基线

| 项 | 结果 |
| --- | --- |
| 后端测试 | `mvn -o test` 57/57 通过（含上下文加载、持久化冒烟、AI 护栏、账单事务） |
| v2 接口用例 | 32 PASS / 0 FAIL（`docs/21` 第七章） |
| 老接口回归 | 0 回归（103 个：实调 65 个读接口，38 个写接口跳过） |
| 并发审批 | 50 线程同一申请：1×200、49×409；押金只写一次，申请 `0→1` |
| 最后名额 | 50 线程同一房源押金：1×200、49×409；`hrent_house_renting` 仅 1 条 |
| AI 指标 | 四个指标启动即注册；调用后 `hrent_ai_calls_total=1`、`hrent_ai_tokens_total=18` |
| 前端包体 | app 1,011,803 B → 830,341 B（-17.9%），重页面拆 10+ 异步 chunk |
| 传输压缩 | 房源分页 gzip 47,939 B → 1,998 B |
| 一键启动 | `start → status → stop` 闭环；重复 `start` 幂等；缺 `dist` 自动构建 |
| 静态校验 | `scripts/validate_deploy.py`、`check_wechat.py`、`check-release-hygiene.js`、`check-readme-images.py`、`check-ledger.py`、`check-contrast.py`、`check-icons.js --scan` 可离线执行，`--strict` / 退出码可挂 CI；`check-icons.js --route=`、`measure-ui.js`、`probe-ai-controls.js` 走 CDP 做渲染级实测 |
| 截图可复现 | `node scripts/capture-readme-screenshots.js` 一键重拍管理端 8 张（健康检查 → 真实登录 → 稳定判据 → 落盘），并写 `docs/images/readme/capture-manifest.json` 记录每张的 `captured_at` / `raw_*` / `final_*`；`python scripts/stamp-manifest.py` 在无损压缩后补记提交版哈希 |
| 台账可对账 | `python scripts/check-ledger.py` 把 §2.4 台账的尺寸 / 体积 / 抓取时刻三列与文件系统、清单逐行比对，不一致退出码 1；13/13 一致，5 张（沙盘 4 张 + 小程序 1 张）早于本轮构建但已逐行注明未参与本轮重拍 |
| 鉴权实测（12-11） | 无 token 调 `/api/v2/bill/myBills` → `code=600`；伪造 token → `code=600`；租客 token 调 `/user/findPage`、`/menu/findAll` → `code=403`；admin token 同接口 → `code=200`（4 条全部符合预期） |
| 敏感字段实测（12-11） | `/user/findPage` 全 14 条响应中 `password` 字段出现 0 次，无 32 位 MD5 串、无 bcrypt 串，手机号无 11 位明文 |
| 对比度实测（12-11） | `check-contrast.py` 复算 10 组色对：6 组达 AA、4 组未达（3.98 / 3.79 / 4.44 / 2.20），详见 [`docs/60` §2.2-N3](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md) |
| 图标类名实测（12-11） | 源码级：`check-icons.js --scan` 以 element-ui 自带 `icon.css` 建白名单（282 个真图标）比对全仓引用 → 35 个组件引用 59 类，**6 处失效 / 4 个类名**（退出码 1）。渲染级：`--route=/workbench` 走 CDP 查 `::before` 字形 → 页面 16 类中 `el-icon-tools` 无字形，可见一级菜单 7 项中仅「工单与评价」缺字形 |
| 界面密度实测（12-11） | `measure-ui.js`（1440×900 视口）：房源管理 9 列 / 行高 90px / 首屏完整 6 行 / 实心按钮 24（首屏 16）；租约管理 7 列 / 行高 65px / 首屏 10 行；账单核销实心主行动 7（首屏 6）；工作台消息量卡高 254px |
| 令牌与吊销实测（12-11） | 登录签出的 JWT `exp − iat = 604800s`（7 天）；`TokenBlacklistService` 两条吊销路径均只依赖 Redis，`RedisService.exists` 异常时返回 `false`，无数据库侧兜底 |

> 以上为**真实执行结果**（非静态推断）：构建使用项目自带 `mvnw`，接口与并发验证在本机 8888 端口实际跑通。
> 未执行项：Docker / Nginx 运行时（本机未安装）、微信开发者工具编译与真机、真实 DeepSeek / 微信账号。

## 8. 安全与上线必读

1. **`TOKEN_SECRET` 必须注入随机长串**（默认 `token.require-secret=true`，空值或占位符直接启动失败）。
2. **首次登录立即修改 admin 口令**（默认口令账号带 `must_change_password=1`，未改密前管理 / 写操作返回 `code=601`）。
3. **置 `HRENT_REJECT_DEFAULT_ADMIN=true`**，让启动自检在检测到默认口令时拒绝启动。
4. **关闭 Mock 支付与内容安全开关**；`PAYMENT_MOCK_ENABLED` 默认已为 false，开启需 `dev` profile + 自定义 `PAYMENT_MOCK_SECRET`。
5. **CORS 用 `HRENT_CORS_ORIGINS` 显式域名**；生产禁止 `*` + credentials。
6. **Actuator 独立内网端口 9090**（`127.0.0.1`），仅暴露 health/info/prometheus/metrics；Swagger 生产默认 404。
7. 小程序 `hrent-wechat/config/host.js` 的 `trial/release` 必须填已备案 HTTPS 域名；留空会 fail-fast，不会静默回退 `127.0.0.1`。
8. **凭据只写 `.env`**（已被 `.gitignore` 忽略），`.env.example` 全部为 `change-me` 占位符；端口变量固定用 `HRENT_PORT`，不要读 `SERVER_PORT`（部分云平台会注入并劫持端口）。

## 9. 文档索引

| 文档 | 内容 |
| --- | --- |
| [`docs/13_API接口规范.md`](docs/13_API接口规范.md) | v2 全量契约、错误码、分页与金额口径 |
| [`docs/15_数据库设计.md`](docs/15_数据库设计.md) | 表结构、索引、唯一键与迁移策略 |
| [`docs/20_功能描述文档.md`](docs/20_功能描述文档.md) | 模块、接口、页面、数据与安全设计 |
| [`docs/21_测试文档.md`](docs/21_测试文档.md) | 用例集、校验结果、未执行项与缺陷清单 |
| [`docs/23_P0决策与验证闭环.md`](docs/23_P0决策与验证闭环.md) | 5 项 P0 裁决依据与 V1–V4 实测 |
| [`docs/24_一键启动与部署指南.md`](docs/24_一键启动与部署指南.md) | 启动脚本、环境变量、服务器部署与排障 |
| [`docs/47_账号清单与真实姓名种子.md`](docs/47_账号清单与真实姓名种子.md) | 三种角色账号、种子数据口径 |
| [`docs/54_代码审计_安全与体验_2026-12-05.md`](docs/54_代码审计_安全与体验_2026-12-05.md) | 存量层安全审计与前端体验评审基线 |
| [`docs/58_前端美学与后端安全评审_2026-12-10.md`](docs/58_前端美学与后端安全评审_2026-12-10.md) | 最新一轮美学 / 安全评审、贝壳找房等竞品对标与改进路线；**第 6 节为 P0 整改的逐条落地说明与验收断言结果，第 6.6 节为 P1/P2 第二批（对比度、页头对齐、骨架屏、租约排序）** |
| [`docs/59_美学与安全复评与竞品对标_2026-12-10.md`](docs/59_美学与安全复评与竞品对标_2026-12-10.md) | 第二轮独立复评：以贝壳商业地产、安居客真实页面为标尺，逐页打分、给证据（截图 / 代码行号）与优先级；含「不建议照搬」的流量打法与三项差异化护城河 |
| [`docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md`](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md) | **提分实施方案**：把 6 个维度推到 7–8 分、竞品代差 1.5 → 0.5–1 的最短路径；每个 0.5 分绑定可复跑的验收锚点，含 6 张分维度实施卡、数据层 → UI → 约束 → 证据 → 复评的关键路径、明确不做清单与「不静默改分」规则 |
| [`docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md`](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md) | **第三轮评审（12-11 全量复核版）：归因 + 字段级改版规格 + 可验收路线**。含 9 条发现（评分列语义错位、6 处失效图标、4 组状态色低于 AA、金额口径两套、文档表格结构错、**`maxTokens` 哨兵值缺陷**、`createBy` 响应冗余、`code` 字段类型不一致、首屏实心按钮失控）、贝壳六信息位 + 筛选结构与本项目字段映射、安居客三级聚合迁移、后端授权 fail-open / HSTS 不生效 / **吊销两条路径均只依赖 Redis** 的风险矩阵。开头「关于 12-11 复核版」表逐条列出 3 处结论修正、4 处路径行号修正与新增项；竞品数据为 12-11 实抓原文并已标注当日不可复现项，对比度与鉴权结论可用 `check-contrast.py`、`check-icons.js` 与文中 `curl` 复算 |
| [`docs/提示词/README截图治理与全站评审提示词.md`](docs/提示词/README截图治理与全站评审提示词.md) | 可复用提示词：更新 README + 优化图片地址与展示 + 采用最新截图 + 出美学/安全评审，含硬约束与复现命令 |
| [`docs/CHANGELOG.md`](docs/CHANGELOG.md) | 逐批次改动日志，读取时从末尾倒数几十行看最近进展 |

## 10. 路线图

- **P0（已完成于 2026-12-10，含实测）**：顶栏 / 登录页品牌标改为精裁方形 mark 并加加载失败降级；数据洞察「趋势分析」双图从永久空白修复为正常渲染；账单页收敛为单一主行动并为待核销队列补表头；账单 / 租约 / 房源列表不再直出内部主键，改为真实姓名（房源房东姓名同步补齐）；`applyRent` / `houseRenting` / `message` 三个详情接口补齐归属校验（越权统一 403）；登录两条失败分支话术合一并补时间侧信道补偿。逐条改动与验收见 [`docs/58` 第 6 节](docs/58_前端美学与后端安全评审_2026-12-10.md)。
- **P1（已完成于 2026-12-10）**：辅助文字对比度从 2.54:1 提到 4.97:1（`--text-muted: #9CA3AF → #667085`，达 WCAG AA，全站 82 处引用同改）；页头「标题比副标题右缩 33px」修复（根因是脚手架遗留的 `#app { text-align: center }`，现全站页头左边界与卡片对齐到同一像素）；列表缩略图与详情轮播补骨架屏与失败兜底（弱网下不再先闪白，失败时给灰底图标而非碎图）；租约列表默认「生效中优先、最快到期在前」，30 天内到期在列表里直接标出（代码与页面副标题均已具备，但种子数据租期统一为 2027-09-05，12-11 截图中该分支未被触发）。逐条说明与实测数据见 [`docs/58` 第 6.6 节](docs/58_前端美学与后端安全评审_2026-12-10.md)。
- **P0（待办，第三轮 + 12-11 复核新增）**：修 **6 处失效图标 / 4 个类名**——`el-icon-tools` ×3（`Workbench.vue:149/172`、`components/common/MyMenu.vue:131`）改 `el-icon-s-tools`，`el-icon-shield-check`（`HouseManage.vue:447`）改 `el-icon-circle-check`，`el-icon-my-location` / `el-icon-pointer`（`:487/:498`）改 `el-icon-location-outline`；校验脚本**已就位**（`node scripts/check-icons.js --scan`，当前退出码 1，改完应为 0）；「评分」列与「新上房源」徽标解耦；每页首屏实心按钮收敛到 ≤1（实测房源 16 / 账单 6）；HSTS 落到 nginx 或开 `forward-headers-strategy`；**修 AI 配置中心 `maxTokens` 契约缺陷**——后端未配置时返回 `0`，前端 `AiSettings.vue:219` 无哨兵守卫直接吞下，控件显示为 `1`，管理员点保存即把单次输出上限锁死成 1 token。逐条断言见 [`docs/60` 第 5 节](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)。
- **P1（剩余）**：标签字典从形容词改为可验证条件（押一付一 / 可短租 / 独立卫浴 / 距地铁 ≤500m）；房源卡「标题即摘要 + 规格三槽 + 区位两级 + 双单位价格」；三个状态色 token 深色端调到 ≥4.5:1；`MoneyText` 统一金额口径；地图找房 + 通勤筛选；授权模型改方法级注解 + fail-closed；令牌短期化 + 刷新令牌；CSP 去 `unsafe-inline`；依赖升级到 Boot 2.7.18 / Spring 5.3.39；**收敛 `/user/findPage` 响应冗余**（实测 14 条 = 16,741 B、均 1,196 B/条、含 857 个 `null` 字段与 37 个空 `createBy` 壳）。
- **P0 / P2（剩余）**：小程序详情页首图占位；`hrent.security.reject-default-admin` 在生产部署清单里固化为 `true`（当前默认 `false`，仅日志告警）；**统一响应体 `code` 类型**（实测 v2 为数字 `600`、存量层为字符串 `"200"`/`"403"`，前端被迫使用宽松比较）；Vue 3 + Vite 与 Boot 3 迁移；3D 沙盘并入主链路；审计日志与隐私合规能力；安全测试进 CI（IDOR / 权限矩阵 / 依赖扫描）；租约续租入口（后端 `contract/{id}/renew` 已具备，缺前端串联）。

**提分路径**：把上述维度推到 7–8 分、竞品代差降到 0.5–1 代的最短动作序列见 [`docs/61`](docs/61_提分实施方案_从评审分到7至8分_2026-12-11.md)；每阶段以四脚本全绿为门，UI 改动后必须重拍/重对账，改分须在复核表留理由、不静默改。

详细评审依据与验收指标见 [`docs/58`](docs/58_前端美学与后端安全评审_2026-12-10.md)、[`docs/59`](docs/59_美学与安全复评与竞品对标_2026-12-10.md)、[`docs/60`](docs/60_全栈评审_美学安全与竞品对标_2026-12-10.md)。

---

<div align="center">
<sub>本项目用于学习、教学与技术交流，License 见 <a href="./LICENSE">LICENSE</a>。</sub>
</div>
