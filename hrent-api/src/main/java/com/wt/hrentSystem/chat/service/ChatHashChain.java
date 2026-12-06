package com.wt.hrentSystem.chat.service;

import com.wt.hrentSystem.chat.entity.ChatMessage;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;

/**
 * 聊天证据哈希链。
 * <p>口径以契约为准（与审查文档 §7.1 伪代码 sha256(prev+self+content) 不同）：
 * <b>self_hash = SHA-256(prev_hash + senderId + content)</b>，十六进制小写 64 位。
 * 首条消息 prev_hash = {@link ChatMessage#GENESIS_HASH}（64 个 0）。
 * 差异记录见 docs/changes/chat-mvp.md「哈希口径差异」。
 */
public final class ChatHashChain {

    private ChatHashChain() {
    }

    /** SHA-256 十六进制小写 */
    public static String sha256Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest((input == null ? "" : input).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(bytes.length * 2);
            for (byte b : bytes) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            // JDK 必带 SHA-256；走不到这里
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    /** 计算一条消息的 self_hash（契约口径） */
    public static String computeSelfHash(String prevHash, String senderId, String content) {
        return sha256Hex((prevHash == null ? "" : prevHash)
                + (senderId == null ? "" : senderId)
                + (content == null ? "" : content));
    }

    /**
     * 校验会话哈希链。
     *
     * @param messages 按 (create_time,id) 升序的全量消息
     * @return 被篡改记录 id 列表（空 = 链完整）；判定规则：
     * ① prev_hash 必须等于上一条 self_hash（首条必须等于 GENESIS_HASH）；
     * ② self_hash 必须等于按契约口径重算值。
     */
    public static List<String> verify(List<ChatMessage> messages) {
        List<String> tampered = new ArrayList<>();
        String expectedPrev = ChatMessage.GENESIS_HASH;
        if (messages == null) {
            return tampered;
        }
        for (ChatMessage m : messages) {
            String recomputed = computeSelfHash(m.getPrevHash(), m.getSenderId(), m.getContent());
            boolean linkBroken = m.getPrevHash() == null || !m.getPrevHash().equals(expectedPrev);
            boolean hashBroken = m.getSelfHash() == null || !m.getSelfHash().equals(recomputed);
            if (linkBroken || hashBroken) {
                tampered.add(m.getId());
                // 断链后从被改记录的（存储的）self_hash 继续，尽量标出后续被牵连记录
                expectedPrev = m.getSelfHash() == null ? m.getPrevHash() : m.getSelfHash();
            } else {
                expectedPrev = m.getSelfHash();
            }
        }
        return tampered;
    }
}
