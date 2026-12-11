# 架构说明

## 1. 总览

```text
Browser
  Vue 3 views
    ├─ FloorplanView ── Canvas 2D ── engine/floorplan/*.ts
    ├─ Viewer3DView ── Three.js ── engine/viewer3d/{converter,sunlight,SceneViewer,viewerRuntime}.ts
    └─ GameplayView ── modules/gameplay/*.ts
  Pinia stores
    ├─ stores/floorplan.ts ── api/client.ts ── PUT/GET /layouts
    ├─ stores/viewer.ts ── 3D 交互/楼层/机位（localStorage）
    └─ stores/gameplay.ts ── api/client.ts ── /tenants, /threads, /evidence, /export
                                      │
                                FastAPI /api/v1
                                      │
                              SQLite (landlord.db)
```

三条原则：

1. **几何纯函数化**：吸附、投影、clamp、命中、校验不依赖 Vue 或 Canvas，可被 Vitest 直接测试。
2. **3D 转换与渲染解耦**：`converter.ts` 只生成可序列化的 `ScenePlan`，`SceneViewer.ts` 才接触 Three.js。
3. **状态变更走服务端事务**：收租和报修状态不单独打补丁接口，而是与追加消息一起写入，保证时间线完整。

## 2. 共享数据模型

主模型定义在 `frontend/src/types.ts`，后端镜像在 `backend/app/schemas.py`。后端通过 `to_camel` 别名生成器与前端字段保持一致。

```ts
interface Floorplan {
  schemaVersion: number
  id: string
  name: string
  version: number
  canvas: { width: number; height: number; snap: number }
  rooms: Room[]                 // Room.functionType?: RoomFunction
  walls: Wall[]
  doors: Door[]
  windows: WindowOpening[]
  furniture: Furniture[]        // 必填数组，旧数据需迁移为 []
  comments: FloorComment[]
  utility: UtilityNetwork       // schemaVersion=5 起必填
  updatedAt: string
}

interface UtilityNetwork {
  points: UtilityPoint[]        // water_in / water_out / electric / gas
  routes: UtilityRoute[]        // water / drain / electric / gas，status OK/LEAK/BROKEN
}

interface Furniture {
  id: string
  type: FurnitureType
  name: string
  x: number                    // 中心点，cm
  y: number
  width: number
  height: number               // 平面进深，cm
  rotation: number             // 顺时针 0–359°
  roomId?: string | null
  wallId?: string | null
  color?: string
}
```

对象关系：

```text
Room 1 ── n Wall（room.wallIds；共享墙可不属于房间）
Wall 1 ── n Door / WindowOpening（wallId + offset）
Room 1 ── n Furniture（roomId 软关联；wallId 用于壁挂类）
Room 1 ── n Tenant（tenant.roomId / roomLabel）
Tenant 1 ── n Thread 1 ── n Message
Thread 1 ── n DisputeEvidence（纯证据链）
Tenant 1 ── n RepairTicket 1 ── n RepairEvent（JSON 历史）
```

关键选择：

- **坐标单位统一 cm**，避免 m/cm 混用；面积展示时除以 10,000。
- **租金用分**，`monthlyRentCents` 为整数，避免浮点货币误差。
- **开口用 `offset` 而非 x/y**，墙体移动或旋转后仍能保持依附关系。
- **对象 ID 稳定**，版本合并、报修关联和前端选择都依赖 ID，不使用数组下标。

## 3. 2D 户型引擎

### 3.1 吸附与矩形房间

`snapPoint()` 对 x、y 分别取最近的 50 cm 倍数；拖拽期间画布只渲染 draft，鼠标抬起才提交。

```ts
export function snapValue(value: number, snap: number): number {
  if (snap <= 0) return value
  return Math.round(value / snap) * snap
}
```

提交时 `addRoom()`：

1. `normalizeRect()` 统一起点/终点方向，支持任意拖拽方向；
2. 校验最小 100 × 100 cm 与画布边界；
3. 克隆整份户型，生成 4 个墙角与 4 面 16 cm 墙；
4. 房间 `wallIds` 与墙的 `roomId` 双向关联；
5. 追加到 `rooms` / `walls`，更新时间戳。

单段墙模式不创建 Room，只生成独立 Wall；Shift 键或工具栏「单段墙」切换。

### 3.2 门窗投影与 clamp

点击门窗工具时，先找到点击点 45 cm 内最近的墙，再投影到线段：

```ts
const rawT = ((p.x - s.x) * dx + (p.y - s.y) * dy) / lengthSquared
const t = clamp(rawT, 0, 1)
const offset = length * t
```

`clampOpeningOffset(offset, length, width)` 将开口中心限制在 `[width/2, length-width/2]`，防止门窗跨出墙端。随后用 `openingsOverlap(probe, existing, 10)` 检查同墙门窗是否重叠，留 10 cm 施工间隙。

默认参数：

| 对象 | 宽度 | 高度 | 其他 |
| --- | --- | --- | --- |
| 门 | 90 cm | 210 cm | `swing: left/right` 由所在半墙决定 |
| 窗 | 120 cm | 120 cm | `sillHeight = 90 cm` |
| 墙 | 16 cm 厚 | 280 cm 高 | 原型固定值 |

### 3.3 家具与空间规则

家具目录在 `engine/floorplan/furniture.ts` 中集中声明，尺寸为平面 `width × height`（cm），`(x, y)` 是矩形中心点，旋转顺时针 0–359°：

| 类型 | 默认尺寸 | 备注 |
| --- | --- | --- |
| bed | 150 × 200 | 地面家具 |
| sofa | 180 × 82 | 地面家具 |
| tv | 120 × 28 | 壁挂，`wallId` 优先 |
| nightstand | 45 × 40 | 地面家具 |
| table / desk | 120 × 70 / 100 × 55 | 地面家具 |
| stove | 60 × 60 | 仅厨房为合法空间 |
| sink | 80 × 50 | 厨房或卫浴 |
| toilet / shower | 68 × 48 / 90 × 90 | 仅厕所/浴室 |
| fridge / wardrobe / washing_machine / chair / lamp | 见目录 | 混合类型 |

拖动时用 `snapFurniturePosition()` 吸附到 50 cm 模数；旋转后通过 OBB 的四个角点重算 AABB，`furnitureAtPoint()` 用旋转矩形做精确命中。`roomId` 是软关联，移动出房间不自动删除，而是产生规则提示；`wallId` 只对电视、衣柜、洗手台等壁挂类参与墙体关联。

`validateSpatialRules(plan)` 是**纯函数**，不依赖 Vue/Canvas/Three.js，返回 `{ issues, errorCount, warningCount, byFurniture }`：

```ts
interface SpatialRuleIssue {
  id: string
  severity: 'error' | 'warning'
  code: 'STOVE_OUTSIDE_KITCHEN' | 'FIXTURE_OUTSIDE_WET_ROOM' | 'OUT_OF_BOUNDS'
      | 'ROOM_NOT_FOUND' | 'CENTER_OUTSIDE_ROOM' | 'SEVERE_OVERLAP' | 'SOFT_OVERLAP'
      | 'ROOM_FUNCTION_MISSING'
  furnitureId?: string
  roomId?: string
  message: string
}
```

阈值与判定：

- 灶台 `room.functionType !== 'kitchen'` → `error`；
- 洗手台/马桶/淋浴不在 `toilet | bathroom` → `warning`；
- AABB 出画布 → `error`；未关联房间、中心点不在所属房间 → `warning`；
- 同房间地面家具重叠面积 / 较小面积 ≥ 45% → `error`，≥ 15% → `warning`；电视/衣柜/洗手台等壁挂类不参与地面硬重叠；
- 未标注 `functionType` 的房间 → `warning`，提示补齐空间语义。

UI 在 `FloorplanCanvas.vue` 绘制功能标签、旋转矩形、选中框与绘制草稿；`InspectorPanel.vue` 修改 `functionType`、尺寸、旋转、房间/墙体关联；`stores/floorplan.ts` 汇总规则报告并在工具栏/状态栏展示。

### 3.4 命中优先级

`hitTestFloorplan()` 严格按层级返回唯一对象：

1. 倒序遍历留言，点在 240 × 80 cm 标签矩形（含 8 cm 容差）内即命中；
2. 门/窗：先把点投影到所属墙，再判断沿墙距离是否在开口半宽内；若在开口外，则计算到两端的真实欧氏距离；
3. 家具：旋转矩形 OBB 精确命中，按绘制顺序倒序，取最上层；
4. 墙体：点到线段距离 ≤ 墙厚/2 + 8 cm，多个候选取最近；
5. 房间：点是否在矩形内。

