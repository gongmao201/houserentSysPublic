-- =====================================================================
-- V15 · 支付通道（订单 + 回调日志 + 退款）
-- 本期只接 Mock；真实微信支付只保留 Provider 骨架与配置，不伪造成功。
-- 幂等三层：payment_order.out_trade_no 唯一、callback(event_id) 唯一、deposit_transaction(biz_type,biz_id,direction) 唯一。
-- =====================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS payment_order (
    id                 VARCHAR(32)  NOT NULL,
    out_trade_no       VARCHAR(64)  NOT NULL COMMENT '商户订单号',
    biz_type           VARCHAR(16)  NOT NULL COMMENT 'BILL/DEPOSIT',
    biz_id             VARCHAR(32)  NOT NULL COMMENT '账单id或押金账本id',
    payer_id           VARCHAR(32)  NOT NULL,
    payee_id           VARCHAR(32)  DEFAULT NULL COMMENT '平台代收时为平台账户标识',
    amount_fen         BIGINT       NOT NULL COMMENT '订单金额(分)',
    channel            VARCHAR(16)  NOT NULL COMMENT 'MOCK/WECHAT',
    status             VARCHAR(16)  NOT NULL DEFAULT 'CREATED' COMMENT 'CREATED/PAID/REFUNDED/CLOSED',
    provider_trade_no  VARCHAR(64)  DEFAULT NULL,
    expire_at          DATETIME     DEFAULT NULL,
    paid_at            DATETIME     DEFAULT NULL,
    version            INT          NOT NULL DEFAULT 0,
    create_time        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time        DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_out_trade_no (out_trade_no),
    KEY idx_biz (biz_type, biz_id, status),
    KEY idx_payer (payer_id, create_time),
    KEY idx_status (status, create_time),
    CONSTRAINT ck_payment_order_status CHECK (status IN ('CREATED','PAID','REFUNDED','CLOSED')),
    CONSTRAINT ck_payment_order_amount CHECK (amount_fen > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '支付订单';

CREATE TABLE IF NOT EXISTS payment_callback_log (
    id              VARCHAR(32)  NOT NULL,
    channel         VARCHAR(16)  NOT NULL,
    event_id        VARCHAR(64)  NOT NULL COMMENT '渠道事件id，幂等键',
    out_trade_no    VARCHAR(64)  DEFAULT NULL,
    signature       VARCHAR(512) DEFAULT NULL,
    payload         TEXT         DEFAULT NULL,
    status          VARCHAR(16)  NOT NULL DEFAULT 'RECEIVED' COMMENT 'RECEIVED/SUCCESS/DUPLICATE/INVALID/FAILED',
    error_msg       VARCHAR(255) DEFAULT NULL,
    create_time     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_channel_event (channel, event_id),
    KEY idx_out_trade_no (out_trade_no),
    KEY idx_status_time (status, create_time)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '支付回调日志（幂等与审计）';

CREATE TABLE IF NOT EXISTS payment_refund (
    id                  VARCHAR(32)  NOT NULL,
    order_id            VARCHAR(32)  DEFAULT NULL,
    biz_type            VARCHAR(16)  DEFAULT NULL,
    biz_id              VARCHAR(32)  DEFAULT NULL,
    refund_no           VARCHAR(64)  NOT NULL,
    amount_fen          BIGINT       NOT NULL,
    reason              VARCHAR(255) DEFAULT NULL,
    status              VARCHAR(16)  NOT NULL DEFAULT 'CREATED' COMMENT 'CREATED/SUCCESS/FAILED',
    provider_refund_no  VARCHAR(64)  DEFAULT NULL,
    create_time         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time         DATETIME     DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_refund_no (refund_no),
    KEY idx_order (order_id, create_time),
    CONSTRAINT ck_payment_refund_amount CHECK (amount_fen > 0)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_general_ci COMMENT = '退款单';

DROP TABLE IF EXISTS _v15_assert;
CREATE TABLE _v15_assert (
    id       INT PRIMARY KEY AUTO_INCREMENT,
    rule     VARCHAR(64) NOT NULL,
    bad_rows BIGINT      NOT NULL,
    CONSTRAINT ck_v15_no_bad CHECK (bad_rows = 0)
) ENGINE = InnoDB;

INSERT INTO _v15_assert (rule, bad_rows)
SELECT 'payment_order 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'payment_order';

INSERT INTO _v15_assert (rule, bad_rows)
SELECT 'payment_callback_log 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'payment_callback_log';

INSERT INTO _v15_assert (rule, bad_rows)
SELECT 'payment_refund 缺失', CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'payment_refund';

DROP TABLE _v15_assert;
