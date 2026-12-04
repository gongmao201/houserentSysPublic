package com.wt.hrentSystem.billing.service;

import com.wt.hrentSystem.api.dao.V2Mapper;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.Rows;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.billing.dao.BillingRuleDao;
import com.wt.hrentSystem.common.entity.User;
import org.springframework.stereotype.Service;

import javax.annotation.Resource;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 计费规则（docs/46 P1-2）。
 *
 * 解析顺序固定为 HOUSE > LANDLORD > GLOBAL，最后回退「月付/5 日/按租约月租」。
 * 存量租约没有规则时行为与改造前完全一致：金额取 hrent_house_renting.money_fen，
 * 应缴日仍是账期 5 日；规则只在显式配置后改变账单。
 */
@Service
public class BillingRuleService {

    public static final String SCOPE_GLOBAL = "GLOBAL";
    public static final String SCOPE_LANDLORD = "LANDLORD";
    public static final String SCOPE_HOUSE = "HOUSE";

    @Resource
    private BillingRuleDao billingRuleDao;

    @Resource
    private V2Mapper v2Mapper;

    @Resource
    private V2Context v2Context;

    /** 已解析的计费口径，供建账时一次性取金额与应缴日 */
    public static class Terms {
        private final Long rentAmountFen;
        private final int payDay;
        private final String source;

        Terms(Long rentAmountFen, int payDay, String source) {
            this.rentAmountFen = rentAmountFen;
            this.payDay = payDay;
            this.source = source;
        }

        public long rentFen(long leaseRentFen) {
            return rentAmountFen == null ? leaseRentFen : rentAmountFen;
        }

        public String payableDate(YearMonth period) {
            int day = Math.min(payDay, period.lengthOfMonth());
            return period.atDay(day).toString();
        }

        public Long getRentAmountFen() {
            return rentAmountFen;
        }

        public int getPayDay() {
            return payDay;
        }

        public String getSource() {
            return source;
        }
    }

    /** 建账用：不做权限判断，调用方已校验租约归属 */
    public Terms terms(String houseId, String landlordId, long leaseRentFen) {
        Resolved resolved = resolve(houseId, landlordId);
        return new Terms(resolved.rule == null ? null : Rows.lng(resolved.rule.get("rentAmountFen")),
                resolved.payDay, resolved.source);
    }

    /** 规则查询/编辑用：含权限与来源说明 */
    public Map<String, Object> current(String houseId, String landlordId, User user) {
        assertLandlordRole(user);
        String ownerId = resolveLandlordId(houseId, landlordId, user);
        Resolved resolved = resolve(houseId, ownerId);
        Map<String, Object> vo = resolved.rule == null
                ? defaultRule(ownerId)
                : Rows.copy(resolved.rule);
        vo.put("source", resolved.source);
        vo.put("payDay", resolved.payDay);
        vo.put("cycle", "MONTHLY");
        if (resolved.rule == null) {
            vo.put("id", null);
            vo.put("scopeType", houseId == null ? SCOPE_LANDLORD : SCOPE_HOUSE);
            vo.put("scopeId", houseId == null ? ownerId : houseId);
            vo.put("rentAmountFen", null);
            vo.put("depositAmountFen", null);
            vo.put("lateFeeBp", 0);
        }
        return vo;
    }

    public List<Map<String, Object>> list(User user) {
        assertLandlordRole(user);
        List<Map<String, Object>> rows = billingRuleDao.findRules(user.getId(), v2Context.isAdmin(user));
        List<Map<String, Object>> result = new ArrayList<>();
        if (rows != null) {
            for (Map<String, Object> row : rows) {
                Map<String, Object> vo = Rows.copy(row);
                vo.put("payDay", Rows.intOr(row.get("payDay"), 5));
                vo.put("rentAmountFen", Rows.lng(row.get("rentAmountFen")));
                vo.put("depositAmountFen", Rows.lng(row.get("depositAmountFen")));
                result.add(vo);
            }
        }
        return result;
    }

