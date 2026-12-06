package com.wt.hrentSystem.common.security;

import com.wt.hrentSystem.common.dao.UserDao;
import com.wt.hrentSystem.common.entity.User;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

import javax.annotation.Resource;

/**
 * [P0-01] 启动自检：演示管理员口令（123456 / V1 占位口令）仍在用时给出高亮告警。
 *
 * 为什么需要：
 *   V11 为了让空库开箱可登录，把 admin 口令重置为 123456；代码层已通过
 *   must_change_password 强制管理员先改密，但运维可能直接改库清标记绕过。
 *   这里在启动时把风险显式打出来，并支持 fail-fast 开关。
 *
 * 配置：
 *   hrent.security.reject-default-admin=true → 检测到默认口令直接拒绝启动（生产建议开启）
 *   默认 false：本地演示/一键启动不被阻断，但日志会持续告警。
 */
@Component
public class AdminCredentialGuard implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminCredentialGuard.class);

    /** MD5('123456')，与 V11/V20 保持一致 */
    private static final String DEFAULT_MD5 = "e10adc3949ba59abbe56e057f20f883e";
    /** V1 的 32 个 0 占位口令 */
    private static final String PLACEHOLDER_MD5 = "00000000000000000000000000000000";

    @Resource
    private UserDao userDao;

    @Value("${hrent.security.reject-default-admin:false}")
    private boolean rejectDefaultAdmin;

    @Override
    public void run(ApplicationArguments args) {
        boolean risky;
        try {
            User query = new User();
            query.setLoginName("admin");
            User admin = userDao.getByEntity(query);
            risky = admin != null && admin.getRole() != null && admin.getRole() == 2
                    && (DEFAULT_MD5.equalsIgnoreCase(admin.getPassword())
                    || PLACEHOLDER_MD5.equalsIgnoreCase(admin.getPassword()));
        } catch (Exception e) {
            // 启动阶段数据库可能尚未就绪（如容器编排），不因此阻断启动，只记录
            log.warn("[security] 管理员口令自检跳过（查询失败）：{}", e.getMessage());
            return;
        }

        if (!risky) {
            log.info("[security] 管理员口令自检通过：未使用演示口令");
            return;
        }

        String message = "检测到 admin 仍在使用演示口令（123456）。"
                + "代码层已强制管理员首次登录改密（must_change_password=1），"
                + "对外部署前仍必须手工改密，并设置 HRENT_REJECT_DEFAULT_ADMIN=true 让本自检 fail-fast。";
        if (rejectDefaultAdmin) {
            log.error("[security] {}（已配置拒绝启动）", message);
            throw new IllegalStateException(message);
        }
        log.error("[security] ⚠ {}", message);
    }
}
