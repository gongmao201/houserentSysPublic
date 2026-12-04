package com.wt.hrentSystem.ai.llm;

/**
 * 模型调用结果 + 用量。失败不抛到业务层，由调用方按 source=rule 降级。
 */
public class LlmResult {

    private final boolean success;
    private final boolean cached;
    private final String content;
    private final String provider;
    private final String model;
    private final int promptTokens;
    private final int completionTokens;
    private final int totalTokens;
    private final int cacheHitTokens;
    private final int cacheMissTokens;
    private final long latencyMs;
    private final String finishReason;
    private final String error;

    private LlmResult(boolean success, boolean cached, String content, String provider, String model,
                      int promptTokens, int completionTokens, int totalTokens,
                      int cacheHitTokens, int cacheMissTokens, long latencyMs,
                      String finishReason, String error) {
        this.success = success;
        this.cached = cached;
        this.content = content;
        this.provider = provider;
        this.model = model;
        this.promptTokens = Math.max(promptTokens, 0);
        this.completionTokens = Math.max(completionTokens, 0);
        this.totalTokens = Math.max(totalTokens, this.promptTokens + this.completionTokens);
        this.cacheHitTokens = Math.max(cacheHitTokens, 0);
        this.cacheMissTokens = Math.max(cacheMissTokens, 0);
        this.latencyMs = Math.max(latencyMs, 0);
        this.finishReason = finishReason;
        this.error = error;
    }

    public static LlmResult success(String content, String provider, String model,
                                    int promptTokens, int completionTokens,
                                    int cacheHitTokens, int cacheMissTokens,
                                    long latencyMs, String finishReason) {
        return new LlmResult(true, false, content, provider, model,
                promptTokens, completionTokens, promptTokens + completionTokens,
                cacheHitTokens, cacheMissTokens, latencyMs, finishReason, null);
    }

    public static LlmResult cache(String content, String provider) {
        return new LlmResult(true, true, content, provider, "cache",
                0, 0, 0, 0, 0, 0, "cache_hit", null);
    }

    public static LlmResult fail(String provider, String error) {
        return new LlmResult(false, false, null, provider, null,
                0, 0, 0, 0, 0, 0, null, error);
    }

    public boolean isSuccess() {
        return success;
    }

    public boolean isCached() {
        return cached;
    }

    public String getContent() {
        return content;
    }

    public String getProvider() {
        return provider;
    }

    public String getModel() {
        return model;
    }

    public int getPromptTokens() {
        return promptTokens;
    }

    public int getCompletionTokens() {
        return completionTokens;
    }

    public int getTotalTokens() {
        return totalTokens;
    }

    public int getCacheHitTokens() {
        return cacheHitTokens;
    }

    public int getCacheMissTokens() {
        return cacheMissTokens;
    }

    public long getLatencyMs() {
        return latencyMs;
    }

    public String getFinishReason() {
        return finishReason;
    }

    public String getError() {
        return error;
    }
}
