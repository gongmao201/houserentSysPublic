# 房东模拟器：户型与租客沙盒

一个用于验证「户型设计 → 3D 空间预览 → 租客经营」完整链路的桌面端 Web 原型。前端使用 **Vue 3 + TypeScript + Pinia + Canvas 2D + Three.js**，后端使用 **FastAPI + Pydantic v2 + SQLite**，没有引入游戏引擎。

> 原型定位：验证交互与数据契约，不作为生产系统直接上线。生产迁移边界见 [`docs/MIGRATION_CHECKLIST.md`](docs/MIGRATION_CHECKLIST.md)。

## 页面

| 户型工坊 | 3D 空间漫游 |
| --- | --- |
| ![2D 户型工坊](docs/screenshots/01-floorplan.png) | ![3D 空间漫游](docs/screenshots/02-viewer3d.png) |

![3D 右键互动菜单](docs/screenshots/02-viewer3d-menu.png)

| 第一人称室内漫游 | 一键房间 |
| --- | --- |
| ![第一人称室内漫游](docs/screenshots/18-walk-room-locked.png) | ![一键房间](docs/screenshots/22-quick-room-desk.png) |

| Sims 式半墙剖切 | 房间蓝图复制 |
| --- | --- |
| ![半墙剖切](docs/screenshots/24-sims-cutaway.png) | ![房间蓝图复制](docs/screenshots/34-floorplan-blueprint-done.png) |

| 2D 框选整片 | 拖动碰撞提示 |
| --- | --- |
| ![框选](docs/screenshots/42-marquee.png) | ![碰撞提示](docs/screenshots/61-room-drag-collision.png) |

| 本地蓝图库 | 冰箱开门 |
| --- | --- |
| ![蓝图库](docs/screenshots/48-blueprint-placed.png) | ![冰箱](docs/screenshots/68-fridge-open-side.png) |

| 椅子坐下 | 床上睡觉 |
| --- | --- |
| ![坐下](docs/screenshots/52-walk-chair-seated.png) | ![睡觉](docs/screenshots/54-walk-bed-sleep.png) |

| 准星锁定电视 | 按 E 开电视 |
| --- | --- |
| ![准星提示](docs/screenshots/39-walk-focus.png) | ![E 开电视](docs/screenshots/40-walk-e-interact.png) |

![租客关系](docs/screenshots/03-gameplay.png)

| 家具朝向提示 | 一键布置 |
| --- | --- |
| ![朝向提示](docs/screenshots/97-placement-hint.png) | ![一键布置](docs/screenshots/98-one-tap-furnish.png) |

| 租客线上参观 | 预约看房 |
| --- | --- |
| ![租客参观](docs/screenshots/99-guest-tour.png) | ![预约看房](docs/screenshots/100-guest-booking.png) |

![qwen 对话辅助](docs/screenshots/101-dialogue-assist.png)

| 户型图底图描摹 | 房东预约待办 |
| --- | --- |
| ![描图](docs/screenshots/108-underlay-trace.png) | ![预约待办](docs/screenshots/107-landlord-booking-confirmed.png) |

| 两点校准 | 墙线闭合 |
| --- | --- |
| ![两点校准](docs/screenshots/109-underlay-calibrate.png) | ![墙线闭合](docs/screenshots/110-close-wall-room.png) |

| 房源档案 | 墙线候选 |
| --- | --- |
| ![房源档案](docs/screenshots/118-listing-drawer-preview.png) | ![墙线候选](docs/screenshots/119-wall-candidates.png) |

| 语义确认条 | 完整度评分 |
| --- | --- |
| ![语义确认](docs/screenshots/122-wall-room-semantics.png) | ![完整度](docs/screenshots/121-listing-saved-health.png) |

| 2D 管线布点 | 3D 管线泄漏 |
| --- | --- |
| ![2D 管线](docs/screenshots/124-utility-2d-lpipe.png) | ![3D 泄漏](docs/screenshots/128-utility-3d-leak-close.png) |

| 3D 断管 | 窄屏管线工具 |
| --- | --- |
| ![3D 断管](docs/screenshots/129-utility-3d-broken-close.png) | ![窄屏](docs/screenshots/127-utility-compact.png) |

| 租客看到已确认 | 第一人称到站 |
| --- | --- |
| ![预约已确认](docs/screenshots/111-booking-confirmed-guest.png) | ![到站提示](docs/screenshots/112-walk-arrival-hint.png) |

| 参观胶囊 | 进屋导览 |
| --- | --- |
| ![胶囊](docs/screenshots/103-tour-collapsed.png) | ![导览](docs/screenshots/104-guided-walk.png) |

| 房源报告卡 | 租金与偏好匹配 |
| --- | --- |
| ![报告卡](docs/screenshots/134-guest-report.png) | ![租金偏好](docs/screenshots/135-guest-report-rent.png) |

| 到站卡与下一站 | 547 窄屏单列 |
| --- | --- |
| ![到站下一站](docs/screenshots/138-guest-arrival-next.png) | ![报告窄屏](docs/screenshots/139-guest-report-compact.png) |

| 一键房间自动功能 | 一键布置链路 |
| --- | --- |
| ![一键房间](docs/screenshots/113-quick-room-inferred.png) | ![一键布置](docs/screenshots/114-quick-furnish-chain.png) |

![规则聚合展开](docs/screenshots/116-rules-group-expanded.png)

![演示租客四态](docs/screenshots/115-demo-four-states.png)

## 实验室与探针

右下角的“探针”不是调试面板，而是把试玩变成可移交证据的最小工具。它记录探针选择、场景、操作事件、API 耗时和人工备注，结束后导出 `probe-export-v1` JSON。

