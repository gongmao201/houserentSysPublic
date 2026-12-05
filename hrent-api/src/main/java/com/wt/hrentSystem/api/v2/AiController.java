package com.wt.hrentSystem.api.v2;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.wt.hrentSystem.ai.llm.AiGateway;
import com.wt.hrentSystem.ai.llm.AiRuntimeSettings;
import com.wt.hrentSystem.common.entity.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;

/**
 * AI v2 接口（docs/13 §4.6）。
 * recommend / reason 允许匿名（演示体验，待定 T-11）；feedback 必须登录以便归属埋点。
 * 不抛异常的「可选用户」解析只读取 token，不吞掉任何业务异常。
 */
@RestController
@RequestMapping("/api/v2/ai")
public class AiController {

    private static final Logger log = LoggerFactory.getLogger(AiController.class);

    @Resource
    private AiService aiService;
    @Resource
    private AiScenarioService aiScenarioService;
    @Resource
    private V2Context v2Context;
    @Resource
    private ObjectMapper objectMapper;
    @Resource
    private AiRuntimeSettings aiRuntimeSettings;
    @Resource(name = "aiStreamExecutor")
    private ExecutorService aiStreamExecutor;

    @PostMapping("/recommend")
    public ApiResponse<Map<String, Object>> recommend(@RequestBody Map<String, Object> body,
                                                      HttpServletRequest request) {
        // [P1-05] 必须登录：原来匿名即可调用付费模型，一个脚本就能打空全局日预算
        User user = v2Context.current(request);
        Map<String, Object> data = aiService.recommend(body, user.getId());
        return ApiResponse.ok(data, AiService.takeMessage(data));
    }

    @PostMapping("/reason")
    public ApiResponse<Map<String, Object>> reason(@RequestBody Map<String, Object> body,
                                                   HttpServletRequest request) {
        // [P1-05] 同上，并把 userId 传给预算护栏（每用户日预算）
        User user = v2Context.current(request);
        return ApiResponse.ok(aiService.reason(body, user.getId()));
    }

