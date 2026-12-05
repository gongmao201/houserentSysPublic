package com.wt.hrentSystem.common.util;

/**
 * [P1-04] 存量上传接口与 v2 文件服务的路径口径适配。
 *
 * v2 的 FileService 返回 `/images/xxx.jpg`（对应 WebMvcConfig 的 /images/** 映射）；
 * 而存量前端（hrent-web 的 config.js、小程序 fmtImg）统一用 `picLocal + url` 拼地址，
 * picLocal 已经是 `.../hrent/images`。因此存量接口必须返回「相对 /images 的路径」，
 * 否则会出现 `/hrent/images/images/xxx.jpg` 这种重复前缀。
 */
public final class LegacyUploadPaths {

    private static final String V2_PREFIX = "/images";

    private LegacyUploadPaths() {
    }

    /** `/images/a/b.jpg` -> `/a/b.jpg`；非预期前缀原样返回 */
    public static String toLegacy(String v2Url) {
        if (v2Url == null) {
            return null;
        }
        String url = v2Url.trim();
        if (url.startsWith(V2_PREFIX + "/")) {
            return url.substring(V2_PREFIX.length());
        }
        return url;
    }
}
