package com.wt.hrentSystem.common.config;

import com.wt.hrentSystem.common.util.TokenUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * 把 Spring Environment 解析后的 JWT 配置注入 TokenUtils。
 *
 * 为什么需要这个类：TokenUtils 是静态工具，历史实现用 YmlUtil 读原始 YAML，
 * 读到的是 `${JWT_SECRET:}` 字面量而不是真实密钥 —— 既导致密钥不可控，也掩盖了未配置问题。
 *
 * 双验期：token.legacy-secret 用于给老库签发的 token 兜底验签；
 * token.legacy-grace-days 控制老 token 过期后的宽限天数（默认 7 天）。
 *
 * 启动校验（docs/46 P0-3 + A-S1）：
 *   - prod profile 或 token.require-secret=true 时，密钥为空、仍是占位符、或含未解析的 ${}
 *     直接启动失败，避免把演示密钥带上生产；
 *   - [A-S1] 占位符判定不再只看空值与 &lt;SET_VIA_ENV_JWT_SECRET&gt;：老 .env.example 给的
 *     `change-me-32` 能通过校验，而该值躺在公开仓库里，等于任何人都能离线伪造任意用户 token；
 *     现在弱口令黑名单 + 长度下限（<32 字节且非 dev profile）都会拒启；
 *   - 日志只输出「是否配置 / 长度是否足够」，绝不打印密钥本身。
 */
@Component
public class TokenSettings {

    private static final Logger log = LoggerFactory.getLogger(TokenSettings.class);

    /** 与 TokenUtils 内部开发兜底保持一致：出现即视为占位符 */
    private static final String PLACEHOLDER = TokenUtils.FALLBACK_SECRET;

    /** HS256 密钥长度下限（字节）。低于该值 brute-force/字典攻击成本可接受，直接拒启 */
    private static final int MIN_SECRET_BYTES = 32;

    /**
     * [A-S1] 弱密钥黑名单（小写子串匹配，不区分大小写）。
     * 命中即视为「没改示例值」，与空值同等处理。
     */
    private static final String[] WEAK_SECRET_PATTERNS = {
            "change-me", "change_me", "change me", "changeme",
            "set-me", "setme", "replace-me", "replace_me", "todo",
            "your-secret", "your_secret", "yoursecret", "my-secret", "my_secret",
            "secret123", "1234567890", "password", "placeholder", "example",
            "dummy", "aaaaaaa", "abcabc"
    };

    public TokenSettings(@Value("${token.secret:}") String secret,
                         @Value("${token.expire-days:7}") long expireDays,
                         @Value("${token.legacy-secret:}") String legacySecret,
                         @Value("${token.legacy-grace-days:7}") long legacyGraceDays,
                         @Value("${token.require-secret:true}") boolean requireSecret,
                         @Value("${spring.profiles.active:}") String activeProfiles) {

        boolean prod = containsKeyword(activeProfiles, "prod");
        boolean dev = containsKeyword(activeProfiles, "dev", "local", "test");
        // 空值 / 内置兜底 / 未解析的 ${...} —— 沿用原有判定口径
        boolean invalid = isBlank(secret) || PLACEHOLDER.equals(secret.trim())
                || (secret != null && secret.contains("${"));
        // [A-S1] 新增：示例值与常见弱口令
        boolean weak = !isBlank(secret) && isWeakSecret(secret);
        boolean tooShort = !isBlank(secret) && !weak
                && secret.trim().getBytes(StandardCharsets.UTF_8).length < MIN_SECRET_BYTES;
        boolean strict = requireSecret || prod;

        if (invalid && strict) {
            throw new IllegalStateException(
                    "token.secret 未配置或仍为占位符：生产环境必须在 .env 设置 TOKEN_SECRET（≥32 字节随机值）。"
                            + "本地开发可显式设置 TOKEN_REQUIRE_SECRET=false 跳过该校验。");
        }
        if (weak && strict) {
            throw new IllegalStateException(
                    "token.secret 命中弱密钥黑名单（形如 change-me / your-secret / example 的示例值）。"
                            + "该值在公开仓库可见，任何人都能离线伪造任意用户的 token，禁止用于运行环境。"
                            + "生成方式：openssl rand -base64 32（本地开发可设 TOKEN_REQUIRE_SECRET=false 跳过）。");
        }
        if (tooShort && strict && !dev) {
            throw new IllegalStateException(
                    "token.secret 长度不足 " + MIN_SECRET_BYTES + " 字节，HS256 密钥过短可被暴力枚举。"
                            + "请改为 openssl rand -base64 32 的输出（当前长度 "
                            + secret.trim().length() + " 字符）。dev/local/test profile 允许短值。");
        }

        TokenUtils.configure(secret, expireDays, legacySecret, legacyGraceDays);
        if (invalid) {
            log.warn("token.secret 未配置，JWT 使用内置开发密钥；生产环境请在 .env 设置 TOKEN_SECRET（≥32 字节）");
        } else if (tooShort || weak) {
            log.warn("token.secret 为弱密钥（dev profile 放行），长度 {} 字符；上生产前请换成 32 字节以上随机值",
                    secret.trim().length());
        } else if (secret.trim().length() < MIN_SECRET_BYTES) {
            log.warn("token.secret 长度不足 {} 字节，已用 SHA-256 派生为 HS256 密钥；建议改为 32 字节以上随机值",
                    MIN_SECRET_BYTES);
        }
        log.info("JWT 配置已加载：expireDays={}，老 token 宽限 {} 天，legacySecret={}，requireSecret={}",
                TokenUtils.expireDays(), TokenUtils.legacyGraceDays(),
                isBlank(legacySecret) ? "未配置（回退主密钥）" : "已配置", (requireSecret || prod));
    }

    /** 命中弱密钥黑名单（不区分大小写） */
    private boolean isWeakSecret(String value) {
        String lower = value.trim().toLowerCase(Locale.ROOT);
        for (String pattern : WEAK_SECRET_PATTERNS) {
            if (lower.contains(pattern)) {
                return true;
            }
        }
        return false;
    }

    /** active profile 列表里是否含指定关键字（如 prod / dev / local / test） */
    private boolean containsKeyword(String activeProfiles, String... keys) {
        if (activeProfiles == null || activeProfiles.trim().isEmpty()) {
            return false;
        }
        String lower = activeProfiles.toLowerCase(Locale.ROOT);
        for (String key : keys) {
            if (lower.contains(key)) {
                return true;
            }
        }
        return false;
    }

    private boolean isBlank(String value) {
        return value == null || value.trim().isEmpty();
    }
}
