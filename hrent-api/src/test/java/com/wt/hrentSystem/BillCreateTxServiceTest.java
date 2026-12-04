package com.wt.hrentSystem;

import com.wt.hrentSystem.api.dao.V2Mapper;
import com.wt.hrentSystem.api.v2.ApiCodes;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.BillCreateTxService;
import com.wt.hrentSystem.bill.dao.BillItemDao;
import com.wt.hrentSystem.bill.entity.BillItem;
import com.wt.hrentSystem.billing.dao.BillLogDao;
import com.wt.hrentSystem.billing.service.BillingRuleService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.YearMonth;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * P0-5：账单主表 + 明细在同一事务 bean 内创建。
 * 事务回滚本身需要真实数据库，这里验证：
 *   1. 正常路径先插主表再插 RENT 明细；
 *   2. 重复账期 / 明细插入异常都会向上抛出（由 @Transactional 触发回滚），不会静默吞掉。
 */
@ExtendWith(MockitoExtension.class)
class BillCreateTxServiceTest {

    @Mock
    private V2Mapper v2Mapper;
    @Mock
    private BillItemDao billItemDao;
    @Mock
    private BillLogDao billLogDao;
    @Mock
    private BillingRuleService billingRuleService;
    @InjectMocks
    private BillCreateTxService service;

    private BillingRuleService.Terms globalTerms() {
        BillingRuleService.Terms terms = mock(BillingRuleService.Terms.class);
        when(terms.rentFen(250000L)).thenReturn(250000L);
        when(terms.payableDate(YearMonth.of(2026, 11))).thenReturn("2026-11-05");
        return terms;
    }

    @Test
    void createBillWritesBillAndRentItem() {
        Map<String, Object> renting = renting("r1", "t1", 250000L);
        BillingRuleService.Terms terms = globalTerms();
        when(terms.getSource()).thenReturn("GLOBAL");
        when(billingRuleService.terms(isNull(), isNull(), eq(250000L))).thenReturn(terms);
        when(v2Mapper.findBillIdByRentingPeriod("r1", "2026-11")).thenReturn(null);
        when(v2Mapper.insertBill(any(), eq("r1"), eq("2026-11"), eq(250000L),
                eq("2026-11-05"), eq("t1"), eq("admin"))).thenReturn(1);
        when(billItemDao.insert(any(BillItem.class))).thenReturn(1);

        Map<String, Object> result = service.createBill(renting, "2026-11", "admin");

        assertEquals("2026-11-05", result.get("payableDate"));
        assertEquals(250000L, result.get("amountFen"));
        ArgumentCaptor<BillItem> captor = ArgumentCaptor.forClass(BillItem.class);
        verify(billItemDao).insert(captor.capture());
        BillItem item = captor.getValue();
        assertEquals(result.get("billId"), item.getRentId());
        assertEquals("RENT", item.getItemType());
        assertEquals(250000L, item.getAmountFen().longValue());
    }

    @Test
    void duplicatePeriodRejectedBeforeInsert() {
        Map<String, Object> renting = renting("r1", "t1", 250000L);
        when(v2Mapper.findBillIdByRentingPeriod("r1", "2026-11")).thenReturn("existing");

        ApiException e = assertThrows(ApiException.class,
                () -> service.createBill(renting, "2026-11", "admin"));

        assertEquals(ApiCodes.CONFLICT, e.getCode());
        verify(v2Mapper, never()).insertBill(any(), any(), any(), anyLong(), any(), any(), any());
        verify(billItemDao, never()).insert(any(BillItem.class));
    }

    @Test
    void itemFailurePropagatesSoTransactionRollsBack() {
        Map<String, Object> renting = renting("r1", "t1", 250000L);
        BillingRuleService.Terms terms = globalTerms();
        when(billingRuleService.terms(isNull(), isNull(), eq(250000L))).thenReturn(terms);
        when(v2Mapper.findBillIdByRentingPeriod("r1", "2026-11")).thenReturn(null);
        when(v2Mapper.insertBill(any(), eq("r1"), eq("2026-11"), eq(250000L),
                eq("2026-11-05"), eq("t1"), eq("admin"))).thenReturn(1);
        when(billItemDao.insert(any(BillItem.class)))
                .thenThrow(new IllegalStateException("item insert failed"));

        assertThrows(IllegalStateException.class,
                () -> service.createBill(renting, "2026-11", "admin"));
    }

    private Map<String, Object> renting(String rentingId, String tenantId, long moneyFen) {
        Map<String, Object> renting = new LinkedHashMap<>();
        renting.put("rentingId", rentingId);
        renting.put("tenantId", tenantId);
        renting.put("moneyFen", moneyFen);
        return renting;
    }
}
