# 房东模拟器 · 开发后测试提示词包（配套 DEEPSEEK-PROMPTS-INNOVATION.md）

> 用途：DeepSeek 每完成一个批次，你把这个包里的对应块贴给它，让它**自己先跑测试、贴出结果**，你再人工抽查。
> 核心原则：**不通过就不许说“完成了”**。所有测试必须复用项目现有基建，不许另起炉灶。

---

## 目录

- 块 T0：通用测试底座（每次自测必带）
- 块 T1–T5：批次 1–5 的专项测试提示词（各批次完成后单独贴）
- 第二部分：你的人工验收脚本（浏览器手动路径 + 一键 curl，复制即可跑）
- 附：DeepSeek 常见“假通过”识别清单

---

# 块 T0 · 通用测试底座（每次自测对话最前面粘贴）

````text
你刚完成了一项开发任务。现在进入强制自测阶段。在给出任何“完成”结论之前，你必须按顺序跑完下面的测试并把真实输出贴出来。禁止编造、禁止省略、禁止用“应该没问题”代替执行结果。任何一步失败都要先修复再重报。

【测试环境】
- 前端 http://127.0.0.1:5173，后端 http://127.0.0.1:8000，Chrome 在 C:\Program Files\Google\Chrome\Application\chrome.exe。
- 服务已在运行。若你改动了后端表结构或 schema，需要重启后端再测，重启后先 curl /api/v1/health 确认 200。

【必跑命令（逐条执行，贴出完整尾部输出与退出码）】
1. cd frontend && npm run typecheck        → 必须 0 error
2. cd frontend && npm test                 → 必须全绿，贴出 passed/failed 数
3. cd frontend && npm run build            → 必须成功（vue-tsc + vite build 都过）
4. cd backend && .venv\Scripts\python.exe -m pytest -q   → 必须全绿，贴出 passed/failed 数
5. curl http://127.0.0.1:8000/api/v1/health  → 必须 200 且 status=ok
6. curl http://127.0.0.1:5173/               → 必须 200

【必跑浏览器冒烟（复用现有脚本，不要自己重写）】
7. cd frontend && node e2e/viewer-smoke.mjs   → 必须 PASS 到底，无 pageerror/console error
8. cd frontend && node e2e/fifth-smoke.mjs    → 必须 PASS 到底

【零回归硬检查】
9. 控制台零 error（favicon 除外）；接口零非预期 4xx/5xx。
10. 547×567 与 1512×900 两种视口都无横向溢出：documentElement.scrollWidth === clientWidth。
11. 所有改动都在 undo/redo 栈里；刷新页面后新功能状态可恢复（若设计上应持久化）。
12. schemaVersion 门禁仍有效：往 localStorage 塞 schemaVersion:1 的假缓存，刷新应被丢弃且不白屏。

【你为该批次新增的测试（若批次提示词要求了单测，必须逐个点名跑）】
- 逐个列出：测试文件路径 | 覆盖了哪个验收编号 | 执行结果。

【输出格式（严格）】
1) 测试结果表：命令/脚本 | 结果(PASS/FAIL) | 证据(关键输出行或截图路径) | 退出码。
2) 失败项清单：命令 | 失败原因 | 你做了什么修复 | 修复后是否重跑通过。
3) 若全部通过，用一句话说明“哪些验收编号被自动化测试覆盖，哪些只能人工验收”。
4) 不许出现“已完成”“可以试试”这类结论性空话——只贴证据。
现在开始，从命令 1 顺序执行。等待我给出你所在批次的专项补充测试。
````

---

# 块 T1 · 批次 1（地基修复）专项自测

````text
在【块 T0】全部通过后，额外完成以下定向验证，贴出真实输出：

1. P0 一键房间→一键布置断链（必须自动化复现修复前后差异）
   写一个临时 e2e 脚本（放 frontend/e2e/_verify-quickroom.mjs，测完保留）：
   - 打开 #/floorplan，记录初始“N 房间 / M 家具”。
   - 点“一键房间”，断言新房间 functionType 不是 'other'（从 localStorage 的 layout JSON 读）。
   - 直接点“一键布置”，断言家具数增加 ≥3，且 toast 不含“没有可自动布置的空房间”。
   - 按 Ctrl+D 之外再测：点“一键房间”按钮后立刻按 Ctrl+Z，断言房间数回退。
   - 贴出：脚本路径 + PASS/FAIL + 关键断言输出。

2. Ctrl+Z 焦点陷阱
   - 在脚本里断言：点工具按钮后 document.activeElement.tagName 不是 BUTTON（或 Ctrl+Z 已放行）。
   - 再断言：在房间名 INPUT 里输入文字后按 Ctrl+Z，文字被撤销而房间没有被 undo。

