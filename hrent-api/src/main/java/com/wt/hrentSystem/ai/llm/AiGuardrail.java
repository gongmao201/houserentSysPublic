package com.wt.hrentSystem.ai.llm;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * [CMP-03] AI 输出护栏：本地敏感词 DFA → 命中替换模板文案 + degraded 标记 + 审计日志。
 *
 * 约束：不引入外部云依赖；词库可配置扩展（预留 {@link #registerWords}）。
 * 命中策略：任一文本字段命中即整段替换为 {@link #TEMPLATE_TEXT}，并在响应上标 degraded=true。
 */
@Component
public class AiGuardrail {

    private static final Logger log = LoggerFactory.getLogger(AiGuardrail.class);

    /** 命中后的统一替换文案（合规兜底，不泄露原文） */
    public static final String TEMPLATE_TEXT =
            "该内容暂不可展示，请以房源页面信息为准，或联系平台客服。";

    /** 内置敏感词（演示级词库，生产可外挂扩充；预留 registerWords） */
    private static final String[] DEFAULT_WORDS = {
            // 政治敏感（示例占位，保持最小集）
            "颠覆国家", "分裂国家",
            // 违法违规
            "代开发票", "办假证", "枪支买卖", "毒品交易",
            // 色情低俗
            "色情服务", "上门特殊服务",
            // 暴力恐吓
            "杀人灭口", "爆炸物制作",
            // 平台红线：绕过监管的线下交易/诈骗话术
            "私下转账不走平台", "绕过监管", "刷单返利",
    };

    /** DFA 节点 */
    private static final class Node {
        final Map<Character, Node> children = new HashMap<>();
        boolean end;
    }

    private final Node root = new Node();
    private final AiMetrics metrics;

    public AiGuardrail(AiMetrics metrics) {
        this.metrics = metrics;
        registerWords(DEFAULT_WORDS);
    }

    /** 预留接口：运行时补充敏感词 */
    public final synchronized void registerWords(String... words) {
        for (String w : words) {
            if (w == null || w.isEmpty()) {
                continue;
            }
            Node cur = root;
            for (int i = 0; i < w.length(); i++) {
                cur = cur.children.computeIfAbsent(w.charAt(i), k -> new Node());
            }
            cur.end = true;
        }
    }

    /** 扫描结果 */
    public static final class Result {
        private final String text;
        private final boolean hit;
        private final List<String> matched;

        Result(String text, boolean hit, List<String> matched) {
            this.text = text;
            this.hit = hit;
            this.matched = matched;
        }

        public String getText() {
            return text;
        }

        public boolean isHit() {
            return hit;
        }

        public List<String> getMatched() {
            return matched;
        }
    }

    /** 判定文本是否命中敏感词 */
    public boolean isHit(String text) {
        return text != null && !text.isEmpty() && !scan(text).isEmpty();
    }

    /**
     * 过滤一段文本：命中则返回 {@link #TEMPLATE_TEXT}，否则原样返回。
     * 命中时写审计日志并累计 degraded 指标。
     */
    public String sanitize(String text, String scene) {
        if (text == null || text.isEmpty()) {
            return text;
        }
        List<String> matched = scan(text);
        if (matched.isEmpty()) {
            return text;
        }
        if (metrics != null) {
            metrics.recordDegraded();
        }
        log.warn("[AiGuardrail] 敏感词命中 scene={} matched={} 长度={}，已替换为模板文案",
                scene, matched, text.length());
        return TEMPLATE_TEXT;
    }

    /**
     * 批量过滤 map 中指定键的字符串值；任一命中则返回 true（调用方置 degraded=true）。
     */
    public boolean sanitizeMap(Map<String, Object> data, String scene, String... keys) {
        if (data == null || keys == null || keys.length == 0) {
            return false;
        }
        boolean hit = false;
        for (String key : keys) {
            Object val = data.get(key);
            if (val instanceof String) {
                String raw = (String) val;
                String safe = sanitize(raw, scene + ":" + key);
                if (safe != raw) {
                    data.put(key, safe);
                    hit = true;
                }
            } else if (val instanceof List) {
                List<?> list = (List<?>) val;
                List<Object> replaced = new ArrayList<>(list.size());
                for (Object item : list) {
                    if (item instanceof String) {
                        String raw = (String) item;
                        String safe = sanitize(raw, scene + ":" + key);
                        replaced.add(safe);
                        if (safe != raw) {
                            hit = true;
                        }
                    } else {
                        replaced.add(item);
                    }
                }
                data.put(key, replaced);
            }
        }
        return hit;
    }

    /** DFA 扫描，返回命中的词（未命中返回空列表） */
    private List<String> scan(String text) {
        if (text == null || text.isEmpty()) {
            return Collections.emptyList();
        }
        List<String> matched = new ArrayList<>(2);
        for (int i = 0; i < text.length(); i++) {
            Node cur = root;
            for (int j = i; j < text.length(); j++) {
                cur = cur.children.get(text.charAt(j));
                if (cur == null) {
                    break;
                }
                if (cur.end) {
                    matched.add(text.substring(i, j + 1));
                }
            }
        }
        return matched;
    }
}
