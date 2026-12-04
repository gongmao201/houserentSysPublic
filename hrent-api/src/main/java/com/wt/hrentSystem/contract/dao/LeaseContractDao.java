package com.wt.hrentSystem.contract.dao;

import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * 合同（签约前）与合同日志读写。
 * 状态流转用 fromStatus + version 双重条件，避免并发下双向确认互相覆盖。
 */
public interface LeaseContractDao {

    Map<String, Object> findById(@Param("id") String id);

    List<Map<String, Object>> findMine(@Param("userId") String userId,
                                       @Param("isAdmin") boolean isAdmin,
                                       @Param("status") String status);

    List<Map<String, Object>> findLogs(@Param("contractId") String contractId);

    int insert(@Param("id") String id,
               @Param("contractNo") String contractNo,
               @Param("houseId") String houseId,
               @Param("landlordId") String landlordId,
               @Param("tenantId") String tenantId,
               @Param("startDate") String startDate,
               @Param("endDate") String endDate,
               @Param("rentFen") long rentFen,
               @Param("depositFen") long depositFen,
               @Param("payDay") int payDay,
               @Param("renewalOf") String renewalOf,
               @Param("remark") String remark,
               @Param("operatorId") String operatorId);

    int updateDraft(@Param("id") String id,
                    @Param("houseId") String houseId,
                    @Param("tenantId") String tenantId,
                    @Param("startDate") String startDate,
                    @Param("endDate") String endDate,
                    @Param("rentFen") long rentFen,
                    @Param("depositFen") long depositFen,
                    @Param("payDay") int payDay,
                    @Param("remark") String remark,
                    @Param("version") int version);

    int transition(@Param("id") String id,
                   @Param("fromStatus") String fromStatus,
                   @Param("toStatus") String toStatus,
                   @Param("leaseId") String leaseId,
                   @Param("version") int version);

    int countActiveRentingByHouse(@Param("houseId") String houseId);

    int insertRenting(@Param("id") String id,
                      @Param("houseId") String houseId,
                      @Param("tenantId") String tenantId,
                      @Param("rentFen") long rentFen,
                      @Param("depositFen") long depositFen,
                      @Param("startDate") String startDate,
                      @Param("endDate") String endDate,
                      @Param("landlordId") String landlordId);

    int markHouseRented(@Param("houseId") String houseId);

    int insertLog(@Param("id") String id,
                  @Param("contractId") String contractId,
                  @Param("action") String action,
                  @Param("fromStatus") String fromStatus,
                  @Param("toStatus") String toStatus,
                  @Param("operatorId") String operatorId,
                  @Param("remark") String remark);
}