| 采集中 | 导出报告 | 547 窄屏 |
| --- | --- | --- |
| ![探针采集](docs/screenshots/149-probe-running.png) | ![探针导出](docs/screenshots/150-probe-export.png) | ![探针窄屏](docs/screenshots/151-probe-compact.png) |

- 场景配置：`backend/scenarios/default.json`、`realistic.json`、`stress.json`，由 `app/services/scenarios.py` 校验。
- 探针卡：`docs/probes/`；毕业门槛：`docs/probes/GRADUATION.md`。
- 契约与边界：`packages/contracts/`；`node packages/contracts/check-boundaries.mjs`。
- 目标仓库落位：`houserentSysPublicNo.85/labs/hrent-sandbox`（只做实验，不直接产品化）。


## 快速启动

环境：Windows 10/11、PowerShell 7、Node.js ≥ 20、Python ≥ 3.11。当前验证环境为 Node 22.23.2、npm 10.9.8、Python 3.13.18。

### 1. 后端（端口 8000）

```powershell
cd C:\Users\Administrator\Doubao\chats\2026-12-06\new-chat\landlord-sandbox\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

也可直接运行脚本：

```powershell
.\scripts\start-backend.ps1
```

- 健康检查：<http://127.0.0.1:8000/api/v1/health>
- Swagger：<http://127.0.0.1:8000/docs>
- 首次启动自动创建 `backend/data/landlord.db`，并写入示例户型与 4 位租客。

### 2. 前端（端口 5173）

```powershell
cd C:\Users\Administrator\Doubao\chats\2026-12-06\new-chat\landlord-sandbox\frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```

也可直接运行脚本：

```powershell
.\scripts\start-frontend.ps1
```

页面：

- 户型工坊：<http://127.0.0.1:5173/#/floorplan>
- 3D 漫游：<http://127.0.0.1:5173/#/viewer>
- 租客关系：<http://127.0.0.1:5173/#/gameplay>

Vite 已把 `/api` 代理到 `http://127.0.0.1:8000`。若前后端分离部署，可在 `frontend/.env.local` 设置：

```dotenv
VITE_API_BASE=http://127.0.0.1:8000
```

## 已验证能力