    /**
     * 保存规则：有 houseId 存房源级，否则存房东级；同一 scope 已存在则更新（乐观锁）。
     * 平台级规则只允许管理员通过显式 scopeType=GLOBAL 修改。
     */
    public Map<String, Object> save(Map<String, Object> body, User user) {
        assertLandlordRole(user);
        Req.body(body);
        String houseId = Req.str(body, "houseId", false, 32);
        String scopeType = Req.oneOf(body, "scopeType", false, SCOPE_GLOBAL, SCOPE_LANDLORD, SCOPE_HOUSE);
        if (scopeType == null) {
            scopeType = houseId == null ? SCOPE_LANDLORD : SCOPE_HOUSE;
        }
        if (SCOPE_GLOBAL.equals(scopeType) && !v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可修改平台默认计费规则");
        }
        String scopeId;
        if (SCOPE_GLOBAL.equals(scopeType)) {
            scopeId = "*";
        } else if (SCOPE_HOUSE.equals(scopeType)) {
            if (houseId == null) {
                throw ApiException.bad("房源级规则必须传 houseId");
            }
            Map<String, Object> house = v2Mapper.getHouseForAudit(houseId);
            if (house == null) {
                throw ApiException.notFound("房源不存在");
            }
            if (!v2Context.isAdmin(user)
                    && !user.getId().equals(Rows.str(house.get("landlordId")))) {
                throw ApiException.forbidden("无权为该房源配置计费规则");
            }
            scopeId = houseId;
        } else {
            String landlordId = Req.str(body, "landlordId", false, 32);
            if (landlordId == null || landlordId.isEmpty()) {
                landlordId = user.getId();
            }
            if (!v2Context.isAdmin(user) && !user.getId().equals(landlordId)) {
                throw ApiException.forbidden("无权为其他房东配置计费规则");
            }
            scopeId = landlordId;
        }

        int payDay = Req.integer(body, "payDay", true);
        if (payDay < 1 || payDay > 28) {
            throw ApiException.bad("payDay 必须在 1-28 之间");
        }
        Long rentFen = Req.fen(body, "rentAmountFen", false);
        if (rentFen != null && rentFen <= 0) {
            throw ApiException.bad("固定月租必须大于 0（不填表示跟随租约）");
        }
        Long depositFen = Req.fen(body, "depositAmountFen", false);
        int lateFeeBp = 0;
        Integer bp = Req.integer(body, "lateFeeBp", false);
        if (bp != null) {
            if (bp < 0 || bp > 10000) {
                throw ApiException.bad("lateFeeBp 必须在 0-10000 之间");
            }
            lateFeeBp = bp;
        }
        int status = 1;
        // enabled 是可选字段：缺省表示启用；不能直接用 Req.bool（缺省返回 false）
        if (body.get("enabled") != null && Boolean.FALSE.equals(Req.bool(body, "enabled"))) {
            status = 0;
        }
        String remark = Req.str(body, "remark", false, 255);

        Map<String, Object> existed = billingRuleDao.findAnyRule(scopeType, scopeId);
        String id;
        if (existed == null) {
            id = UUID.randomUUID().toString().replace("-", "");
            billingRuleDao.insertRule(id, scopeType, scopeId, "MONTHLY", payDay,
                    rentFen, depositFen, lateFeeBp, status, remark, user.getId());
        } else {
            id = Rows.str(existed.get("id"));
            int affected = billingRuleDao.updateRule(id, payDay, rentFen, depositFen,
                    lateFeeBp, status, remark, Rows.intOr(existed.get("version"), 0));
            if (affected == 0) {
                throw ApiException.conflict("计费规则已被其他操作更新，请刷新后重试");
            }
        }
        Map<String, Object> saved = billingRuleDao.findById(id);
        Map<String, Object> vo = saved == null ? new LinkedHashMap<>() : Rows.copy(saved);
        vo.put("source", scopeType);
        return vo;
    }