3. 演示数据四态
   - curl /api/v1/tenants，贴出 4 位租客的 rentStatus 与 role，断言覆盖 PAID/OVERDUE/待修/PENDING 报修/prospect 至少四类。
   - 重新 seed 后端（或确认你改了 seed），确认首次启动能复现四态。

4. Esc 关闭
   - 脚本里打开结算面板按 Escape，断言 .settle-card 消失；打开报修对话框按 Escape，断言 .repair-backdrop 消失。
   - 断言关闭后焦点回到触发按钮。

5. 规则提示折叠
   - 断言空间规则面板中“尚未标注功能”类提示合并为 1 条 + 可展开按钮存在。

任何一条 FAIL 都回去修，改完从 T0 命令 7 起重跑。输出按 T0 的 4 段式。
````

---

# 块 T2 · 批次 2（户型逆向 + 房源档案）专项自测

````text
在【块 T0】全部通过后，额外完成以下验证：

1. 纯函数单测：inferRoomSemantics()
   - 写 frontend/src/__tests__/inferRoomSemantics.test.ts，至少 4 个用例：
     a. 小面积(≤6㎡)+紧邻卫生间墙 → bathroom；
     b. 大面积(≥14㎡)+含沙发家具 → living；
     c. 中等面积+含床 → bedroom；
     d. 全空房间+无邻接信息 → 有确定的兜底结果且不抛错。
   - npm test 必须包含并全绿，贴出该文件的 passed 数。

2. 户型逆向全链路 e2e（写 frontend/e2e/_verify-reverse.mjs，测完保留）
   - 用 e2e/sample-floorplan.png 走“描图 → 识别墙线 → 逐段确认 → 闭合墙线”。
   - 断言：新增房间数 ≥1、新房间有 functionType 且名称不是“房间 N”、属性面板确认条出现。
   - 断言：废除Facade后点确认不会重复建墙（墙体数不异常增长）。

3. 房源档案 CRUD
   - curl POST/GET 房源档案接口（贴出你新增的路由），断言保存后刷新可读、字段不丢。
   - 后端加 pytest：test_listing_profile.py，覆盖 创建→读取→更新→版本冲突(409)，贴出 passed。

4. 完整度评分
   - 断言：空档案时分数 < 40；填满档案+标注全部房间+布置家具后分数 ≥ 80。
   - 断言每项可点开并定位到对应房间/字段（DOM 断言或截图）。

5. 数据迁移
   - 用旧版 v4 户型 JSON PUT 到后端，断言自动升级到 v5 且 utility 为空数组、不报错。
   - 断言：往 localStorage 塞 schemaVersion:1，刷新后 3D/2D 不白屏且丢弃旧缓存。

6. 美术反面清单抽查：截图 #/floorplan，确认无 emoji 图标、无紫蓝渐变、圆角≤20px。

输出按 T0 的 4 段式，FAIL 先修再重报。
````

---

# 块 T3 · 批次 3（水电燃气管线）专项自测

````text
在【块 T0】全部通过后，额外完成以下验证：

1. 纯函数单测：orthoToolRoute()
   - 写 frontend/src/__tests__/orthoToolRoute.test.ts，至少 5 个用例：
     a. 两点水平对齐 → 直线；
     b. 两点斜向 → L 形恰好一个拐点，且每段水平或垂直；
     c. 门洞挡在直连路径上 → 路径绕开门洞；
     d. 点到线投影吸附：鼠标偏离墙 15cm 内 → 吸到墙上；偏离 60cm → 不吸；
     e. 起终点重合 → 返回空路径不抛错。
   - npm test 贴出 passed 数。

2. 图计算单测：连通分量
   - 写 utilityNetwork.test.ts：3 个用例（全连通 / 分两个分量 / 孤立点），断言覆盖结论正确。

3. 3D 管线渲染与状态 e2e（frontend/e2e/_verify-utilities.mjs，测完保留）
   - 2D 放 2 个给水点 → 断言生成 1 条 route、path 每段正交。
   - 把 route 状态改 LEAK → 进 #/viewer 截图，断言画面出现红色闪烁元素且流动停止（读 texture.offset 在两帧间是否变化）。
   - 断言：连续拖拽旋转相机 2 秒，管线几何重建次数为 0（用计数器或 console 埋点），证明脏标记生效。
   - 断言：同 kind 管线被合并（draw call 数不随管线数量线性增长，读 renderer.info.render.calls）。

4. 迁移与门禁
   - v4 → v5 迁移：老数据 PUT 后 rooms/furniture 不变、utility 为空。
   - schemaVersion 门禁：塞旧缓存刷新不白屏。

