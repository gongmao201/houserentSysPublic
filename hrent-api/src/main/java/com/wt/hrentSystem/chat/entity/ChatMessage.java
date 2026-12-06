package com.wt.hrentSystem.chat.entity;

import lombok.Data;

import java.io.Serializable;
import java.util.Date;

/**
 * 聊天消息（append-only）。
 * 哈希链口径（契约为准）：self_hash = SHA-256(prev_hash + senderId + content)，十六进制小写。
 * 首条消息 prev_hash = {@link #GENESIS_HASH}（64 个 0）。
 */
@Data
public class ChatMessage implements Serializable {

    /** 哈希链起点：64 个 '0' */
    public static final String GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

    /** 发送者角色：租客 */
    public static final int ROLE_TENANT = 0;
    /** 发送者角色：房东 */
    public static final int ROLE_LANDLORD = 1;
    /** 发送者角色：管理员 */
    public static final int ROLE_ADMIN = 2;

    /** 审核状态：待审（预留） */
    public static final String MOD_PENDING = "PENDING";
    /** 审核状态：通过 */
    public static final String MOD_PASS = "PASS";
    /** 审核状态：命中待复核（接收方见占位） */
    public static final String MOD_REVIEW = "REVIEW";
    /** 审核状态：封禁（预留） */
    public static final String MOD_BLOCKED = "BLOCKED";

    /** 接收方对命中消息看到的占位文案 */
    public static final String PLACEHOLDER = "消息审核中，暂时无法查看";

    private String id;
    private String conversationId;
    private String senderId;
    private Integer senderRole;
    private String contentType;
    private String content;
    private String clientMsgId;
    private Integer isFlagged;
    private String flagReason;
    private String moderationStatus;
    private String prevHash;
    private String selfHash;
    private String createBy;
    private Date createTime;
    private Date updateTime;
}
