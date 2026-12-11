# 房东模拟器 · 创新优化开发提示词包（交付给 DeepSeek 执行）

> 用法：本文件共 5 个“可复制提示词块”。**每一块都能单独复制进一个新对话**。
> 强烈建议：**每次对话先贴【块 0 全局底座】+【块 A 美术总规范】，再贴你要做的那个批次**。不要让 DeepSeek 一次读完所有批次——它会漏做。
> 美术部分已写到“照抄即可”的颗粒度，DeepSeek 不需要也不允许自行发挥审美。

---

## 目录

- 块 0：全局上下文底座（每次对话必带）
- 块 A：美术资产总规范（每次涉及 UI/3D 必带，含素材生成策略）
- 批次 1：地基修复（试玩发现的 P0/P1，必做）
- 批次 2：房东“还原真实房源”——户型逆向 + 房源档案
- 批次 3：水电燃气管线可视化（借鉴《城市：天际线》《明日方舟：终末地》）
- 批次 4：智能家居联动（借鉴《废品机械师》连线控制）
- 批次 5：租客“看房前了解”体验（核心目标 2）
- 附：四款游戏机制 → 本游戏映射表 / 总验收清单

---

# 块 0 · 全局上下文底座（每次对话最前面粘贴）

````text
你是一名资深 Vue 3 + TypeScript + Three.js 游戏工程师。现在要为一款已存在的网页原型《房东模拟器：户型与租客沙盒》做增量开发。请先阅读并严格遵守以下全部约束，再动手写代码。禁止跳过约束。

【项目现状】
- 前端：Vue 3 + TypeScript + Pinia + Canvas 2D + Three.js 0.174 + Vite 6，路径 frontend/src/。
- 后端：FastAPI + Pydantic v2 + SQLite，路径 backend/，监听 127.0.0.1:8000；前端 5173，Vite 已把 /api 代理到 8000。
- 三个页面：#/floorplan（户型工坊）、#/viewer（3D 漫游）、#/gameplay（租客事务所）。
- 服务当前已在运行，你可以直接用浏览器/接口验证；不要另起端口。