- 2D 矩形房间生成 + 四面联动墙；可切换单段墙；墙体厚 16 cm。
- 2000 × 2000 cm 逻辑画布，50 cm 网格吸附；门 90 cm、窗 120 cm。
- 家具（床、沙发、电视、床头柜、桌子、灶台、洗手台、马桶、淋浴、冰箱、衣柜、洗衣机、书桌、椅子、灯具），支持拖动、50 cm 吸附、0–359° 旋转、尺寸/房间/墙体关联与删除。
- 房间支持 `living / bedroom / kitchen / toilet / bathroom / corridor / balcony / study / other` 功能类型；纯函数 `validateSpatialRules()` 输出 error/warning：灶台非厨房为 error，卫浴设施不在卫浴空间为 warning，越界、严重重叠、未关联房间等均有定位提示。
- 命中优先级更新为 `comment > door/window > furniture > wall > room`。
- 快照式 Undo/Redo（上限 60 步），保存携带 version 乐观锁，409 可合并。
- Three.js 3D 转换：墙按门窗洞口切分为整墙 / 过梁 / 窗台；门扇、门框、窗框、玻璃、家具与厨卫设施。
- 防漏光：隐形 `shadowRoof` 始终作为阴影遮挡体存在，视觉屋顶可半透明显示/隐藏但不会移除物理遮挡。
- 楼层（1F / MID / TOP）与时间联动太阳高度角：`ground -8° / middle -2° / top +5°`，并同步邻栋体量、强度、环境光与曝光。
- 五档机位：鸟瞰、入户、客厅、卧室、第一人称漫游；支持拖拽旋转、滚轮缩放、前后左右上下微调。
- **Sims 4 式相机与墙体**：`Home / End` 或右上角按钮切换全墙 / 半墙（娃娃屋）/ 无墙；`Q / E` 45° 环绕、`Z / X` 缩放、`WASD` 平移、`T` 顶视、中键拖拽平移。半墙模式用 1.14 m 水平裁剪面真实剖切门窗上半部并收起屋顶，不再整组隐藏门窗；第一人称强制全墙，退出后恢复。
- 射线拾取 + 右键菜单：门 0/30/60/90° 平滑开合、窗 0/45/90°、电视开关与局部光效、房间/落地灯开关、灶台点火、水龙头启停、冰箱开门与内灯、洗衣机启动与滚筒；状态持久化到 Pinia 与 `localStorage`。
- 4 位租客：已付、逾期、待受理报修、看房咨询；对话追加、催租/确认收租、报修状态机。
- 内容监控：手机号/微信/QQ/邮箱/外链/站外引流/诈骗/威胁/不当用语/越权事务指令/刷屏；阈值 40 截断、75 阻断，统一占位符 `【因触发非正常内容规则已截断】`。
- 纠纷纯证据：监控截断、报修争议、收租冲突、手动升级自动生成 SHA-256 链式证据包（创建 / 消息快照 / 封存），支持列表摘要、授权详情、导出与完整性校验。
- 证据最小暴露：列表/详情默认脱敏，原文需 `X-Actor-Role: landlord` + `X-Evidence-Access: raw`；导出同时返回 canonical 摘要与真实响应字节摘要，超过 200 条显式标记截断。
- 报修 `PENDING → IN_PROGRESS → RESOLVED`，后端事务内与消息追加同步；房间与租客档案不一致时自动生成 `REPAIR_CONFLICT` 证据；描述命中 `BLOCK/TRUNCATE` 不创建工单。
- 经营闭环：3 日试营业、每日 3 项任务、日终结算（任务冻结、分数/等级、信任与焦虑后果、唯一结算防重复）；任务完成由真实业务状态评估，不依赖前端勾选。
- 租约账本：`CHARGE / PAYMENT / REMINDER / ADJUSTMENT` 追加式条目，按租客/账期汇总应收、已收、逾期；`(tenant_id, period, entry_type)` 唯一索引防重复收款。
- 维修派单与 SLA：`HIGH 4h / MEDIUM 24h / LOW 72h`，派单处理方、预估/实际费用、处理说明，派生 `ON_TRACK / DUE_SOON / BREACHED / MET`。
- 动作反馈层：关键操作 toast 回执 + 租客即时情绪气泡 + 信任/焦虑/满意度变化 + WebAudio 音效与全局静音。
- 2D 房间业务标签（欠租/待修/看房中）与 3D 稳定 `roomId` 联动；3D 一键现场快照，保存机位/时间/光照参数、PNG 与图片 SHA-256。
- **一键房间**：在图纸空白处自动找位，一次生成 3.2 × 3.0 m 房间、4 面联动墙和 90 cm 门；门会自动开向最近的相邻房间/走廊，不再对着空地。
- **2D 框选与批量操作**：空白处拖拽框选房间与家具，`Shift` 点选追加；选中后整组拖动、批量复制、`R` / 工具条旋转、`Delete` 删除。拖动时原位置保留虚线“原位”幽灵框，实时布局带半透明橙色选中层，压到其他房间时变红并提示“位置碰撞 · 松开撤回”，松手自动回滚。
- **房间蓝图复制**：选中房间后点“复制整间蓝图”或 `Ctrl+D`，优先在走廊/门厅周边找位，再退回四周与网格；自动复制 4 面墙、门窗与房内家具，原房间无门时自动补一扇朝向最近房间的门，新房间保持独立 ID 与可编辑性。
- **本地蓝图库**：单房间可“存蓝图”到 `localStorage`（最多 12 个），点击蓝图卡片进入连续放置，鼠标带半透明 ghost 与尺寸标签，落点与现有房间重叠时拒绝放置；刷新后蓝图保留。
- **第一人称漫游**：点击画布锁定鼠标，`WASD` 行走、鼠标转向、`Shift` 疾跑、`Space` 跳跃、`E` 开关门/灯/电视/冰箱/洗衣机，座椅可坐下、床可睡觉，再按 `E` 或移动起身；带重力、墙体/家具碰撞、头部 bob、程序化脚步声与右手/工具模型，门扇绕铰链真实开合；锁定后自动收起侧栏与页头，场景铺满窗口，`Esc` 释放并恢复；刷新后恢复位置与朝向。
- **3D 状态门禁**：`schemaVersion: 5` + `layoutVersion` 双重校验，旧缓存、旧户型版本和损坏 JSON 自动丢弃；切换户型不携带上一个项目的门窗/灯光/冰箱/洗衣机状态。
- **智能逻辑（S 键）**：2D 放置门磁/漏水/人体、AND/OR/NOT/TIMER、灯/门锁/空调/警报共 11 种节点；从右侧输出圆点拖到另一节点左侧输入圆点建正交连线，类型错配、自环、重复边与 DFS 成环在松手前拒绝并提示闭环路径。求值用 Kahn 拓扑排序，状态写入独立 buffer，渲染层只读；门磁读 3D 门扇角度（≥60°），漏水读管网 `LEAK`，人体由按钮触发 8 秒窗口。三套模板“回家 / 漏水报警 / 节能”可一键套用后继续编辑；漏水切 `LEAK` 时警报 toast + 双脉冲音，并向当前租客线程写一条无业务副作用的系统提示。
- **租客房源报告卡**：`#/viewer?guest=1` 首屏先看报告卡，户型/逐间面积/朝向采光/家具/水电燃气/智能设备/租金七类信息全部来自同一份 `Floorplan + ListingProfile`，2D 图纸或档案变化后 computed 即时重算。技术房名转「主卧 / 次卧 / 客厅 / 厨房 / 卫生间 1、2」，与 3D 到站卡共用 `guestRoomNames()`；房间条目点击切机位并高亮该房。预算/安静/养宠三偏好只存本机 `localStorage`，匹配度 100 分制并给一句理由；预约确认由后端原子写入一条 system 线程消息，15 s 轮询回显「房东已确认」，到站卡显示报告条目与「下一站」。
- **第六批手感补强**：
  - 蓝图 ghost 实时判定落位：可放为绿框＋“房间名 · 点击放置”，压到房间为红框＋“重叠 · 换位置”，共墙不误判；光标变 `copy`。
  - 近距遮挡淡出：门板/冰箱门在 1.4 m 内自动半透（0.34），离开 1.7 m 后恢复（带滞回防抖），贴脸不再整屏糊住。
  - 脚步材质音：卫/厨瓷砖（760 Hz 低通）、木地板（470 Hz）、走廊（320 Hz）三套质感，落地另有一记。
  - 坐/睡 0.34 s 镜头过渡；座椅朝房间内部看，既不贴墙也不怼门板。
  - 睡眠是短过场：房间时间跳到次日 08:00，约 2.6 s 后自动起身；起身点会挑“不与家具重叠、且朝向前方有 1 m 以上空档”的落脚位，醒来优先朝向 2 m 以外的门窗，避免门板糊脸。
  - 洗衣机 30 s 后回执“程序完成”，冰箱/洗衣机状态都有可见后果。
  - `Viewer3DView` / `GameplayView` 改为路由级懒加载。
