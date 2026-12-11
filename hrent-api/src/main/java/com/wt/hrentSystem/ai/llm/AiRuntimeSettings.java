package com.wt.hrentSystem.ai.llm;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import javax.annotation.PreDestroy;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * AI 服务运行时配置：允许管理员在 Web 工作台填写 OpenAI 兼容地址、API Key、模型，
 * 先用候选配置做一次真实连通测试，成功后才替换当前 DeepSeek 客户端。
 *
 * 安全边界：
 * - Key 只保存在本进程内存，不落库、不写日志、不回传明文；
 * - 只在管理员接口中修改，非管理员 403；
 * - 服务重启后回到 application.yml / .env 的配置。
 */
@Component
public class AiRuntimeSettings {

    private static final Logger log = LoggerFactory.getLogger(AiRuntimeSettings.class);
    private static final int MIN_TIMEOUT_MS = 3000;
    private static final int MAX_TIMEOUT_MS = 15000;

    private final AiProperties properties;
    private final ObjectMapper objectMapper;

    private volatile String endpoint;
    private volatile String apiKey;
    private volatile String model;
    private volatile int timeoutMs;
    private volatile OpenAiCompatibleClient client;
    private volatile boolean runtimeActive;

    // ---- AI 配置中心可调的控制参数（运行时生效，只存内存）----
    /**总开关：关闭后所有 AI 场景直接走规则降级，不再调用模型 */
    private volatile boolean enabled = true;
    /**温度覆盖：<0 表示沿用各任务默认温度 */
    private volatile double temperature = -1.0;
    /**单次输出上限（tokens）；最终仍受 AiTask 硬上限 512 约束；<=0 表示沿用默认 */
    private volatile int maxTokens = 0;
    /**失败重试次数（0~3） */
    private volatile int retries = 0;
    /**降级策略：true = 模型不可用时回退规则匹配 */
    private volatile boolean fallbackToRule = true;
    /**
     * 思考模式：off/on/auto。
     * 默认 off，与历史「成本红线」（显式 thinking.type=disabled）保持一致；
     * on 会显著增加耗时与 token 消耗，仅管理员按需开启。
     */
    private volatile String thinkingMode = "off";

    public AiRuntimeSettings(AiProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
        AiProperties.Deepseek deepseek = properties.getDeepseek();
        this.endpoint = deepseek.getEndpoint();
        this.apiKey = deepseek.getApiKey();
        this.model = deepseek.getModel();
        this.timeoutMs = clampTimeout(deepseek.getTimeoutMs());
        this.client = buildClient(this.endpoint, this.apiKey, this.model, this.timeoutMs);
    }

    public String model() {
        return model;
    }

    public boolean isRuntimeActive() {
        return runtimeActive;
    }

    public boolean isConfigured() {
        OpenAiCompatibleClient current = client;
        return current != null && current.isConfigured();
    }

    public OpenAiCompatibleClient client() {
        OpenAiCompatibleClient current = client;
        if (current == null) {
            throw new IllegalStateException("AI 服务尚未配置");
        }
        return current;
    }

