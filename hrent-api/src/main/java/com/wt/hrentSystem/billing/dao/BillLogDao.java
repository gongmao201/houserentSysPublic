package com.wt.hrentSystem.billing.dao;

import org.apache.ibatis.annotations.Param;

/**
 * 账单操作日志（只增不改），用于把「谁在什么状态改了什么金额」留痕。
 */
public interface BillLogDao {

    int insert(@Param("id") String id,
               @Param("billId") String billId,
               @Param("action") String action,
               @Param("fromStatus") String fromStatus,
               @Param("toStatus") String toStatus,
               @Param("amountFen") Long amountFen,
               @Param("operatorId") String operatorId,
               @Param("remark") String remark);
}
