-- =====================================================================
-- V18 · 计费规则 + 账单操作日志（docs/46 P1-2）
-- 口径：
--   1) 规则按「房源 > 房东 > 平台默认」三级解析，未配置时回退
--      月付 / 每月 5 日 / 租约月租，保证存量账单金额与应缴日不变；
--   2) 本期只支持 MONTHLY，其他周期留给后续迁移，CHECK 先挡住；
--   3) 账单每次状态变化写 bill_log，金额一律 BIGINT 分。
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS billing_rule (
    id                 VARCHAR(32) NOT NULL,
    scope_type         VARCHAR(16) NOT NULL COMMENT 'GLOBAL/LANDLORD/HOUSE',
    scope_id           VARCHAR(32) NOT NULL DEFAULT '*' COMMENT '房东id/房源id；GLOBAL 固定 *',
    cycle              VARCHAR(16) NOT NULL DEFAULT 'MONTHLY' COMMENT '本期仅 MONTHLY',
    pay_day            TINYINT UNSIGNED NOT NULL DEFAULT 5 COMMENT '每月应缴日 1-28',
    rent_amount_fen    BIGINT      DEFAULT NULL COMMENT '固定月租(分)；NULL=按租约月租',
    deposit_amount_fen BIGINT      DEFAULT NULL COMMENT '默认押金(分)；NULL=按租约/月租',
    late_fee_bp        INT         NOT NULL DEFAULT 0 COMMENT '逾期日费率(万分比)，本期只记录不计算',
    status             TINYINT     NOT NULL DEFAULT 1 COMMENT '1启用 0停用',
    remark             VARCHAR(255) DEFAULT NULL,
    version            INT         NOT NULL DEFAULT 0,
    create_by          VARCHAR(32) DEFAULT NULL,
    create_time        DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time        DATETIME    DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_scope_cycle (scope_type, scope_id, cycle),
    KEY idx_scope_status (scope_type, scope_id, status),
    CONSTRAINT ck_billing_rule_scope CHECK (scope_type IN ('GLOBAL','LANDLORD','HOUSE')),
    CONSTRAINT ck_billing_rule_cycle CHECK (cycle IN ('MONTHLY')),
    CONSTRAINT ck_billing_rule_pay_day CHECK (pay_day BETWEEN 1 AND 28),
    CONSTRAINT ck_billing_rule_amount CHECK
        ((rent_amount_fen IS NULL OR rent_amount_fen > 0)
         AND (deposit_amount_fen IS NULL OR deposit_amount_fen >= 0))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '计费规则（平台默认/房东/房源三级）';

-- 平台默认规则：月付、每月 5 日、金额跟随租约（与 docs/46 的存量行为一致）
INSERT INTO billing_rule
    (id, scope_type, scope_id, cycle, pay_day, rent_amount_fen, deposit_amount_fen,
     late_fee_bp, status, remark, version, create_by, create_time)
SELECT 'BILLRULE_DEFAULT', 'GLOBAL', '*', 'MONTHLY', 5, NULL, NULL,
       0, 1, '平台默认：月付/5日/固定租金', 0, 'system', NOW()
WHERE NOT EXISTS (
    SELECT 1 FROM billing_rule WHERE scope_type = 'GLOBAL' AND scope_id = '*' AND cycle = 'MONTHLY'
);

CREATE TABLE IF NOT EXISTS bill_log (
    id          VARCHAR(32) NOT NULL,
    bill_id     VARCHAR(32) NOT NULL COMMENT '账单id（hrent_rent.id）',
    action      VARCHAR(24) NOT NULL COMMENT 'CREATE/MARK_PAID/CONFIRM/ADD_ITEM',
    from_status VARCHAR(16) DEFAULT NULL,
    to_status   VARCHAR(16) DEFAULT NULL,
    amount_fen  BIGINT      DEFAULT NULL COMMENT '本次动作涉及金额(分)',
    operator_id VARCHAR(32) DEFAULT NULL,
    remark      VARCHAR(255) DEFAULT NULL,
    create_time DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_bill_time (bill_id, create_time),
    CONSTRAINT ck_bill_log_action CHECK (action IN ('CREATE','MARK_PAID','CONFIRM','ADD_ITEM'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '账单操作日志（只增不改）';

-- 迁移断言：两张表与默认规则必须存在
DROP TABLE IF EXISTS _v18_assert;
CREATE TABLE _v18_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v18_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v18_assert (rule, bad_rows)
SELECT 'billing_rule 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'billing_rule';

INSERT INTO _v18_assert (rule, bad_rows)
SELECT 'bill_log 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'bill_log';

INSERT INTO _v18_assert (rule, bad_rows)
SELECT '平台默认计费规则缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM billing_rule WHERE scope_type = 'GLOBAL' AND scope_id = '*' AND status = 1;

DROP TABLE _v18_assert;
