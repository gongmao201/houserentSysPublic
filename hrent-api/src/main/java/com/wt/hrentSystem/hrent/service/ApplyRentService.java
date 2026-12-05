package com.wt.hrentSystem.hrent.service;

import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.BaseService;
import com.wt.hrentSystem.hrent.dao.ApplyRentDao;
import com.wt.hrentSystem.hrent.entity.ApplyRent;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import org.apache.commons.lang.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;

@Service("ApplyRentService")
public class ApplyRentService extends BaseService<ApplyRentDao, ApplyRent> {

    @Autowired
    private HouseResourceService houseResourceService;

    @Autowired
    private HouseRentingService houseRentingService;

    @Autowired
    private com.wt.hrentSystem.common.service.UserService userService;

    /**
     * 通过ID查询单条数据
     *
     * @param id 主键
     * @return 实例对象
     */
    @Override
    public ApplyRent get(String id) {
        ApplyRent applyRent = super.get(id);
        applyRent.setHouseResource(houseResourceService.get(applyRent.getHouseId()));
        return applyRent;
    }



    /**
     * 查询多条数据
     * @param applyRent
     * @return
     */
    public List<ApplyRent> findList(ApplyRent applyRent){
        List<ApplyRent> list = super.findList(applyRent);
        // [P2-03] 一次 IN 查询替代逐行 get（原来 N 条申请 = N 次 SQL）
        fillHouses(list);
        // [P2-05] 回填可读展示字段
        fillApplicants(list);
        return list;
    }

    /**
     * 分页查询多条数据
     * @param page
     * @param applyRent
     * @return 消息集合
     */
    public Page<ApplyRent> findPage(Page page, ApplyRent applyRent) {
        Page page1 = super.findPage(page, applyRent);
        // [P2-03] 批量补房源
        fillHouses(page1.getList());
        // [P2-05] 回填可读展示字段
        fillApplicants(page1.getList());
        return page1;
    }


    /**
     * 删除数据
     * @param applyRent
     */

    public void delete(ApplyRent applyRent) {
        // [P0-09] id 为空时 mapper 会退化成全表逻辑删除，这里先拦住
        if (applyRent == null || StringUtils.isBlank(applyRent.getId())) {
            throw new IllegalArgumentException("删除申请必须指定 id");
        }
        super.delete(applyRent);
    }

    /**
     * 更新或插入数据。
     * [P0-07] 状态与押金一律不受理入参：
     *   - 新建：applyUserId 强制为当前登录人，state=0，deposit 清空；
     *   - 修改：只允许本人、且仅在「申请中」状态下修改租期等描述字段。
     * 原来前端可以把 state=1 + deposit=1 直接提交，等于租客自助审批 + 自定押金。
     */
    @Transactional(rollbackFor = Exception.class)
    public void save(ApplyRent applyRent) {
        User current = applyRent.getCurrentUser();
        if (current == null || StringUtils.isBlank(current.getId())) {
            throw new IllegalArgumentException("未登录");
        }
        boolean creating = StringUtils.isBlank(applyRent.getId());
        if (creating) {
            if (StringUtils.isBlank(applyRent.getHouseId())) {
                throw new IllegalArgumentException("房源 id 不能为空");
            }
            applyRent.setApplyUserId(current.getId());
            applyRent.setState(0);
            applyRent.setIsHandle(0);
            applyRent.setDeposit(null);
            // 合同地址只能由审核/签署流程写入
            applyRent.setContractUrl(null);
            super.save(applyRent);
            return;
        }
        ApplyRent old = this.dao.get(applyRent.getId());
        if (old == null) {
            throw new IllegalArgumentException("申请不存在");
        }
        if (!current.getId().equals(old.getApplyUserId())) {
            throw new IllegalArgumentException("无权修改他人的申请");
        }
        if (old.getState() == null || old.getState() != 0) {
            throw new IllegalArgumentException("只有申请中的记录可以修改");
        }
        // 剥离所有不可由申请人变更的字段
        applyRent.setApplyUserId(null);
        applyRent.setState(null);
        applyRent.setDeposit(null);
        applyRent.setContractUrl(null);
        applyRent.setHouseId(null);
        super.save(applyRent);
    }

