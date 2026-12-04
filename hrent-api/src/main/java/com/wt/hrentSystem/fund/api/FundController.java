package com.wt.hrentSystem.fund.api;

import com.wt.hrentSystem.api.v2.ApiResponse;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.fund.service.DepositService;
import com.wt.hrentSystem.fund.service.ESignService;
import com.wt.hrentSystem.fund.service.PaymentService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.util.Map;

/**
 * v2 资金接口：15 个端点，HTTP 恒 200 + code。
 * 所有金额由服务端计算；Mock 支付与真实回调走同一个 PaymentService.handleCallback。
 */
@RestController
@RequestMapping("/api/v2")
public class FundController {

    @Resource
    private PaymentService paymentService;

    @Resource
    private DepositService depositService;

    @Resource
    private ESignService eSignService;

    @Resource
    private V2Context v2Context;

    // ==================== 支付 ====================

    @PostMapping("/payment/orders")
    public ApiResponse<Map<String, Object>> createOrder(@RequestBody Map<String, Object> body,
                                                        HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(paymentService.createOrder(body, user));
    }

    /**Mock 收银台确认；内部生成签名回调，走真实回调同一条链路 */
    @PostMapping("/payment/mock/pay")
    public ApiResponse<Map<String, Object>> mockPay(@RequestBody Map<String, Object> body,
                                                    HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(paymentService.mockPay(body, user));
    }

    /**渠道异步回调：公开端点，但必须验签；本期只有 Mock 可用 */
    @PostMapping("/payment/callback/{channel}")
    public ApiResponse<Map<String, Object>> callback(@PathVariable("channel") String channel,
                                                     @RequestBody String payload,
                                                     @RequestHeader(value = "X-Pay-Signature", required = false)
                                                             String signature) {
        return ApiResponse.ok(paymentService.handleCallback(channel, payload, signature));
    }

    @GetMapping("/payment/orders/{id}")
    public ApiResponse<Map<String, Object>> getOrder(@PathVariable("id") String id,
                                                     HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(paymentService.getOrder(id, user));
    }

    @PostMapping("/payment/orders/{id}/refund")
    public ApiResponse<Map<String, Object>> refund(@PathVariable("id") String id,
                                                   @RequestBody Map<String, Object> body,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(paymentService.refund(id, body, user));
    }

    @GetMapping("/payment/orders")
    public ApiResponse<Map<String, Object>> listOrders(
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "channel", required = false) String channel,
            @RequestParam(value = "pageNo", required = false) Integer pageNo,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(paymentService.listOrders(status, channel, pageNo, pageSize, user));
    }

    // ==================== 押金 ====================

    @GetMapping("/deposit/ledgers/{leaseId}")
    public ApiResponse<Map<String, Object>> ledger(@PathVariable("leaseId") String leaseId,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(depositService.ledger(leaseId, user));
    }

    @PostMapping("/deposit/ledgers/{id}/deductions")
    public ApiResponse<Map<String, Object>> createDeduction(@PathVariable("id") String id,
                                                            @RequestBody Map<String, Object> body,
                                                            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(depositService.createDeduction(id, body, user));
    }

    @PostMapping("/deposit/deductions/{id}/confirm")
    public ApiResponse<Map<String, Object>> confirmDeduction(@PathVariable("id") String id,
                                                             @RequestBody Map<String, Object> body,
                                                             HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(depositService.confirmDeduction(id, body, user));
    }

    @PostMapping("/deposit/ledgers/{id}/settle")
    public ApiResponse<Map<String, Object>> settle(@PathVariable("id") String id,
                                                   @RequestBody(required = false) Map<String, Object> body,
                                                   HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(depositService.settle(id, body, user));
    }

    @PostMapping("/deposit/ledgers/{id}/mock-refund")
    public ApiResponse<Map<String, Object>> mockRefund(@PathVariable("id") String id,
                                                       @RequestBody(required = false) Map<String, Object> body,
                                                       HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(depositService.mockRefund(id, body, user));
    }

    // ==================== 电子签 ====================

    @PostMapping("/esign/tasks")
    public ApiResponse<Map<String, Object>> createEsign(@RequestBody Map<String, Object> body,
                                                        HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(eSignService.create(body, user));
    }

    @PostMapping("/esign/mock/sign")
    public ApiResponse<Map<String, Object>> mockSign(@RequestBody Map<String, Object> body,
                                                     HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(eSignService.mockSign(body, user));
    }

    @PostMapping("/esign/callback/{provider}")
    public ApiResponse<Map<String, Object>> esignCallback(@PathVariable("provider") String provider,
                                                          @RequestBody String payload,
                                                          @RequestHeader(value = "X-ESign-Signature", required = false)
                                                                  String signature) {
        return ApiResponse.ok(eSignService.callback(provider, payload, signature));
    }

    @GetMapping("/esign/tasks/{id}")
    public ApiResponse<Map<String, Object>> getEsign(@PathVariable("id") String id,
                                                     HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(eSignService.get(id, user));
    }
}
