package com.wt.hrentSystem.api.v2;

import lombok.Data;

import java.util.Date;

/**
 * [CMP-02] 图片内容安全审核记录（对应 pic_audit 表）。
 * 状态机：PENDING（待提交/待回调）-> PASS | REVIEW | REJECT；FAILED 表示回调处理失败待重试；
 * ERROR 仅表示提交失败且超过重试上限。
 */
@Data
public class PicAudit {

    public static final String STATUS_PENDING = "PENDING";
    public static final String STATUS_PASS = "PASS";
    public static final String STATUS_REVIEW = "REVIEW";
    public static final String STATUS_REJECT = "REJECT";
    public static final String STATUS_FAILED = "FAILED";
    public static final String STATUS_ERROR = "ERROR";

    private String id;

    /** 落盘文件名（不含目录），唯一键 */
    private String fileName;

    /** 上传接口返回的访问路径 */
    private String picUrl;

    /** 微信内容安全场景：1 资料 2 评论 3 论坛 4 社交日志 */
    private Integer scene;

    /** 业务关联 id（房源/用户/账单），可为空 */
    private String refId;

    private String status;

    private String suggest;

    private Integer label;

    private Integer errcode;

    /** mediaCheckAsync 返回的任务 id，回调按它反查 */
    private String traceId;

    /** 最近一次成功处理的回调事件 id（幂等） */
    private String eventId;

    private Integer retryCount;

    /** 回调处理失败次数 */
    private Integer failCount;

    private String lastError;

    private Date createDate;

    private Date updateDate;

    private Integer delFlag;
}
