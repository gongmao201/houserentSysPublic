package com.wt.hrentSystem.chat;

import com.wt.hrentSystem.chat.entity.ChatMessage;
import com.wt.hrentSystem.chat.service.ChatHashChain;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * [CHAT] 哈希链口径与篡改检测单测。
 * 口径（契约为准，非审查文档 §7.1 伪代码）：self_hash = SHA-256(prev_hash + senderId + content)。
 */
public class ChatHashChainTest {

    private ChatMessage msg(String id, String prev, String sender, String content, String self) {
        ChatMessage m = new ChatMessage();
        m.setId(id);
        m.setPrevHash(prev);
        m.setSenderId(sender);
        m.setContent(content);
        m.setSelfHash(self);
        return m;
    }

    /** 构造一条按口径自洽的消息 */
    private ChatMessage build(String id, String prev, String sender, String content) {
        String self = ChatHashChain.computeSelfHash(prev, sender, content);
        return msg(id, prev, sender, content, self);
    }

    @Test
    public void selfHashIsSha256OfPrevPlusSenderPlusContent() {
        // 手工独立计算：SHA-256("abc") = ba7816bf...（先验证 hex 编码正确）
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
                ChatHashChain.sha256Hex("abc"));
        // 口径：prev + senderId + content 直接拼接
        String expected = ChatHashChain.sha256Hex(ChatMessage.GENESIS_HASH + "user1" + "hello");
        assertEquals(expected, ChatHashChain.computeSelfHash(ChatMessage.GENESIS_HASH, "user1", "hello"));
    }

    @Test
    public void intactChainVerifiesOk() {
        List<ChatMessage> chain = new ArrayList<>();
        chain.add(build("m1", ChatMessage.GENESIS_HASH, "user1", "第一条"));
        chain.add(build("m2", chain.get(0).getSelfHash(), "user2", "第二条"));
        chain.add(build("m3", chain.get(1).getSelfHash(), "user1", "第三条"));
        assertTrue(ChatHashChain.verify(chain).isEmpty());
    }

    @Test
    public void tamperedContentIsDetected() {
        List<ChatMessage> chain = new ArrayList<>();
        chain.add(build("m1", ChatMessage.GENESIS_HASH, "user1", "第一条"));
        chain.add(build("m2", chain.get(0).getSelfHash(), "user2", "第二条"));
        chain.add(build("m3", chain.get(1).getSelfHash(), "user1", "第三条"));
        // 手工改库：篡改 m2 正文
        chain.get(1).setContent("第二条（被改）");
        List<String> tampered = ChatHashChain.verify(chain);
        assertEquals(1, tampered.size());
        assertEquals("m2", tampered.get(0));
    }

    @Test
    public void brokenPrevLinkIsDetected() {
        List<ChatMessage> chain = new ArrayList<>();
        chain.add(build("m1", ChatMessage.GENESIS_HASH, "user1", "第一条"));
        chain.add(build("m2", chain.get(0).getSelfHash(), "user2", "第二条"));
        chain.add(build("m3", chain.get(1).getSelfHash(), "user1", "第三条"));
        // 手工改库：改 m3 的 prev_hash（链断）
        chain.get(2).setPrevHash(ChatMessage.GENESIS_HASH);
        List<String> tampered = ChatHashChain.verify(chain);
        assertEquals(1, tampered.size());
        assertEquals("m3", tampered.get(0));
    }

    @Test
    public void genesisMustBeZeroHash() {
        List<ChatMessage> chain = new ArrayList<>();
        // 首条 prev_hash 不是 64 个 0 → 篡改
        chain.add(build("m1", "1111111111111111111111111111111111111111111111111111111111111111", "user1", "第一条"));
        List<String> tampered = ChatHashChain.verify(chain);
        assertEquals(1, tampered.size());
        assertEquals("m1", tampered.get(0));
    }
}
