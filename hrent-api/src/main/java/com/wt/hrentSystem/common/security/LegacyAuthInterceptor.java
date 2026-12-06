package com.wt.hrentSystem.common.security;

import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.TokenBlacklistService;
import com.wt.hrentSystem.common.util.TokenUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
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
 * 存量接口（14 个 Controller / 103 个端点）统一鉴权。
 *
 * 背景：改造前 UserUtils 在无 token 时回退 admin(id=1)，等于任何人可读写管理员数据。
 * v2 由 V2Context 严格校验，存量接口原先没有任何拦截 —— 本类补上这一层。
 *
 * 规则：
 *   1. 公开端点（登录/注册/微信匿名浏览/字典/静态/健康）直接放行；
 *   2. 其余端点必须携带有效 token（header `token` 或 `Authorization: Bearer`），且未被吊销；
 *   3. 未登录时：写操作默认 600；读操作由 legacy.auth.enforce-reads 控制（默认 true，全量拦截）；
 *   4. legacy.auth.shadow=true 时只记日志不阻断，用于上线前灰度观察；
 *   5. 返回 HTTP 200 + code=600，沿用存量前端约定（core.js / api.js 均按 body.code 跳登录）。
 *
 * 注意：存量 Controller 大量使用 @RequestMapping（GET/POST 均可），因此不能按 HTTP 方法判断读写，
 * 只能按路径最后一段的动作名判断。
 */
@Component
public class LegacyAuthInterceptor implements HandlerInterceptor {

    private static final Logger log = LoggerFactory.getLogger(LegacyAuthInterceptor.class);

    /** 公开端点：前缀匹配（不含 context-path） */
    private static final String[] PUBLIC_PATHS = {
            "/user/login",
            "/user/loginJson",
            "/user/register",
            "/wechat/login",
            // [P0-05] /wechat/loginByOpenId 已删除（凭 openId 即可签发任意用户 token）
            "/wechat/getUserNumber",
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
     */
    private static final String[] ADMIN_ONLY_PATHS = {
            "/user/findPage", "/user/findAll", "/user/delete", "/user/changeRole",
            "/menu/get", "/menu/findPage", "/menu/findAll", "/menu/save", "/menu/delete",
            "/menu/findRoleMenu", "/menu/keepRoleMenu",
            "/dict/get", "/dict/findPage", "/dict/save", "/dict/delete",
            "/pic/findPage", "/pic/save", "/pic/delete", "/pic/uploadPic",
            "/tag/save", "/tag/delete", "/tag/get", "/tag/findPage"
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
        if (path == null || path.isEmpty() || isPublic(path)) {
            return true;
        }
        String token = resolveToken(request);
        String userId = TokenUtils.getUserId(token);
        if (userId != null && !userId.isEmpty() && !tokenBlacklistService.isRevoked(token)) {
            // [P1-07][P0-01] 写操作 / 管理端点才查库：既做角色校验，也做「初始口令强制改密」拦截。
            // 只读接口不查库，保持原有性能；改密接口本身必须放行，否则会锁死。
            if (isAdminOnly(path) || isWrite(path)) {
                User dbUser = loadUser(userId);
                if (dbUser != null && isDefaultPassword(dbUser)
                        && !"/user/changePassword".equals(path)) {
                    log.warn("[auth] 初始口令未修改，拒绝写操作/管理端点：userId={} path={}", userId, path);
                    writeMustChangePassword(response);
                    return false;
                }
                if (isAdminOnly(path) && !isAdmin(dbUser)) {
                    log.warn("[auth] 拒绝非管理员访问管理端点：userId={} path={}", userId, path);
                    writeForbidden(response);
                    return false;
                }
            }
            return true;
        }

        boolean write = isWrite(path);
        if (!write && !enforceReads) {
            log.debug("[auth] 读接口匿名放行（legacy.auth.enforce-reads=false） path={}", path);
            return true;
        }
        if (shadow) {
            log.warn("[auth-shadow] 本应拒绝：method={} path={} ip={}",
                    request.getMethod(), path, clientIp(request));
            return true;
        }
        log.warn("[auth] 拒绝未登录访问：method={} path={} ip={}",
                request.getMethod(), path, clientIp(request));
        writeUnauthorized(response);
        return false;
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

    /** [P1-07] 是否管理类端点（精确匹配，避免把 /user/get 这类自助接口误伤） */
    private boolean isAdminOnly(String path) {
        for (String adminPath : ADMIN_ONLY_PATHS) {
            if (path.equals(adminPath)) {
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
        response.getWriter().write("{\"code\":\"403\",\"data\":null,\"message\":\"无权访问该功能\"}");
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
        response.getWriter().write("{\"code\":\"600\",\"data\":null,\"message\":\"未登录或登录已过期\"}");
    }

    /** [P0-01] 初始口令未修改：HTTP 200 + 601，前端按业务码引导到改密 */
    private void writeMustChangePassword(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_OK);
        response.setCharacterEncoding("UTF-8");
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write("{\"code\":\"601\",\"data\":null,\"message\":\"当前为初始口令，请先修改密码后再操作\"}");
    }

    /** [SEC-08] 与登录限流同一口径：仅可信代理后才解析 XFF，直连伪造不生效 */
    private String clientIp(HttpServletRequest request) {
        return clientIpResolver.resolve(request);
    }
}
