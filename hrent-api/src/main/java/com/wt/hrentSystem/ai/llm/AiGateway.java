package com.wt.hrentSystem.ai.llm;

import com.fasterxml.jackson.core.type.TypeReference;
import com.wt.hrentSystem.api.v2.TraceIds;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import javax.annotation.PostConstruct;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * AI 三级降级网关（docs/00 §3.1.0 D18）：
 * ① local（云托管 → 花生壳 → 本机 Ollama 3b，3s）
 * ② deepseek（OpenAI 兼容，8s，默认 deepseek-flash + thinking disabled）
 * ③ rule（本类不实现规则，返回空结果，由 AiService / AiScenarioService 的规则/模板兜底）
 *
 * 成本控制顺序：缓存 → 预算 → 模型链 → 账本。
 * 只有「成功解析出可用结果」才算命中；超时、5xx、空内容、JSON 不合法都继续降级。
 */
@Service
public class AiGateway {

    private static final Logger log = LoggerFactory.getLogger(AiGateway.class);

    private static final Set<String> TAGS =
            new LinkedHashSet<>(Arrays.asList("pet", "metro", "elevator", "sunny", "new"));

    private static final String INTENT_SYSTEM =
            "你是房屋租赁系统的选房意图解析器。只输出一个 json 对象，不要解释、不要 Markdown。"
                    + "字段：region（城市区名，字符串或 null）、budgetMaxYuan（月租上限，整数元或 null）、"
                    + "rooms（卧室数 1-6，整数或 null）、tags（数组，只能取 pet/metro/elevator/sunny/new）。"
                    + "没有提到的字段填 null，不要编造。示例：{\"region\":\"高新区\",\"budgetMaxYuan\":2500,"
                    + "\"rooms\":2,\"tags\":[\"metro\"]}";

    private static final String REASON_SYSTEM =
            "你是房屋租赁顾问。根据房源信息为每套房子写一句中文推荐理由，"
                    + "只输出 JSON 数组，元素为 {\"houseId\":\"...\",\"reason\":\"...\"}，"
                    + "reason 不超过 60 字，必须提到价格与命中标签，不要编造房源没有的信息。";

    private final AiProperties properties;
    private final LlmClient local;
    private final LlmClient deepseek;
    private final ObjectMapper objectMapper;
    private final AiCache cache;
    private final AiBudgetGuard budgetGuard;
    private final AiCallLogDao callLogDao;

    /**Web 工作台运行时启动的配置；单元测试/旧装配下为 null */
    @Autowired(required = false)
    private AiRuntimeSettings runtimeSettings;

    /** [CMP-04] AI 指标埋点；单测未装配时跳过 */
    @Autowired(required = false)
    private AiMetrics metrics;

    @Autowired
    public AiGateway(AiProperties properties,
                     @Qualifier("localAiClient") LlmClient local,
                     @Qualifier("deepSeekClient") LlmClient deepseek,
                     ObjectMapper objectMapper,
                     AiCache cache,
                     AiBudgetGuard budgetGuard,
                     AiCallLogDao callLogDao) {
        this.properties = properties;
        this.local = local;
        this.deepseek = deepseek;
        this.objectMapper = objectMapper;
        this.cache = cache;
        this.budgetGuard = budgetGuard;
        this.callLogDao = callLogDao;
    }

    /**兼容旧单测/旧装配：不带账本、缓存、预算，功能降级为纯模型链 */
    public AiGateway(AiProperties properties,
                     @Qualifier("localAiClient") LlmClient local,
                     @Qualifier("deepSeekClient") LlmClient deepseek,
                     ObjectMapper objectMapper) {
        this(properties, local, deepseek, objectMapper, null, null, null);
    }

    @PostConstruct
    public void logConfiguration() {
        String model = runtimeSettings != null && runtimeSettings.isRuntimeActive()
                ? runtimeSettings.model() : properties.getDeepseek().getModel();
        log.info("AI 降级链 mode={} local={} deepseek={} model={} thinkingDisabled={}",
                mode(),
                local.isConfigured() ? "configured" : "skip",
                deepseek.isConfigured() ? "configured" : "skip",
                model,
                properties.getDeepseek().isThinkingDisabled());
    }

    public String mode() {
        if (runtimeSettings != null && runtimeSettings.isRuntimeActive()) {
            return "deepseek";
        }
        String raw = properties.getMode() == null ? "deepseek" : properties.getMode().trim().toLowerCase();
        if ("auto".equals(raw) || "local".equals(raw) || "deepseek".equals(raw) || "rule".equals(raw)) {
            return raw;
        }
        throw new IllegalStateException("ai.mode 只能是 auto/local/deepseek/rule，当前：" + raw);
    }