这个顺序保证「墙上的门窗」优先于「墙」，「墙上的留言」优先于所有几何对象，家具优先于墙/房间但低于门窗。

### 3.5 删除级联

- 删除门/窗/留言：仅删除自身。
- 删除墙体：同时删除 `door.wallId` / `window.wallId` 指向该墙的所有开口，并从各房间 `wallIds` 移除该墙。
- 删除房间：遍历 `room.wallIds` 逐墙执行上一条，再移除房间。

级联逻辑集中在 `deleteWallWithDependants()`，避免 UI 层重复实现。

### 3.6 Undo/Redo

使用快照历史而不是命令逆操作：

```ts
class SnapshotHistory<T> {
  push(current: T, label: string): void        // 入 undo，清空 redo
  undo(current: T): HistoryTransition<T> | null
  redo(current: T): HistoryTransition<T> | null
}
```

- 每次成功操作前 push 当前完整户型，上限 60；超出丢弃最旧。
- `cloneFloorplan()` 用 JSON 深拷贝剥离 Vue 响应式 Proxy 并保证嵌套对象隔离；`SnapshotHistory` 默认克隆优先 `structuredClone`，失败时回退 JSON。
- 选择比命令模式更重，但户型数据体量小，且删除房间的级联逆操作很容易漏字段；对原型更稳。
- 选择、视图缩放、光标移动不进入历史，避免噪声。

### 3.7 版本保存与 409

保存请求体：

```json
{ "version": 1, "data": { "...": "完整 Floorplan" } }
```

后端在同一个 SQLite 连接内读取当前行，若 `payload.version !== existing.version` 返回：

```json
{
  "detail": {
    "code": "VERSION_CONFLICT",
    "message": "服务端已更新到 v2，请刷新或合并后再保存",
    "currentVersion": 2,
    "latest": { "layoutId": "...", "version": 2, "data": {} }
  }
}
```

前端 `merge.ts` 的确定性策略：

- 本地对象为基准；
- 服务端新增 ID 追加；
- 同 ID 保留本地；
- 统计因墙 ID 变化而孤立、但未删除的开口，提示人工检查。

生产环境应改为 `PATCH` 对象级变更、服务端做三方合并，或用 CRDT/OT，并把冲突解决结果写入审计日志。

### 3.8 一键房间与整间蓝图

`floorplanStore.quickRoom()` 先在最大非走廊房间的右/左/下/上四个贴邻位找空位，再按离全图中心最近的全图网格兜底。落地后比较四面墙中点到其他房间矩形的距离，把 90 cm 门开在最近的一面墙上，避免门对着空地。

`operations.duplicateRoom(source, roomId, target)` 是 2D 的“房间蓝图印章”：

1. 用相同宽高、功能与颜色调用 `addRoom()`，得到 4 面新墙；
2. 按墙的平移后几何端点匹配新旧墙（允许端点反向），复制门/窗并生成新 ID，避免 `wallIds` 顺序漂移导致门窗挂错墙；
3. 复制 `roomId` 指向原房间的家具，用 `target - original` 的位移重算中心，保留尺寸/旋转/名称，并把 `wallId` 映射到新墙；
4. 原房间没有任何门时，在离最近房间/走廊最近的墙上自动补一扇 90 cm 门；
5. 所有对象保持独立 ID，复制后可继续单件编辑。

`duplicateSelectedRoom()` 自动调用 `findRoomSpot()`：先以 20 cm 网格扫描走廊四边，优先落到走廊/门厅旁；失败后贴原房间四侧，再按全图网格兜底。选中新房间并 toast 统计“墙 + 门窗 + 家具”，`Ctrl+D` 与选择工具条“复制”共用此路径。

### 3.9 2D 框选、整组变换与蓝图库

- `selection: ObjectRef[]` 取代单对象选择；`Shift` 点选追加，空白拖拽框选按房间/家具中心命中。
- `beginSelectionGesture()` 保存 baseline；移动/旋转实时写入预览并计算 `selectionGestureCollision`；碰撞时 `endSelectionGesture()` 回滚 baseline，成功时先回 baseline 再 `commit()`，保证 Undo 只记录一次整组变换。
- `translateSelection()` 同步移动房间矩形、`room.wallIds` 内墙体、依附门窗与房内家具；`rotateSelection()` 绕选择中心旋转矩形、墙端点、门窗 offset 与家具朝向。
- 渲染层接收 `selection / selectionCollision / selectionOrigin / marquee / blueprintGhost`：正常选中为橙色半透明，碰撞为红色更实填充；组拖开始时把 baseline 包围盒存为 `selectionOrigin`，Canvas 画一层虚线“原位”幽灵框，让移动距离和旋转支点可读；框选矩形与蓝图 ghost 同样画在 Canvas 上，不额外创建 DOM。
- 蓝图库以 `RoomBlueprint` 快照保存 room/walls/doors/windows/furniture 与相对坐标，持久化到 `landlord-sandbox:room-blueprints:v1`（最多 12 个）；放置时 `stampBlueprint()` 重建独立 ID，落点碰撞则拒绝，成功后保持待放置状态以支持连续放置。
- `rectHasRoomCollision()` 用 2 cm 容差判断矩形内部重叠：共墙（只共享一条边）不算冲突，因此贴墙接房间是允许的；`drawBlueprintGhost()` 据 `collision` 画绿/红两种幽灵框与角点，标签分别为“点击放置”和“重叠 · 换位置”。

### 3.10 拖拽贴墙扩建

- `snapRoomRect(plan, start, end, 34)` 在 `addRoom({ attach: true })` 入口把矩形边线吸到相邻房间边线：仅当目标房间在该边上有 ≥30 cm 的重叠段才吸附，避免吸到远处的同一条轴线；吸附后重建 start/end 以保留拖拽方向，短边不足 `MIN_ROOM_SIZE` 时整体回退。
- `wallCovers(existing, candidate)` 判断已有墙是否完整覆盖新房间的一条边（同线、2 cm 容差、3 cm 偏移容差）。命中时直接复用邻居墙的 `id` 写进 `room.wallIds`，并从不属于该房间的墙体表里删掉重复段——两间房从此共用同一面墙。
- 自动补门不依赖“必须共墙”：`facesRoomSpan()` 用房间矩形边界（而非 wallIds）找出新墙与邻居/走廊交界的那一段，走廊这种 `wallIds: []` 的空壳房间也能识别。门开在该段的中心，`clampOpeningOffset()` 保证 90 cm 门洞落在墙内；已有门窗挡住时 `attachOpening()` 抛错并被吞掉，玩家可手动开洞。
- `deleteObject('room')` 先检查其他房间是否还引用这面墙：仍被引用就保留墙体（只把该房间家具的 `wallId` 置空），最后一间离开才真正拆墙，避免删房间在邻居墙上留下豁口。
- 画布侧 `draftSnap` 用同一函数算预览：吸附时草稿框变绿、尺寸标签追加“贴墙”，让玩家在松手前就知道这一下会共用墙体。

### 3.11 常见户型预设

- `src/data/layoutPresets.ts` 只存**纯矩形**：`rooms[]`（key/name/x/y/width/height/functionType）、`windows[]`（room + 四向）、块尺寸与标签；不写墙 id、不写门 offset，避免预设成为一堆手工维护的 id。
- `stampPreset()` 从空房间开始逐个 `addRoom({ attach: true })`：先行建走廊，再按面积从大到小建房，因此长边才会互相复用墙。自动补门按“优先朝走廊”排序——储物间夹在走廊与卫生间之间时，门开向走廊而不是卫生间。
- 外墙窗由 `wallOnSide()` 按房间矩形四边找回对应墙，`attachOpening(..., 'window')` 先试墙中点，与既有门重叠时退到 0.28 / 0.72 长度处，仍失败则保留无窗外壳。
- `findPresetSpot()` 先扫“现有内容底边 + 90 cm”以下的行，再全图兜底；`gap` 保证预设不会误贴到当前户型上凭空长出门。
- `insertPreset()` 成功后整组选中新房间并递增 `fitRevision`，Canvas 监听该 revision 重新 `fitView` 并收起蓝图面板，落图即可看见全貌、可直接整体拖动/旋转。
- 窄屏（≤760 px）时图纸卡只剩约 250 px 高，贴在卡底的浮层会被 `overflow: hidden` 裁掉。因此面板用 `<Teleport to="body" :disabled="!compact">`：桌面仍是卡内浮层，手机变成贴视口底部的全宽 sheet（`z-index: 90`、`max-height: calc(100dvh - 160px)`），并让开底部的“蓝图库”按钮以便再次点按收起。
- 预设可选 `furniture[]`（`type + room + 房间内中心坐标 + rotation`）；`stampPreset()` 在所有房间与墙落位后调用 `createFurniture()` 生成真实家具，`roomId` 强制归属预设房间（避免边界点落到邻房）。家具因此继承 `translateSelection` / `rotateSelection` 的“随房间一起动”逻辑，不需要额外选择。
- `insertPreset(id, mode)` 支持 `append | replace`：replace 会克隆当前画布配置但清空 rooms/walls/doors/windows/furniture/comments，以居中起点重新落图，并照常 `commit()` 入历史，所以一次 Ctrl+Z 能回到替换前的整张图纸。

