package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.api.dao.V2Mapper;
import org.apache.commons.lang.StringUtils;
import org.springframework.stereotype.Service;

import javax.annotation.Resource;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 房源热度榜（课程创新点：房源热度排行榜）。
 *
 * 口径固定：热度 = 收藏数×3 + 看房申请数×2 + 租房申请数×5，只统计已上架房源。
 * 统计放在 SQL 里做（三路各自 group by 再 join，避免计数被笛卡尔积放大），
 * Java 侧只做条数收敛、名次编号和封面审核遮罩，保证前端拿到的就是最终榜单。
 */
@Service
public class HotHouseService {

    /** 单次最多返回 50 条：limit 只影响返回行数，真正的成本在 SQL 聚合，仍需封顶防滥用 */
    private static final int MAX_LIMIT = 50;
    private static final int DEFAULT_LIMIT = 10;

    @Resource
    private V2Mapper v2Mapper;

    @Resource
    private PicAuditService picAuditService;

    public List<Map<String, Object>> top(int limit) {
        int size = limit <= 0 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);
        List<Map<String, Object>> rows = v2Mapper.findHotHouses(size);
        List<Map<String, Object>> out = new ArrayList<>();
        if (rows == null || rows.isEmpty()) {
            return out;
        }
        applyCoverAuditMask(rows);
        int rank = 0;
        for (Map<String, Object> row : rows) {
            Map<String, Object> item = new LinkedHashMap<>(row);
            item.put("rank", ++rank);
            out.add(item);
        }
        return out;
    }

    /**
     * [CMP-02] 封面审核遮罩：热度榜的 SQL 直接取 hrent_pic 首图，
     * 不经过房源列表的 applyAuditMask，会把 REJECT 图与待审图原样挂到榜单上。
     * 这里复用同一口径：REJECT 不展示，PENDING/REVIEW 换占位图，PASS/无记录原样返回。
     */
    private void applyCoverAuditMask(List<Map<String, Object>> rows) {
        List<String> fileNames = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            String fileName = PicAuditService.fileNameOf(stringValue(row.get("coverUrl")));
            if (StringUtils.isNotBlank(fileName)) {
                fileNames.add(fileName);
            }
        }
        if (fileNames.isEmpty()) {
            return;
        }
        Map<String, PicAudit> auditMap = picAuditService.findMapByFileNames(fileNames);
        if (auditMap.isEmpty()) {
            return;
        }
        for (Map<String, Object> row : rows) {
            String url = stringValue(row.get("coverUrl"));
            String fileName = PicAuditService.fileNameOf(url);
            PicAudit audit = fileName == null ? null : auditMap.get(fileName);
            if (audit == null || PicAudit.STATUS_PASS.equals(audit.getStatus())) {
                continue;
            }
            if (PicAudit.STATUS_REJECT.equals(audit.getStatus())) {
                row.put("coverUrl", null);
            } else {
                row.put("coverUrl", url != null && url.startsWith("/images/")
                        ? "/images/" + PicAuditService.placeholderName()
                        : "/" + PicAuditService.placeholderName());
            }
        }
    }

    private String stringValue(Object value) {
        return value == null ? null : String.valueOf(value);
    }
}
