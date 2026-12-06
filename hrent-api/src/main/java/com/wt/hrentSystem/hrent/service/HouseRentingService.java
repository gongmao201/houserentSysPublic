package com.wt.hrentSystem.hrent.service;

import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.service.BaseService;
import com.wt.hrentSystem.hrent.dao.HouseRentingDao;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import org.springframework.stereotype.Service;

import javax.xml.crypto.Data;
import java.util.Date;
import java.util.List;

@Service("HouseRentingService")
public class HouseRentingService extends BaseService<HouseRentingDao, HouseRenting> {

    /**
     * 通过ID查询单条数据
     *
     * @param id 主键
     * @return 实例对象
     */
    @Override
    public HouseRenting get(String id) {
        return super.get(id);
    }

    /**
     * 查询多条数据
     * @param houseRenting
     * @return
     */
    public List<HouseRenting> findList(HouseRenting houseRenting){
        return super.findList(houseRenting);
    }

    /**
     * 分页查询多条数据
     * @param page
     * @param houseRenting
     * @return 消息集合
     */
    public Page<HouseRenting> findPage(Page page, HouseRenting houseRenting) {
        return super.findPage(page,houseRenting);
    }


    /**
     * 删除数据
     * @param houseRenting
     */

    public void delete(HouseRenting houseRenting) {
        // [P0-09] id 为空时 mapper 的 1=1 会退化成全表逻辑删除
        if (houseRenting == null || houseRenting.getId() == null || houseRenting.getId().trim().isEmpty()) {
            throw new IllegalArgumentException("删除在租记录必须指定 id");
        }
        super.delete(houseRenting);
    }

    /**
     * 更新或插入数据。
     * [P0] hrent_house_renting.create_time/update_time 是 DATETIME(0)，MySQL 严格模式会拒绝
     * 带毫秒的 java.util.Date（Data truncation: Truncated incorrect datetime value）。
     * 在租记录是押金->最后名额事务的最后一跳，这里统一截到秒，避免整单回滚。
     */
    public void save(HouseRenting houseRenting){
        houseRenting.setStartTime(truncateToSecond(houseRenting.getStartTime()));
        houseRenting.setEndTime(truncateToSecond(houseRenting.getEndTime()));
        if (houseRenting.getId() == null || houseRenting.getId().trim().isEmpty()) {
            houseRenting.preInsert();
            houseRenting.setCreateDate(truncateToSecond(houseRenting.getCreateDate()));
            houseRenting.setUpdateDate(truncateToSecond(houseRenting.getUpdateDate()));
            this.dao.insert(houseRenting);
            return;
        }
        houseRenting.preUpdate();
        houseRenting.setUpdateDate(truncateToSecond(houseRenting.getUpdateDate()));
        this.dao.update(houseRenting);
    }

    private static Date truncateToSecond(Date value) {
        if (value == null) {
            return null;
        }
        return new Date(value.getTime() / 1000L * 1000L);
    }

    /** [P0-07] 按合同（租房申请 id）查在租记录，押金已付时用于幂等判断 */
    public HouseRenting getByContract(String contract) {
        if (contract == null || contract.trim().isEmpty()) {
            return null;
        }
        return this.dao.getByContract(contract);
    }

    public int getNumByHouseId(String houseId) {
        return this.dao.getNumByHouseId(houseId);
    }

    //查询某个用户正在租的房源数量
    public Integer getCountByUserId(String userId) {
        Date date = new Date();
    return this.dao.getCountByUserId(userId,date);
    }

}
