package com.wt.hrentSystem.fund.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.Rows;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.fund.config.PaymentProperties;
import com.wt.hrentSystem.fund.dao.FundRepository;
import com.wt.hrentSystem.fund.provider.MockPaymentProvider;
import com.wt.hrentSystem.fund.provider.PaymentProvider;
import com.wt.hrentSystem.fund.provider.WechatPaymentProvider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.PostConstruct;
import javax.annotation.Resource;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 支付编排：订单 → 渠道 → 回调 → 业务入账 → 退款。
 *
 * 核心原则：
 * - 金额只信服务端：订单金额由账单剩余/押金应收计算，前端不传 amountFen；
 * - Mock 不是“前端假装成功”：mockPay 生成签名回调，走与真实渠道相同的 handleCallback；
 * - 幂等：event_id 唯一 + 订单状态机 + deposit_transaction 唯一键；
 * - 未配置真实微信支付时明确 422，绝不返回成功。
 */
@Service
public class PaymentService {

    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    @Resource
    private FundRepository repository;

    @Resource
    private DepositService depositService;

    @Resource
    private MockPaymentProvider mockProvider;

    @Resource
    private WechatPaymentProvider wechatProvider;

    @Resource
    private PaymentProperties paymentProperties;

    @Resource
    private V2Context v2Context;

    @Resource
    private ObjectMapper objectMapper;

    @Resource
    private Environment environment;

    @PostConstruct
    public void warnMock() {
        // [P0-06] 启动期硬校验：Mock 开启时不允许用仓库默认密钥，也不允许在非 dev profile 开启
        if (paymentProperties.getMock().isEnabled()) {
            if (mockProvider.usingDefaultSecret()) {
                throw new IllegalStateException(
                        "PAYMENT_MOCK_SECRET 仍是仓库默认值：请设置随机密钥（≥32 字节）后再开启 Mock 支付");
            }
            if (!isDev()) {
                throw new IllegalStateException(
                        "Mock 支付仅允许在 dev profile 开启（当前 profile="
                                + Arrays.toString(environment.getActiveProfiles()) + "）");
            }
            log.warn("Mock 支付已启用（仅演示）：生产环境必须设置 PAYMENT_MOCK_ENABLED=false");
        }
    }

    // ==================== 创建订单 ====================

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> createOrder(Map<String, Object> body, User user) {
        Req.body(body);
        String bizType = Req.oneOf(body, "bizType", true, "BILL", "DEPOSIT");
        String bizId = Req.str(body, "bizId", true, 64);
        String channel = Req.oneOf(body, "channel", false, "MOCK", "WECHAT");
        if (channel == null) {
            channel = "MOCK";
        }
        PaymentProvider provider = provider(channel);
        if (!provider.configured()) {
            throw ApiException.unprocessable(channel + "_PAY_NOT_CONFIGURED：当前通道未配置，请使用 MOCK 演示");
        }

        long amountFen;
        String subject;
        if ("BILL".equals(bizType)) {
            Map<String, Object> bill = repository.billForUpdate(bizId);
            if (bill == null) {
                throw ApiException.notFound("账单不存在");
            }
            if (!v2Context.isAdmin(user) && !user.getId().equals(Rows.str(bill.get("tenantId")))) {
                throw ApiException.forbidden("只有租客本人可以支付该账单");
            }
            long total = Rows.longOr(bill.get("amountFen"), 0L);
            long paid = Rows.longOr(bill.get("paidFen"), 0L);
            amountFen = total - paid;
            subject = "租金 " + Rows.str(bill.get("period"));
            if (amountFen <= 0) {
                throw ApiException.unprocessable("该账单已结清");
            }
        } else {
            Map<String, Object> ledger = depositService.ledgerForPayment(bizId, user);
            long total = Rows.longOr(ledger.get("amountFen"), 0L);
            long received = Rows.longOr(ledger.get("receivedFen"), 0L);
            amountFen = total - received;
            subject = "押金 " + Rows.str(ledger.get("leaseId"));
            if (amountFen <= 0) {
                throw ApiException.unprocessable("押金已缴清");
            }
            if ("REFUNDED".equals(Rows.str(ledger.get("status")))) {
                throw ApiException.unprocessable("押金账本已退款，不能再次支付");
            }
        }

        Map<String, Object> existing = repository.activeOrder(bizType, bizId, user.getId());
        if (existing != null) {
            if ("PAID".equals(Rows.str(existing.get("status")))) {
                Map<String, Object> out = view(existing);
                out.put("alreadyPaid", true);
                return out;
            }
            PaymentProvider.PaymentCreateResult again;
            try {
                again = provider.create(Rows.str(existing.get("outTradeNo")), amountFen, subject);
            } catch (IllegalStateException e) {
                throw ApiException.unprocessable(e.getMessage());
            }
            Map<String, Object> out = view(existing);
            out.put("payUrl", again.getPayUrl());
            out.put("mockToken", again.getMockToken());
            out.put("alreadyPaid", false);
            return out;
        }

        String id = id();
        String outTradeNo = "P" + System.currentTimeMillis() + random6();
        String expireAt = LocalDateTime.now(Req.ZONE)
                .plusSeconds(Math.max(60, paymentProperties.getMock().getExpireSeconds()))
                .format(DATE_TIME);
        PaymentProvider.PaymentCreateResult created;
        try {
            created = provider.create(outTradeNo, amountFen, subject);
        } catch (IllegalStateException e) {
            throw ApiException.unprocessable(e.getMessage());
        }
        repository.insertOrder(id, outTradeNo, bizType, bizId, user.getId(), "PLATFORM",
                amountFen, channel, "CREATED", expireAt);

        Map<String, Object> out = view(repository.orderById(id));
        out.put("payUrl", created.getPayUrl());
        out.put("mockToken", created.getMockToken());
        out.put("alreadyPaid", false);
        return out;
    }

