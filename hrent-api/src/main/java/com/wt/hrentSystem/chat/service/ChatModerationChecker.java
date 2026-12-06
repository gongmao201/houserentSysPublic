package com.wt.hrentSystem.chat.service;

import com.wt.hrentSystem.ai.llm.AiGuardrail;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 聊天文本审核：本地 DFA 敏感词（聊天词库 + AiGuardrail 兜底）+ 联系方式正则。
 * 策略：命中仍入库，只打标记（is_flagged + flag_reason + moderation_status=REVIEW），
 * 由接收方占位展示 + 管理端队列处理——不拦发、不改写原文（证据留存）。
 */
@Component
public class ChatModerationChecker {

    /** 聊天场景词库（辱骂/诈骗/引流，演示级；可 registerWords 扩充） */
    private static final String[] CHAT_WORDS = {
            // 辱骂恐吓
            "傻逼", "去死", "打死你", "弄死你",
            // 拼音/谐音变体（原文含空格/符号时先归一化，见 normalize）
            "sabi", "shabi", "shabiwan", "nmsl",
            // 诈骗/违规交易
            "刷单返利", "代开发票", "办假证", "私下转账", "绕过监管", "杀猪盘",
            "shuadanfanli", "daokaipiao", "banjiazheng", "sisizhuanzhang",
            // 线下引流/黑产
            "上门特殊服务", "色情服务", "毒品交易", "枪支买卖",
    };

    /**
     * 绕过面归一化：全角折叠 + 去空白/零宽字符/常见分隔符 + 小写。
     * 目的：让「傻 逼」「傻*逼」「刷-单-返-利」「１ ３ ８…」与原文命中同一套规则。
     * 只用于检测，不改写入库原文（证据留存）。
     */
    private static final String SEPARATORS =
            "*_-~|/\\+#@,，。、;；:：'\"!！?？()（）[]【】{}<>《》+=%&^$`";

    /** 疑似手机号（11 位大陆手机号，边界排除更长数字串） */
    private static final Pattern PHONE = Pattern.compile("(?<!\\d)1[3-9]\\d{9}(?!\\d)");
    /** 疑似 QQ 号（带 qq/扣扣 提示词时才命中，降低误伤；归一化后空格已去除） */
    private static final Pattern QQ = Pattern.compile("(?i)(qq|扣扣)[1-9]\\d{4,10}");
    /** 疑似微信引流（归一化后分隔符已去除，冒号/空格可选） */
    private static final Pattern WECHAT = Pattern.compile("(?i)(微信|vx|weixin|weixinhao)[a-zA-Z0-9_-]{5,20}");
    /** 「加V/加微」类引流话术（要求后接 5 位以上账号，降低「参加VIP」类误伤） */
    private static final Pattern WECHAT_ADD =
            Pattern.compile("(加|➕)(v|vx|微|薇|威信)([a-z0-9_-]{5,20}|\\d{5,})");

    public static final class FlagResult {
        private final boolean flagged;
        private final String reason;

        FlagResult(boolean flagged, String reason) {
            this.flagged = flagged;
            this.reason = reason;
        }

        public boolean isFlagged() {
            return flagged;
        }

        public String getReason() {
            return reason;
        }
    }

    /** DFA 节点 */
    private static final class Node {
        final Map<Character, Node> children = new HashMap<>();
        boolean end;
        String word;
    }

    private final Node root = new Node();
    private final AiGuardrail aiGuardrail;

    public ChatModerationChecker(AiGuardrail aiGuardrail) {
        this.aiGuardrail = aiGuardrail;
        registerWords(CHAT_WORDS);
    }

    /** 运行时补充敏感词 */
    public final synchronized void registerWords(String... words) {
        for (String w : words) {
            if (w == null || w.isEmpty()) {
                continue;
            }
            Node cur = root;
            for (int i = 0; i < w.length(); i++) {
                cur = cur.children.computeIfAbsent(w.charAt(i), k -> new Node());
            }
            cur.end = true;
            cur.word = w;
        }
    }

    /** DFA 匹配出的词列表 */
    List<String> matchWords(String content) {
        List<String> matched = new ArrayList<>();
        if (content == null || content.isEmpty()) {
            return matched;
        }
        for (int i = 0; i < content.length(); i++) {
            Node cur = root;
            for (int j = i; j < content.length(); j++) {
                cur = cur.children.get(content.charAt(j));
                if (cur == null) {
                    break;
                }
                if (cur.end && cur.word != null && !matched.contains(cur.word)) {
                    matched.add(cur.word);
                }
            }
        }
        return matched;
    }

    /** 扫描一段聊天文本 */
    public FlagResult scan(String content) {
        List<String> reasons = new ArrayList<>();
        if (content == null || content.isEmpty()) {
            return new FlagResult(false, null);
        }
        // 归一化副本：去空白/分隔符/全角折叠后再匹配，堵住「插空格/符号」绕过
        String normalized = normalize(content);
        // ① 聊天 DFA 词库
        List<String> words = matchWords(normalized);
        if (!words.isEmpty()) {
            reasons.add("敏感词:" + String.join(",", words));
        }
        // ② AiGuardrail 平台红线词库兜底（scan 为私有，只取布尔）
        if (aiGuardrail != null && aiGuardrail.isHit(normalized) && words.isEmpty()) {
            reasons.add("敏感词:平台红线词库");
        }
        // ③ 联系方式兜底（租房诈骗常见「转线下」引流）；同样用归一化副本
        Matcher phone = PHONE.matcher(normalized);
        if (phone.find()) {
            reasons.add("疑似手机号");
        }
        if (QQ.matcher(normalized).find()) {
            reasons.add("疑似QQ号");
        }
        if (WECHAT.matcher(normalized).find()) {
            reasons.add("疑似微信号");
        }
        if (WECHAT_ADD.matcher(normalized).find()) {
            reasons.add("疑似微信引流话术");
        }
        if (reasons.isEmpty()) {
            return new FlagResult(false, null);
        }
        String reason = String.join(";", reasons);
        return new FlagResult(true, reason.length() > 255 ? reason.substring(0, 255) : reason);
    }

    /**
     * 检测用归一化（不改原文）：
     * 全角字符折叠为半角、去掉空白/零宽字符/常见分隔符、统一小写。
     */
    static String normalize(String raw) {
        if (raw == null || raw.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            // 零宽字符与 BOM
            if (c == '\u200B' || c == '\u200C' || c == '\u200D' || c == '\uFEFF') {
                continue;
            }
            // 全角空格 / 各类空白
            if (c == '\u3000' || Character.isWhitespace(c) || Character.isSpaceChar(c)) {
                continue;
            }
            // 全角 ASCII（！到 ～）折叠为半角
            if (c >= '\uFF01' && c <= '\uFF5E') {
                c = (char) (c - 0xFEE0);
            }
            if (SEPARATORS.indexOf(c) >= 0) {
                continue;
            }
            sb.append(Character.toLowerCase(c));
        }
        return sb.toString();
    }
}
