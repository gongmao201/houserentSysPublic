package com.wt.hrentSystem.billing.api;

import com.wt.hrentSystem.api.v2.ApiResponse;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.billing.service.BillingRuleService;
import com.wt.hrentSystem.common.entity.User;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;

/**
 * 计费规则 v2（docs/46 P1-2）。
 * 房东可配置自己的默认规则与房源规则；管理员可维护平台默认规则。
 */
@RestController
@RequestMapping("/api/v2/billing-rule")
public class BillingRuleController {

    @Resource
    private BillingRuleService billingRuleService;

    @Resource
    private V2Context v2Context;

    /** 当前生效规则（按 HOUSE > LANDLORD > GLOBAL 解析） */
    @GetMapping("/current")
    public ApiResponse<Map<String, Object>> current(
            @RequestParam(value = "houseId", required = false) String houseId,
            @RequestParam(value = "landlordId", required = false) String landlordId,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(billingRuleService.current(houseId, landlordId, user));
    }

    /** 可管理的规则列表（管理员返回全量） */
    @GetMapping
    public ApiResponse<List<Map<String, Object>>> list(HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(billingRuleService.list(user));
    }

    /** 新增/更新规则：houseId 为空存房东级，传 houseId 存房源级 */
    @PostMapping("/save")
    public ApiResponse<Map<String, Object>> save(@RequestBody Map<String, Object> body,
                                                 HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(billingRuleService.save(body, user));
    }

    /** 停用规则：停用后自动回退上一级 */
    @PostMapping("/{id}/disable")
    public ApiResponse<Map<String, Object>> disable(@PathVariable("id") String id,
                                                    HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(billingRuleService.disable(id, user));
    }
}