- **第七批：交互可达性 + 贴墙扩建**：
  - **E 的瞄准辅助**：书桌椅被书桌挡住时，准星射线落在桌面上，以前按 E 永远没反应。现在准星没命中可交互家具时，会在 2.2 m、52° 视锥内找最近的可交互家具（墙体遮挡仍会否决），HUD 提示与 E 使用同一套目标解析。
  - **起身/醒来视线**：把“门板/窗扇遮挡”计入视线评分（`viewClarity = min(墙体净空, 门窗正前方距离)`），起身落点再按“离最近门的间距”加权，醒来面向 2.1 m 外的卧室门外走廊，而不是 0.9 m 的门板。
  - **拖拽贴墙扩建**：拖房间时边线落在相邻房间 34 cm 内会自动吸齐（预览变绿并标注“贴墙”）；若该边正压着邻居的墙则直接复用那面墙（不再生成重复墙体），并在两间交接处自动开 90 cm 门。走廊自身没有墙体也能识别边界并补门。删除其中一间时，共墙只在最后一间离开后才拆除。
  - **常见户型模板**：蓝图库面板内置 5 套市面常见布局，点一下即整块落到图纸空白处，并自动生成共享墙、门洞与外墙窗：
    - 开间 · 单身公寓（套内约 26㎡，厨卫靠边）
    - 一室一厅 · 紧凑（约 51㎡，厨卫开向客厅）
    - 两室一厅 · 刚需（约 58㎡，横向走廊贯通）
    - 两室两厅 · 南北通透（约 70㎡，卧室朝北、客餐厅朝南）
    - 三室两厅 · 大家庭（约 88㎡，三卧并排 + 客餐联动）
    放入后自动全选新房间，可直接整体拖动/旋转；画布自动重新适配视图，蓝图面板自动收起。
  - **模板自带家具**：每套模板附带 10–21 件按房间摆放的家具（床、床头柜、衣柜、沙发、电视、餐桌椅、灶台、冰箱、洗手台、马桶、淋浴、洗衣机等），落图即“可住”；家具绑定所属房间，整组拖动/旋转时一起走，进 3D 可直接坐、躺、开门、用家电。
  - **追加 / 替换两种放入方式**：模板区顶部切换“追加放置”与“替换整图”。替换模式会清空当前房间、门窗与家具再从居中位置落图，适合以某套标准户型重开；误操作按 Ctrl+Z 即可整步撤销。
  - **性能与渲染节流**：2D 只在悬停目标真正变化时重绘（普通移动鼠标不再逐帧重画整张图）；3D 在 1512×900 这类大视口把 DPR 上限从 2 降到 1.5（像素量约 −44%），标签页隐藏时暂停渲染与门扇补间，近距门板淡化按相机位移去重并复用采样向量。
- **第八批：摆放判断、租客参观与本地模型对话**：
  - **家具正面朝向**：家具正面统一为图纸 +Y（南），2D 放置时实时显示「朝南 / 朝西南」八方位与半透明正面扇面；绿=可放、橙=建议调整、红=悬空/被挡。电视↔沙发、椅子↔桌、床头/沙发背/衣柜贴墙全部带判断，必要时给一键「转 N°」。
  - **一键布置**：按房间功能生成基础套系（卧室床+床头柜+衣柜、客厅沙发+电视+茶几+椅、厨房灶台/水槽/冰箱同线、卫浴马桶+洗手台+淋浴、书房书桌+椅+灯），沿墙 6 cm 步进避门洞与重叠；只处理空房间，不覆盖手工布置。
  - **租客参观与预约**：户型页「分享看房」复制 `#/viewer?guest=1` 链接；租客只读进入，看到按面积/门窗/家具统计的房间清单（技术名自动推断成「卧室 1 / 卫生间 2」），可约周六上午、周六下午或工作日晚间，记录写入 `localStorage`。
  - **3–5 分钟复刻路径**：拖房间 → 一键布置 → 分享看房，三步收敛；页头保留「一键布置」「分享看房」常驻入口。
  - **对话辅助**：租客消息自动识别房租/报修/看房/设施/议价/合同/噪音七类意图，给出三条房东话术；上下文只带最近 8 条，早前内容压成 ≤220 字事实摘要。
  - **本地 qwen 代写**：后端 `/api/v1/chat/tenant-reply` 支持 `landlord_draft` / `tenant_reply` 两种模式；默认 `qwen2.5:3b`（约 3 s），`qwen2.5:7b` 留作离线高质量对照。手机号/微信/联系方式/电话联系/支付宝/答非所问会被 `RISK_PATTERN` + 意图守卫拦回规则话术。
  - **实测**：`qwen2.5:3b` 七场景 14 轮成功率 **92.9%**、平均 **3.0 s**（P95 3.3 s）、站外联系方式风险 0；`qwen2.5:7b` 质量接近但热态 8–11 s，`qwen2.5:0.5b` 仅 4–5 s 且多轮易跑题。报告见 `backend/reports/chat-loop-*.md`。
- **第九批：底图描摹、预约进待办、导览折叠**：
  - **户型图底图描摹**：户型页「描图」上传 PNG/JPG（最长边压到 1800 px，存本机 `localStorage`，不进版本 JSON），自动铺成半透明底图；支持 5–90% 透明度、±10% 缩放、10 cm 方向微调、适应图纸、隐藏/移除。房间、墙、门窗绘制在底图之上，描完隐藏即可验收。
  - **预约落后端**：新增 `tour_bookings` 表与 `/api/v1/tour-bookings`（时段余量、创建、房东列表、确认/取消）。每时段容量 2，同称呼防重复，满员 409 `TOUR_SLOT_FULL`；租客提交即时进入房东「看房预约」待办，确认/释放时段即改状态。
  - **参观面板折叠 + 导览入口**：租客面板可收成 232 px 悬浮胶囊（不再压住房间 tab），展开态有「进入第一人称导览」和三个推荐停留点；点击「进屋走一圈」直接切 walkthrough，点画面锁定鼠标后用 WASD。