【已有能力，禁止重复造轮子】
- 2D 户型：矩形房间+四面联动墙、单段墙、50cm 吸附、门/窗放置、家具拖动/旋转、框选批量、蓝图库、5 套户型模板、描图（底图上传+拖动+缩放+两点校准）、墙线闭合成房间、Undo/Redo(60 步)、乐观锁保存(v+version)+409 合并弹窗。
- 3D 漫游：五档机位、全墙/半墙/无墙三态、太阳高度角联动、右键互动菜单(门窗/灯/电视/灶台/冰箱/洗衣机)、第一人称 Pointer Lock+WASD+坐卧、现场快照(PNG+SHA-256)、状态门禁(schemaVersion=4)。
- 租客经营：4 位租客、对话追加、内容监控(40 截断/75 阻断)、报修状态机、账本、3 日试营业+每日任务+日终结算、纠纷证据链(SHA-256+脱敏+raw 授权)、租客只读看房(#/viewer?guest=1)、预约看房(/api/v1/tour-bookings，每时段容量 2)。

【数据模型：所有功能必须建立在这份唯一真相之上】
- 全部领域类型在 frontend/src/types.ts，坐标单位为厘米(cm)。
- 户型 Floorplan = { schemaVersion, id, name, version, canvas:{width,height,snap}, rooms:Room[], walls:Wall[], doors:Door[], windows:WindowOpening[], furniture:Furniture[], comments:FloorComment[], updatedAt }。
- Room = { id, name, x, y, width, height, color, wallIds, functionType?: 'living'|'bedroom'|'kitchen'|'toilet'|'bathroom'|'corridor'|'balcony'|'study'|'other' }。
- Furniture = { id, type, name, x, y(矩形中心), width, height, rotation(度,顺时针), color?, roomId?, wallId? }。
- Tenant = { id, name, role:'tenant'|'prospect', roomId, roomLabel, monthlyRentCents, rentStatus, trustScore, anxietyScore, satisfactionScore, mood }。
- TourBooking = { id, layoutId, layoutName, slot, name, note, status:'PENDING'|'CONFIRMED'|'CANCELLED', createdAt, updatedAt }。
- 后端新增表结构请沿用现有风格：稳定字符串 id、created_at/updated_at ISO 字符串、金额用 cents 整数。

【硬性技术约束（违反即返工）】
1. 单一数据源：2D 画布、3D 视口、房源卡、管线视图、租客看房页必须全部从同一份 Floorplan JSON 派生。3D 坐标是派生量，禁止把 3D 拾取结果反向写回领域模型而不经过 store action。
2. 一切修改走 Pinia store 的 action + 命令模式，纳入现有 undo/redo 栈；禁止在组件里直接改 store 内部状态。
3. 禁止硬编码 localhost / 端口 / IP / 密钥。API 地址统一走现有 api/client.ts 与 VITE_API_BASE。
4. 禁止静默吞错：任何 catch 必须给用户可见回执(toast)或写入日志。
5. 禁止伪造 API 数据：演示数据只能来自后端 seed 或真实接口。
6. 代码注释用中文；演示向代码每个关键操作 ≤3 行并附行内注释。
7. 性能底线：新增几何优先用 InstancedMesh 或 BufferGeometryUtils.mergeGeometries；脏标记+帧末批量重建；禁止每帧重建全部几何。标签页隐藏时暂停渲染。
8. 窄屏 547×567 与大视口 1512×900 均不得出现横向溢出；控制台零 error；接口零非预期 4xx/5xx。
9. 原型定位是验证交互与数据契约，不要引入大型游戏引擎，不要做生产级账号/支付。

【两个核心目标——所有改动都要能回答“它服务了哪个目标”】
- 目标 G1 房东“还原租房”：房东能把现实中自己的房子（户型图、真实水电点位、家具软装、智能设备）在沙盒里还原成一个可分享的房源。
- 目标 G2 租客“看房前了解”：租客拿到分享链接后，在看房前就能看懂这套房（房间清单、采光朝向、家具、租金押付、水电、智能设备、3D 导览），并完成预约且能看到房东确认。

【你每个批次的输出格式（必须严格遵守）】
1) 先用 5 行说明：状态 / 本批次做了什么 / 修改了哪些文件(列全路径) / 风险 / 回退方式。
2) 再给“改动清单”表格：文件 | 改动点 | 对应验收项编号。
3) 再给完整代码（新增文件给全文，修改文件给 diff 片段并标明插入位置）。
4) 最后给“验证命令”：逐条可复制的 node --check / JSON 解析 / 接口 curl / 浏览器操作路径。
5) 不要写“已完成”“你可以试试”这类空话；用证据说话。现在等待我给出具体批次任务。
````

---

# 块 A · 美术资产总规范（每次涉及 UI/3D 必带）

````text
你现在的审美自由度为零。本项目已有一套克制的暖色设计语言，你的任务是“照抄并扩展”，不是“重新设计”。以下规范是唯一真相，逐条执行。凡是你想用但这里没写的风格（渐变、霓虹、玻璃拟态堆砌、emoji 图标等），一律禁止。

【A1 视觉定调——用一句话锚定】
温暖写实 + 轻拟物的房产编辑工具。参考三者的交集：《模拟人生4》建造模式的清爽可读、Airbnb 房源卡的信息层次、Notion 的克制排版。禁止赛博朋克、禁止暗黑 UI、禁止科技蓝紫渐变。

【A2 色板：在现有 frontend/src/styles/tokens.css 之上扩展，不许推翻】
现有 token 必须保留：--ink #18231e、--paper #f0ede4、--panel #faf8f1、--accent #e4623f(朱陶土)、--sage #5d7b68、--sage-deep #345444、--amber #c38a31、--blue #4f7d87、--danger #b74935、--sidebar #17241e。
新增 token（写进 tokens.css，全部使用 CSS 变量，禁止散落硬编码色值）：
- --surface-sunken #e9e5da（凹陷底）
- --surface-raised #fffdf7（浮起卡）
- --text-muted #758077、--text-faint #a7aea7
- --line #ddd8cb、--line-strong #c9c3b4
- 管线色（新增，水/电/气三态必须唯一）：--pipe-water #4fa3d1、--pipe-water-glow #7cc4e8、--pipe-electric #e3b23c、--pipe-electric-glow #f2d06b、--pipe-gas #e07a3f、--pipe-drain #6e8b84。
- 房源评分色：--score-good #4f8a6b、--score-warn #c38a31、--score-bad #b74935。
禁止出现：纯黑 #000000、纯白 #ffffff、任何紫色、任何“#6a5cff → #00d4ff”式渐变。