    /**
     * 统一入口：缓存命中直接返回；预算超限直接降级；模型失败继续下一级。
     * 任何失败都不抛到业务层，返回 success=false，让业务用规则模板。
     */
    public LlmResult chat(AiRequest request) {
        if (request == null) {
            return LlmResult.fail("rule", "EMPTY_REQUEST");
        }
        // AI 配置中心的总开关：关闭后不再调用模型，直接走规则降级
        if (runtimeSettings != null && !runtimeSettings.isEnabled()) {
            LlmResult disabled = LlmResult.fail("rule", "AI_DISABLED");
            record(request, disabled, "FALLBACK", "AI_DISABLED");
            return disabled;
        }
        // 运行时参数覆盖（temperature / max_tokens / 思考模式），未配置时沿用任务默认值
        if (runtimeSettings != null) {
            request = request.withOverrides(runtimeSettings.temperatureOverride(),
                    runtimeSettings.maxTokensOverride(), runtimeSettings.thinkingMode());
        }
        String cached = cache == null || !request.isCacheable() ? null
                : cache.get(request.getTask(), request.getSystemPrompt(), request.getUserPrompt());
        if (cached != null) {
            LlmResult hit = LlmResult.cache(cached, "cache");
            record(request, hit, "CACHE_HIT", null);
            log.debug("AI 缓存命中 task={}", request.getTask().getCode());
            return hit;
        }

        AiBudgetGuard.Decision decision = budgetGuard == null
                ? AiBudgetGuard.Decision.allow()
                : budgetGuard.check(request.getUserId());
        if (!decision.isAllowed()) {
            LlmResult denied = LlmResult.fail("rule", decision.getReason());
            record(request, denied, "BUDGET_DENIED", decision.getReason());
            return denied;
        }

        List<LlmClient> chain = chain();
        if (chain.isEmpty()) {
            LlmResult failed = LlmResult.fail("rule", "AI_MODE_RULE");
            // rule 模式也记账：答辩时 /ai/usage 能看到调用量与降级次数，而不是一片 0
            record(request, failed, "FALLBACK", "AI_MODE_RULE");
            return failed;
        }
        StringBuilder errors = new StringBuilder();
        for (LlmClient client : chain) {
            if (!client.isConfigured()) {
                continue;
            }
            try {
                LlmResult result = client.chatResult(request);
                // 兼容旧实现/旧单测：只覆写 chat(String,String) 的客户端没有用量结果
                if (result == null) {
                    String legacy = client.chat(request.getSystemPrompt(), request.getUserPrompt());
                    if (legacy != null && !legacy.trim().isEmpty()) {
                        result = LlmResult.success(legacy, client.name(), client.model(),
                                0, 0, 0, 0, 0, "legacy");
                    }
                }
                if (result != null && result.isSuccess() && result.getContent() != null
                        && !result.getContent().trim().isEmpty()) {
                    if (cache != null && request.isCacheable()) {
                        cache.put(request.getTask(), request.getSystemPrompt(), request.getUserPrompt(),
                                result.getContent());
                    }
                    record(request, result, "SUCCESS", null);
                    log.debug("AI 调用命中 provider={} task={} tokens={}",
                            client.name(), request.getTask().getCode(), result.getTotalTokens());
                    return result;
                }
                errors.append(client.name()).append(":EMPTY;");
            } catch (Exception e) {
                errors.append(client.name()).append(':').append(e.getMessage()).append(';');
                log.warn("AI 调用降级 provider={} task={} reason={}",
                        client.name(), request.getTask().getCode(), e.getMessage());
            }
        }
        String error = errors.length() == 0 ? "NO_PROVIDER_CONFIGURED" : errors.toString();
        LlmResult failed = LlmResult.fail("rule", error);
        record(request, failed, "FALLBACK", error);
        return failed;
    }

    /**旧入口：选房意图解析 */
    /** [P1-05] 带 userId：预算护栏按用户维度生效（原来匿名调用只能吃全局日预算） */
    public IntentOutcome extractIntent(String query, String userId) {
        return extractIntentInternal(query, userId);
    }

    public IntentOutcome extractIntent(String query) {
        return extractIntentInternal(query, null);
    }

