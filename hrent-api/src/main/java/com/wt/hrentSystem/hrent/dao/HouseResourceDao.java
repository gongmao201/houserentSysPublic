package com.wt.hrentSystem.hrent.dao;

import com.wt.hrentSystem.common.dao.BaseDao;
import com.wt.hrentSystem.common.dao.PagedDao;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Date;
import java.util.List;

@Mapper
public interface HouseResourceDao extends PagedDao<HouseResource> {
    //微信小程序条件查询
    List<HouseResource> findHouseByConditionPage(HouseResource houseResource);

    /** [P1-01] 微信小程序条件查询的总数（与上面同条件） */
    int countHouseByCondition(HouseResource houseResource);

    /**
     * 户型接口最小字段：id/state/del_flag/create_by/version/layout_json。
     * 不走 getPublic/get，避免为读户型加载图片、标签等无关数据。
     */
    HouseResource getLayoutMeta(@Param("id") String id);

    /**
     * 户型保存 CAS：只允许基于读到的 version 更新一次。
     * @return 1=成功；0=版本冲突或房源已被删除
     */
    int updateLayoutIfVersion(@Param("id") String id,
                              @Param("version") Integer version,
                              @Param("layoutJson") String layoutJson,
                              @Param("updateBy") String updateBy);

    /** [P2-03] 批量按 id 查房源：申请列表一次性取回，替代逐行 get */
    List<HouseResource> findByIds(@Param("ids") List<String> ids);

    //根据角色查询出相应的房源信息
    List<HouseResource> findByRolePage(HouseResource houseResource);

    //查询某个用户的房源数量
    Integer getCountByUserId(String userId);

    //查询我看过的房源
    List<HouseResource> findViewedHousePage(HouseResource houseResource);

    //查询我收藏的房源
    List<HouseResource> findCollectionHousePage(HouseResource houseResource);

    // [COLLECT] 我收藏的房源总数：与 findCollectionHousePage 同条件，供 Web 端真分页
    Integer findCollectionHouseCount(HouseResource houseResource);

    //查询我正在租的房源
    List<HouseResource> findRentingHousePage(HouseResource houseResource);

    //查询地址数据数量
    Integer findScaleCount(HouseResource houseResource);

    /** [SEC-11] 公开详情：只允许已上架（state=1）且未软删（del_flag=0）的房源 */
    HouseResource getPublic(@Param("id") String id);
}