【A3 字体与排版】
- 字体栈沿用 tokens.css 的 --font-sans / --font-display / --font-serif / --font-mono，禁止引入 Google Fonts CDN（离线可用是底线）。
- 字号阶梯（px/font-weight/行高）：展示标题 34/700/1.15；区块标题 18/650/1.3；卡片标题 15/600/1.4；正文 13/400/1.6；辅助 11/400/1.4；数字与坐标用 --font-mono 12/500/1.4。
- 中文正文行高不得低于 1.55；字重只用 400/500/600/700 四档。

【A4 间距 / 圆角 / 阴影】
- 8px 栅格：4/8/12/16/20/24/32/40。卡片内边距 16 或 20；区块间距 24；页面边距 32（窄屏 16）。
- 圆角：标签 7px、按钮 10px、卡片 14px、大面板 20px。禁止圆角 > 20px，禁止“胶囊滥用”（只有状态徽章和主 CTA 可用全圆角）。
- 阴影只用两级：--shadow-soft 0 18px 50px rgba(36,50,42,.08) 与 --shadow-card 0 24px 70px rgba(31,43,36,.11)。禁止双层叠加阴影、禁止彩色阴影、阴影透明度不得超过 .12。

【A5 图标系统——绝对禁止 emoji】
- 全部图标为内联 SVG（沿用 src/components/ui/AppIcon.vue 的注册方式），24×24 viewBox，stroke=currentColor，stroke-width=1.6，stroke-linecap=round，stroke-linejoin=round，fill=none。
- 线性风格，不用面性填充块；同一组图标视觉重量必须一致（相同的 1.6 描边与相同的留白）。
- 需要新增的图标至少包括：房源档案、户型图上传、水管、电缆、燃气、传感器、逻辑门、执行器、看房预约、房源报告、采光、朝向、家具清单、智能联动、评分星级。每个图标用 2–4 条路径画完，不要堆细节。
- 禁止用 ⭐🏠💡🔧📱⚡💧 等任何 emoji 或字符当图标。

【A6 3D 材质参数（Three.js，直接填进 MeshStandardMaterial / MeshPhysicalMaterial）】
- 墙面乳胶漆：color #F2EDE2, roughness .92, metalness 0。
- 木地板：color #C9A87C, roughness .65, metalness 0，用程序化条纹 CanvasTexture 做木纹（见 A9）。
- 厨卫瓷砖：color #DCE3E2, roughness .28, metalness .02。
- 布艺沙发/床品：color #8FA394(鼠尾草布)/#D8C7B0(米色布), roughness .98, metalness 0。
- 木质家具：color #B98D5A, roughness .55, metalness 0。
- 金属（家电/龙头/门把）：color #B8BFBC, roughness .3, metalness .75。
- 玻璃窗：color #DCEAEA, transmission .85, roughness .08, ior 1.45, thickness .5（用 MeshPhysicalMaterial）。
- 管线材质：在 A2 管线色基础上 emissive 同色、emissiveIntensity .35、roughness .35、metalness .1；用 TubeGeometry + 沿管长平铺的流动纹理，texture.offset.x 每帧 -= dt*.35。

【A7 光照与色调映射】
- renderer.toneMapping = ACESFilmicToneMapping；toneMappingExposure = 1.05；outputColorSpace = SRGBColorSpace。
- 阴影 PCFSoftShadowMap；主光 shadow.mapSize 2048、shadow.radius 3、shadow.bias -0.0005。
- 半球光：sky #DCE6E4 / ground #B7A98E / intensity .6。
- 太阳平行光 intensity 2.2，色温随高度角：正午 #FFF6E8、黄昏 #FFD2A0、清晨 #FFE3C0（用现有 sunlight.ts 的 anglesForTime 插值）。
- 室内灯点光：color #FFD9A0(约 3000K)，intensity 8，distance 400（场景单位 cm，按实际比例缩放），decay 2。
- 禁止后期泛光 Bloom 全屏铺满；发光只在管线与灯具局部（用 emissive 而非 postprocess）。

