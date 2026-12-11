package com.wt.hrentSystem.common.security;

import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import javax.servlet.Filter;
import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.ServletRequest;
import javax.servlet.ServletResponse;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Locale;

/**
 * 全局安全响应头。
 * 目的：缓解 MIME 嗅探、点击劫持、Referer 泄露、XSS 与浏览器能力滥用；
 * HSTS 只在 HTTPS 请求下添加，避免本地 HTTP 调试被浏览器强制升级。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityHeadersFilter implements Filter {

    private final ClientIpResolver clientIpResolver;

    public SecurityHeadersFilter(ClientIpResolver clientIpResolver) {
        this.clientIpResolver = clientIpResolver;
    }

    // [SEC-13] script-src 去掉 'unsafe-inline'：XSS 注入 <script>/内联事件将直接被浏览器拒绝，
    // 与 7 天长效 token 的组合风险（docs/60 §4.2-S2）随之消除。
    // 实测依据：hrent-web/dist/index.html 内联 script 数 = 0，src 下无 onclick=/javascript:/eval(。
    private static final String CSP =
            "default-src 'self'; img-src 'self' data: https: blob:; "
                    + "style-src 'self' 'unsafe-inline'; "
                    // [P2] 生产构建产物不含 eval：入口用 render 函数挂载（hrent-web/src/main.js），
                    // 全部页面由 vue-loader 预编译，ECharts 亦不需 eval，故不收 'unsafe-eval'。
                    // 注意：任何地方再用 template:'<App/>' 这类字符串模板都会因 CSP 白屏。
                    + "script-src 'self' https://map.qq.com https://*.map.qq.com; "
                    + "connect-src 'self' https://apis.map.qq.com https://map.qq.com https://*.map.qq.com https://*.map.gtimg.com https://*.qpic.cn; "
                    + "worker-src 'self' blob:; "
                    + "object-src 'none'; frame-ancestors 'self'; base-uri 'self'";

    /**
     * preview3d 沙盘豁免：Vite 单文件产物把 module 脚本内联在 index.html 里，
     * 严格 CSP 下会白屏。它是纯静态演示页（无登录态、无敏感数据），单独放行内联脚本；
     * 管理端与小程序主链路一律走上面的严格 CSP。
     */
    private static final String CSP_PREVIEW3D = CSP.replace(
            "script-src 'self'", "script-src 'self' 'unsafe-inline'");

    @Override
    public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        if (res instanceof HttpServletResponse) {
            HttpServletResponse response = (HttpServletResponse) res;
            response.setHeader("X-Content-Type-Options", "nosniff");
            response.setHeader("X-Frame-Options", "SAMEORIGIN");
            response.setHeader("X-XSS-Protection", "1; mode=block");
            response.setHeader("Referrer-Policy", "no-referrer");
            response.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
            HttpServletRequest request = (HttpServletRequest) req;
            String cspUri = request.getRequestURI();
            response.setHeader("Content-Security-Policy",
                    cspUri != null && cspUri.contains("/preview3d/") ? CSP_PREVIEW3D : CSP);
            if (isHttps(request)) {
                response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
            }
            String uri = cspUri;
            if (uri != null && (uri.contains("/api/") || uri.contains("/user/") || uri.contains("/wechat/"))) {
                // 接口响应含业务数据与 token，禁止被浏览器/代理缓存
                response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
                response.setHeader("Pragma", "no-cache");
            }
        }
        chain.doFilter(req, res);
    }

    /**
     * [SEC-13] 是否 HTTPS 访问。本过滤器 order=HIGHEST_PRECEDENCE，跑在 Spring Boot
     * ForwardedHeaderFilter（order=HIGHEST_PRECEDENCE+5）之前，isSecure() 看不到转发头，
     * 因此显式判定：直连 TLS 走 isSecure()；反代终止 TLS 时只信任可信代理送来的
     * X-Forwarded-Proto（与 SEC-08 的 XFF 口径同一份 trusted-proxies 名单）。
     */
    private boolean isHttps(HttpServletRequest request) {
        if (request.isSecure()) {
            return true;
        }
        String xfp = request.getHeader("X-Forwarded-Proto");
        if (xfp == null || xfp.trim().isEmpty()) {
            return false;
        }
        String first = xfp.split(",")[0].trim().toLowerCase(Locale.ROOT);
        return "https".equals(first) && clientIpResolver.isTrustedProxy(request.getRemoteAddr());
    }
}
