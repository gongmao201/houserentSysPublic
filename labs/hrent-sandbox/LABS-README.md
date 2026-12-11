# hrent-sandbox · 实验室快照

这是《房东模拟器：户型与租客沙盒》的可运行代码快照，仅供实验、探针和切片毕业验证。

## 这是什么

- 一个独立的 Vue 3 + Vite + Three.js 前端，和 FastAPI + SQLite 后端。
- 一个“可测量的实验室”：户型、3D、报告卡、管线、智能规则、定价决策都能被操作、观测和导出。
- 一个“可毕业的模块库”：只有通过探针门槛的纯函数、契约和 UX 才允许迁入 `hrent-api` / `hrent-web`。

## 这不是什么

- 不是目标生产后端。SQLite 的 18 张表不会直接变成 MySQL 业务表。
- 不是目标前端页面。Vue 3 / Pinia 代码不会直接复制进 `hrent-web` 的 Vue 2.5 + webpack 3。
- 不是公开看房入口。`guest=1` 只是实验室路由，目标环境应使用发布快照 + `shareToken`。
- 不拥有真实租客、真实账单、真实合同；这些仍归目标项目的既有模块。

## 启动

```powershell
# 后端
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 前端（另一个终端）
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

浏览器打开 `http://127.0.0.1:5173/#/floorplan`。右下角“探针”是实验室入口。

## 验证

```powershell
cd backend
.\.venv\Scripts\python -m pytest -q

cd ..\frontend
npm run typecheck
npm test -- --run
npm run build

cd ..
node packages/contracts/check-boundaries.mjs
node frontend/e2e/_lab-verify.mjs
```

## 目录

| 路径 | 用途 |
| --- | --- |
| `frontend/src/engine/listing` | 房源报告卡纯函数，可无 UI 测试 |
| `frontend/src/engine/floorplan` | 户型几何、合并、校验、命中测试 |
| `frontend/src/stores/lab.ts` | 探针会话、事件队列、API 采样 |
| `frontend/src/components/lab/ProbeDock.vue` | 探针 HUD |
| `backend/app/services/scenarios.py` | 场景配置读取与校验 |
| `backend/scenarios/*.json` | 默认 / 真实 / 压力场景 |
| `backend/app/services/lab.py` | 探针运行、事件、导出 |
| `backend/app/routers/lab.py` | `/api/v1/lab/*` |
| `packages/contracts` | v5 户型契约、探针导出契约、边界检查 |
| `docs/probes` | 探针卡、毕业门槛、结果模板 |
| `docs/adr` | 关键取舍记录 |

## 当前边界

- `lab_probe_runs` / `lab_events` 是实验室遥测表，不是目标业务表。
- `backend/app/db.py` 的 `layouts` / `listing_profiles` / `tenants` / `messages` / `repairs` 等只服务沙盒演示。
- `X-Actor-Id` / `X-Actor-Role` 只用于实验室；迁入目标时必须换成 `token` 头 + `V2Context`。
- `sender=system` 只允许服务端产生；前端不得直写。
- 目标 `layout_json` 是 v1，本快照是 v5；禁止直接覆盖，必须先走显式转换。

## 毕业顺序

1. 数字孪生：`Floorplan` 纯函数 + 报告卡派生 + 3D 定位。
2. 管线诊断：`UtilityRoute` 状态 + 3D 表现 + 租客 system 提示。
3. 证据透明：证据哈希、导出、审核轨迹。
4. 定价/收益：纯函数定价、候选解释、复盘。
5. 智能规则：拓扑求值 + 环检测 + actuator 联动。

每项都必须先写探针卡，跑完导出 JSON，再决定“毕业 / 迭代 / 停止”。
