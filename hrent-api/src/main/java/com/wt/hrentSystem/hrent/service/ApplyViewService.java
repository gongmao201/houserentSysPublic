package com.wt.hrentSystem.hrent.service;


import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.BaseService;
import com.wt.hrentSystem.hrent.dao.ApplyViewDao;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.util.List;

@Service("ApplyViewService")
public class ApplyViewService extends BaseService<ApplyViewDao, ApplyView> {

    @Autowired
    HouseResourceService houseResourceService;

    @Autowired
    com.wt.hrentSystem.common.service.UserService userService;

    /**
     * 通过ID查询单条数据
     *
     * @param id 主键
     * @return 实例对象
     */
    @Override
    public ApplyView get(String id) {
        ApplyView applyView = super.get(id);
        applyView.setHouseResource(houseResourceService.get(applyView.getHouseId()));
        return applyView;
    }

    /**
     * 查询多条数据
     * @param applyView
     * @return
     */
    public List<ApplyView> findList(ApplyView applyView){
        List<ApplyView> list = super.findList(applyView);
        // [P2-03] 批量补房源，替代逐行 get
        fillHouses(list);
        // [P2-05] 回填可读展示字段
        fillApplicants(list);
        return list;
    }

    /**
     * 分页查询多条数据
     * @param page
     * @param applyView
     * @return 消息集合
     */
    public Page<ApplyView> findPage(Page page, ApplyView applyView) {
        Page page1 = super.findPage(page, applyView);
        List<ApplyView> list = page1.getList();
        // [P2-03] 批量补房源，替代逐行 get
        fillHouses(list);
        // [P2-05] 回填可读展示字段
        fillApplicants(list);
        page1.setList(list);
        return page1;
    }

    /** [P2-03] 按 houseId 去重批量查一次，再在内存里回填，避免逐行查库 */
    private void fillHouses(List<ApplyView> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        java.util.Set<String> ids = new java.util.LinkedHashSet<>();
        for (ApplyView view : list) {
            if (view.getHouseId() != null && !view.getHouseId().trim().isEmpty()) {
                ids.add(view.getHouseId());
            }
        }
        if (ids.isEmpty()) {
            return;
        }
        java.util.List<HouseResource> houses = houseResourceService.findByIds(new java.util.ArrayList<>(ids));
        java.util.Map<String, HouseResource> byId = new java.util.HashMap<>();
        if (houses != null) {
            for (HouseResource h : houses) {
                byId.put(h.getId(), h);
            }
        }
        for (ApplyView view : list) {
            view.setHouseResource(byId.get(view.getHouseId()));
        }
    }

    /** [P2-05] 批量回填申请人姓名/脱敏手机号 + 房源地址，替代列表里的裸 UUID */
    private void fillApplicants(List<ApplyView> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        java.util.Set<String> userIds = new java.util.LinkedHashSet<>();
        for (ApplyView view : list) {
            if (view.getApplyUserId() != null && !view.getApplyUserId().trim().isEmpty()) {
                userIds.add(view.getApplyUserId());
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
        for (ApplyView view : list) {
            com.wt.hrentSystem.common.entity.User u = users.get(view.getApplyUserId());
            if (u != null) {
                view.setApplyUserName(com.wt.hrentSystem.common.util.DisplayUtils.userName(u.getName(), u.getLoginName()));
                view.setApplyUserMobile(com.wt.hrentSystem.common.util.SensitiveUtils.maskMobile(u.getMobile()));
            }
            HouseResource h = view.getHouseResource();
            if (h != null) {
                view.setHouseAddress(com.wt.hrentSystem.common.util.DisplayUtils.houseAddress(
                        h.getProvince(), h.getCity(), h.getCounty(), h.getAddress()));
            }
        }
    }


    /**
     * 删除数据
     * @param applyView
     */

    public void delete(ApplyView applyView) {
        // [P0-09] id 为空时 mapper 会退化成全表逻辑删除
        if (applyView == null || applyView.getId() == null || applyView.getId().trim().isEmpty()) {
            throw new IllegalArgumentException("删除申请必须指定 id");
        }
        super.delete(applyView);
    }

    /**
     * 更新或插入数据 [SEC-04] 归属校验 + 状态字段剥离
     * - 新建：applyUserId 强制当前登录人，state=0，isHandle=0；
     * - 更新：先 canAccess；申请人本人修改时剥离 state/isHandle（禁止自助审批），
     *   房东/管理员走 save 的 state 变更即审批/拒绝路径（M9 rejectReason 也走这里）。
     */
    public void save(ApplyView applyView){
        User current = applyView.getCurrentUser();
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            throw new IllegalArgumentException("未登录");
        }
        boolean creating = applyView.getId() == null || applyView.getId().trim().isEmpty();
        if (creating) {
            applyView.setApplyUserId(current.getId());
            applyView.setState(0);
            applyView.setIsHandle(0);
            super.save(applyView);
            return;
        }
        ApplyView old = super.get(applyView.getId());
        if (old == null) {
            throw new IllegalArgumentException("申请不存在");
        }
        if (!canAccess(old, current)) {
            throw new IllegalArgumentException("无权修改该申请");
        }
        boolean applicant = current.getId().equals(old.getApplyUserId());
        // 申请人不可改状态/处理标记/归属/房源；房东与管理员可改 state（审批路径）
        applyView.setApplyUserId(null);
        applyView.setHouseId(null);
        if (applicant) {
            applyView.setState(null);
            applyView.setIsHandle(null);
        } else if (applyView.getState() != null && applyView.getState() == 3) {
            // [UI-08] ApplyView 拒绝路径（state=3 已拒绝；state=2 是房东另选时间，不校验原因）
            String reason = applyView.getRejectReason();
            if (reason == null || reason.trim().isEmpty()) {
                throw new IllegalArgumentException("拒绝原因不能为空");
            }
            if (reason.trim().length() > 100) {
                throw new IllegalArgumentException("拒绝原因不能超过 100 字");
            }
            applyView.setRejectReason(reason.trim());
        }
        super.save(applyView);
    }

    /** [SEC-04] 本人 / 房源所属房东 / 管理员 可访问 */
    private boolean canAccess(ApplyView apply, User current) {
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return false;
        }
        if (current.getRole() != null && current.getRole() == 2) {
            return true;
        }
        if (current.getId().equals(apply.getApplyUserId())) {
            return true;
        }
        HouseResource house = houseResourceService.get(apply.getHouseId());
        String owner = house == null || house.getCreateBy() == null ? null : house.getCreateBy().getId();
        return owner != null && owner.equals(current.getId());
    }

    //查询个人的看房申请信息
    public Page<ApplyView> findPersonalViewApply(Page<ApplyView> page, ApplyView applyView) {
        if(applyView.getPage()!=null && applyView.getPage().getPageSize()>0){
            page.setPageSize(applyView.getPage().getPageSize());
        }
        applyView.setPage(page);
        List<ApplyView> viewList = this.dao.findPersonalViewApplyPage(applyView);
        for (ApplyView view : viewList) {
            view.setHouseResource(houseResourceService.get(view.getHouseId()));
        }
        page.setList(viewList);
        return page;
    }

    //查询个人的看房记录条数
    public Integer findCountByUserId(String userId) {
        return this.dao.findCountByUserId(userId);
    }
}
