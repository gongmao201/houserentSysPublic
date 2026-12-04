-- =====================================================================
-- V16 · 电子签任务（本期只保留 Provider 路径 + Mock）
-- 真实 CA/电子签平台接入时，只需替换 ESignProvider 实现，不改表与前端。
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS esign_task (
    id              VARCHAR(32)  NOT NULL,
    lease_id        VARCHAR(32)  NOT NULL,
    contract_id     VARCHAR(64)  DEFAULT NULL COMMENT '合同文件id/URL标识',
    provider        VARCHAR(16)  NOT NULL DEFAULT 'MOCK' COMMENT 'MOCK/ESIGN/其它',
    task_no         VARCHAR(64)  NOT NULL COMMENT '渠道任务号',
    status          VARCHAR(16)  NOT NULL DEFAULT 'CREATED' COMMENT 'CREATED/SIGNING/SIGNED/FAILED',
    sign_url        VARCHAR(500) DEFAULT NULL,
    signed_pdf_url  VARCHAR(500) DEFAULT NULL,
    create_time     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time     DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_task_no (task_no),
    KEY idx_lease (lease_id, create_time),
    CONSTRAINT ck_esign_status CHECK (status IN ('CREATED','SIGNING','SIGNED','FAILED'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '电子签任务';

DROP TABLE IF EXISTS _v16_assert;
CREATE TABLE _v16_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v16_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v16_assert (rule, bad_rows)
SELECT 'esign_task 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'esign_task';

DROP TABLE _v16_assert;