    /**
     * [P0-07] 审核通过（0 -> 1）：仅房源所属房东或管理员可操作，押金由服务端计算。
     *
     * @return 实际写入的押金金额
     */
    @Transactional(rollbackFor = Exception.class)
    public Double approve(String id, User current) {
        ApplyRent applyRent = requireApply(id);
        HouseResource house = houseResourceService.get(applyRent.getHouseId());
        if (house == null) {
            throw new IllegalArgumentException("房源不存在");
        }
        if (!canReview(house, current)) {
            throw new IllegalArgumentException("只有房源所属房东或管理员可以审批");
        }
        Double deposit = calculateDeposit(house);
        int affected = this.dao.approve(id, deposit, current.getId());
        if (affected != 1) {
            throw new IllegalStateException("申请状态已变化，请刷新后重试");
        }
        return deposit;
    }

    /** [P0-07] 审核驳回（0 -> 2）：同样只允许房源所属房东或管理员 */
    @Transactional(rollbackFor = Exception.class)
    public void reject(String id, User current) {
        ApplyRent applyRent = requireApply(id);
        HouseResource house = houseResourceService.get(applyRent.getHouseId());
        if (house == null) {
            throw new IllegalArgumentException("房源不存在");
        }
        if (!canReview(house, current)) {
            throw new IllegalArgumentException("只有房源所属房东或管理员可以审批");
        }
        if (this.dao.reject(id, current.getId()) != 1) {
            throw new IllegalStateException("申请状态已变化，请刷新后重试");
        }
    }

    /**
     * [P0-07/P0-08] 押金状态登记：1 -> 3（已付） / 1 -> 4（未付），3/4 -> 5（完成）。
     * 只有房源所属房东或管理员可操作；标记「已付」时同步生成在租记录（原 paySuccess 的职责，
     * 但不再由前端任意调用，也不再信任前端传入的 tenantId）。
     */
    @Transactional(rollbackFor = Exception.class)
    public void changeDepositState(String id, int to, User current) {
        ApplyRent applyRent = requireApply(id);
        HouseResource house = houseResourceService.get(applyRent.getHouseId());
        if (house == null) {
            throw new IllegalArgumentException("房源不存在");
        }
        if (!canReview(house, current)) {
            throw new IllegalArgumentException("只有房源所属房东或管理员可以登记押金");
        }
        int from;
        if (to == 3 || to == 4) {
            from = 1;
        } else if (to == 5) {
            if (applyRent.getState() != null && applyRent.getState() == 3) {
                from = 3;
            } else {
                from = 4;
            }
        } else {
            throw new IllegalArgumentException("押金状态只能是 3/4/5");
        }
        if (this.dao.changeState(id, from, to, current.getId()) != 1) {
            throw new IllegalStateException("申请状态已变化，请刷新后重试");
        }
        if (to == 3) {
            createRenting(applyRent, house, current);
        }
    }

    /** 押金已付后生成在租记录，租客取申请单上的 applyUserId（绝不取操作人） */
    private void createRenting(ApplyRent applyRent, HouseResource house, User operator) {
        HouseRenting exists = houseRentingService.getByContract(applyRent.getId());
        if (exists != null) {
            return;
        }
        HouseRenting houseRenting = new HouseRenting();
        houseRenting.setHouseId(house.getId());
        houseRenting.setMoney(calculateRent(house));
        houseRenting.setStartTime(new Date());
        houseRenting.setEndTime(applyRent.getEndTime());
        houseRenting.setTenantId(applyRent.getApplyUserId());
        houseRenting.setContract(applyRent.getId());
        houseRenting.setCurrentUser(operator);
        houseRentingService.save(houseRenting);
        int num = houseRentingService.getNumByHouseId(house.getId());
        if (house.getPeopleNum() != null && num >= house.getPeopleNum()) {
            HouseResource update = new HouseResource();
            update.setId(house.getId());
            update.setState(2);
            update.setCurrentUser(operator);
            houseResourceService.update(update);
        }
    }

    /** [P2-03] 按 houseId 去重批量查一次，再在内存里回填，避免逐行查库 */
    private void fillHouses(List<ApplyRent> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        java.util.Set<String> ids = new java.util.LinkedHashSet<>();
        for (ApplyRent rent : list) {
            if (StringUtils.isNotBlank(rent.getHouseId())) {
                ids.add(rent.getHouseId());
            }
        }
        if (ids.isEmpty()) {
            return;
        }
        List<HouseResource> houses = houseResourceService.findByIds(new java.util.ArrayList<>(ids));
        java.util.Map<String, HouseResource> byId = new java.util.HashMap<>();
        if (houses != null) {
            for (HouseResource h : houses) {
                byId.put(h.getId(), h);
            }
        }
        for (ApplyRent rent : list) {
            rent.setHouseResource(byId.get(rent.getHouseId()));
        }
    }

