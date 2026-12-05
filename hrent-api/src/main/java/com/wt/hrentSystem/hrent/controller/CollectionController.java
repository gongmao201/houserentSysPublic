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
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Collection> get(String id){
        Collection collection = collectionService.get(id);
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
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Collection>> findAll(@RequestBody Collection collection){
        List<Collection> list = collectionService.findList(collection);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody Collection collection, HttpServletRequest request){
        collection.setCurrentUser(userUtils.getUser(request));
        collectionService.save(collection);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(@RequestBody Collection collection,HttpServletRequest request){
        collection.setCurrentUser(userUtils.getUser(request));
        collectionService.delete(collection);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }
}
