package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.api.dao.V2Mapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 热度榜的边界与封面遮罩：不连数据库，只验证 Java 侧收敛逻辑。
 * SQL 口径由 V2Mapper.findHotHouses 负责，这里不重复断言。
 */
public class HotHouseServiceTest {

    private V2Mapper v2Mapper;
    private PicAuditService picAuditService;
    private HotHouseService service;

    @BeforeEach
    public void setUp() {
        v2Mapper = mock(V2Mapper.class);
        picAuditService = mock(PicAuditService.class);
        service = new HotHouseService();
        ReflectionTestUtils.setField(service, "v2Mapper", v2Mapper);
        ReflectionTestUtils.setField(service, "picAuditService", picAuditService);
        when(picAuditService.findMapByFileNames(any())).thenReturn(Collections.emptyMap());
    }

    @Test
    public void limitIsClampedAndRankStartsAtOne() {
        when(v2Mapper.findHotHouses(anyInt())).thenReturn(Arrays.asList(row("h1", null), row("h2", null)));

        List<Map<String, Object>> top = service.top(999);
        assertEquals(2, top.size());
        assertEquals(1, top.get(0).get("rank"));
        assertEquals(2, top.get(1).get("rank"));
        verify(v2Mapper).findHotHouses(50);

        service.top(0);
        verify(v2Mapper).findHotHouses(10);

        service.top(-3);
        verify(v2Mapper, times(2)).findHotHouses(10);
    }

    @Test
    public void emptyRowsReturnEmptyListWithoutRank() {
        when(v2Mapper.findHotHouses(anyInt())).thenReturn(Collections.emptyList());
        assertEquals(0, service.top(10).size());
    }

    @Test
    public void rejectedCoverIsHiddenAndPendingCoverIsReplaced() {
        Map<String, Object> rejected = row("h1", "/images/bad.jpg");
        Map<String, Object> pending = row("h2", "/images/wait.jpg");
        Map<String, Object> passed = row("h3", "/images/ok.jpg");
        Map<String, Object> legacy = row("h4", "legacy.jpg");
        when(v2Mapper.findHotHouses(anyInt())).thenReturn(new ArrayList<>(Arrays.asList(
                rejected, pending, passed, legacy)));

        Map<String, PicAudit> audits = new HashMap<>();
        audits.put("bad.jpg", audit(PicAudit.STATUS_REJECT));
        audits.put("wait.jpg", audit(PicAudit.STATUS_PENDING));
        audits.put("ok.jpg", audit(PicAudit.STATUS_PASS));
        when(picAuditService.findMapByFileNames(any())).thenReturn(audits);

        List<Map<String, Object>> top = service.top(10);

        assertNull(top.get(0).get("coverUrl"), "REJECT 封面不应下发");
        assertEquals("/images/" + PicAuditService.placeholderName(), top.get(1).get("coverUrl"));
        assertEquals("/images/ok.jpg", top.get(2).get("coverUrl"));
        // 无审核记录的历史图沿用原 URL 口径（相对 /images 的路径不带前缀）
        assertEquals("legacy.jpg", top.get(3).get("coverUrl"));
    }

    private Map<String, Object> row(String houseId, String coverUrl) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("houseId", houseId);
        row.put("coverUrl", coverUrl);
        return row;
    }

    private PicAudit audit(String status) {
        PicAudit audit = new PicAudit();
        audit.setStatus(status);
        return audit;
    }
}
