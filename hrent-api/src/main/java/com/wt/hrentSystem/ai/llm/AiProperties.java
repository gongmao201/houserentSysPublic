package com.wt.hrentSystem.ai.llm;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * AI 三级降级配置（docs/00 §3.1.0 D18）。
 * mode：auto / local / deepseek / rule；auto 按 local → deepseek → rule 顺序降级。
 *
 * DeepSeek 成本护栏：
 * - thinking-disabled=true：显式关闭思考模式，避免默认 8K 级思考输出；
 * - budget：日 token 预算与单用户预算，超限不调用模型，直接规则降级；
 * - cache：相同 prompt 前缀命中缓存，避免重复计费。
 */
@Component
@ConfigurationProperties(prefix = "ai")
public class AiProperties {

    private String mode = "deepseek";
    private Local local = new Local();
    private Deepseek deepseek = new Deepseek();
    private Budget budget = new Budget();
    private Cache cache = new Cache();

    public String getMode() {
        return mode;
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public Local getLocal() {
        return local;
    }

    public void setLocal(Local local) {
        this.local = local;
    }

    public Deepseek getDeepseek() {
        return deepseek;
    }

    public void setDeepseek(Deepseek deepseek) {
        this.deepseek = deepseek;
    }

    public Budget getBudget() {
        return budget;
    }

    public void setBudget(Budget budget) {
        this.budget = budget;
    }

    public Cache getCache() {
        return cache;
    }

    public void setCache(Cache cache) {
        this.cache = cache;
    }

    /**第 1 级：云托管 → 花生壳(vicp.fun) → 本机 Ollama（OpenAI 兼容） */
    public static class Local {
        private boolean enabled = true;
        private String endpoint = "";
        private int timeoutMs = 3000;
        private String model = "qwen2.5:3b-instruct-q4";

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public String getEndpoint() {
            return endpoint;
        }

        public void setEndpoint(String endpoint) {
            this.endpoint = endpoint;
        }

        public int getTimeoutMs() {
            return timeoutMs;
        }

        public void setTimeoutMs(int timeoutMs) {
            this.timeoutMs = timeoutMs;
        }

        public String getModel() {
            return model;
        }

        public void setModel(String model) {
            this.model = model;
        }
    }

    /**第 2 级：DeepSeek API（OpenAI 兼容） */
    public static class Deepseek {
        private boolean enabled = true;
        private String endpoint = "https://api.deepseek.com/v1/chat/completions";
        private String apiKey = "";
        private int timeoutMs = 8000;
        /**
         * 2026-07-24 起 deepseek-chat / deepseek-reasoner 已下线，
         * 当前可用 deepseek-flash / deepseek-v4-pro；默认 Flash 最省成本。
         */
        private String model = "deepseek-flash";
        /** 必须显式关闭；DeepSeek 思考模式默认开启 */
        private boolean thinkingDisabled = true;

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public String getEndpoint() {
            return endpoint;
        }

        public void setEndpoint(String endpoint) {
            this.endpoint = endpoint;
        }

        public String getApiKey() {
            return apiKey;
        }

        public void setApiKey(String apiKey) {
            this.apiKey = apiKey;
        }

        public int getTimeoutMs() {
            return timeoutMs;
        }

        public void setTimeoutMs(int timeoutMs) {
            this.timeoutMs = timeoutMs;
        }

        public String getModel() {
            return model;
        }

        public void setModel(String model) {
            this.model = model;
        }

        public boolean isThinkingDisabled() {
            return thinkingDisabled;
        }

        public void setThinkingDisabled(boolean thinkingDisabled) {
            this.thinkingDisabled = thinkingDisabled;
        }
    }

    /**成本护栏：按自然日统计 ai_call_log.total_tokens */
    public static class Budget {
        private long dailyTokens = 200_000L;
        private long userDailyTokens = 20_000L;

        public long getDailyTokens() {
            return dailyTokens;
        }

        public void setDailyTokens(long dailyTokens) {
            this.dailyTokens = dailyTokens;
        }

        public long getUserDailyTokens() {
            return userDailyTokens;
        }

        public void setUserDailyTokens(long userDailyTokens) {
            this.userDailyTokens = userDailyTokens;
        }
    }

    public static class Cache {
        private boolean enabled = true;
        private int ttlSeconds = 600;

        public boolean isEnabled() {
            return enabled;
        }

        public void setEnabled(boolean enabled) {
            this.enabled = enabled;
        }

        public int getTtlSeconds() {
            return ttlSeconds;
        }

        public void setTtlSeconds(int ttlSeconds) {
            this.ttlSeconds = ttlSeconds;
        }
    }
}