    // ==================== Mock 收银台 ====================

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> mockPay(Map<String, Object> body, User user) {
        Req.body(body);
        if (!mockAllowed()) {
            throw ApiException.unprocessable("MOCK_PAY_DISABLED：Mock 支付未启用或处于生产环境");
        }
        String outTradeNo = Req.str(body, "outTradeNo", true, 64);
        String token = Req.str(body, "token", true, 256);
        Map<String, Object> found = repository.orderByOutTradeNo(outTradeNo);
        if (found == null) {
            throw ApiException.notFound("支付订单不存在");
        }
        Map<String, Object> order = repository.orderForUpdate(Rows.str(found.get("id")));
        // token 是持有者凭证，但收银台仍须校验登录人；管理员仅用于演示/仲裁
        if (!v2Context.isAdmin(user) && !user.getId().equals(Rows.str(order.get("payerId")))) {
            throw ApiException.forbidden("只能支付本人的订单");
        }
        if ("PAID".equals(Rows.str(order.get("status")))) {
            Map<String, Object> out = view(order);
            out.put("duplicated", true);
            return out;
        }
        if (!"CREATED".equals(Rows.str(order.get("status")))) {
            throw ApiException.conflict("订单状态不允许支付：" + Rows.str(order.get("status")));
        }
        if (!mockProvider.verifyToken(outTradeNo, Rows.longOr(order.get("amountFen"), 0L), token)) {
            throw ApiException.unprocessable("支付令牌无效或已过期");
        }
        String expireAt = Rows.str(order.get("expireAt"));
        if (expireAt != null && LocalDateTime.parse(expireAt.replace(' ', 'T')).isBefore(LocalDateTime.now(Req.ZONE))) {
            repository.markExpired(Rows.str(order.get("id")));
            throw ApiException.unprocessable("订单已过期，请重新发起支付");
        }

        String eventId = "MOCK-" + id();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("eventId", eventId);
        payload.put("outTradeNo", outTradeNo);
        payload.put("transactionId", "MOCKTX" + id());
        payload.put("amountFen", Rows.longOr(order.get("amountFen"), 0L));
        payload.put("status", "SUCCESS");
        String json;
        try {
            json = objectMapper.writeValueAsString(payload);
        } catch (Exception e) {
            throw new IllegalStateException("Mock 回调序列化失败", e);
        }
        String signature = mockProvider.sign(json);
        Map<String, Object> result = handleCallback("MOCK", json, signature);
        result.put("mock", true);
        result.put("notice", "演示支付，未调用真实微信支付");
        return result;
    }

