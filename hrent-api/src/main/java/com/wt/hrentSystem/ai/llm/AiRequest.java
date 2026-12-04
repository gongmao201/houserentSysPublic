package com.wt.hrentSystem.ai.llm;

/**
 * 一次 AI 调用的最小上下文。
 *
 * 安全约束：
 * - userPrompt 由业务层先脱敏、截断；这里再做一次硬截断，避免把整篇合同/日志送出去。
 * - maxTokens 由 {@link AiTask#cappedTokens(int)} 统一收口，调用方不能突破 512。
 */
public class AiRequest {

    private static final int MAX_PROMPT_CHARS = 4000;

    private final AiTask task;
    private final String systemPrompt;
    private final String userPrompt;
    private final int maxTokens;
    private final double temperature;
    private final boolean jsonMode;
    private final boolean cacheable;
    private final String userId;
    private final String traceId;

    public AiRequest(AiTask task, String systemPrompt, String userPrompt,
                     int maxTokens, double temperature, boolean jsonMode, boolean cacheable,
                     String userId, String traceId) {
        if (task == null) {
            task = AiTask.GENERIC;
        }
        this.task = task;
        this.systemPrompt = limit(systemPrompt, MAX_PROMPT_CHARS);
        this.userPrompt = limit(userPrompt, MAX_PROMPT_CHARS);
        this.maxTokens = task.cappedTokens(maxTokens);
        this.temperature = Math.max(0.0, Math.min(temperature, 1.0));
        this.jsonMode = jsonMode;
        this.cacheable = cacheable;
        this.userId = userId;
        this.traceId = traceId;
    }

    public static AiRequest of(AiTask task, String systemPrompt, String userPrompt) {
        return new AiRequest(task, systemPrompt, userPrompt,
                task.getMaxTokens(), task.getTemperature(), task.isJsonMode(), task.isCacheable(),
                null, null);
    }

    public static AiRequest of(AiTask task, String systemPrompt, String userPrompt,
                               String userId, String traceId) {
        return new AiRequest(task, systemPrompt, userPrompt,
                task.getMaxTokens(), task.getTemperature(), task.isJsonMode(), task.isCacheable(),
                userId, traceId);
    }

    private static String limit(String text, int max) {
        if (text == null) {
            return "";
        }
        String s = text.replace('\u0000', ' ').trim();
        return s.length() <= max ? s : s.substring(0, max);
    }

    public AiTask getTask() {
        return task;
    }

    public String getSystemPrompt() {
        return systemPrompt;
    }

    public String getUserPrompt() {
        return userPrompt;
    }

    public int getMaxTokens() {
        return maxTokens;
    }

    public double getTemperature() {
        return temperature;
    }

    public boolean isJsonMode() {
        return jsonMode;
    }

    public boolean isCacheable() {
        return cacheable;
    }

    public String getUserId() {
        return userId;
    }

    public String getTraceId() {
        return traceId;
    }
}