【A8 动效曲线与时长】
- 微交互(hover/按钮)：140ms cubic-bezier(.2,.8,.2,1)。
- 面板/抽屉进出：220ms cubic-bezier(.2,.7,.2,1)。
- 3D 相机预设切换：320ms ease-in-out，位置与朝向同时插值。
- 房源卡条目入场：按序 stagger 30ms，位移 6px + 淡入。
- 情绪气泡：上浮 6px + 淡入 200ms，2.4s 后淡出。
- 管线流动：offset.x 每秒 -0.35。所有动效必须可被 prefers-reduced-motion 关闭。

【A9 素材生成策略——关键：不依赖外链图片】
本机 DeepSeek 无法生成位图，因此所有美术素材必须“代码可生成”或“内联 SVG”：
- 木纹/布纹/瓷砖：用离屏 Canvas 程序化生成（value noise + 条纹），封装成 createWoodTexture()/createFabricTexture()/createTileTexture()，生成的 CanvasTexture 缓存复用。
- 图标：内联 SVG（A5）。
- 房源卡封面图：复用现有 3D 快照的 dataURL（已有 SHA-256 能力），禁止外链图床。
- 若确实需要一张位图贴图（可选，非必须），只使用下面这种精确 prompt 通过图像工具生成并放在 frontend/src/assets/，禁止运行时联网加载：
  “顶视角、无缝平铺、浅橡木木地板贴图，柔和自然光，暖米棕色调 #C9A87C，细长木纹与细微接缝，低对比，无家具无人物，写实但干净，1024x1024，无文字。”

【A10 反面清单——出现任意一条即判不合格】
1) emoji 当图标或当状态符号。
2) 紫→蓝渐变、霓虹发光背景、赛博朋克色调。
3) 大面积 backdrop-filter 玻璃拟态（全站不得超过 2 处）。
4) 圆角 > 20px、彩色阴影、阴影透明度 > .12。
5) 纯黑/纯白大面积铺底。
6) 外链图片、外链字体、运行时 CDN。
7) 默认 Bootstrap/Material/Ant Design 观感。
8) 3D 里全屏 Bloom 或暗黑滤镜。
9) 同一组图标描边粗细不一致。
10) 中文正文行高 < 1.5。
现在等待我给出具体批次任务。
````

---

# 批次 1 · 地基修复（试玩确认的真问题，必须先做）

````text
【任务】先修复我在真实试玩中确认的问题，再谈新功能。这些是当前“能不能玩”的硬伤，逐条复现后再改。

【必修清单】
1. P0 一键房间 → 一键布置断链：
   复现：演示户型点“一键房间”生成房间 11，其 functionType 为 'other'；直接点“一键布置”提示“没有可自动布置的空房间”，家具数 26→26不变；手动把功能改成“卧室”后再点才变成 29。
   要求：(a) quickRoom() 落位后按邻接与面积推断功能——紧邻厨卫设施的推断为 kitchen/bathroom/toilet，其余默认 bedroom；(b) autofurnish 对 functionType='other' 的空房给一套通用兜底家具（床/衣柜/灯），不再整间跳过；(c) 两处改动都纳入 undo 栈。
   验收：点“一键房间”后直接点“一键布置”，新房间家具数 ≥3，无需任何手动选功能。

2. P1 Ctrl+Z 焦点陷阱：
   复现：点“一键房间”按钮后焦点钉在 BUTTON 上，FloorplanCanvas 的 onKeyDown 对 BUTTON/INPUT/SELECT 一律 return，导致 Ctrl+Z 失效；点画布让焦点离开后同一快捷键立即生效。
   要求：工具按钮点击后主动把焦点还给画布（或 onKeyDown 对 Ctrl+Z/Ctrl+Y 放行、只排除 INPUT/TEXTAREA），但输入框内的 Ctrl+Z 必须保留原生文本撤销。
   验收：点任意工具按钮后按 Ctrl+Z 均能撤销；在房间名输入框里按 Ctrl+Z 仍是文本撤销。

3. P1 演示数据缺状态：starter 的 4 位租客要覆盖“已付 / 逾期 / 待修 / 看房中”四种状态各至少 1 位，顶部统计随之变化，让催租与逾期催收有真实数据可玩。改 seed 后补一条后端测试。

4. P2 对话框 Esc：结算面板(.settle-card)与报修对话框按 Esc 不能关闭。统一补 keydown 监听 + 关闭后焦点归还触发按钮（美术与交互按【块 A】A8/A10）。

