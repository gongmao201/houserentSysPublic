package com.wt.hrentSystem.hrent.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.wt.hrentSystem.api.v2.ApiResponse;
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
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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

    /**
     * [LAYOUT-MVP] /api/v2/house/{id}/layout
     *
     * 放在同一个 Controller 文件内，避免新增白名单外文件；路径独立于存量 /houseResource。
     * 响应沿用 v2 契约：HTTP 200，业务结果放 code（403/409/400）。
     */
    @RestController
    @RequestMapping("/api/v2/house")
    public static class LayoutApiController {

        /** MySQL TEXT 上限 65,535 bytes；对外按 <=64KB 约束。 */
        private static final int MAX_LAYOUT_BYTES = 64 * 1024 - 1;
        private static final int MAX_DEPTH = 8;
        private static final int MAX_WALLS = 200;
        private static final int MAX_DOORS = 50;
        private static final int MAX_WINDOWS = 50;
        private static final int MAX_ROOMS = 50;
        /** [P2] 留言数量与单条文本上限：原来是唯一没设上限的数组，可塞满 64KB */
        private static final int MAX_COMMENTS = 200;
        private static final int MAX_COMMENT_TEXT = 200;

        @Resource
        private HouseResourceService houseResourceService;

        @Resource
        private UserUtils userUtils;

        @Resource
        private ObjectMapper objectMapper;

        /** [ROUND3-B] 户型功能总开关，默认 false；关闭时 GET/PUT 均 403，数据保留。 */
        @Value("${hrent.feature.layout-mvp-enabled:false}")
        private boolean layoutEnabled;

        @GetMapping("/{id}/layout")
        public ApiResponse<Map<String, Object>> get(@PathVariable("id") String id,
                                                    HttpServletRequest request) {
            if (!layoutEnabled) {
                return fail(403, "户型功能未启用（FEATURE_LAYOUT_MVP_ENABLED=false）");
            }
            HouseResource meta = houseResourceService.getLayoutMeta(id);
            if (meta == null || isDeleted(meta)) {
                return fail(404, "房源不存在");
            }

            User current = userUtils.getUser(request);
            boolean publicRead = Integer.valueOf(1).equals(meta.getState());
            if (!publicRead && !canWrite(meta, current)) {
                return fail(403, "无权查看该房源户型");
            }

            JsonNode layout;
            try {
                layout = parseLayout(meta.getLayoutJson());
            } catch (Exception e) {
                return fail(500, "户型数据损坏，请联系管理员");
            }
            // 已上架房源的公开读不能带 comments 作者标识；房东/管理员保留完整数据。
            if (layout != null && !canWrite(meta, current)) {
                stripCommentAuthors(layout);
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("version", meta.getVersion() == null ? 0 : meta.getVersion());
            result.put("layout", layout);
            return ApiResponse.ok(result);
        }

        @PutMapping("/{id}/layout")
        public ApiResponse<Map<String, Object>> put(@PathVariable("id") String id,
                                                    @RequestBody(required = false) JsonNode body,
                                                    HttpServletRequest request) {
            if (!layoutEnabled) {
                return fail(403, "户型功能未启用（FEATURE_LAYOUT_MVP_ENABLED=false）");
            }
            HouseResource meta = houseResourceService.getLayoutMeta(id);
            if (meta == null || isDeleted(meta)) {
                return fail(404, "房源不存在");
            }

            User current = userUtils.getUser(request);
            if (!canWrite(meta, current)) {
                return fail(403, "仅房东或管理员可保存户型");
            }
            if (body == null || !body.isObject()) {
                return fail(400, "请求体必须是 JSON 对象");
            }

            JsonNode versionNode = body.get("version");
            if (versionNode == null || !versionNode.isIntegralNumber()
                    || !versionNode.canConvertToInt() || versionNode.intValue() < 0) {
                return fail(400, "version 必须是非负整数");
            }
            int version = versionNode.intValue();

            JsonNode layout = body.get("layout");
            if (layout == null) {
                return fail(400, "缺少 layout");
            }

            String layoutJson = null;
            if (!layout.isNull()) {
                if (!layout.isObject()) {
                    return fail(400, "layout 必须是 JSON 对象");
                }
                String structureError = validateLayout(layout);
                if (structureError != null) {
                    return fail(400, structureError);
                }
                try {
                    layoutJson = objectMapper.writeValueAsString(layout);
                } catch (Exception e) {
                    return fail(400, "layout 无法序列化");
                }
                if (layoutJson.getBytes(StandardCharsets.UTF_8).length > MAX_LAYOUT_BYTES) {
                    return fail(400, "layout 不能超过 64KB");
                }
            }

            int updated = houseResourceService.updateLayout(id, version, layoutJson, current.getId());
            if (updated == 0) {
                HouseResource latest = houseResourceService.getLayoutMeta(id);
                if (latest == null || isDeleted(latest)) {
                    return fail(404, "房源不存在");
                }
                return fail(409, "户型已被其他操作更新，请重新加载");
            }

            Map<String, Object> result = new LinkedHashMap<>();
            result.put("version", version + 1);
            try {
                result.put("layout", layoutJson == null ? null : objectMapper.readTree(layoutJson));
            } catch (Exception ignored) {
                result.put("layout", layout);
            }
            return ApiResponse.ok(result);
        }

        private boolean canWrite(HouseResource meta, User current) {
            if (current == null || current.getId() == null || current.getId().trim().isEmpty()) {
                return false;
            }
            if (current.getRole() != null && current.getRole() == 2) {
                return true;
            }
            String ownerId = meta.getCreateBy() == null ? null : meta.getCreateBy().getId();
            return ownerId != null && !ownerId.isEmpty() && ownerId.equals(current.getId());
        }

        private boolean isDeleted(HouseResource meta) {
            return Integer.valueOf(1).equals(meta.getDelFlag());
        }

        private JsonNode parseLayout(String json) throws Exception {
            if (json == null || json.trim().isEmpty()) {
                return null;
            }
            JsonNode node = objectMapper.readTree(json);
            return node == null || node.isNull() ? null : node;
        }

        private void stripCommentAuthors(JsonNode layout) {
            JsonNode comments = layout.get("comments");
            if (comments == null || !comments.isArray()) {
                return;
            }
            for (JsonNode comment : comments) {
                if (comment != null && comment.isObject()) {
                    ((ObjectNode) comment).remove("author");
                }
            }
        }

        private String validateLayout(JsonNode layout) {
            if (depth(layout) > MAX_DEPTH) {
                return "布局层级不能超过 8 层";
            }
            String error = checkArray(layout, "walls", MAX_WALLS);
            if (error == null) {
                error = checkArray(layout, "doors", MAX_DOORS);
            }
            if (error == null) {
                error = checkArray(layout, "windows", MAX_WINDOWS);
            }
            if (error == null) {
                error = checkArray(layout, "rooms", MAX_ROOMS);
            }
            if (error == null) {
                error = checkArray(layout, "comments", MAX_COMMENTS);
            }
            if (error == null) {
                error = checkCommentText(layout);
            }
            return error;
        }

        /** 单条留言文本上限，避免一条留言塞满整个 layout */
        private String checkCommentText(JsonNode layout) {
            JsonNode node = layout.get("comments");
            if (node == null || !node.isArray()) {
                return null;
            }
            for (JsonNode comment : node) {
                if (comment == null || !comment.isObject()) {
                    continue;
                }
                JsonNode text = comment.get("text");
                if (text != null && text.isTextual() && text.asText().length() > MAX_COMMENT_TEXT) {
                    return "单条留言不能超过 " + MAX_COMMENT_TEXT + " 字";
                }
            }
            return null;
        }

        private String checkArray(JsonNode layout, String field, int max) {
            JsonNode node = layout.get(field);
            if (node == null || node.isNull()) {
                return null;
            }
            if (!node.isArray()) {
                return field + " 必须是数组";
            }
            if (node.size() > max) {
                return field + " 不能超过 " + max + " 个";
            }
            return null;
        }

        private int depth(JsonNode node) {
            if (node == null || node.isValueNode()) {
                return 1;
            }
            int childMax = 0;
            for (JsonNode child : node) {
                childMax = Math.max(childMax, depth(child));
            }
            return childMax + 1;
        }

        private ApiResponse<Map<String, Object>> fail(int code, String message) {
            return ApiResponse.fail(code, message);
        }
    }
}
