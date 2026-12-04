package com.wt.hrentSystem.common.util;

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
}
