package com.wt.hrentSystem.ai.llm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.http.HttpEntity;
import org.apache.http.client.config.RequestConfig;
import org.apache.http.client.methods.CloseableHttpResponse;
import org.apache.http.client.methods.HttpPost;
import org.apache.http.entity.ContentType;
import org.apache.http.entity.StringEntity;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;
import org.apache.http.util.EntityUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * OpenAI 兼容 chat/completions 客户端，JDK8 可运行（Apache HttpClient，不引新依赖）。
 * 花生壳的 Ollama 与 DeepSeek 都是同一协议，差异只在 endpoint / api-key / 超时 / thinking。
 *
 * DeepSeek 成本红线：
 * - 必须显式传 thinking.type=disabled（默认是开启思考）；
 * - max_tokens 由 AiTask 收口，硬上限 512；
 * - JSON mode 只对声明了 jsonMode 的任务开启。
 */
public class OpenAiCompatibleClient implements LlmClient {

    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleClient.class);
    private static final int HARD_MAX_TOKENS = 512;

    private final String name;
    private final String url;
    private final String apiKey;
    private final String model;
    private final int timeoutMs;
    private final boolean configured;
    private final boolean thinkingDisabled;
    private final ObjectMapper objectMapper;
    private final CloseableHttpClient httpClient;

    public OpenAiCompatibleClient(String name, String endpoint, String apiKey, String model,
                                  int timeoutMs, boolean enabled, boolean requireKey,
                                  boolean thinkingDisabled, ObjectMapper objectMapper) {
        this.name = name;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model;
        this.timeoutMs = Math.max(1, timeoutMs);
        this.url = normalize(endpoint);
        this.configured = enabled && !url.isEmpty() && (!requireKey || !this.apiKey.isEmpty());
        this.thinkingDisabled = thinkingDisabled;
        this.objectMapper = objectMapper;
        RequestConfig config = RequestConfig.custom()
                .setConnectTimeout(this.timeoutMs)
                .setConnectionRequestTimeout(this.timeoutMs)
                .setSocketTimeout(this.timeoutMs)
                .build();
        this.httpClient = HttpClients.custom().setDefaultRequestConfig(config).build();
        if (thinkingDisabled && this.configured) {
            log.info("AI 客户端 {} 已显式关闭思考模式，model={}，单次上限≤{} tokens",
                    name, model, HARD_MAX_TOKENS);
        }
    }

    @Override
    public String name() {
        return name;
    }

    @Override
    public String model() {
        return model;
    }

    @Override
    public boolean isConfigured() {
        return configured;
    }

    @Override
    public LlmResult chatResult(AiRequest request) {
        if (!configured) {
            throw new IllegalStateException(name + " 未配置");
        }
        long start = System.currentTimeMillis();
        HttpPost post = new HttpPost(url);
        post.setHeader("Content-Type", "application/json; charset=UTF-8");
        if (!apiKey.isEmpty()) {
            post.setHeader("Authorization", "Bearer " + apiKey);
        }
        try {
            post.setEntity(new StringEntity(requestBody(request), ContentType.APPLICATION_JSON));
        } catch (Exception e) {
            throw new RuntimeException(name + " 请求体构造失败", e);
        }
        try (CloseableHttpResponse response = httpClient.execute(post)) {
            int code = response.getStatusLine().getStatusCode();
            HttpEntity entity = response.getEntity();
            String body = entity == null ? "" : EntityUtils.toString(entity, StandardCharsets.UTF_8);
            if (code != 200) {
                throw new RuntimeException(name + " HTTP " + code + "：" + brief(body));
            }
            JsonNode root = objectMapper.readTree(body);
            JsonNode choice = root.path("choices").path(0);
            JsonNode content = choice.path("message").path("content");
            if (content.isMissingNode() || content.asText().trim().isEmpty()) {
                throw new RuntimeException(name + " 返回空 content");
            }
            String finishReason = choice.path("finish_reason").asText(null);
            JsonNode usage = root.path("usage");
            int prompt = usage.path("prompt_tokens").asInt(0);
            int completion = usage.path("completion_tokens").asInt(0);
            int hit = usage.path("prompt_cache_hit_tokens").asInt(0);
            int miss = usage.path("prompt_cache_miss_tokens").asInt(0);
            if (prompt > 0 && hit == 0 && miss == 0) {
                // 没有缓存字段时按全部未命中计费，避免低估成本
                miss = prompt;
            }
            long latency = System.currentTimeMillis() - start;
            return LlmResult.success(content.asText().trim(), name,
                    root.path("model").asText(model), prompt, completion, hit, miss,
                    latency, finishReason);
        } catch (IOException e) {
            throw new RuntimeException(name + " 连接失败/超时：" + e.getClass().getSimpleName(), e);
        } catch (RuntimeException e) {
            throw e;
        } catch (Exception e) {
            throw new RuntimeException(name + " 响应解析失败：" + e.getClass().getSimpleName(), e);
        }
    }

    private String requestBody(AiRequest request) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", model);
        body.put("stream", false);
        body.put("temperature", request.getTemperature());
        body.put("max_tokens", Math.min(request.getMaxTokens(), HARD_MAX_TOKENS));
        if (request.isJsonMode()) {
            body.put("response_format", singleton("type", "json_object"));
        }
        // 思考模式：请求级开关优先（AI 配置中心可实时切换），否则沿用客户端构造时的默认
        String thinkingType = resolveThinkingType(request.getThinkingMode());
        if (thinkingType != null) {
            if ("deepseek".equals(name)) {
                body.put("thinking", singleton("type", thinkingType));
            } else {
                log.warn("provider={} 不支持 thinking 参数，已忽略思考模式设置 {}", name, thinkingType);
            }
        }
        List<Map<String, String>> messages = new ArrayList<>();
        messages.add(message("system", request.getSystemPrompt()));
        messages.add(message("user", request.getUserPrompt()));
        body.put("messages", messages);
        return objectMapper.writeValueAsString(body);
    }

    /**
     * 解析最终要下发的 thinking.type。
     *
     * off  → disabled（明确关闭，省钱省时）
     * on   → enabled （明确开启，模型会先输出推理过程）
     * auto → 不发该字段，交给服务端默认；若客户端构造时已声明关闭思考，
     *        仍按 disabled 下发（保持原有成本红线的默认行为）。
     */
    private String resolveThinkingType(String mode) {
        if (mode == null || mode.isEmpty()) {
            return thinkingDisabled ? "disabled" : null;
        }
        if ("off".equalsIgnoreCase(mode)) {
            return "disabled";
        }
        if ("on".equalsIgnoreCase(mode)) {
            return "enabled";
        }
        // auto：字段缺省，服务端自行决定
        return null;
    }

    private Map<String, Object> singleton(String key, Object value) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put(key, value);
        return map;
    }

    private Map<String, String> message(String role, String content) {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("role", role);
        m.put("content", content);
        return m;
    }

    /**支持传基址或已带 /v1/chat/completions 的完整地址 */
    static String normalize(String endpoint) {
        if (endpoint == null || endpoint.trim().isEmpty()) {
            return "";
        }
        String value = endpoint.trim();
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        if (value.endsWith("/chat/completions")) {
            return value;
        }
        if (value.endsWith("/v1")) {
            return value + "/chat/completions";
        }
        return value + "/v1/chat/completions";
    }

    private String brief(String body) {
        if (body == null) {
            return "";
        }
        String oneLine = body.replace('\n', ' ').replace('\r', ' ');
        return oneLine.length() <= 160 ? oneLine : oneLine.substring(0, 160) + "...";
    }

    public void close() {
        try {
            httpClient.close();
        } catch (IOException e) {
            log.warn("关闭 AI HTTP 客户端失败 provider=" + name, e);
        }
    }
}
