package com.wt.hrentSystem.wechat.web;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.UserService;
import com.wt.hrentSystem.common.util.SensitiveUtils;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.entity.Pic;
import com.wt.hrentSystem.hrent.entity.Tag;
import com.wt.hrentSystem.hrent.entity.dto.TagDto;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import com.wt.hrentSystem.hrent.service.PicService;
import com.wt.hrentSystem.hrent.service.TagService;
import com.wt.hrentSystem.wechat.entity.WechatUser;
import com.wt.hrentSystem.wechat.service.WechatService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;

/**
 * 小程序公开接口（登录/房源浏览/标签/图片）。
 *
 * [P0-05] 已删除 loginByOpenId：该端点凭公开的 openId 参数即可为任意用户签发 JWT，
 * 配合 /user/findAll 返回的 openId 可接管任意账号。小程序一律走 code2session 的 /wechat/login。
 * [P3-01] 本文件原为 CR-only 换行（整类在编辑器/工具里显示为 1 行），此处还原为标准换行。
 */
@RestController
@RequestMapping("wechat")
public class WeChatController {

    @Autowired
    WechatService wechatService;

    @Autowired
    UserService userService;

    @Autowired
    HouseResourceService houseResourceService;

    @Autowired
    PicService picService;

    @Autowired
    TagService tagService;

    @Autowired
    UserUtils userUtils;

    // 微信小程序登录（code -> openid -> 签发 token）
    @RequestMapping("login")
    public ResponseResult login(@RequestBody WechatUser wechatUser) {
        return wechatService.login(wechatUser);
    }

    // 获取用户手机号
    @RequestMapping("getUserNumber")
    public ResponseResult getUserNumber(@RequestBody WechatUser wechatUser) {
        String userNumber = wechatService.getUserNumber(wechatUser);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, userNumber, "获取成功");
    }

    // 查找房源（匿名可访问，只返回 state=1 的已发布房源）
    @RequestMapping("findHousePage")
    public ResponseResult findHousePage(@RequestBody HouseResource houseResource,
                                        HttpServletRequest request, HttpServletResponse response) {
        // [P0-04] 标签入参限长 + id 白名单
        String tagError = validateTags(houseResource);
        if (tagError != null) {
            return new ResponseResult("400", null, tagError);
        }
        houseResource.setCurrentUser(userUtils.getUser(request));
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        if (houseResource.getTagList() != null && houseResource.getTagList().size() > 0) {
            houseResource.setTagNum(houseResource.getTagList().size());
        }
        houseResource.setState(1);
        Page<HouseResource> page1 = houseResourceService.findPage(page, houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, page1, "成功");
    }

    // 模糊搜索房源
    @RequestMapping("findHouseByCondition")
    public ResponseResult findHouseByCondition(@RequestBody HouseResource houseResource,
                                               HttpServletRequest request, HttpServletResponse response) {
        String tagError = validateTags(houseResource);
        if (tagError != null) {
            return new ResponseResult("400", null, tagError);
        }
        Page<HouseResource> page = new Page<>(houseResource.getPageNo(), houseResource.getPageSize());
        if (houseResource.getTagList() != null && houseResource.getTagList().size() > 0) {
            houseResource.setTagNum(houseResource.getTagList().size());
        }
        Page<HouseResource> page1 = houseResourceService.findHouseByConditionPage(page, houseResource);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, page1, "成功");
    }

    // 根据 id 查询房源（[SEC-11] 小程序公开入口：只返回已上架且未软删的房源）
    @RequestMapping("getHouseById")
    public ResponseResult getHouseById(@RequestBody HouseResource houseResource) {
        HouseResource houseResource1 = houseResourceService.getPublic(houseResource.getId());
        if (houseResource1 == null) {
            return new ResponseResult(ResponseCodeCanstants.SUCCESS, null, "房源不存在或已下架");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, houseResource1, "查询成功");
    }

    // 查询所有标签
    @RequestMapping("findAllTags")
    public ResponseResult findAllTags(Tag tag) {
        List<Tag> list = tagService.findList(tag);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, list, "查询成功");
    }

    // 根据 id 查询用户信息（手机号 / 邮箱统一脱敏；openId 由 User 上的 @JsonIgnore 拦截）
    @RequestMapping("getUserById")
    public ResponseResult getUserById(@RequestBody User user) {
        User user1 = userService.get(user.getId());
        if (user1 != null) {
            // [SEC-PII] 与 Web 端 user/get 同口径，避免小程序端成为脱敏的绕过入口
            SensitiveUtils.maskContact(user1);
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, user1, "查询成功");
    }

    // 查询小程序轮播图
    @RequestMapping("getPic")
    public ResponseResult getPic(@RequestBody Pic pic) {
        List<Pic> list = picService.findList(pic);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, list, "查询成功");
    }

    /** [P0-04] 标签过滤入参校验：最多 10 个，id 必须匹配 [A-Za-z0-9_-]{1,64} */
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
}