    @PostMapping("/feedback")
    public ApiResponse<Map<String, Object>> feedback(@RequestBody Map<String, Object> body,
                                                    HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiService.feedback(body, user));
    }

    /**房源文案：只返回建议，不自动保存；房东本人或管理员可用 */
    @PostMapping("/listing/copy")
    public ApiResponse<Map<String, Object>> listingCopy(@RequestBody Map<String, Object> body,
                                                        HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiScenarioService.listingCopy(body, user));
    }

    /**催缴话术：只返回 3 条建议，不自动发消息；房东本人或管理员可用 */
    @PostMapping("/bill/collection-script")
    public ApiResponse<Map<String, Object>> collectionScript(@RequestBody Map<String, Object> body,
                                                             HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiScenarioService.collectionScript(body, user));
    }

    /**报修分诊：只返回分类/紧急度/工种建议，不改变工单状态 */
    @PostMapping("/repair/triage")
    public ApiResponse<Map<String, Object>> repairTriage(@RequestBody Map<String, Object> body,
                                                         HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiScenarioService.repairTriage(body, user));
    }

    /**经营解读：只传聚合 KPI，不传租客明细；仅管理员 */
    @PostMapping("/dashboard/insight")
    public ApiResponse<Map<String, Object>> dashboardInsight(@RequestBody Map<String, Object> body,
                                                             HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiScenarioService.dashboardInsight(body, user));
    }

    /**AI 用量账本：调用次数、tokens、成本、降级率；仅管理员 */
    @GetMapping("/usage")
    public ApiResponse<Map<String, Object>> usage(
            @RequestParam(value = "date", required = false) String date,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(aiScenarioService.usage(user, date));
    }

    /**AI 服务当前运行时配置；仅管理员，Key 只回传掩码 */
    @GetMapping("/runtime")
    public ApiResponse<Map<String, Object>> runtime(HttpServletRequest request) {
        User user = v2Context.current(request);
        assertAdmin(user);
        return ApiResponse.ok(aiRuntimeSettings.snapshot());
    }

    /**启动 AI 服务：填 OpenAI 兼容地址 + API Key，连通测试通过后才切流；仅管理员 */
    @PostMapping("/runtime/start")
    public ApiResponse<Map<String, Object>> startRuntime(@RequestBody Map<String, Object> body,
                                                         HttpServletRequest request) {
        User user = v2Context.current(request);
        assertAdmin(user);
        Map<String, Object> req = Req.body(body);
        String endpoint = Req.str(req, "endpoint", false, 300);
        String apiKey = Req.str(req, "apiKey", false, 500);
        String model = Req.str(req, "model", false, 100);
        return ApiResponse.ok(aiRuntimeSettings.start(endpoint, apiKey, model));
    }

    /**停止运行时覆盖，恢复 .env 配置；仅管理员 */
    @PostMapping("/runtime/stop")
    public ApiResponse<Map<String, Object>> stopRuntime(HttpServletRequest request) {
        User user = v2Context.current(request);
        assertAdmin(user);
        return ApiResponse.ok(aiRuntimeSettings.stop());
    }

    /**
     * 更新 AI 控制参数（总开关 / 温度 / max_tokens / 重试次数 / 降级策略）；仅管理员。
     * 不需要重启模型服务，立即生效。参数为 null 表示该项不修改。
     */
    @PostMapping("/runtime/controls")
    public ApiResponse<Map<String, Object>> updateRuntimeControls(@RequestBody Map<String, Object> body,
                                                                 HttpServletRequest request) {
        User user = v2Context.current(request);
        assertAdmin(user);
        Req.body(body);
        // 这里要「null = 不修改」的语义，不能用 Req.bool（缺省返回 false）
        Boolean enabled = body.containsKey("enabled") ? toBoolean(body.get("enabled"), "enabled") : null;
        Double temperature = body.containsKey("temperature") && body.get("temperature") != null
                ? toDouble(body.get("temperature"), "temperature") : null;
        Integer maxTokens = body.containsKey("maxTokens") && body.get("maxTokens") != null
                ? toInt(body.get("maxTokens"), "maxTokens") : null;
        Integer retries = body.containsKey("retries") && body.get("retries") != null
                ? toInt(body.get("retries"), "retries") : null;
        Boolean fallback = body.containsKey("fallbackToRule") && body.get("fallbackToRule") != null
                ? toBoolean(body.get("fallbackToRule"), "fallbackToRule") : null;
        String thinkingMode = body.containsKey("thinkingMode") && body.get("thinkingMode") != null
                ? String.valueOf(body.get("thinkingMode")) : null;
        try {
            return ApiResponse.ok(aiRuntimeSettings.updateControls(enabled, temperature, maxTokens, retries,
                    fallback, thinkingMode));
        } catch (IllegalArgumentException e) {
            throw ApiException.bad(e.getMessage());
        }
    }

    private Boolean toBoolean(Object v, String key) {
        if (v instanceof Boolean) {
            return (Boolean) v;
        }
        if (v instanceof Number) {
            int n = ((Number) v).intValue();
            if (n == 0 || n == 1) {
                return n == 1;
            }
        }
        throw ApiException.bad(key + " 必须是布尔值");
    }

    private Double toDouble(Object v, String key) {
        if (v instanceof Number) {
            return ((Number) v).doubleValue();
        }
        try {
            return Double.valueOf(String.valueOf(v));
        } catch (NumberFormatException e) {
            throw ApiException.bad(key + " 必须是数字");
        }
    }

    private Integer toInt(Object v, String key) {
        if (v instanceof Number) {
            return ((Number) v).intValue();
        }
        try {
            return Integer.valueOf(String.valueOf(v));
        } catch (NumberFormatException e) {
            throw ApiException.bad(key + " 必须是整数");
        }
    }

    private void assertAdmin(User user) {
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可配置 AI 服务");
        }
    }

    /**
     * SSE 理由增强（docs/00 §3.1 D11）：先推模板 reason 帧，再推模型增强帧。
     * 事件：meta → template* → reason*（模型成功时）→ done；模型全挂仍正常 done。
     */
    @PostMapping(value = "/reason/stream", produces = "text/event-stream;charset=UTF-8")
    public SseEmitter reasonStream(@RequestBody Map<String, Object> body, HttpServletRequest request) {
        User reqUser = v2Context.current(request);
        Req.body(body);
        List<String> ids = Req.strList(body, "houseIds", 10);
        if (ids.isEmpty()) {
            throw ApiException.bad("houseIds 不能为空");
        }
        SseEmitter emitter = new SseEmitter(60_000L);
        aiStreamExecutor.execute(() -> streamReasons(emitter, ids, reqUser.getId()));
        return emitter;
    }

    private void streamReasons(SseEmitter emitter, List<String> ids, String userId) {
        try {
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("total", ids.size());
            meta.put("mode", "stream");
            send(emitter, "meta", meta);

            List<Map<String, Object>> templates = aiService.templateReasonItems(ids);
            for (Map<String, Object> item : templates) {
                send(emitter, "template", item);
            }

            AiGateway.ReasonOutcome outcome = aiService.reasonOutcome(ids, userId);
            int enhanced = 0;
            for (Map<String, Object> item : templates) {
                String id = String.valueOf(item.get("houseId"));
                String reason = outcome.getReasons().get(id);
                if (reason != null) {
                    Map<String, Object> data = new LinkedHashMap<>();
                    data.put("houseId", id);
                    data.put("reason", reason);
                    data.put("source", outcome.getProvider());
                    send(emitter, "reason", data);
                    enhanced++;
                }
            }
            Map<String, Object> done = new LinkedHashMap<>();
            done.put("source", outcome.getProvider());
            done.put("mode", enhanced > 0 ? "llm" : "rule");
            done.put("total", ids.size());
            done.put("enhanced", enhanced);
            send(emitter, "done", done);
            emitter.complete();
        } catch (Exception e) {
            log.warn("SSE 理由增强中断：" + e.getMessage());
            try {
                Map<String, Object> error = new LinkedHashMap<>();
                error.put("source", "rule");
                error.put("message", "增强中断，前端保留模板文案");
                send(emitter, "done", error);
                emitter.complete();
            } catch (Exception ignored) {
                emitter.completeWithError(e);
            }
        }
    }

    private void send(SseEmitter emitter, String event, Object data) throws IOException {
        emitter.send(SseEmitter.event().name(event).data(objectMapper.writeValueAsString(data)));
    }

}
