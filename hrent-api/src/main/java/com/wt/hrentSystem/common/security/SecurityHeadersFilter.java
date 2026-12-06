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

/**
 * 全局安全响应头。
 * 目的：缓解 MIME 嗅探、点击劫持、Referer 泄露、XSS 与浏览器能力滥用；
 * HSTS 只在 HTTPS 请求下添加，避免本地 HTTP 调试被浏览器强制升级。
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityHeadersFilter implements Filter {

    private static final String CSP =
            "default-src 'self'; img-src 'self' data: https: blob:; "
                    + "style-src 'self' 'unsafe-inline'; "
                    // [P2] 生产构建产物不含 eval：入口用 render 函数挂载（hrent-web/src/main.js），
                    // 全部页面由 vue-loader 预编译，ECharts 亦不需 eval，故不收 'unsafe-eval'。
                    // 注意：任何地方再用 template:'<App/>' 这类字符串模板都会因 CSP 白屏。
                    + "script-src 'self' 'unsafe-inline' https://map.qq.com https://*.map.qq.com; "
                    + "connect-src 'self' https://apis.map.qq.com https://map.qq.com https://*.map.qq.com https://*.map.gtimg.com https://*.qpic.cn; "
                    + "worker-src 'self' blob:; "
                    + "object-src 'none'; frame-ancestors 'self'; base-uri 'self'";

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
            response.setHeader("Content-Security-Policy", CSP);
            if (req instanceof HttpServletRequest && ((HttpServletRequest) req).isSecure()) {
                response.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
            }
            String uri = ((HttpServletRequest) req).getRequestURI();
            if (uri != null && (uri.contains("/api/") || uri.contains("/user/") || uri.contains("/wechat/"))) {
                // 接口响应含业务数据与 token，禁止被浏览器/代理缓存
                response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
                response.setHeader("Pragma", "no-cache");
            }
        }
        chain.doFilter(req, res);
    }
}
