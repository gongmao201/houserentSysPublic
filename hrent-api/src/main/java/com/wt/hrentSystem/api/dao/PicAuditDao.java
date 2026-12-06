package com.wt.hrentSystem.api.dao;

import com.wt.hrentSystem.api.v2.PicAudit;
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

    /** 回调更新：按 traceId 落最终状态 */
    int updateResultByTraceId(@Param("traceId") String traceId,
                              @Param("status") String status,
                              @Param("suggest") String suggest,
                              @Param("label") Integer label,
                              @Param("errcode") Integer errcode);

    /** 提交失败：累加重试次数并记录错误码 */
    int markRetry(@Param("fileName") String fileName,
                  @Param("retryCount") int retryCount,
                  @Param("errcode") Integer errcode);

    /** 定时补偿：捞取超时未提交成功的 PENDING 记录 */
    List<PicAudit> findRetryCandidates(@Param("limit") int limit,
                                       @Param("maxRetry") int maxRetry);
}
