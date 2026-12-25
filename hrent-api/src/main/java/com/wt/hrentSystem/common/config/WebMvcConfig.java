package com.wt.hrentSystem.common.config;

import com.wt.hrentSystem.common.security.LegacyAuthInterceptor;
import com.wt.hrentSystem.common.util.YmlUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import javax.annotation.Resource;
import java.util.ArrayList;
import java.util.List;

/**
 * 静态资源映射配置
 * 说明：将上传目录（file.local）与 classpath 静态目录映射为对外的 /images/**，
 * 使 file.visitLocal（如 localhost:8888/hrent/images）访问的图片真实可达。
 */
@Configuration
public class WebMvcConfig implements WebMvcConfigurer {

    private static final Logger log = LoggerFactory.getLogger(WebMvcConfig.class);

    /** 默认只允许本地开发端；生产用 HRENT_CORS_ORIGINS 显式指定域名 */
    private static final String DEFAULT_CORS_ORIGINS = "http://localhost:8080,http://127.0.0.1:8080";

    @Value("${hrent.cors.allowed-origins:" + DEFAULT_CORS_ORIGINS + "}")
    private String corsAllowedOrigins;

    @Resource
    private LegacyAuthInterceptor legacyAuthInterceptor;

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        YmlUtil.loadYml("application.yml");
        Object local = YmlUtil.getValue("file.local");
        String dir;
        if (local == null || "null".equals(String.valueOf(local).trim())
                || String.valueOf(local).trim().isEmpty()) {
            dir = System.getProperty("user.dir") + "/static/images";
        } else {
            dir = String.valueOf(local).trim();
        }
        // Windows 路径统一为正斜杠，避免 file: 协议解析异常
        dir = dir.replace("\\", "/");
        if (!dir.endsWith("/")) {
            dir = dir + "/";
        }
        registry.addResourceHandler("/images/**")
                .addResourceLocations("file:" + dir, "classpath:/static/images/");

        // 前端构建产物（hrent-web/dist）映射到 /web/**，让单个 Java 进程同时提供页面
        // 与接口，部署时不必再单独装 nginx。前端为 hash 路由，构建期由环境变量
        // HRENT_WEB_PUBLIC_PATH 注入 webpack 的 output.publicPath：
        //   ./start.sh build-web      → '/hrent/web/'（本映射生效，单进程托管可用）
        //   HRENT_WEB_PUBLIC_PATH=/   → '/'（nginx 站点根 / docker web 容器部署）
        // 两种形态产物不能混用：本映射要求产物按 '/hrent/web/' 构建，否则
        // index.html 引用的 /static/** 落在 context-path 之外直接 404 白屏（见 A-C1）。
        // 目录优先取环境变量 HRENT_WEB_DIR（启动脚本注入绝对路径），否则回退到
        // 运行目录上一级的 hrent-web/dist（脚本以 hrent-api 为工作目录启动）。
        String webDir = System.getenv("HRENT_WEB_DIR");
        if (webDir == null || webDir.trim().isEmpty()) {
            webDir = System.getProperty("user.dir") + "/../hrent-web/dist";
        }
        // 规范化：去掉 .. 与多余分隔符，避免 file: 协议解析出越界路径
        webDir = java.nio.file.Paths.get(webDir).toAbsolutePath().normalize().toString().replace("\\", "/");
        if (!webDir.endsWith("/")) {
            webDir = webDir + "/";
        }
        registry.addResourceHandler("/web/**")
                .addResourceLocations("file:" + webDir);
    }

    /**
     * 存量接口鉴权拦截器。
     * v2 由 V2Context 严格校验（600），这里排除，避免双重拦截影响 v2 的 traceId/错误码。
     * 静态资源、/web 前端产物、actuator、/error 不参与鉴权。
     */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(legacyAuthInterceptor)
                .addPathPatterns("/**")
                .excludePathPatterns("/api/v2/**", "/images/**", "/web/**",
                        "/actuator/**", "/error", "/favicon.ico");
    }

    /**
     * 全局跨域配置：来源由 HRENT_CORS_ORIGINS 显式指定（逗号分隔）。
     * 安全约束：Allow-Origin: * 与 credentials 不能同时使用；
     * 配置为 * 时自动关闭 credentials 并告警，生产必须改成具体域名。
     */
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        List<String> origins = parseCorsOrigins(corsAllowedOrigins);
        boolean wildcard = origins.contains("*");
        CorsRegistration registration = registry.addMapping("/**")
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH")
                .allowedHeaders("*")
                .exposedHeaders("traceId")
                .maxAge(3600);
        if (wildcard) {
            registration.allowedOriginPatterns("*").allowCredentials(false);
            log.warn("CORS 来源配置为 *，已禁用 credentials；生产环境请用 HRENT_CORS_ORIGINS 指定具体域名");
        } else {
            registration.allowedOrigins(origins.toArray(new String[0])).allowCredentials(true);
            log.info("CORS 允许来源：{}（credentials=true）", origins);
        }
    }

    private List<String> parseCorsOrigins(String raw) {
        List<String> origins = new ArrayList<>();
        if (raw != null) {
            for (String part : raw.split(",")) {
                String origin = part.trim();
                if (!origin.isEmpty()) {
                    origins.add(origin);
                }
            }
        }
        if (origins.isEmpty()) {
            origins.add("http://localhost:8080");
            origins.add("http://127.0.0.1:8080");
        }
        return origins;
    }
}
