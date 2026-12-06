package com.wt.hrentSystem.hrent.dao;

import com.wt.hrentSystem.hrent.entity.HouseRentLockDto;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * [CONC-01] 房源出租状态乐观锁（独立 mapper，不改 HouseResourceDao.xml —— 该文件归 B 线）。
 * 仅服务于「最后名额」CAS：state=1 且 version 匹配时才允许置 state=2。
 */
@Mapper
public interface HouseRentLockDao {

    /** 读当前 state + version（不经过 HouseResource 实体） */
    HouseRentLockDto selectLockState(@Param("id") String id);

    /**
     * CAS 抢占最后名额：update ... set state=2, version=version+1
     * where id=#{id} and version=#{version} and state=1
     *
     * @return 1=成功；0=已被抢/状态变化
     */
    int tryMarkRented(@Param("id") String id,
                      @Param("version") int version,
                      @Param("operatorId") String operatorId);
}
