package com.wt.hrentSystem.ai.llm;

/**
 * AI 任务白名单：每个任务绑定输出上限与温度，禁止调用方随意放大 max_tokens。
 *
 * 成本约束（DeepSeek 非思考模式）：
 * - 意图 128；理由/合同 384；其余高频场景 192~256；任何任务硬上限 512。
 * - temperature 默认 0~0.5，降低随机性，减少重试。
 */
public enum AiTask {

    /**选房意图解析：只抽字段，输出最短 */
    INTENT("intent", 128, 0.0, true, true),

    /**房源推荐理由：批量 20 条以内，单条 60 字 */
    REASON("reason", 384, 0.3, false, true),

    /**房源文案：标题 + 描述 + 3 卖点 */
    LISTING_COPY("listing_copy", 256, 0.5, true, true),

    /**催缴话术：3 种语气 */
    COLLECTION_SCRIPT("collection_script", 192, 0.5, true, true),

    /**报修分诊：分类/紧急度/工种/安全提示 */
    REPAIR_TRIAGE("repair_triage", 192, 0.2, true, true),

    /**经营看板解读：3 条洞察 + 3 个动作 */
    DASHBOARD_INSIGHT("dashboard_insight", 256, 0.3, true, true),

    /**兼容旧调用：未声明任务时使用 */
    GENERIC("generic", 512, 0.3, false, false);

    private final String code;
    private final int maxTokens;
    private final double temperature;
    private final boolean jsonMode;
    private final boolean cacheable;

    AiTask(String code, int maxTokens, double temperature, boolean jsonMode, boolean cacheable) {
        this.code = code;
        this.maxTokens = maxTokens;
        this.temperature = temperature;
        this.jsonMode = jsonMode;
        this.cacheable = cacheable;
    }

    public String getCode() {
        return code;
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

    /**任何任务都不能突破 512，防止配置误写成 8K 默认值 */
    public int cappedTokens(int requested) {
        int value = requested <= 0 ? maxTokens : Math.min(requested, maxTokens);
        return Math.min(Math.max(value, 1), 512);
    }
}
