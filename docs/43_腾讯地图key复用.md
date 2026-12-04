# 腾讯地图 key：复用小程序那把（2026-12-04）

## 1. 背景

P-01 落地时把 `hrent-web/src/config.js` 里写死的腾讯地图 key 换成了构建期环境变量，并留了一条待办：**把泄露过的 key 作废重签**。

现在确认：**小程序用的那把 key 可以直接用于 Web 端**，不需要重新申请，也不需要重签。本文记录接入方式和实测结果。

## 2. 用的哪把 key

`hrent-wechat` 与 Web 端同属一个腾讯位置服务账号，key 就是旧快照 `hrent-web/src/config.js` 里那把五段式 `YWXBZ-****-3JFAZ`（本文不记录完整值）。

它同时具备两种产品权限，实测都通：

| 产品 | 用途 | 实测 |
|---|---|---|
| WebServiceAPI | 逆地址解析、IP 定位（`apis.map.qq.com/ws/...`） | `status=0, message=Success` |
| JavaScript API GL | 房源管理页的地图渲染（`map.qq.com/api/gljs`） | 页面内 `new TMap.Map(...)` 成功，canvas 已创建 |

## 3. 配在哪

只写本地 `.env`（已被 `.gitignore` 忽略，不会进仓库）：

```ini
VUE_APP_QQMAP_KEY=YWXBZ-****-3JFAZ
```

链路：`scripts/hrent.ps1` 读 `.env` → 注入进程环境变量 → `hrent-web/config/dev.env.js`、`prod.env.js` 读 `process.env.VUE_APP_QQMAP_KEY` → 打包进 `config.key`。

代码里始终是 `process.env.VUE_APP_QQMAP_KEY || "<YOUR_QQMAP_KEY>"`，**任何情况下都不要把 key 写回 `config.js`**。

生效方式：

- 生产/演示（单进程）：`start.cmd build-web` 重新构建一次（key 在构建期注入，本次已重建，`dist` 里的 `app.*.js` 已含 key），页面由后端直接托管，不需要重启后端
- 开发热更新：`start.cmd dev`，dev server 启动时读取同一份 `.env`

## 4. 实测（2026-12-04）

用一个临时页面在 `http://127.0.0.1:8888/hrent/web/` 下加载 GL JS 并实例化地图，再用 Edge 无头模式取页面日志：

```
MAP_CREATED
CANVAS_COUNT=1
```

即：**在本机 referer 下，key 没有被拒**，地图容器正常创建。测试页用完已删除（它内嵌了 key，不能留在 `dist` 里被外部访问）。

另外确认：`dist` 里 `YOUR_QQMAP_KEY` 占位符残留 **0 处**。

## 5. 注意事项

1. **域名白名单**：JS API GL 的 key 按 referer 校验。本机 `127.0.0.1:8888` 已验证可用；换域名、换局域网 IP（如 `http://10.112.x.x:8888`）访问时，要先去腾讯位置服务控制台把这个来源加进该 key 的白名单，否则地图会提示「APP Referer 校验失败」。
2. **配额共享**：小程序和 Web 共用一把 key，日调用量是一个池子。演示够用，正式对外要留意额度。
3. **泄露风险仍在**：这把 key 曾以明文出现在历史提交里。如果那段历史被推到过公开仓库，长期看仍建议重签；现阶段先复用不影响演示。
4. **别提交构建产物**：`hrent-web/dist/` 与 `.env` 都在忽略列表里，key 只存在于本地。CI 构建时应通过环境变量注入，而不是把 key 写进仓库。

## 6. 怎么确认真的好了

打开 `http://127.0.0.1:8888/hrent/web/index.html` → 进入「房源管理」→ 地图区域应显示底图和房源标记，而不是灰块或「密钥校验失败」。

如果是 dev 模式，打开 `http://localhost:8080/`，请求经 dev 代理转发，referer 是 localhost，白名单里也要包含它。
