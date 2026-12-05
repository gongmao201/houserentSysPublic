package com.wt.hrentSystem.hrent.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.util.FileUpLoadUtils;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.Pic;
import com.wt.hrentSystem.hrent.service.PicService;
import com.wt.hrentSystem.api.v2.FileService;
import com.wt.hrentSystem.common.util.LegacyUploadPaths;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;

@RestController
@RequestMapping(value = "pic", method = {RequestMethod.GET, RequestMethod.POST})
public class PicController {
    @Resource
    private PicService picService;

    @Resource
    private FileService fileService;

    @Resource
    UserUtils userUtils;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Pic> get(String id){
        Pic pic = picService.get(id);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,pic,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Pic pic, HttpServletRequest request, HttpServletResponse response){
        Page<Pic> page = new Page<>(request, response);
        Page<Pic> page1 = picService.findPage(page, pic);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Pic>> findAll(Pic pic){
        List<Pic> list = picService.findList(pic);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(HttpServletRequest request,@RequestBody Pic pic){
        pic.setCurrentUser(userUtils.getUser(request));
        picService.save(pic);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(HttpServletRequest request,Pic pic){
        pic.setCurrentUser(userUtils.getUser(request));
        picService.delete(pic);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 上传图片
     */
    @RequestMapping(value = "uploadPic", method = RequestMethod.POST)
    public ResponseResult uploadPic(HttpServletRequest request, MultipartFile file){
        // [P1-04] 收敛到 v2 FileService：扩展名白名单 / 5MB 上限 / ImageIO 重编码 / UUID 文件名
        try {
            java.util.Map<String, Object> uploaded = fileService.upload(file);
            String url = String.valueOf(uploaded.get("url"));
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, LegacyUploadPaths.toLegacy(url), "上传成功");
        } catch (com.wt.hrentSystem.api.v2.ApiException e) {
            return new ResponseResult("400", null, e.getMessage());
        }
    }

    /**
     * 查询所有，参数为json格式
     */
    @RequestMapping(value = "findAllJson", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findAllJson(@RequestBody Pic pic){
        return findAll(pic);
    }
}
