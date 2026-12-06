package com.wt.hrentSystem.api.v2;

import cn.hutool.http.HttpUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * [CMP-02] 微信小程序内容安全客户端（mediaCheckAsync）。
 *
 * 说明：
 *   - 只有配置了 wechat.app-id / wechat.app-secret 才可用；未配置时调用方 fail-open（保持 PENDING）。
 *   - access_token 进程内缓存，提前 5 分钟过期，避免临界失效。
 *   - 不在日志里输出带 secret 的完整 URL。
 *   - media_type=2 表示图片；version=2 为当前接口版本；scene 由业务传入（默认 2 评论）。
 */
@Component
public class WxMediaCheckClient {

    private static final Logger log = LoggerFactory.getLogger(WxMediaCheckClient.class);

    private static final int HTTP_TIMEOUT_MS = 5000;
    /** access_token 提前过期的安全垫 */
    private static final long TOKEN_SAFETY_MS = 5 * 60 * 1000L;

    @Value("${wechat.app-id:}")
    private String appId;

    @Value("${wechat.app-secret:}")
    private String appSecret;

    /**
     * [P1] 允许覆盖微信 API 基地址：本地联调用 mock server，生产保持默认官方域名。
     * 部署在代理/网关后也可指向代理地址。
     */
    @Value("${wechat.endpoint:https://api.weixin.qq.com}")
    private String endpoint;

    private volatile String accessToken;
    private volatile long tokenExpireAt;

    public boolean configured() {
        return StringUtils.isNotBlank(appId) && StringUtils.isNotBlank(appSecret);
    }

    /**
     * 提交图片异步检测。
     *
     * @return 成功时 traceId 非空；失败时 traceId 为空并带 errcode/errmsg，由调用方决定重试
     */
    public SubmitResult submit(String mediaUrl, int scene) {
        SubmitResult result = new SubmitResult();
        if (!configured()) {
            result.errcode = -1;
            result.errmsg = "wechat app-id/app-secret 未配置";
            return result;
        }
        if (StringUtils.isBlank(mediaUrl)) {
            result.errcode = -2;
            result.errmsg = "mediaUrl 为空";
            return result;
        }
        String token = accessToken();
        if (StringUtils.isBlank(token)) {
            result.errcode = -3;
            result.errmsg = "获取 access_token 失败";
            return result;
        }

        JSONObject body = new JSONObject();
        body.put("media_url", mediaUrl);
        body.put("media_type", 2);
        body.put("version", 2);
        body.put("scene", scene);
        try {
            String resp = HttpUtil.post(baseUrl() + "/wxa/media_check_async?access_token=" + token, body.toJSONString(), HTTP_TIMEOUT_MS);
            JSONObject json = JSON.parseObject(resp);
            if (json == null) {
                result.errcode = -4;
                result.errmsg = "微信返回空响应";
                return result;
            }
            result.errcode = json.getIntValue("errcode");
            result.errmsg = json.getString("errmsg");
            if (result.errcode == 0) {
                result.traceId = json.getString("trace_id");
            } else {
                // 40001/42001 token 失效：清缓存，下一轮重试会重新获取
                if (result.errcode == 40001 || result.errcode == 42001 || result.errcode == 40014) {
                    accessToken = null;
                    tokenExpireAt = 0L;
                }
                log.warn("mediaCheckAsync 提交失败 errcode=" + result.errcode + " errmsg=" + result.errmsg);
            }
        } catch (Exception e) {
            result.errcode = -5;
            result.errmsg = e.getMessage();
            log.warn("mediaCheckAsync 调用异常: " + e.getMessage());
        }
        return result;
    }

    /** 微信 API 基地址：去掉尾部斜杠，默认官方域名 */
    private String baseUrl() {
        String base = StringUtils.trimToEmpty(endpoint);
        if (StringUtils.isBlank(base)) {
            base = "https://api.weixin.qq.com";
        }
        return StringUtils.removeEnd(base, "/");
    }

    private String accessToken() {
        long now = System.currentTimeMillis();
        String cached = accessToken;
        if (StringUtils.isNotBlank(cached) && now < tokenExpireAt) {
            return cached;
        }
        synchronized (this) {
            if (StringUtils.isNotBlank(accessToken) && System.currentTimeMillis() < tokenExpireAt) {
                return accessToken;
            }
            try {
                String url = baseUrl() + "/cgi-bin/token?grant_type=client_credential&appid=" + appId + "&secret=" + appSecret;
                String resp = HttpUtil.get(url, HTTP_TIMEOUT_MS);
                JSONObject json = JSON.parseObject(resp);
                if (json == null) {
                    return null;
                }
                String token = json.getString("access_token");
                if (StringUtils.isBlank(token)) {
                    log.warn("获取微信 access_token 失败 errcode=" + json.getIntValue("errcode")
                            + " errmsg=" + json.getString("errmsg"));
                    return null;
                }
                int expiresIn = json.getIntValue("expires_in");
                if (expiresIn <= 0) {
                    expiresIn = 7200;
                }
                accessToken = token;
                tokenExpireAt = System.currentTimeMillis() + expiresIn * 1000L - TOKEN_SAFETY_MS;
                return token;
            } catch (Exception e) {
                log.warn("获取微信 access_token 异常: " + e.getMessage());
                return null;
            }
        }
    }

    /** 提交结果，字段语义与微信返回一致 */
    public static class SubmitResult {
        public String traceId;
        public int errcode;
        public String errmsg;

        public boolean isOk() {
            return errcode == 0 && StringUtils.isNotBlank(traceId);
        }
    }
}
