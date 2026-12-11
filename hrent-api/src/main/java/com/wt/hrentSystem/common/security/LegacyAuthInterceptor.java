package com.wt.hrentSystem.common.security;

import com.wt.hrentSystem.api.v2.TraceIds;
import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.TokenBlacklistService;
import com.wt.hrentSystem.common.util.TokenUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 存量接口（14 个 Controller / 103 个端点）统一鉴权，[SEC-13] 起改为 fail-closed。
 *
 * 背景：改造前 UserUtils 在无 token 时回退 admin(id=1)，等于任何人可读写管理员数据。
 * v2 由 V2Context 严格校验，存量接口原先没有任何拦截 —— 本类补上这一层。
 *
 * 规则（判定顺序）：
 *   1. 端点标注 @PublicApi，或命中公开名单（登录/注册/微信匿名浏览/字典/静态/健康）→ 放行；
 *   2. 其余端点必须携带有效 token（header `token` 或 `Authorization: Bearer`），且未被吊销，
 *      否则 600（legacy.auth.enforce-reads=false 时匿名读操作放行，供灰度回退）；
 *   3. 端点标注 @AdminApi 或命中管理名单 → 必须 role=2，否则 403；
 *   4. 端点标注 @UserApi 或命中自助名单（SELF_*）→ 放行；
 *   5. 三者都不命中（新端点忘了标注、也不在兼容名单）→ 403。这就是 fail-closed：
 *      「默认拒绝」让遗漏在第一次调用就暴露，而不是像旧版那样默认放行。
 *
 * 兼容层说明：103 个存量端点没有逐个加注解，而是收敛进 PUBLIC/ADMIN_ONLY/SELF 三份名单；
 * 新增端点必须用注解显式声明授权级别，名单不再扩张。
 *
 * shadow 模式（legacy.auth.shadow=true）只记日志不阻断，用于上线前灰度观察。
 * 返回 HTTP 200 + code=600/403/601，沿用存量前端约定（core.js / api.js 均按 body.code 跳登录）。
 * 所有拒绝都会写一条 AUTH_AUDIT 审计日志（事件 / 用户 / IP / 方法 / 路径 / 结果）。
 */
@Component
public class LegacyAuthInterceptor implements HandlerInterceptor {

    private static final Logger log = LoggerFactory.getLogger(LegacyAuthInterceptor.class);

    /** [SEC-13] 越权审计专用 logger：可按 logger 名单独接采集/告警，字段固定便于 grep */
    private static final Logger audit = LoggerFactory.getLogger("AUTH_AUDIT");

    /** 公开端点：前缀匹配（不含 context-path） */
    private static final String[] PUBLIC_PATHS = {
            "/user/login",
            "/user/loginJson",
            "/user/register",
            "/wechat/login",
            // [P0-05] /wechat/loginByOpenId 已删除（凭 openId 即可签发任意用户 token）
            "/wechat/getUserNumber",
            "/wechat/findHousePage",
            "/wechat/findHouseByCondition",
            "/wechat/getHouseById",
            "/wechat/findAllTags",
            "/wechat/getPic",
            "/wechat/getUserById",
            "/sysCommon/getBaseUrl",
            "/sysCommon/getBaseInfo",
            "/sysCommon/findLoginName",
            "/sysCommon/register",
            "/dict/findAllJson",
            "/dict/findAllType",
            "/dict/findAll",
            "/pic/findAllJson",
            "/pic/findAll",
            "/tag/findAll",
            // Swagger/OpenAPI 由 SPRINGDOC_ENABLED 控制；关闭时交给 Spring 返回 404，
            // 不要在鉴权层返回 600，否则「生产 Swagger 404」的验收口径无法成立。
            "/v3/api-docs",
            "/swagger-ui",
            "/swagger-ui.html",
            "/actuator/health",
            "/actuator/info",
            "/error"
    };

    /** 写操作动作名（路径最后一段，小写） */
    private static final Set<String> WRITE_ACTIONS = new HashSet<>(Arrays.asList(
            "save", "delete", "insert", "update", "add", "edit", "remove", "create", "modify",
            "register", "upload", "uploadpic", "uploadhead", "wechatsave", "keeprolemenu",
            "paysuccess", "resetpassword", "changepassword", "changerole", "deposit", "approve", "reject", "audit", "batch"
    ));

    /**
     * [P1-07] 管理类端点：必须 role=2。
     * 前端菜单只是视觉隐藏，原来租户手输 /userManage 就能调用这些接口。
     * 注意：/dict 与 /pic 的只读公开端点已在 PUBLIC_PATHS 中，命中 isPublic 会先放行。
     * [SEC-13] /user/get 与 /user/save 从「任意登录可用」收紧为管理员专属：
     * 两者只被 Web 端 UserManage 调用（小程序自助资料走 /user/wechatSave）。
     */
    private static final String[] ADMIN_ONLY_PATHS = {
            "/user/findPage", "/user/findAll", "/user/delete", "/user/changeRole",
            "/user/get", "/user/save",
            "/menu/get", "/menu/findPage", "/menu/findAll", "/menu/save", "/menu/delete",
            "/menu/findRoleMenu", "/menu/keepRoleMenu",
            "/dict/get", "/dict/findPage", "/dict/save", "/dict/delete",
            "/pic/get", "/pic/findPage", "/pic/save", "/pic/delete", "/pic/uploadPic",
            "/tag/save", "/tag/delete", "/tag/get", "/tag/findPage"
    };