    // ==================== 渠道回调（公开） ====================

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> handleCallback(String channel, String payload, String signature) {
        PaymentProvider provider = provider(channel);
        if (provider == null) {
            throw ApiException.notFound("未知支付通道：" + channel);
        }
        // [P0-06] 回调入口强制 dev：非 dev 环境下任何人都不能伪造 MOCK 成功回调
        if ("MOCK".equalsIgnoreCase(channel) && !mockAllowed()) {
            throw ApiException.unprocessable("MOCK_PAY_DISABLED：Mock 回调仅在 dev 环境且密钥已改时可用");
        }
        if (!provider.configured()) {
            throw ApiException.unprocessable(channel + "_PAY_NOT_CONFIGURED");
        }
        if (!provider.verify(payload, signature)) {
            throw ApiException.unprocessable("支付回调验签失败");
        }

        JsonNode root;
        try {
            root = objectMapper.readTree(payload);
        } catch (Exception e) {
            throw ApiException.bad("回调报文不是合法 JSON");
        }
        String eventId = text(root, "eventId");
        String outTradeNo = text(root, "outTradeNo");
        String transactionId = text(root, "transactionId");
        long amountFen = root.path("amountFen").asLong(-1L);
        if (eventId == null || outTradeNo == null || amountFen <= 0) {
            throw ApiException.bad("回调缺少 eventId/outTradeNo/amountFen");
        }
        if (!"SUCCESS".equalsIgnoreCase(text(root, "status"))) {
            throw ApiException.unprocessable("回调状态不是 SUCCESS");
        }
        if (repository.callback(channel, eventId) != null) {
            return duplicated(outTradeNo);
        }
        try {
            repository.insertCallback(id(), channel, eventId, outTradeNo, signature, payload, "RECEIVED");
        } catch (DuplicateKeyException e) {
            return duplicated(outTradeNo);
        }

        Map<String, Object> found = repository.orderByOutTradeNo(outTradeNo);
        if (found == null) {
            repository.updateCallback(channel, eventId, "FAILED", "订单不存在");
            throw ApiException.notFound("支付订单不存在");
        }
        Map<String, Object> order = repository.orderForUpdate(Rows.str(found.get("id")));
        if ("PAID".equals(Rows.str(order.get("status")))) {
            repository.updateCallback(channel, eventId, "DUPLICATE", "订单已支付");
            return duplicated(outTradeNo);
        }
        long expected = Rows.longOr(order.get("amountFen"), 0L);
        if (amountFen != expected) {
            repository.updateCallback(channel, eventId, "INVALID", "金额不一致");
            throw ApiException.unprocessable("回调金额与订单不一致");
        }
        if (!"CREATED".equals(Rows.str(order.get("status")))) {
            repository.updateCallback(channel, eventId, "FAILED", "订单状态非法");
            throw ApiException.conflict("订单状态不允许入账：" + Rows.str(order.get("status")));
        }

        if (repository.markPaid(Rows.str(order.get("id")), transactionId) != 1) {
            throw ApiException.conflict("订单状态已变化，请重试");
        }
        String bizType = Rows.str(order.get("bizType"));
        String bizId = Rows.str(order.get("bizId"));
        if ("BILL".equals(bizType)) {
            Map<String, Object> bill = repository.billForUpdate(bizId);
            if (bill == null) {
                throw ApiException.notFound("账单不存在");
            }
            long remaining = Rows.longOr(bill.get("amountFen"), 0L) - Rows.longOr(bill.get("paidFen"), 0L);
            if (amountFen > remaining) {
                throw ApiException.unprocessable("支付金额超过账单剩余应收");
            }
            if (repository.applyBillPayment(bizId, amountFen) != 1) {
                throw ApiException.conflict("账单入账失败，可能已变更");
            }
        } else if ("DEPOSIT".equals(bizType)) {
            depositService.applyPayment(bizId, Rows.str(order.get("id")), amountFen, "PAYMENT_CALLBACK");
        } else {
            throw ApiException.unprocessable("未知业务类型：" + bizType);
        }
        repository.updateCallback(channel, eventId, "SUCCESS", null);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("duplicated", false);
        out.put("orderId", Rows.str(order.get("id")));
        out.put("outTradeNo", outTradeNo);
        out.put("status", "PAID");
        out.put("bizType", bizType);
        return out;
    }

    // ==================== 查询 / 退款 ====================

    public Map<String, Object> getOrder(String orderId, User user) {
        Map<String, Object> order = repository.orderById(orderId);
        if (order == null) {
            throw ApiException.notFound("支付订单不存在");
        }
        if (!v2Context.isAdmin(user) && !user.getId().equals(Rows.str(order.get("payerId")))) {
            throw ApiException.forbidden("无权查看该支付订单");
        }
        return view(order);
    }

