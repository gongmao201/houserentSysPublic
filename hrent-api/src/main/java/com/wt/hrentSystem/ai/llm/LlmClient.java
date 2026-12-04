package com.wt.hrentSystem.ai.llm;

/**
 * 单个模型端点的最小契约：一次同步 chat 调用，失败抛 RuntimeException。
 * 降级顺序由 {@link AiGateway} 负责，端点自身只处理 HTTP/解析。
 */
public interface LlmClient {

    /**local / deepseek，用于日志与响应 source */
    String name();

    /**实际模型名，用于 ai_call_log */
    String model();

    /**未配置 endpoint / api-key 时返回 false，调用方直接跳到下一级 */
    boolean isConfigured();

    /**
     * 带用量返回的调用；失败抛异常，由网关降级。
     * 旧调用方仍可使用 {@link #chat(String, String)}。
     */
    LlmResult chatResult(AiRequest request);

    /**兼容旧调用：失败抛异常 */
    default String chat(String systemPrompt, String userPrompt) {
        LlmResult result = chatResult(AiRequest.of(AiTask.GENERIC, systemPrompt, userPrompt));
        if (!result.isSuccess()) {
            throw new RuntimeException(result.getError());
        }
        return result.getContent();
    }
}