- **第十批：描图手势、墙线闭合、预约回显、到站提示**：
  - **底图直接拖 + 两点校准**：描图栏切「画布拖动」后左键整张拖底图、滚轮以光标为锚点缩放；「两点校准」在图纸上点 A/B，填真实米数后按 A 点锚定重算比例。拖动/缩放只改本机 `localStorage`，220 ms 防抖，不写版本 JSON。
  - **外墙自动闭合**：4 段横平竖直、端点接上的未归属墙，点页头「闭合墙线」自动生成房间并复用原墙 id；容差 3 cm、最小边 160 cm、一次最多 12 间，已有房间覆盖会拒绝。2D 墙段可继续手动加门。
  - **租客预约状态回显**：新增 `GET /tour-bookings/{id}`。参观页提交后显示「待房东确认」，每 15 s 轮询；房东确认后变「房东已确认」并给一句碰面提示，取消后可重新选时段。预约号存本机，刷新仍能回显。
  - **第一人称到站提示**：走进客厅/卧室/厨房/卫生间/走廊/阳台/书房时，顶部弹 3.6 s 到站卡，按家具推断房间功能并给一条验收提示（采光、床宽、灶台动线等）；离开再进会重新提示。
- **第十一批：房源档案、半自动户型逆向、完整度评分**：
  - **房源档案**：新增 `listing_profiles` 表与 `GET/PUT /api/v1/listings/{layout_id}`。一份户型对应一份档案，金额全用整数分；GET 无档案返回空字段默认 200，未知户型 404，非法朝向 422。户型页「房源档案」抽屉可填标题、地址、月租、押金、水电气费率、朝向、楼层、封面快照与备注；字段留空只提示不报错，保存后刷新可回读。
  - **识别墙线**：上传底图后，可在描图栏点「识别墙线」。浏览器端做灰度 + Sobel 边缘、横竖长直段扫描、平行线合并与 50 cm 模数吸附，输出最多 24 段橙色候选；候选必须逐段点选或全选后「生成墙体」，不会自动全盘落墙。画布直接点击候选线也可切换选中。
  - **房间语义**：闭合墙线后在一次 commit 内推断每间房的功能与名称（主卧/次卧/客厅/厨房/卫生间/书房/走廊），家具强信号优先，其次邻接湿区/厨房，再按面积与长宽比；右侧弹 `--sage-soft` 确认条，可改可收起，不强制接受。推断是纯函数 `inferRoomSemantics(room, neighbors, furniture)`。
  - **房源完整度**：PLAN HEALTH 新增 X/100，五项固定权重：功能标注 20、家具套系 25、水电燃气 25、采光与朝向 15、档案字段 15。每项可展开看缺什么，点击直接定位到房间或档案字段；分数由 `computeListingCompleteness(layout, profile)` 实时计算，不写死。

- **第十二批：真实水电燃气管网**：
  - **领域模型与 v5 迁移**：`Floorplan.utility = { points, routes }`，点位 `water_in / water_out / electric / gas`，管线 `water / drain / electric / gas`，状态 `OK / LEAK / BROKEN`。`schemaVersion` 升到 5；前端 `migrateFloorplan` 与后端读库都把 `0–4` 旧数据补空 `utility` 后升 5，未知大于 5 的版本拒绝载入，旧缓存被门禁丢弃。
  - **2D 管线工具**：工具栏第 8 个工具「管线」或 `U` 快捷键进入，先选给水/排水/电/燃气再在房间内落点。落点 50 cm 吸附、墙体内禁落；同类 600 cm 内的最近未连点自动正交连线，`orthoToolRoute` 在 L 形/Z 形候选中按路径长度、穿门洞、穿墙体打分择优，墙与门洞留 12 cm 净空。
  - **管线属性**：点选点位可改名，点选管段可切 `OK / LEAK / BROKEN`；LEAK/BROKEN 在属性面板给出报修建议，状态修改与落点、接线均入 undo 栈。
  - **3D 管网**：`CatmullRomCurve3 + TubeGeometry`，管径 4 cm、离地 16 cm；同类型 OK 管线合并几何，程序化箭头纹理沿管长流动（`offset.x -= dt * 0.35`）。LEAK 切红并按 1.2 Hz / 50% 占空比闪烁、停流；BROKEN 从中点断开并放 8 cm 红球断点。管线独立于 `root`，用 JSON 指纹置脏、帧末批量重建，拖动相机不重建几何。
  - **覆盖计算**：并查集按类型求连通分量，只有“至少一条非 BROKEN 管线”的组件才算覆盖房间；完整度原“水电燃气点位 25 分”改为“管线覆盖 25 分”（给排水 9 / 供电 8 / 燃气 8），存在 LEAK/BROKEN 时该类型覆盖乘 0.65。
  - **窄屏修正**：547×567 切换时若画布尺寸剧变或跨 760 px 断点，2D 自动重新 `fitView`，并把 workspace 改为 `overflow: clip`、工具栏在低高度下独立滚动，避免按钮聚焦把画布顶出视口。

