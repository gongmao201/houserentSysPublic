# payment-demo.md · 模拟支付答辩脚本（3 分钟）与边界说明

> 分支 `feat/sec-p2-pay` · 适用：评审答辩 / 演示验收
> **本系统支付为模拟支付（Mock），无真实资金流转，无支付牌照，不具备任何法律效力。**

---

## 1. 一句话口径（开场必说）

「这是**模拟支付演示**：走完整订单→签名回调→入账→退款链路，但**不接真实商户号、不动真实资金**。
Mock 回调与微信真实回调走同一个 `handleCallback`，所以演示验证的是**账务正确性**，不是支付通道。」

---

## 2. 3 分钟演示脚本

### 0:00–0:30 启动（dev + 非默认密钥）

```bash
# 1) 必须 dev profile；2) PAYMENT_MOCK_SECRET 不能是仓库默认值，否则启动直接失败
export PAYMENT_MOCK_ENABLED=true
export PAYMENT_MOCK_SECRET=$(openssl rand -hex 32)   # 32 字节以上随机值
# Windows PowerShell: $env:PAYMENT_MOCK_SECRET = -join ((48..57)+(97..102) | Get-Random -Count 64 | % {[char]$_})
spring.profiles.active=dev 启动 hrent-api（默认端口 18085）
```

**演示点**：先用默认密钥启动一次 → 见到 `IllegalStateException: PAYMENT_MOCK_SECRET 仍是仓库默认值`
（证明「公开密钥签名」不可能发生），再换随机密钥启动成功。

### 0:30–1:20 生成押金订单 → 模拟支付

1. 登录租客账号 → 资金管理（FundManage.vue）→ 押金账本 → 「发起支付」：
   `POST /api/v2/payment/orders {"bizType":"DEPOSIT","bizId":"<ledgerId>","channel":"MOCK"}`
   → 返回 `outTradeNo` + `amountFen`（**金额由服务端按账本剩余计算，前端不传**）+ `mockToken`（HMAC + 过期时间）。
2. 点「模拟支付（走签名回调）」：`POST /api/v2/payment/mock/pay`
   → 服务端验 token → **构造签名回调 → 走 handleCallback**（与真实微信回调同一条路径）→ 订单 PAID、押金入账。
3. 页面/响应明确：`"mock": true`、`"notice": "演示支付，未调用真实微信支付"`。

### 1:20–2:00 重复回调演示幂等

用同一 `eventId`（或对已 PAID 订单再次 mock 回调）：
`POST /api/v2/payment/callback/MOCK`（同一报文重放）→ 返回 `"duplicated": true`，
账本金额**不再增加**。演示点：`event_id` 唯一键 + 订单状态机双保险。

### 2:00–2:40 拒绝路径（各 10 秒，口述+点一次）

| 攻击/错误 | 结果 |
|---|---|
| 回调金额 ≠ 订单金额 | 422「回调金额与订单不一致」，订单不变 PAID |
| 非付款人调 mock/pay | 403「只能支付本人的订单」 |
| 过期订单支付 | 422 并标记 EXPIRED |
| 部分退款 | 422「本期仅支持全额退款」 |
| 选 WECHAT 通道 | 422 `WECHAT_PAY_NOT_CONFIGURED`（绝不返回成功） |
| 非 dev 开 Mock | 启动失败 / mockPay 422 |

### 2:40–3:00 全额退款

管理员：`POST /api/v2/payment/orders/{id}/refund {"reason":"演示退款"}`
→ 退款单 SUCCESS、订单 REFUNDED、押金流水 `applyRefund` 对冲，账本余额归零且流水一一对应。

---

## 3. 配置项

| 变量 | 说明 | 约束 |
|---|---|---|
| `PAYMENT_MOCK_ENABLED` | Mock 支付开关 | 仅 dev profile 允许开启；生产必须 false |
| `PAYMENT_MOCK_SECRET` | Mock 签名密钥 | **禁止**仓库默认值 `dev-mock-secret-change-me`，≥32 字节随机；启动期硬校验 |
| `PAYMENT_MOCK_EXPIRE_SECONDS` | 收银台 token 有效期 | 默认 300s，最低 60s |
| `PAYMENT_WECHAT_ENABLED` | 微信通道开关 | 未配商户号/API v3 key 时 configured()=false → 422 |