5. 后端：新增 utility 字段的保存/读取 pytest（test_utilities.py），贴出 passed。

6. 美术抽查：截图确认管线三色正确、无彩虹色、LEAK 不是全屏闪。

输出按 T0 的 4 段式，FAIL 先修再重报。
````

---

# 块 T4 · 批次 4（智能家居联动）专项自测

````text
在【块 T0】全部通过后，额外完成以下验证：

1. 拓扑求值与环检测单测（frontend/src/__tests__/smartLogic.test.ts）
   - 至少 6 个用例：AND/OR/NOT/TIMER 各 1、无环拓扑求值顺序 1、成环被拒 1。
   - 断言成环时返回明确的成环节点对，供 toast 使用。
   - npm test 贴出 passed 数。

2. 连线交互 e2e（frontend/e2e/_verify-smart.mjs，测完保留）
   - 拖“门磁 → 玄关灯”连线：断言 2D 出现正交连线；切 #/viewer 开门后对应灯状态为 on（读 viewerStore 或 localStorage）。
   - 尝试连成一圈：断言连线被拒、出现 --danger 虚线预览、toast 含成环节点名。
   - 套用“漏水报警”模板：把水管设 LEAK，断言 alarm 触发；进 #/gameplay 断言该租客线程出现 system 消息且正文含时段/报警信息。

3. 身份边界回归（关键，别漏）
   - curl 伪造 sender=system 发消息 → 必须 403 + SYSTEM_ACTOR_FORBIDDEN。
   - curl 跨租客 X-Actor-Id → 必须 403 + ACTOR_TENANT_MISMATCH。
   - curl 租客带 effects → 必须被拒（403/422）。
   - 贴出三条的实际状态码与 code。

4. 性能：智能节点 ≥30 个时，求值与渲染不卡顿（拖拽 2 秒无明显掉帧，贴 renderer.info 或帧计数）。

5. 美术抽查：节点类型色正确、连线非发光、无 emoji。

输出按 T0 的 4 段式，FAIL 先修再重报。
````

---

# 块 T5 · 批次 5（租客看房前了解）专项自测

````text
在【块 T0】全部通过后，额外完成以下验证：

1. 房源报告卡同源性 e2e（frontend/e2e/_verify-listing-report.mjs，测完保留）
   - 打开 #/viewer?guest=1，断言首屏出现房源报告卡，且包含七类信息：户型/面积/朝向采光/家具清单/水电燃气/智能设备/租金押付。
   - 断言每张卡数据来自同一 Floorplan：在 #/floorplan 改一个房间名或功能 → 回 guest 页刷新，报告卡对应条目随之改变。
   - 断言房间技术名已转人话（不出现“房间 4”，出现“厨房 1/卧室 1”）。

2. 定位联动
   - 点报告卡某房间“在 3D 中定位”→ 断言机位切换且该房间高亮（截图或 DOM className）。

3. 偏好匹配单测（listingMatch.test.ts）
   - 3 个用例：预算吻合/超预算/临界值，断言匹配度与理由文本非空、纯函数无副作用。

4. 预约闭环 e2e（复用并扩展现有 test_tour_bookings.py 风格）
   - 租客提交预约 → 断言“待房东确认 + 预约号”。
   - 房东 PATCH CONFIRMED → 租客端 15s 内变“已确认”，且线程出现 system 消息含时段。
   - 后端 pytest：确认预约写 system 消息（test_booking_confirm_message.py），贴出 passed。
   - 时段容量回归：第三个预约必须 409 TOUR_SLOT_FULL（复用现有测试）。

5. 导览到站
   - 进第一人称走到客厅 → 断言到站卡显示该房间在报告卡里的条目，且有“下一站”按钮。

6. 身份边界回归：同块 T4 第 3 条三条 curl，必须仍全绿。

7. 美术与窄屏：547×567 下报告卡单列、无横向溢出、无 emoji 图标。

输出按 T0 的 4 段式，FAIL 先修再重报。
````

---

# 第二部分 · 你的人工验收脚本（复制即可跑，不依赖 DeepSeek）

## 2.1 一键体检（终端，30 秒）

```bash
# 服务健康
curl -s http://127.0.0.1:8000/api/v1/health
curl -s -o /dev/null -w "frontend=%{http_code}\n" http://127.0.0.1:5173/

# 前端三件套（在 frontend 目录）
cd frontend && npm run typecheck && npm test && npm run build

# 后端
cd ../backend && .venv/Scripts/python.exe -m pytest -q

# 现有冒烟（无需新脚本）
cd ../frontend && node e2e/viewer-smoke.mjs && node e2e/fifth-smoke.mjs
```

