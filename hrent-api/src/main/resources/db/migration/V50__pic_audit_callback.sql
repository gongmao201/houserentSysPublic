-- [CMP-02] mediaCheckAsync 回调联调准备：幂等事件、失败重试、审计日志
-- 设计：
--   1) pic_audit 增加 event_id/fail_count/last_error：记录最近一次回调事件与失败信息；
--   2) pic_audit_event 以 event_id 唯一键做幂等，保存原始报文/目标状态，失败可定时重放；
--   3) pic_audit_log 记录每次状态流转（含 IGNORED/DUPLICATE），供管理端按 trace_id 查询。
ALTER TABLE pic_audit
    ADD COLUMN event_id   VARCHAR(128) DEFAULT NULL COMMENT '最近一次成功处理的回调事件 id',
    ADD COLUMN fail_count INT          NOT NULL DEFAULT 0 COMMENT '回调处理失败次数',
    ADD COLUMN last_error VARCHAR(500) DEFAULT NULL COMMENT '最近一次回调失败原因',
    ADD UNIQUE KEY uk_pic_audit_event (event_id);

CREATE TABLE IF NOT EXISTS pic_audit_event (
    id          VARCHAR(32)  NOT NULL COMMENT '主键',
    event_id    VARCHAR(128) NOT NULL COMMENT '幂等键：微信 event_id 或 trace+结果摘要',
    trace_id    VARCHAR(128) NOT NULL COMMENT 'mediaCheckAsync 任务 id',
    file_name   VARCHAR(200) DEFAULT NULL COMMENT '落盘文件名',
    to_status   VARCHAR(16)  NOT NULL COMMENT '目标状态 PASS/REVIEW/REJECT',
    suggest     VARCHAR(16)  DEFAULT NULL,
    label       INT          DEFAULT NULL,
    errcode     INT          DEFAULT NULL,
    payload     TEXT         DEFAULT NULL COMMENT '原始回调报文，失败重试用',
    source      VARCHAR(16)  NOT NULL DEFAULT 'WECHAT' COMMENT 'WECHAT/MOCK',
    state       VARCHAR(16)  NOT NULL DEFAULT 'NEW' COMMENT 'NEW/APPLIED/FAILED/IGNORED',
    retry_count INT          NOT NULL DEFAULT 0,
    last_error  VARCHAR(500) DEFAULT NULL,
    create_time DATETIME     DEFAULT NULL,
    update_time DATETIME     DEFAULT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_pic_audit_event_id (event_id),
    KEY idx_pic_audit_event_state (state, retry_count),
    KEY idx_pic_audit_event_trace (trace_id)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '图片审核回调事件（幂等/重试）';

CREATE TABLE IF NOT EXISTS pic_audit_log (
    id          VARCHAR(32)  NOT NULL COMMENT '主键',
    event_id    VARCHAR(128) DEFAULT NULL,
    trace_id    VARCHAR(128) DEFAULT NULL,
    file_name   VARCHAR(200) DEFAULT NULL,
    from_status VARCHAR(16)  DEFAULT NULL,
    to_status   VARCHAR(16)  DEFAULT NULL,
    action      VARCHAR(32)  NOT NULL COMMENT 'APPLIED/DUPLICATE/IGNORED/FAILED/ADMIN_NOTIFY',
    detail      VARCHAR(1000) DEFAULT NULL,
    create_time DATETIME     DEFAULT NULL,
    PRIMARY KEY (id),
    KEY idx_pic_audit_log_trace (trace_id, create_time),
    KEY idx_pic_audit_log_time (create_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '图片审核状态流转审计日志';
