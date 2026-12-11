package com.wt.hrentSystem.hrent.service;

import com.wt.hrentSystem.api.v2.PicAudit;
import com.wt.hrentSystem.api.v2.PicAuditService;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.BaseService;
import com.wt.hrentSystem.hrent.config.PicType;
import com.wt.hrentSystem.hrent.dao.HouseResourceDao;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.entity.Pic;
import com.wt.hrentSystem.hrent.entity.Tag;
import com.wt.hrentSystem.hrent.entity.dto.TagDto;
import org.apache.commons.lang.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service("HouseResourceService")
public class HouseResourceService extends BaseService<HouseResourceDao, HouseResource> {

    @Resource
    PicService picService;

    @Resource
    TagService tagService;

    @Resource
    PicAuditService picAuditService;

    /**
     * 通过ID查询单条数据
     *
     * @param id 主键
     * @return 实例对象
     */
    @Override
    public HouseResource get(String id) {
        HouseResource houseResource = super.get(id);
        Pic pic = new Pic();
        pic.setHouseId(houseResource.getId());
        houseResource.setPicList(picService.findList(pic));
        houseResource.setTagList(tagService.findByHouseId(houseResource.getId()));
        // [CMP-02] 详情同样过滤违规图、待审图换占位
        applyAuditMask(Collections.singletonList(houseResource));
        return houseResource;
    }

    /**
     * [SEC-11] 公开详情：只查已上架且未软删的房源。
     * 内部/管理端流程继续使用 {@link #get(String)}，避免把未上架房源一并挡掉。
     */
    public HouseResource getPublic(String id) {
        if (StringUtils.isBlank(id)) {
            return null;
        }
        HouseResource houseResource = dao.getPublic(id);
        if (houseResource == null) {
            return null;
        }
        fillPicsAndTags(Collections.singletonList(houseResource));
        return houseResource;
    }

    /**
     * [LAYOUT-MVP] 户型接口只取读写所需最小字段，不加载图片/标签。
     */
    public HouseResource getLayoutMeta(String id) {
        if (StringUtils.isBlank(id)) {
            return null;
        }
        return dao.getLayoutMeta(id);
    }

    /**
     * [LAYOUT-MVP] 基于 version 的 CAS 保存。返回 0 表示版本冲突或房源已删除。
     */
    @Transactional
    public int updateLayout(String id, Integer version, String layoutJson, String updateBy) {
        if (StringUtils.isBlank(id) || version == null) {
            return 0;
        }
        return dao.updateLayoutIfVersion(id, version, layoutJson, updateBy);
    }

    /**
     * 查询多条数据
     * @param houseResource
     * @return
     */
    public List<HouseResource> findList(HouseResource houseResource){
        return super.findList(houseResource);
    }

    /**
     * [PERF-01] 列表图片/标签批量回填。
     * 原实现每条房源各查一次图片、一次标签（10 条房源 = 1 + 20 条 SQL）；
     * 改为一次 in 查询后在内存按 houseId 分组，10 条房源固定 3 条 SQL（主查询 + 图片 + 标签）。
     */
    private void fillPicsAndTags(List<HouseResource> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        List<String> houseIds = new ArrayList<>(list.size());
        for (HouseResource resource : list) {
            if (resource != null && StringUtils.isNotBlank(resource.getId())) {
                houseIds.add(resource.getId());
            }
        }
        if (houseIds.isEmpty()) {
            return;
        }
        Map<String, List<Pic>> picMap = picService.findByHouseIds(houseIds).stream()
                .collect(Collectors.groupingBy(Pic::getHouseId));
        Map<String, List<TagDto>> tagMap = tagService.findByHouseIds(houseIds).stream()
                .collect(Collectors.groupingBy(TagDto::getHouseId));
        for (HouseResource resource : list) {
            if (resource == null) {
                continue;
            }
            resource.setPicList(picMap.getOrDefault(resource.getId(), Collections.emptyList()));
            resource.setTagList(tagMap.getOrDefault(resource.getId(), Collections.emptyList()));
        }
        applyAuditMask(list);
    }

