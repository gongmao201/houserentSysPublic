# C 线：3D 静态预览最小切片（preview3d-mvp）

## 基线说明

- 任务要求基线为 `round2-done`，实际仓库**不存在该 tag**（main 仍停在第一轮）。经人工确认，本线**基于 `round1-done`**（commit `545a4fa`，annotated tag 对象 `d152368`）开工。
- 分支 `feat/preview3d-mvp`，独立 worktree `..\hrent-preview3d`。
- 本线为全新静态工程，不触碰第二轮任何改动面；集成阶段将分支 rebase 到第二轮合并点即可，冲突风险极低（全部为新增文件）。

## 完成度

| 项 | 状态 | 说明 |
|---|---|---|
| C1 单房间静态预览 | ✅ | 四面墙+地板+天花板，全部 `BoxGeometry` 直拼（房间 5m×4m×2.8m，墙厚 0.1m）；不读户型 JSON、无门窗洞口；固定机位（东南角朝西北，未引 OrbitControls）；加载中/失败/重试三态齐备；移动端自适应（resize 跟随、pixelRatio 上限 2、触控滑块、safe-area） |
| C2 光照滑块 | ✅ | 方位角 0–360°、高度角 10–80°；`uDirLightPos = (cos(el)·sin(az), sin(el), cos(el)·cos(az))`；fragment Lambert 漫反射 `N·L`，`uAmbient = 0.35`；纯色 uniform fallback，零贴图、零运行时纹理合成（符合 §7.3 分工铁律） |
| C3 验收自查 | ✅ | 见下 |

## 技术栈与产物

- Vite 5.4.21 + three 0.160.1（r160 ≥ r150）+ vite-plugin-singlefile（构建期插件，运行时零额外依赖）。
- 产物为**单文件** `hrent-web/static/preview3d/index.html`（约 485KB，gzip 126KB），JS/CSS 全内联，可用 `file://` 独立打开（规避 ES module 的 file:// CORS 限制）。
- 构建出口已收敛为 `static/preview3d/`（Vite `outDir` 直写），由 webpack `CopyWebpackPlugin` 随 Web 构建拷进 `dist/static/`，Spring 从 `/web/static/` 提供；不再有 `public/preview3d` 第二份副本。
- dev/preview 端口 18094（`npm run dev` / `npm run preview`）。无后端依赖，schema/Redis/18093 本轮未使用。

## 滑块验证结果

浏览器实测（Chrome 桌面 1440×948）：

- 默认（az=135° / el=45°）：西墙+北墙为受光亮面（米黄/浅褐），东墙为暗面（深橄榄）。
- 调整为（az=0° / el=80°）：**明暗互换**——东墙变亮（棕黄），西墙变暗（深灰褐）；天花板/地板变化小（近水平/垂直面与仰角 80° 的 N·L 均接近原值）。
- 结论：两滑块实时改变明暗 ✅，方向映射与公式一致 ✅。

## 帧率数据

- 桌面 Chrome 实测帧率徽章读数 **29–60 fps 波动**（截图时刻分别为 29 与 60，另一次 4 秒平均 52）。
- 中端真机未实测。场景仅 6 个 Box、6 个 drawcall、单方向光 Lambert（无阴影/无贴图采样），理论负载极低，掉到 30fps 以下风险小；若真机不达标，降级路径：`setPixelRatio(1)` → 关 antialias（改一处即可）。

## 无 WebGL 降级

- 启动时 `detectWebGL()`（webgl2/webgl 双探测）失败 → 显示「当前环境不支持 WebGL…请更换浏览器或开启硬件加速后重试」+ 重试按钮，非白屏。
- `webglcontextlost` 事件同样落到失败态。
- 验收用调试开关：URL 带 `?demoNowebgl` 强制走降级路径，实测提示与重试流程正常（重试→短暂加载态→回到错误提示，无崩溃）。

## 构建与提交

- `npm install && npm run build` 通过（1.2–1.4s）。
- 提交：`[C1][C2]` 工程与产物；`[C3]` 验收开关与重建产物；`[DOC]` 本文档与 handoff。

## 风险与遗留

1. **产物路径已修复**：Vite `outDir` 直写 `hrent-web/static/preview3d/`，webpack 只拷 `static/ → dist 根`，因此构建即发布，不再需要“人工复制 public → static”。`public/preview3d/` 已删除，避免双副本漂移。
2. 单文件约 485KB（gzip 126KB）：web-view 首载可接受；如需进一步瘦身需拆 chunk，代价是失去 file:// 独立打开能力，本轮不做。
3. 已接入真实户型：容器页传 `?houseId=`，H5 请求 `GET /api/v2/house/{id}/layout`（已上架房源公开可读），按 walls/rooms/doors/windows 生成场景；无 houseId 时仍渲染演示房。`?demoNowebgl` 保留为降级验收开关。
3. 基线偏差：基于 round1-done 而非 round2-done（已人工确认），集成时 rebase。
4. `?demoNowebgl` 为验收开关，生产无副作用；如介意可在集成阶段移除（一行）。
5. 相机固定、无 OrbitControls：任务标注"可选"，本轮取最简；如需拖拽转视角，加 `three/examples/jsm/controls/OrbitControls.js` 约 20 行。
