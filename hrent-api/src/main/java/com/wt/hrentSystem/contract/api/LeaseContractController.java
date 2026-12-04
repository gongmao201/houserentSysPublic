package com.wt.hrentSystem.contract.api;

import com.wt.hrentSystem.api.v2.ApiResponse;
import com.wt.hrentSystem.api.v2.PageResult;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.contract.service.LeaseContractService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.util.Map;

/**
 * 合同 v2（docs/46 P1-3）：签约前 4 态 + 续租。
 * 与 /api/v2/lease 的分工：本接口管「签约前」，lease 管「签约后履约」。
 */
@RestController
@RequestMapping("/api/v2/contract")
public class LeaseContractController {

    @Resource
    private LeaseContractService contractService;

    @Resource
    private V2Context v2Context;

    @GetMapping("/mine")
    public ApiResponse<PageResult<Map<String, Object>>> mine(
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "pageNo", required = false) Integer pageNo,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.mine(user, status, Req.pageNo(pageNo), Req.pageSize(pageSize)));
    }

    @GetMapping("/{id}")
    public ApiResponse<Map<String, Object>> get(@PathVariable("id") String id,
                                                HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.get(id, user));
    }

    @PostMapping
    public ApiResponse<Map<String, Object>> create(@RequestBody Map<String, Object> body,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.create(body, user));
    }

    @PostMapping("/{id}/update")
    public ApiResponse<Map<String, Object>> update(@PathVariable("id") String id,
                                                   @RequestBody Map<String, Object> body,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.update(id, body, user));
    }

    @PostMapping("/{id}/submit")
    public ApiResponse<Map<String, Object>> submit(@PathVariable("id") String id,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.submit(id, user));
    }

    @PostMapping("/{id}/tenant-confirm")
    public ApiResponse<Map<String, Object>> tenantConfirm(@PathVariable("id") String id,
                                                          HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.tenantConfirm(id, user));
    }

    @PostMapping("/{id}/landlord-confirm")
    public ApiResponse<Map<String, Object>> landlordConfirm(@PathVariable("id") String id,
                                                            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.landlordConfirm(id, user));
    }

    /** 模拟签署；真实电子签 Provider 只保留接口，不在此处伪造法律效力 */
    @PostMapping("/{id}/sign")
    public ApiResponse<Map<String, Object>> sign(@PathVariable("id") String id,
                                                 @RequestBody(required = false) Map<String, Object> body,
                                                 HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.sign(id, body, user));
    }

    @PostMapping("/{id}/cancel")
    public ApiResponse<Map<String, Object>> cancel(@PathVariable("id") String id,
                                                   @RequestBody Map<String, Object> body,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.cancel(id, body, user));
    }

    /** 续租：基于已签合同新建草稿，不覆盖旧合同 */
    @PostMapping("/{id}/renew")
    public ApiResponse<Map<String, Object>> renew(@PathVariable("id") String id,
                                                  HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(contractService.renew(id, user));
    }
}
