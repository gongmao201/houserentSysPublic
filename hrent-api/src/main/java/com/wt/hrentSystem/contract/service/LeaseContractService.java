package com.wt.hrentSystem.contract.service;

import com.wt.hrentSystem.api.dao.V2Mapper;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.PageResult;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.Rows;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.contract.dao.LeaseContractDao;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 合同签约前状态机（docs/46 P1-3）。
 *
 * DRAFT → PENDING_TENANT → PENDING_LANDLORD → PENDING_SIGN → SIGNED
 * 任一签约前状态可 CANCELLED；SIGNED 只允许「续租」产生新合同。
 * 签署成功时如果还没有运行时租约，自动创建 hrent_house_renting 并回填 lease_id，
 * 这样合同与租约、账单才能串成一条链。
 */
@Service
public class LeaseContractService {

    public static final String DRAFT = "DRAFT";
    public static final String PENDING_TENANT = "PENDING_TENANT";
    public static final String PENDING_LANDLORD = "PENDING_LANDLORD";
    public static final String PENDING_SIGN = "PENDING_SIGN";
    public static final String SIGNED = "SIGNED";
    public static final String CANCELLED = "CANCELLED";

    private static final Map<String, String> NAMES;
    private static final Map<String, Set<String>> TRANSITIONS;

    static {
        Map<String, String> names = new LinkedHashMap<>();
        names.put(DRAFT, "草稿");
        names.put(PENDING_TENANT, "待租客确认");
        names.put(PENDING_LANDLORD, "待房东确认");
        names.put(PENDING_SIGN, "待签署");
        names.put(SIGNED, "已签署");
        names.put(CANCELLED, "已取消");
        NAMES = Collections.unmodifiableMap(names);

        Map<String, Set<String>> map = new LinkedHashMap<>();
        map.put(DRAFT, new LinkedHashSet<>(Arrays.asList(PENDING_TENANT, CANCELLED)));
        map.put(PENDING_TENANT, new LinkedHashSet<>(Arrays.asList(PENDING_LANDLORD, CANCELLED)));
        map.put(PENDING_LANDLORD, new LinkedHashSet<>(Arrays.asList(PENDING_SIGN, CANCELLED)));
        map.put(PENDING_SIGN, new LinkedHashSet<>(Arrays.asList(SIGNED, CANCELLED)));
        map.put(SIGNED, Collections.emptySet());
        map.put(CANCELLED, Collections.emptySet());
        TRANSITIONS = Collections.unmodifiableMap(map);
    }

    @Resource
    private LeaseContractDao contractDao;

    @Resource
    private V2Mapper v2Mapper;

    @Resource
    private UserDao userDao;

    @Resource
    private V2Context v2Context;

    public static String statusName(String status) {
        String name = NAMES.get(status);
        return name == null ? status : name;
    }

    public static boolean knownStatus(String status) {
        return status != null && NAMES.containsKey(status);
    }

    public static List<String> allowedNext(String status) {
        List<String> result = new ArrayList<>();
        Set<String> next = TRANSITIONS.get(status);
        if (next != null) {
            result.addAll(next);
        }
        return result;
    }

    public PageResult<Map<String, Object>> mine(User user, String status, int pageNo, int pageSize) {
        if (status != null && !status.isEmpty() && !knownStatus(status)) {
            throw ApiException.bad("status 取值不合法");
        }
        List<Map<String, Object>> rows = contractDao.findMine(user.getId(), v2Context.isAdmin(user), status);
        List<Map<String, Object>> all = new ArrayList<>();
        if (rows != null) {
            for (Map<String, Object> row : rows) {
                all.add(toVo(row, false));
            }
        }
        int from = Math.min((pageNo - 1) * pageSize, all.size());
        int to = Math.min(from + pageSize, all.size());
        return PageResult.of(pageNo, pageSize, all.size(), new ArrayList<>(all.subList(from, to)));
    }

