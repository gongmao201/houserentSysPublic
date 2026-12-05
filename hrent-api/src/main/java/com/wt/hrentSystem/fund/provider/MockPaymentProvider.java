package com.wt.hrentSystem.fund.provider;

import com.wt.hrentSystem.fund.config.PaymentProperties;
import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Mock 支付通道：
 * - 不接商户号，不伪造微信成功；
 * - 生成带过期时间与 HMAC 的 token，前端只负责展示收银台；
 * - 真正入账必须调用 PaymentService.handleCallback，与真实回调同一条路径。
 */
@Component
public class MockPaymentProvider implements PaymentProvider {

    /** [P0-06] 仓库里的默认占位密钥：启动期与验签前都会拒绝该值，避免「公开密钥签名」 */
    public static final String DEFAULT_SECRET = "dev-mock-secret-change-me";

    private final PaymentProperties properties;

    public MockPaymentProvider(PaymentProperties properties) {
        this.properties = properties;
    }

    @Override
    public String channel() {
        return "MOCK";
    }

    @Override
    public boolean configured() {
        return properties.getMock().isEnabled();
    }

    @Override
    public PaymentCreateResult create(String outTradeNo, long amountFen, String subject) {
        long expireAt = System.currentTimeMillis() / 1000L + Math.max(60, properties.getMock().getExpireSeconds());
        String token = expireAt + "." + HmacUtils.hmacSha256(
                outTradeNo + "|" + amountFen + "|" + expireAt, secret());
        String payUrl = "/api/v2/payment/mock/pay?outTradeNo=" + enc(outTradeNo) + "&token=" + enc(token);
        return new PaymentCreateResult(payUrl, token);
    }

    /**校验收银台 token：签名 + 过期时间；金额由订单锁定，不接受前端传入 */
    public boolean verifyToken(String outTradeNo, long amountFen, String token) {
        if (token == null || token.trim().isEmpty()) {
            return false;
        }
        int dot = token.indexOf('.');
        if (dot <= 0 || dot == token.length() - 1) {
            return false;
        }
        long expireAt;
        try {
            expireAt = Long.parseLong(token.substring(0, dot));
        } catch (NumberFormatException e) {
            return false;
        }
        if (expireAt < System.currentTimeMillis() / 1000L) {
            return false;
        }
        String expected = HmacUtils.hmacSha256(outTradeNo + "|" + amountFen + "|" + expireAt, secret());
        return HmacUtils.constantTimeEquals(expected, token.substring(dot + 1));
    }

    /**Mock 回调签名，与真实渠道回调格式保持同一入口 */
    public String sign(String payload) {
        return HmacUtils.hmacSha256(payload, secret());
    }

    @Override
    public boolean verify(String payload, String signature) {
        return HmacUtils.constantTimeEquals(sign(payload), signature);
    }

    @Override
    public RefundResult refund(String outTradeNo, String refundNo, long amountFen) {
        return new RefundResult(true, "MOCKRF" + refundNo, "mock refund ok");
    }

    private String secret() {
        String secret = properties.getMock().getSecret();
        return secret == null || secret.trim().isEmpty() ? DEFAULT_SECRET : secret.trim();
    }

    /** [P0-06] 是否仍在使用仓库默认密钥（用于启动期校验与验签前置拒绝） */
    public boolean usingDefaultSecret() {
        return DEFAULT_SECRET.equals(secret());
    }

    private String enc(String value) {
        try {
            return URLEncoder.encode(value, StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return value;
        }
    }
}