    /**当前状态，不含明文 Key */
    public synchronized Map<String, Object> snapshot() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("endpoint", endpoint);
        out.put("model", model);
        out.put("active", runtimeActive);
        out.put("configured", isConfigured());
        out.put("keyMasked", mask(apiKey));
        out.put("mode", runtimeActive ? "deepseek" : properties.getMode());
        // AI 配置中心：控制参数一并回传，前端表单可直接回填
        out.put("enabled", enabled);
        // [docs61-2.5 N6] 未配置回 null 而不是哨兵值（-1.0 / 0）：前端 el-input-number
        // 会把 0 夹成「1」显示，管理员保存后单次输出上限就被打成 1 token
        out.put("temperature", temperature >= 0 ? temperature : null);
        out.put("maxTokens", maxTokens > 0 ? maxTokens : null);
        out.put("retries", retries);
        out.put("fallbackToRule", fallbackToRule);
        out.put("thinkingMode", thinkingMode);
        out.put("timeoutMs", timeoutMs);
        out.put("notice", "Key 仅保存在后端内存，重启后恢复 .env 配置");
        return out;
    }

    // ---- 控制参数读取（供网关/场景层应用） ----

    /**AI 总开关：关闭时直接走规则降级 */
    public boolean isEnabled() {
        return enabled;
    }

    /**温度覆盖；<0 表示沿用任务默认 */
    public Double temperatureOverride() {
        double t = temperature;
        return t < 0 ? null : t;
    }

    /**max_tokens 覆盖；<=0 表示沿用任务默认 */
    public Integer maxTokensOverride() {
        return maxTokens > 0 ? maxTokens : null;
    }

    /**失败重试次数 */
    public int retries() {
        return retries;
    }

    /**是否允许回退规则匹配 */
    public boolean isFallbackToRule() {
        return fallbackToRule;
    }

    /**思考模式：off/on/auto */
    public String thinkingMode() {
        return thinkingMode;
    }

    /**
     * 更新控制参数（不需要重启模型服务，立即生效）。
     * @param enabled      总开关；null 表示不修改
     * @param temperature  温度 0~1；null 不修改；负值清除覆盖（回默认）
     * @param maxTokens    单次上限 1~512；null 不修改；0 清除覆盖（回默认）
     * @param retries      重试次数 0~3；null 表示不修改
     * @param fallback     降级策略；null 表示不修改
     * @param thinkingMode 思考模式 off/on/auto；null 表示不修改
     */
    public synchronized Map<String, Object> updateControls(Boolean enabled, Double temperature,
                                                             Integer maxTokens, Integer retries,
                                                             Boolean fallback, String thinkingMode) {
        if (enabled != null) {
            this.enabled = enabled;
        }
        if (temperature != null) {
            // [docs61-2.5 N6] 传负值 = 清除覆盖，回到「沿用各任务默认」；null 仍是不修改
            if (temperature < 0) {
                this.temperature = -1.0;
            } else if (temperature > 1) {
                throw new IllegalArgumentException("温度取值范围为 0~1");
            } else {
                this.temperature = temperature;
            }
        }
        if (maxTokens != null) {
            // [docs61-2.5 N6] 传 0 = 清除覆盖，回到「沿用默认」
            if (maxTokens == 0) {
                this.maxTokens = 0;
            } else if (maxTokens < 1 || maxTokens > 512) {
                throw new IllegalArgumentException("max_tokens 取值范围为 1~512");
            } else {
                this.maxTokens = maxTokens;
            }
        }
        if (retries != null) {
            if (retries < 0 || retries > 3) {
                throw new IllegalArgumentException("重试次数取值范围为 0~3");
            }
            this.retries = retries;
        }
        if (fallback != null) {
            this.fallbackToRule = fallback;
        }
        if (thinkingMode != null) {
            String mode = thinkingMode.trim().toLowerCase();
            if (!"off".equals(mode) && !"on".equals(mode) && !"auto".equals(mode)) {
                throw new IllegalArgumentException("思考模式取值只能是 off/on/auto");
            }
            this.thinkingMode = mode;
        }
        Map<String, Object> out = snapshot();
        out.put("ok", true);
        out.put("message", "控制参数已生效");
        return out;
    }

    /**
     * 启动：候选客户端先做一次最小对话，成功才原子替换当前客户端。
     * 失败保持原配置不变，返回 ok=false 与可读原因。
     */
    public synchronized Map<String, Object> start(String rawEndpoint, String rawApiKey, String rawModel) {
        String nextEndpoint = blank(rawEndpoint) ? endpoint : rawEndpoint.trim();
        String nextApiKey = blank(rawApiKey) ? apiKey : rawApiKey.trim();
        String nextModel = blank(rawModel) ? model : rawModel.trim();
        Map<String, Object> out = new LinkedHashMap<>(snapshot());
        out.put("endpoint", nextEndpoint);
        out.put("model", nextModel);

        String invalid = validateEndpoint(nextEndpoint);
        if (invalid != null) {
            return failed(out, invalid, 0);
        }
        if (blank(nextApiKey)) {
            return failed(out, "API Key 不能为空", 0);
        }
        if (blank(nextModel)) {
            return failed(out, "模型名不能为空", 0);
        }

        int nextTimeout = clampTimeout(timeoutMs);
        OpenAiCompatibleClient candidate = buildClient(nextEndpoint, nextApiKey, nextModel, nextTimeout);
        long startedAt = System.currentTimeMillis();
        try {
            String reply = candidate.chat(
                    "你是连通性检查。只回复 OK，不要解释。", "ping");
            long cost = System.currentTimeMillis() - startedAt;
            if (blank(reply)) {
                candidate.close();
                return failed(out, "连接成功但模型返回空内容，请检查模型名", cost);
            }
            OpenAiCompatibleClient old = this.client;
            this.endpoint = nextEndpoint;
            this.apiKey = nextApiKey;
            this.model = nextModel;
            this.client = candidate;
            this.runtimeActive = true;
            if (old != null && old != candidate) {
                old.close();
            }
            out.putAll(snapshot());
            out.put("ok", true);
            out.put("latencyMs", cost);
            out.put("message", "启动成功，AI 工作台已切换到该服务");
            log.info("AI 运行时配置已切换 endpoint={} model={}", nextEndpoint, nextModel);
            return out;
        } catch (Exception e) {
            candidate.close();
            long cost = System.currentTimeMillis() - startedAt;
            return failed(out, "连接失败：" + safeMessage(e, nextApiKey), cost);
        }
    }

    /**停止运行时覆盖，恢复 .env 配置；原运行时客户端关闭 */
    public synchronized Map<String, Object> stop() {
        AiProperties.Deepseek deepseek = properties.getDeepseek();
        OpenAiCompatibleClient old = this.client;
        this.endpoint = deepseek.getEndpoint();
        this.apiKey = deepseek.getApiKey();
        this.model = deepseek.getModel();
        this.timeoutMs = clampTimeout(deepseek.getTimeoutMs());
        this.client = buildClient(this.endpoint, this.apiKey, this.model, this.timeoutMs);
        this.runtimeActive = false;
        if (old != null) {
            old.close();
        }
        Map<String, Object> out = new LinkedHashMap<>(snapshot());
        out.put("ok", true);
        out.put("message", "已停止运行时配置，恢复 .env 配置");
        return out;
    }

    private OpenAiCompatibleClient buildClient(String endpoint, String apiKey, String model, int timeout) {
        return new OpenAiCompatibleClient("deepseek", endpoint, apiKey, model,
                timeout, true, true, true, objectMapper);
    }

    private static int clampTimeout(int value) {
        return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, value));
    }

    private static String validateEndpoint(String value) {
        if (blank(value)) {
            return "服务地址不能为空";
        }
        try {
            URI uri = URI.create(value);
            String scheme = uri.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                return "服务地址必须以 http:// 或 https:// 开头";
            }
            if (blank(uri.getHost())) {
                return "服务地址缺少主机名";
            }
            if (uri.getUserInfo() != null) {
                return "服务地址不能包含用户名/密码";
            }
            return null;
        } catch (Exception e) {
            return "服务地址格式不合法";
        }
    }

    private static Map<String, Object> failed(Map<String, Object> out, String message, long cost) {
        out.put("ok", false);
        out.put("message", message);
        out.put("latencyMs", cost);
        return out;
    }

    private static String safeMessage(Exception e, String key) {
        String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        if (key != null && !key.isEmpty()) {
            msg = msg.replace(key, "******");
        }
        return msg.length() <= 300 ? msg : msg.substring(0, 300);
    }

    private static String mask(String value) {
        if (blank(value)) {
            return "";
        }
        String v = value.trim();
        if (v.length() <= 8) {
            return "****";
        }
        return "****" + v.substring(v.length() - 4);
    }

    private static boolean blank(String value) {
        return value == null || value.trim().isEmpty();
    }

    @PreDestroy
    public void close() {
        OpenAiCompatibleClient current = client;
        if (current != null) {
            current.close();
        }
    }
}