    public Map<String, Object> get(String id, User user) {
        Map<String, Object> row = require(id);
        assertAccess(user, row);
        Map<String, Object> vo = toVo(row, true);
        vo.put("logs", contractDao.findLogs(id));
        return vo;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> create(Map<String, Object> body, User user) {
        Req.body(body);
        String houseId = Req.str(body, "houseId", true, 32);
        String tenantId = Req.str(body, "tenantId", true, 32);
        String startDate = Req.str(body, "startDate", true, 10);
        String endDate = Req.str(body, "endDate", true, 10);
        LocalDate start = parseDate(startDate, "startDate");
        LocalDate end = parseDate(endDate, "endDate");
        validateDates(start, end);
        long rentFen = requirePositiveFen(body, "rentFen", "月租必须大于 0");
        long depositFen = optionalFen(body, "depositFen");
        int payDay = payDay(body);

        Map<String, Object> house = v2Mapper.getHouseForAudit(houseId);
        if (house == null) {
            throw ApiException.notFound("房源不存在");
        }
        String landlordId = Rows.str(house.get("landlordId"));
        assertLandlord(user, landlordId);
        User tenant = userDao.get(tenantId);
        if (tenant == null) {
            throw ApiException.notFound("租客不存在");
        }
        if (!v2Context.isAdmin(user) && tenantId.equals(user.getId())) {
            throw ApiException.bad("房东不能把合同签给自己，请选择租客");
        }

        String id = uuid();
        String contractNo = contractNo();
        String remark = Req.str(body, "remark", false, 500);
        String renewalOf = Req.str(body, "renewalOf", false, 32);
        if (renewalOf != null && contractDao.findById(renewalOf) == null) {
            throw ApiException.notFound("续租来源合同不存在");
        }
        contractDao.insert(id, contractNo, houseId, landlordId, tenantId,
                startDate, endDate, rentFen, depositFen, payDay, renewalOf, remark, user.getId());
        contractDao.insertLog(uuid(), id, "CREATE", null, DRAFT, user.getId(), "创建合同草稿");
        return get(id, user);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> update(String id, Map<String, Object> body, User user) {
        Req.body(body);
        Map<String, Object> row = require(id);
        assertLandlord(user, Rows.str(row.get("landlordId")));
        if (!DRAFT.equals(Rows.str(row.get("status")))) {
            throw ApiException.conflict("仅草稿状态可编辑");
        }
        String houseId = Req.str(body, "houseId", true, 32);
        String tenantId = Req.str(body, "tenantId", true, 32);
        String startDate = Req.str(body, "startDate", true, 10);
        String endDate = Req.str(body, "endDate", true, 10);
        LocalDate start = parseDate(startDate, "startDate");
        LocalDate end = parseDate(endDate, "endDate");
        validateDates(start, end);
        long rentFen = requirePositiveFen(body, "rentFen", "月租必须大于 0");
        long depositFen = optionalFen(body, "depositFen");
        int payDay = payDay(body);

        Map<String, Object> house = v2Mapper.getHouseForAudit(houseId);
        if (house == null) {
            throw ApiException.notFound("房源不存在");
        }
        assertLandlord(user, Rows.str(house.get("landlordId")));
        if (userDao.get(tenantId) == null) {
            throw ApiException.notFound("租客不存在");
        }
        String remark = Req.str(body, "remark", false, 500);
        int affected = contractDao.updateDraft(id, houseId, tenantId, startDate, endDate,
                rentFen, depositFen, payDay, remark, Rows.intOr(row.get("version"), 0));
        if (affected == 0) {
            throw ApiException.conflict("合同已被其他操作更新，请刷新后重试");
        }
        contractDao.insertLog(uuid(), id, "UPDATE", DRAFT, DRAFT, user.getId(), "修改合同草稿");
        return get(id, user);
    }

    /** 房东提交给租客确认：DRAFT → PENDING_TENANT */
    public Map<String, Object> submit(String id, User user) {
        Map<String, Object> row = require(id);
        assertLandlord(user, Rows.str(row.get("landlordId")));
        transition(row, DRAFT, PENDING_TENANT, "SUBMIT", "提交租客确认", user);
        return get(id, user);
    }

    /** 租客确认：PENDING_TENANT → PENDING_LANDLORD */
    public Map<String, Object> tenantConfirm(String id, User user) {
        Map<String, Object> row = require(id);
        assertParty(user, Rows.str(row.get("tenantId")), "仅租客本人可确认");
        transition(row, PENDING_TENANT, PENDING_LANDLORD, "TENANT_CONFIRM", "租客确认合同", user);
        return get(id, user);
    }

    /** 房东最终确认：PENDING_LANDLORD → PENDING_SIGN */
    public Map<String, Object> landlordConfirm(String id, User user) {
        Map<String, Object> row = require(id);
        assertLandlord(user, Rows.str(row.get("landlordId")));
        transition(row, PENDING_LANDLORD, PENDING_SIGN, "LANDLORD_CONFIRM", "房东确认合同", user);
        return get(id, user);
    }

    /**
     * 签署：PENDING_SIGN → SIGNED；没有运行时租约时自动创建，
     * 并回填 lease_id。本期是模拟签署，真实电子签只保留 Provider 接口。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> sign(String id, Map<String, Object> body, User user) {
        if (body != null) {
            Req.body(body);
        }
        Map<String, Object> row = require(id);
        assertAccess(user, row);
        if (!PENDING_SIGN.equals(Rows.str(row.get("status")))) {
            throw ApiException.conflict("仅待签署合同可签署（当前 " + statusName(Rows.str(row.get("status"))) + "）");
        }
        String houseId = Rows.str(row.get("houseId"));
        String leaseId = Rows.str(row.get("leaseId"));
        if (leaseId == null || leaseId.isEmpty()) {
            if (contractDao.countActiveRentingByHouse(houseId) > 0) {
                throw ApiException.conflict("该房源已有生效中的租约，不能重复签约");
            }
            leaseId = uuid();
            contractDao.insertRenting(leaseId, houseId, Rows.str(row.get("tenantId")),
                    Rows.longOr(row.get("rentFen"), 0L), Rows.longOr(row.get("depositFen"), 0L),
                    Rows.day(row.get("startDate")), Rows.day(row.get("endDate")),
                    Rows.str(row.get("landlordId")));
            contractDao.markHouseRented(houseId);
        }
        transition(row, PENDING_SIGN, SIGNED, "SIGN", "模拟签署完成，生成租约 " + leaseId, user, leaseId);
        return get(id, user);
    }

    /** 取消：签约前任一状态可取消，必须写原因 */
    public Map<String, Object> cancel(String id, Map<String, Object> body, User user) {
        Req.body(body);
        String reason = Req.str(body, "reason", true, 255);
        Map<String, Object> row = require(id);
        assertAccess(user, row);
        String from = Rows.str(row.get("status"));
        if (SIGNED.equals(from) || CANCELLED.equals(from)) {
            throw ApiException.conflict("已签署/已取消的合同不能取消");
        }
        transition(row, from, CANCELLED, "CANCEL", reason, user);
        return get(id, user);
    }

    /** 续租：基于已签合同新建 DRAFT，旧合同保持 SIGNED 作为历史 */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> renew(String id, User user) {
        Map<String, Object> row = require(id);
        assertLandlord(user, Rows.str(row.get("landlordId")));
        if (!SIGNED.equals(Rows.str(row.get("status")))) {
            throw ApiException.conflict("仅已签署合同可续租");
        }
        LocalDate oldEnd = LocalDate.parse(Rows.day(row.get("endDate")));
        LocalDate start = oldEnd.plusDays(1);
        LocalDate end = start.plusYears(1).minusDays(1);
        String newId = uuid();
        contractDao.insert(newId, contractNo(), Rows.str(row.get("houseId")),
                Rows.str(row.get("landlordId")), Rows.str(row.get("tenantId")),
                start.toString(), end.toString(), Rows.longOr(row.get("rentFen"), 0L),
                Rows.longOr(row.get("depositFen"), 0L), Rows.intOr(row.get("payDay"), 5),
                id, "续租自 " + Rows.str(row.get("contractNo")), user.getId());
        contractDao.insertLog(uuid(), newId, "RENEW", null, DRAFT, user.getId(),
                "续租自 " + Rows.str(row.get("contractNo")));
        return get(newId, user);
    }

    private void transition(Map<String, Object> row, String from, String to,
                            String action, String remark, User user) {
        transition(row, from, to, action, remark, user, null);
    }

    private void transition(Map<String, Object> row, String from, String to,
                            String action, String remark, User user, String leaseId) {
        String id = Rows.str(row.get("id"));
        if (!from.equals(Rows.str(row.get("status")))) {
            throw ApiException.conflict("合同状态已变化，请刷新后重试");
        }
        Set<String> allowed = TRANSITIONS.get(from);
        if (allowed == null || !allowed.contains(to)) {
            throw ApiException.conflict("状态流转非法：" + statusName(from) + " → " + statusName(to));
        }
        int affected = contractDao.transition(id, from, to, leaseId, Rows.intOr(row.get("version"), 0));
        if (affected == 0) {
            throw ApiException.conflict("合同已被其他操作更新，请刷新后重试");
        }
        contractDao.insertLog(uuid(), id, action, from, to, user.getId(), remark);
    }

    private Map<String, Object> require(String id) {
        Map<String, Object> row = contractDao.findById(id);
        if (row == null) {
            throw ApiException.notFound("合同不存在");
        }
        return row;
    }

    private void assertAccess(User user, Map<String, Object> row) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        String tenantId = Rows.str(row.get("tenantId"));
        String landlordId = Rows.str(row.get("landlordId"));
        if (!user.getId().equals(tenantId) && !user.getId().equals(landlordId)) {
            throw ApiException.forbidden("无权查看该合同");
        }
    }

    private void assertLandlord(User user, String landlordId) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        if (!user.getId().equals(landlordId)) {
            throw ApiException.forbidden("仅房源所属房东可操作");
        }
    }

