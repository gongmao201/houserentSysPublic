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
    /**思考模式：off/on/auto；null 表示不覆盖，沿用客户端默认 */
    private final String thinkingMode;

    public AiRequest(AiTask task, String systemPrompt, String userPrompt,
                     int maxTokens, double temperature, boolean jsonMode, boolean cacheable,
                     String userId, String traceId) {
        this(task, systemPrompt, userPrompt, maxTokens, temperature, jsonMode, cacheable,
                userId, traceId, null);
    }

    public AiRequest(AiTask task, String systemPrompt, String userPrompt,
                     int maxTokens, double temperature, boolean jsonMode, boolean cacheable,
                     String userId, String traceId, String thinkingMode) {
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
        this.thinkingMode = thinkingMode;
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

    /**
     * 复制一份并覆盖温度、max_tokens 与思考模式。
     * 供 AI 配置中心下发的运行时参数使用（管理员可调 temperature / max_tokens / 思考模式）；
     * max_tokens 仍受 AiTask.cappedTokens 上限约束，不会突破 512 红线。
     *
     * @param thinkingMode off=强制关闭思考，on=强制开启，auto/null=沿用客户端默认
     */
    public AiRequest withOverrides(Double temperature, Integer maxTokens, String thinkingMode) {
        double t = temperature == null ? this.temperature
                : Math.max(0.0, Math.min(temperature, 1.0));
        int m = maxTokens == null || maxTokens <= 0 ? this.maxTokens : maxTokens;
        String mode = thinkingMode == null ? this.thinkingMode : thinkingMode;
        return new AiRequest(this.task, this.systemPrompt, this.userPrompt,
                m, t, this.jsonMode, this.cacheable, this.userId, this.traceId, mode);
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

    /**off/on/auto；null 表示不覆盖 */
    public String getThinkingMode() {
        return thinkingMode;
    }
}