### 3.12 渲染节流

- 2D：`updateHover()` 先算目标再比较 `kind:id|wallId:offset` 签名，只有悬停对象真正变化才 `scheduleRender()`；蓝图 ghost 模式例外，光标移动必须重绘。普通移动鼠标不再触发整张 Canvas 重画。
- 3D DPR：`pixelRatioFor(width, height)` 在 CSS 面积 > 1.3 MP 时把上限压到 1.5，小卡片仍取 2×，避免 1512×900@2x（5.4 MP）每帧多算约 44% 像素。
- 3D 循环：`document.hidden` 时跳过 `renderer.render()`、门扇/冰箱补间与走位更新，只保留 rAF 以便切回即时恢复。
- 近距淡化：`updateNearFade()` 以相机位置（两位小数）做 key，相机没动就整体跳过；采样向量复用类字段，避免每帧分配。门扇/冰箱面板正在补间时主动清空 key，保证掠过镜头的那一瞬也会重算透明度。

### 3.13 家具朝向、一键布置与租客参观

- 朝向约定与 3D 转换器保持一致：家具局部 **+Z** 是正面，对应图纸 **+Y（南）**；`frontVector(rotation) = (-sin r, cos r)`。`orientationLabel()` 把角度换成「朝南 / 朝西南」等八方位，2D 面板和 3D 正面箭头共用同一套判断。
- `evaluateFurniturePlacement()` 在放置前给出 `good | warn | bad` 三档建议：不在房间、房间功能不匹配、成对关系（电视↔沙发、椅子↔桌）、靠墙规则（床头/沙发背/电视/衣柜严格，灶台/冰箱/床头柜宽松）、正面 55 cm 遮挡。`snapFurnitureAgainstWall()` 在落点背面距墙 ≤45 cm 时自动贴到墙面并留 1.5 cm。
- `autoFurnishPlan()` 按房间功能生成基础套系；候选点沿四边 6 cm 步进，避开门的 62 cm 开启半径、保证 AABB 在房内且与已有家具重叠率 ≤4%，最后按「边上门的数量少、边更长」排序选位。已有家具的房间跳过，避免覆盖用户手工布置。
- 租客参观走 `#/viewer?guest=1`：`App.vue` 的 `readView()` 先按 `?` 切 hash。参观面板只读，列出每间面积/门窗/家具数；房间若仍是「房间 4」这类技术命名，会按家具类型推断成「卧室 1 / 卫生间 2」。
- 本地模型：`backend/app/services/llm.py` 提供 `tenant_reply` 与 `landlord_draft` 两套 system prompt，走 ollama `/api/chat`，`keep_alive=30m`。`chat.py` 用 `RISK_PATTERN`（手机号/微信/电话联系/私下转账）和 `reply_fits_intent()` 做二次拦截，不合格直接退回规则话术，保证站内沟通边界。
- 对话上下文：`buildChatContext()` 只保留最近 8 条 / 1800 字，较旧内容用 `summarizeTurns()` 抽成含「房租/维修/看房/合同」等关键词的 ≤220 字摘要，避免长对话挤掉关键事实。

### 3.14 底图描摹与看房预约

- **底图**：`UnderlayImage` 只存浏览器 `localStorage.landlord-sandbox:underlay:<layoutId>`，字段为 `dataUrl/x/y/width/height/opacity/visible`（cm 坐标）。上传时在 `FloorplanView.vue` 用离屏 canvas 把最长边压到 1800 px、JPEG 0.84，避免原图进版本 JSON 与 localStorage 配额。`renderer.drawUnderlay()` 在 `drawGrid()` 之后、尺寸/房间之前绘制，图片会盖住网格但位于墙体与家具之下；图片按 `dataUrl` 做 Map 缓存，首次 onload 通过 `onUnderlayReady` 触发一次重绘。
- **描图交互**：透明度 5–90%、±10% 缩放、10 cm 四向微调、适应图纸、隐藏/移除。底图工具分 `off | move | calibrate`：`move` 时画布左键拖动整张图、滚轮以光标为锚点缩放；`calibrate` 时点 A/B 两点，输入真实米数，`applyUnderlayCalibration()` 以 A 点锚定、按 `factor = meters*100/两点图上距离cm` 同时改 `x/y/width/height`，结果 <80 cm 或 >画布×5 拒绝。拖动/缩放只写本机快照，并做 220 ms 防抖，避免 pointermove 每帧写几百 KB。
- **外墙闭合**：`closeWallLoops()` 只收集 `roomId` 为空且未被任何 `room.wallIds` 占用的横/竖墙段；两两匹配竖墙（上下端点容差 3 cm、边长 ≥160 cm）再找上下水平墙，生成 room 并把 4 段原墙 `roomId` 指过去。矩形先做 `rectHasRoomCollision()` 防重叠，一次最多 12 间；不处理斜墙、弧墙或共享墙，也不自动补门。
- **预约后端**：`tour_bookings` 表 + `/api/v1/tour-bookings`。创建时校验户型存在、同 `layout_id + slot` 活跃预约（PENDING/CONFIRMED）不超过 `SLOT_CAPACITY=2`、同称呼不重复；`GET /slots` 只回余量，不泄露他人称呼。输入模型用 `AliasChoices` 同时接受 camelCase（参观页）与 snake_case（测试/脚本）。状态迁移只允许 PENDING/CONFIRMED→CANCELLED，已取消不能复活。`GET /tour-bookings/{id}` 供租客凭预约号回查，未知 id 返回 404 `TOUR_NOT_FOUND`，不提供按称呼批量枚举。
- **房东待办**：`OperationsPanel.vue` 挂载 `useTourStore().load()`，预约卡放在报修区之前；确认/释放时段写回后端并 toast。租客侧 `useTourStore().myBooking` 保存当前预约，提交后写 `landlord-sandbox:tour-booking`，页面挂载和 15 s 轮询用 `refreshMine(id)` 回查；PENDING→CONFIRMED 或 →CANCELLED 时发一次 toast，取消后允许重新选时段。`PENDING→CONFIRMED` 由后端 `immediate_transaction` 原子写入一条 `sender=system / kind=system` 消息，正文带时段与碰面提示，meta 只带 `bookingId / layoutId / slot / source=tour-confirm / systemGenerated=true / businessEffects=false`；重复确认不重复刷屏，找不到 viewing 线程则不伪造通知对象。
- **导览入口与到站**：折叠态 `tour-pill` 固定顶部 66 px，避开底部房间 tab；展开态「进入第一人称导览」直接 `choosePreset('walkthrough')`，复用 `SceneViewer` 的 pointer lock / WASD / 重力碰撞。`Viewer3DView` 监听 `viewerStore.walkPose`，把米换算成 cm 后与 `layout.rooms` 相交，房间 id 变化时按 `tourRooms` 的家具推断功能弹到站卡（6.8 s，含报告卡采光/面积/家具/窗数与「下一站」按钮）；「下一站」调用 `focusRoom(roomId, true)` 保持第一人称跳到下个推荐点。

