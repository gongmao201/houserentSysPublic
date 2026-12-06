package com.wt.hrentSystem.hrent.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.service.ApplyViewService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;

@RestController
@RequestMapping(value = "applyView", method = {RequestMethod.GET, RequestMethod.POST})
public class ApplyViewController {
    // [P3-02] 异常日志出口（替代 printStackTrace，便于带 traceId 排查）
    private static final Logger log = LoggerFactory.getLogger(ApplyViewController.class);
    @Resource
    private ApplyViewService applyViewService;

    @Autowired
    private UserUtils userUtils;

    @Autowired
    private HouseResourceService houseResourceService;

    /**
     * 根据id查询单条数据。
     * [P1-02] 水平越权修复：只有申请人本人、房源所属房东、管理员可查看。
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<ApplyView> get(String id, HttpServletRequest request){
        ApplyView apply = applyViewService.get(id);
        if (apply == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, null, "申请不存在");
        }
        if (!canAccess(apply, userUtils.getUser(request))) {
            return new ResponseResult("403", null, "无权查看该申请");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,apply,"成功");
    }

    /**
     * 根据id查询单条数据（json参数）
     * [P1-02] 与 get 同一套归属校验（原来 wechatGet 完全没有校验）。
     */
    @RequestMapping(value = "wechatGet", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<ApplyView> wechatGet(@RequestBody ApplyView applyView, HttpServletRequest request){
        return get(applyView == null ? null : applyView.getId(), request);
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(ApplyView applyView, HttpServletRequest request, HttpServletResponse response){
        User current = userUtils.getUser(request);
        // 租户只能看本人申请；房东的房源过滤在 mapper 中按 currentUser.role 完成。
        if (current != null && current.getRole() != null && current.getRole() == 0) {
            applyView.setApplyUserId(current.getId());
        }
        applyView.setCurrentUser(current);
        Page<ApplyView> page = new Page<>(request, response);
        Page<ApplyView> page1 = applyViewService.findPage(page, applyView);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     * [P1-02] 注入 currentUser scope：租户只能看自己的申请
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<ApplyView>> findAll(ApplyView applyView, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (current != null && current.getRole() != null && current.getRole() == 0) {
            applyView.setApplyUserId(current.getId());
        }
        applyView.setCurrentUser(current);
        List<ApplyView> list = applyViewService.findList(applyView);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改 [SEC-04] 归属校验与状态剥离在 ApplyViewService.save
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody ApplyView applyView, HttpServletRequest request){
        applyView.setCurrentUser(userUtils.getUser(request));
        try {
            applyViewService.save(applyView);
        } catch (IllegalArgumentException e) {
            return new ResponseResult("400", null, e.getMessage());
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除
     * [P0-09] id 必填；[P1-02] 只有申请人本人或管理员可删除。
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(ApplyView applyView,HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (applyView == null || applyView.getId() == null || applyView.getId().trim().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "申请 id 不能为空");
        }
        ApplyView old = applyViewService.get(applyView.getId());
        if (old == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "申请不存在");
        }
        boolean admin = current != null && current.getRole() != null && current.getRole() == 2;
        if (!admin && !current.getId().equals(old.getApplyUserId())) {
            return new ResponseResult("403", null, "无权删除他人的申请");
        }
        applyView.setCurrentUser(current);
        applyViewService.delete(applyView);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /** [P1-02] 本人 / 房源所属房东 / 管理员 可访问 */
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

    /**
     * 查询个人的申请信息
     */
    @RequestMapping(value = "findPersonalViewApply", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findPersonalViewApply(@RequestBody ApplyView applyView,HttpServletRequest request,HttpServletResponse response){
        applyView.setCurrentUser(userUtils.getUser(request));
        Page<ApplyView> page = new Page<>(applyView.getPageNo(), applyView.getPageSize());
        Page<ApplyView> page1 = applyViewService.findPersonalViewApply(page, applyView);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"查询成功");
    }

    /**
     * 根据实体类查询申请信息
     * [SEC-10] 归属校验：非管理员只能看到本人申请或本人房源的申请
     */
    @RequestMapping(value = "getByEntity", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getByEntity(@RequestBody ApplyView applyView, HttpServletRequest request){
        try {
            User current = userUtils.getUser(request);
            applyView.setCurrentUser(current);
            ApplyView found = applyViewService.getByEntity(applyView);
            if (found == null) {
                return new ResponseResult(ResponseCodeCanstants.SUCCESS, null, "查询成功");
            }
            if (!canSeeApply(found, current)) {
                return new ResponseResult("403", null, "无权查看该申请");
            }
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, found, "查询成功");
        }catch (Exception e){
            log.error("[P3-02] 操作异常", e);
        }
        return new ResponseResult(ResponseCodeCanstants.FAILED,"查询失败");
    }

    /** [SEC-10] 管理员 / 申请人本人 / 房源房东（house.create_by）可见 */
    private boolean canSeeApply(ApplyView apply, User current) {
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return false;
        }
        if (current.getRole() != null && current.getRole() == 2) {
            return true;
        }
        if (current.getId().equals(apply.getApplyUserId())) {
            return true;
        }
        if (apply.getHouseId() == null || apply.getHouseId().isEmpty()) {
            return false;
        }
        HouseResource house = houseResourceService.get(apply.getHouseId());
        return house != null && house.getCreateBy() != null
                && current.getId().equals(house.getCreateBy().getId());
    }
}
