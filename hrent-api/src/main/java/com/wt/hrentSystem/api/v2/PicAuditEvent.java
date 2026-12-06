package com.wt.hrentSystem.api.v2;

import lombok.Data;

import java.util.Date;

/**
 * [CMP-02] 图片审核回调事件：以 event_id 唯一键做幂等，失败保存原始报文供定时重放。
 */
@Data
public class PicAuditEvent {

    public static final String STATE_NEW = "NEW";
    public static final String STATE_APPLIED = "APPLIED";
    public static final String STATE_FAILED = "FAILED";
    public static final String STATE_IGNORED = "IGNORED";

    private String id;
    private String eventId;
    private String traceId;
    private String fileName;
    private String toStatus;
    private String suggest;
    private Integer label;
    private Integer errcode;
    private String payload;
    private String source;
    private String state;
    private Integer retryCount;
    private String lastError;
    private Date createDate;
    private Date updateDate;
}