### 3.17 租客房源报告卡
- **单一数据源**：`engine/listing/report.ts` 的 `buildListingReport(plan, profile)` 只读同一份 `Floorplan + ListingProfile`，派生户型统计、逐间面积/门窗、朝向与正午太阳方位、按房间家具清单、水电燃气覆盖、智能设备清单与租金/押费/费率。Vue 侧用 `computed` 重算，改 2D 图纸或档案后刷新即变，不缓存分数。
- **房名语义**：`guestRoomNames()` 仅把 `房间 N` 这类技术名转人话；卧室按面积降序取「主卧 / 次卧 / 次卧 2」，卫生间合并 `bathroom/toilet` 统一编号，客厅/厨房首间不缀序号，显式房名保留。报告卡与 3D 到站卡共用该函数，避免两处各起一套名字。
- **偏好与匹配**：`GuestPreference` 只含预算区间、安静倾向、养宠三项，存 `landlord-sandbox:guest-preferences:<layoutId>`，不上后端、不收集手机号。`matchGuestPreference()` 固定预算 40 + 安静 30 + 宠物 30，档案缺字段给中性分并写明原因；宠物政策当前从 `title/note` 关键词推断，属于启发式，`ListingProfile` 尚无 `petsAllowed` 字段。
- **3D 定位**：`SceneViewer.focusRoom()` 不重建场景，只按房间中心设置相机与 OrbitControls target，并把该房间地面材质 `emissive` 染成 `--accent`；`ViewerStage` 暴露 `focusRoom(roomId, keepWalk)`。报告卡房间条目点击后先关层、切 birdseye、等 preset watcher 落定再聚焦，避免被机位 watcher 拉回全景。

### 3.15 水电燃气管网
- **数据与迁移**：`UtilityPoint` 用 `kind=water_in|water_out|electric|gas`，`UtilityRoute` 用 `kind=water|drain|electric|gas`，不混用。`Floorplan.utility` 从 v5 起必填；`migrateFloorplan()` 将 0–4 版本补 `{points:[],routes:[]}` 后统一升 5，未知大于 5 返回 `null`，store 与 3D 缓存都用它做门禁。后端 `normalize_floorplan_payload()` 对读出的旧 `data_json` 做同样归一，Pydantic 只接受 5。
- **落点**：`placeUtilityPoint()` 先把世界坐标按 50 cm 吸附，再检查是否落在墙体内、是否在某间房内；落点后找同 kind、600 cm 内、无既有 route 的最近点自动连一条。禁止跨房乱连，避免一次落点生成整屋管网。
- **正交路由**：`orthoToolRoute(from,to,walls,doors)` 生成 L 形（两段）与 Z 形（三段，按 1/4、1/2、3/4 折点）候选，先按路径长度排序，再按门洞扩展矩形穿越（墙厚 + 12 cm 净空）与墙体穿越重罚；全部候选穿墙时仍返回最短，交给调用方提示。管线在 2D 按 3 px 绘制，端点 5 px，LEAK 用 `--danger`，BROKEN 虚线并在断点放红点。
- **连通与覆盖**：`computeUtilityCoverage()` 对每种 kind 用并查集把 `route` 两端 point 合组；组件内至少一条 `status !== 'BROKEN'` 的 route 才把其关联房间计入覆盖。`LEAK` 不算断网，但该 kind 的覆盖率乘 0.65。完整度 25 分按给排水 9、供电 8、燃气 8 分配，缺项 target 指向首个未覆盖房间。
- **3D**：`SceneViewer` 维护独立 `utilityGroup`，用 `CatmullRomCurve3 + TubeGeometry(radius=0.04m)` 生成管线，离地 16 cm；同 kind 的 OK 管用 `mergeGeometries` 合并，LEAK/BROKEN 单列。箭头为程序化 CanvasTexture，每帧只改 `offset.x -= dt*0.35`；LEAK 按 1.2 Hz、50% 占空切 `emissiveIntensity` 并停流；BROKEN 从中点拆两段，空隙中心放半径 4 cm 红球。utility JSON 指纹变化才置脏，帧末统一重建；相机与交互状态变化不触发几何重建。

### 3.16 智能逻辑图

- **数据**：`Floorplan.smart = { nodes, edges }` 是 v5 的第五个网络字段，不升 schema、不改 `/api/v1` 契约；前端 `migrateFloorplan()` 给 0–5 旧数据补空网络，后端 `normalize_floorplan_payload()` 与 Pydantic 默认同样补空。节点只允许 11 种 subtype，坏节点/悬空边单条丢弃，避免一条脏数据毁整张图。
- **连线校验**：`validateSmartConnection()` 依次返回 `UNKNOWN_NODE / SELF_LOOP / DUPLICATE_EDGE / NO_OUTPUT / NO_INPUT / CYCLE`。端口方向由 subtype 决定：传感器只有输出、执行器只有输入、逻辑门两端；成环检测用 BFS 找「目标 → 来源」既有路径，命中后把完整闭环路径格式化成 `A → B → A`，同时返回去重后的 `cycleNodeIds` 供红色虚线预览。松手前拒绝，不写 undo 栈。
- **求值**：Kahn 拓扑排序一次遍历，无环图 O(V+E)。传感器直接取外部布尔；AND 要求输入全真，OR 任一真，NOT 单输入取反，TIMER 在输入连续为真达到 `delayMs` 后输出真、输入转假立即复位。遗留环图不进入死循环：未处理节点置 false，其中仍能回到自身的节点标记为环。结果写入 store 的独立 `smartValues / smartCycleNodeIds / smartTimerState` buffer，Canvas 与 3D 只读。
- **2D 交互**：智能工具（`S`）点房间落位，节点卡片 104 × 40 px 屏幕尺寸；从右侧输出端口拖到另一节点任意位置建线，`orthoSmartPath()` 只生成 1 折点正交线。命中顺序为节点卡片优先、连线其次。节点选中后可改标签、门/管段绑定、TIMER 延时，删除节点级联删边。
- **3D 联动**：`Viewer3DView.applySmartActuators()` 只对执行器做上升沿动作，避免门角度变化每帧覆盖用户手动灯态。`light` 点亮 `light-${roomId}`，`lock` 切换门 0/30°，`alarm` 触发 toast + WebAudio 双脉冲。`refreshSmart()` 的门磁读 `interactionState.doors[doorId] >= 60`，漏水读指定 route 或任一 `LEAK`，人体读 8 秒演示窗口。
- **漏水系统提示**：`POST /threads/{id}/system-notice` 只允许房东视角，服务端固定 `sender=system / kind=system`，meta 只带 `routeId / sensor` 与 `systemGenerated=true / businessEffects=false`，不接受 `effects`；`client_request_id` 幂等。前端 `notifyUtilityLeak()` 按 `threadId:routeId` 去重，失败回滚去重键，避免把系统提示伪装成业务动作。


## 4. 3D 转换与渲染

### 4.1 ScenePlan

`buildScenePlan(floorplan)` 输出纯数据：

```ts
interface ScenePlan {
  rooms: SceneRoom[]           // functionType / functionLabel
  wallPieces: SceneWallPiece[]
  doors: SceneDoor[]
  windows: SceneWindow[]
  furniture: SceneFurniture[]
  roof: { minX: number; minZ: number; maxX: number; maxZ: number; height: number; thickness: number }
  corridorRoomIds: string[]
  bounds: Bounds
  wallHeight: number
}
```

墙体切分规则（`buildWallPieces`）：

- 以墙起点为 0，把所有门窗按 `[offset-w/2, offset+w/2]` 排序；
- 洞口前方生成 `full` 整墙段；
- 门洞上方生成 `lintel` 过梁（210–280 cm）；
- 窗洞下方生成 `sill` 窗台（0–90 cm），上方生成过梁（210–280 cm）；
- 洞口后方继续整墙，直到墙终点。

这样 3D 中门窗不是贴在墙表面的「贴纸」，而是真实有洞口。Three.js 层只负责把 `SceneWallPiece` 转成 BoxGeometry。

### 4.2 时间、楼层与光照

`sunlight.ts` 不依赖 Three.js：

```ts
const progress = (time - 6) / 16
azimuth   = 30 + 300 * progress          // 30°–330°
elevation = 10 + 70 * sin(π * progress)  // 10°–80°，正午最高
```

楼层通过 `FLOOR_SUN_PROFILES` 修正有效高度角与强度：

| 楼层 | 高度角修正 | 强度系数 | 设计含义 |
| --- | ---: | ---: | --- |
| `ground` | -8° | ×0.62 | 周边体量遮挡最重，直射时间短 |
| `middle` | -2° | ×0.84 | 默认，中等遮挡 |
| `top` | +5° | ×1.08 | 遮挡最少，日照最强 |