- **第十四批：租客看房决策**：
  - **报告卡单一数据源**：新增 `engine/listing/report.ts`，`buildListingReport(plan, profile)` 从同一份户型与档案派生七类信息；Vue 用 computed，改图纸/档案即刷新。技术房名经 `guestRoomNames()` 统一成「主卧 / 次卧 / 客厅 / 厨房 / 卫生间 1、2」，3D 到站卡复用同一套。
  - **三偏好匹配**：预算区间、安静（临街/朝向）、养宠三项 40/30/30 计分，档案缺字段给中性分与原因；偏好仅写 `localStorage`，不上后端、不收集手机号。`ListingProfile` 暂无宠物字段，当前从标题/备注关键词启发式推断。
  - **报告卡 UI**：`GuestListingReport.vue` 用 `--surface-raised`、圆角 14、内边距 20、卡间距 12；匹配环 6 px 圆头、`--score-good/warn/bad`；预约 CTA 高 44 px 全圆角；房间条目 hover 抬升 2 px；内联 SVG、无 emoji、30 ms stagger；547 宽单列无横向溢出。
  - **3D 定位与到站**：`SceneViewer.focusRoom()` 只移相机与染色地面，不重建几何；报告条目点击关层、切 birdseye、待 preset watcher 落定后聚焦，避免被拉回全景。到站卡增加采光/面积/家具/窗数与「下一站」，在保持第一人称时跳到下个推荐点。
  - **预约闭环补全**：`PATCH /tour-bookings/{id}` 在 `PENDING→CONFIRMED` 时原子写一条 `sender=system` 线程消息，正文含时段，meta 无业务副作用；响应新增 `notifiedThreadId/systemMessageId`，重复确认不刷屏。租客 15 s 轮询同时刷新余量；外部伪造 system 与跨租客仍 403。

- **第十五批：经营决策最小闭环**：
  - **领域与结算**：新增 `decision_economy / rental_applicants / decision_events` 三表、`services/decisions.py` 与 `/api/v1/decisions/*` 四路由；试营业现金 ¥3,000、日固定 ¥1,200，现金 `<0` 触发 `F / completed / nextDay=null`，中途接入会补记已过去日成本。
  - **定价→候选**：按 `面积 × 80 元/㎡·月` 算市场价，挂牌价决定需求分、候选人数、成交天数和市场结论；候选预算是市场价系数，挂牌超预算会降薪签约或直接拒绝。
  - **单选入住**：接受后原子创建 `tenant-app-*`、线程、system 入住消息、CHARGE/PAYMENT 账本，现金增加首月租金，其余候选置 REJECTED；重复接受与拒绝候选分别 409。
  - **每日二选一**：3 天分别出现厨房反味 / 深夜噪音 / 热水器忽冷忽热，A 花钱保信任、B 省钱掉信任，现金与信任同事务落账；结算用 `decisionRecap` 给出“如果当初”的现金/信任差。
  - **决策 UI**：`GameplayView` 顶部新增 `DecisionBar` 与 `DecisionDialog`，定价、候选、事件、现金四块一屏；`DaySettlementDialog` 增加失败态、期末现金、加分/罚分与事件复盘。内联 SVG、无 emoji、无紫蓝渐变，1440/547 均无横向溢出。

- 窄屏（≤ 900 px）全局侧栏收为 72 px 图标轨；2D 属性面板变右侧抽屉，3D 日光卡/机位 dock 收紧，547 × 567 下无横向溢出。
- 纠纷案卷：证据 + 现场快照 + 报修归集，记录 `COMPROMISE / TENANT_WIN / LANDLORD_WIN / WITHDRAWN` 调解决定并更新租客关系。
- 写接口身份边界：`system` 外部伪造 403，租客不能携带 effects/非文本 kind，跨租客请求头 403；消息/报修 `clientRequestId` 幂等。
- 证据链并发：`BEGIN IMMEDIATE` + `(thread_id, previous_hash)` 唯一索引防分叉；`verify_chain()` 重新绑定当前正文字段，篡改后校验失败。
- 导出 JSON：canonical JSON 的 SHA-256 + 实际响应字节 SHA-256，`Content-Disposition` 附件下载。

## 目录

```text
landlord-sandbox/
├─ frontend/
│  ├─ src/
│  │  ├─ api/client.ts                  # 薄 API 客户端，统一 ApiError
│  │  ├─ components/
│  │  │  ├─ floorplan/                  # Canvas、工具栏、属性检查器、业务标签
│  │  │  ├─ gameplay/                   # 租客、对话、账本、任务条、案卷、维修派单
│  │  │  ├─ ui/                         # 侧栏、页头、图标、反馈层
│  │  │  └─ viewer/                        # ViewerStage + GuestListingReport 报告卡
│  │  ├─ data/floorplan.starter.json    # 前端兜底种子
│  │  ├─ engine/
│  │  │  ├─ floorplan/                  # 纯 TS：几何/操作/命中/历史/校验/合并/渲染
│  │  │  ├─ listing/                    # 租客报告派生与偏好匹配纯函数
│  │  │  └─ viewer3d/                   # 纯 TS + Three.js 隔离层、现场快照
│  │  ├─ modules/gameplay/              # 监控决策、状态机、展示器、回复、导出
│  │  ├─ stores/                        # Pinia：floorplan / gameplay / viewer / operations / feedback / tours
│  │  ├─ styles/                        # design tokens 与全局基础样式
│  │  ├─ types.ts                       # 前后端共享领域模型
│  │  └─ views/                         # 三个页面
│  ├─ src/__tests__/                    # Vitest，17 文件 149 项
│  ├─ e2e/viewer-smoke.mjs              # Playwright 冒烟（3D 漫游 / 路由 / 547 宽 / 2D 建房）
│  ├─ e2e/fifth-smoke.mjs               # 2D 框选/蓝图/碰撞 + 冰箱与座椅第一人称互动
│  └─ vite.config.ts
├─ backend/
│  ├─ app/
│  │  ├─ main.py                        # FastAPI 工厂、CORS、lifespan
│  │  ├─ schemas.py                     # Pydantic v2 camelCase 契约
│  │  ├─ db.py                          # SQLite schema、迁移与演示种子
│  │  ├─ moderation.py                  # 监控规则与截断/阻断决策
│  │  ├─ routers/{layouts,gameplay,operations,tours,listings}.py
│  │  └─ services/{layouts,serializers,evidence,sla,relations,operations,tour_slots}.py
│  ├─ tests/                           # pytest，56 项（含经营决策 6 项、预约确认消息与身份边界）
│  ├─ data/landlord.db                  # 运行时生成，不提交
│  └─ requirements.txt
├─ shared/floorplan.starter.json        # 演示户型源文件（含 7 房间 / 42 家具）
├─ docs/
│  ├─ API.md
│  ├─ ARCHITECTURE.md
│  ├─ MIGRATION_CHECKLIST.md
│  └─ screenshots/
└─ scripts/
```