5. P2 规则提示刷屏：9 条“房间 N 尚未标注功能”折叠成一条“N 间房未标注功能，一键批量标注”，可展开明细；提供批量标注入口。

【约束】不要动 API 契约版本；不要改 schemaVersion=4；改完跑 npm run typecheck 与 npm test。输出按【块 0】第 5 节的 5 段式。
````

---

# 批次 2 · 房东“还原真实房源”——户型逆向 + 房源档案（服务 G1）

````text
【借鉴来源】研究报告 3.6 节“半自动户型逆向”与《模拟人生4》房间语义化。核心思路：全自动图像识别对原型过重，采用“上传底图 → 手绘校正墙 → 闭合成房间 → 自动语义命名 → 一键布置”的半自动链路，把最难的感知交给用户，把识别与结构化交给系统。现有描图/墙线闭合能力直接复用，不要重写画布。

【功能规格】
1. 房源档案 Listing Profile（新增领域对象 + 后端表 + API）
   - 字段：{ id, layoutId, title, address, monthlyRentCents, depositMonths, utilityWaterRate, utilityElectricRate, utilityGasRate, orientation, floor, note, coverSnapshotId, createdAt, updatedAt }。
   - 一个 layoutId 对应一份房源档案；户型页新增“房源档案”抽屉，字段留空时给出占位提示而非报错。
   - 所有金额用 cents 整数；orientation 取 'N'|'S'|'E'|'W'|'NE'|'NW'|'SE'|'SW'。
2. 户型逆向助手（在现有描图/闭合墙线之上增强）
   - 底图上传后，除现有拖动/缩放/两点校准外，新增“识别墙线”按钮：对底图做灰度+边缘检测(Canny 的 Canvas 近似)，把长直线段候选以半透明橙色叠加在底图上供房东点选确认，确认后生成 Wall（不要自动全盘生成，必须逐段确认）。
   - 墙线闭合后（现有能力），自动给新房间按“面积+邻接+已有家具”推断 functionType 与名称（主卧/次卧/厨房/卫生间/客厅），并在属性面板弹一次可改的确认条，不强制。
   - 单间房间推断规则写成一个纯函数 inferRoomSemantics(room, neighbors, furniture)，放 engine/floorplan/，并配单测。
3. 房源完整度评分（给房东目标感，借鉴终末地“网络状态”）
   - 在户型页 PLAN HEALTH 区新增“房源完整度 X/100”，由五项加权：已标注功能房间占比 20、家具套系完整度 25、水电燃气点位覆盖 25、采光/朝向信息 15、房源档案字段齐全 15。
   - 每项可点开看缺什么，点击直接定位到对应房间或档案字段。评分纯函数，禁止写死分数。

【美术要求】严格按【块 A】：房源档案抽屉用 --surface-raised、圆角 14、阴影 --shadow-card；推断确认条用 --sage-soft 底 + --sage-deep 字；墙线候选叠加用 --accent 半透明 .45；完整度评分用 --score-good/warn/bad 三色，进度条高 6px、圆角 7px。图标全部内联 SVG（房源档案/户型图上传/朝向/评分）。禁止 emoji。

【验收】
- 上传一张含 4 面外墙的底图，点“识别墙线”能列出候选，逐段确认后点“闭合墙线”生成房间并自动命名/标注功能。
- 房源档案可保存/读取，刷新不丢；完整度评分随标注与档案填写实时变化，且每项可定位。
- npm run typecheck、npm test、后端 pytest 全绿；547×567 无横向溢出。输出按【块 0】5 段式。
````

---

# 批次 3 · 水电燃气管线可视化（服务 G1，借鉴《城市：天际线》《明日方舟：终末地》）

````text
【借鉴来源】研究报告 2.3 管网寻路、3.2 正交走线→TubeGeometry、3.3 网络状态、3.5 性能。目标是让“还原真实租房”有硬核差异点：真实房子关心水电燃气点位与走向，原型要能在 2D 布点、3D 看见管线与流动状态。

【功能规格】
1. 领域模型扩展（types.ts + Floorplan JSON，schemaVersion 从 4 升到 5，并写迁移函数把 v4 数据补空数组）
   - UtilityPoint = { id, kind:'water_in'|'water_out'|'electric'|'gas', roomId, x, y, rotation, label }。
   - UtilityRoute = { id, kind, fromPointId, toPointId, path:Point[], status:'OK'|'LEAK'|'BROKEN' }。
   - UtilityNetwork = { points:UtilityPoint[], routes:UtilityRoute[] }，作为 Floorplan 的新字段 utility，默认空。
