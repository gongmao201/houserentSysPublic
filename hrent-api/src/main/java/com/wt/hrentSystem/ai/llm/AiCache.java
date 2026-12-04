package com.wt.hrentSystem.ai.llm;

import com.wt.hrentSystem.common.service.RedisService;
import org.springframework.stereotype.Component;

import javax.annotation.Resource;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * AI 结果缓存：同一 system + user prompt 在 TTL 内直接复用，避免重复计费。
 *
 * Redis 可用时跨实例共享；Redis 不可用时退化为进程内缓存（30s 熔断窗口外自动重试）。
 * key 只存 SHA-256，不把原始 prompt（可能含租客信息）写进 Redis key。
 */
@Component
public class AiCache {

    private static final String PREFIX = "hrent:ai:cache:";
    private static final int LOCAL_MAX = 500;

    @Resource
    private RedisService redisService;

    @Resource
    private AiProperties properties;

    private final Map<String, Entry> local = new ConcurrentHashMap<>();

    public String get(AiTask task, String systemPrompt, String userPrompt) {
        if (!properties.getCache().isEnabled()) {
            return null;
        }
        String key = key(task, systemPrompt, userPrompt);
        String remote = redisService.get(PREFIX + key);
        if (remote != null && !remote.trim().isEmpty()) {
            return remote;
        }
        Entry entry = local.get(key);
        if (entry == null) {
            return null;
        }
        if (entry.expireAt < System.currentTimeMillis()) {
            local.remove(key);
            return null;
        }
        return entry.value;
    }

    public void put(AiTask task, String systemPrompt, String userPrompt, String value) {
        if (!properties.getCache().isEnabled() || value == null || value.trim().isEmpty()) {
            return;
        }
        String key = key(task, systemPrompt, userPrompt);
        int ttl = Math.max(30, properties.getCache().getTtlSeconds());
        redisService.set(PREFIX + key, value, ttl);
        pruneLocal();
        local.put(key, new Entry(value, System.currentTimeMillis() + ttl * 1000L));
    }

    static String key(AiTask task, String systemPrompt, String userPrompt) {
        String raw = (task == null ? "generic" : task.getCode()) + "|"
                + (systemPrompt == null ? "" : systemPrompt) + "|"
                + (userPrompt == null ? "" : userPrompt);
        return sha256(raw);
    }

    private void pruneLocal() {
        if (local.size() < LOCAL_MAX) {
            return;
        }
        long now = System.currentTimeMillis();
        Iterator<Map.Entry<String, Entry>> it = local.entrySet().iterator();
        while (it.hasNext()) {
            if (it.next().getValue().expireAt < now) {
                it.remove();
            }
        }
        if (local.size() >= LOCAL_MAX) {
            local.clear();
        }
    }

    private static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("JVM 缺少 SHA-256 实现", e);
        }
    }

    private static class Entry {
        private final String value;
        private final long expireAt;

        private Entry(String value, long expireAt) {
            this.value = value;
            this.expireAt = expireAt;
        }
    }
}
