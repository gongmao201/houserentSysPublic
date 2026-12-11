package com.wt.hrentSystem.common.util;

import com.wt.hrentSystem.common.entity.User;

/**
 * 敏感字段脱敏工具（docs/46 P0-3）。
 * 只用于响应展示，不改变数据库存储；需要完整值的场景（本人资料、管理员编辑）走显式分支。
 */
public final class SensitiveUtils {

    private SensitiveUtils() {
    }

    /**
     * 手机号脱敏：138****8000。非 11 位时保留首尾，避免把空值/短号直接暴露。
     */
    public static String maskMobile(String mobile) {
        if (mobile == null) {
            return null;
        }
        String value = mobile.trim();
        if (value.isEmpty()) {
            return value;
        }
        if (value.length() == 11) {
            return value.substring(0, 3) + "****" + value.substring(7);
        }
        if (value.length() >= 7) {
            return value.substring(0, 3) + "****" + value.substring(value.length() - 2);
        }
        if (value.length() <= 2) {
            return "**";
        }
        return value.charAt(0) + "**";
    }

    /**
     * 邮箱脱敏：li****man@example.com（保留首 2 位与 @ 后域名）。
     *
     * <p>补齐动机：项目此前只对手机号做掩码，{@code user/get} 在非本人 / 非管理员分支里
     * 邮箱仍整串下发。演示库邮箱为空所以未暴露，一旦运营填入真实邮箱即成明文 PII，
     * 与「同一产品只有一套脱敏口径」的原则冲突。</p>
     */
    public static String maskEmail(String email) {
        if (email == null) {
            return null;
        }
        String value = email.trim();
        if (value.isEmpty()) {
            return value;
        }
        int at = value.indexOf('@');
        //不含 @ 的脏数据按通用规则处理，避免把整串直接返回
        if (at <= 0) {
            return maskMobile(value);
        }
        String local = value.substring(0, at);
        String domain = value.substring(at);
        if (local.length() <= 2) {
            return local.charAt(0) + "****" + domain;
        }
        return local.substring(0, 2) + "****" + local.substring(local.length() - 1) + domain;
    }

    /**
     * 统一处理一个 User 展示体上的敏感字段（手机号 + 邮箱）。
     * 新增脱敏字段只需要改这里，避免调用点各自挑字段导致口径漂移。
     */
    public static void maskContact(User user) {
        if (user == null) {
            return;
        }
        user.setMobile(maskMobile(user.getMobile()));
        user.setEmail(maskEmail(user.getEmail()));
    }
}
