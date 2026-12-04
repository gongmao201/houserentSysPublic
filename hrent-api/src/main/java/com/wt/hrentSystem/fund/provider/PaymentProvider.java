package com.wt.hrentSystem.fund.provider;

/**
 * 支付通道抽象。本期只实现 Mock；WeChat 只保留骨架与配置校验。
 * 业务层只依赖本接口，未来接真实微信支付时替换实现，不改订单/回调/对账逻辑。
 */
public interface PaymentProvider {

    String channel();

    boolean configured();

    PaymentCreateResult create(String outTradeNo, long amountFen, String subject);

    boolean verify(String payload, String signature);

    RefundResult refund(String outTradeNo, String refundNo, long amountFen);

    class PaymentCreateResult {
        private final String payUrl;
        private final String mockToken;

        public PaymentCreateResult(String payUrl, String mockToken) {
            this.payUrl = payUrl;
            this.mockToken = mockToken;
        }

        public String getPayUrl() {
            return payUrl;
        }

        public String getMockToken() {
            return mockToken;
        }
    }

    class RefundResult {
        private final boolean success;
        private final String providerRefundNo;
        private final String message;

        public RefundResult(boolean success, String providerRefundNo, String message) {
            this.success = success;
            this.providerRefundNo = providerRefundNo;
            this.message = message;
        }

        public boolean isSuccess() {
            return success;
        }

        public String getProviderRefundNo() {
            return providerRefundNo;
        }

        public String getMessage() {
            return message;
        }
    }
}
