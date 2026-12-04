package com.wt.hrentSystem.fund.service;

import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.Rows;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.fund.config.PaymentProperties;
import com.wt.hrentSystem.fund.dao.FundRepository;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 押金账本：平台代管、只增流水、扣款需租客确认。
 *
 * 不变量：
 *   amount_fen >= received_fen >= deducted_fen + refunded_fen
 *   available = received_fen - deducted_fen - refunded_fen
 * 每个入账/扣款/退款都写 deposit_transaction，唯一键 (biz_type,biz_id,direction) 防重。
 */
@Service
public class DepositService {

    private static final String PENDING_PAYMENT = "PENDING_PAYMENT";
    private static final String HELD = "HELD";
    private static final String DEDUCTION_PENDING = "DEDUCTION_PENDING";
    private static final String REFUNDED = "REFUNDED";

    @Resource
    private FundRepository repository;

    @Resource
    private V2Context v2Context;

    @Resource
    private PaymentProperties paymentProperties;

    /**查询押金账本；不存在则按租约/申请/月租懒创建，方便存量租约演示 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> ledger(String leaseId, User user) {
        Map<String, Object> lease = repository.leaseForUpdate(leaseId);
        if (lease == null) {
            throw ApiException.notFound("租约不存在");
        }
        assertAccess(user, lease);
        Map<String, Object> ledger = ensureLedger(lease, user.getId());
        return detail(ledger);
    }

    /**支付服务创建押金订单前调用，返回锁定后的账本 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> ledgerForPayment(String leaseId, User payer) {
        Map<String, Object> lease = repository.leaseForUpdate(leaseId);
        if (lease == null) {
            throw ApiException.notFound("租约不存在");
        }
        if (!v2Context.isAdmin(payer) && !payer.getId().equals(Rows.str(lease.get("tenantId")))) {
            throw ApiException.forbidden("只有租客本人可以支付押金");
        }
        return ensureLedger(lease, payer.getId());
    }

    private Map<String, Object> ensureLedger(Map<String, Object> lease, String operatorId) {
        String leaseId = Rows.str(lease.get("leaseId"));
        Map<String, Object> existing = repository.ledgerByLease(leaseId);
        if (existing != null) {
            return existing;
        }
        String tenantId = Rows.str(lease.get("tenantId"));
        String houseId = Rows.str(lease.get("houseId"));
        long amountFen = depositAmountFen(lease);
        if (amountFen <= 0) {
            throw ApiException.unprocessable("租约未约定押金，无法建立押金账本");
        }
        String id = id();
        try {
            repository.insertLedger(id, leaseId, houseId, tenantId,
                    Rows.str(lease.get("landlordId")), amountFen, PENDING_PAYMENT);
        } catch (DuplicateKeyException e) {
            // 并发下另一个请求已创建，直接复用
            Map<String, Object> concurrent = repository.ledgerByLease(leaseId);
            if (concurrent != null) {
                return concurrent;
            }
            throw e;
        }
        return repository.ledgerById(id);
    }

    private long depositAmountFen(Map<String, Object> lease) {
        long contractDeposit = Rows.longOr(lease.get("depositFen"), 0L);
        if (contractDeposit > 0) {
            return contractDeposit;
        }
        Long apply = repository.applyDepositFen(Rows.str(lease.get("houseId")), Rows.str(lease.get("tenantId")));
        if (apply != null && apply > 0) {
            return apply;
        }
        // 存量租约没有押金字段时，按一个月租金兜底；页面会标注“按一个月租金估算”
        return Rows.longOr(lease.get("moneyFen"), 0L);
    }

    /**房东/管理员发起扣款，租客确认后才真正减少押金 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> createDeduction(String ledgerId, Map<String, Object> body, User user) {
        Req.body(body);
        long amountFen = Req.fen(body, "amountFen", true);
        if (amountFen <= 0) {
            throw ApiException.bad("amountFen 必须大于 0");
        }
        String reasonType = Req.oneOf(body, "reasonType", true, "DAMAGE", "ARREARS", "CLEANING", "OTHER");
        String reason = Req.str(body, "reason", true, 500);
        String evidenceUrl = Req.str(body, "evidenceUrl", false, 500);

        Map<String, Object> ledger = repository.ledgerForUpdate(ledgerId);
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        assertLandlordOrAdmin(user, ledger);
        String status = Rows.str(ledger.get("status"));
        if (DEDUCTION_PENDING.equals(status)) {
            throw ApiException.conflict("已有待租客确认的扣款");
        }
        if (!HELD.equals(status)) {
            throw ApiException.unprocessable("当前押金状态不允许扣款：" + status);
        }
        long available = available(ledger);
        if (amountFen > available) {
            throw ApiException.unprocessable("扣款金额超过可扣押金 " + yuan(available) + " 元");
        }
        String id = id();
        repository.insertDeduction(id, ledgerId, amountFen, reasonType, reason, evidenceUrl, user.getId());
        repository.updateLedgerStatus(ledgerId, DEDUCTION_PENDING);
        return deductionDetail(repository.deductionForUpdate(id));
    }

    /**租客确认/拒绝；管理员可仲裁 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> confirmDeduction(String deductionId, Map<String, Object> body, User user) {
        Req.body(body);
        String decision = Req.oneOf(body, "decision", true, "CONFIRM", "REJECT");
        Map<String, Object> deduction = repository.deductionForUpdate(deductionId);
        if (deduction == null) {
            throw ApiException.notFound("扣款申请不存在");
        }
        if (!"PENDING".equals(Rows.str(deduction.get("status")))) {
            throw ApiException.conflict("扣款申请已处理");
        }
        Map<String, Object> ledger = repository.ledgerForUpdate(Rows.str(deduction.get("ledgerId")));
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        if (!v2Context.isAdmin(user) && !user.getId().equals(Rows.str(ledger.get("tenantId")))) {
            throw ApiException.forbidden("只有租客本人可以确认扣款");
        }
        long amountFen = Rows.longOr(deduction.get("amountFen"), 0L);
        if ("CONFIRM".equals(decision)) {
            if (amountFen > available(ledger)) {
                throw ApiException.unprocessable("可扣押金不足，无法确认");
            }
            if (repository.confirmDeduction(deductionId, "CONFIRMED", user.getId()) != 1) {
                throw ApiException.conflict("扣款申请状态已变化");
            }
            repository.addDeducted(Rows.str(ledger.get("id")), amountFen);
            insertTransaction(Rows.str(ledger.get("id")), "OUT", "DEDUCT", deductionId,
                    amountFen, "押金扣款确认", user.getId());
            repository.updateLedgerStatus(Rows.str(ledger.get("id")), HELD);
        } else {
            if (repository.confirmDeduction(deductionId, "REJECTED", user.getId()) != 1) {
                throw ApiException.conflict("扣款申请状态已变化");
            }
            repository.updateLedgerStatus(Rows.str(ledger.get("id")), HELD);
        }
        return deductionDetail(repository.deductionForUpdate(deductionId));
    }

    /**管理员结算：扣款处理完后，把剩余押金退回 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> settle(String ledgerId, Map<String, Object> body, User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可结算押金");
        }
        Map<String, Object> ledger = repository.ledgerForUpdate(ledgerId);
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        if (repository.countPendingDeductions(ledgerId) > 0) {
            throw ApiException.conflict("仍有待确认扣款，不能结算");
        }
        long available = available(ledger);
        if (available > 0) {
            insertTransaction(ledgerId, "OUT", "REFUND", "SETTLE-" + id(),
                    available, remark(body, "押金结算退款"), user.getId());
            repository.addRefunded(ledgerId, available);
        }
        repository.updateLedgerStatus(ledgerId, REFUNDED);
        return detail(repository.ledgerById(ledgerId));
    }

    /**演示用：管理员手工退押金，不改真实渠道；生产由真实退款回调驱动 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> mockRefund(String ledgerId, Map<String, Object> body, User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可退押金");
        }
        if (!paymentProperties.getMock().isEnabled()) {
            throw ApiException.unprocessable("Mock 支付未启用");
        }
        Map<String, Object> ledger = repository.ledgerForUpdate(ledgerId);
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        long available = available(ledger);
        if (available <= 0) {
            throw ApiException.unprocessable("没有可退押金");
        }
        Long requested = body == null ? null : Req.fen(body, "amountFen", false);
        long amountFen = requested == null || requested <= 0 ? available : requested;
        if (amountFen > available) {
            throw ApiException.unprocessable("退款金额超过可退押金 " + yuan(available) + " 元");
        }
        String refundNo = "MOCKRF" + id();
        insertTransaction(ledgerId, "OUT", "REFUND", refundNo, amountFen,
                remark(body, "模拟退押金"), user.getId());
        repository.addRefunded(ledgerId, amountFen);
        repository.updateLedgerStatus(ledgerId,
                available(ledger) - amountFen <= 0 ? REFUNDED : HELD);
        Map<String, Object> out = detail(repository.ledgerById(ledgerId));
        out.put("refundNo", refundNo);
        out.put("mock", true);
        out.put("notice", "演示退款，未调用真实微信支付");
        return out;
    }

    /**支付回调成功后入账；由 PaymentService 在同一事务中调用。bizId 可能是账本 ID 或租约 ID */
    @Transactional(rollbackFor = Exception.class)
    public void applyPayment(String ledgerOrLeaseId, String orderId, long amountFen, String operatorId) {
        Map<String, Object> ledger = ledgerForUpdate(ledgerOrLeaseId);
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        long received = Rows.longOr(ledger.get("receivedFen"), 0L);
        long total = Rows.longOr(ledger.get("amountFen"), 0L);
        if (received + amountFen > total) {
            throw ApiException.unprocessable("支付金额超过应收押金");
        }
        String ledgerId = Rows.str(ledger.get("id"));
        repository.addReceived(ledgerId, amountFen);
        insertTransaction(ledgerId, "IN", "PAYMENT", orderId, amountFen, "押金支付到账", operatorId);
    }