    private void assertParty(User user, String allowedId, String message) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        if (!user.getId().equals(allowedId)) {
            throw ApiException.forbidden(message);
        }
    }

    private Map<String, Object> toVo(Map<String, Object> row, boolean withActions) {
        Map<String, Object> vo = Rows.copy(row);
        String status = Rows.str(row.get("status"));
        vo.put("statusName", statusName(status));
        vo.put("startDate", Rows.day(row.get("startDate")));
        vo.put("endDate", Rows.day(row.get("endDate")));
        vo.put("rentFen", Rows.longOr(row.get("rentFen"), 0L));
        vo.put("depositFen", Rows.longOr(row.get("depositFen"), 0L));
        vo.put("payDay", Rows.intOr(row.get("payDay"), 5));
        if (withActions) {
            vo.put("allowedNext", allowedNext(status));
        }
        return vo;
    }

    private LocalDate parseDate(String value, String field) {
        try {
            return LocalDate.parse(value, DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (DateTimeParseException e) {
            throw ApiException.bad(field + " 不是合法日期（yyyy-MM-dd）");
        }
    }

    private void validateDates(LocalDate start, LocalDate end) {
        if (!end.isAfter(start)) {
            throw ApiException.bad("合同结束日期必须晚于开始日期");
        }
        if (end.isBefore(LocalDate.now(Req.ZONE))) {
            throw ApiException.bad("合同结束日期不能早于今天");
        }
    }

    private long requirePositiveFen(Map<String, Object> body, String key, String message) {
        Long value = Req.fen(body, key, true);
        if (value == null || value <= 0) {
            throw ApiException.bad(message);
        }
        return value;
    }

    private long optionalFen(Map<String, Object> body, String key) {
        Long value = Req.fen(body, key, false);
        return value == null ? 0L : value;
    }

    private int payDay(Map<String, Object> body) {
        Integer value = Req.integer(body, "payDay", false);
        int payDay = value == null ? 5 : value;
        if (payDay < 1 || payDay > 28) {
            throw ApiException.bad("payDay 必须在 1-28 之间");
        }
        return payDay;
    }

    private static String uuid() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    private static String contractNo() {
        return "HT-" + LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE) + "-"
                + UUID.randomUUID().toString().replace("-", "").substring(0, 6).toUpperCase();
    }
}