## 2.2 五分钟人工走查（按顺序，发现问题记下复现步骤）

| # | 页面 | 操作 | 通过标准 |
|---|---|---|---|
| 1 | `#/floorplan` | 点“一键房间”→ 直接点“一键布置” | 新房间自动出家具，无需手动选功能 |
| 2 | `#/floorplan` | 接上一步按 Ctrl+Z | 一键房间被撤销；在输入框按 Ctrl+Z 仍是撤文字 |
| 3 | `#/floorplan` | 点“描图”→ 上传户型图 → 识别墙线 → 逐段确认 → 闭合墙线 | 生成带功能类型的房间，不是“房间 N” |
| 4 | `#/floorplan` | 打开房源档案，填租金/朝向/地址 → 保存 → 刷新 | 数据还在，完整度分数上升 |
| 5 | `#/floorplan` | 放两个给水点 → 看 2D 管线 | L 形正交走线，避开门洞 |
| 6 | `#/viewer` | 进 3D，关屋顶，把管线改 LEAK | 红色闪烁、流动停止；拖拽旋转不重建几何 |
| 7 | `#/floorplan` | 智能模式拖“门磁→玄关灯” | 出现正交连线；再连一圈被拒并提示 |
| 8 | `#/viewer` | 开门 | 玄关灯亮；进 #/gameplay 看到漏水报警 system 消息 |
| 9 | `#/viewer?guest=1` | 打开看房页 | 首屏是房源报告卡，七类信息齐全、名字是人话 |
| 10 | `#/viewer?guest=1` | 填偏好 → 提交预约 | 出匹配度与理由；显示“待房东确认+预约号” |
| 11 | `#/gameplay` | 找到该预约 → 确认 | 租客端 15s 内变“已确认”，线程有 system 消息 |
| 12 | 任意页 | 浏览器控制台 | 零 error、零非预期 4xx/5xx |
| 13 | 547×567 窗口 | 打开三个页面 | 无横向溢出、按钮可点 |
| 14 | 任意页 | 快速连点/双击关键按钮 | 无重复提交，toast 有幂等回执 |

## 2.3 身份边界 curl（安全红线，每次都要跑）

```bash
# 从 /api/v1/tenants 拿一个 thread_id 后：
TID=<你的 thread_id>

# 伪造 system —— 期望 403 SYSTEM_ACTOR_FORBIDDEN
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8000/api/v1/threads/$TID/messages \
  -H 'Content-Type: application/json' \
  -d '{"sender":"system","content":"伪造","clientRequestId":"t-check-1"}'

# 跨租客 —— 期望 403 ACTOR_TENANT_MISMATCH
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8000/api/v1/threads/$TID/messages \
  -H 'Content-Type: application/json' -H 'X-Actor-Role: tenant' -H 'X-Actor-Id: tenant-other' \
  -d '{"sender":"tenant","content":"越权","clientRequestId":"t-check-2"}'

# 重复结算 —— 第二次期望 409
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:8000/api/v1/operations/settle-day \
  -H 'Content-Type: application/json' -d '{"day":2}'
```

---

# 附 · DeepSeek “假通过”识别清单（你抽查时重点看）

| 现象 | 为什么是假通过 | 怎么戳穿 |
|---|---|---|
| 只说“已完成”不贴命令输出 | 没真跑 | 要求贴 T0 命令的完整尾部与退出码 |
| npm test 说全绿但没提新增测试文件 | 只跑了旧测试 | 要求逐个点名新测试路径与 passed 数 |
| 截图里功能在，但刷新就没了 | 没做持久化/状态恢复 | 要求刷新后复现同一状态 |
| “性能没问题”但没数据 | 没测 draw call/帧计数 | 要求贴 renderer.info.render.calls 或帧计数 |
| 说“兼容旧数据”但没测迁移 | 没测 v4→v5 | 要求贴旧 JSON PUT 后的响应 |
| 管线/智能功能只画了 UI 没接数据 | 假前端 | 改 2D 图纸后看报告卡/3D 是否随之变 |
| 权限测试全 200 | 没真测边界 | 要求跑 2.3 三条 curl，看是否为 403/409 |
| 美术“好看”但用了 emoji/渐变 | 审美跑偏 | 对照 DEEPSEEK-PROMPTS-INNOVATION.md 块 A 的 10 条反面清单逐条看 |

**一句话**：让 DeepSeek 贴“命令 + 退出码 + 断言输出”，你只信证据不信形容词；人工走查 14 步 + 身份边界 3 条 curl 全过，才算真正验收。