    /**退款回调成功后出账；由 PaymentService 在同一事务中调用。bizId 可能是账本 ID 或租约 ID */
    @Transactional(rollbackFor = Exception.class)
    public void applyRefund(String ledgerOrLeaseId, String refundNo, long amountFen, String operatorId) {
        Map<String, Object> ledger = ledgerForUpdate(ledgerOrLeaseId);
        if (ledger == null) {
            throw ApiException.notFound("押金账本不存在");
        }
        if (amountFen > available(ledger)) {
            throw ApiException.unprocessable("退款金额超过可退押金");
        }
        String ledgerId = Rows.str(ledger.get("id"));
        repository.addRefunded(ledgerId, amountFen);
        insertTransaction(ledgerId, "OUT", "REFUND", refundNo, amountFen, "押金退款", operatorId);
        long left = available(repository.ledgerForUpdate(ledgerId));
        if (left <= 0) {
            repository.updateLedgerStatus(ledgerId, REFUNDED);
        }
    }

    public Map<String, Object> detail(Map<String, Object> ledger) {
        if (ledger == null) {
            return null;
        }
        Map<String, Object> out = new LinkedHashMap<>(ledger);
        out.put("availableFen", available(ledger));
        out.put("transactions", repository.transactions(Rows.str(ledger.get("id"))));
        out.put("deductions", repository.deductions(Rows.str(ledger.get("id"))));
        return out;
    }

