package com.wt.hrentSystem.api.v2;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.wt.hrentSystem.common.entity.User;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.PostConstruct;
import javax.annotation.Resource;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.servlet.http.HttpServletRequest;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;

/**
 * [CMP-02] 微信内容安全 mediaCheckAsync 回调（第二轮加固）。
 *
 * 两种验签模式，互不混淆：
 *   1) WECHAT：微信真实回调。明文模式校验 signature；安全模式校验 msg_signature 并用
 *      EncodingAESKey 做 AES-256-CBC 解密。未配置 AES key 时只 WARN，不伪造“验签通过”。
 *   2) MOCK：本地演示/联调。仅当 MEDIA_CHECK_MOCK_ENABLED=true 时开放
 *      /mock-callback，校验 HMAC-SHA256(timestamp + "\n" + body)，绝不冒充微信真实回调。
 *
 * 状态机与幂等由 PicAuditService 统一处理：PENDING/FAILED/ERROR -> PASS|REVIEW|REJECT，
 * REVIEW 只能再升级 REJECT；重复 event_id 只处理一次，失败落 FAILED 并定时重放。
 */
@RestController
@RequestMapping("/api/v2/pic-audit")
public class MediaCheckCallbackController {

    private static final Logger log = LoggerFactory.getLogger(MediaCheckCallbackController.class);

    @Value("${wechat.audit-token:}")
    private String auditToken;

    @Value("${wechat.app-id:}")
    private String appId;

    @Value("${wechat.app-secret:}")
    private String appSecret;

    @Value("${wechat.encoding-aes-key:}")
    private String encodingAesKey;

    @Value("${media-check.mock-enabled:false}")
    private boolean mockEnabled;

    @Value("${media-check.callback-url:}")
    private String callbackUrl;

    @Resource
    private PicAuditService picAuditService;

    @Resource
    private V2Context v2Context;

    @PostConstruct
    public void init() {
        if (mockEnabled) {
            log.warn("[CMP-02] mediaCheck MOCK 模式已开启：仅验证 HMAC 与状态机，不代表真实微信验签通过");
        } else if (StringUtils.isBlank(callbackUrl)) {
            log.warn("[CMP-02] MEDIA_CHECK_CALLBACK_URL 未配置：真实微信回调无法注册到公网地址");
        }
    }

    /** 微信真实回调（明文或安全模式密文） */
    @PostMapping("/callback")
    public Map<String, Object> callback(@RequestParam(required = false) Map<String, String> params,
                                        @RequestBody(required = false) String body) {
        if (StringUtils.isBlank(body)) {
            return result(0, "ok");
        }
        try {
            JSONObject json = JSON.parseObject(body);
            if (json == null) {
                return result(0, "ok");
            }
            String plain = body;
            if (json.containsKey("Encrypt")) {
                if (!verifySignature(params, "msg_signature")) {
                    log.warn("图片审核安全模式回调 msg_signature 校验失败，已拒绝");
                    return result(40001, "invalid msg_signature");
                }
                plain = decrypt(json.getString("Encrypt"));
                if (plain == null) {
                    // 未配置 AES key 或解密失败：返回 ok 避免微信无限重试，细节看 WARN
                    return result(0, "ignored: aes key missing or decrypt failed");
                }
                json = JSON.parseObject(plain);
            } else if (!verifySignature(params, "signature")) {
                log.warn("图片审核明文回调 signature 校验失败，已拒绝");
                return result(40001, "invalid signature");
            }
            return handleJson(json, plain, "WECHAT");
        } catch (Exception e) {
            log.warn("图片审核回调解析失败: " + e.getMessage());
            return result(0, "ok");
        }
    }

