package com.wt.hrentSystem.hrent.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.Collection;
import com.wt.hrentSystem.hrent.entity.Tag;
import com.wt.hrentSystem.hrent.service.CollectionService;
import com.wt.hrentSystem.hrent.service.TagService;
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
@RequestMapping(value = "collection", method = {RequestMethod.GET, RequestMethod.POST})
public class CollectionController {
    @Resource
    private CollectionService collectionService;

    @Autowired
    private UserUtils userUtils;

    /**
     * 根据id查询单条数据 [SEC-02] 仅本人或管理员可见
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Collection> get(String id, HttpServletRequest request){
        if (id == null || id.isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "id 不能为空");
        }
        Collection collection = collectionService.get(id);
        if (collection == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "收藏不存在");
        }
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        if (!userUtils.isAdmin(current) && (current == null || current.getId() == null
                || !current.getId().equals(collection.getUserId()))) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "无权查看该收藏");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,collection,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Collection collection, HttpServletRequest request, HttpServletResponse response){
        // [P1-02] 收藏是私有数据：非管理员只看自己
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        if (current != null && !userUtils.isAdmin(current) && current.getId() != null) {
            collection.setUserId(current.getId());
        }
        Page<Tag> page = new Page<>(request, response);
        Page<Tag> page1 = collectionService.findPage(page, collection);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有 [SEC-02] 非管理员强制 userId=当前登录人
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Collection>> findAll(@RequestBody Collection collection, HttpServletRequest request){
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        if (current != null && !userUtils.isAdmin(current) && current.getId() != null) {
            collection.setUserId(current.getId());
        }
        List<Collection> list = collectionService.findList(collection);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改 [SEC-02] 强制 userId=当前人；更新时校验旧记录归属
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody Collection collection, HttpServletRequest request){
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "未登录");
        }
        boolean admin = userUtils.isAdmin(current);
        if (collection.getId() != null && !collection.getId().isEmpty()) {
            Collection old = collectionService.get(collection.getId());
            if (old == null) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "收藏不存在");
            }
            if (!admin && !current.getId().equals(old.getUserId())) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "无权修改该收藏");
            }
        }
        if (!admin) {
            collection.setUserId(current.getId());
        } else if (collection.getUserId() == null || collection.getUserId().isEmpty()) {
            collection.setUserId(current.getId());
        }
        collection.setCurrentUser(current);
        try {
            collectionService.save(collection);
        } catch (org.springframework.dao.DuplicateKeyException e) {
            // [SEC-02] V21 uk_collection_active：重复收藏幂等成功，不 500
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, "已收藏");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除 [SEC-02] 校验归属
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(@RequestBody Collection collection,HttpServletRequest request){
        if (collection == null || collection.getId() == null || collection.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "id 不能为空");
        }
        com.wt.hrentSystem.common.entity.User current = userUtils.getUser(request);
        Collection old = collectionService.get(collection.getId());
        if (old == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "收藏不存在");
        }
        boolean admin = current != null && userUtils.isAdmin(current);
        if (!admin && (current == null || current.getId() == null
                || !current.getId().equals(old.getUserId()))) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "无权删除该收藏");
        }
        collection.setCurrentUser(current);
        // DAO 层逻辑删除带 user_id 兜底，注入旧记录归属
        collection.setUserId(old.getUserId());
        collectionService.delete(collection);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }
}
