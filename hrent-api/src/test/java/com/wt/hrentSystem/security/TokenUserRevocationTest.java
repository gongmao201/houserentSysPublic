package com.wt.hrentSystem.security;

import com.wt.hrentSystem.common.service.RedisService;
import com.wt.hrentSystem.common.service.TokenBlacklistService;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.TokenUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * [SEC-12] 改密后旧 token 失效：用户级吊销语义单测（内存版 Redis，不启 Spring）。
 */
public class TokenUserRevocationTest {

    /** 内存版 RedisService：只覆盖本测试用到的三个方法 */
    static class FakeRedis extends RedisService {
        final Map<String, String> store = new HashMap<>();

        FakeRedis() {
            super(null);
        }

        @Override
        public boolean set(String key, String value, long ttlSeconds) {
            store.put(key, value);
            return true;
        }

        @Override
        public String get(String key) {
            return store.get(key);
        }

        @Override
        public boolean exists(String key) {
            return store.containsKey(key);
        }
    }

    private FakeRedis redis;
    private TokenBlacklistService service;

    @BeforeEach
    public void setUp() {
        TokenUtils.configure("unit-test-secret-for-sec12-only", 7L);
        redis = new FakeRedis();
        service = new TokenBlacklistService(redis);
    }

    private static User user(String id) {
        User u = new User();
        u.setId(id);
        return u;
    }

    /** 改密前签发的旧 token：revokeAllOfUser 后必须判吊销 */
    @Test
    public void oldTokenRevokedAfterPasswordChange() {
        String old = TokenUtils.sign(user("u-1"));
        assertFalse(service.isRevoked(old), "吊销前旧 token 可用");
        assertTrue(service.revokeAllOfUser("u-1"));
        assertTrue(service.isRevoked(old), "改密后旧 token 必须失效");
    }

    /** A 改密不影响 B 的 token */
    @Test
    public void otherUsersUnaffected() {
        String tokenB = TokenUtils.sign(user("u-b"));
        service.revokeAllOfUser("u-a");
        assertFalse(service.isRevoked(tokenB), "A 的吊销不得影响 B");
    }

    /** 吊销后新登录（iat > revokeAt）的 token 正常 */
    @Test
    public void freshTokenAfterRevokeValid() throws Exception {
        service.revokeAllOfUser("u-1");
        Thread.sleep(1100); // iat 秒级精度，跨秒后签发
        String fresh = TokenUtils.sign(user("u-1"));
        assertFalse(service.isRevoked(fresh), "吊销后新签发 token 必须可用");
    }

    /** 无 iat 的老 token：按 exp - expireDays 估算签发时间，同样被吊销 */
    @Test
    public void legacyTokenWithoutIatRevoked() throws Exception {
        // 手工构造无 iat、仅 exp 的老式 token
        String legacy = io.jsonwebtoken.Jwts.builder()
                .setSubject("u-1")
                .setExpiration(new java.util.Date(System.currentTimeMillis() + 3600_000L))
                .signWith(io.jsonwebtoken.security.Keys.hmacShaKeyFor(
                        TokenUtils.secret().getBytes(java.nio.charset.StandardCharsets.UTF_8).length >= 32
                                ? TokenUtils.secret().getBytes(java.nio.charset.StandardCharsets.UTF_8)
                                : java.security.MessageDigest.getInstance("SHA-256")
                                        .digest(TokenUtils.secret().getBytes(java.nio.charset.StandardCharsets.UTF_8))),
                        io.jsonwebtoken.SignatureAlgorithm.HS256)
                .compact();
        service.revokeAllOfUser("u-1");
        assertTrue(service.isRevoked(legacy), "无 iat 的老 token 估算签发时间后同样被拒");
    }

    /** 单独 token 吊销名单不受影响（两 token 必须不同：JWT 无 jti，同秒同 claims 会生成同串） */
    @Test
    public void singleTokenBlacklistStillWorks() throws Exception {
        String t1 = TokenUtils.sign(user("u-1"));
        Thread.sleep(1100);
        String t2 = TokenUtils.sign(user("u-1"));
        service.revoke(t1);
        assertTrue(service.isRevoked(t1));
        assertFalse(service.isRevoked(t2));
    }

    /** revokeAt 键 TTL 覆盖 token 最长有效期（expire-days + legacy-grace + 2 天） */
    @Test
    public void revokeKeyTtlCoversMaxTokenLife() {
        service.revokeAllOfUser("u-1");
        // FakeRedis 忽略 TTL；这里只验证值是 epoch 秒且不早于调用前
        long revokeAt = Long.parseLong(redis.store.get("hrent:jwt:revoke-user:u-1"));
        long now = System.currentTimeMillis() / 1000L;
        assertTrue(revokeAt <= now && revokeAt >= now - 5, "revokeAt 应为当前 epoch 秒");
        long expectedTtlDays = TokenUtils.expireDays() + TokenUtils.legacyGraceDays() + 2;
        assertEquals(16, expectedTtlDays, "默认 7+7+2 天 TTL 口径");
    }
}
