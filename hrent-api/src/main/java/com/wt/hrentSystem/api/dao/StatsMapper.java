package com.wt.hrentSystem.api.dao;

import org.apache.ibatis.annotations.Param;

import java.util.Date;
import java.util.List;
import java.util.Map;

/**
 * 统计聚合 SQL（多时间粒度）。
 *
 * 放在 api.dao 下是为了被启动类已有的 @MapperScan("com.wt.hrentSystem.*.dao") 扫到，
 * 不需要改动任何存量配置。
 *
 * 时间粒度绝不允许前端直接传 SQL 片段：granularity 只能取 hour/day/month/year，
 * 由 StatsMapper.xml 里的 &lt;choose&gt; 映射到固定的 DATE_FORMAT 模板，
 * 其余参数一律用 #{} 占位符绑定。
 */
public interface StatsMapper {

    /**
     * 租房申请（成交）按时间粒度聚合。
     * 租客统计自己提交的申请，房东统计自己房源下的申请，管理员统计全量。
     */
    List<Map<String, Object>> countApplyRentByTime(@Param("granularity") String granularity,
                                                   @Param("from") Date from,
                                                   @Param("to") Date to,
                                                   @Param("userId") String userId,
                                                   @Param("role") int role,
                                                   @Param("isAdmin") boolean isAdmin);

    /**消息按时间粒度聚合（只统计发给当前用户的） */
    List<Map<String, Object>> countMessageByTime(@Param("granularity") String granularity,
                                                 @Param("from") Date from,
                                                 @Param("to") Date to,
                                                 @Param("userId") String userId);

    /**消息按类型（message_name）分类统计 */
    List<Map<String, Object>> countMessageByCategory(@Param("userId") String userId);

    /**报修工单按时间粒度聚合 */
    List<Map<String, Object>> countRepairByTime(@Param("granularity") String granularity,
                                                 @Param("from") Date from,
                                                 @Param("to") Date to,
                                                 @Param("userId") String userId,
                                                 @Param("isAdmin") boolean isAdmin);

    /**
     * 待处理计数：租房申请。
     * 租客（role=0）看自己提交且还在审核中的申请；
     * 房东（role=1）看自己房源下待审核的申请；管理员（role=2）看全量。
     */
    int countPendingRentApply(@Param("userId") String userId,
                              @Param("role") int role,
                              @Param("isAdmin") boolean isAdmin);

    /**
     * 待处理计数：账单。
     * 租客看自己未结清的账单（UNPAID/OVERDUE）；
     * 房东看自己房源下待确认的账单（MARKED）；管理员看全量待确认。
     */
    int countPendingBill(@Param("userId") String userId,
                         @Param("role") int role,
                         @Param("isAdmin") boolean isAdmin);

    /**待处理计数：未完结报修工单（未到已验收/已取消） */
    int countOpenRepair(@Param("userId") String userId, @Param("isAdmin") boolean isAdmin);

    /**待处理计数：未读消息 */
    int countUnreadMessage(@Param("userId") String userId);

    /* ==================== [PERF-03] getDataCount 聚合 ==================== */

    /** 房源按区县聚合；createBy 非空时只统计该房东（role=1） */
    List<Map<String, Object>> countHouseByCounty(@Param("createBy") String createBy);

    /** 房源按价格档聚合；桶边界与原 6 条 COUNT 完全一致 */
    List<Map<String, Object>> countHouseByPrice(@Param("createBy") String createBy);

    /** 房源按面积档聚合；桶边界与原 6 条 COUNT 完全一致 */
    List<Map<String, Object>> countHouseByArea(@Param("createBy") String createBy);

    /** 成交（租房申请）按自然月聚合；口径与原 countApply 一致（不筛 del_flag） */
    List<Map<String, Object>> countApplyRentByMonth(@Param("from") Date from,
                                                    @Param("to") Date to);
}