## 数据与核心规则

| 项目 | 规则 |
| --- | --- |
| 单位 | 全部为 cm；租金为「分」整数 `monthlyRentCents` |
| 画布 | 2000 × 2000 cm，`snap = 50` |
| 尺寸 | 墙厚 16 cm，门宽 90 cm，窗宽 120 cm，墙高 280 cm，屋顶厚 12 cm |
| 开口 | `offset` 表示沿墙起点到开口中心线的距离；保存前 clamp 至 `[w/2, length-w/2]` |
| 房间 | 最小 100 × 100 cm；矩形生成 4 面墙，`room.wallIds` 保留引用；`functionType` 驱动家具规则 |
| 管线 | 落点 50 cm 吸附、墙内禁落；正交连线留 12 cm 墙/门净空，自动连接范围 600 cm；3D 管径 4 cm、离地 16 cm |
| 家具 | `(x, y)` 为矩形中心；`width × height` 为平面尺寸；旋转 0–359°；50 cm 吸附；墙体挂载类不参与地面硬重叠 |
| 规则 | 灶台非厨房 `error`；卫浴设施非卫浴 `warning`；越界 `error`；45% 硬重叠 / 15% 软重叠阈值 |
| 命中 | `comment > door/window > furniture > wall > room`，同层级取最近距离 |
| 历史 | 快照式 Undo/Redo，最多 60 步 |
| 版本 | `PUT` 携带客户端 `version`；服务端版本不同返回 409 |
| 消息 | 仅追加；RETAIN/FLAG 保留原文，TRUNCATE/BLOCK 对外只返回占位符，原文封存在证据包 |
| 监控 | 截断阈值 40、阻断阈值 75；高风险消息不执行收租/报修 effects |
| 证据 | 每条证据含 `previousHash → 创建 → 消息快照 → 封存 → headHash` 的 SHA-256 链 |
| 报修 | `PENDING → IN_PROGRESS → RESOLVED`，不可跳级、不可回退 |
| 任务 | 3 日 × 3 项；完成状态由后端业务事实评估，失败任务在结算时扣信任、增焦虑 |
| 结算 | 单事务冻结任务、计算分数/等级、写入唯一 `day` 结算并推进 `day`；重复结算已结算日返回快照，非当前天返回 409 |
| 账本 | 只追加；`CHARGE / PAYMENT / REMINDER / ADJUSTMENT`；`(tenant_id, period, entry_type)` 唯一索引防重复 |
| SLA | `HIGH=4h / MEDIUM=24h / LOW=72h`；`DUE_SOON` 阈值 4h；完结写实际费用与处理说明 |
| 快照 | PNG data URL ≤ 2.5 MB；服务端校验 base64 并计算图片 SHA-256；记录机位/光照/房间/租客 |
| 案卷 | 关联证据与快照；决定 `COMPROMISE / TENANT_WIN / LANDLORD_WIN / WITHDRAWN`，结案后不可重复结案 |
| 导出 | `SHA-256(canonical JSON excluding integrity)`；十六进制小写摘要 |

### 409 合并策略

冲突响应包含服务端最新完整户型。前端按稳定 ID 做确定性合并：

1. 以本地数据为基准；
2. 吸收服务端新增的房间、墙、门窗、家具、留言与空间功能；
3. 同 ID 冲突保留本地版本，并在 UI 明示「本地优先」；
4. 统计因墙 ID 变化而失去挂载墙体的开口，提示用户复查；
5. 用户可刷新采用服务端版本，或确认后以新版本重新保存。

这不是伪装的「无损自动合并」，而是可解释、可复现的迁移策略。生产系统应改为对象级 patch 或 CRDT，并保留审计。

## 测试与构建

```powershell
# 前端类型检查 + 生产构建
npm --prefix .\frontend run typecheck
npm --prefix .\frontend run build

# 前端单测
npm --prefix .\frontend run test

# 3D / 窄屏 / 2D 建房 Playwright 冒烟（需本机 Chrome 与已启动的 5173）
npm --prefix .\frontend run test:e2e

# 后端测试
cd .\backend
.\.venv\Scripts\python.exe -m pytest -q
```

当前结果：