2. 2D 布线工具（新增工具 'utility'，接入现有 ToolRail 与快捷键 U）
   - 点选类型（给水/排水/电/燃气）后在房间内点击落点，50cm 吸附，禁止落在墙体内。
   - 两点之间自动正交走线：L 形/Z 形模板择优，沿墙内侧偏移 12cm，避开门洞；实现 orthoToolRoute(from,to,walls,doors) 纯函数并配单测（点到线投影吸附，见研究报告 3.4）。
   - 管线选中后可改 status（OK/LEAK/BROKEN），改状态触发房源完整度与报修建议。
3. 3D 管线渲染（viewer）
   - 每条 route 用 CatmullRomCurve3 + TubeGeometry 生成，半径 4cm；按 kind 用【块 A】A2 管线色 + A6 emissive + A7 局部发光。
   - 流动：沿管长平铺程序化箭头纹理，texture.offset.x 每帧 -= dt*.35；status=LEAK 时颜色闪红并暂停流动，BROKEN 时断开一截并显示红色断点。
   - 性能：所有同 kind 管线合并几何(mergeGeometries)，变更走脏标记+帧末批量重建，禁止每帧全量重建。
4. 状态与图计算
   - 用并查集/BFS 求每个 kind 的连通分量，给出“供水/供电/供气是否覆盖全部房间”的结论，写入房源完整度的“管线覆盖”项。
   - 状态存独立 buffer，渲染层只读；连线变更只重算受影响子图（脏节点队列），原型阶段不要用 Wasm。

【美术要求】管线三色严格用 --pipe-water/--pipe-electric/--pipe-gas/--pipe-drain；LEAK 闪烁用 --danger，频率 1.2Hz、占空比 50%，不要全屏闪；断点用一个 8cm 的红色球标记。2D 管线线宽 3px、端点圆点半径 5px、半透明 .9。图标内联 SVG。禁止把管线画成彩虹色或霓虹。

【验收】
- 2D 放 2 个给水点自动连出 L 形管线，避开门洞；改 status=LEAK 后 3D 对应管线闪红且停流。
- 3D 关闭屋顶可见管线；1512×900 下连续旋转相机无掉帧式重建（拖拽时管线几何不重建，只有状态变更才重建）。
- 老 v4 户型数据能自动迁移到 v5 且管线为空、不报错；schemaVersion 门禁能丢弃旧缓存。
- 单测覆盖 orthoToolRoute 与连通分量；typecheck/test/pytest 全绿。输出按【块 0】5 段式。
````

---

# 批次 4 · 智能家居联动（服务 G1/G2，借鉴《废品机械师》连线控制）

````text
【借鉴来源】研究报告 2.4 可视化逻辑编程、3.3 信号传播与环检测。目标：让房子“会反应”，既增加建造乐趣，又给租客看房一个可演示的卖点（智能门锁、漏水报警、人来灯亮）。

【功能规格】
1. 领域模型（新增 SmartLogic，沿用唯一真相）
   - SmartNode = { id, type:'sensor'|'logic'|'actuator', subtype, roomId, x, y, config }；sensor 含 door_magnet/water_leak/motion；logic 含 AND/OR/NOT/TIMER；actuator 含 light/lock/ac/alarm。
   - SmartEdge = { id, fromNodeId, toNodeId }，构成有向图。
   - 连线在 2D 视图的“智能”模式下拖拽创建；端口吸附用点到点阈值 + 正交走线（复用批次 3 的 orthoToolRoute 思路）。
2. 实时校验（用户操作的当下反馈，不要保存后报错）
   - 连线时检测：类型兼容（输出端口只能连输入端口）、不允许自环、加入后是否形成环——用 DFS 回溯，成环则拒绝并 toast 说明哪两个节点成环。
   - 求值：拓扑排序(Kahn)后一次遍历传播布尔信号；无环图 O(V+E)。状态存独立 buffer，渲染层只读。
