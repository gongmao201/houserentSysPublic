package com.wt.hrentSystem.chat.controller;

import com.wt.hrentSystem.api.v2.ApiResponse;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.chat.service.ChatService;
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
 * 聊天会话与消息接口（用户侧）。全部走 /api/v2，token 只从 header 取（不放 URL）。
 * GET /api/v2/chat/conversations              会话列表（分页）
 * POST /api/v2/chat/conversations {houseId}   get-or-create（仅非房东的登录用户发起）
 * GET /api/v2/chat/{convId}/messages          按时间拉消息（before/after 消息 id 游标）
 * POST /api/v2/chat/{convId}/messages         发文本（content + clientMsgId 幂等）
 * GET /api/v2/chat/poll                       跨会话批量拉新（轮询）
 */
@RestController
@RequestMapping("/api/v2/chat")
public class ChatController {

    @Resource
    private ChatService chatService;

    @Resource
    private V2Context v2Context;

    @GetMapping("/conversations")
    public ApiResponse<Map<String, Object>> conversations(
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(chatService.listConversations(user, page, pageSize));
    }

    @PostMapping("/conversations")
    public ApiResponse<Map<String, Object>> createConversation(@RequestBody Map<String, Object> body,
                                                               HttpServletRequest request) {
        User user = v2Context.current(request);
        Object houseId = body == null ? null : body.get("houseId");
        return ApiResponse.ok(chatService.getOrCreateConversation(user, houseId == null ? null : String.valueOf(houseId)));
    }

    @GetMapping("/{convId}/messages")
    public ApiResponse<Map<String, Object>> messages(
            @PathVariable("convId") String convId,
            @RequestParam(value = "before", required = false) String before,
            @RequestParam(value = "after", required = false) String after,
            @RequestParam(value = "limit", required = false) Integer limit,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(chatService.pull(user, convId, before, after, limit));
    }

    @PostMapping("/{convId}/messages")
    public ApiResponse<Map<String, Object>> send(@PathVariable("convId") String convId,
                                                 @RequestBody Map<String, Object> body,
                                                 HttpServletRequest request) {
        User user = v2Context.current(request);
        Object content = body == null ? null : body.get("content");
        Object clientMsgId = body == null ? null : body.get("clientMsgId");
        return ApiResponse.ok(chatService.send(user, convId,
                content == null ? null : String.valueOf(content),
                clientMsgId == null ? null : String.valueOf(clientMsgId)));
    }

    @GetMapping("/poll")
    public ApiResponse<Map<String, Object>> poll(
            @RequestParam(value = "after", required = false) String after,
            @RequestParam(value = "limit", required = false) Integer limit,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(chatService.poll(user, after, limit));
    }
}
