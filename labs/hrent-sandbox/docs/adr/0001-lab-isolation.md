# ADR 0001 · 实验室与目标仓库隔离

## 状态

已接受（2026-12-09）

## 背景

源项目是 Vue 3 + Pinia + Vite + FastAPI/SQLite；目标是 Vue 2.5 + Element UI + webpack 3 + Java 8 / Spring Boot 2.5.5 / MySQL。两端运行时、构建链、身份模型、布局 schema 都不同。

## 决策

- 沙盒以独立子应用 `labs/hrent-sandbox` 存在，不直接复制进 `hrent-web` 或 `hrent-api`。
- 沙盒的 SQLite 18 张表不产品化；只把通过探针的纯函数、契约、UX 切片迁入目标。
- 目标 `layout_json` 不被沙盒 v5 覆盖；未来如需要，新增 `sandbox_plan` 并独立 CAS 版本。

## 后果

- 短期多一个实验室目录和一套依赖安装。
- 长期避免把演示数据、模拟聊天、模拟账本污染真实租客与账单。
- 每次毕业都要写契约和回滚方案，速度慢一点，但可控。
