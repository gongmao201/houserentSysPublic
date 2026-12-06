package com.wt.hrentSystem.security;

import com.wt.hrentSystem.common.security.ClientIpResolver;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * [SEC-08] XFF 伪造绕过 IP 限流：可信代理门禁单测（不启 Spring、不依赖 DB/Redis）。
 */
public class ClientIpResolverTest {

    private final ClientIpResolver resolver = new ClientIpResolver("10.0.0.0/8,127.0.0.1,::1");

    /** 直连伪造 XFF：来源不在可信代理 → 必须取 remoteAddr，XFF 不生效 */
    @Test
    public void directSpoofedXffIgnored() {
        String ip = resolver.resolve("203.0.113.7", "1.2.3.4");
        assertEquals("203.0.113.7", ip);
    }

    /** 默认配置（trusted-proxies 为空）：任何 XFF 都不生效 */
    @Test
    public void emptyTrustedProxiesNeverTrustsXff() {
        ClientIpResolver open = new ClientIpResolver("");
        assertEquals("203.0.113.7", open.resolve("203.0.113.7", "1.2.3.4"));
        assertEquals("127.0.0.1", open.resolve("127.0.0.1", "1.2.3.4"));
    }

    /** 可信代理（CIDR 10.0.0.0/8）：XFF 第一段生效 */
    @Test
    public void trustedProxyXffHonored() {
        String ip = resolver.resolve("10.1.2.3", "198.51.100.9, 10.1.2.3");
        assertEquals("198.51.100.9", ip);
    }

    /** 可信代理但 XFF 非法（999.1.1.1 / 主机名 / 带端口）：回退 remoteAddr */
    @Test
    public void invalidXffFallsBackToRemoteAddr() {
        assertEquals("10.1.2.3", resolver.resolve("10.1.2.3", "999.1.1.1"));
        assertEquals("10.1.2.3", resolver.resolve("10.1.2.3", "evil.example.com"));
        assertEquals("10.1.2.3", resolver.resolve("10.1.2.3", "1.2.3.4:8080"));
        assertEquals("10.1.2.3", resolver.resolve("10.1.2.3", "1.2.3"));
    }

    /** 可信代理 + XFF 缺失：回退 remoteAddr */
    @Test
    public void missingXffFallsBack() {
        assertEquals("127.0.0.1", resolver.resolve("127.0.0.1", null));
        assertEquals("127.0.0.1", resolver.resolve("127.0.0.1", "  "));
    }

    /** IPv6 可信代理（::1）同样生效；IPv6 XFF 合法字面量可通过 */
    @Test
    public void ipv6TrustedProxy() {
        assertEquals("2001:db8::1", resolver.resolve("0:0:0:0:0:0:0:1", "2001:db8::1"));
    }

    /** IP 字面量校验：非法值不可通过 */
    @Test
    public void ipLiteralValidation() {
        assertTrue(ClientIpResolver.isIpLiteral("1.2.3.4"));
        assertTrue(ClientIpResolver.isIpLiteral("::1"));
        assertFalse(ClientIpResolver.isIpLiteral("999.1.1.1"));
        assertFalse(ClientIpResolver.isIpLiteral("1.2.3.4.5"));
        assertFalse(ClientIpResolver.isIpLiteral("abc"));
        assertFalse(ClientIpResolver.isIpLiteral("1.2.3.4;drop"));
    }
}
