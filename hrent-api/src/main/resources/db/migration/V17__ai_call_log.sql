-- =====================================================================
-- V17 · AI 调用账本（token、成本、缓存、降级、预算拒绝）
-- 只记元数据，不记 prompt 原文；prompt 可能含租客信息，禁止落库。
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS ai_call_log (
    id                  VARCHAR(32)  NOT NULL,
    user_id             VARCHAR(32)  DEFAULT NULL,
    task                VARCHAR(32)  NOT NULL COMMENT 'intent/reason/listing_copy/collection_script/repair_triage/dashboard_insight/generic',
    provider            VARCHAR(16)  NOT NULL COMMENT 'local/deepseek/cache/rule',
    model               VARCHAR(64)  DEFAULT NULL,
    status              VARCHAR(16)  NOT NULL COMMENT 'SUCCESS/CACHE_HIT/FALLBACK/BUDGET_DENIED',
    prompt_tokens       INT          NOT NULL DEFAULT 0,
    completion_tokens   INT          NOT NULL DEFAULT 0,
    total_tokens        INT          NOT NULL DEFAULT 0,
    cache_hit_tokens    INT          NOT NULL DEFAULT 0,
    cache_miss_tokens   INT          NOT NULL DEFAULT 0,
    cost_micro_yuan     BIGINT       NOT NULL DEFAULT 0 COMMENT '1元=1,000,000',
    latency_ms          INT          NOT NULL DEFAULT 0,
    trace_id            VARCHAR(64)  DEFAULT NULL,
    error_msg           VARCHAR(255) DEFAULT NULL,
    create_time         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_day (create_time),
    KEY idx_user_day (user_id, create_time),
    KEY idx_task_day (task, create_time),
    KEY idx_status_day (status, create_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = 'AI 调用账本';

DROP TABLE IF EXISTS _v17_assert;
CREATE TABLE _v17_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v17_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v17_assert (rule, bad_rows)
SELECT 'ai_call_log 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'ai_call_log';

DROP TABLE _v17_assert;
