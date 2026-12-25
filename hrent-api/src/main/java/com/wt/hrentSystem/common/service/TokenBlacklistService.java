package com.wt.hrentSystem.common.service;

import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.util.TokenUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Date;

/**
 * JWT 吊销名单。
 *
 * [SEC-12] 分层口径：sys_user.token_revoked_at（DB）是用户级吊销的事实源，
 * Redis 只做缓存——Redis 故障或键被清空时，判定回落到 DB，吊销不会静默失效。
 * 单 token 黑名单（登出）键为 token 的 SHA-256 摘要，不落库原始令牌；
 * TTL 取令牌剩余有效期，过期后键自动消失，不需要额外清理任务。
 * [A-S4] 单 token 名单另有一层进程内兜底（{@link #localRevoked}）：
 * Redis 写不进去时本进程的登出仍然生效，代价是重启/多实例不共享，故只作兜底不作事实源。
 */
@Service
public class TokenBlacklistService {

    private static final Logger log = LoggerFactory.getLogger(TokenBlacklistService.class);

    /** 键前缀：hrent:jwt:blacklist:<sha256> */
    private static final String KEY_PREFIX = "hrent:jwt:blacklist:";

    /** [SEC-12] 键前缀：hrent:jwt:revoke-user:<userId> → revokeAt（epoch 秒），"0"=确认未吊销的负缓存 */
    private static final String USER_KEY_PREFIX = "hrent:jwt:revoke-user:";

    /** 负缓存 TTL：仅压制「从未吊销用户」的重复 DB 查询；SETNX 写入，不会覆盖真实吊销值 */
    private static final long NEGATIVE_CACHE_SECONDS = 60L;

    private final RedisService redisService;
    private final UserDao userDao;

    public TokenBlacklistService(RedisService redisService, UserDao userDao) {
        this.redisService = redisService;
        this.userDao = userDao;
    }

    /**
     * [A-S4] 单 token 名单的进程内兜底：key=token 摘要，value=到期 epoch 秒。
     *
     * 原实现里登出只写 Redis——Redis 挂掉时 isRevoked() 读不到任何记录，
     * 已登出的 token 会一直可用到自然过期（UserUtils 那句「降级放行」说的就是这里，
     * 用户级吊销在 [SEC-12] 已回落 DB，唯独单 token 名单没有第二事实源）。
     * 这里在写 Redis 之前先记一笔本地名单，保证「同进程内的登出」在 Redis 故障期仍然生效。
     * 已知边界：进程重启、或多实例部署时本地名单不共享——所以只作兜底，不作事实源，
     * Redis 恢复后仍以 Redis + DB 为准。
     */
    private final java.util.concurrent.ConcurrentHashMap<String, Long> localRevoked =
            new java.util.concurrent.ConcurrentHashMap<>();

    /** 本地兜底名单上限：超过先清过期项，仍超限则整体丢弃（宁可漏兜底，也不能无界涨内存） */
    private static final int LOCAL_REVOKED_MAX = 20000;

    /** Redis 故障告警节流，避免每次鉴权都打一行日志 */
    private final java.util.concurrent.atomic.AtomicLong lastOutageLog =
            new java.util.concurrent.atomic.AtomicLong(0L);

    private static final long OUTAGE_LOG_INTERVAL_MS = 60_000L;

    /**
     * 吊销 token。
     *
     * @return true 表示已写入 Redis；false 表示 Redis 不可用（此时仅进程内兜底生效，调用方需如实反馈）
     */
    public boolean revoke(String token) {
        if (token == null || token.trim().isEmpty()) {
            return false;
        }
        long ttl = TokenUtils.remainingSeconds(token);
        if (ttl <= 0) {
            ttl = 60L;
        }
        //先记本地，再写 Redis：Redis 不可用时至少本进程的登出不会静默失效
        rememberLocal(key(token), ttl);
        boolean ok = redisService.set(key(token), "1", ttl);
        if (!ok) {
            log.warn("[A-S4] Redis 不可用，登出仅进程内兜底生效（重启/多实例不共享），请尽快恢复 Redis");
        }
        return ok;
    }

    private void rememberLocal(String key, long ttlSeconds) {
        long now = System.currentTimeMillis() / 1000L;
        if (localRevoked.size() >= LOCAL_REVOKED_MAX) {
            localRevoked.values().removeIf(expire -> expire <= now);
            if (localRevoked.size() >= LOCAL_REVOKED_MAX) {
                localRevoked.clear();
                log.warn("[A-S4] 登出兜底名单超出上限 {}，已整体清空", LOCAL_REVOKED_MAX);
            }
        }
        localRevoked.put(key, now + ttlSeconds);
    }

    private boolean revokedLocally(String key) {
        Long expire = localRevoked.get(key);
        if (expire == null) {
            return false;
        }
        if (expire <= System.currentTimeMillis() / 1000L) {
            localRevoked.remove(key, expire);
            return false;
        }
        return true;
    }

