-- =====================================================================
-- V12 · 押金平台代管（账本 + 流水 + 扣款）
-- 口径：押金本金与平台自有资金分账；本期不收平台服务费。
-- 金额一律 BIGINT 分；所有状态变更由服务层 + 唯一键双重幂等。
-- =====================================================================

SET NAMES utf8mb4;

-- 租约补押金字段：存量申请表的 deposit_fen 仍保留，租约侧用于合同约定押金
ALTER TABLE hrent_house_renting
    ADD COLUMN deposit_fen BIGINT DEFAULT NULL COMMENT '合同押金(分)' AFTER money_fen;

CREATE TABLE IF NOT EXISTS deposit_ledger (
    id              VARCHAR(32)  NOT NULL,
    lease_id        VARCHAR(32)  NOT NULL COMMENT '租约id',
    house_id        VARCHAR(32)  DEFAULT NULL,
    tenant_id       VARCHAR(32)  NOT NULL,
    landlord_id     VARCHAR(32)  DEFAULT NULL,
    amount_fen      BIGINT       NOT NULL COMMENT '应收押金(分)',
    received_fen    BIGINT       NOT NULL DEFAULT 0 COMMENT '已收押金(分)',
    deducted_fen    BIGINT       NOT NULL DEFAULT 0 COMMENT '已确认扣款(分)',
    refunded_fen    BIGINT       NOT NULL DEFAULT 0 COMMENT '已退押金(分)',
    status          VARCHAR(24)  NOT NULL DEFAULT 'PENDING_PAYMENT'
                    COMMENT 'PENDING_PAYMENT/HELD/DEDUCTION_PENDING/REFUNDED/CLOSED',
    custodian       VARCHAR(16)  NOT NULL DEFAULT 'PLATFORM' COMMENT 'PLATFORM',
    version         INT          NOT NULL DEFAULT 0,
    create_time     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time     DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_lease (lease_id),
    KEY idx_tenant_status (tenant_id, status),
    KEY idx_landlord_status (landlord_id, status),
    CONSTRAINT ck_deposit_ledger_status CHECK
        (status IN ('PENDING_PAYMENT','HELD','DEDUCTION_PENDING','REFUNDED','CLOSED')),
    CONSTRAINT ck_deposit_ledger_amount CHECK
        (amount_fen >= 0 AND received_fen >= 0 AND deducted_fen >= 0 AND refunded_fen >= 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '押金账本（平台代管）';

CREATE TABLE IF NOT EXISTS deposit_transaction (
    id              VARCHAR(32)  NOT NULL,
    ledger_id       VARCHAR(32)  NOT NULL,
    direction       VARCHAR(8)   NOT NULL COMMENT 'IN/OUT',
    biz_type        VARCHAR(24)  NOT NULL COMMENT 'PAYMENT/DEDUCT/REFUND/ADJUST',
    biz_id          VARCHAR(64)  NOT NULL COMMENT '业务幂等键',
    amount_fen      BIGINT       NOT NULL COMMENT '正数金额(分)',
    remark          VARCHAR(255) DEFAULT NULL,
    operator_id     VARCHAR(32)  DEFAULT NULL,
    create_time     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_biz (biz_type, biz_id, direction),
    KEY idx_ledger (ledger_id, create_time),
    CONSTRAINT ck_deposit_tx_direction CHECK (direction IN ('IN','OUT')),
    CONSTRAINT ck_deposit_tx_amount CHECK (amount_fen > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '押金流水（只增不改）';

CREATE TABLE IF NOT EXISTS deposit_deduction (
    id              VARCHAR(32)  NOT NULL,
    ledger_id       VARCHAR(32)  NOT NULL,
    amount_fen      BIGINT       NOT NULL,
    reason_type     VARCHAR(24)  NOT NULL COMMENT 'DAMAGE/ARREARS/CLEANING/OTHER',
    reason          VARCHAR(500) NOT NULL,
    evidence_url    VARCHAR(500) DEFAULT NULL,
    status          VARCHAR(24)  NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/CONFIRMED/REJECTED/CANCELLED',
    initiator_id    VARCHAR(32)  NOT NULL,
    confirm_id      VARCHAR(32)  DEFAULT NULL,
    confirm_time    DATETIME     DEFAULT NULL,
    version         INT          NOT NULL DEFAULT 0,
    create_time     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time     DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_ledger_status (ledger_id, status, create_time),
    CONSTRAINT ck_deposit_ded_status CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED')),
    CONSTRAINT ck_deposit_ded_amount CHECK (amount_fen > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '押金扣款申请';

-- 迁移断言：三张表与租约押金列必须存在
DROP TABLE IF EXISTS _v12_assert;
CREATE TABLE _v12_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v12_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v12_assert (rule, bad_rows)
SELECT 'deposit_ledger 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'deposit_ledger';

INSERT INTO _v12_assert (rule, bad_rows)
SELECT 'deposit_transaction 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'deposit_transaction';

INSERT INTO _v12_assert (rule, bad_rows)
SELECT 'deposit_deduction 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'deposit_deduction';

INSERT INTO _v12_assert (rule, bad_rows)
SELECT 'hrent_house_renting.deposit_fen 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.columns
WHERE table_schema = DATABASE() AND table_name = 'hrent_house_renting' AND column_name = 'deposit_fen';

DROP TABLE _v12_assert;
