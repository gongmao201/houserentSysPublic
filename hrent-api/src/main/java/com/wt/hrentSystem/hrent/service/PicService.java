package com.wt.hrentSystem.hrent.service;

import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.service.BaseService;
import com.wt.hrentSystem.hrent.dao.PicDao;
import com.wt.hrentSystem.hrent.entity.Pic;
import org.springframework.stereotype.Service;

import java.util.List;

@Service("PicService")
public class PicService extends BaseService<PicDao, Pic> {
    /**
     * 通过ID查询单条数据
     *
     * @param id 主键
     * @return 实例对象
     */
    @Override
    public Pic get(String id) {
        return super.get(id);
    }

    /**
     * 查询多条数据
     * @param pic
     * @return
     */
    public List<Pic> findList(Pic pic){
        return super.findList(pic);
    }

    /** [PERF-01] 批量按房源 id 查图片：列表页一次回填，空集合不查库 */
    public List<Pic> findByHouseIds(List<String> houseIds) {
        if (houseIds == null || houseIds.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return this.dao.findByHouseIds(houseIds);
    }

    /**
     * 分页查询多条数据
     * @param page
     * @param pic
     * @return 消息集合
     */
    public Page<Pic> findPage(Page page, Pic pic) {
        return super.findPage(page,pic);
    }


    /**
     * 删除数据
     * @param pic
     */

    public void delete(Pic Pic) {
        // [P0-09] id 为空时 mapper 会退化成全表逻辑删除
        if (Pic == null || Pic.getId() == null || Pic.getId().trim().isEmpty()) {
            throw new IllegalArgumentException("删除图片必须指定 id");
        }
        super.delete(Pic);
    }

    /**
     * 更新或插入数据
     */
    public void save(Pic pic){
        super.save(pic);
    }

    /**
     * 删除数据（物理删除）
     */
    public void realDelete(String id){
        this.dao.realDelete(id);
    }
}
