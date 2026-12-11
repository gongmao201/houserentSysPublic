# 探针卡 · 数字孪生

## 假设

同一份 `Floorplan` 能同时支撑 2D 工坊、3D 漫游和租客报告卡；改图后不需要在另一处补录。

## 场景

- `scenarioId`: `default`
- 种子：任意，记录在导出 JSON
- 户型：`wutong-co-living-02`
- 参与者：房东 1 人；租客视角 1 人（可用 `#/viewer?guest=1`）

## 任务

1. 在 2D 修改一间房的功能或面积，保存。
2. 打开 3D，确认房间体块和标签随图纸变化。
3. 打开租客报告卡，确认户型、面积、朝向、家具、水电、智能、租金七类信息。
4. 点报告卡“在 3D 中定位”，确认机位切换和房间高亮。
5. 导出探针 JSON。

## 指标

| 指标 | 采集 |
| --- | --- |
| 报告 7 类信息齐全 | 人工勾选 7/7 |
| 改图后报告字段一致率 | 逐字段对比，目标 ≥ 95% |
| 3D 定位成功 | `focusRoom` 后高亮房间 ID 与报告条目一致 |
| 完成时间 | 从保存到报告刷新，目标 ≤ 60s |
| API 错误 | `summary.apiErrors = 0` |

## 阈值

- **毕业**：7/7、≥95%、定位 3/3、0 错误、≤60s。
- **迭代**：缺 1 类或一致率 80–95%。
- **停止**：需要双份数据源才能补齐，或 3D 与报告房间 ID 无法稳定对应。

## 当前证据

- `frontend/src/__tests__/listingReport.test.ts` 6 项。
- `frontend/src/__tests__/listingMatch.test.ts` 3 项。
- `frontend/e2e/_verify-listing-report.mjs` 40/40（历史轮次）。
- 本轮 `_lab-verify.mjs` 只验证探针 HUD，不替代报告卡验收。

## 可抽资产

- `engine/listing/report.ts`：报告派生纯函数。
- `engine/floorplan/geometry.ts`：面积、墙、开口几何。
- `packages/contracts/floorplan.v5.schema.json`：跨语言契约。

## 技术债

- 目标 `layout_json` 是 v1，需要显式 v1→v5 适配器，不能覆盖。
- 报告卡目前依赖 `guest=1`，迁入目标前必须换成发布快照 + `shareToken`。
- 3D 标签与报告条目共用 `roomId`，但目标 `HouseResource` 还没有稳定房间 ID 映射。
