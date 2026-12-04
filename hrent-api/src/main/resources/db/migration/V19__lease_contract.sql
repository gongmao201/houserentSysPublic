-- =====================================================================
-- V19 · 合同签约前状态机（docs/46 P1-3）
-- 口径：
--   1) 与运行时租约 hrent_house_renting 的 4 个履约态解耦：
--      合同负责「签约前」，租约负责「签约后」；
--   2) 签约前 4 态：DRAFT → PENDING_TENANT → PENDING_LANDLORD → PENDING_SIGN；
--      SIGNED 后由服务层创建运行时租约并回填 lease_id；
--   3) 续租不改旧合同，新建一条 DRAFT，renewal_of 指向原合同。
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS lease_contract (
    id               VARCHAR(32)  NOT NULL,
    contract_no      VARCHAR(32)  NOT NULL COMMENT '合同编号 HT-YYYYMMDD-XXXX',
    house_id         VARCHAR(32)  NOT NULL,
    landlord_id      VARCHAR(32)  NOT NULL,
    tenant_id        VARCHAR(32)  NOT NULL,
    start_date       DATE         NOT NULL,
    end_date         DATE         NOT NULL,
    rent_fen         BIGINT       NOT NULL COMMENT '月租(分)',
    deposit_fen      BIGINT       NOT NULL DEFAULT 0 COMMENT '押金(分)',
    pay_day          TINYINT UNSIGNED NOT NULL DEFAULT 5,
    status           VARCHAR(24)  NOT NULL DEFAULT 'DRAFT'
                     COMMENT 'DRAFT/PENDING_TENANT/PENDING_LANDLORD/PENDING_SIGN/SIGNED/CANCELLED',
    renewal_of       VARCHAR(32)  DEFAULT NULL COMMENT '续租来源合同id',
    lease_id         VARCHAR(32)  DEFAULT NULL COMMENT '签署后生成的运行时租约id',
    template_version VARCHAR(16)  NOT NULL DEFAULT 'v1',
    remark           VARCHAR(500) DEFAULT NULL,
    version          INT          NOT NULL DEFAULT 0,
    create_by        VARCHAR(32)  DEFAULT NULL,
    create_time      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time      DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_contract_no (contract_no),
    KEY idx_landlord_status (landlord_id, status, create_time),
    KEY idx_tenant_status (tenant_id, status, create_time),
    KEY idx_house_status (house_id, status),
    KEY idx_renewal (renewal_of),
    CONSTRAINT ck_lease_contract_status CHECK
        (status IN ('DRAFT','PENDING_TENANT','PENDING_LANDLORD','PENDING_SIGN','SIGNED','CANCELLED')),
    CONSTRAINT ck_lease_contract_date CHECK (end_date > start_date),
    CONSTRAINT ck_lease_contract_amount CHECK (rent_fen > 0 AND deposit_fen >= 0),
    CONSTRAINT ck_lease_contract_pay_day CHECK (pay_day BETWEEN 1 AND 28)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '租赁合同（签约前状态机）';

CREATE TABLE IF NOT EXISTS lease_contract_log (
    id           VARCHAR(32) NOT NULL,
    contract_id  VARCHAR(32) NOT NULL,
    action       VARCHAR(24) NOT NULL
                 COMMENT 'CREATE/UPDATE/SUBMIT/TENANT_CONFIRM/LANDLORD_CONFIRM/SIGN/CANCEL/RENEW',
    from_status  VARCHAR(24) DEFAULT NULL,
    to_status    VARCHAR(24) DEFAULT NULL,
    operator_id  VARCHAR(32) DEFAULT NULL,
    remark       VARCHAR(255) DEFAULT NULL,
    create_time  DATETIME    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_contract_time (contract_id, create_time),
    CONSTRAINT ck_contract_log_action CHECK
        (action IN ('CREATE','UPDATE','SUBMIT','TENANT_CONFIRM','LANDLORD_CONFIRM','SIGN','CANCEL','RENEW'))
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '合同操作日志（只增不改）';

-- 迁移断言：两张表必须存在
DROP TABLE IF EXISTS _v19_assert;
CREATE TABLE _v19_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v19_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v19_assert (rule, bad_rows)
SELECT 'lease_contract 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'lease_contract';

INSERT INTO _v19_assert (rule, bad_rows)
SELECT 'lease_contract_log 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'lease_contract_log';

DROP TABLE _v19_assert;