    /**
     * MOCK 回调：只用于本地演示状态机。签名 = hex(HMAC-SHA256(secret, timestamp + "\n" + body))，
     * secret 优先 WECHAT_APP_SECRET，其次 WECHAT_AUDIT_TOKEN；两者都空时直接拒绝。
     */
    @PostMapping("/mock-callback")
    public Map<String, Object> mockCallback(
            @RequestHeader(value = "X-Mock-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Mock-Signature", required = false) String signature,
            @RequestBody(required = false) String body) {
        if (!mockEnabled) {
            return result(40400, "mock disabled");
        }
        String secret = StringUtils.isNotBlank(appSecret) ? appSecret : auditToken;
        if (StringUtils.isBlank(secret)) {
            return result(50301, "mock secret not configured (WECHAT_APP_SECRET/WECHAT_AUDIT_TOKEN)");
        }
        if (!verifyMockSignature(timestamp, signature, body, secret)) {
            return result(40001, "invalid mock signature");
        }
        try {
            JSONObject json = JSON.parseObject(body);
            if (json == null) {
                return result(40002, "empty body");
            }
            return handleJson(json, body, "MOCK");
        } catch (Exception e) {
            return result(40002, "bad json: " + e.getMessage());
        }
    }

    /** 管理端只读查询：按 trace_id 查看审核状态与最近流转日志（需要管理员 token） */
    @GetMapping("/admin/trace")
    public Map<String, Object> adminTrace(@RequestParam("traceId") String traceId,
                                          HttpServletRequest request) {
        User user = v2Context.current(request);
        if (!v2Context.isAdmin(user)) {
            throw ApiException.forbidden("仅管理员可查看审核详情");
        }
        Map<String, Object> data = picAuditService.queryByTraceId(traceId);
        Map<String, Object> map = result(0, "ok");
        map.put("data", data);
        return map;
    }

    private Map<String, Object> handleJson(JSONObject json, String rawBody, String source) {
        String traceId = json.getString("trace_id");
        if (StringUtils.isBlank(traceId)) {
            log.warn("图片审核回调缺少 trace_id，忽略 body=" + abbreviate(rawBody, 300));
            return result(0, "ok", "IGNORED");
        }
        JSONArray detail = json.getJSONArray("detail");
        String status = resolveStatus(detail);
        String suggest = null;
        Integer label = null;
        Integer errcode = null;
        if (detail != null && !detail.isEmpty()) {
            JSONObject first = detail.getJSONObject(0);
            if (first != null) {
                suggest = first.getString("suggest");
                label = first.containsKey("label") ? first.getIntValue("label") : null;
                errcode = first.containsKey("errcode") ? first.getIntValue("errcode") : null;
            }
        }
        String eventId = firstNotBlank(json.getString("event_id"), json.getString("Event"),
                json.getString("MsgId"), json.getString("msg_id"));
        String outcome = picAuditService.handleCallback(traceId, status, suggest, label, errcode,
                eventId, rawBody, source);
        log.info("图片审核回调处理 traceId=" + traceId + " source=" + source
                + " status=" + status + " outcome=" + outcome);
        return result(0, "ok", outcome);
    }

    /** 多个策略取最严：任一 risky/87014 即 REJECT；全部 pass 才 PASS；其余 REVIEW */
    private String resolveStatus(JSONArray detail) {
        if (detail == null || detail.isEmpty()) {
            return PicAudit.STATUS_REVIEW;
        }
        boolean allPass = true;
        for (int i = 0; i < detail.size(); i++) {
            JSONObject item = detail.getJSONObject(i);
            if (item == null) {
                continue;
            }
            int errcode = item.getIntValue("errcode");
            String suggest = item.getString("suggest");
            if (errcode == 87014 || "risky".equalsIgnoreCase(suggest)) {
                return PicAudit.STATUS_REJECT;
            }
            if (!"pass".equalsIgnoreCase(suggest) || errcode != 0) {
                allPass = false;
            }
        }
        return allPass ? PicAudit.STATUS_PASS : PicAudit.STATUS_REVIEW;
    }

    private boolean verifySignature(Map<String, String> params, String signatureName) {
        if (StringUtils.isBlank(auditToken)) {
            return true;
        }
        if (params == null) {
            return false;
        }
        String signature = params.get(signatureName);
        String timestamp = params.get("timestamp");
        String nonce = params.get("nonce");
        if (StringUtils.isBlank(signature) || StringUtils.isBlank(timestamp) || StringUtils.isBlank(nonce)) {
            return false;
        }
        return signature.equalsIgnoreCase(sha1Hex(auditToken, timestamp, nonce));
    }

