package com.wt.hrentSystem.fund.dao;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 押金 / 支付 / 电子签的 SQL 收口。
 * 约定：
 * - 金额列全部 BIGINT 分，不使用 DOUBLE；
 * - 需要并发控制的地方提供 *ForUpdate 方法，必须在 @Transactional 内调用；
 * - 查询结果用驼峰别名，Service 不再做列名映射。
 */
@Repository
public class FundRepository {

    private static final String LEDGER_COLUMNS =
            "id, lease_id AS leaseId, house_id AS houseId, tenant_id AS tenantId, " +
                    "landlord_id AS landlordId, amount_fen AS amountFen, received_fen AS receivedFen, " +
                    "deducted_fen AS deductedFen, refunded_fen AS refundedFen, status, custodian, " +
                    "version, DATE_FORMAT(create_time,'%Y-%m-%d %H:%i:%s') AS createTime, " +
                    "DATE_FORMAT(update_time,'%Y-%m-%d %H:%i:%s') AS updateTime";

    private static final String ORDER_COLUMNS =
            "id, out_trade_no AS outTradeNo, biz_type AS bizType, biz_id AS bizId, payer_id AS payerId, " +
                    "payee_id AS payeeId, amount_fen AS amountFen, channel, status, " +
                    "provider_trade_no AS providerTradeNo, " +
                    "DATE_FORMAT(expire_at,'%Y-%m-%d %H:%i:%s') AS expireAt, " +
                    "DATE_FORMAT(paid_at,'%Y-%m-%d %H:%i:%s') AS paidAt, " +
                    "version, DATE_FORMAT(create_time,'%Y-%m-%d %H:%i:%s') AS createTime, " +
                    "DATE_FORMAT(update_time,'%Y-%m-%d %H:%i:%s') AS updateTime";

    private static final String DEDUCTION_COLUMNS =
            "id, ledger_id AS ledgerId, amount_fen AS amountFen, reason_type AS reasonType, reason, " +
                    "evidence_url AS evidenceUrl, status, initiator_id AS initiatorId, " +
                    "confirm_id AS confirmId, " +
                    "DATE_FORMAT(confirm_time,'%Y-%m-%d %H:%i:%s') AS confirmTime, version, " +
                    "DATE_FORMAT(create_time,'%Y-%m-%d %H:%i:%s') AS createTime, " +
                    "DATE_FORMAT(update_time,'%Y-%m-%d %H:%i:%s') AS updateTime";

    private final JdbcTemplate jdbcTemplate;

    public FundRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    // ==================== 租约 / 账单 ====================

