package com.wt.hrentSystem.hrent.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.api.v2.FileService;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.entity.dto.TagDto;
import com.wt.hrentSystem.hrent.service.HouseRentingService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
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
@RequestMapping(value = "houseResource", method = {RequestMethod.GET, RequestMethod.POST})
public class HouseResourceController {
    @Resource
    private HouseResourceService houseResourceService;

    @Resource
    private UserUtils userUtils;

    @Resource
    private FileService fileService;

    /**
     * 根据id查询单条数据
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<HouseResource> get(String id){
        // [SEC-11] 公开入口只返回已上架且未软删的房源，未上架/软删按空结果处理
        HouseResource houseResource = houseResourceService.getPublic(id);
        if (houseResource == null) {
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, null, "房源不存在或已下架");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,houseResource,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(@RequestBody HouseResource houseResource, HttpServletRequest request, HttpServletResponse response){
        // [P0-04] 标签列表限长 + id 字符白名单（id 曾被 ${} 直接拼进 SQL）
        String tagError = validateTags(houseResource);
        if (tagError != null) {
            return new ResponseResult("400", null, tagError);
        }
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        if(houseResource.getTagList()!=null && houseResource.getTagList().size()>0){
            houseResource.setTagNum(houseResource.getTagList().size());
        }
        Page<HouseResource> page1 = houseResourceService.findPage(page, houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<HouseResource>> findAll(HouseResource houseResource){
        List<HouseResource> list = houseResourceService.findList(houseResource);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改
     * 越权：房东只能改自己名下的房源；管理员例外（docs/46 P0-1 验收）。
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(HttpServletRequest request,@RequestBody HouseResource houseResource){
        User current = userUtils.getUser(request);
        if (!canWrite(houseResource.getId(), current)) {
            return new ResponseResult("403", null, "无权修改他人房源");
        }
        houseResource.setCurrentUser(current);
        houseResourceService.save(houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除
     * 越权：房东只能删自己名下的房源；管理员例外。
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(HouseResource houseResource,HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (!canWrite(houseResource.getId(), current)) {
            return new ResponseResult("403", null, "无权删除他人房源");
        }
        houseResource.setCurrentUser(current);
        houseResourceService.delete(houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 新增（id 为空）允许；修改/删除时必须本人或管理员。
     */
    private boolean canWrite(String houseId, User current) {
        if (houseId == null || houseId.trim().isEmpty()) {
            return true;
        }
        HouseResource existing = houseResourceService.get(houseId);
        if (existing == null) {
            return true;
        }
        if (userUtils.isAdmin(current)) {
            return true;
        }
        String ownerId = existing.getCreateBy() == null ? null : existing.getCreateBy().getId();
        return ownerId != null && !ownerId.isEmpty() && ownerId.equals(current.getId());
    }

    /**
     * [P0-04] 标签过滤入参校验：最多 10 个，id 必须匹配 [A-Za-z0-9_-]{1,64}。
     * 返回 null 表示通过，否则返回给前端的 400 文案。
     */
    private String validateTags(HouseResource houseResource) {
        if (houseResource == null || houseResource.getTagList() == null) {
            return null;
        }
        if (houseResource.getTagList().size() > 10) {
            return "标签过滤最多支持 10 个";
        }
        for (TagDto tag : houseResource.getTagList()) {
            if (tag == null || !TagDto.isValidId(tag.getId())) {
                return "标签 id 不合法";
            }
        }
        return null;
    }

    /**
     * 上传图片
     */
    @RequestMapping(value = "uploadPic", method = RequestMethod.POST)
    public ResponseResult uploadPic(HttpServletRequest request, MultipartFile file){
        // [P1-04] 收敛到 v2 FileService（白名单/5MB/重编码），不再走无校验的 FileUpLoadUtils
        try {
            java.util.Map<String, Object> uploaded = fileService.upload(file);
            return new ResponseResult(ResponseCodeCanstants.SUCCESS,
                    com.wt.hrentSystem.common.util.LegacyUploadPaths.toLegacy(String.valueOf(uploaded.get("url"))),
                    "成功");
        } catch (com.wt.hrentSystem.api.v2.ApiException e) {
            return new ResponseResult("400", null, e.getMessage());
        }
    }

    /**
     * 根据角色查询房源信息
     */
    @RequestMapping(value = "findByRole", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findByRole(HttpServletRequest request,@RequestBody HouseResource houseResource,HttpServletResponse response){
        String tagError = validateTags(houseResource);
        if (tagError != null) {
            return new ResponseResult("400", null, tagError);
        }
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        if(houseResource.getTagList()!=null && houseResource.getTagList().size()>0){
            houseResource.setTagNum(houseResource.getTagList().size());
        }
        Page<HouseResource> page1 = houseResourceService.findByRole(page, houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询我看过的房源
     */
    @RequestMapping(value = "findViewedHousePage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findViewedHousePage(HttpServletRequest request,@RequestBody HouseResource houseResource,HttpServletResponse response){
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        Page<HouseResource> page1 = houseResourceService.findViewedHousePage(page,houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询我收藏的房源
     */
    @RequestMapping(value = "findCollectionHousePage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findCollectionHousePage(HttpServletRequest request,@RequestBody HouseResource houseResource,HttpServletResponse response){
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        Page<HouseResource> page1 = houseResourceService.findCollectionHousePage(page,houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询我正在租的房源
     */
    @RequestMapping(value = "findRentingHousePage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findRentingHousePage(HttpServletRequest request,@RequestBody HouseResource houseResource,HttpServletResponse response){
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        Page<HouseResource> page1 = houseResourceService.findRentingHousePage(page,houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }
}