    /** 停用规则：停用后自动回退到上一级/平台默认，不删除历史配置 */
    public Map<String, Object> disable(String id, User user) {
        assertLandlordRole(user);
        Map<String, Object> row = billingRuleDao.findById(id);
        if (row == null) {
            throw ApiException.notFound("计费规则不存在");
        }
        String scopeType = Rows.str(row.get("scopeType"));
        if (SCOPE_GLOBAL.equals(scopeType) && !v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可停用平台默认规则");
        }
        if (SCOPE_LANDLORD.equals(scopeType) && !v2Context.isAdmin(user)
                && !user.getId().equals(Rows.str(row.get("scopeId")))) {
            throw ApiException.forbidden("无权停用其他房东的计费规则");
        }
        if (SCOPE_HOUSE.equals(scopeType) && !v2Context.isAdmin(user)) {
            Map<String, Object> house = v2Mapper.getHouseForAudit(Rows.str(row.get("scopeId")));
            if (house == null || !user.getId().equals(Rows.str(house.get("landlordId")))) {
                throw ApiException.forbidden("无权停用该房源的计费规则");
            }
        }
        int affected = billingRuleDao.disableRule(id, Rows.intOr(row.get("version"), 0));
        if (affected == 0) {
            throw ApiException.conflict("计费规则已被其他操作更新，请刷新后重试");
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", id);
        result.put("status", 0);
        return result;
    }

    private Resolved resolve(String houseId, String landlordId) {
        Map<String, Object> rule = null;
        String source = SCOPE_GLOBAL;
        if (houseId != null && !houseId.isEmpty()) {
            rule = billingRuleDao.findRule(SCOPE_HOUSE, houseId);
            if (rule != null) {
                source = SCOPE_HOUSE;
            }
        }
        if (rule == null && landlordId != null && !landlordId.isEmpty()) {
            rule = billingRuleDao.findRule(SCOPE_LANDLORD, landlordId);
            if (rule != null) {
                source = SCOPE_LANDLORD;
            }
        }
        if (rule == null) {
            rule = billingRuleDao.findRule(SCOPE_GLOBAL, "*");
            source = SCOPE_GLOBAL;
        }
        int payDay = rule == null ? 5 : Rows.intOr(rule.get("payDay"), 5);
        if (payDay < 1 || payDay > 28) {
            payDay = 5;
        }
        return new Resolved(rule, payDay, source);
    }

    /** 计费规则只对房东/管理员开放；租客看到的是账单结果，不是规则配置 */
    private void assertLandlordRole(User user) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        if (user.getRole() == null || user.getRole() != 1) {
            throw ApiException.forbidden("仅房东或管理员可操作计费规则");
        }
    }

    private String resolveLandlordId(String houseId, String landlordId, User user) {        if (v2Context.isAdmin(user)) {
            if (landlordId != null && !landlordId.isEmpty()) {
                return landlordId;
            }
            if (houseId != null && !houseId.isEmpty()) {
                Map<String, Object> house = v2Mapper.getHouseForAudit(houseId);
                if (house == null) {
                    throw ApiException.notFound("房源不存在");
                }
                return Rows.str(house.get("landlordId"));
            }
            return null;
        }
        if (houseId != null && !houseId.isEmpty()) {
            Map<String, Object> house = v2Mapper.getHouseForAudit(houseId);
            if (house == null) {
                throw ApiException.notFound("房源不存在");
            }
            if (!user.getId().equals(Rows.str(house.get("landlordId")))) {
                throw ApiException.forbidden("无权查看该房源的计费规则");
            }
            return user.getId();
        }
        return user.getId();
    }

    private Map<String, Object> defaultRule(String ownerId) {
        Map<String, Object> vo = new LinkedHashMap<>();
        vo.put("scopeType", SCOPE_LANDLORD);
        vo.put("scopeId", ownerId);
        vo.put("cycle", "MONTHLY");
        vo.put("status", 1);
        vo.put("remark", "默认：月付/5日/固定租金");
        return vo;
    }

    private static class Resolved {
        private final Map<String, Object> rule;
        private final int payDay;
        private final String source;

        private Resolved(Map<String, Object> rule, int payDay, String source) {
            this.rule = rule;
            this.payDay = payDay;
            this.source = source;
        }
    }
}
