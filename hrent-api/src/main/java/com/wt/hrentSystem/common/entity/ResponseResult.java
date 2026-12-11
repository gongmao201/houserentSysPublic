package com.wt.hrentSystem.common.entity;

import com.wt.hrentSystem.api.v2.TraceIds;

import java.io.Serializable;

/**
 * 后端统一返回结果
 * [docs61-2.5 N8] code 由字符串改数字并补 traceId，与 v2 契约对齐：
 * 存量层 "200"/"403" 字符串与 v2 数字码并存时，前端被迫写 `code === '200' || code === 200`
 * 双比较，且拒绝响应无法与日志关联。构造器仍收字符串常量（存量调用点不动），一处转数字。
 * @param <T>
 */
public class ResponseResult<T> implements Serializable {
    //状态码（数字，与 v2 ApiResponse 同口径）
    private Integer code;
    //数据
    private T data;
    //消息
    private String message;
    //请求级追踪号：与 v2 同源（TraceIds），排障时响应体与日志可直接对账
    private String traceId;

    public ResponseResult() {
    }

    public ResponseResult(String code, T data, String message) {
        this.code = code == null ? null : Integer.valueOf(code);
        this.data = data;
        this.message = message;
        this.traceId = TraceIds.get();
    }

    public ResponseResult(String code, String message) {
        this(code, null, message);
    }

    public Integer getCode() {
        return code;
    }

    public void setCode(String code) {
        this.code = code == null ? null : Integer.valueOf(code);
    }

    public T getData() {
        return data;
    }

    public void setData(T data) {
        this.data = data;
    }

    public String getMessage() {
        return message;
    }

    public void setMessage(String message) {
        this.message = message;
    }

    public String getTraceId() {
        return traceId;
    }

    public void setTraceId(String traceId) {
        this.traceId = traceId;
    }

    public static ResponseResult<?> success(){
        return new ResponseResult("200","成功");
    }
    public static ResponseResult<?> failed(){
        return new ResponseResult("500","失败");
    }
    public static ResponseResult<?> logout() {return new ResponseResult<>("600","未登录");}
}