    /**
     * [CMP-02] 按图片审核状态处理列表：
     *   - REJECT：从列表剔除（前端不再拿到违规图）；
     *   - PENDING/REVIEW：URL 换成固定占位图，并带 auditStatus；
     *   - PASS 或没有审核记录（历史图片）：原样返回。
     */
    private void applyAuditMask(List<HouseResource> list) {
        if (list == null || list.isEmpty()) {
            return;
        }
        List<String> fileNames = new ArrayList<>();
        for (HouseResource resource : list) {
            if (resource == null || resource.getPicList() == null) {
                continue;
            }
            for (Pic pic : resource.getPicList()) {
                String fileName = PicAuditService.fileNameOf(pic.getUrl());
                if (StringUtils.isNotBlank(fileName)) {
                    fileNames.add(fileName);
                }
            }
        }
        if (fileNames.isEmpty()) {
            return;
        }
        Map<String, PicAudit> auditMap = picAuditService.findMapByFileNames(fileNames);
        for (HouseResource resource : list) {
            if (resource == null || resource.getPicList() == null) {
                continue;
            }
            Iterator<Pic> iterator = resource.getPicList().iterator();
            while (iterator.hasNext()) {
                Pic pic = iterator.next();
                String fileName = PicAuditService.fileNameOf(pic.getUrl());
                PicAudit audit = fileName == null ? null : auditMap.get(fileName);
                if (audit == null) {
                    // 该图片没有审核记录（功能上线前的历史图 / 非上传链路写入）：默认放行
                    pic.setAuditStatus(PicAudit.STATUS_PASS);
                    continue;
                }
                pic.setAuditStatus(audit.getStatus());
                if (PicAudit.STATUS_REJECT.equals(audit.getStatus())) {
                    iterator.remove();
                } else if (!PicAudit.STATUS_PASS.equals(audit.getStatus())) {
                    pic.setUrl(placeholderFor(pic.getUrl()));
                }
            }
        }
    }

    /** 保持原 URL 口径：v2 图用 /images/ 前缀，存量图用相对 /images 的路径 */
    private String placeholderFor(String originalUrl) {
        String placeholder = PicAuditService.placeholderName();
        if (originalUrl != null && originalUrl.startsWith("/images/")) {
            return "/images/" + placeholder;
        }
        return "/" + placeholder;
    }

    /**
     * 分页查询多条数据
     * @param page
     * @param houseResource
     * @return 消息集合
     */
    public Page<HouseResource> findPage(Page page, HouseResource houseResource) {
        Page page1 = super.findPage(page, houseResource);
        List<HouseResource> list = page1.getList();
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        return page1;
    }

    /**
     * 微信小程序通过地址查询房源
     */
    public Page<HouseResource> findHouseByConditionPage(Page page,HouseResource houseResource){
        if(houseResource.getPage()!=null && houseResource.getPage().getPageSize()>0){
            page.setPageSize(houseResource.getPage().getPageSize());
        }
        houseResource.setPage(page);
        List<HouseResource> list = this.dao.findHouseByConditionPage(houseResource);
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        page.setList(list);
        // [P1-01] 补真实总数：小程序搜索页用 count 判断是否还能加载下一页
        page.setCount(this.dao.countHouseByCondition(houseResource));
        return page;
    }


    /**
     * 删除数据
     * @param houseResource
     */

    public void delete(HouseResource houseResource) {
        // [P0-09] id 为空时 mapper 会退化成全表下架
        if (houseResource == null || houseResource.getId() == null || houseResource.getId().trim().isEmpty()) {
            throw new IllegalArgumentException("删除房源必须指定 id");
        }
        super.delete(houseResource);
    }

    /**
     * 更新或插入数据
     */
    @Transactional
    public void save(HouseResource houseResource){
        //判断房源id是否为空，如果为空则为新增，如果不为空则为保存
        if(StringUtils.isBlank(houseResource.getId())){
            //生成流水号
            SimpleDateFormat simpleDateFormat = new SimpleDateFormat("yyyyMMddHHmmss");
            Date date = new Date();
            String format = simpleDateFormat.format(date);
            String uid = "HR"+format+System.currentTimeMillis();
//            houseResource.preInsert();
            houseResource.setId(uid);
            houseResource.setCreateBy(houseResource.getCurrentUser());
            houseResource.setUpdateBy(houseResource.getCurrentUser());
            houseResource.setCreateDate(new Date());
            houseResource.setUpdateDate(new Date());
            //新增的房源将其状态设置为0表示审核中
            houseResource.setState(0);
            //将删除标志设置为0
            houseResource.setDelFlag(0);
            // [docs61-2.6] 区位两级：发布时按地址首段派生小区名（与 V81 回填同规则）
            houseResource.setBizArea(deriveBizArea(houseResource));
            //先将房源图片全部插入
            List<Pic> picList = houseResource.getPicList();
            for (Pic pic : picList) {
                pic.setCurrentUser(houseResource.getCurrentUser());
                pic.preInsert();
                //设置房源信息
                pic.setHouseId(houseResource.getId());
                pic.setState(1);
                pic.setType(PicType.HouseResource);
                picService.insert(pic);
            }
            //将标签信息全部插入
            List<TagDto> tagList = houseResource.getTagList();
            for (TagDto tagDto : tagList) {
                tagDto.setCurrentUser(houseResource.getCurrentUser());
                tagDto.preInsert();
                //设置标签信息
                tagDto.setHouseId(houseResource.getId());
                tagService.addHouseTags(tagDto);
            }
            //保存房源信息
            this.dao.insert(houseResource);
        }else{
            //如果房源id不为空
            houseResource.preUpdate();
            // [docs61-2.6] 编辑时若改了地址且未显式给小区名，同样按首段派生补齐
            if (StringUtils.isBlank(houseResource.getBizArea())) {
                houseResource.setBizArea(deriveBizArea(houseResource));
            }
            //如果更改了图片将原本的房源图片查询出来，删除后在添加新的图片
            if(houseResource.getPicList()!=null&&houseResource.getPicList().size()>0){
                Pic picFind = new Pic();
                picFind.setHouseId(houseResource.getId());
                List<Pic> oldList = picService.findList(picFind);
                //将原本的图片列表删除
                for (Pic pic : oldList) {
                    picService.realDelete(pic.getId());
                }
                //再将房源图片全部插入
                List<Pic> picList = houseResource.getPicList();
                for (Pic pic : picList) {
                    pic.setCurrentUser(houseResource.getCurrentUser());
                    pic.preInsert();
                    //设置房源信息
                    pic.setHouseId(houseResource.getId());
                    pic.setState(1);
                    pic.setType(PicType.HouseResource);
                    picService.insert(pic);
                }
            }
            //如果更改了标签，将原来的所有标签全部删除，再添加新的标签
            if(houseResource.getTagList()!=null&&houseResource.getTagList().size()>0){
                tagService.deleteByHouseId(houseResource.getId());
                List<TagDto> tagList = houseResource.getTagList();
                for (TagDto tagDto : tagList) {
                    tagDto.setCurrentUser(houseResource.getCurrentUser());
                    tagDto.preInsert();
                    //设置标签信息
                    tagDto.setHouseId(houseResource.getId());
                    tagService.addHouseTags(tagDto);
                }
            }
            //保存房源信息
            this.dao.update(houseResource);
        }
    }