    /** Redis 不可用时打一条节流告警，避免鉴权链路上刷日志 */
    private void warnRedisOutageOnce() {
        long now = System.currentTimeMillis();
        long last = lastOutageLog.get();
        if (now - last >= OUTAGE_LOG_INTERVAL_MS && lastOutageLog.compareAndSet(last, now)) {
            log.warn("[A-S4] Redis 不可用，单 token 登出名单只能走进程内兜底（用户级吊销仍按 [SEC-12] 回落 DB）");
        }
    }

    /**
     * [SEC-12] 吊销该用户全部令牌（改密成功后调用，当前 token 一并失效）。
     *
     * 先写 DB（sys_user.token_revoked_at，事实源），再刷 Redis 缓存；
     * Redis 写失败只降级为「下次判定多查一次库」，不影响吊销本身生效。
     *
     * @return true 表示 DB 落库成功；false 表示吊销未生效（调用方需如实反馈，不得静默吞掉）
     */
    public boolean revokeAllOfUser(String userId) {
        if (userId == null || userId.trim().isEmpty()) {
            return false;
        }
        String uid = userId.trim();
        Date now = new Date();
        boolean dbOk;
        try {
            dbOk = userDao.revokeAllTokens(uid, now) > 0;
        } catch (Exception e) {
            log.error("[SEC-12] 令牌吊销落库失败 userId={}", uid, e);
            dbOk = false;
        }
        if (!dbOk) {
            return false;
        }
        long ttlSeconds = (TokenUtils.expireDays() + TokenUtils.legacyGraceDays() + 2L) * 24L * 60L * 60L;
        boolean cached = redisService.set(USER_KEY_PREFIX + uid,
                String.valueOf(now.getTime() / 1000L), ttlSeconds);
        if (!cached) {
            log.warn("[SEC-12] 吊销缓存刷新失败（Redis 不可用），后续判定将逐次回落 DB userId={}", uid);
        }
        return true;
    }

    /**
     * [SEC-12] 用户级吊销判定：token 签发时间 <= 该用户 revokeAt 即拒绝。
     * 读取顺序：Redis 缓存 → 未命中/降级时查 DB（事实源）并回填缓存。
     * 老 token 无 iat 时由 TokenUtils.issuedAtSeconds 按 exp - expire-days 估算；
     * 无法判定签发时间时安全方向拒绝（要求重登）。
     */
    public boolean isRevokedOfUser(String token) {
        try {
            String userId = TokenUtils.getUserId(token);
            if (userId == null || userId.isEmpty()) {
                return false;
            }
            Long revokeAt = resolveRevokeAtSeconds(userId);
            if (revokeAt == null) {
                return false;
            }
            long issuedAt = TokenUtils.issuedAtSeconds(token);
            if (issuedAt < 0) {
                return true;
            }
            return issuedAt <= revokeAt;
        } catch (Exception e) {
            // 比对异常按未吊销处理（与 Redis 降级口径一致），但不得掩盖吊销判定链路本身的故障
            log.warn("[SEC-12] 用户级吊销判定异常，按未吊销处理", e);
            return false;
        }
    }

    /**
     * 取该用户的吊销时刻（epoch 秒）；null 表示「无吊销记录」。
     * 缓存命中直接返回；未命中查 DB：有值回填长 TTL，无值用 SETNX 写 60 秒负缓存
     * （SETNX 不会覆盖并发写入的真实吊销值，把竞态窗口压到接近零）。
     */
    private Long resolveRevokeAtSeconds(String userId) {
        boolean cacheUsable = redisService.inService();
        if (cacheUsable) {
            String raw = redisService.get(USER_KEY_PREFIX + userId);
            if (raw != null && !raw.trim().isEmpty()) {
                return Long.parseLong(raw.trim());
            }
        }
        Date revokedAt;
        try {
            revokedAt = userDao.getTokenRevokedAt(userId);
        } catch (Exception e) {
            log.error("[SEC-12] 吊销兜底查库失败（Redis 与 DB 同时不可用），按未吊销处理 userId={}", userId, e);
            return null;
        }
        if (revokedAt != null) {
            long epoch = revokedAt.getTime() / 1000L;
            if (cacheUsable) {
                long ttlSeconds = (TokenUtils.expireDays() + TokenUtils.legacyGraceDays() + 2L) * 24L * 60L * 60L;
                redisService.set(USER_KEY_PREFIX + userId, String.valueOf(epoch), ttlSeconds);
            }
            return epoch;
        }
        if (cacheUsable) {
            redisService.setIfAbsent(USER_KEY_PREFIX + userId, "0", NEGATIVE_CACHE_SECONDS);
        }
        return null;
    }

    public boolean isRevoked(String token) {
        if (token == null || token.trim().isEmpty()) {
            return false;
        }
        String key = key(token);
        //[A-S4] 先查进程内兜底名单：Redis 故障期间本进程的登出仍然生效
        if (revokedLocally(key)) {
            return true;
        }
        if (!redisService.inService()) {
            warnRedisOutageOnce();
        }
        return redisService.exists(key) || isRevokedOfUser(token);
    }

    public static String key(String token) {
        return KEY_PREFIX + sha256Hex(token.trim());
    }

    private static String sha256Hex(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("JVM 缺少 SHA-256 实现", e);
        }
    }
}
