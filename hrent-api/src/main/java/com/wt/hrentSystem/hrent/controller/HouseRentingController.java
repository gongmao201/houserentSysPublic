package com.wt.hrentSystem.hrent.controller;
import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.service.HouseRentingService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;

@RestController
@RequestMapping(value = "houseRenting", method = {RequestMethod.GET, RequestMethod.POST})
public class HouseRentingController {
    @Resource
    private HouseRentingService houseRentingService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<HouseRenting> get(String id){
        HouseRenting houseRenting = houseRentingService.get(id);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,houseRenting,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(HouseRenting houseRenting, HttpServletRequest request, HttpServletResponse response){
        houseRenting.setCurrentUser(userUtils.getUser(request));
        Page<HouseRenting> page = new Page<>(request, response);
        Page<HouseRenting> page1 = houseRentingService.findPage(page, houseRenting);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<HouseRenting>> findAll(HouseRenting houseRenting, HttpServletRequest request){
        // [P1-02] 注入当前用户，mapper 按角色过滤（租客只看自己、房东只看自己房源）
        houseRenting.setCurrentUser(userUtils.getUser(request));
        List<HouseRenting> list = houseRentingService.findList(houseRenting);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    // [P1-03] save 已下线：在租记录只能由「租房申请审核通过 + 押金已付」在服务端生成
    // （ApplyRentService.changeDepositState），任何登录用户都不能直接 INSERT 一条在租记录。

    /**
     * 删除
     * [P1-03] 仅管理员可删除在租记录；[P0-09] id 必填。
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(HouseRenting houseRenting,HttpServletRequest request){
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        if (!userUtils.isAdmin(current)) {
            return new ResponseResult("403", null, "仅管理员可删除在租记录");
        }
        if (houseRenting == null || houseRenting.getId() == null || houseRenting.getId().trim().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.BAD_REQUEST, "id 不能为空");
        }
        houseRenting.setCurrentUser(current);
        houseRentingService.delete(houseRenting);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

}