    /**
     * [SEC-13] 自助端点精确名单：任意登录用户可用（数据归属由业务层校验）。
     * 与 SELF_PREFIXES 一起构成存量兼容层。
     */
    private static final Set<String> SELF_EXACT_PATHS = new HashSet<>(Arrays.asList(
            "/user/getLoginData", "/user/changePassword", "/user/uploadHead",
            "/user/wechatSave", "/user/getBaseInfoCount",
            "/menu/getLoginMenu",
            "/sysCommon/getSystemResource", "/sysCommon/getDataCount"
    ));

    /**
     * [SEC-13] 自助端点前缀名单：这 7 个 Controller 全部是租客/房东自助业务
     * （申请、收藏、在租、房源、租金、消息），审批类端点的归属校验在 Controller 内部完成。
     * 新 Controller 不得再加进来——用注解声明授权级别。
     */
    private static final String[] SELF_PREFIXES = {
            "/applyRent/", "/applyView/", "/collection/", "/houseRenting/",
            "/houseResource/", "/rent/", "/message/"
    };

    @Value("${legacy.auth.enabled:true}")
    private boolean enabled;

    @Value("${legacy.auth.shadow:false}")
    private boolean shadow;

    @Value("${legacy.auth.enforce-reads:true}")
    private boolean enforceReads;

    @Resource
    private TokenBlacklistService tokenBlacklistService;

    @Resource
    private ClientIpResolver clientIpResolver;

    @Resource
    private UserDao userDao;

    /** 授权级别：注解解析结果，NONE 表示端点没有显式声明 */
    private enum Level {PUBLIC, USER, ADMIN, NONE}

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws IOException {
        if (!enabled) {
            return true;
        }
        // CORS 预检不带 token，必须放行，否则浏览器端所有跨域请求失败
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String path = request.getServletPath();
        if (path == null || path.isEmpty()) {
            return true;
        }
        Level level = resolveLevel(handler, path);
        if (level == Level.PUBLIC) {
            return true;
        }

        String token = resolveToken(request);
        String userId = TokenUtils.getUserId(token);
        if (userId == null || userId.isEmpty() || tokenBlacklistService.isRevoked(token)) {
            // [SEC-13] 兼容回退：enforce-reads=false 时匿名读操作放行（旧行为，仅灰度用）
            if (level == Level.NONE && !isWrite(path) && !enforceReads) {
                log.debug("[auth] 读接口匿名放行（legacy.auth.enforce-reads=false） path={}", path);
                return true;
            }
            if (shadow) {
                audit.warn("event=deny-unauth-shadow user=- ip={} method={} path={} result=allow(shadow)",
                        clientIp(request), request.getMethod(), path);
                return true;
            }
            audit.warn("event=deny-unauth user=- ip={} method={} path={} result=600",
                    clientIp(request), request.getMethod(), path);
            log.warn("[auth] 拒绝未登录访问：method={} path={} ip={}",
                    request.getMethod(), path, clientIp(request));
            writeUnauthorized(response);
            return false;
        }

        // 已登录：管理级 / 写操作才查库——既做角色校验，也做「初始口令强制改密」拦截。
        // 只读接口不查库，保持原有性能；改密接口本身必须放行，否则会锁死。
        boolean adminRequired = level == Level.ADMIN || isAdminOnly(path);
        User dbUser = (adminRequired || isWrite(path)) ? loadUser(userId) : null;
        if (dbUser != null && isDefaultPassword(dbUser) && !"/user/changePassword".equals(path)) {
            audit.warn("event=deny-must-change-password user={} ip={} method={} path={} result=601",
                    userId, clientIp(request), request.getMethod(), path);
            log.warn("[auth] 初始口令未修改，拒绝写操作/管理端点：userId={} path={}", userId, path);
            writeMustChangePassword(response);
            return false;
        }
        if (adminRequired) {
            if (!isAdmin(dbUser)) {
                audit.warn("event=deny-not-admin user={} ip={} method={} path={} result=403",
                        userId, clientIp(request), request.getMethod(), path);
                log.warn("[auth] 拒绝非管理员访问管理端点：userId={} path={}", userId, path);
                writeForbidden(response);
                return false;
            }
            return true;
        }
        if (level == Level.USER || level == Level.NONE && isSelfService(path)) {
            return true;
        }

        // [SEC-13] fail-closed：既无注解也不在兼容名单——默认拒绝
        if (shadow) {
            audit.warn("event=deny-unlisted-shadow user={} ip={} method={} path={} result=allow(shadow)",
                    userId, clientIp(request), request.getMethod(), path);
            return true;
        }
        audit.warn("event=deny-unlisted user={} ip={} method={} path={} result=403",
                userId, clientIp(request), request.getMethod(), path);
        log.warn("[auth] 端点未显式授权（fail-closed）：userId={} path={}", userId, path);
        writeForbidden(response);
        return false;
    }

