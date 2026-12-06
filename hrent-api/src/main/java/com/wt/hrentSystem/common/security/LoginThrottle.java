package com.wt.hrentSystem.common.security;

import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * [P1-08] 登录限速（无外部依赖，进程内计数）。
 *
 * 规则：
 *   - 同一 IP：60 秒内失败 5 次即拒绝（防撞库/扫号）；
 *   - 同一账号：连续失败 10 次锁定 15 分钟（防定向爆破）。
 *
 * 说明：单机内存计数，多实例部署时各自计数（可接受；若要跨实例需换 Redis，
 * 但 Redis 在本项目是「可降级增强」，不能让登录依赖它）。
 */
@Component
public class LoginThrottle {

    private static final int IP_LIMIT = 5;
    private static final long IP_WINDOW_MS = 60_000L;
    private static final int ACCOUNT_LIMIT = 10;
    private static final long ACCOUNT_LOCK_MS = 15 * 60_000L;
    /** [P2] 进程内计数上限：超过后做一次过期清理，仍超限则整体重置（限流可容忍丢计数） */
    private static final int MAX_ENTRIES = 20_000;

    private final Map<String, AtomicInteger> ipHits = new ConcurrentHashMap<>();
    private final Map<String, Long> ipWindowStart = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> accountFails = new ConcurrentHashMap<>();
    private final Map<String, Long> accountLockUntil = new ConcurrentHashMap<>();

    private volatile long lastSweepAt = 0L;

    /**
     * 定期清理过期桶，避免伪造 IP/账号把 ConcurrentHashMap 撑大（原实现只增不减）。
     * 每分钟最多扫一次，正常请求路径开销可忽略。
     */
    private void sweep(long now) {
        if (now - lastSweepAt < IP_WINDOW_MS) {
            return;
        }
        lastSweepAt = now;
        ipWindowStart.entrySet().removeIf(e -> now - e.getValue() >= IP_WINDOW_MS);
        ipHits.keySet().removeIf(k -> !ipWindowStart.containsKey(k));
        accountLockUntil.entrySet().removeIf(e -> e.getValue() <= now);
        int total = ipHits.size() + ipWindowStart.size() + accountFails.size() + accountLockUntil.size();
        if (total > MAX_ENTRIES) {
            ipHits.clear();
            ipWindowStart.clear();
            accountFails.clear();
            accountLockUntil.clear();
        }
    }

    /**
     * 登录前置检查。
     *
     * @return null 表示允许，否则返回给前端的拒绝原因
     */
    public String check(String ip, String loginName) {
        long now = System.currentTimeMillis();
        sweep(now);
        String account = normalize(loginName);

        Long lockUntil = accountLockUntil.get(account);
        if (lockUntil != null && lockUntil > now) {
            long minutes = Math.max(1, (lockUntil - now) / 60_000L + 1);
            return "该账号密码错误次数过多，请 " + minutes + " 分钟后再试";
        }

        if (ip != null) {
            Long start = ipWindowStart.get(ip);
            if (start != null && now - start < IP_WINDOW_MS) {
                AtomicInteger hits = ipHits.get(ip);
                if (hits != null && hits.get() >= IP_LIMIT) {
                    return "当前网络登录过于频繁，请 1 分钟后再试";
                }
            }
        }
        return null;
    }

    /** 记录一次失败 */
    public void onFailure(String ip, String loginName) {
        long now = System.currentTimeMillis();
        sweep(now);
        if (ip != null) {
            Long start = ipWindowStart.get(ip);
            if (start == null || now - start >= IP_WINDOW_MS) {
                ipWindowStart.put(ip, now);
                ipHits.put(ip, new AtomicInteger(0));
            }
            ipHits.computeIfAbsent(ip, k -> new AtomicInteger(0)).incrementAndGet();
        }
        String account = normalize(loginName);
        int fails = accountFails.computeIfAbsent(account, k -> new AtomicInteger(0)).incrementAndGet();
        if (fails >= ACCOUNT_LIMIT) {
            accountLockUntil.put(account, now + ACCOUNT_LOCK_MS);
            accountFails.remove(account);
        }
    }

    /** 登录成功：清除该账号的失败计数（IP 计数保留，防止换账号绕过） */
    public void onSuccess(String loginName) {
        accountFails.remove(normalize(loginName));
        accountLockUntil.remove(normalize(loginName));
    }

    private String normalize(String loginName) {
        return loginName == null ? "" : loginName.trim().toLowerCase();
    }
}