3. 与现有 3D 交互打通
   - actuator=light 的节点输出 true 时调用现有 viewerStore 的灯光开关；lock 控制门；alarm 触发 toast + 音效。
   - sensor=water_leak 可绑定到批次 3 的 UtilityRoute(status=LEAK)，泄漏时自动触发 alarm，并在租客会话生成一条 system 提示（不携带业务副作用，遵循现有身份边界）。
4. 预设模板：给 3 个一键模板（回家模式：门磁→玄关灯；漏水报警：水管 LEAK→警报+推送；节能：人体感应+定时→客厅灯），房东一键套用后可编辑。

【美术要求】节点用 14px 圆角卡片、40px 高、类型色：sensor=--blue、logic=--amber、actuator=--sage，边框 1px --line-strong；连线 2px currentColor、正交折线、选中态加粗到 3px；成环预览用 --danger 虚线。图标内联 SVG（传感器/逻辑门/执行器/门锁/警报）。动效按【块 A】A8，节点状态变化 140ms 淡入。禁止节点用 emoji，禁止连线发光。

【验收】
- 拖一条“门磁→玄关灯”连线，2D 显示正交线，进 3D 开门时灯亮；尝试连成环被拒绝并提示。
- 漏水模板：把水管设为 LEAK，警报触发且租客线程收到 system 提示。
- 拓扑求值单测覆盖 AND/OR/NOT/TIMER 与环检测；typecheck/test/pytest 全绿。输出按【块 0】5 段式。
````

---

# 批次 5 · 租客“看房前了解”体验（核心目标 2）

````text
【借鉴来源】研究报告“单一数据源 + 视图适配器”与《模拟人生4》房间语义。目标：租客拿到 #/viewer?guest=1 链接后，在看房前就能“看懂这套房”，并完成预约、看到房东确认——把看房从盲盒变成有准备的决策。

【功能规格】
1. 房源报告卡（Listing Report，租客看房页第一屏）
   - 从同一 Floorplan + 房源档案派生，展示：户型（几室几厅，按 functionType 统计）、建筑面积/各房面积、朝向与采光结论（复用 sunlight.ts 的 anglesForTime + 房间窗数）、家具清单（按房间分组）、水电燃气覆盖结论（读批次 3 的 utility）、智能设备清单（读批次 4 的 SmartLogic）、租金/押付/水电费率（读房源档案）。
   - 房间技术名自动转人话：按 functionType + 序号生成“主卧 / 次卧 / 客厅 / 厨房 / 卫生间 1、卫生间 2”，与现有 guest 清单一致。
   - 每张卡可点“在 3D 中定位”：切到对应机位并高亮该房间（复用现有 roomId 稳定 ID）。
2. 看房前偏好匹配（增加决策感，借鉴供需匹配）
   - 租客填 3 个偏好：预算区间、是否安静(临街/朝向)、是否可养宠；系统给出“匹配度 X%”与一句理由，匹配度由房源档案字段与偏好计算，纯函数可测。
   - 偏好只存本地 localStorage，不写后端，不收集手机号等隐私。
3. 预约看房闭环补全（后端已有 /api/v1/tour-bookings，补两处缺口）
   - 租客提交后显示“待房东确认 + 预约号”，每 15s 轮询(已有)；房东确认后除了 toast，还要写一条 system→tenant 线程消息，把时段写进正文（遵循 sender=system 只能由服务端产生的边界）。
   - 房源报告卡顶部放“预约看房”主 CTA，三个时段带实时余量(已有 slots 接口)。
4. 3D 导览增强：现有“进入第一人称导览 + 三个推荐停留点 + 到站提示”保留，增加到站卡显示该房间在房源报告卡里的对应条目（采光/面积/家具），并给“下一站”按钮串联推荐点。

【美术要求】房源报告卡用 --surface-raised、圆角 14、内边距 20、卡片间距 12；信息分层：标题 15/600、数值用 --font-mono 20/700、说明 11/--text-muted；匹配度用 --score-good/warn/bad 圆环进度(线宽 6px, 描边圆头)；预约 CTA 用 --accent 全圆角、高 44px；房间条目 hover 抬升 2px + 阴影 --shadow-soft。全部内联 SVG 图标，禁止 emoji。条目入场按【块 A】A8 stagger 30ms。窄屏 547 时报告卡单列、无横向溢出。