    private Map<String, Object> deductionDetail(Map<String, Object> deduction) {
        if (deduction == null) {
            return new LinkedHashMap<>();
        }
        Map<String, Object> out = new LinkedHashMap<>(deduction);
        out.put("notice", "扣款需租客确认后生效");
        return out;
    }

    private void assertAccess(User user, Map<String, Object> lease) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        if (!user.getId().equals(Rows.str(lease.get("tenantId")))
                && !user.getId().equals(Rows.str(lease.get("landlordId")))) {
            throw ApiException.forbidden("无权查看该押金账本");
        }
    }

    private void assertLandlordOrAdmin(User user, Map<String, Object> ledger) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        if (!user.getId().equals(Rows.str(ledger.get("landlordId")))) {
            throw ApiException.forbidden("只有房东或管理员可以发起扣款");
        }
    }

    /**支付订单 biz_id 是租约号；兼容直接传账本 ID 的调用 */
    private Map<String, Object> ledgerForUpdate(String ledgerOrLeaseId) {
        Map<String, Object> ledger = repository.ledgerForUpdate(ledgerOrLeaseId);
        if (ledger == null) {
            ledger = repository.ledgerByLeaseForUpdate(ledgerOrLeaseId);
        }
        return ledger;
    }

    private long available(Map<String, Object> ledger) {        return Math.max(Rows.longOr(ledger.get("receivedFen"), 0L)
                - Rows.longOr(ledger.get("deductedFen"), 0L)
                - Rows.longOr(ledger.get("refundedFen"), 0L), 0L);
    }

    private void insertTransaction(String ledgerId, String direction, String bizType, String bizId,
                                   long amountFen, String remark, String operatorId) {
        try {
            repository.insertTransaction(id(), ledgerId, direction, bizType, bizId,
                    amountFen, remark, operatorId);
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("该笔押金流水已入账，请勿重复提交");
        }
    }

    private String remark(Map<String, Object> body, String fallback) {
        if (body == null) {
            return fallback;
        }
        Object value = body.get("remark");
        return value == null ? fallback : String.valueOf(value);
    }

    private String yuan(long fen) {
        return BigDecimal.valueOf(fen).divide(BigDecimal.valueOf(100), 2, BigDecimal.ROUND_HALF_UP).toPlainString();
    }

    private String id() {
        return UUID.randomUUID().toString().replace("-", "");
    }
}