    /**
     * 解析端点授权级别：方法注解 > 类注解 > 兼容名单（返回 NONE 交给名单判定）。
     * 非 HandlerMethod（静态资源、错误页等）返回 NONE——这类路径要么在名单里，要么本就不该过鉴权。
     */
    private Level resolveLevel(Object handler, String path) {
        if (handler instanceof HandlerMethod) {
            HandlerMethod hm = (HandlerMethod) handler;
            if (hm.hasMethodAnnotation(PublicApi.class) || isAnnotated(hm.getBeanType(), PublicApi.class)) {
                return Level.PUBLIC;
            }
            if (hm.hasMethodAnnotation(AdminApi.class) || isAnnotated(hm.getBeanType(), AdminApi.class)) {
                return Level.ADMIN;
            }
            if (hm.hasMethodAnnotation(UserApi.class) || isAnnotated(hm.getBeanType(), UserApi.class)) {
                return Level.USER;
            }
        }
        return isPublic(path) ? Level.PUBLIC : Level.NONE;
    }

    private boolean isAnnotated(Class<?> type, Class<? extends java.lang.annotation.Annotation> ann) {
        return type != null && type.isAnnotationPresent(ann);
    }

    private boolean isPublic(String path) {
        for (String prefix : PUBLIC_PATHS) {
            if (path.equals(prefix) || path.startsWith(prefix + "/")) {
                return true;
            }
        }
        return false;
    }

    private boolean isWrite(String path) {
        int idx = path.lastIndexOf('/');
        String action = idx >= 0 ? path.substring(idx + 1) : path;
        return WRITE_ACTIONS.contains(action.toLowerCase(Locale.ROOT));
    }

    /** [P1-07] 是否管理类端点（精确匹配，避免把 /user/getLoginData 这类自助接口误伤） */
    private boolean isAdminOnly(String path) {
        for (String adminPath : ADMIN_ONLY_PATHS) {
            if (path.equals(adminPath)) {
                return true;
            }
        }
        return false;
    }

    /** [SEC-13] 存量自助端点兼容名单判定 */
    private boolean isSelfService(String path) {
        if (SELF_EXACT_PATHS.contains(path)) {
            return true;
        }
        for (String prefix : SELF_PREFIXES) {
            if (path.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    /** [P1-07] 从库中取当前用户（写操作/管理端点才调用） */
    private User loadUser(String userId) {
        try {
            return userDao.get(userId);
        } catch (Exception e) {
            log.error("[auth] 用户查询失败，按非管理员/不拦截处理 userId={}", userId, e);
            return null;
        }
    }

    /** [P1-07] 存量为 sys_user.role 单值口径（2=超管） */
    private boolean isAdmin(User user) {
        return user != null && user.getRole() != null && user.getRole() == 2;
    }

    /**
     * [P0-01] 初始口令账号：must_change_password=1。
     * 只约束管理员——演示用的租客/房东种子账号没有改密 UI，强行拦截会让小程序端不可用。
     */
    private boolean isDefaultPassword(User user) {
        return user != null && user.getRole() != null && user.getRole() == 2
                && Integer.valueOf(1).equals(user.getMustChangePassword());
    }

    private void writeForbidden(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_OK);
        response.setCharacterEncoding("UTF-8");
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":403,\"data\":null,\"message\":\"无权访问该功能\",\"traceId\":\"" + TraceIds.get() + "\"}");
    }

    private String resolveToken(HttpServletRequest request) {
        String token = request.getHeader("token");
        if (token != null && !token.trim().isEmpty()) {
            return token.trim();
        }
        String auth = request.getHeader("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) {
            return auth.substring(7).trim();
        }
        return null;
    }

    private void writeUnauthorized(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_OK);
        response.setCharacterEncoding("UTF-8");
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":600,\"data\":null,\"message\":\"未登录或登录已过期\",\"traceId\":\"" + TraceIds.get() + "\"}");
    }

    /** [P0-01] 初始口令未修改：HTTP 200 + 601，前端按业务码引导到改密 */
    private void writeMustChangePassword(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_OK);
        response.setCharacterEncoding("UTF-8");
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":601,\"data\":null,\"message\":\"当前为初始口令，请先修改密码后再操作\",\"traceId\":\"" + TraceIds.get() + "\"}");
    }

    /** [SEC-08] 与登录限流同一口径：仅可信代理后才解析 XFF，直连伪造不生效 */
    private String clientIp(HttpServletRequest request) {
        return clientIpResolver.resolve(request);
    }
}
