package com.wt.hrentSystem.common.util;

/**
 * [P2-05] 列表展示用的字段拼装工具。
 * 目的：申请列表原来直接展示 applyUserId / houseId 这类裸 UUID，
 * 这里统一生成「姓名 + 脱敏手机号 + 房源地址」等可读信息。
 */
public class DisplayUtils {

    private DisplayUtils() {
    }

    /**
     * 拼接房源地址：省 + 市 + 区 + 详细地址，跳过空段。
     */
    public static String houseAddress(String province, String city, String county, String address) {
        StringBuilder sb = new StringBuilder();
        append(sb, province);
        append(sb, city);
        append(sb, county);
        append(sb, address);
        return sb.toString();
    }

    /**
     * 申请人展示名：优先姓名，其次登录名，都没有时返回空串（由调用方决定是否回退展示 id）。
     */
    public static String userName(String name, String loginName) {
        if (name != null && !name.trim().isEmpty()) {
            return name.trim();
        }
        if (loginName != null && !loginName.trim().isEmpty()) {
            return loginName.trim();
        }
        return "";
    }

    private static void append(StringBuilder sb, String part) {
        if (part != null && !part.trim().isEmpty()) {
            sb.append(part.trim());
        }
    }
}