`effectiveSunAngles(time, level)` 返回修正后的方位角/高度角；`appearanceForTime()` 同时输出主光颜色、强度、半球环境光、天空渐变与 toneMapping 曝光。`SceneViewer.setFloorLevel()` 同步邻栋体量高度缩放；`setLighting()` 将方位角/高度角转成球面坐标，更新 `DirectionalLight.position`、`HemisphereLight`、`scene.background` 与曝光。

### 4.3 防漏光与室内照明

- `buildRoof()` 始终创建两个屋顶：`shadowRoof`（`MeshBasicMaterial({ colorWrite:false, depthWrite:false, side:DoubleSide })`，`castShadow=true`）与 `visualRoof`（半透明 0.17）。
- `setRoofVisible(false)` 只隐藏 `visualRoof`，`shadowRoof.visible` 始终为 `true`；因此「隐藏屋顶观察内部」不会让室外方向光穿透天花板。
- 室内照明由房间吸顶灯（`light-${roomId}`）、落地灯（`lamp-${furnitureId}`）、电视屏幕局部 `PointLight` 独立控制；灯具状态来自 viewer store，不修改太阳光。
- 阴影相机随户型包围盒扩展，保证屋顶完整落在阴影贴图范围内；`shadowMap` 使用 PCFSoft。

### 4.4 多机位与射线拾取

`SceneViewer.applyCameraPreset()` 支持：

| 机位 | 相机 | 用途 |
| --- | --- | --- |
| `birdseye` | 等轴俯视，包围盒距离 ×1.45 | 全局检查 |
| `entry` | 走廊 1.7 m 视高，朝向走廊内侧 | 入户观察 |
| `living` | `living` 房间，否则最大非走廊房间（含沙发/桌的公共起居区） | 客厅视角 |
| `bedroom` | 首个 `bedroom` 房间，否则最大非走廊房间 | 卧室视角 |
| `walkthrough` | 最大起居室门内 0.8–1.5 m，1.62 m 视高，FOV 68° | 第一人称漫游出生点 |

`walkthrough` 不再默认落在公共走廊：优先选择面积最大的非走廊房间，并尝试从该房间的门内起步、朝向房间中心；这样第一帧就是有家具、有窗、有天花板的真实室内，而不是站在开敞走廊里看天。若用户先点「入户 / 客厅 / 卧室」再点「漫游」，则直接续接当前 1.6 m 左右的室内机位，不瞬移到出生点。初始 pitch 会被限制在 `[-0.14, 0.08]` rad，避免机位目标点在家具上导致一进门就低头看地板。

OrbitControls 负责拖拽旋转/滚轮缩放；`nudgeCamera()` 沿相机前向/右向与 Y 轴做 0.35 m / 0.25 m 微调。中键改为 `PAN`，贴近 Sims 4 的平移手感。

**Sims 4 式建造相机与墙体剖切**

- 墙体三态 `WallDisplayMode = 'full' | 'cutaway' | 'down'`，默认 `cutaway`。`buildWalls()` 把每段墙的 mesh/edges、底标高与原始高度记入 `wallRecords`；`applyWallMode()` 在 cutaway 时把墙按 1.14 m 上限缩放并重定位，低于切线的过梁直接隐藏。
- cutaway 不再整组隐藏门窗：`buildOpenings()` 收集门/窗材质，`applyWallMode()` 给它们设置 `clippingPlanes = [y ≤ 1.14 m]` 与 `clipShadows`，门扇、门框、窗框和玻璃被同一水平面真实剖切；只有 down 才隐藏完整开口组。
- `renderer.localClippingEnabled = true`；切回 full 时把 `clippingPlanes` 置空并 `needsUpdate`，避免裁剪残留。
- 屋顶视觉层只在 `wallMode === 'full' && roofVisible` 时显示；物理 `shadowRoof` 始终参与阴影。切回全墙时恢复视觉屋顶。
- 键盘：`Home / End` 循环三态，`Q / E` 绕目标旋转 45°，`Z / X` 推拉，`WASD` 平移，`T` 顶视；输入框聚焦或漫游中不拦截。
- 第一人称进入时记录 `preWalkWallMode` 并强制 `full`，退出时恢复；否则娃娃屋切线会破坏室内感。

**第一人称漫游（`firstPerson.ts` + `SceneViewer`）**

- 点击画布请求 Pointer Lock；鼠标 `movementX/Y` 控制 yaw/pitch，`WASD` / 方向键移动，`Shift` 疾跑，`Space` 跳跃，`E` 对视线中心 2.8 m 内的门/窗/电视/灯/灶台/水龙头/冰箱/洗衣机/座椅/床执行交互，`Esc` 释放鼠标。
- 坐卧姿态由 `WalkPosture = 'standing' | 'seated' | 'sleeping'` 表示；`usePostureFurniture()` 按家具旋转计算朝向，椅子坐高 `max(0.36, height × 0.55) + 0.8`，床上视高 `max(0.62, height × 0.7)` 且 pitch 1.18；坐姿使用 `pickSeatYaw()` 以“房间中心方向”为基准，在 ±1 rad 内按 `viewClarity()` 微调，让椅子看向室内而不是背靠墙、也不是正对邻房门板；坐卧中按 `E` 或输入 WASD 先起身。
- `standUp()` 不再固定前移 0.48 m：`findStandingPose()` 以家具中心为原点，按 0.62–1.85 m 四个正交方向 + 0.4–2.6 m 环扫采样，筛掉与墙体/家具 OBB 重叠的点，再用 `viewClarity()` 给每个落点 × 12 个方向打分，最后按 `score = 净空 + 室内加成 - 近门惩罚` 选最优点；`viewClarity = min(墙体净空, 门窗正前方距离)`，因此“能走”之外还要求“看得见”，醒来不会对着一块 0.9 m 的门板。`viewer3d` 自带逃生阀：若玩家圆心已经和碰撞体重叠，移动时跳过碰撞检测，保证任何情况下都能走出来。
- 起身镜头用 `postureTween`（0.34 s easeInOutQuad）在 `syncWalkCamera()` 里插值 y/pitch；睡眠为短过场，`Viewer3DView` 把时间跳到 08:00 并在 2.6 s 后调用 `standUpFromFurniture()`。
- 身体感：相机子节点挂低多边形右前臂、手掌、三指与带发光屏的小工具板（`depthTest = false`、`renderOrder = 40`，只在漫游且非睡眠时显示）；走路按步幅 0.62 m（疾跑 0.78 m）触发 WebAudio 程序化脚步噪声，首次锁定鼠标时创建 AudioContext。
- 门扇仍是独立 pivot，按 `0/30/60/90°` 状态缓动到目标角，开合是绕铰链旋转，不是贴图切换。
- `pickAtCenter()` 用屏幕中心 NDC 发射射线，复用 `findInteractiveAncestor()` 与 `onWalkInteract` 回调；交互仍写回 viewer store，因此 3D 画面、右键菜单和 HUD 状态一致。
- `pickWalkTarget()` 是 HUD 焦点与 `E` 的统一入口：先走射线；射线没命中可交互物体时，`pickAimAssist()` 在 2.2 m、水平 52° 视锥内找最近的可交互家具（取家具 OBB 上离相机最近的点，按家具本地坐标夹取），并用 `wallsBlock()` 做 2D 线段遮挡判定，所以隔着墙不会被“吸”过去。书桌椅、被桌板挡住的椅子由此恢复可点，不必把准星压在椅面上。
- 中心射线先经 `firstSolidHit()` 跳过墙体描边、房间标签 Sprite 等装饰：这些对象覆盖在所有表面之上，距离常为 0，若不过滤会让 E 永远命中“空气”。过滤后只允许最近的实体 Mesh 阻挡或承接交互，既保证可点电视/门，也保留隔墙不可交互。
- 纯函数 `moveWithCollision()` 负责圆与墙线段、旋转家具 OBB 的碰撞，采用子步进（最大 0.05 m）和轴分离滑动，防止高帧率穿透。帧步长上限放宽到 0.1 s，低帧率机器仍是同一步行速度；若起点已重叠碰撞体则放行移动（逃生阀），避免起身后被家具“夹”住无法移动。
- 近距遮挡淡出：`makeNearFade()` 收集门板/冰箱门的 `MeshStandardMaterial`，`updateNearFade()` 每帧比较相机与门板中心距离，进入 1.4 m 切 `transparent / opacity 0.34 / depthWrite false`，离开 1.7 m 恢复（滞回防抖），否则贴脸时整屏只有一个色块。
- 脚步声按脚下房间材质换音色：卫/厨瓷砖 760+220 Hz、木地板 470+120 Hz、走廊 320 Hz 低通噪声，落地额外 240 Hz 一记；`playFootstep()` 用 `performance.now()` 节流并复用同一个 AudioContext。
- 常量：视高 1.62 m、半径 0.24 m、步行 2.45 m/s、疾跑 4.15 m/s、重力 -13.5 m/s²、跳跃 4.35 m/s。
- 进入漫游自动打开屋顶（`setRoofVisible(true)`），退出时恢复进入前状态；否则抬头看到天空，室内感会崩。
- 漫游时隐藏日光卡、机位 dock、房间图例等覆盖层；锁定鼠标后显示十字准星和顶部操作条，未锁定时显示「点击画面开始行走」卡片。
- 锁定鼠标时给 `body` 加 `walk-immersive`：隐藏全局侧栏与页头、去掉画布内边距，3D 场景占满窗口；按 `Esc` 释放鼠标后恢复仪表盘布局。这是“我的世界式”第一人称沉浸感的关键一步。
- 位置/朝向每 240 ms 通过 `onWalkPoseChange` 回写 Pinia，并在 `localStorage` 持久化，刷新后可继续在原位置行走。

