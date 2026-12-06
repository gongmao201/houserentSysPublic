package com.wt.hrentSystem.hrent.dao;

import com.wt.hrentSystem.common.dao.BaseDao;
import com.wt.hrentSystem.common.dao.PagedDao;
import com.wt.hrentSystem.hrent.entity.ApplyRent;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Date;
import java.util.List;

@Mapper
public interface ApplyRentDao extends PagedDao<ApplyRent> {

    //查询个人的租房申请记录
    List<ApplyRent> findPersonalViewApplyPage(ApplyRent applyRent);

    int countApply(@Param("startTime")Date startTime,@Param("endTime")Date endTime);

    /**
     * [P0-07] 审核通过：只允许 0 -> 1，押金由服务端计算后写入。
     * 用 state=0 作为更新条件，天然防止并发重复审批。
     */
    int approve(@Param("id") String id, @Param("deposit") Double deposit, @Param("operatorId") String operatorId);

    /** [P0-07] 审核驳回：只允许 0 -> 2 */
    int reject(@Param("id") String id, @Param("operatorId") String operatorId,
               @Param("rejectReason") String rejectReason);

    /** [P0-07] 押金状态流转（1 -> 3/4，3/4 -> 5），from 为期望的当前状态，防止越级跳转 */
    int changeState(@Param("id") String id, @Param("from") Integer from,
                    @Param("to") Integer to, @Param("operatorId") String operatorId);
}
