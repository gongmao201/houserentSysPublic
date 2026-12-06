-- [CHAT] V60 会话表：一个房源 × 一对（房东,租客）唯一
-- 主键类型对齐现有表（VARCHAR(32)，UUID 去横线），不照抄审查文档示例的 BIGINT/VARCHAR(64)。
-- status: 0正常 1已警告 2租客禁言 3房东禁言 4已关闭
CREATE TABLE IF NOT EXISTS hrent_conversation (
    id             VARCHAR(32)  NOT NULL COMMENT '主键(UUID去横线)',
    house_id       VARCHAR(32)  NOT NULL COMMENT '关联 hrent_house_resource.id',
    landlord_id    VARCHAR(32)  NOT NULL COMMENT '房东 sys_user.id（=house.create_by）',
    tenant_id      VARCHAR(32)  NOT NULL COMMENT '租客 sys_user.id（发起咨询方）',
    status         INT          NOT NULL DEFAULT 0 COMMENT '0正常 1已警告 2租客禁言 3房东禁言 4已关闭',
    last_message_at DATETIME(3)  DEFAULT NULL COMMENT '倒序拉取与响应时长统计用',
    create_by      VARCHAR(32)  DEFAULT NULL,
    create_time    DATETIME     DEFAULT NULL,
    update_by      VARCHAR(32)  DEFAULT NULL,
    update_time    DATETIME     DEFAULT NULL,
    remake         VARCHAR(500) DEFAULT NULL,
    del_flag       INT          NOT NULL DEFAULT 0 COMMENT '0正常 1删除',
    version        INT          NOT NULL DEFAULT 0 COMMENT '乐观锁（禁言/关闭状态迁移）',
    PRIMARY KEY (id),
    UNIQUE KEY uk_conv (house_id, landlord_id, tenant_id),
    KEY idx_status (status)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '聊天会话表';
