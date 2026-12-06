package com.wt.hrentSystem.hrent.dao;

import com.wt.hrentSystem.common.dao.BaseDao;
import com.wt.hrentSystem.common.dao.PagedDao;
import com.wt.hrentSystem.hrent.entity.Tag;
import com.wt.hrentSystem.hrent.entity.dto.TagDto;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface TagDao extends PagedDao<Tag> {
    //通过房源id查找所有标签
    List<TagDto> findByHouseId(@Param("houseId")String houseId);

    /** [PERF-01] 批量按房源 id 查标签，替代列表逐条查询（空集合由调用方短路） */
    List<TagDto> findByHouseIds(@Param("houseIds") List<String> houseIds);

    //新增房源的标签关系
    void addHouseTags(TagDto tagDto);

    void deleteByHouseId(String houseId);
}