【验收】
- guest=1 打开先看房源报告卡，能读到户型/面积/朝向/家具/水电/智能/租金七类信息，且都来自同一份数据（改 2D 图纸后报告卡刷新即变）。
- 填偏好得到匹配度与理由；提交预约显示待确认，房东确认后租客端在 15s 内变为已确认且线程出现 system 消息。
- 报告卡“在 3D 中定位”能切机位并高亮房间；到站卡能显示房间条目并可点“下一站”。
- 身份边界回归：sender=system 外部伪造仍 403、跨租客仍 403；typecheck/test/pytest 全绿。输出按【块 0】5 段式。
````

---

# 附 1 · 四款游戏机制 → 本游戏映射表（给你判断“借鉴是否跑偏”用）

| 来源游戏 | 报告中的机制 | 本游戏落地为 | 所在批次 |
|---|---|---|---|
| 模拟人生4 | 画墙→房间识别→门窗参数化→家具约束→切墙视图 | 已有；升级为“户型逆向 + 语义命名 + 一键布置” | 2 |
| 明日方舟：终末地 | 稀疏网格 + 单一数据源 + 电力/物流覆盖网络 | 单一 Floorplan JSON 驱动所有视图；水电燃气“覆盖”做房源完整度 | 0/3 |
| 城市：天际线 | 节点-边图 + 样条几何 + 管网寻路 + 网络状态 | 2D 布点 → 正交走线 → 3D TubeGeometry 管线 + LEAK/BROKEN 状态 | 3 |
| 废品机械师 | 可视化连线 + 信号传播 + 环检测 | 智能家居：传感器→逻辑→执行器，拓扑求值 + 实时成环检测 | 4 |
| 报告 3.6 | 半自动户型逆向（分割→矢量化→约束验证→3D） | 上传底图→逐段确认墙线→闭合成房间→语义推断 | 2 |
| 报告 3.1 | 单一数据源 + 单向数据流 + 视图适配器 | 2D/3D/房源卡/管线/租客页同源，禁止反向写回 | 0 |
| 报告 3.5 | 脏标记 + 合并几何 + 增量更新 | 管线与家具 InstancedMesh/mergeGeometries，帧末批量重建 | 3 |

**边界提醒**：报告里的 ECS、Wasm、SharedArrayBuffer、WebGPU、全自动深度学习分割、DCEL 精确多边形——原型阶段一律不做。理由：验证交互与数据契约不需要，且会拖垮交付。半自动 + 纯函数 + 单测是本原型的正确复杂度。

---

# 附 2 · 总验收清单（全部批次完成后逐条勾选）

- [ ] 点“一键房间”后直接“一键布置”能出家具，无需手动选功能（P0 已修）
- [ ] 点任意工具按钮后 Ctrl+Z 可撤销；输入框内 Ctrl+Z 仍是文本撤销（P1 已修）
- [ ] 4 位租客覆盖已付/逾期/待修/看房四态，顶部统计正确
- [ ] 结算面板与报修对话框按 Esc 可关闭并归还焦点
- [ ] 上传户型图→识别墙线→逐段确认→闭合成房间→自动语义命名全链路通
- [ ] 房源档案可保存/读取；房源完整度 X/100 五项可点开定位
- [ ] 2D 布水电燃气点自动正交走线、避门洞；改 LEAK 后 3D 闪红停流
- [ ] v4→v5 数据迁移不丢数据；旧缓存被门禁丢弃；管线只合并几何、脏标记重建
- [ ] 智能连线成环被拒并提示；开门灯亮、漏水报警链路生效
- [ ] guest=1 首屏是房源报告卡，七类信息来自同一份数据且改图即变
- [ ] 偏好匹配度可解释；预约待确认→房东确认→15s 内租客端变已确认且收到 system 消息
- [ ] 身份边界回归全绿：system 伪造 403、跨租客 403、租客带 effects 被拒
- [ ] 美术反面清单 10 条零命中；图标全为内联 SVG、无 emoji
- [ ] 1512×900 与 547×567 零横向溢出、控制台零 error、无 P0 残留
- [ ] npm run typecheck、npm test、后端 pytest 全绿

---

**一句话交付重点**：把这 5 个块按“块 0 + 块 A + 单个批次”的组合分别喂给 DeepSeek，每次只要一个批次；美术自由度归零、照抄 HEX 与参数；先做批次 1 地基修复，再做 2→3→4→5，每批都用对应验收条目卡住。
