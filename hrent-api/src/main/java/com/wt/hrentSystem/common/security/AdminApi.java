package com.wt.hrentSystem.common.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * [SEC-13] 显式声明「仅管理员（sys_user.role=2）可访问」的端点。
 * 非管理员访问返回 403；方法注解优先于类注解。
 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface AdminApi {
}
