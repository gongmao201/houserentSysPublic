package com.wt.hrentSystem.api.v2;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 场景只读数据访问：只查生成建议所需的字段，不在 AI 链路里做任何写操作。
 * 所有金额保持「分」，所有时间在 SQL 层格式化为 yyyy-MM-dd，避免时区二次转换。
 */
@Repository
public class AiDataDao {

    private final JdbcTemplate jdbcTemplate;

    public AiDataDao(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Map<String, Object> house(String houseId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT h.id AS houseId, h.address AS address, h.city AS city, h.county AS county, " +
                        "h.house_type AS houseType, h.area AS area, h.floor AS floor, " +
                        "h.money_fen AS priceFen, h.`describe` AS description, h.state AS state, " +
                        "h.create_by AS landlordId, " +
                        "(SELECT GROUP_CONCAT(t.name SEPARATOR ',') FROM hrent_tag_and_house th " +
                        " JOIN hrent_tag t ON t.id = th.tag_id WHERE th.house_id = h.id AND th.del_flag = 0) AS tagNames " +
                        "FROM hrent_house_resource h WHERE h.id = ? AND h.del_flag = 0 LIMIT 1",
                houseId);
        return first(rows);
    }

    public Map<String, Object> bill(String billId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT r.id AS billId, r.renting_id AS leaseId, r.period AS period, " +
                        "r.amount_fen AS amountFen, r.paid_fen AS paidFen, " +
                        "r.bill_status AS billStatus, DATE_FORMAT(r.payable_time,'%Y-%m-%d') AS payableDate, " +
                        "r.tenant_id AS tenantId, h.create_by AS landlordId, h.address AS houseTitle, " +
                        "u.name AS tenantName " +
                        "FROM hrent_rent r " +
                        "LEFT JOIN hrent_house_renting g ON g.id = r.renting_id " +
                        "LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "LEFT JOIN sys_user u ON u.id = r.tenant_id " +
                        "WHERE r.id = ? AND r.del_flag = 0 LIMIT 1",
                billId);
        return first(rows);
    }

    public Map<String, Object> repair(String repairId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT p.id AS repairId, p.house_id AS houseId, p.lease_id AS leaseId, " +
                        "p.tenant_id AS tenantId, p.landlord_id AS landlordId, p.type AS type, " +
                        "p.description AS description, p.status AS status, " +
                        "h.address AS houseTitle, u.name AS tenantName " +
                        "FROM repair_order p " +
                        "LEFT JOIN hrent_house_resource h ON h.id = p.house_id " +
                        "LEFT JOIN sys_user u ON u.id = p.tenant_id " +
                        "WHERE p.id = ? AND p.del_flag = 0 LIMIT 1",
                repairId);
        return first(rows);
    }

    public Map<String, Object> lease(String leaseId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT g.id AS leaseId, g.house_id AS houseId, g.tenant_id AS tenantId, " +
                        "g.money_fen AS moneyFen, g.status AS statusCode, g.contract AS contract, " +
                        "h.create_by AS landlordId, h.address AS houseTitle " +
                        "FROM hrent_house_renting g " +
                        "LEFT JOIN hrent_house_resource h ON h.id = g.house_id " +
                        "WHERE g.id = ? AND g.del_flag = 0 LIMIT 1",
                leaseId);
        return first(rows);
    }

    /**经营看板只送聚合 KPI，不送租客姓名/手机号/门牌 */
    public Map<String, Object> dashboard(String startDate, String endDate) {
        Map<String, Object> out = new LinkedHashMap<>();
        long totalHouses = count("SELECT COUNT(*) FROM hrent_house_resource WHERE del_flag = 0");
        long activeLeases = count("SELECT COUNT(*) FROM hrent_house_renting WHERE status = 0 AND del_flag = 0");
        long expiringLeases = count("SELECT COUNT(*) FROM hrent_house_renting " +
                "WHERE status = 0 AND del_flag = 0 AND end_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)");
        long overdueCount = count("SELECT COUNT(*) FROM hrent_rent " +
                "WHERE del_flag = 0 AND bill_status IN ('UNPAID','OVERDUE') AND payable_time < NOW()");
        long repairOpen = count("SELECT COUNT(*) FROM repair_order " +
                "WHERE del_flag = 0 AND status NOT IN ('ACCEPTED_BY_TENANT','CANCELLED')");
        long depositHeldFen = count("SELECT COALESCE(SUM(received_fen - deducted_fen - refunded_fen),0) " +
                "FROM deposit_ledger WHERE status IN ('HELD','DEDUCTION_PENDING')");
        Map<String, Object> sums = jdbcTemplate.queryForMap(
                "SELECT COALESCE(SUM(amount_fen),0) AS receivableFen, " +
                        "COALESCE(SUM(paid_fen),0) AS receivedFen " +
                        "FROM hrent_rent WHERE del_flag = 0 " +
                        "AND payable_time IS NOT NULL AND DATE(payable_time) BETWEEN ? AND ?",
                startDate, endDate);

        out.put("startDate", startDate);
        out.put("endDate", endDate);
        out.put("totalHouses", totalHouses);
        out.put("activeLeases", activeLeases);
        out.put("expiringLeases", expiringLeases);
        out.put("occupancyRate", rate(activeLeases, totalHouses));
        out.put("receivableFen", number(sums.get("receivableFen")));
        out.put("receivedFen", number(sums.get("receivedFen")));
        out.put("collectionRate", rate(number(sums.get("receivedFen")), number(sums.get("receivableFen"))));
        out.put("overdueCount", overdueCount);
        out.put("repairOpen", repairOpen);
        out.put("depositHeldFen", depositHeldFen);
        return out;
    }

    private long count(String sql) {
        Long value = jdbcTemplate.queryForObject(sql, Long.class);
        return value == null ? 0L : value;
    }

    private BigDecimal rate(long numerator, long denominator) {
        if (denominator <= 0) {
            return BigDecimal.ZERO.setScale(4, RoundingMode.HALF_UP);
        }
        return BigDecimal.valueOf(numerator)
                .divide(BigDecimal.valueOf(denominator), 4, RoundingMode.HALF_UP);
    }

    private long number(Object value) {
        return value instanceof Number ? ((Number) value).longValue() : 0L;
    }

    private Map<String, Object> first(List<Map<String, Object>> rows) {
        return rows == null || rows.isEmpty() ? null : rows.get(0);
    }
}