`.scene-overlay` 为了不阻挡 3D 画布设置了 `pointer-events: none`，因此 `.camera-dock`、`.scene-id`、`.light-card` 等交互层必须显式 `pointer-events: auto`。否则机位按钮虽然可见，点击会穿透到 canvas，表现为“无法切换视角”。

室内机位离房间标签 Sprite 太近时，标签会放大到遮住画面。`buildLabels()` 将房名放入 `labelGroup`，`updateLabelVisibility()` 在每帧按“机位 + 相机到目标距离”隐藏标签：仅远距鸟瞰显示房名，入户/客厅/卧室/漫游保持干净视野。

右键拾取链路：

1. canvas `contextmenu` 阻止默认菜单并调用 `pickAt(clientX, clientY)`；
2. `pickAt` 用 `getBoundingClientRect()` 把客户端坐标转 NDC；
3. `Raycaster.setFromCamera()` 后 `intersectObjects(root.children, true)`；
4. 沿命中对象向上查找 `userData.interactive`，返回 `{ kind, objectId, label, roomName }`；
5. `ViewerStage.showContextMenu()` 按 stage 局部坐标定位，224 px 宽、门/窗 248 px 高、其他 190 px 高，钳制在 stage 边界内；
6. 菜单项写入 viewer store，`watch(interactionState)` 调 `SceneViewer.applyInteractions()`，门扇用 `animateDoors()` 每帧向目标角插值。

支持类型：`door / window / tv / light / stove / faucet`。门 0/30/60/90°，窗 0/45/90°，电视与灯开关，灶台点火/熄火，水龙头启停。状态写入 `localStorage` key `landlord-sandbox:viewer:<layoutId>`。

**状态持久化门禁**

- 写入对象为 `{ schemaVersion: 5, layoutVersion, floorLevel, roofVisible, wallMode, cameraPreset, interactionState, walkPose }`；`interactionState` 增加 `fridges / washers`。
- 读取时 `schemaVersion` 与 `layoutVersion` 必须同时匹配当前户型版本；旧 schema、旧户型版本、损坏 JSON 都不会进入场景，并删除对应 key。
- 切换 layout 时清空上一个 layout 的 `interactionState`，并按当前 `plan` 中仍存在的 door/window/tv/stove/faucet/light ID 过滤，避免不同项目复用 `room-a101` 这类 ID 时串状态。
- `ViewerStage` 会等 `loadState` 进入 `ready/missing/error` 后再实例化 3D，避免初次挂载时用 starter seed 的 version 1 误判服务端 version 10 缓存过期。

**生命周期安全**

- `rebuild()` 是事务式重建：先在新的 `THREE.Group` 上构建完整场景，成功后加入 scene、移除并 dispose 旧 root；任一步失败则 dispose 新 root 并恢复旧 root、交互 Map 与 `walkWorld`，旧画面不会变空。
- `dispose()` 释放几何、材质与 `map/emissiveMap/alphaMap/normalMap/roughnessMap/metalnessMap/aoMap/lightMap/bumpMap` 等纹理，移除 pointerlock/keydown/keyup/mousemove/resize/contextmenu/webglcontext 监听，并调用 `forceContextLoss()`。

### 4.5 渲染安全

- `isWebGLAvailable()` 在挂载前探测 WebGL / WebGL2；不可用时显示 fallback 卡片，不初始化 Three.js。
- 监听 `webglcontextlost`：阻止默认行为、停止渲染、显示「上下文丢失，请重载」。
- 监听 `webglcontextrestored`：重建场景并恢复。
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`，上限 2 保证高分屏帧率。
- `ResizeObserver` 同步 camera aspect 与 renderer size；卸载时 `dispose()` 几何、材质、纹理，移除 canvas。
- OrbitControls：左键旋转、滚轮缩放；右键被 `contextmenu` 拦截用于物体互动，不再作为平移键。
- `FloorplanViewer` 不放进 Vue 的 `ref/reactive/setupState`，而是由 `viewerRuntime.ts` 用 `WeakMap<HTMLElement, FloorplanViewer>` 挂在宿主元素上；传入构造器/rebuild 的户型先 `toRaw()`。Three.js 的 Scene、Camera、WebGLRenderer 都是不可序列化对象，不能被 Vue 深度响应式代理；否则 Vue Devtools/状态检查可能触发 `structuredClone` 的 `DataCloneError`。
- 2D 历史快照 `cloneFloorplan()` 使用 JSON 序列化剥离 Vue Proxy，避免 `structuredClone(reactiveProxy)` 抛错；`SnapshotHistory` 默认克隆也带 JSON 回退。

## 5. 租客玩法

### 5.1 人物与种子

| 租客 | 房间 | 月租 | 租金状态 | 工单 |
| --- | --- | ---: | --- | --- |
| 陆嘉宁 | A-101 | ¥3,200 | `PAID` | 无 |
| 陈志远 | A-102 | ¥3,600 | `OVERDUE` | 门锁 `IN_PROGRESS` |
| 苏晴 | B-201 | ¥3,400 | `PAID` | 给排水 `PENDING` |
| 周予安 | B-202 | 看房客户 | `NONE` | 无 |

默认选中陈志远，进入页面即可看到逾期账单和处理中工单。

### 5.2 追加式消息

`POST /threads/{threadId}/messages` 的职责：

1. 校验线程和租客；
2. 若带 `effects.repair`，校验当前状态与目标状态合法；
3. 若带 `effects.rent`，校验不是看房客户、本期未支付；
4. 对内容做前后端同语义的监控决策（`RETAIN / FLAG / TRUNCATE / BLOCK`）；
5. `TRUNCATE / BLOCK` 时不执行 effects，消息 `content` 保留原文、`display_content` 写占位符，并自动生成纯证据包；
6. 在同一事务中插入消息、更新工单/租客、更新线程时间、回填 `evidence_id`；
7. 返回新消息、最新租客、当前线程全部工单与可选的证据摘要。

`effects` 是「把业务动作写进对话」的载体，避免前端先发消息再单独改状态造成部分成功：

```json
{
  "sender": "landlord",
  "content": "已受理，师傅今天下午上门。",
  "effects": { "repair": { "ticketId": "repair-chen-lock", "status": "IN_PROGRESS" } }
}
```

收租同理：

```json
{ "sender": "landlord", "content": "已确认收到本期房租。", "effects": { "rent": { "action": "CONFIRM_PAYMENT" } } }
```

`action: "REMIND"` 只追加催租消息，不改变账单状态。

### 5.3 报修状态机

```text
PENDING ──受理──> IN_PROGRESS ──完结──> RESOLVED
   │                  │
   └────── 不可跳级 / 不可回退 ──────┘
