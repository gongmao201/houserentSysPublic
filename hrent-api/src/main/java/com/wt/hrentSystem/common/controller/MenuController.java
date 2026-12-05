package com.wt.hrentSystem.common.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Menu;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.MenuService;
import com.wt.hrentSystem.common.util.UserUtils;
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
@RequestMapping(value = "menu", method = {RequestMethod.GET, RequestMethod.POST})
public class MenuController {
    // [P3-02] 异常日志出口（替代 printStackTrace，便于带 traceId 排查）
    private static final Logger log = LoggerFactory.getLogger(MenuController.class);

    @Resource
    private MenuService menuService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Menu> get(String id){
        Menu menu = menuService.get(id);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,menu,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Menu menu, HttpServletRequest request, HttpServletResponse response){
        Page<Menu> page = new Page<>(request, response);
        Page<Menu> page1 = menuService.findPage(page, menu);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Menu>> findAll(Menu menu){
        List<Menu> list = menuService.findList(menu);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(Menu menu){
        menuService.save(menu);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(Menu menu){
        menuService.delete(menu);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 通过角色查询已有的菜单，返回格式为基本菜单的id数组
     */
    @RequestMapping(value = "findRoleMenu", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findRoleMenu(Menu menu){
        List<String> haveMenu = menuService.findRoleMenu(menu.getRoleId());
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,haveMenu,"成功");
    }

    /**
     * 保存某个用户的菜单
     */
    @RequestMapping(value = "keepRoleMenu", method = RequestMethod.POST)
    public ResponseResult keepRoleMenu(@RequestBody Menu menu, HttpServletRequest request){
        try {
            menuService.keepRoleMenu(menu,request);
            return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
        }catch (Exception e){
            log.error("[P3-02] 操作异常", e);
        }
        return new ResponseResult(ResponseCodeCanstants.FAILED,"失败");
    }

    /**
     * 获取登录用户的菜单
     */
    @RequestMapping(value = "getLoginMenu", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getLoginMenu(HttpServletRequest request){
        User user = userUtils.getUser(request);
        Menu menu = new Menu();
        menu.setRoleId(user.getRole().toString());
        menu.setSystem(1);
        List<Menu> list = menuService.findList(menu);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,list,"成功");
    }
}
