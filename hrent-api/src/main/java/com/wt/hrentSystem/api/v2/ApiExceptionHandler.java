package com.wt.hrentSystem.api.v2;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

import javax.servlet.http.HttpServletRequest;

/**
 * v2 全局异常处理。
 * 用 basePackages 限定作用域，避免影响存量 14 个 Controller 的异常行为。
 * 资金包（fund.api）同属 v2 契约，必须一并纳入，否则 ApiException 会退化成 500。
 * 未捕获异常：日志留堆栈，前端只拿到 code=500 + traceId，绝不返回堆栈/SQL。
 */
@RestControllerAdvice(basePackages = {
        "com.wt.hrentSystem.api.v2",
        "com.wt.hrentSystem.fund.api",
        "com.wt.hrentSystem.billing.api",
        "com.wt.hrentSystem.contract.api",
        "com.wt.hrentSystem.chat"
})
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    /** [SEC-13] 与存量拦截器同一 logger 名：越权尝试（600/403/601）统一进 AUTH_AUDIT 可检索 */
    private static final Logger audit = LoggerFactory.getLogger("AUTH_AUDIT");

    @ExceptionHandler(ApiException.class)
    public ApiResponse<Object> onBusiness(ApiException e, HttpServletRequest request) {
        log.warn("v2 业务异常 traceId=" + TraceIds.get() + " code=" + e.getCode()
                + " message=" + e.getMessage());
        if (e.getCode() == ApiCodes.UNAUTHORIZED || e.getCode() == ApiCodes.FORBIDDEN
                || e.getCode() == ApiCodes.MUST_CHANGE_PASSWORD) {
            String token = request.getHeader("token");
            audit.warn("event=v2-deny user={} ip={} method={} path={} result={} traceId={}",
                    com.wt.hrentSystem.common.util.TokenUtils.getUserId(token),
                    request.getRemoteAddr(), request.getMethod(), request.getRequestURI(),
                    e.getCode(), TraceIds.get());
        }
        return ApiResponse.fail(e.getCode(), e.getMessage());
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ApiResponse<Object> onBadJson(HttpMessageNotReadableException e) {
        log.warn("v2 请求体解析失败 traceId=" + TraceIds.get(), e);
        return ApiResponse.fail(ApiCodes.BAD_REQUEST, "请求体不是合法 JSON");
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ApiResponse<Object> onMissingParam(MissingServletRequestParameterException e) {
        log.warn("v2 缺少参数 traceId=" + TraceIds.get() + " name=" + e.getParameterName());
        return ApiResponse.fail(ApiCodes.BAD_REQUEST, "缺少参数：" + e.getParameterName());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ApiResponse<Object> onIllegalArgument(IllegalArgumentException e) {
        log.warn("v2 参数非法 traceId=" + TraceIds.get(), e);
        return ApiResponse.fail(ApiCodes.BAD_REQUEST, "参数不合法：" + e.getMessage());
    }

    /**
     * 查询参数类型不匹配（如 ?limit=abc）：原来落到兜底分支返回 500，
     * 对客户端是「服务异常」，实际是请求参数错误，这里显式映射为 400。
     */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ApiResponse<Object> onTypeMismatch(MethodArgumentTypeMismatchException e) {
        log.warn("v2 参数类型错误 traceId=" + TraceIds.get() + " name=" + e.getName());
        return ApiResponse.fail(ApiCodes.BAD_REQUEST, "参数类型不合法：" + e.getName());
    }

    /**
     * [P1-04 补充] Tomcat 在 multipart 解析阶段就拒绝超限文件（max-file-size=5MB），
     * 抛的是 MaxUploadSizeExceededException，不是业务异常。
     * 原来没有专门 handler，会掉进下面的兜底分支返回 500，
     * 客户端拿到「服务异常」而不是「文件太大」，属于对外契约错误。
     * 这里显式映射为 400。
     */
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ApiResponse<Object> onUploadTooLarge(MaxUploadSizeExceededException e) {
        log.warn("v2 上传文件超限 traceId=" + TraceIds.get());
        return ApiResponse.fail(ApiCodes.BAD_REQUEST, "文件不能超过 5MB");
    }

    @ExceptionHandler(Exception.class)
    public ApiResponse<Object> onUnexpected(Exception e) {
        String traceId = TraceIds.get();
        log.error("v2 未捕获异常 traceId=" + traceId, e);
        return ApiResponse.fail(ApiCodes.SERVER_ERROR, "服务异常，请复制 traceId（" + traceId + "）联系管理员");
    }
}
