package com.wt.hrentSystem.fund.provider;

import com.wt.hrentSystem.fund.config.PaymentProperties;
import org.springframework.stereotype.Component;

/**
 * 微信支付 API v3 骨架：只做配置检查与明确失败，不伪造成功。
 * 真实接入时补齐：商户私钥签名、平台证书验签、AES-GCM 解密、退款接口。
 */
@Component
public class WechatPaymentProvider implements PaymentProvider {

    private final PaymentProperties properties;

    public WechatPaymentProvider(PaymentProperties properties) {
        this.properties = properties;
    }

    @Override
    public String channel() {
        return "WECHAT";
    }

    @Override
    public boolean configured() {
        PaymentProperties.Wechat wechat = properties.getWechat();
        return wechat.isEnabled()
                && wechat.getMchId() != null && !wechat.getMchId().trim().isEmpty()
                && wechat.getApiV3Key() != null && !wechat.getApiV3Key().trim().isEmpty();
    }

    @Override
    public PaymentCreateResult create(String outTradeNo, long amountFen, String subject) {
        throw new IllegalStateException("WECHAT_PAY_NOT_CONFIGURED：未配置商户号/API v3 证书，请使用 Mock 支付或先接入真实通道");
    }

    @Override
    public boolean verify(String payload, String signature) {
        // 未实现平台证书验签前，绝不返回 true
        return false;
    }

    @Override
    public RefundResult refund(String outTradeNo, String refundNo, long amountFen) {
        return new RefundResult(false, null, "WECHAT_REFUND_NOT_CONFIGURED");
    }
}