    private IntentOutcome extractIntentInternal(String query, String userId) {
        LlmResult result = chat(AiRequest.of(AiTask.INTENT, INTENT_SYSTEM, query, userId, TraceIds.get()));
        if (!result.isSuccess()) {
            return IntentOutcome.rule();
        }
        try {
            Map<String, Object> intent = parseIntent(result.getContent());
            if (!intent.isEmpty()) {
                return new IntentOutcome(intent, result.getProvider());
            }
        } catch (Exception e) {
            log.warn("AI 意图 JSON 解析失败 provider={} reason={}", result.getProvider(), e.getMessage());
        }
        return IntentOutcome.rule();
    }

    /**旧入口：批量理由增强 */
    public ReasonOutcome reasons(List<Map<String, Object>> briefs, String userId) {
        return reasonsInternal(briefs, userId);
    }

    public ReasonOutcome reasons(List<Map<String, Object>> briefs) {
        return reasonsInternal(briefs, null);
    }

    private ReasonOutcome reasonsInternal(List<Map<String, Object>> briefs, String userId) {
        if (briefs == null || briefs.isEmpty()) {
            return ReasonOutcome.rule();
        }
        LlmResult result = chat(AiRequest.of(AiTask.REASON, REASON_SYSTEM, reasonPrompt(briefs), userId, TraceIds.get()));
        if (!result.isSuccess()) {
            return ReasonOutcome.rule();
        }
        try {
            Map<String, String> reasons = parseReasons(result.getContent(), briefs);
            if (!reasons.isEmpty()) {
                return new ReasonOutcome(reasons, result.getProvider());
            }
        } catch (Exception e) {
            log.warn("AI 理由 JSON 解析失败 provider={} reason={}", result.getProvider(), e.getMessage());
        }
        return ReasonOutcome.rule();
    }

    private void record(AiRequest request, LlmResult result, String status, String error) {
        // [CMP-04] 指标埋点：调用 + token + HTTP 错误状态码
        if (metrics != null) {
            metrics.recordCall();
            if (result != null && result.getTotalTokens() > 0) {
                metrics.recordTokens(result.getTotalTokens());
            }
            if (error != null) {
                int idx = error.indexOf("HTTP ");
                if (idx >= 0) {
                    int start = idx + 5;
                    int end = start;
                    while (end < error.length() && Character.isDigit(error.charAt(end))) {
                        end++;
                    }
                    if (end > start) {
                        try {
                            metrics.recordHttpError(Integer.parseInt(error.substring(start, end)));
                        } catch (NumberFormatException ignored) {
                            // 状态码解析失败不影响业务
                        }
                    }
                }
            }
        }
        if (callLogDao == null) {
            return;
        }
        try {
            callLogDao.record(request, result, status, error);
        } catch (Exception e) {
            // 账本失败不能阻断业务；只记日志，下一轮预算会重新统计
            log.warn("AI 调用账本写入失败 task={} status={} reason={}",
                    request.getTask().getCode(), status, e.getMessage());
        }
    }

    private List<LlmClient> chain() {
        String mode = mode();
        if ("rule".equals(mode)) {
            return Collections.emptyList();
        }
        if ("local".equals(mode)) {
            return Collections.singletonList(local);
        }
        if ("deepseek".equals(mode)) {
            return Collections.singletonList(deepseek);
        }
        List<LlmClient> both = new ArrayList<>();
        both.add(local);
        both.add(deepseek);
        return both;
    }

    private String reasonPrompt(List<Map<String, Object>> briefs) {
        try {
            return "房源列表：" + objectMapper.writeValueAsString(briefs);
        } catch (Exception e) {
            throw new IllegalArgumentException("房源列表序列化失败", e);
        }
    }

