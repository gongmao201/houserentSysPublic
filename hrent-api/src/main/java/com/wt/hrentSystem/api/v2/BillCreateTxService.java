package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.api.dao.V2Mapper;
import com.wt.hrentSystem.bill.dao.BillItemDao;
import com.wt.hrentSystem.bill.entity.BillItem;
import com.wt.hrentSystem.billing.dao.BillLogDao;
import com.wt.hrentSystem.billing.service.BillingRuleService;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.time.YearMonth;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 账单创建的事务边界（docs/46 P0-5）。
 *
 * 为什么单独一个 bean：Spring 的 @Transactional 靠代理生效，
 * 原实现 monthlyGenerate → this.createBill() 是自调用，事务不生效，
 * 明细插入失败时主账单已经落库，留下 SUM(items) != amount 的孤儿账单。
 * 把 createBill 抽到本类后，BillService 通过注入的代理调用，主表 + 明细同生共死。
 */
@Service
public class BillCreateTxService {

    @Resource
    private V2Mapper v2Mapper;

    @Resource
    private BillItemDao billItemDao;

    @Resource
    private BillLogDao billLogDao;

    /** 计费规则：HOUSE > LANDLORD > GLOBAL；无规则时保持月付/5日/租约租金 */
    @Resource
    private BillingRuleService billingRuleService;

    /**
     * 单条建账：重复账期 409；金额取租约月租，同步写 RENT 明细。
     * 任一步抛异常（含明细插入失败）整体回滚。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> createBill(Map<String, Object> renting, String period, String operatorId) {
        String rentingId = Rows.str(renting.get("rentingId"));
        if (v2Mapper.findBillIdByRentingPeriod(rentingId, period) != null) {
            throw ApiException.conflict("该租约该账期已生成账单");
        }
        Long moneyFen = Rows.lng(renting.get("moneyFen"));
        if (moneyFen == null || moneyFen <= 0) {
            throw ApiException.unprocessable("租约未回填月租(分)，无法生成账单");
        }
        // 计费规则只改变「金额/应缴日」，不改账单表结构；无规则时与存量行为一致
        BillingRuleService.Terms terms = billingRuleService.terms(
                Rows.str(renting.get("houseId")), Rows.str(renting.get("landlordId")), moneyFen);
        long amountFen = terms.rentFen(moneyFen);
        if (amountFen <= 0) {
            throw ApiException.unprocessable("计费规则金额非法，无法生成账单");
        }
        String tenantId = Rows.str(renting.get("tenantId"));
        String billId = UUID.randomUUID().toString().replace("-", "");
        String payableDate = terms.payableDate(YearMonth.parse(period));
        try {
            v2Mapper.insertBill(billId, rentingId, period, amountFen,
                    payableDate, tenantId, operatorId);
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("该租约该账期已生成账单");
        }
        BillItem item = new BillItem();
        item.setId(UUID.randomUUID().toString().replace("-", ""));
        item.setRentId(billId);
        item.setItemType("RENT");
        item.setAmountFen(amountFen);
        item.setRemark("月租");
        item.setSort(0);
        item.setCreateTime(new Date());
        billItemDao.insert(item);
        billLogDao.insert(UUID.randomUUID().toString().replace("-", ""), billId,
                "CREATE", null, "UNPAID", amountFen, operatorId,
                "计费规则来源：" + terms.getSource());

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("billId", billId);
        result.put("rentingId", rentingId);
        result.put("period", period);
        result.put("amountFen", amountFen);
        result.put("status", "UNPAID");
        result.put("payableDate", payableDate);
        result.put("ruleSource", terms.getSource());
        return result;
    }
}
