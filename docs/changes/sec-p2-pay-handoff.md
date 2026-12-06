# sec-p2-pay-handoff · A 线（安全长尾与支付演示）交付给 B/C 线的配合项

基线：`round1-done`（545a4fa）· 分支：`feat/sec-p2-pay` · worktree：`hrent-sec2` · 日期：2026-12-06

---

## 1. 跨线契约（三线必须一致）

### 1.1 注册限流（SEC-09，A 已实现）
- 同 IP **5 次/小时**，超限 `code=500`「注册过于频繁，请稍后再试」。
- `/user/register` 与 `/sysCommon/register` 等价（后者委托前者）。
- C 线前端：注册失败提示沿用 message 即可，无需特判。

### 1.2 站内信收紧（SEC-13，A 已实现）
- 非管理员 `receiverType` 强制 0；收件人必须与本人有业务关联（在租/申请双方），否则 **403**；
  不能发给自己；20 条/分钟/发送人，超限 code=500「发送过于频繁」。
- 管理员可发系统通知（receiverType=1）与任意收件人（后端已审计）。
- C 线：聊天/发信入口建议直接隐藏「系统通知」选项（后端已兜底，前端隐藏是体验优化）。

### 1.3 改密后强制重登（SEC-12，A 已实现）
- `changePassword` 成功后当前 token 立即失效，返回 message「密码已更新，请重新登录」。
- C 线：收到该响应后**清除本地 token 并跳登录页**，不要继续用旧 token 重试。

### 1.4 XFF 可信代理（SEC-08，A 已实现）
- 配置 `HRENT_TRUSTED_PROXIES`（逗号分隔 CIDR，默认空=完全忽略 XFF）。
- **B 线部署**：nginx/NATAPP 反代场景必须把代理地址写入该变量，否则登录限流会把所有用户
  归到代理 IP 一个桶（5 次/分钟误伤）。

### 1.5 模拟支付边界（M4，A 已出文档）
- `docs/payment-demo.md` 为唯一答辩口径；页面标注 C 线已做（「演示环境·未接真实商户号/CA」）。
- 真实接入清单见该文档 §6：只换 `WechatPaymentProvider` 实现，PaymentService/押金账本零改动。

---

## 2. 给 B 线（性能/部署）的配合项

1. **`.env.example`**（B 线文件，A 不改）请补：
   ```
   HRENT_TRUSTED_PROXIES=            # 反代 IP CIDR，如 10.0.0.0/8,127.0.0.1
   PAYMENT_MOCK_ENABLED=false        # 生产必须 false
   PAYMENT_MOCK_SECRET=              # 生产留空；dev 用 openssl rand -hex 32
   ```
2. **Flyway 号段**：A 线本轮**零迁移**（V40–V49 未占用；SEC-12 用 Redis 键、SEC-13 无 DDL）。
   B 线 V30–V39 与后续号段不受影响。
3. **告警**：注册限流/站内信频控目前只有 WARN 日志（`[SEC-09]`/`[SEC-13]` 前缀），
   如需 Prometheus 指标由 B 线在 PERF 阶段统一埋点（A 未引新 Meter，避免与 B 的指标规划冲突）。
4. **启动依赖变化**：`PAYMENT_MOCK_ENABLED=true` 且（默认密钥 或 非 dev profile）→ **启动失败**
   （P0-06 硬校验）。部署脚本不要在生产开 Mock。

## 3. 给 C 线（前端）的配合项

1. 改密成功 → 清 token 跳登录（§1.3）。
2. 发信界面：普通用户不展示「系统通知」类型；给无业务关系用户发信收到 403 时提示
   「只能给与您有租房或看房往来的用户发消息」。
3. 注册页收到「注册过于频繁」提示正常展示即可。
4. 支付页已带模拟标注，勿移除；若加「支付成功」引导语，请保留「模拟支付」字样。

---

## 4. A 线发现、但不动手的别线问题（仅记录）

| 文件/位置 | 问题 | 归属 |
|---|---|---|
| `FundRepository` / 支付迁移 | `hrent_payment_callback.event_id` 唯一键的真实并发约束未在联调环境验证过（A 只有 Mockito 单测） | B 线联调 |
| `MessageDao.xml` | `receiver_type` 列 INTEGER vs 实体 String，存量类型不一致 | 存量，未改 |
| `WechatPaymentProvider` | 平台证书验签未实现（恒 false，安全方向正确）；真实接入清单见 payment-demo.md §6 | 后续真实接入 |
| `HrentApplicationTests`/`PersistenceSmokeTest` | 本机 MySQL root 无密码连不上，3 例集成测试无法跑 | 环境/运维 |

## 5. 联调清单（合并后）

1. 直连伪造 `X-Forwarded-For` → 登录限流桶不变（仍按 remoteAddr）
2. `HRENT_TRUSTED_PROXIES` 配置后反代 XFF 生效；非法 XFF 回退 remoteAddr
3. 改密后旧 token 调任意受保护接口 → 600/401；重新登录正常；A 改密不影响 B
4. A 给无业务关系 C 发信 → 403；给房东/租客发信成功；第 21 条/分钟被拒
5. 管理员系统通知不受收件人限制
6. `/sysCommon/register` 与 `/user/register` 行为一致；同 IP 第 6 次注册被拒
7. 支付 8 用例按 `docs/payment-demo.md` §7 curl 脚本走一遍（重复回调幂等尤其必看）
8. 不设 `PAYMENT_MOCK_SECRET` 开 Mock → 启动失败（错误信息含变量名）
