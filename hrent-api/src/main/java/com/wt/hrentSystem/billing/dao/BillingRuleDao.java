package com.wt.hrentSystem.billing.dao;

import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 计费规则读写（docs/46 P1-2）。
 * 规则解析顺序：HOUSE > LANDLORD > GLOBAL，均由 Service 逐级查询，SQL 不做回退。
 */
public interface BillingRuleDao {

    Map<String, Object> findRule(@Param("scopeType") String scopeType,
                                 @Param("scopeId") String scopeId);

    /** 同 scope 的任意状态记录：停用后再保存要复用同一行，不能撞唯一键 */
    Map<String, Object> findAnyRule(@Param("scopeType") String scopeType,
                                    @Param("scopeId") String scopeId);

    Map<String, Object> findById(@Param("id") String id);

    List<Map<String, Object>> findRules(@Param("landlordId") String landlordId,
                                        @Param("isAdmin") boolean isAdmin);

    int insertRule(@Param("id") String id,
                   @Param("scopeType") String scopeType,
                   @Param("scopeId") String scopeId,
                   @Param("cycle") String cycle,
                   @Param("payDay") int payDay,
                   @Param("rentAmountFen") Long rentAmountFen,
                   @Param("depositAmountFen") Long depositAmountFen,
                   @Param("lateFeeBp") int lateFeeBp,
                   @Param("status") int status,
                   @Param("remark") String remark,
                   @Param("operatorId") String operatorId);

    int updateRule(@Param("id") String id,
                   @Param("payDay") int payDay,
                   @Param("rentAmountFen") Long rentAmountFen,
                   @Param("depositAmountFen") Long depositAmountFen,
                   @Param("lateFeeBp") int lateFeeBp,
                   @Param("status") int status,
                   @Param("remark") String remark,
                   @Param("version") int version);

    int disableRule(@Param("id") String id, @Param("version") int version);
}
