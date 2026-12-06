package com.wt.hrentSystem.api.v2;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.wt.hrentSystem.ai.llm.AiDataMasker;
import com.wt.hrentSystem.ai.llm.AiGateway;
import com.wt.hrentSystem.ai.llm.AiProperties;
import com.wt.hrentSystem.ai.llm.AiRequest;
import com.wt.hrentSystem.ai.llm.AiTask;
import com.wt.hrentSystem.ai.llm.LlmResult;
import com.wt.hrentSystem.common.entity.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import javax.annotation.Resource;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 五场景（选房沿用 AiService，本类覆盖文案/催缴/分诊/看板）：
 * - 所有方法只读业务数据，只返回建议，不写房源、账单、工单、合同；
 * - 模型失败/预算超限/JSON 不合法一律规则模板降级，HTTP 仍 200；
 * - 返回体统一带 source、degraded、notice，前端必须展示“需人工确认”。
 */
@Service
public class AiScenarioService {

    private static final Logger log = LoggerFactory.getLogger(AiScenarioService.class);

    private static final String NOTICE = "AI 生成内容仅作建议，需人工确认后使用";

    private static final String LISTING_SYSTEM =
            "你是房屋租赁文案助手。只输出一个 json 对象，不要解释、不要 Markdown。"
                    + "字段：title（不超过 30 字）、description（不超过 120 字）、"
                    + "sellingPoints（数组，3 条，每条不超过 20 字）。"
                    + "只能使用输入中存在的地址、户型、面积、租金、标签，不得编造学区、地铁距离、装修年份。"
                    + "示例：{\"title\":\"高新区两居 近地铁\",\"description\":\"高新区整租两居，2800 元/月，采光好。\","
                    + "\"sellingPoints\":[\"近地铁\",\"采光好\",\"可养宠\"]}";

    private static final String COLLECTION_SYSTEM =
            "你是房屋租赁管家。根据账单信息生成 3 条中文催缴话术，语气分别为温和、正式、最后提醒。"
                    + "只输出一个 json 对象，不要解释、不要 Markdown。字段：scripts（数组，元素为 {tone,text}）。"
                    + "每条不超过 80 字；不得威胁、不得伪造法律后果、不得承诺减免；只提醒金额、账期、截止日。"
                    + "示例：{\"scripts\":[{\"tone\":\"温和\",\"text\":\"您好，本期租金将于 12 月 5 日到期，方便时请处理。\"}]}";

    private static final String TRIAGE_SYSTEM =
            "你是房屋报修分诊助手。只输出一个 json 对象，不要解释、不要 Markdown。"
                    + "字段：category（WATER/ELECTRIC/DOOR_WINDOW/APPLIANCE/OTHER）、"
                    + "urgency（LOW/MEDIUM/HIGH/EMERGENCY）、"
                    + "vendor（PLUMBER/ELECTRICIAN/CARPENTER/APPLIANCE_TECH/GENERAL）、"
                    + "safetyTips（数组，2~3 条，每条不超过 30 字）。"
                    + "涉及燃气泄漏、漏电、漏水淹水时 urgency 必须为 EMERGENCY，并先给断电/关阀/开窗等安全提示；"
                    + "不要远程诊断具体故障原因，不要报价。";

    private static final String DASHBOARD_SYSTEM =
            "你是租赁经营分析助手。只输出一个 json 对象，不要解释、不要 Markdown。"
                    + "字段：insights（数组，3 条）、actions（数组，3 条），每条不超过 60 字。"
                    + "只能引用输入中的聚合数字，不得编造趋势、同比、环比；不得给投资建议或法律意见。"
                    + "示例：{\"insights\":[\"在租 16 套，空置率 20%\"],\"actions\":[\"优先跟进 3 张逾期账单\"]}";

    @Resource
    private AiGateway aiGateway;

    @Resource
    private AiDataDao aiDataDao;

    @Resource
    private AiDataMasker masker;