    /** [docs61-2.6] 小区名派生：地址首个空格前的段（2~16 字）视为小区，形态不符留空 */
    private String deriveBizArea(HouseResource houseResource) {
        String addr = houseResource.getAddress();
        if (StringUtils.isBlank(addr)) {
            return null;
        }
        int sp = addr.indexOf(' ');
        String seg = (sp > 0 ? addr.substring(0, sp) : addr).trim();
        return (seg.length() >= 2 && seg.length() <= 16) ? seg : null;
    }

    //根据角色查询房源信息
    public Page<HouseResource> findByRole(Page<HouseResource> page, HouseResource houseResource) {
        if(houseResource.getPage()!=null && houseResource.getPage().getPageSize()>0){
            page.setPageSize(houseResource.getPage().getPageSize());
        }
        houseResource.setPage(page);
        List<HouseResource> list = this.dao.findByRolePage(houseResource);
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        page.setList(list);
        return page;
    }

    //查询某个用户的房源数量
    /** [P2-03] 批量按 id 查房源（申请列表回填用） */
    public List<HouseResource> findByIds(List<String> ids) {
        if (ids == null || ids.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return this.dao.findByIds(ids);
    }

    public Integer getCountByUserId(String userId) {
        return this.dao.getCountByUserId(userId);
    }

    //查询我看过的房源
    public Page<HouseResource> findViewedHousePage(Page<HouseResource> page, HouseResource houseResource) {
        if(houseResource.getPage()!=null && houseResource.getPage().getPageSize()>0){
            page.setPageSize(houseResource.getPage().getPageSize());
        }
        houseResource.setPage(page);
        List<HouseResource> list = this.dao.findViewedHousePage(houseResource);
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        page.setList(list);
        return page;
    }

    //查询我收藏的房源
    public Page<HouseResource> findCollectionHousePage(Page<HouseResource> page, HouseResource houseResource) {
        if(houseResource.getPage()!=null && houseResource.getPage().getPageSize()>0){
            page.setPageSize(houseResource.getPage().getPageSize());
        }
        houseResource.setPage(page);
        List<HouseResource> list = this.dao.findCollectionHousePage(houseResource);
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        page.setList(list);
        // [COLLECT] 原实现 count 恒为 0，Web 端分页条拿不到总数；补一次同条件 count
        Integer count = this.dao.findCollectionHouseCount(houseResource);
        page.setCount(count == null ? 0 : count);
        return page;
    }

    //查询我正在租的房源
    public Page<HouseResource> findRentingHousePage(Page<HouseResource> page, HouseResource houseResource) {
        if(houseResource.getPage()!=null && houseResource.getPage().getPageSize()>0){
            page.setPageSize(houseResource.getPage().getPageSize());
        }
        houseResource.setPage(page);
        List<HouseResource> list = this.dao.findRentingHousePage(houseResource);
        // [PERF-01] 批量回填图片与标签（原逐条查询，10 条房源会打出 20 条 SQL）
        fillPicsAndTags(list);
        page.setList(list);
        return page;
    }

    public Integer findScaleCount(HouseResource houseResource){
        return this.dao.findScaleCount(houseResource);
    }
}