    public Map<String, Object> listOrders(String status, String channel, Integer pageNo, Integer pageSize, User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可查看支付订单");
        }
        int no = Req.pageNo(pageNo);
        int size = Req.pageSize(pageSize);
        List<Map<String, Object>> list = repository.orders(status, channel, (no - 1) * size, size);
        long total = repository.countOrders(status, channel);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("list", list);
        out.put("total", total);
        out.put("pageNo", no);
        out.put("pageSize", size);
        return out;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> refund(String orderId, Map<String, Object> body, User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可退款");
        }
        Req.body(body);
        String reason = Req.str(body, "reason", false, 255);
        Long requested = Req.fen(body, "amountFen", false);
        Map<String, Object> order = repository.orderForUpdate(orderId);
        if (order == null) {
            throw ApiException.notFound("支付订单不存在");
        }
        if (!"PAID".equals(Rows.str(order.get("status")))) {
            throw ApiException.unprocessable("只有已支付订单可以退款");
        }
        if (!"DEPOSIT".equals(Rows.str(order.get("bizType")))) {
            throw ApiException.unprocessable("本期仅押金支持在线退款，租金退款请走线下流程");
        }
        long orderAmount = Rows.longOr(order.get("amountFen"), 0L);
        long amountFen = requested == null || requested <= 0 ? orderAmount : requested;
        if (amountFen != orderAmount) {
            throw ApiException.unprocessable("本期仅支持全额退款；部分退款请走线下流程");
        }
        PaymentProvider provider = provider(Rows.str(order.get("channel")));
        if (provider == null || !provider.configured()) {
            throw ApiException.unprocessable("退款通道未配置");
        }
        String refundNo = "RF" + System.currentTimeMillis() + random6();
        repository.insertRefund(id(), orderId, Rows.str(order.get("bizType")), Rows.str(order.get("bizId")),
                refundNo, amountFen, reason, "CREATED");
        PaymentProvider.RefundResult result = provider.refund(Rows.str(order.get("outTradeNo")), refundNo, amountFen);
        if (!result.isSuccess()) {
            repository.updateRefund(refundNo, "FAILED", result.getProviderRefundNo());
            throw ApiException.unprocessable("退款失败：" + result.getMessage());
        }
        repository.updateRefund(refundNo, "SUCCESS", result.getProviderRefundNo());
        repository.markRefunded(orderId);
        depositService.applyRefund(Rows.str(order.get("bizId")), refundNo, amountFen, user.getId());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("refundNo", refundNo);
        out.put("amountFen", amountFen);
        out.put("status", "SUCCESS");
        out.put("mock", "MOCK".equals(Rows.str(order.get("channel"))));
        return out;
    }

    // ==================== 工具 ====================

    private PaymentProvider provider(String channel) {
        if ("MOCK".equalsIgnoreCase(channel)) {
            return mockProvider;
        }
        if ("WECHAT".equalsIgnoreCase(channel)) {
            return wechatProvider;
        }
        return null;
    }

    private boolean mockAllowed() {
        // [P0-06] 双条件：显式开启 + dev profile；默认配置（enabled=true, 无 profile）不再放行
        return paymentProperties.getMock().isEnabled() && isDev() && !mockProvider.usingDefaultSecret();
    }

    private boolean isDev() {
        return Arrays.asList(environment.getActiveProfiles()).contains("dev");
    }

    private Map<String, Object> view(Map<String, Object> order) {
        Map<String, Object> out = new LinkedHashMap<>(order);
        out.put("amountYuan", BigDecimal.valueOf(Rows.longOr(order.get("amountFen"), 0L))
                .divide(BigDecimal.valueOf(100), 2, BigDecimal.ROUND_HALF_UP).toPlainString());
        return out;
    }

    private Map<String, Object> duplicated(String outTradeNo) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("duplicated", true);
        out.put("outTradeNo", outTradeNo);
        out.put("status", "PAID");
        return out;
    }

    private String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (value.isMissingNode() || value.isNull()) {
            return null;
        }
        String s = value.asText("").trim();
        return s.isEmpty() ? null : s;
    }

    private String random6() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase();
    }

    private String id() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