- `vue-tsc --noEmit`：通过
- `vite build`：通过（143 modules；首包 `index` 974.18 kB / gzip 288.66 kB；`Viewer3DView` 62.23 kB / gzip 22.85 kB；`GameplayView` 84.46 kB / gzip 29.48 kB）
- Vitest：17 个文件、149 项通过（新增房源报告同源/房名 6 项、偏好匹配 3 项；原有智能、管线、户型测试全绿）
- Playwright：`test:e2e` 通过（`viewer-smoke` + `fifth-smoke`）；第十批 `_tenth-verify.mjs` 8/8；试玩硬伤整改 `_review-verify.mjs` 22/22；房源档案/逆向 `_feature-verify.mjs` 16/16；管网 `_eleventh-verify.mjs` 10/10；智能 `_smart-verify.mjs` 16/16；租客报告 `_twelfth-verify.mjs` 33/33；`_verify-listing-report.mjs` 40/40；本批经营决策 `_decision-verify.mjs` 13/13（定价 3→4 候选、接受 1 人、事件落账、现金 6,600→4,800、复盘、名录回显、1440 无溢出），失败态 `_decision-failure.mjs` 10/10（透支转负、F 级失败弹窗、加分/罚分、547 双宽无溢出）
- pytest：56 项通过（新增经营决策 6 项：市场公式/高租金候选拒绝/签约租客+账本+现金/拒绝候选 409/事件幂等+复盘/三日透支 F；原 50 项全绿）
- 页面截图：1512 × 900 三页 + 第一人称室内动线 + 547 × 567 三页 + 第五/六批框选、蓝图 ghost 绿/红、家具互动、坐姿、起身走动、门板近距淡出（71/72）、睡眠过场（79，`?sleepHold=1`）、书桌椅 E 坐下/起身（85/86）、醒来门外走廊（87）、贴墙扩建绿框预览（88）与自动补门结果（89）、常见户型模板库（90）与整块落图（91）、移动端模板浮层（92）与移动端落图（93）、追加/替换模式（94）、带家具落图（95）、带家具的 3D 鸟瞰（96）；房源档案（118）、墙线候选（119/120）、完整度（121）、语义确认（122）、547 抽屉（123）；本批决策条（140）、决策台（141）、改价候选（142）、签约后（143）、事件复盘（144）、名录回显（145）、现金转负（146）、失败结算（147）、547 决策台（148）均已视觉检查
- 真实浏览器链路：蓝图 ghost 绿/红、单房间拖动碰撞回滚、蓝图存取与连续放置、冰箱开门、洗衣机启动、门扇绕铰链开合、半墙剖切、椅子坐下→起身行走、床上睡觉→自动醒来→起身行走、拖拽贴墙扩建（贴合 + 自动补门）、预设户型落图（7 间房 + 6 扇门 + 5 窗）、替换整图（8 间房 + 21 件家具 + 7 扇门，Ctrl+Z 恢复原户型）均已验证

> QA 开关：漫游页加 `?sleepHold=1`（仅 DEV 生效）可让睡眠过场停留不自动醒来，便于慢速渲染环境截图；生产构建不会包含该分支。2D 页 DEV 下暴露 `window.__floorplanView()` / `__floorplanRooms()` / `__floorplanDoors()`，用于把厘米坐标换成画布像素并核对共墙与门，生产同样被摇树掉。

## 接口文档

完整契约、错误码、请求/响应示例见 [`docs/API.md`](docs/API.md)。

## 已知边界

- 原型默认单机房东视角，身份校验是轻量请求头边界：`sender=system` 永久 403，租客不能携带 `effects`，跨租客操作会被拒绝；生产仍需接入真实登录会话与租户令牌。
- 报修 `roomId` 与租客档案不一致时仍会生成工单并自动留存 `REPAIR_CONFLICT` 证据；描述命中 `BLOCK/TRUNCATE` 时不会生成工单，只返回 422 + 证据 ID。生产是否直接拒绝房间不匹配，需要业务确认。
- 证据链 SHA-256 只能证明内部一致性与当前字段未被静默改写，不等同于法律存证、第三方时间戳或公证；生产需外部存证/时间戳服务。
- 三份户型种子 JSON 需同步：`shared/`、`frontend/src/data/`、`backend/app/data/`，当前由 `scripts/extend_starter_floorplan.py` 统一扩展；管网批次后三份均为 `schemaVersion=5`。
- 管网状态目前是演示级：LEAK/BROKEN 只改可视与完整度，不会自动生成租客报修工单；管线连通是原型级并查集，不含真实水力/电气负载计算。
- 409 合并是「本地优先」的确定性策略，不保证几何无损。
- 桌面端优先；经营页在 ≤900 px 改为纵向堆叠、主区可滚动，户型与 3D 页仍未做完整窄屏重排。
- 3D 家具与厨卫设施是低多边形演示级图元，不含真实材质库、碰撞与户型级 LOD；坐卧、冰箱/洗衣机、门扇开合是演示级程序动画，不是物理仿真。
- 2D 框选按房间/家具中心命中，墙体和单个门窗仍走点选；整组拖动只移动房间 `wallIds` 内的墙，跨房间共享墙需要用户复查接缝。
- 3D 快照存 SQLite data URL，适合演示与单机归档；生产应转对象存储并只保留摘要与受控访问 URL。
- 监控规则是启发式正则，存在误报/漏报；纯证据链证明内容未被篡改，但不等于法律意义上的电子签名。
- 经营任务、账本、SLA 与案卷均无账号级授权；演示为单房东、合成数据，不能直接对外开放。
- SQLite 适用于原型和单实例；多实例部署需切换 PostgreSQL/MySQL 并改原子版本更新。
- 本地 qwen 只在单机 ollama 上验证：3b 热态约 3 s、七场景 92.9% 命中；7b 更稳但 8–11 s，0.5b 快但多轮易跑题。生产仍应换托管推理与流式输出。
- 参观预约已落后端与房东待办，租客侧 15 s 轮询回显，确认后自动写一条 system 线程消息；底图只存浏览器本机，换设备需重新上传。
- 经营决策当前是单局 3 日闭环：市场价只按面积做相对比较，候选模板固定 4 人，签约房号默认 `B-202`，尚无跨局成长、真实市场供需和多租客事件分流；现金与信任是演示级整数分，不替代真实财务模型。
- 参观页的房间功能靠家具推断，空房间只能显示「待布置」；正式房源应由房东在 2D 里标注功能与朝向。

## 设计与迁移

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)：模块边界、2D/3D 算法、玩法状态机、后端事务。
- [`docs/MIGRATION_CHECKLIST.md`](docs/MIGRATION_CHECKLIST.md)：迁入现有智慧租房系统的分阶段检查清单。

