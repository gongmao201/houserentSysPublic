package com.wt.hrentSystem.common.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * [SEC-13] 显式声明「匿名可访问」的端点。
 *
 * 授权模型为 fail-closed：LegacyAuthInterceptor 只放行
 * ① 带本注解的端点、② 带 @UserApi/@AdminApi 的端点、③ 兼容名单内的存量路径。
 * 三者都不命中的新端点一律 403（未登录 600）——忘记标注会立刻暴露，而不是悄悄裸奔。
 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface PublicApi {
}