## 4. 哪些是模拟的

- **模拟**：支付通道（MockPaymentProvider 的 HMAC 签名回调）、电子签（MockESignProvider）、
  收银台 token（`expireAt.HMAC(outTradeNo|amountFen|expireAt)`，仅演示持有凭证）。
- **真实**：订单状态机、回调验签入口、`event_id` 幂等、金额服务端核算、押金流水/对冲、退款状态机、
  422/403 拒绝路径——这些与接入真实支付后的行为**完全一致**，只换 PaymentProvider 实现。

## 5. 为什么没有支付牌照

- 本项目是教学/评审演示系统，**不接入真实资金清算**，不存在「二清」合规问题（因为没有清算）。
- 真实资金必须走持牌机构（微信支付/支付宝/银行）的直连或服务商模式，由持牌方完成清算与备付金管理。
- 演示系统刻意不伪造真实渠道成功回调：`WechatPaymentProvider.verify` 未实现平台证书验签前**恒返回 false**。

## 6. 真实接入需要什么

1. 微信支付商户号 + API v3 密钥 + 商户私钥 + 平台证书（证书回调验签）。
2. `WechatPaymentProvider` 补齐：商户私钥签名下单、平台证书验签回调、AES-GCM 报文解密、
   退款 API、对账单下载。**业务层（PaymentService/押金账本）零改动**——这正是 Mock 与真实共用
   `handleCallback` 的设计目的。
3. 回调地址备案 HTTPS 域名；`PAYMENT_MOCK_ENABLED=false` 上线；金额单位统一「分」。
4. 财务侧：日对账（微信账单 vs `hrent_payment_order`/`hrent_deposit_transaction`）、
   差错处理 SOP、退款原路返回。

---

## 7. 可执行 HTTP 脚本（curl，联调环境用）

> 需先登录拿 token（header `token: <jwt>`）。金额为示例，以接口返回为准。

```bash
BASE=http://127.0.0.1:18085
TOKEN=<jwt>
LEDGER=<ledgerId>

# 1) 生成押金订单（金额服务端计算）
ORDER=$(curl -s -X POST $BASE/api/v2/payment/orders \
  -H "token: $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"bizType\":\"DEPOSIT\",\"bizId\":\"$LEDGER\",\"channel\":\"MOCK\"}")
echo "$ORDER"                      # 取 outTradeNo / mockToken
OUT=$(echo $ORDER | sed -n 's/.*"outTradeNo":"\([^"]*\)".*/\1/p')
TOK=$(echo $ORDER | sed -n 's/.*"mockToken":"\([^"]*\)".*/\1/p')

# 2) 模拟支付（服务端构造签名回调，同 handleCallback）
curl -s -X POST $BASE/api/v2/payment/mock/pay -H "token: $TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"outTradeNo\":\"$OUT\",\"token\":\"$TOK\"}"

# 3) 幂等：再次 mockPay 同单 → duplicated=true
curl -s -X POST $BASE/api/v2/payment/mock/pay -H "token: $TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"outTradeNo\":\"$OUT\",\"token\":\"$TOK\"}"

# 4) 非付款人 → 403（换 B 的 token 重放 2）
# 5) 部分退款 → 422：
curl -s -X POST $BASE/api/v2/payment/orders/<orderId>/refund -H "token: $TOKEN" \
  -H 'Content-Type: application/json' -d '{"amountFen":1,"reason":"部分退"}'
# 6) 全额退款 → SUCCESS + 押金流水一致：
curl -s -X POST $BASE/api/v2/payment/orders/<orderId>/refund -H "token: $TOKEN" \
  -H 'Content-Type: application/json' -d '{"reason":"演示退款"}'
# 7) WECHAT 未配置 → 422：
curl -s -X POST $BASE/api/v2/payment/orders -H "token: $TOKEN" \
  -H 'Content-Type: application/json' \
  -d "{\"bizType\":\"DEPOSIT\",\"bizId\":\"$LEDGER\",\"channel\":\"WECHAT\"}"
```

自动化口径见 `hrent-api/src/test/java/com/wt/hrentSystem/fund/PaymentMockTest.java`（13 用例，含上表全部拒绝路径）。