    private boolean verifyMockSignature(String timestamp, String signature, String body, String secret) {
        if (StringUtils.isBlank(timestamp) || StringUtils.isBlank(signature) || StringUtils.isBlank(body)) {
            return false;
        }
        try {
            long ts = Long.parseLong(timestamp);
            long now = System.currentTimeMillis() / 1000L;
            if (Math.abs(now - ts) > 300L) {
                log.warn("MOCK 回调时间戳超出 5 分钟窗口 ts=" + timestamp);
                return false;
            }
            String expected = hmacSha256(secret, timestamp + "\n" + body);
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                    signature.toLowerCase().getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 微信安全模式 AES-256-CBC 解密：
     *   AESKey = Base64Decode(EncodingAESKey + "=")，IV = AESKey[0..15]
     *   明文 = random(16) + msg_len(4, network order) + msg + appId + PKCS7 padding
     */
    private String decrypt(String encrypt) {
        if (StringUtils.isBlank(encrypt)) {
            return null;
        }
        if (StringUtils.isBlank(appId) || StringUtils.isBlank(encodingAesKey)) {
            log.warn("图片审核安全模式回调：未配置 WECHAT_APP_ID/WECHAT_ENCODING_AES_KEY，无法解密");
            return null;
        }
        try {
            byte[] aesKey = Base64.getDecoder().decode(encodingAesKey + "=");
            byte[] encrypted = Base64.getDecoder().decode(encrypt);
            Cipher cipher = Cipher.getInstance("AES/CBC/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(aesKey, "AES"),
                    new IvParameterSpec(Arrays.copyOfRange(aesKey, 0, 16)));
            byte[] plain = cipher.doFinal(encrypted);
            int pad = plain[plain.length - 1] & 0xFF;
            if (pad < 1 || pad > 32 || pad > plain.length) {
                log.warn("图片审核安全模式回调 padding 非法");
                return null;
            }
            byte[] content = Arrays.copyOfRange(plain, 0, plain.length - pad);
            ByteBuffer buffer = ByteBuffer.wrap(content, 16, 4);
            int msgLen = buffer.getInt();
            if (msgLen <= 0 || 20 + msgLen > content.length) {
                log.warn("图片审核安全模式回调 msg_len 非法");
                return null;
            }
            String msg = new String(content, 20, msgLen, StandardCharsets.UTF_8);
            String fromAppId = new String(content, 20 + msgLen, content.length - 20 - msgLen, StandardCharsets.UTF_8);
            if (!appId.equals(fromAppId)) {
                log.warn("图片审核安全模式回调 appId 不匹配");
                return null;
            }
            return msg;
        } catch (Exception e) {
            log.warn("图片审核安全模式回调解密失败: " + e.getMessage());
            return null;
        }
    }

    private String sha1Hex(String token, String timestamp, String nonce) {
        String[] arr = {token, timestamp, nonce};
        Arrays.sort(arr);
        String raw = arr[0] + arr[1] + arr[2];
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private String hmacSha256(String secret, String data) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        byte[] digest = mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format("%02x", b & 0xff));
        }
        return sb.toString();
    }

    private String firstNotBlank(String... values) {
        for (String value : values) {
            if (StringUtils.isNotBlank(value)) {
                return value;
            }
        }
        return null;
    }

    private Map<String, Object> result(int errcode, String errmsg) {
        Map<String, Object> map = new HashMap<>(4);
        map.put("errcode", errcode);
        map.put("errmsg", errmsg);
        return map;
    }

    private Map<String, Object> result(int errcode, String errmsg, String outcome) {
        Map<String, Object> map = result(errcode, errmsg);
        map.put("result", outcome);
        return map;
    }

    private String abbreviate(String body, int max) {
        if (body == null) {
            return null;
        }
        return body.length() <= max ? body : body.substring(0, max) + "...";
    }
}
