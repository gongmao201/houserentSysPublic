# contracts

跨语言契约的最小集合。目标不是描述所有 UI，而是锁住“迁到 Java 时最容易变错”的部分。

## 文件

| 文件 | 用途 |
| --- | --- |
| `floorplan.v5.schema.json` | 沙盒户型真相：墙、门窗、房间、家具、管线、智能逻辑 |
| `probe-export.v1.schema.json` | 探针导出：运行、事件、摘要 |
| `fixtures/floorplan.v5.min.json` | 可运行的 v5 样例（来自 starter） |
| `check-boundaries.mjs` | 核心引擎不得依赖 Vue/Pinia/Three/浏览器全局 |

## 单位与命名

- 坐标：厘米。
- 金额：整数分（`*_cents` / `*Cents`）。
- 角度：度，顺时针。
- 门窗 `offset`：沿墙起点到洞口**中心线**的距离。
- JSON 契约用 camelCase；Java DTO 反序列化时显式映射，不靠默认命名策略猜。

## 命令

```powershell
node packages/contracts/check-boundaries.mjs
```

## 目标适配提醒

- 目标 v1 的墙是 `from/to`，门/窗 `offset` 是洞口**起点**；转换时必须加 `width/2`。
- 目标金额 `money` 是 `Double` 元；迁入前统一到整数分，避免浮点。
- 目标 `layout_json` 不能被 v5 覆盖；如需持久化沙盒计划，新增独立表/字段。