    @Resource
    private V2Context v2Context;

    @Resource
    private ObjectMapper objectMapper;

    @Resource
    private com.wt.hrentSystem.ai.llm.AiCallLogDao aiCallLogDao;

    @Resource
    private AiProperties aiProperties;

    /** [CMP-03] 本地敏感词护栏；未装配时跳过（单测） */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.wt.hrentSystem.ai.llm.AiGuardrail guardrail;

    /**
     * [CMP-01/03] 返回前统一过护栏 + 打 AI 标识。
     * 命中敏感词：文本替换模板 + degraded=true；无论是否命中都带 aiGenerated=true（C 线角标契约）。
     */
    private Map<String, Object> guardOut(Map<String, Object> out, String scene, String... textKeys) {
        if (out == null) {
            return null;
        }
        boolean hit = false;
        if (guardrail != null) {
            if (textKeys != null && textKeys.length > 0) {
                hit = guardrail.sanitizeMap(out, scene, textKeys);
            }
            // scripts[].text 嵌套结构单独扫
            Object scripts = out.get("scripts");
            if (scripts instanceof java.util.List) {
                for (Object item : (java.util.List<?>) scripts) {
                    if (item instanceof Map) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> m = (Map<String, Object>) item;
                        if (guardrail.sanitizeMap(m, scene + ":script", "text")) {
                            hit = true;
                        }
                    }
                }
            }
        }
        out.put("aiGenerated", true);
        if (hit) {
            out.put("degraded", true);
        }
        return out;
    }

    // ==================== 1. 房源文案 ====================

    public Map<String, Object> listingCopy(Map<String, Object> body, User user) {
        Req.body(body);
        String houseId = Req.str(body, "houseId", true, 64);
        String tone = Req.oneOf(body, "tone", false, "专业", "亲和", "高端");
        List<String> highlights = Req.strList(body, "highlights", 5);
        Integer maxChars = Req.integer(body, "maxChars", false);
        int limit = maxChars == null ? 120 : Math.max(60, Math.min(maxChars, 200));

        Map<String, Object> house = aiDataDao.house(houseId);
        if (house == null) {
            throw ApiException.notFound("房源不存在或已下架");
        }
        v2Context.assertOwner(user, Rows.str(house.get("landlordId")));

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("houseId", houseId);
        input.put("city", Rows.str(house.get("city")));
        input.put("county", Rows.str(house.get("county")));
        input.put("address", masker.maskAddress(Rows.str(house.get("address"))));
        input.put("houseType", Rows.str(house.get("houseType")));
        input.put("area", Rows.intOr(house.get("area"), 0));
        input.put("floor", Rows.intOr(house.get("floor"), 0));
        input.put("priceYuan", yuan(Rows.longOr(house.get("priceFen"), 0L)));
        input.put("description", masker.shortText(Rows.str(house.get("description")), 300));
        input.put("tags", Rows.str(house.get("tagNames")));
        input.put("tone", tone == null ? "专业" : tone);
        input.put("highlights", highlights);
        input.put("maxChars", limit);

        LlmResult result = aiGateway.chat(AiRequest.of(AiTask.LISTING_COPY,
                LISTING_SYSTEM, json(input), user.getId(), TraceIds.get()));
        if (result.isSuccess()) {
            try {
                JsonNode node = parseObject(result.getContent());
                String title = text(node, "title", 30);
                String description = text(node, "description", limit);
                List<String> points = texts(node, "sellingPoints", 3, 20);
                if (title != null && description != null && !points.isEmpty()) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("houseId", houseId);
                    out.put("title", title);
                    out.put("description", description);
                    out.put("sellingPoints", points);
                    out.put("source", result.getProvider());
                    out.put("degraded", false);
                    out.put("notice", NOTICE);
                    return guardOut(out, "listingCopy", "title", "description", "sellingPoints");
                }
            } catch (Exception e) {
                log.warn("AI 房源文案 JSON 不合法，降级规则 houseId={} reason={}", houseId, e.getMessage());
            }
        }
        return listingFallback(house, houseId, limit, highlights);
    }

    private Map<String, Object> listingFallback(Map<String, Object> house, String houseId,
                                                int limit, List<String> highlights) {
        long priceFen = Rows.longOr(house.get("priceFen"), 0L);
        String address = masker.maskAddress(Rows.str(house.get("address")));
        String houseType = Rows.str(house.get("houseType"));
        int area = Rows.intOr(house.get("area"), 0);
        String title = trim(address + " " + safe(houseType) + " " + (area > 0 ? area + "㎡" : ""), 30);
        String desc = trim(address + "，" + safe(houseType) + "，"
                + (area > 0 ? area + "㎡，" : "") + yuan(priceFen) + " 元/月。", limit);
        List<String> points = new ArrayList<>();
        if (highlights != null) {
            points.addAll(highlights);
        }
        String tags = Rows.str(house.get("tagNames"));
        if (tags != null) {
            for (String tag : tags.split(",")) {
                if (points.size() >= 3) {
                    break;
                }
                if (tag.trim().length() > 0 && !points.contains(tag.trim())) {
                    points.add(tag.trim());
                }
            }
        }
        while (points.size() < 3) {
            points.add(points.size() == 0 ? "价格透明" : (points.size() == 1 ? "可预约看房" : "合同规范"));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("houseId", houseId);
        out.put("title", title);
        out.put("description", desc);
        out.put("sellingPoints", points.subList(0, 3));
        out.put("source", "rule");
        out.put("degraded", true);
        out.put("notice", NOTICE);
        return guardOut(out, "listingFallback", "title", "description", "sellingPoints");
    }

    // ==================== 2. 催缴话术 ====================

    public Map<String, Object> collectionScript(Map<String, Object> body, User user) {
        Req.body(body);
        String billId = Req.str(body, "billId", true, 64);
        String tone = Req.oneOf(body, "tone", false, "温和", "正式", "最后提醒");

        Map<String, Object> bill = aiDataDao.bill(billId);
        if (bill == null) {
            throw ApiException.notFound("账单不存在");
        }
        v2Context.assertOwner(user, Rows.str(bill.get("landlordId")));

        long amountFen = Rows.longOr(bill.get("amountFen"), 0L);
        long paidFen = Rows.longOr(bill.get("paidFen"), 0L);
        long remaining = Math.max(amountFen - paidFen, 0L);
        String due = Rows.str(bill.get("payableDate"));
        long overdueDays = overdueDays(due);
        String status = Rows.str(bill.get("billStatus"));
        if ("PAID".equals(status) || remaining <= 0) {
            throw ApiException.unprocessable("该账单已结清，无需催缴");
        }

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("billId", billId);
        input.put("period", Rows.str(bill.get("period")));
        input.put("amountYuan", yuan(amountFen));
        input.put("paidYuan", yuan(paidFen));
        input.put("remainingYuan", yuan(remaining));
        input.put("dueDate", due);
        input.put("overdueDays", overdueDays);
        input.put("status", status);
        input.put("tenantName", masker.maskName(Rows.str(bill.get("tenantName"))));
        input.put("houseTitle", masker.maskAddress(Rows.str(bill.get("houseTitle"))));
        input.put("tone", tone == null ? "" : tone);

        LlmResult result = aiGateway.chat(AiRequest.of(AiTask.COLLECTION_SCRIPT,
                COLLECTION_SYSTEM, json(input), user.getId(), TraceIds.get()));
        if (result.isSuccess()) {
            try {
                JsonNode node = parseObject(result.getContent());
                List<Map<String, Object>> scripts = scriptList(node.path("scripts"));
                if (!scripts.isEmpty()) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("billId", billId);
                    out.put("scripts", scripts);
                    out.put("source", result.getProvider());
                    out.put("degraded", false);
                    out.put("notice", NOTICE);
                    return guardOut(out, "collectionScript");
                }
            } catch (Exception e) {
                log.warn("AI 催缴话术 JSON 不合法，降级规则 billId={} reason={}", billId, e.getMessage());
            }
        }
        return collectionFallback(billId, remaining, due, overdueDays);
    }

    private Map<String, Object> collectionFallback(String billId, long remaining,
                                                   String due, long overdueDays) {
        String amount = yuan(remaining);
        String when = due == null ? "本期" : due;
        String tail = overdueDays > 0 ? "已逾期 " + overdueDays + " 天" : "即将到期";
        List<Map<String, Object>> scripts = new ArrayList<>();
        scripts.add(script("温和", "您好，" + when + " 到期，本期租金 " + amount
                + " 元，" + tail + "，方便时请处理，谢谢。"));
        scripts.add(script("正式", "提醒：本期租金 " + amount + " 元应于 " + when
                + " 前缴纳，" + tail + "。请及时完成支付，避免影响后续服务。"));
        scripts.add(script("最后提醒", "最后提醒：本期租金 " + amount + " 元" + tail
                + "。请于今日内处理；如已支付请忽略，并联系管家核对。"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("billId", billId);
        out.put("scripts", scripts);
        out.put("source", "rule");
        out.put("degraded", true);
        out.put("notice", NOTICE);
        return guardOut(out, "collectionFallback");
    }

    // ==================== 3. 报修分诊 ====================

    public Map<String, Object> repairTriage(Map<String, Object> body, User user) {
        Req.body(body);
        String repairId = Req.str(body, "repairId", false, 64);
        String description = Req.str(body, "description", false, 500);
        if (repairId == null && description == null) {
            throw ApiException.bad("repairId 与 description 至少提供一个");
        }

        Map<String, Object> repair = null;
        if (repairId != null) {
            repair = aiDataDao.repair(repairId);
            if (repair == null) {
                throw ApiException.notFound("报修单不存在");
            }
            assertRepairAccess(user, repair);
            if (description == null) {
                description = Rows.str(repair.get("description"));
            }
        }
        if (description == null || description.trim().isEmpty()) {
            throw ApiException.bad("description 不能为空");
        }

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("repairId", repairId);
        input.put("description", masker.shortText(description, 500));
        input.put("tenantName", repair == null ? "租客" : masker.maskName(Rows.str(repair.get("tenantName"))));
        input.put("houseTitle", repair == null ? "" : masker.maskAddress(Rows.str(repair.get("houseTitle"))));
        input.put("currentStatus", repair == null ? null : Rows.str(repair.get("status")));

        LlmResult result = aiGateway.chat(AiRequest.of(AiTask.REPAIR_TRIAGE,
                TRIAGE_SYSTEM, json(input), user.getId(), TraceIds.get()));
        if (result.isSuccess()) {
            try {
                JsonNode node = parseObject(result.getContent());
                String category = oneOf(node, "category",
                        Arrays.asList("WATER", "ELECTRIC", "DOOR_WINDOW", "APPLIANCE", "OTHER"), "OTHER");
                String urgency = oneOf(node, "urgency",
                        Arrays.asList("LOW", "MEDIUM", "HIGH", "EMERGENCY"), "MEDIUM");
                String vendor = oneOf(node, "vendor",
                        Arrays.asList("PLUMBER", "ELECTRICIAN", "CARPENTER", "APPLIANCE_TECH", "GENERAL"), "GENERAL");
                List<String> tips = texts(node, "safetyTips", 3, 30);
                if (tips.isEmpty()) {
                    tips = Arrays.asList("先远离危险源", "无法判断时联系物业");
                }
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("repairId", repairId);
                out.put("category", category);
                out.put("urgency", urgency);
                out.put("vendor", vendor);
                out.put("safetyTips", tips);
                out.put("source", result.getProvider());
                out.put("degraded", false);
                out.put("notice", NOTICE);
                return guardOut(out, "repairTriage", "safetyTips");
            } catch (Exception e) {
                log.warn("AI 报修分诊 JSON 不合法，降级规则 reason={}", e.getMessage());
            }
        }
        return triageFallback(repairId, description);
    }

    private void assertRepairAccess(User user, Map<String, Object> repair) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        String tenantId = Rows.str(repair.get("tenantId"));
        String landlordId = Rows.str(repair.get("landlordId"));
        if (!user.getId().equals(tenantId) && !user.getId().equals(landlordId)) {
            throw ApiException.forbidden("无权查看该报修单");
        }
    }

    private Map<String, Object> triageFallback(String repairId, String description) {
        String text = description == null ? "" : description;
        String category = "OTHER";
        String urgency = "MEDIUM";
        String vendor = "GENERAL";
        List<String> tips = new ArrayList<>();
        if (text.contains("燃气") || text.contains("煤气") || text.contains("漏气")) {
            category = "OTHER";
            urgency = "EMERGENCY";
            vendor = "GENERAL";
            tips.add("立即关闭燃气阀门");
            tips.add("开窗通风，不要开关电器");
            tips.add("到室外拨打燃气抢修电话");
        } else if (text.contains("漏电") || text.contains("触电") || text.contains("跳闸")
                || text.contains("插座") || text.contains("电线")) {
            category = "ELECTRIC";
            urgency = "HIGH";
            vendor = "ELECTRICIAN";
            tips.add("先断开对应回路总闸");
            tips.add("不要湿手触碰插座");
        } else if (text.contains("漏水") || text.contains("水管") || text.contains("堵")
                || text.contains("下水") || text.contains("马桶")) {
            category = "WATER";
            urgency = "HIGH";
            vendor = "PLUMBER";
            tips.add("先关闭进水阀门");
            tips.add("移开怕水物品并断电");
        } else if (text.contains("门") || text.contains("窗") || text.contains("锁")) {
            category = "DOOR_WINDOW";
            urgency = "MEDIUM";
            vendor = "CARPENTER";
            tips.add("先确认是否影响人身安全");
            tips.add("保留现场照片");
        } else if (text.contains("空调") || text.contains("冰箱") || text.contains("洗衣机")
                || text.contains("热水器") || text.contains("电器")) {
            category = "APPLIANCE";
            urgency = "MEDIUM";
            vendor = "APPLIANCE_TECH";
            tips.add("先断电再检查");
            tips.add("保留购买/保修凭证");
        } else {
            tips.add("先拍照留证");
            tips.add("避免自行拆装");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("repairId", repairId);
        out.put("category", category);
        out.put("urgency", urgency);
        out.put("vendor", vendor);
        out.put("safetyTips", tips);
        out.put("source", "rule");
        out.put("degraded", true);
        out.put("notice", NOTICE);
        return guardOut(out, "triageFallback", "safetyTips");
    }

    // ==================== 4. 经营看板 ====================

    public Map<String, Object> dashboardInsight(Map<String, Object> body, User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可查看经营解读");
        }
        if (body == null) {
            body = new LinkedHashMap<>();
        }
        String start = Req.str(body, "startDate", false, 10);
        String end = Req.str(body, "endDate", false, 10);
        LocalDate today = LocalDate.now(Req.ZONE);
        LocalDate startDate = start == null ? today.minusDays(29) : parseDate(start);
        LocalDate endDate = end == null ? today : parseDate(end);
        if (startDate.isAfter(endDate)) {
            throw ApiException.bad("startDate 不能晚于 endDate");
        }
        if (ChronoUnit.DAYS.between(startDate, endDate) > 366) {
            throw ApiException.bad("日期范围不能超过 366 天");
        }

        Map<String, Object> kpi = aiDataDao.dashboard(startDate.toString(), endDate.toString());
        LlmResult result = aiGateway.chat(AiRequest.of(AiTask.DASHBOARD_INSIGHT,
                DASHBOARD_SYSTEM, json(kpi), user.getId(), TraceIds.get()));
        if (result.isSuccess()) {
            try {
                JsonNode node = parseObject(result.getContent());
                List<String> insights = texts(node, "insights", 3, 60);
                List<String> actions = texts(node, "actions", 3, 60);
                if (!insights.isEmpty() && !actions.isEmpty()) {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("range", range(startDate, endDate));
                    out.put("kpi", kpi);
                    out.put("insights", insights);
                    out.put("actions", actions);
                    out.put("source", result.getProvider());
                    out.put("degraded", false);
                    out.put("notice", NOTICE);
                    return out;
                }
            } catch (Exception e) {
                log.warn("AI 经营解读 JSON 不合法，降级规则 reason={}", e.getMessage());
            }
        }
        return dashboardFallback(kpi, startDate, endDate);
    }

    private Map<String, Object> dashboardFallback(Map<String, Object> kpi,
                                                  LocalDate startDate, LocalDate endDate) {
        long total = Rows.longOr(kpi.get("totalHouses"), 0L);
        long active = Rows.longOr(kpi.get("activeLeases"), 0L);
        long expiring = Rows.longOr(kpi.get("expiringLeases"), 0L);
        long overdue = Rows.longOr(kpi.get("overdueCount"), 0L);
        long repair = Rows.longOr(kpi.get("repairOpen"), 0L);
        BigDecimal occupancy = decimal(kpi.get("occupancyRate"));
        BigDecimal collection = decimal(kpi.get("collectionRate"));
        long receivable = Rows.longOr(kpi.get("receivableFen"), 0L);
        long received = Rows.longOr(kpi.get("receivedFen"), 0L);

        List<String> insights = new ArrayList<>();
        insights.add("在租 " + active + " 套 / 房源 " + total + " 套，空置率 "
                + percent(BigDecimal.ONE.subtract(occupancy)) + "。");
        insights.add("本周期应收 " + yuan(receivable) + " 元，已收 " + yuan(received)
                + " 元，回款率 " + percent(collection) + "。");
        insights.add("逾期 " + overdue + " 张，待处理报修 " + repair + " 单，30 天内到期 "
                + expiring + " 套。");

        List<String> actions = new ArrayList<>();
        if (overdue > 0) {
            actions.add("先处理逾期金额最高的 10 张账单，逐单留痕。");
        } else {
            actions.add("保持日清日结，继续按账期生成账单。");
        }
        if (expiring > 0) {
            actions.add("对 30 天内到期租约发起续租沟通，确认退租意向。");
        } else {
            actions.add("检查下月到期租约，提前 30 天进入续租流程。");
        }
        if (repair > 0) {
            actions.add("按紧急度排序待处理报修，先处理水电安全隐患。");
        } else {
            actions.add("复盘本周期报修类型，补充高频维修供应商。");
        }
        while (actions.size() < 3) {
            actions.add("复核空置房源定价与图片，安排下一次带看。");
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("range", range(startDate, endDate));
        out.put("kpi", kpi);
        out.put("insights", insights.subList(0, 3));
        out.put("actions", actions.subList(0, 3));
        out.put("source", "rule");
        out.put("degraded", true);
        out.put("notice", NOTICE);
        return out;
    }

    // ==================== 5. 用量账本 ====================

    public Map<String, Object> usage(User user, String date) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可查看 AI 用量");
        }
        LocalDate day = date == null || date.trim().isEmpty() ? LocalDate.now(Req.ZONE) : parseDate(date);
        Map<String, Object> out = aiCallLogDao.summary(day.toString());
        out.put("dailyBudgetTokens", aiProperties.getBudget().getDailyTokens());
        out.put("userDailyBudgetTokens", aiProperties.getBudget().getUserDailyTokens());
        return out;
    }

    // ==================== 工具 ====================

    private Map<String, Object> range(LocalDate start, LocalDate end) {
        Map<String, Object> range = new LinkedHashMap<>();
        range.put("startDate", start.toString());
        range.put("endDate", end.toString());
        return range;
    }

    private LocalDate parseDate(String value) {
        try {
            return LocalDate.parse(value);
        } catch (Exception e) {
            throw ApiException.bad("日期必须是 yyyy-MM-dd");
        }
    }

    private long overdueDays(String dueDate) {
        if (dueDate == null || dueDate.trim().isEmpty()) {
            return 0L;
        }
        try {
            LocalDate due = LocalDate.parse(dueDate);
            long days = ChronoUnit.DAYS.between(due, LocalDate.now(Req.ZONE));
            return Math.max(days, 0L);
        } catch (Exception e) {
            return 0L;
        }
    }

    private String json(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new IllegalArgumentException("AI 输入序列化失败", e);
        }
    }

    private JsonNode parseObject(String raw) throws Exception {
        String text = raw == null ? "" : raw.trim();
        if (text.startsWith("```")) {
            int firstLine = text.indexOf('\n');
            text = firstLine > 0 ? text.substring(firstLine + 1) : text;
            if (text.endsWith("```")) {
                text = text.substring(0, text.length() - 3);
            }
            text = text.trim();
        }
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) {
            throw new IllegalArgumentException("模型输出不含 JSON 对象");
        }
        return objectMapper.readTree(text.substring(start, end + 1));
    }

    private String text(JsonNode node, String field, int max) {
        JsonNode value = node.path(field);
        if (value.isMissingNode() || value.isNull()) {
            return null;
        }
        String s = value.asText("").trim();
        if (s.isEmpty()) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private List<String> texts(JsonNode node, String field, int maxItems, int maxLen) {
        List<String> out = new ArrayList<>();
        JsonNode array = node.path(field);
        if (!array.isArray()) {
            return out;
        }
        for (JsonNode item : array) {
            String s = item.asText("").trim();
            if (!s.isEmpty()) {
                out.add(s.length() <= maxLen ? s : s.substring(0, maxLen));
            }
            if (out.size() >= maxItems) {
                break;
            }
        }
        return out;
    }

    private String oneOf(JsonNode node, String field, List<String> allowed, String fallback) {
        String value = text(node, field, 32);
        if (value == null) {
            return fallback;
        }
        String upper = value.toUpperCase();
        return allowed.contains(upper) ? upper : fallback;
    }

    private List<Map<String, Object>> scriptList(JsonNode array) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!array.isArray()) {
            return out;
        }
        for (JsonNode item : array) {
            String tone = text(item, "tone", 16);
            String text = text(item, "text", 80);
            if (tone != null && text != null) {
                out.add(script(tone, text));
            }
            if (out.size() >= 3) {
                break;
            }
        }
        return out;
    }

    private Map<String, Object> script(String tone, String text) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("tone", tone);
        m.put("text", text);
        return m;
    }

    private String yuan(long fen) {
        return BigDecimal.valueOf(fen).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP).toPlainString();
    }

    private BigDecimal decimal(Object value) {
        if (value instanceof BigDecimal) {
            return (BigDecimal) value;
        }
        if (value instanceof Number) {
            return BigDecimal.valueOf(((Number) value).doubleValue());
        }
        try {
            return new BigDecimal(String.valueOf(value));
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }

    private String percent(BigDecimal rate) {
        BigDecimal value = rate == null ? BigDecimal.ZERO : rate;
        return value.multiply(BigDecimal.valueOf(100)).setScale(1, RoundingMode.HALF_UP).toPlainString() + "%";
    }

    private String safe(String value) {
        return value == null ? "" : value;
    }

    private String trim(String value, int max) {
        if (value == null) {
            return "";
        }
        String s = value.trim();
        return s.length() <= max ? s : s.substring(0, max);
    }
}
