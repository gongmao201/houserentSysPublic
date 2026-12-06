-- [CHAT] V61 聊天消息表：append-only，不提供 update/delete 业务端点（电子证据）
-- 哈希链口径（以本契约为准，与审查文档 §7.1 伪代码的差异见 docs/changes/chat-mvp.md）：
--   self_hash = SHA-256(prev_hash + senderId + content) 十六进制小写 64 位
--   首条消息 prev_hash = 64 个 '0'
-- created_at 用 DATETIME(3) 毫秒精度，降低轮询游标同秒并列概率。
CREATE TABLE IF NOT EXISTS hrent_chat_message (
    id                VARCHAR(32)   NOT NULL COMMENT '主键(UUID去横线)',
    conversation_id   VARCHAR(32)   NOT NULL COMMENT '关联 hrent_conversation.id',
    sender_id         VARCHAR(32)   NOT NULL COMMENT '发送者 sys_user.id',
    sender_role       INT           NOT NULL DEFAULT 0 COMMENT '0租客 1房东 2管理员',
    content_type      VARCHAR(16)   NOT NULL DEFAULT 'text' COMMENT '本轮仅 text',
    content           TEXT          NOT NULL COMMENT '原文（命中敏感词也入库，作为证据）',
    client_msg_id     VARCHAR(64)   DEFAULT NULL COMMENT '客户端幂等键',
    is_flagged        INT           NOT NULL DEFAULT 0 COMMENT '命中敏感规则',
    flag_reason       VARCHAR(255)  DEFAULT NULL COMMENT '命中原因（词/规则名）',
    moderation_status VARCHAR(16)   NOT NULL DEFAULT 'PASS' COMMENT 'PENDING/PASS/REVIEW/BLOCKED',
    prev_hash         CHAR(64)      NOT NULL COMMENT '同会话上一条 self_hash，首条为 64 个 0',
    self_hash         CHAR(64)      NOT NULL COMMENT 'SHA-256(prev_hash+senderId+content)',
    create_by         VARCHAR(32)   DEFAULT NULL,
    create_time       DATETIME(3)   NOT NULL COMMENT '发送时间（契约名 created_at，驼峰 createdAt）',
    update_time       DATETIME      DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_conv_time (conversation_id, create_time),
    KEY idx_flag (is_flagged, moderation_status),
    UNIQUE KEY uk_client_msg (conversation_id, sender_id, client_msg_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '聊天消息表（append-only）';
