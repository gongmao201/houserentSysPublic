package com.wt.hrentSystem.api.dao;

import com.wt.hrentSystem.api.v2.PicAudit;
import com.wt.hrentSystem.api.v2.PicAuditEvent;
import com.wt.hrentSystem.api.v2.PicAuditLog;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * [CMP-02] 图片审核记录 DAO。所有 SQL 均在 mapper/audit/PicAuditDao.xml，全部参数化。
 *
 * 放在 api.dao 下是为了命中启动类已有的 @MapperScan("com.wt.hrentSystem.*.dao")，
 * 与 StatsMapper / V2Mapper 同一约定；不要放到 api.v2（不会被扫描）。
 */
@Mapper
public interface PicAuditDao {

    void insert(PicAudit audit);

    PicAudit findByFileName(@Param("fileName") String fileName);

    List<PicAudit> findByFileNames(@Param("fileNames") List<String> fileNames);

    /** 提交成功：只更新仍为 PENDING 且尚未拿到 traceId 的记录，避免回调先到被覆盖 */
    int updateSubmit(@Param("fileName") String fileName, @Param("traceId") String traceId);

    PicAudit findByTraceId(@Param("traceId") String traceId);

    /** 单向状态机：只允许 fromStatuses 中的状态迁移到 toStatus，重复/回退影响行数为 0 */
    int updateResultIfAllowed(@Param("traceId") String traceId,
                              @Param("fromStatuses") List<String> fromStatuses,
                              @Param("toStatus") String toStatus,
                              @Param("suggest") String suggest,
                              @Param("label") Integer label,
                              @Param("errcode") Integer errcode,
                              @Param("eventId") String eventId);

    /** 回调处理失败：状态置 FAILED，fail_count+1，保留错误原因 */
    int markCallbackFailed(@Param("traceId") String traceId,
                           @Param("error") String error);

    /* ==================== 回调事件（幂等/重试） ==================== */

    void insertEvent(PicAuditEvent event);

    PicAuditEvent findEventByEventId(@Param("eventId") String eventId);

    int markEventApplied(@Param("eventId") String eventId,
                         @Param("toStatus") String toStatus,
                         @Param("fileName") String fileName);

    int markEventFailed(@Param("eventId") String eventId,
                        @Param("error") String error,
                        @Param("retryCount") int retryCount);

    int markEventIgnored(@Param("eventId") String eventId,
                         @Param("error") String error);

    List<PicAuditEvent> findRetryEvents(@Param("limit") int limit,
                                        @Param("maxRetry") int maxRetry);

    /* ==================== 审计日志 ==================== */

    void insertLog(PicAuditLog log);

    List<PicAuditLog> findLogsByTraceId(@Param("traceId") String traceId,
                                        @Param("limit") int limit);

    /** 提交失败：累加重试次数并记录错误码 */
    int markRetry(@Param("fileName") String fileName,
                  @Param("retryCount") int retryCount,
                  @Param("errcode") Integer errcode);

    /** 定时补偿：捞取超时未提交成功的 PENDING 记录 */
    List<PicAudit> findRetryCandidates(@Param("limit") int limit,
                                       @Param("maxRetry") int maxRetry);
}
