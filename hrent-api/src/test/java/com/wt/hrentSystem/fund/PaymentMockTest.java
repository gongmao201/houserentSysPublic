package com.wt.hrentSystem.fund;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.fund.config.PaymentProperties;
import com.wt.hrentSystem.fund.dao.FundRepository;
import com.wt.hrentSystem.fund.provider.MockPaymentProvider;
import com.wt.hrentSystem.fund.provider.PaymentProvider;
import com.wt.hrentSystem.fund.provider.WechatPaymentProvider;
import com.wt.hrentSystem.fund.service.DepositService;
import com.wt.hrentSystem.fund.service.PaymentService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.core.env.Environment;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * [M4] 模拟支付验收八用例（Mockito 单测，不启 Spring/DB/Redis）。
 * 口径：Mock 走与真实回调相同的 handleCallback；幂等靠 eventId 唯一 + 订单状态机；
 * 金额只信服务端；WECHAT 未配置绝不返回成功。
 */
public class PaymentMockTest {

    private PaymentService service;
    private FundRepository repository;
    private DepositService depositService;
    private V2Context v2Context;
    private Environment environment;
    private PaymentProperties properties;
    private MockPaymentProvider mockProvider;
    private WechatPaymentProvider wechatProvider;
    private User user;

    @BeforeEach
    public void setUp() {
        service = new PaymentService();
        repository = Mockito.mock(FundRepository.class);
        depositService = Mockito.mock(DepositService.class);
        v2Context = Mockito.mock(V2Context.class);
        environment = Mockito.mock(Environment.class);

        properties = new PaymentProperties();
        properties.getMock().setEnabled(true);
        properties.getMock().setSecret("unit-test-secret-not-the-default-000111");
        properties.getMock().setExpireSeconds(300);
        mockProvider = new MockPaymentProvider(properties);
        wechatProvider = new WechatPaymentProvider(properties);

        ReflectionTestUtils.setField(service, "repository", repository);
        ReflectionTestUtils.setField(service, "depositService", depositService);
        ReflectionTestUtils.setField(service, "mockProvider", mockProvider);
        ReflectionTestUtils.setField(service, "wechatProvider", wechatProvider);
        ReflectionTestUtils.setField(service, "paymentProperties", properties);
        ReflectionTestUtils.setField(service, "v2Context", v2Context);
        ReflectionTestUtils.setField(service, "objectMapper", new ObjectMapper());
        ReflectionTestUtils.setField(service, "environment", environment);

        when(environment.getActiveProfiles()).thenReturn(new String[]{"dev"});
        when(v2Context.isAdmin(any())).thenReturn(false);

        user = new User();
        user.setId("payer-1");
    }

    private Map<String, Object> order(String status, long amountFen, String payerId) {
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("id", "ord-1");
        o.put("outTradeNo", "P123");
        o.put("status", status);
        o.put("amountFen", amountFen);
        o.put("payerId", payerId);
        o.put("bizType", "DEPOSIT");
        o.put("bizId", "ledger-1");
        o.put("channel", "MOCK");
        return o;
    }

    private String signedCallback(String eventId, String outTradeNo, long amountFen) {
        String json = "{\"eventId\":\"" + eventId + "\",\"outTradeNo\":\"" + outTradeNo
                + "\",\"transactionId\":\"TX1\",\"amountFen\":" + amountFen + ",\"status\":\"SUCCESS\"}";
        return json;
    }

