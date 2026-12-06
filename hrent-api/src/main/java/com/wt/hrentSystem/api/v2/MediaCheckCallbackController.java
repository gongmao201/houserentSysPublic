package com.wt.hrentSystem.api.v2;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * [CMP-02] 微信内容安全 mediaCheckAsync 回调。
 *
 * 微信小程序消息推送为 JSON；若后台开启了「安全模式」，body 是 Encrypt 密文，
 * 需要先用 EncodingAESKey 解密。本期不引入解密依赖：
 *   - 明文模式：正常解析并更新审核状态；
 *   - 安全模式：记录 WARN 并返回 ok（避免微信无限重试），由部署侧改为明文/兼容模式，
 *     或后续接入 WXBizMsgCrypt。
 *
 * 安全：配置 wechat.audit-token（env WECHAT_AUDIT_TOKEN）后校验
 * SHA1(sort(token, timestamp, nonce))；未配置则只按 trace_id 匹配（不校验签名）。
 */
@RestController
@RequestMapping("/api/v2/pic-audit")
public class MediaCheckCallbackController {

    private static final Logger log = LoggerFactory.getLogger(MediaCheckCallbackController.class);

    @Value("${wechat.audit-token:}")
    private String auditToken;

    @Resource
    private PicAuditService picAuditService;

    @PostMapping("/callback")
    public Map<String, Object> callback(@RequestParam(required = false) Map<String, String> params,
                                        @RequestBody(required = false) String body) {
        if (!verifySignature(params)) {
            log.warn("图片审核回调签名校验失败，已拒绝");
            return result(40001, "invalid signature");
        }
        if (StringUtils.isBlank(body)) {
            return result(0, "ok");
        }
        try {
            JSONObject json = JSON.parseObject(body);
            if (json == null) {
                return result(0, "ok");
            }
            if (json.containsKey("Encrypt") && StringUtils.isBlank(json.getString("trace_id"))) {
                log.warn("图片审核回调为安全模式密文，未解密；请在微信后台改为明文模式或接入解密");
                return result(0, "ok");
            }
            String traceId = json.getString("trace_id");
            if (StringUtils.isBlank(traceId)) {
                log.warn("图片审核回调缺少 trace_id，忽略 body=" + abbreviate(body));
                return result(0, "ok");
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
            boolean updated = picAuditService.applyCallbackResult(traceId, status, suggest, label, errcode);
            if (!updated) {
                log.warn("图片审核回调未匹配到记录 traceId=" + traceId + " status=" + status);
            }
        } catch (Exception e) {
            // 返回 ok：回调内容异常不应让微信持续重试；细节进日志人工排查
            log.warn("图片审核回调解析失败: " + e.getMessage());
        }
        return result(0, "ok");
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

    private boolean verifySignature(Map<String, String> params) {
        if (StringUtils.isBlank(auditToken)) {
            return true;
        }
        if (params == null) {
            return false;
        }
        String signature = params.get("signature");
        String timestamp = params.get("timestamp");
        String nonce = params.get("nonce");
        if (StringUtils.isBlank(signature) || StringUtils.isBlank(timestamp) || StringUtils.isBlank(nonce)) {
            return false;
        }
        String[] arr = {auditToken, timestamp, nonce};
        Arrays.sort(arr);
        String raw = arr[0] + arr[1] + arr[2];
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString().equalsIgnoreCase(signature);
        } catch (Exception e) {
            return false;
        }
    }

    private Map<String, Object> result(int errcode, String errmsg) {
        Map<String, Object> map = new HashMap<>(4);
        map.put("errcode", errcode);
        map.put("errmsg", errmsg);
        return map;
    }

    private String abbreviate(String body) {
        return body.length() <= 300 ? body : body.substring(0, 300) + "...";
    }
}
