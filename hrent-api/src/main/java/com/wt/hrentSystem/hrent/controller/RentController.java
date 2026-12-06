package com.wt.hrentSystem.hrent.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.Rent;
import com.wt.hrentSystem.hrent.service.RentService;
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
@RequestMapping(value = "rent", method = {RequestMethod.GET, RequestMethod.POST})
public class RentController {
    @Resource
    private RentService rentService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Rent> get(String id){
        Rent rent = rentService.get(id);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,rent,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Rent rent, HttpServletRequest request, HttpServletResponse response){
        rent.setCurrentUser(userUtils.getUser(request));
        Page<Rent> page = new Page<>(request, response);
        Page<Rent> page1 = rentService.findPage(page, rent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Rent>> findAll(Rent rent, HttpServletRequest request){
        // [P1-02] 注入当前用户，mapper 按角色过滤
        rent.setCurrentUser(userUtils.getUser(request));
        List<Rent> list = rentService.findList(rent);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改 [SEC-03] 更新时仅该租约的房东、租客或管理员可操作
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody Rent rent,HttpServletRequest request){
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        rent.setCurrentUser(current);
        if (rent.getId() != null && !rent.getId().isEmpty()) {
            // 归属校验：findList 已按 currentUser 角色过滤，空集即无权或不存在
            Rent probe = new Rent();
            probe.setId(rent.getId());
            probe.setCurrentUser(current);
            List<Rent> found = rentService.findList(probe);
            if (found == null || found.isEmpty()) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "无权操作该租金记录");
            }
        } else if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "未登录");
        }
        rentService.save(rent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除 [SEC-03] 仅该租约的房东、租客或管理员可操作
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(Rent rent,HttpServletRequest request){
        if (rent == null || rent.getId() == null || rent.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "id 不能为空");
        }
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        rent.setCurrentUser(current);
        Rent probe = new Rent();
        probe.setId(rent.getId());
        probe.setCurrentUser(current);
        List<Rent> found = rentService.findList(probe);
        if (found == null || found.isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "无权操作该租金记录");
        }
        rentService.delete(rent);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }
}
