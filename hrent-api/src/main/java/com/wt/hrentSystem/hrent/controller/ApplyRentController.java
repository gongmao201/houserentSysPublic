package com.wt.hrentSystem.hrent.controller;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.ApplyRent;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.service.ApplyRentService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.BufferedReader;
import java.util.List;

@RestController
@RequestMapping(value = "applyRent", method = {RequestMethod.GET, RequestMethod.POST})
public class ApplyRentController{
    @Resource
    private ApplyRentService applyRentService;

    @Resource
    private HouseResourceService houseResourceService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据。
     * [SEC-IDOR-1] 原实现按 id 直读，任何登录用户拿到申请 id 就能读他人的押金、联系方式与审核状态；
     * 这里补归属校验：申请人本人 / 该房源所属房东 / 管理员之外一律 403，与 delete 的口径保持一致。
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<ApplyRent> get(String id, HttpServletRequest request){
        ApplyRent applyRent = applyRentService.get(id);
        if (applyRent == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, null, "申请不存在");
        }
        User current = userUtils.getUser(request);
        if (current == null) {
            return new ResponseResult("403", null, "登录状态已失效，请重新登录");
        }
        Integer role = current.getRole();
        boolean admin = role != null && role == 2;
        boolean applicant = current.getId() != null && current.getId().equals(applyRent.getApplyUserId());
        boolean landlord = isHouseOwner(applyRent.getHouseId(), current.getId());
        if (!admin && !applicant && !landlord) {
            return new ResponseResult("403", null, "无权查看他人的申请");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,applyRent,"成功");
    }

    /**申请所属房源的房东判定：houseResource.createBy 即发布该房源的房东 */
    private boolean isHouseOwner(String houseId, String userId) {
        if (houseId == null || userId == null) {
            return false;
        }
        HouseResource house = houseResourceService.get(houseId);
        return house != null && house.getCreateBy() != null
                && userId.equals(house.getCreateBy().getId());
    }


    /**
     * 通过ID查询单条数据,JSON
     */
    @RequestMapping(value = "wechatGet", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<ApplyRent> wechatGet(@RequestBody ApplyRent applyRent, HttpServletRequest request){
        return get(applyRent.getId(), request);
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(ApplyRent applyRent, HttpServletRequest request, HttpServletResponse response){
        User current = userUtils.getUser(request);
        // 租户只能看本人申请；房东的房源过滤在 mapper 中按 currentUser.role 完成。
        if (current != null && current.getRole() != null && current.getRole() == 0) {
            applyRent.setApplyUserId(current.getId());
        }
        applyRent.setCurrentUser(current);
        Page<ApplyRent> page = new Page<>(request, response);
        Page<ApplyRent> page1 = applyRentService.findPage(page, applyRent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * [P1-02] 查询所有：注入当前用户 scope，租户只能看到自己的申请
     * （原来 findAll 不带 currentUser，任何登录用户都能拉全站租房申请）
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<ApplyRent>> findAll(ApplyRent applyRent, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (current != null && current.getRole() != null && current.getRole() == 0) {
            applyRent.setApplyUserId(current.getId());
        }
        applyRent.setCurrentUser(current);
        List<ApplyRent> list = applyRentService.findList(applyRent);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改。
     * [P0-07] 状态/押金不再接受入参，具体规则在 ApplyRentService.save 中强制。
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody ApplyRent applyRent, HttpServletRequest request){
        applyRent.setCurrentUser(userUtils.getUser(request));
        try {
            applyRentService.save(applyRent);
        } catch (IllegalArgumentException e) {
            return new ResponseResult("400", null, e.getMessage());
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除。
     * [P0-09] id 必填；[P1-02] 只有申请人本人或管理员可删除。
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(ApplyRent applyRent,HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (applyRent == null || applyRent.getId() == null || applyRent.getId().trim().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "申请 id 不能为空");
        }
        ApplyRent old = applyRentService.get(applyRent.getId());
        if (old == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "申请不存在");
        }
        boolean admin = current != null && current.getRole() != null && current.getRole() == 2;
        if (!admin && !current.getId().equals(old.getApplyUserId())) {
            return new ResponseResult("403", null, "无权删除他人的申请");
        }
        applyRent.setCurrentUser(current);
        applyRentService.delete(applyRent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * [P0-07] 审核通过：0 -> 1，押金由服务端按房源计算。
     * 归属校验在 Service：仅房源所属房东或管理员可调用。
     */
    @RequestMapping(value = "{id}/approve", method = RequestMethod.POST)
    public ResponseResult approve(@PathVariable("id") String id, HttpServletRequest request){
        try {
            Double deposit = applyRentService.approve(id, userUtils.getUser(request));
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, deposit, "审核通过");
        } catch (IllegalArgumentException e) {
            return new ResponseResult(isForbidden(e) ? "403" : "400", null, e.getMessage());
        } catch (IllegalStateException e) {
            return new ResponseResult("409", null, e.getMessage());
        }
    }

    /** [P0-07] 审核驳回：0 -> 2；[UI-08] 接收 rejectReason（必填 1-100 字）
     *  集成兼容：Web 走 form-urlencoded，小程序走 JSON body，两种编码都取 rejectReason。 */
    @RequestMapping(value = "{id}/reject", method = RequestMethod.POST)
    public ResponseResult reject(@PathVariable("id") String id, HttpServletRequest request){
        String rejectReason = readRejectReason(request);
        try {
            applyRentService.reject(id, userUtils.getUser(request), rejectReason);
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, "已驳回");
        } catch (IllegalArgumentException e) {
            return new ResponseResult(isForbidden(e) ? "403" : "400", null, e.getMessage());
        } catch (IllegalStateException e) {
            return new ResponseResult("409", null, e.getMessage());
        }
    }

    /** 兼容 form 参数与 JSON body 两种 rejectReason 提交方式 */
    private String readRejectReason(HttpServletRequest request) {
        String reason = request.getParameter("rejectReason");
        if (reason != null && !reason.trim().isEmpty()) {
            return reason;
        }
        String contentType = request.getContentType();
        if (contentType == null || !contentType.toLowerCase().contains("application/json")) {
            return reason;
        }
        try (BufferedReader reader = request.getReader()) {
            StringBuilder body = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                body.append(line);
            }
            JSONObject json = JSON.parseObject(body.toString());
            return json == null ? reason : json.getString("rejectReason");
        } catch (Exception e) {
            return reason;
        }
    }

    /**
     * [P0-07/P0-08] 押金状态登记（3=已付 / 4=未付 / 5=完成），仅房东或管理员。
     * 替代原来由前端任意调用的 applyRent/paySuccess。
     */
    @RequestMapping(value = "{id}/deposit", method = RequestMethod.POST)
    public ResponseResult deposit(@PathVariable("id") String id, Integer state, HttpServletRequest request){
        if (state == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "state 不能为空");
        }
        try {
            applyRentService.changeDepositState(id, state, userUtils.getUser(request));
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, "已登记");
        } catch (IllegalArgumentException e) {
            return new ResponseResult(isForbidden(e) ? "403" : "400", null, e.getMessage());
        } catch (IllegalStateException e) {
            return new ResponseResult("409", null, e.getMessage());
        }
    }

    private boolean isForbidden(IllegalArgumentException e) {
        String msg = e.getMessage() == null ? "" : e.getMessage();
        return msg.contains("无权") || msg.contains("只有");
    }

    /**
     * 查询个人的申请租房信息
     */
    @RequestMapping(value = "findPersonalRentApply", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findPersonalRentApply(@RequestBody ApplyRent applyRent,HttpServletRequest request,HttpServletResponse response){
        applyRent.setCurrentUser(userUtils.getUser(request));
        Page<ApplyRent> page = new Page<>(applyRent.getPageNo(), applyRent.getPageSize());
        Page<ApplyRent> page1 = applyRentService.findPersonalViewApply(page, applyRent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"查询成功");
    }

    /**
     * 根据房源Id和用户id查询是否有租房申请
     * [SEC-10] 归属校验：非管理员只能看到本人申请或本人房源的申请
     */
    @RequestMapping(value = "getByEntity", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getByEntity(@RequestBody ApplyRent applyRent, HttpServletRequest request){
        User current = userUtils.getUser(request);
        applyRent.setCurrentUser(current);
        ApplyRent found = applyRentService.getByEntity(applyRent);
        if (found == null) {
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, null, "成功");
        }
        if (!canSeeApply(found, current)) {
            return new ResponseResult("403", null, "无权查看该申请");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, found, "成功");
    }

    /** [SEC-10] 管理员 / 申请人本人 / 房源房东（house.create_by）可见 */
    private boolean canSeeApply(ApplyRent apply, User current) {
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
