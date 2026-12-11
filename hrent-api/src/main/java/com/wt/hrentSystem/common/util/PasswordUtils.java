package com.wt.hrentSystem.common.util;

import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

/**
 * 密码双哈希工具。
 *
 * <p>存量数据是 MD5（无盐），不能直接覆盖，否则全员登录失败。
 * 策略：md5 兼容读 → 校验通过后用 BCrypt 重写并置 pwd_algo=bcrypt（静默升级）。</p>
 */
public final class PasswordUtils {

    public static final String ALGO_MD5 = "md5";
    public static final String ALGO_BCRYPT = "bcrypt";

    private static final BCryptPasswordEncoder ENCODER = new BCryptPasswordEncoder();

    /** 供 {@link #equalize()} 空跑用的固定 BCrypt 串，类加载时生成一次，保证格式合法。 */
    private static final String TIMING_HASH = ENCODER.encode("hrent-timing-equalizer");

    private PasswordUtils() {
    }

    /**
     * [SEC-ENUM] 抹平「账号不存在」分支的响应时间。
     *
     * <p>登录时若账号不存在会直接返回，跳过 BCrypt 计算（约 50~100ms），
     * 攻击者即使拿到同样的文案，也能靠响应时间差批量枚举账号。
     * 在不存在的分支上空跑一次等价的 BCrypt 校验，使两条路径耗时同阶。</p>
     */
    public static void equalize() {
        try {
            ENCODER.matches("hrent-timing-equalizer-probe", TIMING_HASH);
        } catch (RuntimeException ignored) {
            // 侧信道补偿本身不应影响登录主流程
        }
    }

    /** 用 BCrypt 加密明文（每次结果不同，含随机盐）。 */
    public static String encodeBcrypt(String raw) {
        return ENCODER.encode(raw);
    }

    /** BCrypt 校验；入参为空或格式非法时返回 false，不抛异常。 */
    public static boolean matchesBcrypt(String raw, String stored) {
        if (raw == null || stored == null || stored.isEmpty()) {
            return false;
        }
        try {
            return ENCODER.matches(raw, stored);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    /** 判断存量值是否已经是 BCrypt 串（$2a$/$2b$/$2y$）。 */
    public static boolean looksLikeBcrypt(String stored) {
        return stored != null && stored.length() >= 4
                && stored.charAt(0) == '$' && stored.charAt(1) == '2'
                && (stored.charAt(2) == 'a' || stored.charAt(2) == 'b' || stored.charAt(2) == 'y');
    }
}
