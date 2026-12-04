package com.wt.hrentSystem.fund.provider;

import org.springframework.stereotype.Component;

import java.util.UUID;

/**
 * 电子签 Mock：仅生成任务号与站内模拟签署页，不产生法律效力。
 */
@Component
public class MockESignProvider implements ESignProvider {

    @Override
    public String channel() {
        return "MOCK";
    }

    @Override
    public boolean configured() {
        return true;
    }

    @Override
    public ESignCreateResult create(String leaseId, String contractId) {
        String taskNo = "ES" + System.currentTimeMillis() + UUID.randomUUID().toString().substring(0, 6).toUpperCase();
        return new ESignCreateResult(taskNo, "/mock/esign/" + taskNo);
    }
}
