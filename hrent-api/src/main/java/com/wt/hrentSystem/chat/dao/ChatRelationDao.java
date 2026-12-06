package com.wt.hrentSystem.chat.dao;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 聊天侧业务关系轻量查询：只做存在性计数，不水化实体、不做展示字段富化。
 * 直接 count 三张关系表，避开 hrent 实体 Date 字段对历史 VARCHAR 数据
 * 反序列化失败导致整条 findList 抛出的坑（2026-12-06 实测：view_time 短格式
 * 无法转 Timestamp，实体链路 fail-closed 会误拒合法租客）。
 */
@Mapper
public interface ChatRelationDao {

    /** 用户与房源的关系数（在租 + 租房申请 + 看房申请）；>0 即视为有业务关系 */
    int countHouseRelations(@Param("userId") String userId, @Param("houseId") String houseId);
}