    public Map<String, Object> lease(String leaseId) {
        return first(jdbcTemplate.queryForList(
                "SELECT g.id AS leaseId, g.house_id AS houseId, g.tenant_id AS tenantId, " +
                        "g.money_fen AS moneyFen, g.deposit_fen AS depositFen, g.status AS statusCode, " +
                        "g.contract AS contract, h.create_by AS landlordId, h.address AS houseTitle " +
                        "FROM hrent_house_renting g LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "WHERE g.id = ? AND g.del_flag = 0 LIMIT 1", leaseId));
    }

    public Map<String, Object> leaseForUpdate(String leaseId) {
        return first(jdbcTemplate.queryForList(
                "SELECT g.id AS leaseId, g.house_id AS houseId, g.tenant_id AS tenantId, " +
                        "g.money_fen AS moneyFen, g.deposit_fen AS depositFen, g.status AS statusCode, " +
                        "g.contract AS contract, h.create_by AS landlordId, h.address AS houseTitle " +
                        "FROM hrent_house_renting g LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "WHERE g.id = ? AND g.del_flag = 0 FOR UPDATE", leaseId));
    }

    public Map<String, Object> bill(String billId) {
        return first(jdbcTemplate.queryForList(
                "SELECT r.id AS billId, r.renting_id AS leaseId, r.period AS period, " +
                        "r.amount_fen AS amountFen, r.paid_fen AS paidFen, r.bill_status AS billStatus, " +
                        "DATE_FORMAT(r.payable_time,'%Y-%m-%d') AS payableDate, r.tenant_id AS tenantId, " +
                        "h.create_by AS landlordId, h.address AS houseTitle, g.contract AS contract " +
                        "FROM hrent_rent r " +
                        "LEFT JOIN hrent_house_renting g ON g.id = r.renting_id " +
                        "LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "WHERE r.id = ? AND r.del_flag = 0 LIMIT 1", billId));
    }

    public Map<String, Object> billForUpdate(String billId) {
        return first(jdbcTemplate.queryForList(
                "SELECT r.id AS billId, r.renting_id AS leaseId, r.period AS period, " +
                        "r.amount_fen AS amountFen, r.paid_fen AS paidFen, r.bill_status AS billStatus, " +
                        "DATE_FORMAT(r.payable_time,'%Y-%m-%d') AS payableDate, r.tenant_id AS tenantId, " +
                        "h.create_by AS landlordId, h.address AS houseTitle, g.contract AS contract " +
                        "FROM hrent_rent r " +
                        "LEFT JOIN hrent_house_renting g ON g.id = r.renting_id " +
                        "LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "WHERE r.id = ? AND r.del_flag = 0 FOR UPDATE", billId));
    }

    public Long applyDepositFen(String houseId, String tenantId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT deposit_fen AS depositFen FROM hrent_apply_rent " +
                        "WHERE house_id = ? AND apply_user_id = ? AND del_flag = 0 " +
                        "ORDER BY create_time DESC LIMIT 1", houseId, tenantId);
        Map<String, Object> row = first(rows);
        return row == null || row.get("depositFen") == null ? null : ((Number) row.get("depositFen")).longValue();
    }

    // ==================== 押金账本 ====================

    public Map<String, Object> ledgerByLease(String leaseId) {
        return ledger("SELECT " + LEDGER_COLUMNS + " FROM deposit_ledger WHERE lease_id = ? LIMIT 1", leaseId);
    }

    public Map<String, Object> ledgerById(String ledgerId) {
        return ledger("SELECT " + LEDGER_COLUMNS + " FROM deposit_ledger WHERE id = ? LIMIT 1", ledgerId);
    }

    public Map<String, Object> ledgerForUpdate(String ledgerId) {
        return ledger("SELECT " + LEDGER_COLUMNS + " FROM deposit_ledger WHERE id = ? FOR UPDATE", ledgerId);
    }

    /**支付订单的 biz_id 存的是租约号，回调入账时按租约反查并锁定账本 */
    public Map<String, Object> ledgerByLeaseForUpdate(String leaseId) {
        return ledger("SELECT " + LEDGER_COLUMNS + " FROM deposit_ledger WHERE lease_id = ? FOR UPDATE", leaseId);
    }

    public List<Map<String, Object>> transactions(String ledgerId) {
        return jdbcTemplate.queryForList(
                "SELECT id, direction, biz_type AS bizType, biz_id AS bizId, amount_fen AS amountFen, " +
                        "remark, operator_id AS operatorId, " +
                        "DATE_FORMAT(create_time,'%Y-%m-%d %H:%i:%s') AS createTime " +
                        "FROM deposit_transaction WHERE ledger_id = ? ORDER BY create_time ASC", ledgerId);
    }

    public List<Map<String, Object>> deductions(String ledgerId) {
        return jdbcTemplate.queryForList(
                "SELECT id, amount_fen AS amountFen, reason_type AS reasonType, reason, " +
                        "evidence_url AS evidenceUrl, status, initiator_id AS initiatorId, " +
                        "confirm_id AS confirmId, " +
                        "DATE_FORMAT(confirm_time,'%Y-%m-%d %H:%i:%s') AS confirmTime, " +
                        "DATE_FORMAT(create_time,'%Y-%m-%d %H:%i:%s') AS createTime " +
                        "FROM deposit_deduction WHERE ledger_id = ? ORDER BY create_time DESC", ledgerId);
    }

    public int insertLedger(String id, String leaseId, String houseId, String tenantId, String landlordId,
                            long amountFen, String status) {
        return jdbcTemplate.update(
                "INSERT INTO deposit_ledger " +
                        "(id,lease_id,house_id,tenant_id,landlord_id,amount_fen,received_fen,deducted_fen," +
                        "refunded_fen,status,custodian,version,create_time) " +
                        "VALUES (?,?,?,?,?,?,0,0,0,?,'PLATFORM',0,NOW())",
                id, leaseId, houseId, tenantId, landlordId, amountFen, status);
    }

    public int addReceived(String ledgerId, long amountFen) {
        // MySQL 赋值按从左到右求值：先算 status（用旧 received_fen），再累加，避免重复加一次
        return jdbcTemplate.update(
                "UPDATE deposit_ledger SET " +
                        "status = CASE WHEN received_fen + ? >= amount_fen THEN 'HELD' ELSE status END, " +
                        "received_fen = received_fen + ?, version = version + 1 WHERE id = ?",
                amountFen, amountFen, ledgerId);
    }

    public int addDeducted(String ledgerId, long amountFen) {
        return jdbcTemplate.update(
                "UPDATE deposit_ledger SET deducted_fen = deducted_fen + ?, version = version + 1 " +
                        "WHERE id = ?", amountFen, ledgerId);
    }

    public int addRefunded(String ledgerId, long amountFen) {
        return jdbcTemplate.update(
                "UPDATE deposit_ledger SET refunded_fen = refunded_fen + ?, version = version + 1 " +
                        "WHERE id = ?", amountFen, ledgerId);
    }

    public int updateLedgerStatus(String ledgerId, String status) {
        return jdbcTemplate.update(
                "UPDATE deposit_ledger SET status = ?, version = version + 1 WHERE id = ?", status, ledgerId);
    }

    public int insertTransaction(String id, String ledgerId, String direction, String bizType,
                                 String bizId, long amountFen, String remark, String operatorId) {
        return jdbcTemplate.update(
                "INSERT INTO deposit_transaction " +
                        "(id,ledger_id,direction,biz_type,biz_id,amount_fen,remark,operator_id,create_time) " +
                        "VALUES (?,?,?,?,?,?,?,?,NOW())",
                id, ledgerId, direction, bizType, bizId, amountFen, remark, operatorId);
    }

    public int insertDeduction(String id, String ledgerId, long amountFen, String reasonType,
                               String reason, String evidenceUrl, String initiatorId) {
        return jdbcTemplate.update(
                "INSERT INTO deposit_deduction " +
                        "(id,ledger_id,amount_fen,reason_type,reason,evidence_url,status,initiator_id,version,create_time) " +
                        "VALUES (?,?,?,?,?,?, 'PENDING', ?,0,NOW())",
                id, ledgerId, amountFen, reasonType, reason, evidenceUrl, initiatorId);
    }

    public Map<String, Object> deductionForUpdate(String deductionId) {
        return first(jdbcTemplate.queryForList(
                "SELECT " + DEDUCTION_COLUMNS + " FROM deposit_deduction WHERE id = ? FOR UPDATE", deductionId));
    }

    public int confirmDeduction(String deductionId, String status, String confirmId) {
        return jdbcTemplate.update(
                "UPDATE deposit_deduction SET status = ?, confirm_id = ?, confirm_time = NOW(), " +
                        "version = version + 1 WHERE id = ? AND status = 'PENDING'",
                status, confirmId, deductionId);
    }

    public int countPendingDeductions(String ledgerId) {
        Long count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM deposit_deduction WHERE ledger_id = ? AND status = 'PENDING'",
                Long.class, ledgerId);
        return count == null ? 0 : count.intValue();
    }

    // ==================== 支付订单 ====================

    public Map<String, Object> orderByOutTradeNo(String outTradeNo) {
        return order("SELECT " + ORDER_COLUMNS + " FROM payment_order WHERE out_trade_no = ? LIMIT 1", outTradeNo);
    }

    public Map<String, Object> orderById(String orderId) {
        return order("SELECT " + ORDER_COLUMNS + " FROM payment_order WHERE id = ? LIMIT 1", orderId);
    }

    public Map<String, Object> orderForUpdate(String orderId) {
        return order("SELECT " + ORDER_COLUMNS + " FROM payment_order WHERE id = ? FOR UPDATE", orderId);
    }

    public Map<String, Object> activeOrder(String bizType, String bizId, String payerId) {
        return order("SELECT " + ORDER_COLUMNS + " FROM payment_order " +
                "WHERE biz_type = ? AND biz_id = ? AND payer_id = ? " +
                "AND status IN ('CREATED','PAID') ORDER BY create_time DESC LIMIT 1",
                bizType, bizId, payerId);
    }

    public List<Map<String, Object>> orders(String status, String channel, int offset, int limit) {
        StringBuilder sql = new StringBuilder(
                "SELECT id, out_trade_no AS outTradeNo, biz_type AS bizType, biz_id AS bizId, " +
                        "payer_id AS payerId, amount_fen AS amountFen, channel, status, " +
                        "provider_trade_no AS providerTradeNo, expire_at AS expireAt, paid_at AS paidAt, " +
                        "create_time AS createTime FROM payment_order WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (status != null && !status.trim().isEmpty()) {
            sql.append(" AND status = ?");
            args.add(status);
        }
        if (channel != null && !channel.trim().isEmpty()) {
            sql.append(" AND channel = ?");
            args.add(channel);
        }
        sql.append(" ORDER BY create_time DESC LIMIT ? OFFSET ?");
        args.add(limit);
        args.add(offset);
        return jdbcTemplate.queryForList(sql.toString(), args.toArray());
    }

    public long countOrders(String status, String channel) {
        StringBuilder sql = new StringBuilder("SELECT COUNT(*) FROM payment_order WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (status != null && !status.trim().isEmpty()) {
            sql.append(" AND status = ?");
            args.add(status);
        }
        if (channel != null && !channel.trim().isEmpty()) {
            sql.append(" AND channel = ?");
            args.add(channel);
        }
        Long value = jdbcTemplate.queryForObject(sql.toString(), Long.class, args.toArray());
        return value == null ? 0L : value;
    }

    public int insertOrder(String id, String outTradeNo, String bizType, String bizId, String payerId,
                           String payeeId, long amountFen, String channel, String status, String expireAt) {
        return jdbcTemplate.update(
                "INSERT INTO payment_order " +
                        "(id,out_trade_no,biz_type,biz_id,payer_id,payee_id,amount_fen,channel,status," +
                        "expire_at,version,create_time) VALUES (?,?,?,?,?,?,?,?,?,?,0,NOW())",
                id, outTradeNo, bizType, bizId, payerId, payeeId, amountFen, channel, status, expireAt);
    }

    public int markPaid(String orderId, String providerTradeNo) {
        return jdbcTemplate.update(
                "UPDATE payment_order SET status = 'PAID', provider_trade_no = ?, paid_at = NOW(), " +
                        "version = version + 1 WHERE id = ? AND status = 'CREATED'",
                providerTradeNo, orderId);
    }

    public int markRefunded(String orderId) {
        return jdbcTemplate.update(
                "UPDATE payment_order SET status = 'REFUNDED', version = version + 1 " +
                        "WHERE id = ? AND status = 'PAID'", orderId);
    }

    public void markExpired(String orderId) {
        jdbcTemplate.update("UPDATE payment_order SET status = 'CLOSED', version = version + 1 " +
                "WHERE id = ? AND status = 'CREATED' AND expire_at < NOW()", orderId);
    }

    // ==================== 回调 / 退款 ====================

    public int insertCallback(String id, String channel, String eventId, String outTradeNo,
                              String signature, String payload, String status) {
        return jdbcTemplate.update(
                "INSERT INTO payment_callback_log " +
                        "(id,channel,event_id,out_trade_no,signature,payload,status,create_time) " +
                        "VALUES (?,?,?,?,?,?,?,NOW())",
                id, channel, eventId, outTradeNo, signature, payload, status);
    }

    public int updateCallback(String channel, String eventId, String status, String error) {
        return jdbcTemplate.update(
                "UPDATE payment_callback_log SET status = ?, error_msg = ? " +
                        "WHERE channel = ? AND event_id = ?",
                status, error, channel, eventId);
    }

    public Map<String, Object> callback(String channel, String eventId) {
        return first(jdbcTemplate.queryForList(
                "SELECT id, channel, event_id AS eventId, out_trade_no AS outTradeNo, status, " +
                        "error_msg AS errorMsg, create_time AS createTime " +
                        "FROM payment_callback_log WHERE channel = ? AND event_id = ? LIMIT 1",
                channel, eventId));
    }

    /**账单入账：全额才置 PAID/state=2；部分付款保留原状态，只累加 paid_fen */
    public int applyBillPayment(String billId, long amountFen) {
        // 先算 bill_status/state（用旧 paid_fen），最后累加 paid_fen；MySQL 赋值从左到右
        return jdbcTemplate.update(
                "UPDATE hrent_rent SET " +
                        "bill_status = CASE WHEN paid_fen + ? >= amount_fen THEN 'PAID' ELSE bill_status END, " +
                        "state = CASE WHEN paid_fen + ? >= amount_fen THEN 2 ELSE state END, " +
                        "paid_fen = paid_fen + ?, pay_time = NOW(), confirm_at = NOW(), " +
                        "channel = 'mock', version = version + 1 " +
                        "WHERE id = ? AND paid_fen + ? <= amount_fen",
                amountFen, amountFen, amountFen, billId, amountFen);
    }

    public int insertRefund(String id, String orderId, String bizType, String bizId,
                            String refundNo, long amountFen, String reason, String status) {
        return jdbcTemplate.update(
                "INSERT INTO payment_refund " +
                        "(id,order_id,biz_type,biz_id,refund_no,amount_fen,reason,status,create_time) " +
                        "VALUES (?,?,?,?,?,?,?,?,NOW())",
                id, orderId, bizType, bizId, refundNo, amountFen, reason, status);
    }

    public int updateRefund(String refundNo, String status, String providerRefundNo) {
        return jdbcTemplate.update(
                "UPDATE payment_refund SET status = ?, provider_refund_no = ? WHERE refund_no = ?",
                status, providerRefundNo, refundNo);
    }

    // ==================== 电子签 ====================

    public int insertEsign(String id, String leaseId, String contractId, String provider,
                           String taskNo, String signUrl) {
        return jdbcTemplate.update(
                "INSERT INTO esign_task " +
                        "(id,lease_id,contract_id,provider,task_no,status,sign_url,create_time) " +
                        "VALUES (?,?,?,?,?, 'CREATED', ?, NOW())",
                id, leaseId, contractId, provider, taskNo, signUrl);
    }

    public Map<String, Object> esignById(String taskId) {
        return first(jdbcTemplate.queryForList(
                "SELECT id, lease_id AS leaseId, contract_id AS contractId, provider, task_no AS taskNo, " +
                        "status, sign_url AS signUrl, signed_pdf_url AS signedPdfUrl, create_time AS createTime " +
                        "FROM esign_task WHERE id = ? LIMIT 1", taskId));
    }

    public Map<String, Object> esignByTaskNo(String taskNo) {
        return first(jdbcTemplate.queryForList(
                "SELECT id, lease_id AS leaseId, contract_id AS contractId, provider, task_no AS taskNo, " +
                        "status, sign_url AS signUrl, signed_pdf_url AS signedPdfUrl, create_time AS createTime " +
                        "FROM esign_task WHERE task_no = ? LIMIT 1", taskNo));
    }

    public int signEsign(String taskId, String signedPdfUrl) {
        return jdbcTemplate.update(
                "UPDATE esign_task SET status = 'SIGNED', signed_pdf_url = ? " +
                        "WHERE id = ? AND status IN ('CREATED','SIGNING')", signedPdfUrl, taskId);
    }

    // ==================== 工具 ====================

    private Map<String, Object> ledger(String sql, String id) {
        return first(jdbcTemplate.queryForList(sql, id));
    }

    private Map<String, Object> order(String sql, Object... args) {
        return first(jdbcTemplate.queryForList(sql, args));
    }

    private Map<String, Object> first(List<Map<String, Object>> rows) {
        return rows == null || rows.isEmpty() ? null : new LinkedHashMap<>(rows.get(0));
    }
}
