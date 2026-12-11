# ADR 0002 · 契约先行，UI 后行

## 状态

已接受（2026-12-09）

## 背景

沙盒功能多、迭代快，容易出现“页面能点，但字段没人说得清”。目标仓库是 Java/MySQL，字段单位、枚举、身份边界必须先定。

## 决策

- 先写 `packages/contracts` 的 JSON Schema 和 fixture，再写 UI。
- 纯函数放 `frontend/src/engine`，不依赖 Vue/Pinia/Three。
- 探针导出使用 `probe-export-v1`，事件名和指标是契约的一部分。
- 目标适配时，Java DTO 以同一份 fixture 做反序列化测试。

## 后果

- 早期多写一点 schema 和测试。
- 减少“前端字段 camelCase、后端 snake_case、金额单位混用”的返工。
- UI 可以换，契约和纯函数可复用。
