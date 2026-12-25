package com.wt.hrentSystem.wechat.service;

import cn.hutool.http.HttpUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.util.MD5Utils;
import com.wt.hrentSystem.common.util.PasswordUtils;
import com.wt.hrentSystem.common.util.TokenUtils;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.wechat.entity.WechatUser;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.HashMap;
import java.util.Map;

/**
 * 微信小程序登录服务
 * 说明：原始发布包缺失该类，WeChatController 依赖，此为重建实现。
 * 登录链路：wx.login code -> jscode2session 换取 openid -> 查询/新建用户 -> 签发 token。
 * appId/appSecret 通过 application.yml 的 wechat.app-id / wechat.app-secret 配置，
 * 未配置时返回明确错误（不会伪造登录成功）。
 */
@Service
public class WechatService {

    /** [A-S7] 统一走 slf4j：日志级别、appender、traceId 由 logback 管，不再 System.err 直写 */
    private static final Logger log = LoggerFactory.getLogger(WechatService.class);

    @Resource
    private UserDao userDao;

    @Value("${wechat.app-id:}")
    private String appId;

    @Value("${wechat.app-secret:}")
    private String appSecret;

    /**
     * 微信小程序登录
     */
    @Transactional
    public ResponseResult login(WechatUser wechatUser) {
        if (StringUtils.isBlank(appId) || StringUtils.isBlank(appSecret)) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "微信登录未配置：请在 application.yml 配置 wechat.app-id / wechat.app-secret");
        }
        if (wechatUser == null || StringUtils.isBlank(wechatUser.getCode())) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "登录凭证 code 不能为空");
        }
        String openId = code2session(wechatUser.getCode());
        if (openId == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "微信登录失败：code 无效或已过期");
        }
        User user = userDao.findUserByOpenid(openId);
        if (user == null) {
            user = buildNewWechatUser(wechatUser, openId);
            userDao.insert(user);
        } else {
            // [SEC-06] 存量微信账号：若 password 仍是明文 openId / MD5(openId)，登录成功后立即升级 BCrypt
            upgradeLegacyWechatPassword(user, openId);
        }
        String token = TokenUtils.sign(user);
        Map<String, Object> data = new HashMap<>(4);
        data.put("token", token);
        data.put("loginUser", user);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, data, "登录成功");
    }

    /**
     * 获取用户手机号
     * 说明：解密手机号需要 encryptedData + iv + session_key，当前 WechatUser 实体未承载这些字段，
     * 此处返回 null，由调用方感知未获取到手机号（不做伪造）。
     */
    public String getUserNumber(WechatUser wechatUser) {
        return null;
    }

    private User buildNewWechatUser(WechatUser wechatUser, String openId) {
        User user = new User();
        user.setOpenId(openId);
        user.setName(StringUtils.isBlank(wechatUser.getName()) ? "微信用户" : wechatUser.getName());
        user.setLoginName("wx_" + openId.substring(0, Math.min(10, openId.length())));
        // [SEC-06] 禁止 MD5/明文 openId 作密码：UUID 随机值 + BCrypt，失败直接抛出让登录失败
        user.setPassword(PasswordUtils.encodeBcrypt(java.util.UUID.randomUUID().toString()));
        user.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
        user.setRole(0);
        user.setRoleStr("租户");
        User defaultUser = new User();
        defaultUser.setId(UserUtils.DEFAULT_USER_ID);
        user.setCurrentUser(defaultUser);
        user.preInsert();
        return user;
    }

    /**
     * [SEC-06] 存量微信账号密码升级：password 等于 openId 或 MD5(openId) 时，
     * 立即覆盖为 BCrypt(随机值)。仅限 login_name like 'wx_%' 的微信账号。
     */
    private void upgradeLegacyWechatPassword(User user, String openId) {
        if (user == null || user.getId() == null || user.getId().isEmpty()) {
            return;
        }
        String loginName = user.getLoginName();
        if (loginName == null || !loginName.startsWith("wx_")) {
            return;
        }
        String stored = user.getPassword();
        if (PasswordUtils.looksLikeBcrypt(stored)) {
            return;
        }
        boolean plainOpenId = openId != null && openId.equals(stored);
        boolean md5OpenId = false;
        if (!plainOpenId && openId != null) {
            try {
                md5OpenId = MD5Utils.EncoderByMd5(openId).equalsIgnoreCase(stored);
            } catch (Exception ignored) {
                // MD5 计算失败视为未命中，继续走升级（宁可多升级不可漏）
            }
        }
        if (!plainOpenId && !md5OpenId && PasswordUtils.looksLikeBcrypt(stored)) {
            return;
        }
        if (!plainOpenId && !md5OpenId) {
            // 非 openId 明文/MD5 的其他旧哈希：也统一升级为 BCrypt(随机值)
            // （微信账号密码不参与密码登录，随机值即可）
        }
        User upgrade = new User();
        upgrade.setId(user.getId());
        upgrade.setPassword(PasswordUtils.encodeBcrypt(java.util.UUID.randomUUID().toString()));
        upgrade.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
        userDao.update(upgrade);
        user.setPassword(upgrade.getPassword());
        user.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
    }

    private String code2session(String code) {
        // [A-S7] 参数一律 URL 编码：code/appSecret 里出现 + / = & 时，手工拼接会改变查询串结构，
        // 表现为「偶发 40029 invalid code」这类极难定位的登录失败。
        // 日志改 slf4j（原来 System.err 直写，绕过日志框架：没有级别、没有 traceId、不落 appender），
        // 且绝不打印 appSecret；code 只打前 6 位用于关联排查。
        try {
            String url = "https://api.weixin.qq.com/sns/jscode2session?appid=" + enc(appId)
                    + "&secret=" + enc(appSecret)
                    + "&js_code=" + enc(code)
                    + "&grant_type=authorization_code";
            String body = HttpUtil.get(url, 5000);
            JSONObject json = JSON.parseObject(body);
            if (json == null) {
                log.warn("[wechat] jscode2session 返回空体，code={}", mask(code));
                return null;
            }
            String openid = json.getString("openid");
            if (StringUtils.isBlank(openid)) {
                // 微信侧错误码（40029/45011/40226 等）是排障唯一线索，errcode/errmsg 不含敏感信息
                log.warn("[wechat] jscode2session 未返回 openid：errcode={}, errmsg={}, code={}",
                        json.getString("errcode"), json.getString("errmsg"), mask(code));
            }
            return openid;
        } catch (Exception e) {
            log.error("[wechat] jscode2session 调用失败：{}，code={}", e.getMessage(), mask(code), e);
            return null;
        }
    }

    private static String enc(String value) {
        if (value == null) {
            return "";
        }
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            // UTF-8 一定存在，不会走到这里
            throw new IllegalStateException("JVM 不支持 UTF-8", e);
        }
    }

    /** 日志用的 code 脱敏：只保留前 6 位，够关联同一次登录，不足以重放（有效期本就只有 5 分钟） */
    private static String mask(String code) {
        if (code == null || code.isEmpty()) {
            return "";
        }
        return code.length() <= 6 ? code : code.substring(0, 6) + "***";
    }
}
