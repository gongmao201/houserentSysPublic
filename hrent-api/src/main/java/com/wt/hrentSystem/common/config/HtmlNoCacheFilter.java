package com.wt.hrentSystem.common.config;

import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;

/**
 * 页面入口禁用浏览器缓存。
 *
 * 背景：前端是 hash 路由 + 文件名带 hash 的 bundle，但 index.html 若被浏览器
 * 缓存，构建后重新打开页面仍会加载旧 index.html → 旧 app.*.js（旧配置/
 * 旧地图 key），表现为“明明重新构建了，控制台还是旧值”。
 * 这里只对 .html 与目录首页加 no-store，静态 js/css/图片仍可正常缓存。
 */
@Component
public class HtmlNoCacheFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String uri = request.getRequestURI();
        boolean isPage = uri.endsWith(".html") || uri.endsWith("/");
        if (isPage) {
            response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
            response.setHeader("Pragma", "no-cache");
            response.setDateHeader("Expires", 0);
        }
        filterChain.doFilter(request, response);
    }
}
