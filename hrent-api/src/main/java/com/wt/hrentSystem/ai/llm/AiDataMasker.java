package com.wt.hrentSystem.ai.llm;

import org.springframework.stereotype.Component;

/**
 * 送模型前的数据脱敏。原则：只送业务所需最小字段，手机号/身份证/邮箱/详细门牌不进 prompt。
 */
@Component
public class AiDataMasker {

    private static final String PHONE = "(?<!\\d)(1[3-9]\\d)\\d{4}(\\d{4})(?!\\d)";
    private static final String ID_CARD = "(?<!\\d)(\\d{3})\\d{11}(\\d{4})(?!\\d)";
    private static final String EMAIL = "([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\\.[A-Za-z]{2,})";

    public String mask(String text) {
        if (text == null) {
            return null;
        }
        String s = text.replaceAll(PHONE, "$1****$2");
        s = s.replaceAll(ID_CARD, "$1**********$2");
        s = s.replaceAll(EMAIL, "$1***$2");
        return s;
    }

    /**姓名只保留姓，降低可识别性 */
    public String maskName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "租客";
        }
        String s = name.trim();
        return s.length() <= 1 ? s : s.substring(0, 1) + "**";
    }

    /**地址只保留到小区/道路，去掉具体门牌号 */
    public String maskAddress(String address) {
        if (address == null) {
            return "";
        }
        return address.replaceAll("\\d+\\s*(室|号|栋|单元|楼|层)", "").trim();
    }

    /**截断，避免把长文本整段送模型 */
    public String shortText(String text, int max) {
        if (text == null) {
            return "";
        }
        String s = mask(text).replace('\u0000', ' ').trim();
        return s.length() <= max ? s : s.substring(0, max);
    }
}
