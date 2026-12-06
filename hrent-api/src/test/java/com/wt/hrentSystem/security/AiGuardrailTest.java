package com.wt.hrentSystem.security;

import com.wt.hrentSystem.ai.llm.AiGuardrail;
import com.wt.hrentSystem.ai.llm.AiMetrics;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * [CMP-03/01/04] AI 护栏 + 指标最小用例（不启 Spring，不依赖 DB/Redis）。
 */
public class AiGuardrailTest {

    private AiGuardrail newGuard() {
        return new AiGuardrail(new AiMetrics(new SimpleMeterRegistry()));
    }

    @Test
    public void cleanTextUnchanged() {
        AiGuardrail g = newGuard();
        String src = "高新区整租两居，2800 元/月，采光好";
        assertEquals(src, g.sanitize(src, "test"));
        assertFalse(g.isHit(src));
    }

    @Test
    public void sensitiveWordReplacedWithTemplate() {
        AiGuardrail g = newGuard();
        String src = "支持代开发票，欢迎咨询";
        String out = g.sanitize(src, "test");
        assertEquals(AiGuardrail.TEMPLATE_TEXT, out);
        assertTrue(g.isHit(src));
    }

    @Test
    public void sanitizeMapMarksHit() {
        AiGuardrail g = newGuard();
        Map<String, Object> data = new HashMap<>();
        data.put("reason", "这套房很好");
        data.put("title", "办假证快速通道");
        boolean hit = g.sanitizeMap(data, "unit", "reason", "title");
        assertTrue(hit);
        assertEquals("这套房很好", data.get("reason"));
        assertEquals(AiGuardrail.TEMPLATE_TEXT, data.get("title"));
    }

    @Test
    public void sanitizeListItems() {
        AiGuardrail g = newGuard();
        List<String> points = new ArrayList<>();
        points.add("近地铁");
        points.add("上门特殊服务");
        Map<String, Object> data = new HashMap<>();
        data.put("sellingPoints", points);
        boolean hit = g.sanitizeMap(data, "unit", "sellingPoints");
        assertTrue(hit);
        @SuppressWarnings("unchecked")
        List<String> after = (List<String>) data.get("sellingPoints");
        assertEquals("近地铁", after.get(0));
        assertEquals(AiGuardrail.TEMPLATE_TEXT, after.get(1));
    }

    @Test
    public void metricsCounterNames() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        AiMetrics metrics = new AiMetrics(registry);
        metrics.recordCall();
        metrics.recordDegraded();
        metrics.recordTokens(128);
        metrics.recordHttpError(429);
        // Micrometer 对 Counter 自动补 _total；契约名应为 hrent_ai_*_total
        assertTrue(registry.getMeters().stream().anyMatch(m ->
                m.getId().getName().equals("hrent_ai_calls")));
        assertTrue(registry.getMeters().stream().anyMatch(m ->
                m.getId().getName().equals("hrent_ai_degraded")));
        assertTrue(registry.getMeters().stream().anyMatch(m ->
                m.getId().getName().equals("hrent_ai_tokens")
                        && "day".equals(m.getId().getTag("scope"))));
        assertTrue(registry.getMeters().stream().anyMatch(m ->
                m.getId().getName().equals("hrent_ai_http_errors")
                        && "429".equals(m.getId().getTag("status"))));
    }
}
