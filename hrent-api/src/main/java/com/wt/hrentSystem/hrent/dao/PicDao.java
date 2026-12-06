package com.wt.hrentSystem.hrent.dao;

import com.wt.hrentSystem.common.dao.BaseDao;
import com.wt.hrentSystem.common.dao.PagedDao;
import com.wt.hrentSystem.hrent.entity.Pic;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface PicDao extends PagedDao<Pic> {

    /** [PERF-01] 批量按房源 id 查图片，替代列表逐条查询（空集合由调用方短路） */
    List<Pic> findByHouseIds(@Param("houseIds") List<String> houseIds);

    //物理删除数据
    void realDelete(String id);
}
