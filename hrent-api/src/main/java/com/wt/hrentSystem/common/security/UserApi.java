package com.wt.hrentSystem.common.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * [SEC-13] 显式声明「任意登录用户可访问」的端点（角色无关，写操作仍受初始口令拦截约束）。
 * 与 @AdminApi 的区别只在于不校验 role=2；数据归属校验仍由业务层负责。
 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface UserApi {
}
