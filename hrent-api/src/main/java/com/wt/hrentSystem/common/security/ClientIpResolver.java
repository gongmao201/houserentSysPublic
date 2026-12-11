package com.wt.hrentSystem.common.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.servlet.http.HttpServletRequest;
import java.net.InetAddress;

/**
 * [SEC-08] 真实客户端 IP 解析（登录限流 / 审计日志统一口径）。
 *
 * 规则：
 *   1. 仅当直连来源（remoteAddr）命中 hrent.trusted-proxies（逗号分隔 CIDR，默认空）时，
 *      才解析 X-Forwarded-For 第一段；直连或来源不可信一律取 request.getRemoteAddr()；
 *   2. XFF 第一段必须是合法 IP 字面量（IPv4/IPv6），非法回退 remoteAddr；
 *   3. 不读取 X-Real-IP 等未约定头——伪造它们没有任何效果。
 *
 * 两处调用方（UserController 登录限流、LegacyAuthInterceptor 审计）必须复用本类，
 * 避免限流桶与审计日志口径不一致。
 */
@Component
public class ClientIpResolver {

    private final String trustedProxies;

    public ClientIpResolver(@Value("${hrent.trusted-proxies:}") String trustedProxies) {
        this.trustedProxies = trustedProxies;
    }

    /** Web 入口统一走这里 */
    public String resolve(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        return resolve(request.getRemoteAddr(), request.getHeader("X-Forwarded-For"));
    }

    /** 可单测的纯逻辑入口 */
    public String resolve(String remoteAddr, String xffHeader) {
        return resolveCore(remoteAddr, xffHeader, trustedProxies);
    }

    /** [SEC-13] 直连来源是否可信代理：HSTS 判定 X-Forwarded-Proto 前先过这道闸 */
    public boolean isTrustedProxy(String remoteAddr) {
        return remoteAddr != null && inTrustedProxies(remoteAddr.trim(), trustedProxies);
    }

    /** 静态核心：remoteAddr 不可信时 XFF 一律忽略 */
    static String resolveCore(String remoteAddr, String xffHeader, String trustedProxiesCsv) {
        if (remoteAddr == null || remoteAddr.trim().isEmpty()) {
            return remoteAddr;
        }
        String remote = remoteAddr.trim();
        if (!inTrustedProxies(remote, trustedProxiesCsv)) {
            // 直连或来源不在可信代理列表：伪造 X-Forwarded-For 不生效
            return remote;
        }
        if (xffHeader == null || xffHeader.trim().isEmpty()) {
            return remote;
        }
        String first = xffHeader.split(",")[0].trim();
        // 非法 IP 字面量（如 999.1.1.1、abc、带端口/空白注入）回退 remoteAddr
        return isIpLiteral(first) ? first : remote;
    }

    /** remoteAddr 是否命中可信代理列表（逗号分隔 CIDR，如 10.0.0.0/8,127.0.0.1,::1） */
    private static boolean inTrustedProxies(String remoteAddr, String csv) {
        if (csv == null || csv.trim().isEmpty()) {
            return false;
        }
        byte[] remote = parseIpLiteral(remoteAddr);
        if (remote == null) {
            return false;
        }
        for (String entry : csv.split(",")) {
            String cidr = entry.trim();
            if (cidr.isEmpty()) {
                continue;
            }
            int slash = cidr.indexOf('/');
            String base = slash >= 0 ? cidr.substring(0, slash) : cidr;
            int prefix = slash >= 0 ? parsePrefix(cidr.substring(slash + 1), remote.length * 8)
                    : remote.length * 8;
            if (prefix < 0) {
                continue;
            }
            byte[] net = parseIpLiteral(base);
            if (net == null || net.length != remote.length) {
                continue;
            }
            if (prefixMatch(net, remote, prefix)) {
                return true;
            }
        }
        return false;
    }

    private static int parsePrefix(String text, int maxBits) {
        try {
            int p = Integer.parseInt(text.trim());
            return (p >= 0 && p <= maxBits) ? p : -1;
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static boolean prefixMatch(byte[] net, byte[] addr, int prefixBits) {
        int fullBytes = prefixBits / 8;
        for (int i = 0; i < fullBytes; i++) {
            if (net[i] != addr[i]) {
                return false;
            }
        }
        int rem = prefixBits % 8;
        if (rem == 0) {
            return true;
        }
        int mask = 0xFF << (8 - rem);
        return (net[fullBytes] & mask) == (addr[fullBytes] & mask);
    }

    /** 是否合法 IP 字面量（严格字符集，杜绝把主机名送进 DNS 解析） */
    public static boolean isIpLiteral(String s) {
        return parseIpLiteral(s) != null;
    }

    /**
     * 解析 IP 字面量为字节数组（IPv4=4 字节，IPv6=16 字节）；非法返回 null。
     * 先做字符集/形状校验再交给 InetAddress，保证只解析字面量、绝不触发 DNS 查询。
     */
    private static byte[] parseIpLiteral(String s) {
        if (s == null || s.isEmpty() || s.length() > 45) {
            return null;
        }
        boolean hasColon = false;
        boolean hasPercent = false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == ':') {
                hasColon = true;
            } else if (c == '%') {
                hasPercent = true;
            } else if (c == '.') {
                // 允许（IPv4 与 IPv4-mapped IPv6）
            } else if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
                // 允许
            } else {
                return null;
            }
        }
        if (hasPercent && !hasColon) {
            return null; // zone id 只对 IPv6 有意义
        }
        if (!hasColon) {
            // IPv4：严格四段十进制
            String[] parts = s.split("\\.", -1);
            if (parts.length != 4) {
                return null;
            }
            for (String p : parts) {
                if (p.isEmpty() || p.length() > 3) {
                    return null;
                }
                for (int i = 0; i < p.length(); i++) {
                    if (p.charAt(i) < '0' || p.charAt(i) > '9') {
                        return null;
                    }
                }
                if (Integer.parseInt(p) > 255) {
                    return null;
                }
            }
        }
        try {
            String forLookup = hasPercent ? s.substring(0, s.indexOf('%')) : s;
            return InetAddress.getByName(forLookup).getAddress();
        } catch (Exception e) {
            return null;
        }
    }
}
