package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.api.dao.StatsMapper;
import com.wt.hrentSystem.common.entity.User;
import org.springframework.stereotype.Service;

import javax.annotation.Resource;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 多时间粒度统计服务。
 *
 * 关键约束（安全）：
 * - granularity 只允许 hour/day/month/year 白名单值，绝不把前端字符串拼进 SQL；
 * - range 只允许 24h/7d/30d/12m/5y 白名单值，映射到固定的窗口桶数；
 * - 时间桶在服务端补齐（缺失桶补 0），前端拿到的序列一定是连续、等长的。
 */
@Service
public class StatsService {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /**时间粒度白名单 */
    private static final List<String> GRANULARITIES = java.util.Arrays.asList("hour", "day", "month", "year");

    /**时间范围白名单 → 桶数（按粒度换算后的实际桶数） */
    private static final Map<String, Integer> RANGE_BUCKETS = new LinkedHashMap<>();

    static {
        RANGE_BUCKETS.put("24h", 24);
        RANGE_BUCKETS.put("7d", 7);
        RANGE_BUCKETS.put("30d", 30);
        RANGE_BUCKETS.put("12m", 12);
        RANGE_BUCKETS.put("5y", 5);
    }

    @Resource
    private StatsMapper statsMapper;

    /**
     * 时间趋势统计。
     *
     * @param granularity hour/day/month/year
     * @param range       24h/7d/30d/12m/5y
     * @param metric      apply（成交申请）/ message（消息）/ repair（报修工单）
     */
    public Map<String, Object> trend(User user, String granularity, String range, String metric) {
        String g = normalizeGranularity(granularity);
        String r = normalizeRange(range);
        String m = normalizeMetric(metric);
        boolean isAdmin = user.getRole() != null && user.getRole() == 2;
        int role = user.getRole() == null ? 0 : user.getRole();

        int bucketCount = bucketCount(g, r);
        LocalDateTime end = LocalDateTime.now(ZONE).withSecond(0).withNano(0);
        LocalDateTime start = bucketStart(g, r, end);

        List<Map<String, Object>> raw;
        if ("message".equals(m)) {
            raw = statsMapper.countMessageByTime(g, toDate(start), toDate(end), user.getId());
        } else if ("repair".equals(m)) {
            raw = statsMapper.countRepairByTime(g, toDate(start), toDate(end), user.getId(), isAdmin);
        } else {
            raw = statsMapper.countApplyRentByTime(g, toDate(start), toDate(end), user.getId(), role, isAdmin);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("granularity", g);
        result.put("range", r);
        result.put("metric", m);
        result.put("labels", buildLabels(g, start, bucketCount));
        result.put("values", buildValues(raw, buildLabels(g, start, bucketCount)));
        result.put("total", sum(result));
        return result;
    }

    /**消息分类统计：按 message_name 聚合，前端映射中文标签 */
    public Map<String, Object> messageCategories(User user) {
        List<Map<String, Object>> raw = statsMapper.countMessageByCategory(user.getId());
        List<Map<String, Object>> list = new ArrayList<>();
        long total = 0;
        for (Map<String, Object> row : raw) {
            Map<String, Object> item = new LinkedHashMap<>();
            Object category = row.get("category");
            item.put("category", category == null ? "OTHER" : String.valueOf(category));
            item.put("total", toInt(row.get("total")));
            list.add(item);
            total += toInt(row.get("total"));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("total", total);
        return result;
    }

    /**工作台待办计数 */
    public Map<String, Object> todos(User user) {
        boolean isAdmin = user.getRole() != null && user.getRole() == 2;
        int role = user.getRole() == null ? 0 : user.getRole();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("pendingRentApply", statsMapper.countPendingRentApply(user.getId(), role, isAdmin));
        result.put("pendingBill", statsMapper.countPendingBill(user.getId(), role, isAdmin));
        result.put("openRepair", statsMapper.countOpenRepair(user.getId(), isAdmin));
        result.put("unreadMessage", statsMapper.countUnreadMessage(user.getId()));
        return result;
    }

    /**
     * [docs61-2.3] 数据看板 KPI 聚合。
     *
     * 替代前端「pageSize:1000 拉全量再客户端统计」：一次请求返回房源总数、
     * 空置率（按生效租约反查，非 house.state）、平均评分与成交环比。
     * 房东只看自己房源，其余角色看全量。
     */
    public Map<String, Object> dashboard(User user) {
        boolean isLandlord = user.getRole() != null && user.getRole() == 1;
        String createBy = isLandlord ? user.getId() : null;

        Map<String, Object> occupancy = statsMapper.countHouseOccupancy(createBy);
        int supply = toInt(occupancy == null ? null : occupancy.get("supplyCount"));
        int occupied = toInt(occupancy == null ? null : occupancy.get("occupiedCount"));
        int vacant = Math.max(supply - occupied, 0);

        LocalDate monthStart = LocalDate.now(ZONE).withDayOfMonth(1);
        int applyThisMonth = statsMapper.countApplyRentBetween(
                toDate(monthStart.atStartOfDay()), toDate(LocalDateTime.now(ZONE)));
        int applyLastMonth = statsMapper.countApplyRentBetween(
                toDate(monthStart.minusMonths(1).atStartOfDay()),
                toDate(monthStart.atStartOfDay().minusSeconds(1)));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("houseTotal", supply);
        result.put("supplyCount", supply);
        result.put("occupiedCount", occupied);
        result.put("vacantCount", vacant);
        result.put("vacancyRate", supply == 0 ? null : round1(vacant * 100.0 / supply));
        result.put("avgScore", statsMapper.avgPublishedReviewScore());
        result.put("applyThisMonth", applyThisMonth);
        result.put("applyLastMonth", applyLastMonth);
        result.put("applyMom", applyLastMonth == 0 ? null
                : round1((applyThisMonth - applyLastMonth) * 100.0 / applyLastMonth));
        return result;
    }

    private double round1(double value) {
        return Math.round(value * 10) / 10.0;
    }

    /**
     * [docs61-2.6] 小区维度热度榜：套数 / 均价（元/月）/ 平均核验分。
     * 数据只有聚合后的区名与统计值，不含个体房源，各登录角色口径一致。
     */
    public Map<String, Object> areaRanking() {
        List<Map<String, Object>> raw = statsMapper.areaRanking();
        List<Map<String, Object>> list = new ArrayList<>();
        int rank = 0;
        for (Map<String, Object> row : raw) {
            rank++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rank);
            item.put("bizArea", row.get("bizArea"));
            item.put("region", row.get("region"));
            item.put("houseCount", toInt(row.get("houseCount")));
            item.put("avgRent", toInt(row.get("avgRent")));
            Object audit = row.get("avgAudit");
            item.put("avgAudit", audit == null ? null : Double.parseDouble(String.valueOf(audit)));
            list.add(item);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        return result;
    }

    // ---------------- 参数白名单 ----------------

    private String normalizeGranularity(String value) {
        String g = value == null ? "" : value.trim().toLowerCase();
        if (!GRANULARITIES.contains(g)) {
            throw ApiException.bad("granularity 取值不合法，允许：" + String.join("/", GRANULARITIES));
        }
        return g;
    }

    private String normalizeRange(String value) {
        String r = value == null ? "" : value.trim().toLowerCase();
        if (!RANGE_BUCKETS.containsKey(r)) {
            throw ApiException.bad("range 取值不合法，允许：" + String.join("/", RANGE_BUCKETS.keySet()));
        }
        return r;
    }

    private String normalizeMetric(String value) {
        String m = value == null ? "" : value.trim().toLowerCase();
        if (!"apply".equals(m) && !"message".equals(m) && !"repair".equals(m)) {
            throw ApiException.bad("metric 取值不合法，允许：apply/message/repair");
        }
        return m;
    }

    // ---------------- 桶计算 ----------------

    /**range 在当前粒度下的实际桶数 */
    private int bucketCount(String granularity, String range) {
        if ("hour".equals(granularity)) {
            return "24h".equals(range) ? 24 : Math.min(RANGE_BUCKETS.get(range), 24);
        }
        if ("day".equals(granularity)) {
            if ("24h".equals(range)) {
                return 1;
            }
            return Math.min(RANGE_BUCKETS.get(range), 30);
        }
        if ("month".equals(granularity)) {
            if ("24h".equals(range) || "7d".equals(range) || "30d".equals(range)) {
                return 1;
            }
            return "5y".equals(range) ? 5 : 12;
        }
        return "5y".equals(range) ? 5 : 1;
    }

    /**窗口起点（不含），保证桶数与 range 一致 */
    private LocalDateTime bucketStart(String granularity, String range, LocalDateTime end) {
        int count = bucketCount(granularity, range);
        if ("hour".equals(granularity)) {
            return end.minusHours(count);
        }
        if ("day".equals(granularity)) {
            return end.minusDays(count);
        }
        if ("month".equals(granularity)) {
            return end.minusMonths(count);
        }
        return end.minusYears(count);
    }

    /**生成连续桶标签（与 StatsMapper.xml 的 DATE_FORMAT 模板严格一致） */
    private List<String> buildLabels(String granularity, LocalDateTime start, int count) {
        List<String> labels = new ArrayList<>(count);
        if ("hour".equals(granularity)) {
            DateTimeFormatter f = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:00");
            for (int i = 0; i < count; i++) {
                labels.add(start.plusHours(i + 1).format(f));
            }
        } else if ("day".equals(granularity)) {
            DateTimeFormatter f = DateTimeFormatter.ofPattern("yyyy-MM-dd");
            for (int i = 0; i < count; i++) {
                labels.add(start.plusDays(i + 1).format(f));
            }
        } else if ("month".equals(granularity)) {
            DateTimeFormatter f = DateTimeFormatter.ofPattern("yyyy-MM");
            for (int i = 0; i < count; i++) {
                labels.add(start.plusMonths(i + 1).format(f));
            }
        } else {
            DateTimeFormatter f = DateTimeFormatter.ofPattern("yyyy");
            for (int i = 0; i < count; i++) {
                labels.add(start.plusYears(i + 1).format(f));
            }
        }
        return labels;
    }

    /**把 SQL 结果对齐到桶标签，缺失补 0 */
    private List<Integer> buildValues(List<Map<String, Object>> raw, List<String> labels) {
        Map<String, Integer> indexed = new LinkedHashMap<>();
        if (raw != null) {
            for (Map<String, Object> row : raw) {
                Object bucket = row.get("bucket");
                if (bucket == null) {
                    continue;
                }
                indexed.put(String.valueOf(bucket), toInt(row.get("total")));
            }
        }
        List<Integer> values = new ArrayList<>(labels.size());
        for (String label : labels) {
            Integer v = indexed.get(label);
            values.add(v == null ? 0 : v);
        }
        return values;
    }

    private int sum(Map<String, Object> result) {
        int total = 0;
        Object values = result.get("values");
        if (values instanceof List) {
            for (Object v : (List<?>) values) {
                total += toInt(v);
            }
        }
        return total;
    }

    private Date toDate(LocalDateTime time) {
        return Date.from(time.atZone(ZONE).toInstant());
    }

    private int toInt(Object value) {
        if (value == null) {
            return 0;
        }
        if (value instanceof Number) {
            return ((Number) value).intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(value));
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
