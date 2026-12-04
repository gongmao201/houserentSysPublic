package com.wt.hrentSystem.fund.provider;

/**
 * 电子签通道抽象。本期只实现 Mock；真实 CA 接入时替换实现。
 */
public interface ESignProvider {

    String channel();

    boolean configured();

    ESignCreateResult create(String leaseId, String contractId);

    class ESignCreateResult {
        private final String taskNo;
        private final String signUrl;

        public ESignCreateResult(String taskNo, String signUrl) {
            this.taskNo = taskNo;
            this.signUrl = signUrl;
        }

        public String getTaskNo() {
            return taskNo;
        }

        public String getSignUrl() {
            return signUrl;
        }
    }
}
