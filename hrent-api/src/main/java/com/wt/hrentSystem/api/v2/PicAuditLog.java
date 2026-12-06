package com.wt.hrentSystem.api.v2;

import lombok.Data;

import java.util.Date;

/**
 * [CMP-02] 图片审核状态流转审计日志。
 */
@Data
public class PicAuditLog {

    private String id;
    private String eventId;
    private String traceId;
    private String fileName;
    private String fromStatus;
    private String toStatus;
    private String action;
    private String detail;
    private Date createDate;
}
