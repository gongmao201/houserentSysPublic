package com.wt.hrentSystem.security;

import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.service.RedisService;
import com.wt.hrentSystem.common.service.TokenBlacklistService;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.TokenUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.util.Date;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;

/**
 * [SEC-12] 改密后旧 token 失效：用户级吊销语义单测（内存版 Redis + mock DAO，不启 Spring）。
 * [SEC-13] 补验收锚点：Redis 整体停用后，吊销仍经 DB 兜底立即生效。
 */
public class TokenUserRevocationTest {

    /** 内存版 RedisService：只覆盖本测试用到的方法，down=true 模拟 Redis 故障（含熔断降级） */
    static class FakeRedis extends RedisService {
        final Map<String, String> store = new HashMap<>();
        boolean down = false;

        FakeRedis() {
            super(null);
        }

        @Override
        public boolean inService() {
            return !down;
        }

        @Override
        public boolean set(String key, String value, long ttlSeconds) {
            if (down) {
                return false;
            }
            store.put(key, value);
            return true;
        }

        @Override
        public boolean setIfAbsent(String key, String value, long ttlSeconds) {
            if (down || store.containsKey(key)) {
                return false;
            }
            store.put(key, value);
            return true;
        }

        @Override
        public String get(String key) {
            return down ? null : store.get(key);
        }

        @Override
        public boolean exists(String key) {
            return !down && store.containsKey(key);
        }
    }

    private FakeRedis redis;
    /** DB 兜底的内存替身：userId → token_revoked_at */
    private Map<String, Date> dbRevokedAt;
    private TokenBlacklistService service;

    @BeforeEach
    public void setUp() {
        TokenUtils.configure("unit-test-secret-for-sec12-only", 7L);
        redis = new FakeRedis();
        dbRevokedAt = new HashMap<>();
        UserDao dao = Mockito.mock(UserDao.class);
        Mockito.when(dao.revokeAllTokens(anyString(), any(Date.class)))
                .thenAnswer(inv -> {
                    dbRevokedAt.put(inv.getArgument(0), inv.getArgument(1));
                    return 1;
                });
        Mockito.when(dao.getTokenRevokedAt(anyString()))
                .thenAnswer(inv -> dbRevokedAt.get((String) inv.getArgument(0)));
        service = new TokenBlacklistService(redis, dao);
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

    /** [SEC-12] 验收锚点：Redis 停用后吊销仍写 DB，旧 token 立即失效、新 token 仍可用 */
    @Test
    public void revocationSurvivesRedisOutage() throws Exception {
        String old = TokenUtils.sign(user("u-1"));
        assertFalse(service.isRevoked(old), "吊销前旧 token 可用");
        redis.down = true;
        assertTrue(service.revokeAllOfUser("u-1"), "Redis 不可用时吊销仍应经 DB 落库成功");
        assertTrue(service.isRevoked(old), "Redis 停用后用户级吊销必须经 DB 兜底生效");
        Thread.sleep(1100);
        String fresh = TokenUtils.sign(user("u-1"));
        assertFalse(service.isRevoked(fresh), "吊销后新签发 token 不受影响");
    }

    /**
     * [A-S4] 验收锚点：Redis 故障期间的「登出」不得静默失效。
     * 单 token 名单没有 DB 事实源，改由进程内兜底名单接住：revoke 仍返回 false
     * （如实反馈 Redis 写入失败），但本进程内该 token 必须已判为吊销，且其它 token 不受影响。
     */
    @Test
    public void singleTokenRevokeSurvivesRedisOutage() throws Exception {
        String t1 = TokenUtils.sign(user("u-1"));
        Thread.sleep(1100);
        String t2 = TokenUtils.sign(user("u-1"));
        redis.down = true;
        assertFalse(service.revoke(t1), "Redis 停用时应如实返回写入失败");
        assertTrue(service.isRevoked(t1), "Redis 停用期间本进程的登出仍须生效（进程内兜底）");
        assertFalse(service.isRevoked(t2), "兜底只影响被登出的那一个 token");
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
        // [A-S5] 宽限期默认由 7 天压到 1 天，revokeAt 键 TTL 随之由 7+7+2=16 变为 7+1+2=10 天；
        // 口径仍是「覆盖 token 最长有效期再留 2 天余量」
        assertEquals(10, expectedTtlDays, "默认 7+1+2 天 TTL 口径");
    }
}
