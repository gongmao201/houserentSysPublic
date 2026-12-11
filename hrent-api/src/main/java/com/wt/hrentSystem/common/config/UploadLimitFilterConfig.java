package com.wt.hrentSystem.common.config;

import com.wt.hrentSystem.api.v2.TraceIds;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;

import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;

/**
 * [P1-04] 上传体积硬上限兜底过滤器。
 *
 * 背景：Tomcat 在 multipart 解析阶段（StandardServletMultipartResolver.resolveMultipart）
 * 就会拒绝超过 max-file-size 的请求，抛 MaxUploadSizeExceededException。
 * 这个异常发生在 DispatcherServlet 进入 Controller 之前，
 * @RestControllerAdvice 的 @ExceptionHandler 拦不到，
 * 结果客户端拿到的是 500「服务异常」，而不是 400「文件太大」——
 * 对外契约错误，也会误导前端做重试。
 *
 * 本过滤器把该异常统一映射成 400 + 明确文案。
 */
@Configuration
public class UploadLimitFilterConfig {

    /** 单文件 5MB，与 v2 FileService.MAX_SIZE 保持一致（容器上限更宽松，业务层才是唯一裁决点）。 */
    private static final long MAX_BYTES = 5L * 1024 * 1024;

    @Bean
    public FilterRegistrationBean<OncePerRequestFilter> uploadLimitFilter() {
        FilterRegistrationBean<OncePerRequestFilter> bean = new FilterRegistrationBean<>();
        bean.setFilter(new OncePerRequestFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                            FilterChain chain) throws ServletException, IOException {
                try {
                    chain.doFilter(request, response);
                } catch (MaxUploadSizeExceededException e) {
                    writeTooLarge(response);
                } catch (MultipartException | ServletException e) {
                    // DispatcherServlet 会把解析期异常层层包装后抛出
                    // （ServletException -> MultipartException -> MaxUploadSizeExceededException
                    //   -> IllegalStateException -> SizeLimitExceededException），
                    // 这里沿 cause 链找根因，找到即按 400 返回。
                    if (isSizeExceeded(e)) {
                        writeTooLarge(response);
                        return;
                    }
                    throw e;
                }
            }

            /** 沿 cause 链判断是否为「上传体积超限」 */
            private boolean isSizeExceeded(Throwable t) {
                Throwable cause = t;
                int guard = 0;
                while (cause != null && guard++ < 10) {
                    if (cause instanceof MaxUploadSizeExceededException
                            || cause.getClass().getName().endsWith("SizeLimitExceededException")) {
                        return true;
                    }
                    cause = cause.getCause();
                }
                return false;
            }

            private void writeTooLarge(HttpServletResponse response) throws IOException {
                response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
                response.setContentType("application/json;charset=UTF-8");
                response.getWriter().write("{\"code\":400,\"message\":\"文件不能超过 5MB\",\"data\":null,\"traceId\":\"" + TraceIds.get() + "\"}");
            }
        });
        bean.addUrlPatterns("/*");
        bean.setOrder(Ordered.HIGHEST_PRECEDENCE);
        bean.setName("uploadLimitFilter");
        return bean;
    }
}
