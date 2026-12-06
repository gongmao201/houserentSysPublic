package com.wt.hrentSystem.chat.entity;

import lombok.Data;

import java.io.Serializable;
import java.util.Date;

/**
 * 聊天会话：一个房源 × 一对（房东,租客）唯一。
 * status: 0正常 1已警告 2租客禁言 3房东禁言 4已关闭
 */
@Data
public class Conversation implements Serializable {

    /** 0 正常 */
    public static final int STATUS_NORMAL = 0;
    /** 1 已警告 */
    public static final int STATUS_WARNED = 1;
    /** 2 租客禁言 */
    public static final int STATUS_TENANT_MUTED = 2;
    /** 3 房东禁言 */
    public static final int STATUS_LANDLORD_MUTED = 3;
    /** 4 已关闭 */
    public static final int STATUS_CLOSED = 4;

    private String id;
    private String houseId;
    private String landlordId;
    private String tenantId;
    private Integer status;
    private Date lastMessageAt;
    private String createBy;
    private Date createTime;
    private String updateBy;
    private Date updateTime;
    private String remake;
    private Integer delFlag;
    private Integer version;

    public String statusText() {
        switch (status == null ? 0 : status) {
            case STATUS_WARNED:
                return "已警告";
            case STATUS_TENANT_MUTED:
                return "租客禁言";
            case STATUS_LANDLORD_MUTED:
                return "房东禁言";
            case STATUS_CLOSED:
                return "已关闭";
            case STATUS_NORMAL:
            default:
                return "正常";
        }
    }
}
