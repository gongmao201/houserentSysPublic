package com.wt.hrentSystem.chat.controller;

import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.ApiResponse;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.chat.service.ChatAdminService;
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
import java.util.Map;

/**
 * 管理端聊天风控接口。仅管理员（role=2）。
 * GET /api/v2/admin/chat/disputes            纠纷队列（命中消息 ±5 上下文）
 * GET /api/v2/admin/chat/{convId}/verify      哈希链校验（篡改 → TAMPERED + 记录 id 列表）
 * POST /api/v2/admin/chat/{convId}/moderate   警告/禁言/解禁/关闭
 */
@RestController
@RequestMapping("/api/v2/admin/chat")
public class ChatAdminController {

    @Resource
    private ChatAdminService chatAdminService;

    @Resource
    private V2Context v2Context;

    @GetMapping("/disputes")
    public ApiResponse<Map<String, Object>> disputes(
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        requireAdmin(request);
        return ApiResponse.ok(chatAdminService.disputes(page, pageSize));
    }

    @GetMapping("/{convId}/verify")
    public ApiResponse<Map<String, Object>> verify(@PathVariable("convId") String convId,
                                                   HttpServletRequest request) {
        requireAdmin(request);
        return ApiResponse.ok(chatAdminService.verify(convId));
    }

    @PostMapping("/{convId}/moderate")
    public ApiResponse<Map<String, Object>> moderate(@PathVariable("convId") String convId,
                                                     @RequestBody Map<String, Object> body,
                                                     HttpServletRequest request) {
        requireAdmin(request);
        String action = body == null ? null : stringify(body.get("action"));
        String targetRole = body == null ? null : stringify(body.get("targetRole"));
        String reason = body == null ? null : stringify(body.get("reason"));
        return ApiResponse.ok(chatAdminService.moderate(convId, action, targetRole, reason));
    }

    private void requireAdmin(HttpServletRequest request) {
        User user = v2Context.current(request);
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可操作");
        }
    }

    private String stringify(Object o) {
        return o == null ? null : String.valueOf(o);
    }
}