    /** [P2-05] 批量回填申请人姓名/脱敏手机号 + 房源地址，替代列表里的裸 UUID */
    private void fillApplicants(java.util.List<ApplyRent> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        java.util.Set<String> userIds = new java.util.LinkedHashSet<>();
        for (ApplyRent rent : list) {
            if (StringUtils.isNotBlank(rent.getApplyUserId())) {
                userIds.add(rent.getApplyUserId());
            }
        }
        java.util.Map<String, com.wt.hrentSystem.common.entity.User> users = new java.util.HashMap<>();
        if (!userIds.isEmpty()) {
            java.util.List<com.wt.hrentSystem.common.entity.User> rows =
                    userService.findByIds(new java.util.ArrayList<>(userIds));
            if (rows != null) {
                for (com.wt.hrentSystem.common.entity.User u : rows) {
                    users.put(u.getId(), u);
                }
            }
        }
        for (ApplyRent rent : list) {
            com.wt.hrentSystem.common.entity.User u = users.get(rent.getApplyUserId());
            if (u != null) {
                rent.setApplyUserName(com.wt.hrentSystem.common.util.DisplayUtils.userName(u.getName(), u.getLoginName()));
                rent.setApplyUserMobile(com.wt.hrentSystem.common.util.SensitiveUtils.maskMobile(u.getMobile()));
            }
            HouseResource h = rent.getHouseResource();
            if (h != null) {
                rent.setHouseAddress(com.wt.hrentSystem.common.util.DisplayUtils.houseAddress(
                        h.getProvince(), h.getCity(), h.getCounty(), h.getAddress()));
            }
        }
    }

    private ApplyRent requireApply(String id) {
        if (StringUtils.isBlank(id)) {
            throw new IllegalArgumentException("申请 id 不能为空");
        }
        ApplyRent applyRent = this.dao.get(id);
        if (applyRent == null) {
            throw new IllegalArgumentException("申请不存在");
        }
        return applyRent;
    }

    /** 房东本人（房源 create_by）或管理员 */
    private boolean canReview(HouseResource house, User current) {
        if (current == null || StringUtils.isBlank(current.getId())) {
            return false;
        }
        if (current.getRole() != null && current.getRole() == 2) {
            return true;
        }
        String owner = house.getCreateBy() == null ? null : house.getCreateBy().getId();
        return owner != null && owner.equals(current.getId());
    }

    /** 押金 = 整租一个月租金；合租按人均分摊，四舍五入到分 */
    private Double calculateDeposit(HouseResource house) {
        return round2(monthlyPerPerson(house));
    }

    /** 租金 = 同上口径（与原有 paySuccess 的 money/peopleNum 保持一致） */
    private Double calculateRent(HouseResource house) {
        return round2(monthlyPerPerson(house));
    }

    private double monthlyPerPerson(HouseResource house) {
        double base = house.getMoney() == null ? 0D : house.getMoney();
        if (house.getRentType() != null && house.getRentType() == 1
                && house.getPeopleNum() != null && house.getPeopleNum() > 0) {
            base = base / house.getPeopleNum();
        }
        return base;
    }

    private Double round2(double value) {
        return BigDecimal.valueOf(value).setScale(2, java.math.RoundingMode.HALF_UP).doubleValue();
    }

    //查询个人的租房申请信息
    public Page<ApplyRent> findPersonalViewApply(Page<ApplyRent> page, ApplyRent applyRent) {
        if(applyRent.getPage()!=null && applyRent.getPage().getPageSize()>0){
            page.setPageSize(applyRent.getPage().getPageSize());
        }
        applyRent.setPage(page);
        List<ApplyRent> rentList = this.dao.findPersonalViewApplyPage(applyRent);
        // [P2-03] 批量补房源
        fillHouses(rentList);
        // [P2-05] 回填可读展示字段
        fillApplicants(rentList);
        page.setList(rentList);
        return page;
    }

    // [P0-08] 原 paySuccess(ApplyRent) 已删除：
    // 它由前端直接调用、无支付凭证校验，且用「当前登录人」当租客，
    // 任意登录用户传一个申请 id 就能免租生成在租记录。
    // 现在「押金已付 -> 生成在租」由 changeDepositState(id, 3, 房东) 承担（带归属校验与状态机），
    // 未来接入真实支付时，应在 PaymentService.handleCallback 成功后调用同一方法。
}
