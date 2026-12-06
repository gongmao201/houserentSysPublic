package com.wt.hrentSystem.chat;

import com.wt.hrentSystem.ai.llm.AiGuardrail;
import com.wt.hrentSystem.chat.service.ChatModerationChecker;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/**
 * [CHAT] 聊天审核单测：DFA 敏感词 + 联系方式兜底。命中只标记不拦截。
 */
public class ChatModerationCheckerTest {

    private ChatModerationChecker checker;

    @BeforeEach
    public void setUp() {
        checker = new ChatModerationChecker(mock(AiGuardrail.class));
    }

    @Test
    public void cleanTextNotFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("请问这套房子还在吗？周末可以看房。");
        assertFalse(r.isFlagged());
    }

    @Test
    public void dfaWordFlaggedWithReason() {
        ChatModerationChecker.FlagResult r = checker.scan("来做刷单返利，日入五百");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("敏感词"));
        assertTrue(r.getReason().contains("刷单返利"));
    }

    @Test
    public void phoneFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("详谈 13812345678");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似手机号"));
    }

    @Test
    public void longDigitStringNotPhone() {
        // 12 位以上数字串不按手机号处理（边界）
        ChatModerationChecker.FlagResult r = checker.scan("订单号 138123456789012");
        assertFalse(r.isFlagged());
    }

    @Test
    public void wechatContactFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("加微信 abc123456 转线下聊");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似微信号"));
    }

    @Test
    public void qqContactFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("qq 12345678 联系我");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似QQ号"));
    }

    @Test
    public void emptyTextSafe() {
        assertFalse(checker.scan(null).isFlagged());
        assertFalse(checker.scan("").isFlagged());
    }

    // ---------- [P1] 归一化：插空格/符号/全角/拼音不应绕过 ----------

    @Test
    public void spaceSeparatedWordFlagged() {
        assertTrue(checker.scan("你个傻 逼").isFlagged());
    }

    @Test
    public void symbolSeparatedWordFlagged() {
        assertTrue(checker.scan("傻*逼").isFlagged());
    }

    @Test
    public void separatedScamPhraseFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("刷 单 返 利，日结");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("刷单返利"));
    }

    @Test
    public void pinyinVariantFlagged() {
        assertTrue(checker.scan("sabi 一个").isFlagged());
    }

    @Test
    public void fullWidthPhoneFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("电话１３８１２３４５６７８");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似手机号"));
    }

    @Test
    public void separatedPhoneFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("1-3-8-1234-5678");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似手机号"));
    }

    @Test
    public void addWechatWithDigitsFlagged() {
        ChatModerationChecker.FlagResult r = checker.scan("加V 12345 聊");
        assertTrue(r.isFlagged());
        assertTrue(r.getReason().contains("疑似微信"));
    }
}
