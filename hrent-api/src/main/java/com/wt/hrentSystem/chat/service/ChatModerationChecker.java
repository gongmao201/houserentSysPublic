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
            // 诈骗/违规交易
            "刷单返利", "代开发票", "办假证", "私下转账", "绕过监管", "杀猪盘",
            // 线下引流/黑产
            "上门特殊服务", "色情服务", "毒品交易", "枪支买卖",
    };

    /** 疑似手机号（11 位大陆手机号，边界排除更长数字串） */
    private static final Pattern PHONE = Pattern.compile("(?<!\\d)1[3-9]\\d{9}(?!\\d)");
    /** 疑似 QQ 号（带 qq/扣扣 提示词时才命中，降低误伤） */
    private static final Pattern QQ = Pattern.compile("(?i)(qq|扣扣|q q)[\\s:：]*[1-9]\\d{4,10}");
    /** 疑似微信引流 */
    private static final Pattern WECHAT = Pattern.compile("(?i)(微信|vx|weixin|wei xin)[\\s:：]*[a-zA-Z0-9_-]{5,20}");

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
        // ① 聊天 DFA 词库
        List<String> words = matchWords(content);
        if (!words.isEmpty()) {
            reasons.add("敏感词:" + String.join(",", words));
        }
        // ② AiGuardrail 平台红线词库兜底（scan 为私有，只取布尔）
        if (aiGuardrail != null && aiGuardrail.isHit(content) && words.isEmpty()) {
            reasons.add("敏感词:平台红线词库");
        }
        // ③ 联系方式兜底（租房诈骗常见「转线下」引流）
        Matcher phone = PHONE.matcher(content);
        if (phone.find()) {
            reasons.add("疑似手机号");
        }
        if (QQ.matcher(content).find()) {
            reasons.add("疑似QQ号");
        }
        if (WECHAT.matcher(content).find()) {
            reasons.add("疑似微信号");
        }
        if (reasons.isEmpty()) {
            return new FlagResult(false, null);
        }
        String reason = String.join(";", reasons);
        return new FlagResult(true, reason.length() > 255 ? reason.substring(0, 255) : reason);
    }
}