    private Map<String, Object> parseIntent(String raw) throws Exception {
        String json = extractJson(raw, '{', '}');
        Map<String, Object> node = objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {
        });
        Map<String, Object> intent = new LinkedHashMap<>();
        String region = stringValue(node.get("region"));
        if (region != null && region.length() <= 64) {
            intent.put("region", region);
        }
        Long budgetFen = yuanToFen(node.get("budgetMaxYuan"));
        if (budgetFen != null && budgetFen > 0) {
            intent.put("budgetMax", budgetFen);
        }
        Integer rooms = intValue(node.get("rooms"));
        if (rooms != null && rooms >= 1 && rooms <= 6) {
            intent.put("rooms", rooms);
        }
        List<String> tags = tags(node.get("tags"));
        if (!tags.isEmpty()) {
            intent.put("tags", tags);
        }
        if (intent.isEmpty()) {
            throw new IllegalArgumentException("空意图");
        }
        return intent;
    }

    private Map<String, String> parseReasons(String raw, List<Map<String, Object>> briefs) throws Exception {
        String json = extractJson(raw, '[', ']');
        List<Map<String, Object>> items;
        if (json.startsWith("{")) {
            Map<String, Object> wrapper = objectMapper.readValue(json,
                    new TypeReference<Map<String, Object>>() {
                    });
            Object inner = wrapper.get("items");
            if (!(inner instanceof List)) {
                throw new IllegalArgumentException("理由 JSON 缺少 items");
            }
            items = castList(inner);
        } else {
            items = objectMapper.readValue(json, new TypeReference<List<Map<String, Object>>>() {
            });
        }
        Set<String> allowed = new LinkedHashSet<>();
        for (Map<String, Object> brief : briefs) {
            allowed.add(String.valueOf(brief.get("houseId")));
        }
        Map<String, String> reasons = new LinkedHashMap<>();
        for (Map<String, Object> item : items) {
            String id = stringValue(item.get("houseId"));
            String reason = stringValue(item.get("reason"));
            if (id != null && allowed.contains(id) && reason != null) {
                reason = reason.replaceAll("^[\"“]|[\"”]$", "").trim();
                reasons.put(id, reason.length() <= 120 ? reason : reason.substring(0, 120));
            }
        }
        if (reasons.isEmpty()) {
            throw new IllegalArgumentException("理由为空或不含请求的 houseId");
        }
        return reasons;
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> castList(Object value) {
        return (List<Map<String, Object>>) value;
    }

    private String extractJson(String raw, char open, char close) {
        String text = raw == null ? "" : raw.trim();
        if (text.startsWith("```")) {
            int firstLine = text.indexOf('\n');
            text = firstLine > 0 ? text.substring(firstLine + 1) : text;
            if (text.endsWith("```")) {
                text = text.substring(0, text.length() - 3);
            }
            text = text.trim();
        }
        int start = text.indexOf(open);
        int end = text.lastIndexOf(close);
        if (start < 0 || end <= start) {
            throw new IllegalArgumentException("模型输出不含 JSON");
        }
        return text.substring(start, end + 1);
    }

    private String stringValue(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof String) {
            String s = ((String) value).trim();
            return s.isEmpty() || "null".equalsIgnoreCase(s) ? null : s;
        }
        return null;
    }

    private Long yuanToFen(Object value) {
        if (value == null) {
            return null;
        }
        try {
            BigDecimal yuan = new BigDecimal(String.valueOf(value).trim());
            if (yuan.compareTo(BigDecimal.ZERO) <= 0 || yuan.compareTo(new BigDecimal("200000")) > 0) {
                return null;
            }
            return yuan.multiply(new BigDecimal("100")).longValueExact();
        } catch (Exception e) {
            return null;
        }
    }

    private Integer intValue(Object value) {
        if (value == null) {
            return null;
        }
        try {
            BigDecimal d = new BigDecimal(String.valueOf(value).trim());
            return d.intValueExact();
        } catch (Exception e) {
            return null;
        }
    }

    private List<String> tags(Object value) {
        if (!(value instanceof List)) {
            return Collections.emptyList();
        }
        List<String> tags = new ArrayList<>();
        for (Object item : (List<?>) value) {
            String tag = stringValue(item);
            if (tag != null && TAGS.contains(tag) && !tags.contains(tag)) {
                tags.add(tag);
            }
        }
        return tags;
    }

    public static class IntentOutcome {
        private final Map<String, Object> intent;
        private final String provider;

        IntentOutcome(Map<String, Object> intent, String provider) {
            this.intent = intent;
            this.provider = provider;
        }

        static IntentOutcome rule() {
            return new IntentOutcome(Collections.emptyMap(), "rule");
        }

        public Map<String, Object> getIntent() {
            return intent;
        }

        public String getProvider() {
            return provider;
        }

        public boolean fromModel() {
            return !"rule".equals(provider);
        }
    }

    public static class ReasonOutcome {
        private final Map<String, String> reasons;
        private final String provider;

        public ReasonOutcome(Map<String, String> reasons, String provider) {
            this.reasons = reasons;
            this.provider = provider;
        }

        static ReasonOutcome rule() {
            return new ReasonOutcome(Collections.emptyMap(), "rule");
        }

        public Map<String, String> getReasons() {
            return reasons;
        }

        public String getProvider() {
            return provider;
        }
    }
}