    /** 用例 1：非 dev profile 开启 Mock → 422，不能支付 */
    @Test
    public void nonDevProfileRejectsMock() {
        when(environment.getActiveProfiles()).thenReturn(new String[]{"prod"});
        // 启动期硬校验：直接失败
        assertThrows(IllegalStateException.class, service::warnMock);
        // 即便绕过启动校验，mockPay 也拒绝
        Map<String, Object> body = new HashMap<>();
        body.put("outTradeNo", "P123");
        body.put("token", "123.abc");
        ApiException e = assertThrows(ApiException.class, () -> service.mockPay(body, user));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("MOCK_PAY_DISABLED"));
    }

    /** 用例 2：PAYMENT_MOCK_SECRET 仍为仓库默认值 → 启动失败 / Mock 不可用 */
    @Test
    public void defaultSecretRejectedAtStartup() {
        properties.getMock().setSecret(MockPaymentProvider.DEFAULT_SECRET);
        assertThrows(IllegalStateException.class, service::warnMock,
                "默认密钥必须启动失败");
        // 默认密钥下 mockAllowed=false → mockPay 422
        Map<String, Object> body = new HashMap<>();
        body.put("outTradeNo", "P123");
        body.put("token", "123.abc");
        ApiException e = assertThrows(ApiException.class, () -> service.mockPay(body, user));
        assertEquals(422, e.getCode());
    }

    /** 用例 3：同一 eventId 重复回调 → duplicated=true，只入账一次 */
    @Test
    public void duplicateEventIdIdempotent() {
        Map<String, Object> o = order("PAID", 5000L, "payer-1");
        when(repository.callback("MOCK", "EV1")).thenReturn(new HashMap<>());
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);

        Map<String, Object> result = service.handleCallback("MOCK", signedCallback("EV1", "P123", 5000L),
                mockProvider.sign(signedCallback("EV1", "P123", 5000L)));
        assertEquals(Boolean.TRUE, result.get("duplicated"));
        verify(repository, never()).markPaid(anyString(), anyString());
        verify(depositService, never()).applyPayment(anyString(), anyString(), anyLong(), anyString());
    }

    /** 用例 3b：并发竞态 DuplicateKeyException 同样幂等 */
    @Test
    public void duplicateKeyOnInsertIsIdempotent() {
        Map<String, Object> o = order("PAID", 5000L, "payer-1");
        when(repository.callback("MOCK", "EV1")).thenReturn(null);
        Mockito.doThrow(new DuplicateKeyException("dup")).when(repository)
                .insertCallback(anyString(), anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);

        Map<String, Object> result = service.handleCallback("MOCK", signedCallback("EV1", "P123", 5000L),
                mockProvider.sign(signedCallback("EV1", "P123", 5000L)));
        assertEquals(Boolean.TRUE, result.get("duplicated"));
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 用例 4：回调金额与订单金额不一致 → 422，订单不能变 PAID */
    @Test
    public void amountMismatchRejected() {
        Map<String, Object> o = order("CREATED", 5000L, "payer-1");
        when(repository.callback("MOCK", "EV1")).thenReturn(null);
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);
        when(repository.orderForUpdate("ord-1")).thenReturn(o);

        String payload = signedCallback("EV1", "P123", 4999L);
        ApiException e = assertThrows(ApiException.class,
                () -> service.handleCallback("MOCK", payload, mockProvider.sign(payload)));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("金额"));
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 用例 5：过期订单支付 → 422 并标记 EXPIRED */
    @Test
    public void expiredOrderRejected() {
        Map<String, Object> o = order("CREATED", 5000L, "payer-1");
        o.put("expireAt", "2020-01-01 00:00:00");
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);
        when(repository.orderForUpdate("ord-1")).thenReturn(o);

        // 生成有效 token（会过期的是订单，不是 token）
        PaymentProvider.PaymentCreateResult created = mockProvider.create("P123", 5000L, "t");
        Map<String, Object> body = new HashMap<>();
        body.put("outTradeNo", "P123");
        body.put("token", created.getMockToken());

        ApiException e = assertThrows(ApiException.class, () -> service.mockPay(body, user));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("过期"));
        verify(repository).markExpired("ord-1");
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 用例 6：非付款人支付 → 403 */
    @Test
    public void nonPayerForbidden() {
        Map<String, Object> o = order("CREATED", 5000L, "someone-else");
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);
        when(repository.orderForUpdate("ord-1")).thenReturn(o);

        PaymentProvider.PaymentCreateResult created = mockProvider.create("P123", 5000L, "t");
        Map<String, Object> body = new HashMap<>();
        body.put("outTradeNo", "P123");
        body.put("token", created.getMockToken());

        ApiException e = assertThrows(ApiException.class, () -> service.mockPay(body, user));
        assertEquals(403, e.getCode());
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 用例 7a：部分退款 → 422 */
    @Test
    public void partialRefundRejected() {
        Map<String, Object> o = order("PAID", 5000L, "payer-1");
        when(repository.orderForUpdate("ord-1")).thenReturn(o);
        when(v2Context.isAdmin(user)).thenReturn(true);

        Map<String, Object> body = new HashMap<>();
        body.put("amountFen", 2500L);
        body.put("reason", "部分退");
        ApiException e = assertThrows(ApiException.class, () -> service.refund("ord-1", body, user));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("全额退款"));
        verify(repository, never()).markRefunded(anyString());
    }

    /** 用例 7b：全额退款 → 成功且押金流水一致 */
    @Test
    public void fullRefundSucceeds() {
        Map<String, Object> o = order("PAID", 5000L, "payer-1");
        when(repository.orderForUpdate("ord-1")).thenReturn(o);
        when(v2Context.isAdmin(user)).thenReturn(true);

        Map<String, Object> body = new HashMap<>();
        body.put("reason", "演示退");
        Map<String, Object> out = service.refund("ord-1", body, user);
        assertEquals("SUCCESS", out.get("status"));
        assertEquals(5000L, out.get("amountFen"));
        verify(repository).updateRefund(anyString(), eq("SUCCESS"), anyString());
        verify(repository).markRefunded("ord-1");
        verify(depositService).applyRefund(eq("ledger-1"), anyString(), eq(5000L), eq("payer-1"));
    }

    /** 用例 8：WECHAT 通道未配置 → 422，绝不返回成功 */
    @Test
    public void wechatUnconfiguredRejects() {
        Map<String, Object> body = new HashMap<>();
        body.put("bizType", "BILL");
        body.put("bizId", "bill-1");
        body.put("channel", "WECHAT");
        ApiException e = assertThrows(ApiException.class, () -> service.createOrder(body, user));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("WECHAT_PAY_NOT_CONFIGURED"));
    }

    /** 附加：WECHAT 回调验签未实现时绝不入账 */
    @Test
    public void wechatCallbackNeverFakesSuccess() {
        String payload = signedCallback("EV9", "P9", 5000L);
        // 未配置 → 422；即使强制走 verify 也返回 false，绝不成功
        ApiException e = assertThrows(ApiException.class,
                () -> service.handleCallback("WECHAT", payload, "fakesig"));
        assertEquals(422, e.getCode());
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 附加：MOCK 回调验签失败 → 422，不入账 */
    @Test
    public void badSignatureRejected() {
        String payload = signedCallback("EV1", "P123", 5000L);
        ApiException e = assertThrows(ApiException.class,
                () -> service.handleCallback("MOCK", payload, "wrong-signature"));
        assertEquals(422, e.getCode());
        verify(repository, never()).markPaid(anyString(), anyString());
    }

    /** 附加：正常 mockPay 全链路（含签名回调入账） */
    @Test
    public void mockPayHappyPath() {
        Map<String, Object> o = order("CREATED", 5000L, "payer-1");
        o.put("expireAt", "2099-01-01 00:00:00");
        when(repository.orderByOutTradeNo("P123")).thenReturn(o);
        when(repository.orderForUpdate("ord-1")).thenReturn(o);
        when(repository.callback(eq("MOCK"), Mockito.anyString())).thenReturn(null);
        when(repository.markPaid(eq("ord-1"), anyString())).thenReturn(1);

        PaymentProvider.PaymentCreateResult created = mockProvider.create("P123", 5000L, "t");
        Map<String, Object> body = new HashMap<>();
        body.put("outTradeNo", "P123");
        body.put("token", created.getMockToken());

        Map<String, Object> out = service.mockPay(body, user);
        assertEquals(Boolean.TRUE, out.get("mock"));
        assertEquals(Boolean.FALSE, out.get("duplicated"));
        verify(repository).markPaid(eq("ord-1"), anyString());
        verify(depositService).applyPayment(eq("ledger-1"), anyString(), eq(5000L), anyString());
    }
}
