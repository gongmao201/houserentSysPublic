# 探针卡 · 管线诊断

## 假设

一条 `UtilityRoute(status=LEAK)` 能在 2D、3D 和租客线程里形成同一条可解释链路，且不越过身份边界。

## 场景

- `scenarioId`: `default`
- 户型：`wutong-co-living-02`
- 前置：至少 2 个给水点和 1 条给水管；没有则先在 2D “管线”模式建。
- 参与者：房东 1 人；租客 `tenant-lu`

## 任务

1. 在 2D 选中给水管，把状态改为 `LEAK`。
2. 切 3D，确认管体变红、接头出现告警点。
3. 确认警报 toast / 音效触发。
4. 确认租客线程出现 `sender=system` 的提示，正文含管线位置，不含账务副作用。
5. 尝试从外部伪造 `system` 消息，确认 403。
6. 导出探针 JSON。

## 指标

| 指标 | 采集 |
| --- | --- |
| 从设 LEAK 到警报 | 操作次数 ≤ 2 |
| 3D 表现 | 红管 + 告警点 2/2 |
| 租客提示 | 线程出现 1 条 system，正文含房间/管线 |
| 身份边界 | 外部伪造 403；跨租客 403 |
| API 错误 | 0 |

## 阈值

- **毕业**：2 次内触发、3D 2/2、system 1 条、边界 2/2、0 错误。
- **迭代**：3D 有表现但租客提示缺失，或提示文案无法定位。
- **停止**：需要写真实 `hrent_conversation` 才能成立。

## 当前证据

- `frontend/src/__tests__/utility.test.ts` 14 项。
- `frontend/src/__tests__/smart.test.ts` 8 项（漏水 → 警报）。
- 截图 `125-utility-3d-leak.png`、`132-smart-3d-door-light.png`。

## 可抽资产

- `UtilityRoute` 状态机与 3D 颜色映射。
- `SmartNode water_leak → alarm` 的拓扑求值。
- 系统消息服务端生成路径。

## 技术债

- 目标已有报修状态机；沙盒的 LEAK 只能作为“诊断信号”，不能直接写目标报修表。
- 目标 `sender=system` 必须服务端产生；沙盒现有 `X-Actor-*` 必须替换。
- 3D 管线目前是独立几何，未与目标 `layout_json` 的墙/门窗对齐。