```

前端 `stateMachine.ts` 与后端 `REPAIR_TRANSITIONS` 双重校验。非法请求返回 409 `INVALID_REPAIR_TRANSITION`，并附当前状态。

每次流转写入 `repair.history`：

```json
{ "type": "accepted", "at": "2026-12-06T...", "note": "已受理，师傅今天下午上门。" }
```

### 5.4 内容监控、截断与纯证据

前后端各自实现同语义规则，前端负责输入提示与乐观消息，后端是最终裁决：

| 动作 | 触发 | 对话流 | effects | 证据 |
| --- | --- | --- | --- | --- |
| `RETAIN` | 无命中 | 原文 | 执行 | 不生成 |
| `FLAG` | 低风险命中，score < 40 | 原文 + 风险 chips | 执行 | 不生成 |
| `TRUNCATE` | score ≥ 40 或强制截断规则 | 占位符 | 不执行 | 自动生成 |
| `BLOCK` | score ≥ 75 或强制阻断规则 | 占位符 | 不执行 | 自动生成 |

规则覆盖：手机号、微信、QQ、变体联系方式、邮箱、外部链接、站外引流/私下交易、诈骗、威胁、不当用语、越权事务指令、重复刷屏、超长刷屏。阈值 `TRUNCATE_THRESHOLD=40`、`BLOCK_THRESHOLD=75`，占位符 `【因触发非正常内容规则已截断】`。

存储策略：

- `messages.content` 永远是原文，仅服务端与证据导出可读；
- `messages.display_content` 是对外展示文本，API 序列化优先使用；
- `messages.moderation_json` 保存完整决策供审计；API 对 `TRUNCATE/BLOCK` 消息把 `flags.excerpt` 与 `rule_hits.excerpt` 脱敏为 `【原文已封存】`；
- 租客列表 `lastMessagePreview` 使用 `COALESCE(display_content, content)`，避免侧栏泄露原文；
- 证据包通过独立接口读取，列表/详情/导出均记录 `evidence_id`。

证据链在 `backend/app/services/evidence.py` 中生成：

```text
previous_hash = 上一条证据的 head_hash（首条为 GENESIS）
EVIDENCE_CREATED  { evidenceId, trigger, action, riskScore, subjectRoles }
MESSAGE_SNAPSHOT { originalContent, displayContent, contextBefore, contextAfter }
EVIDENCE_SEALED   { createdAt, createdBy, previousHash }
head_hash = SHA256(canonical_json(chain))
```

`DisputeEvidence` 字段：证据 ID、`threadId`、`tenantId`、`repairId`、`messageId`、触发类型、状态、动作、风险分、阈值、涉事角色、规则命中、原文/展示文本、前后上下文、备注、创建时间/操作人、`previousHash`、`headHash`、`chain`；摘要对象额外带 `contextBeforeCount / contextAfterCount / chainLength / redacted`。导出时附带 `integrity.algorithm = "SHA-256"`、`verified`、`digest`（headHash）、`canonicalDigest`、`fileDigestPolicy = "sha256(response-bytes)"`。

前端 `MessageBubble.vue` 对被截断/阻断消息不再按原文字符偏移高亮，而是显示“已阻断/已截断 · 原文仅证据包可见”、风险分与“查看证据”；`OperationsPanel.vue` 提供证据列表、详情、单条导出、报修争议/收租冲突/手动升级按钮。

生产环境应接入统一内容安全服务、人工审核队列、申诉与 PII 加密；正则仅作为离线提示。

### 5.5 导出与校验

导出载荷：

```json
{
  "schemaVersion": 1,
  "exportedAt": "...",
  "tenant": {},
  "thread": { "messages": [] },
  "repairs": [],
  "evidence": [],
  "summary": {
    "messageCount": 2,
    "flaggedMessageCount": 0,
    "repairCount": 1,
    "evidenceCount": 0,
    "evidenceReturned": 0,
    "evidenceTruncated": false,
    "repairStatuses": { "PENDING": 0, "IN_PROGRESS": 1, "RESOLVED": 0 },
    "checksumScope": "canonical-json-excluding-integrity;file-digest=sha256(response-bytes)"
  },
  "integrity": {
    "algorithm": "SHA-256",
    "digest": "...",
    "canonicalDigest": "...",
    "fileDigestPolicy": "sha256(response-bytes)",
    "evidenceTruncated": false
  }
}
```

- 服务端和前端导出都把对象键递归排序、去掉 `undefined`，再 JSON 序列化；
- 对「不含 integrity 的完整载荷」做 SHA-256，写入 `X-Canonical-SHA256` 与 `integrity.canonicalDigest`；
- 对实际响应字节再做 SHA-256，写入 `X-Content-SHA256`，可直接用 `hashlib.sha256(response.content)` 复算；
- 证据超过 200 条时 `evidenceReturned < evidenceCount` 且 `evidenceTruncated=true`，不静默截断；
- 响应头 `Content-Disposition: attachment; filename="thread-...-export.json"`。

注意：SHA-256 只能证明「导出后未被无意修改」，不证明来源可信。生产应使用服务端私钥 HMAC 或数字签名。

## 6. 后端与数据库

### 6.1 表

| 表 | 主键 | 关键字段 |
| --- | --- | --- |
| layouts | layout_id | version, data_json, updated_at |
| tenants | id | role, room_id, monthly_rent_cents, rent_status, trust_score, anxiety_score, satisfaction_score, mood |
| threads | id | tenant_id FK, type, created_at, updated_at |
| messages | id | thread_id FK, sender, kind, content, display_content, flags_json, moderation_json, evidence_id, meta_json |
| repairs | id | thread_id FK, tenant_id FK, room_id, status, history_json, assignee, sla_hours, sla_due_at, estimated_cost_cents, actual_cost_cents, resolution_note |
| dispute_evidence | id | thread_id, tenant_id, repair_id, message_id, trigger, action, risk_score, rule_hits_json, original_content, display_content, context_before_json, context_after_json, previous_hash, head_hash, chain_json, created_at, created_by |
| game_sessions | id | day, total_days, status, started_at, settled_at |
| daily_tasks | id | session_id, day, code, kind, title, description, target_id, status, reward, penalty, progress, completed_at, failed_at |
| daily_settlements | id | session_id, day UNIQUE, score, grade, task_results_json, bonuses_json, penalties_json, next_day, completed, created_at |
| ledger_entries | id | tenant_id, thread_id, period, entry_type, amount_cents, occurred_at, note, message_id；`(tenant_id, period, entry_type)` 对 CHARGE/PAYMENT 唯一 |
| scene_snapshots | id | layout_id, room_id, tenant_id, repair_id, case_id, camera_preset, floor_level, time_of_day, azimuth, elevation, image_data_url, image_digest, caption, created_at, created_by |
| dispute_cases | id | thread_id, tenant_id, repair_id, title, status, decision, note, compensation_cents, created_at, closed_at |
| dispute_case_events | id | case_id, event_type, payload_json, created_at |

`db.py` 还包含 `PRAGMA foreign_keys = ON`、`migrate_db()` 与演示种子。`migrate_db()` 用 `PRAGMA table_info` 检测旧库并 `ALTER TABLE` 补 `display_content` / `moderation_json` / `evidence_id`，同时 `CREATE TABLE IF NOT EXISTS dispute_evidence`；种子以 `INSERT OR IGNORE` 保证幂等。

### 6.2 事务边界

收租/报修状态变更、消息插入与证据封存在 `with connection:` 中完成。SQLite 的写事务保证同成同败。证据链写入前先读取 `dispute_evidence` 最新 `head_hash`，再把新链的 `previous_hash` 指向它；生产多实例需加行锁/串行化写入，避免并发分叉。生产迁移 PostgreSQL 时，使用：

```sql
BEGIN;
INSERT INTO messages ...;
UPDATE repairs SET status = ... WHERE id = ? AND status = ?; -- 乐观条件
COMMIT;
```

并增加 `client_message_id` 唯一约束实现幂等重试。

### 6.3 经营闭环事务

- `services/operations.py` 是经营事实源：任务模板、任务评估、账本汇总、SLA 汇总、日终结算、快照查询。
- `routers/operations.py` 只做鉴权占位、参数校验和响应组装，不把业务规则写进路由。
- 日终结算在单个 `with connection:` 中完成：
  1. 校验 `day` 等于当前 `game_sessions.day`，否则 `409`；
  2. 重新评估当天任务，冻结为 `DONE / FAILED`；
  3. 汇总任务奖励/惩罚、账本、SLA、快照与案卷，并调用 `services/decisions.settle_decision_day()` 扣日固定成本、写 `decisionRecap`，再裁剪到 0–100 分并映射 S/A/B/C/F；
  4. 现金 `<0` 时追加“透支 -20”、`grade=F`、`nextDay=null`、`completed=true`，否则未完成任务扣减租客信任、增加焦虑；
  5. `INSERT INTO daily_settlements`（`day` 唯一）并推进 `game_sessions.day`。
- 账本支付由 `record_rent_payment()` 追加；种子期已 `PAID` 的租客可能有占位 `PAYMENT`（无 `message_id`），确认收租时在同一事务内回填 `thread_id / message_id / occurred_at`，保持 append-only 且可追溯。
- SLA 不单独存储状态：`sla_meta(due_at, now, status)` 在序列化时派生 `ON_TRACK / DUE_SOON / BREACHED / MET`，避免定时任务与状态漂移。
- 3D 快照由 `SceneViewer.captureSnapshot()` 读取 WebGL canvas（`preserveDrawingBuffer: true`），转 data URL；后端校验 MIME/大小/base64 后计算图片 SHA-256，不信任客户端摘要。
- 案卷 `resolve` 使用条件 `UPDATE ... WHERE status = 'OPEN'`，`rowcount = 0` 返回 `409 CASE_CLOSED`；调解结果写入事件流并改变租客关系。
- 前端 `stores/operations.ts` 只缓存服务端事实；`stores/feedback.ts` 负责 toast/音效/静音；`OperationsStrip`、`LedgerCard`、`DisputeCasePanel`、`RepairActionDialog` 不自行推导任务完成。

### 6.4 经营决策最小闭环

- **单一事实源**：`services/decisions.py` 管 `decision_economy / rental_applicants / decision_events` 三表；`routers/decisions.py` 只做参数与错误码映射，状态由 `decision_state()` 一次组装。
- **定价**：`pricing_analysis()` 是纯逻辑，市场基准 `area_m2 × 8000` 分；`ratio=rent/market` 推导需求分、候选人数、成交天数与市场结论。挂牌价与市场偏离直接写进候选的 `fit_score / will_accept / agreed_rent_cents`。
- **签约原子性**：`accept_applicant()` 在一个事务里校验 `ALREADY_LEASED / NOT_OPEN / REFUSED`，创建租客、线程、system 入住消息、CHARGE/PAYMENT，现金加首月租金，其他 OPEN 全部 REJECTED；重复请求不会生成第二个租客。
- **事件与复盘**：`resolve_event()` 用条件状态 `OPEN` 防重复，现金/信任与事件同事务落账；`settle_decision_day()` 扣固定成本并生成 `cashDifferenceCents = alt_cash - chosen_cash`、`trustDifference = alt_trust - chosen_trust`，结算层只读复用。
- **中途接入**：首次建 `decision_economy` 时按 `session.day - 1` 补记日成本，避免老存档在第 3 天凭空拿到完整三天现金。
- **前端边界**：`stores/decisions.ts` 只缓存服务端事实；`DecisionBar / DecisionDialog` 不自行算匹配或现金，接受/事件后调用 `gameplay.refreshRoster()`，保证名录与决策台同源。

### 6.5 第二批边界与证据一致性

- **身份边界**：`sender=system` 由外部客户端提交时一律 403；`X-Actor-Role` 若存在必须与 `sender` 一致，租客 `X-Actor-Id` 必须等于线程租客；租客消息禁止 `effects` 和非 `text` 类型，`effects` 只有房东可触发。
- **阻断语义**：消息命中 `BLOCK/TRUNCATE` 时 `kind` 强制回退为 `text`，原始 effects 写入 `meta.effectsSuppressed`，业务动作不执行；报修描述被阻断时不创建工单，只提交证据并返回 422 `REPAIR_CONTENT_BLOCKED`。
- **证据最小暴露**：列表只返回摘要（原文/上下文脱敏、`chain=[]`）；单条详情默认脱敏，原文需 `X-Actor-Role: landlord` + `X-Evidence-Access: raw` + `includeRaw=true`；导出强制 raw 授权。
- **证据链绑定**：`dispute_evidence(thread_id, previous_hash)` 唯一索引 + `BEGIN IMMEDIATE` 串行写；`verify_chain()` 重新计算当前 `original_content/display_content/context/rule_hits` 的 payload 摘要，字段被篡改时 `verified=false`。
- **导出摘要**：`X-Canonical-SHA256` 是 canonical JSON 摘要，`X-Content-SHA256` 是实际响应字节摘要；证据超过 200 条时 `evidenceTruncated=true`，不静默伪装完整。
- **前端回包归属**：`stores/gameplay.ts` 在发起请求时捕获 `threadId/tenantId/requestSequence`，回包不匹配当前上下文则丢弃；消息与报修带 `clientRequestId`，服务端唯一索引兜底幂等。

### 6.6 测试

- 当前基线：前端 Vitest 17 文件 149 项、后端 pytest 56 项、`vue-tsc --noEmit` 与 `vite build` 通过。
- `backend/tests/test_decisions.py` 新增 6 项：市场公式、高租金候选减少/拒绝、签约租客+账本+现金、拒绝候选 409、事件幂等与复盘、三日透支 F 级失败。
- `utility.test.ts` 新增 14 项：50 cm 吸附、墙内禁落、L/Z 正交路由、避开门洞与 Z 形择优、600 cm 只连同类型最近点、删除点位/管段的级联、LEAK/BROKEN 状态、并查集连通分量、全房间覆盖、LEAK/BROKEN 对覆盖的折扣。
- `frontend/src/__tests__/floorplan.test.ts`：吸附、房间、单段墙、开口 clamp、重叠、级联删除、命中优先级、房间蓝图复制（墙/门窗/家具）、Undo/Redo、409 删除墓碑合并、家具边界 clamp、校验、家具规格/旋转 AABB/空间规则/种子一致性（40 项）。
- `floorplanStore.test.ts`：非 404 加载失败禁止保存、404 首次创建可保存、一键房间（4 墙 + 1 门 + 选中）（3 项）。
- `operations.test.ts`：SLA 色调/标签、租客情绪文案（3 项）。`viewer3d.test.ts`：时间映射、楼层太阳修正、太阳位置、墙体切分、门/窗图元、家具转换、屋顶包围盒、边界（13 项）。
- `gameplay.test.ts`：监控决策、截断/阻断、刷屏、高亮、状态机、导出摘要与校验、文件名（9 项）。
- `gameplayStore.test.ts`：旧线程证据回包丢弃、乐观消息按目标线程替换、发送中防重复提交（3 项）。
- `firstPerson.test.ts`：墙阻挡、沿墙滑动、门洞通过、旋转家具 OBB、pitch/前向（5 项）。
- `viewerStore.test.ts`：schema/layoutVersion 匹配恢复、旧 schema/旧版本/损坏 JSON 丢弃、版本变化清理旧对象 ID、写出 schema/版本并拒绝非法 walkPose（5 项）。
- `selection.test.ts`：整组平移（墙/门/家具同步）、90° 旋转、房间碰撞、无门房间自动补门、蓝图重建与自动门窗（5 项）。
- `frontend/e2e/viewer-smoke.mjs`（Playwright + 本机 Chrome）：3D 加载、全墙/半墙/无墙切换、漫游 Pointer Lock、W 位移与 walkPose 持久化、Esc 释放、3D→2D→3D 路由往返、reload 恢复、547 宽无横向溢出、2D 属性抽屉与拖拽建房。
- `frontend/e2e/fifth-smoke.mjs`：2D 框选多对象、单房间存蓝图并放置（房间数 +1）、第一人称冰箱 E 开门、椅子坐下/起身 HUD。
- `backend/tests/test_api.py`：健康检查、户型读写、串行/并发 409、404、家具边界与悬空引用、消息截断与证据、证据链列表/导出、报修争议、非法状态跳转、收租、报修创建、导出头与摘要、经营状态/结算、账本支付唯一、SLA 派单/完结、快照摘要、案卷生命周期、身份/effects 边界、阻断报修不落单、证据摘要/raw 授权、字段篡改校验、消息/报修幂等、证据链并发防分叉（25 项）。

## 7. 设计取舍

| 取舍 | 原因 | 生产建议 |
| --- | --- | --- |
| 快照 Undo/Redo | 数据小，级联删除逆操作复杂 | 保留，或改为命令 + 快照混合 |
| 前端正则 + 后端正则 | 原型可离线预览 | 统一内容安全服务，前端只做提示 |
| 三份种子 JSON | 便于前后端各自独立启动 | 改为单一 seed 服务或构建期导入 |
| SQLite | 零运维、单文件演示 | PostgreSQL/MySQL + 迁移脚本 |
| 同 ID 本地优先合并 | 可解释、易实现 | 对象级 patch + 三方合并 + 审计 |
| Canvas 2D 自绘 | 完全掌控吸附/命中/渲染 | 保留纯几何层，替换渲染层即可 |

