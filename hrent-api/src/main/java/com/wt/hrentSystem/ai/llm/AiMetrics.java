package com.wt.hrentSystem.ai.llm;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Component;

/**
 * [CMP-04] AI 指标埋点（跨线契约，B 线 Prometheus 告警依赖这些名字）。
 *
 * 指标名（Prometheus 输出，Micrometer 对 Counter 自动补 _total）：
 *   hrent_ai_calls_total
 *   hrent_ai_degraded_total
 *   hrent_ai_tokens_total{scope="day"}
 *   hrent_ai_http_errors_total{status="429"}
 *
 * 说明：Meter 名刻意不带 _total，由 Prometheus registry 补齐，避免 double _total。
 */
@Component
public class AiMetrics {

    private final MeterRegistry registry;
    private final Counter calls;
    private final Counter degraded;
    private final Counter tokens;
    private final Counter http429;

    public AiMetrics(MeterRegistry registry) {
        this.registry = registry;
        // [P1] 启动即注册四个指标：空流量时 Prometheus 也能看到 0 值序列，
        // 否则 B 线告警规则要等第一次真实事件后才生效，属于“告警看似配了但没数据”。
        this.calls = Counter.builder("hrent_ai_calls")
                .description("AI 调用总次数（含降级）")
                .register(registry);
        this.degraded = Counter.builder("hrent_ai_degraded")
                .description("AI 输出降级次数（敏感词/规则回退）")
                .register(registry);
        this.tokens = Counter.builder("hrent_ai_tokens")
                .description("AI token 用量")
                .tag("scope", "day")
                .register(registry);
        this.http429 = Counter.builder("hrent_ai_http_errors")
                .description("AI 上游 HTTP 错误次数")
                .tag("status", "429")
                .register(registry);
    }

    /** 每次 AI 调用（含降级/缓存命中）计 1 */
    public void recordCall() {
        calls.increment();
    }

    /** 输出被护栏替换 / 规则降级时计 1 */
    public void recordDegraded() {
        degraded.increment();
    }

    /** 当日 token 用量（scope=day 固定标签，供日预算告警） */
    public void recordTokens(long tokens) {
        if (tokens <= 0) {
            return;
        }
        this.tokens.increment(tokens);
    }

    /** HTTP 错误按状态码计数（429 供限流告警；其他状态码按需注册） */
    public void recordHttpError(int status) {
        if (status == 429) {
            http429.increment();
            return;
        }
        Counter.builder("hrent_ai_http_errors")
                .description("AI 上游 HTTP 错误次数")
                .tag("status", String.valueOf(status))
                .register(registry)
                .increment();
    }
}
