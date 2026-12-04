package com.wt.hrentSystem.ai.llm;

/**
 * DeepSeek 客户端的运行时代理：网关只持有一个稳定的 LlmClient，
 * 内部指向 AiRuntimeSettings 当前客户端，管理员在 Web 工作台切换配置时无需重启 Spring。
 */
public class RuntimeDeepSeekClient implements LlmClient {

    private final AiRuntimeSettings settings;

    public RuntimeDeepSeekClient(AiRuntimeSettings settings) {
        this.settings = settings;
    }

    @Override
    public String name() {
        return "deepseek";
    }

    @Override
    public String model() {
        return settings.model();
    }

    @Override
    public boolean isConfigured() {
        return settings.isConfigured();
    }

    @Override
    public LlmResult chatResult(AiRequest request) {
        return settings.client().chatResult(request);
    }

    /**Spring destroy-method 用 */
    public void close() {
        settings.close();
    }
}
