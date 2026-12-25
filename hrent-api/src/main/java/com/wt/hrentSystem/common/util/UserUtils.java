package com.wt.hrentSystem.common.util;

import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.TokenBlacklistService;
import org.springframework.stereotype.Component;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;

/**
 * 当前登录用户工具（Spring Bean）。
 *
 * 安全约束（docs/46 P0-1）：无 token / token 无效时不再回退管理员（原 id=1 兜底已移除）。
 * 未登录返回「匿名用户」（id 为空、role=0）：
 *   - BaseEntity.preInsert/preUpdate 只在 id 非空时写 createBy，不会伪造创建人；
 *   - 列表/统计按空 userId 查询自然为空，不会泄漏管理员数据；
 *   - 真正的写接口由 LegacyAuthInterceptor 在进入 Controller 前拦截并返回 600。
 *
 * DEFAULT_USER_ID 仅保留给系统内部写操作（如微信首次登录建号时的 createBy），
 * 不代表任何请求可以不登录就获得管理员身份。
 */
@Component
public class UserUtils {

    /** 系统账号 id（种子数据超级管理员）：只用于系统内部审计字段，禁止作为未登录兜底 */
    public static final String DEFAULT_USER_ID = "1";

    private static final String ANONYMOUS_NAME = "匿名用户";

    @Resource
    private UserDao userDao;

    @Resource
    private TokenBlacklistService tokenBlacklistService;

    /**
     * 获取当前请求的登录用户；未登录返回匿名用户（id 为空），绝不提权。
     */
    public User getUser(HttpServletRequest request) {
        String token = resolveToken(request);
        String userId = TokenUtils.getUserId(token);
        if (userId == null || userId.isEmpty()) {
            return anonymous();
        }
        // 已退出的 token 即使签名有效也不能继续使用。
        // [A-S4] 口径修正：用户级吊销以 sys_user.token_revoked_at（DB）为事实源，Redis 挂了也会回落查库（SEC-12）；
        // 只有「单次登出的 token 名单」依赖 Redis，Redis 不可用时由 TokenBlacklistService 的进程内兜底名单接住，
        // 不再是从前的「读不到就放行」。
        if (tokenBlacklistService.isRevoked(token)) {
            return anonymous();
        }
        User user = userDao.get(userId);
        return user == null ? anonymous() : user;
    }

    /**
     * 是否已登录（用于需要区分匿名与登录态的存量接口）。
     */
    public boolean isAuthenticated(HttpServletRequest request) {
        String token = resolveToken(request);
        String userId = TokenUtils.getUserId(token);
        return userId != null && !userId.isEmpty() && !tokenBlacklistService.isRevoked(token);
    }

    /**
     * 是否管理员（存量 sys_user.role=2 口径，与 V2Context.isAdmin 一致）。
     */
    public boolean isAdmin(User user) {
        return user != null && user.getRole() != null && user.getRole() == 2;
    }

    private User anonymous() {
        User user = new User();
        user.setId("");
        user.setRole(0);
        user.setName(ANONYMOUS_NAME);
        return user;
    }

    private String resolveToken(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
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
}
