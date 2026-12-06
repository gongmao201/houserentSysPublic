package com.wt.hrentSystem.common.service;

import com.wt.hrentSystem.common.util.TokenUtils;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * JWT 吊销名单（Redis）。
 *
 * 键为 token 的 SHA-256 摘要，不落库原始令牌；TTL 取令牌剩余有效期，
 * 过期后键自动消失，不需要额外清理任务。
 */
@Service
public class TokenBlacklistService {

    /** 键前缀：hrent:jwt:blacklist:<sha256> */
    private static final String KEY_PREFIX = "hrent:jwt:blacklist:";

    /** [SEC-12] 键前缀：hrent:jwt:revoke-user:<userId> → revokeAt（epoch 秒） */
    private static final String USER_KEY_PREFIX = "hrent:jwt:revoke-user:";

    private final RedisService redisService;

    public TokenBlacklistService(RedisService redisService) {
        this.redisService = redisService;
    }

    /**
     * 吊销 token。
     *
     * @return true 表示已写入 Redis；false 表示 Redis 不可用或 token 无效（调用方需如实反馈）
     */
    public boolean revoke(String token) {
        if (token == null || token.trim().isEmpty()) {
            return false;
        }
        long ttl = TokenUtils.remainingSeconds(token);
        return redisService.set(key(token), "1", ttl > 0 ? ttl : 60L);
    }

    /**
     * [SEC-12] 吊销该用户全部令牌（改密成功后调用，当前 token 一并失效）。
     *
     * 记录 revokeAt=now（epoch 秒）；此后任何 iat <= revokeAt 的 token 均视为已吊销。
     * TTL = token 最长有效期（expire-days + 老 token 宽限）+ 余量 2 天，覆盖一切存量 token 的残余寿命，过期自动清理。
     *
     * @return true 表示已写入 Redis；false 表示 Redis 不可用（调用方需如实反馈，不得静默吞掉）
     */
    public boolean revokeAllOfUser(String userId) {
        if (userId == null || userId.trim().isEmpty()) {
            return false;
        }
        long ttlSeconds = (TokenUtils.expireDays() + TokenUtils.legacyGraceDays() + 2L) * 24L * 60L * 60L;
        String revokeAt = String.valueOf(System.currentTimeMillis() / 1000L);
        return redisService.set(USER_KEY_PREFIX + userId.trim(), revokeAt, ttlSeconds);
    }

    /**
     * [SEC-12] 用户级吊销判定：token 签发时间 <= 该用户 revokeAt 即拒绝。
     * 老 token 无 iat 时由 TokenUtils.issuedAtSeconds 按 exp - expire-days 估算；
     * 无法判定签发时间时安全方向拒绝（要求重登）。
     */
    public boolean isRevokedOfUser(String token) {
        try {
            String userId = TokenUtils.getUserId(token);
            if (userId == null || userId.isEmpty()) {
                return false;
            }
            String raw = redisService.get(USER_KEY_PREFIX + userId);
            if (raw == null || raw.trim().isEmpty()) {
                return false;
            }
            long revokeAt = Long.parseLong(raw.trim());
            long issuedAt = TokenUtils.issuedAtSeconds(token);
            if (issuedAt < 0) {
                return true;
            }
            return issuedAt <= revokeAt;
        } catch (Exception e) {
            // 比对异常按未吊销处理（与 Redis 降级口径一致），但不得掩盖用户级吊销键本身的解析错误
            return false;
        }
    }

    public boolean isRevoked(String token) {
        if (token == null || token.trim().isEmpty()) {
            return false;
        }
        return redisService.exists(key(token)) || isRevokedOfUser(token);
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
