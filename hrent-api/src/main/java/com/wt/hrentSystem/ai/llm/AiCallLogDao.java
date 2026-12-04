package com.wt.hrentSystem.ai.llm;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.time.DayOfWeek;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * AI 调用账本：每次真实调用、缓存命中、预算拒绝、降级都落一条，供 /ai/usage 与预算护栏使用。
 *
 * 成本单位用 micro-yuan（1 元 = 1,000,000），避免 DECIMAL 与四舍五入争议；
 * 价格来自 DeepSeek 官方（元/百万 tokens）：
 *   flash 缓存命中 0.02/0.04、未命中 1/2、输出 4/8（空闲/高峰）；
 *   pro   0.15/0.30、4.5/9、13.5/27。
 */
@Repository
public class AiCallLogDao {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private final JdbcTemplate jdbcTemplate;

    public AiCallLogDao(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void record(AiRequest request, LlmResult result, String status, String error) {
        if (request == null) {
            return;
        }
        long cost = result == null ? 0L : costMicroYuan(result);
        String id = UUID.randomUUID().toString().replace("-", "");
        jdbcTemplate.update(
                "INSERT INTO ai_call_log " +
                        "(id,user_id,task,provider,model,status,prompt_tokens,completion_tokens,total_tokens," +
                        "cache_hit_tokens,cache_miss_tokens,cost_micro_yuan,latency_ms,trace_id,error_msg,create_time) " +
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())",
                id,
                blank(request.getUserId()),
                request.getTask().getCode(),
                result == null ? "rule" : safe(result.getProvider(), "rule"),
                result == null ? null : result.getModel(),
                status,
                result == null ? 0 : result.getPromptTokens(),
                result == null ? 0 : result.getCompletionTokens(),
                result == null ? 0 : result.getTotalTokens(),
                result == null ? 0 : result.getCacheHitTokens(),
                result == null ? 0 : result.getCacheMissTokens(),
                cost,
                result == null ? 0L : result.getLatencyMs(),
                blank(request.getTraceId()),
                truncate(error, 255));
    }

    /** 当天全局已用 token；userId 非空时同时返回该用户已用 */
    public long usedTokensToday(String userId) {
        try {
            Long global = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(SUM(total_tokens),0) FROM ai_call_log WHERE create_time >= CURDATE()",
                    Long.class);
            if (userId == null || userId.trim().isEmpty()) {
                return global == null ? 0L : global;
            }
            Long user = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(SUM(total_tokens),0) FROM ai_call_log " +
                            "WHERE create_time >= CURDATE() AND user_id = ?",
                    Long.class, userId);
            return Math.max(global == null ? 0L : global, user == null ? 0L : user);
        } catch (Exception e) {
            // 迁移未执行/账本表暂不可用时不阻断 AI，宁可少拦一次预算
            return 0L;
        }
    }

    public long userTokensToday(String userId) {
        if (userId == null || userId.trim().isEmpty()) {
            return 0L;
        }
        try {
            Long user = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(SUM(total_tokens),0) FROM ai_call_log " +
                            "WHERE create_time >= CURDATE() AND user_id = ?",
                    Long.class, userId);
            return user == null ? 0L : user;
        } catch (Exception e) {
            return 0L;
        }
    }

    public Map<String, Object> summary(String date) {
        Map<String, Object> row = jdbcTemplate.queryForMap(
                "SELECT COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS tokens, " +
                        "COALESCE(SUM(cost_micro_yuan),0) AS costMicroYuan, " +
                        "SUM(CASE WHEN status='FALLBACK' THEN 1 ELSE 0 END) AS fallbackCalls, " +
                        "SUM(CASE WHEN status='CACHE_HIT' THEN 1 ELSE 0 END) AS cacheHits, " +
                        "SUM(CASE WHEN status='BUDGET_DENIED' THEN 1 ELSE 0 END) AS budgetDenied " +
                        "FROM ai_call_log WHERE DATE(create_time) = ?",
                date);
        List<Map<String, Object>> byTask = jdbcTemplate.queryForList(
                "SELECT task, COUNT(*) AS calls, COALESCE(SUM(total_tokens),0) AS tokens, " +
                        "COALESCE(SUM(cost_micro_yuan),0) AS costMicroYuan " +
                        "FROM ai_call_log WHERE DATE(create_time) = ? GROUP BY task ORDER BY tokens DESC",
                date);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("date", date);
        out.put("calls", number(row.get("calls")));
        out.put("tokens", number(row.get("tokens")));
        out.put("costYuan", microToYuan(number(row.get("costMicroYuan"))));
        out.put("fallbackCalls", number(row.get("fallbackCalls")));
        out.put("cacheHits", number(row.get("cacheHits")));
        out.put("budgetDenied", number(row.get("budgetDenied")));
        out.put("byTask", byTask);
        return out;
    }

    private long costMicroYuan(LlmResult r) {
        // 本地 Ollama / 规则降级不产生外部费用，账本只统计 DeepSeek 真实调用
        String provider = r.getProvider() == null ? "" : r.getProvider().toLowerCase();
        if (!provider.contains("deepseek")) {
            return 0L;
        }
        int hit = r.getCacheHitTokens();
        int miss = r.getCacheMissTokens();
        if (r.getPromptTokens() > 0 && hit == 0 && miss == 0) {
            miss = r.getPromptTokens();
        }
        String model = r.getModel() == null ? "" : r.getModel().toLowerCase();
        boolean pro = model.contains("pro");
        boolean peak = isPeak();
        double hitPrice = pro ? (peak ? 0.30 : 0.15) : (peak ? 0.04 : 0.02);
        double missPrice = pro ? (peak ? 9.0 : 4.5) : (peak ? 2.0 : 1.0);
        double outPrice = pro ? (peak ? 27.0 : 13.5) : (peak ? 8.0 : 4.0);
        // 元/百万 tokens → micro-yuan/token：price 本身即为 micro-yuan/token
        return Math.round(hit * hitPrice + miss * missPrice + r.getCompletionTokens() * outPrice);
    }

    private boolean isPeak() {
        LocalDateTime now = LocalDateTime.now(ZONE);
        DayOfWeek day = now.getDayOfWeek();
        if (day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY) {
            return false;
        }
        LocalTime time = now.toLocalTime();
        return (!time.isBefore(LocalTime.of(9, 0)) && time.isBefore(LocalTime.of(12, 0)))
                || (!time.isBefore(LocalTime.of(14, 0)) && time.isBefore(LocalTime.of(18, 0)));
    }

    private String microToYuan(long micro) {
        return java.math.BigDecimal.valueOf(micro, 6).stripTrailingZeros().toPlainString();
    }

    private long number(Object value) {
        return value instanceof Number ? ((Number) value).longValue() : 0L;
    }

    private String safe(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value;
    }

    private String blank(String value) {
        return value == null ? "" : value;
    }

    private String truncate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }
}
