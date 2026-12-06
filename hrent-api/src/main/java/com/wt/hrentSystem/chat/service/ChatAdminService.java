package com.wt.hrentSystem.chat.service;

import com.wt.hrentSystem.api.v2.ApiCodes;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.chat.dao.ChatMessageDao;
import com.wt.hrentSystem.chat.dao.ConversationDao;
import com.wt.hrentSystem.chat.entity.ChatMessage;
import com.wt.hrentSystem.chat.entity.Conversation;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 管理端：纠纷队列（命中消息 ±5 上下文）、哈希链校验、警告/禁言/解禁/关闭。
 * 管理员看原文（不占位）；状态迁移走乐观锁 version，冲突 409。
 */
@Service
public class ChatAdminService {

    public static final int CONTEXT_SIZE = 5;

    @Resource
    private ChatService chatService;

    @Resource
    private ConversationDao conversationDao;

    @Resource
    private ChatMessageDao chatMessageDao;

    /** 纠纷队列：被标记消息倒序 + 每条 ±5 条上下文 + 会话摘要 */
    public Map<String, Object> disputes(Integer page, Integer pageSize) {
        chatService.ensureEnabled();
        int pageNo = page == null || page < 1 ? 1 : page;
        int size = pageSize == null || pageSize < 1 ? 10 : Math.min(pageSize, 50);
        int offset = (pageNo - 1) * size;
        List<ChatMessage> flagged = chatMessageDao.findFlagged(offset, size);
        int count = chatMessageDao.countFlagged();

        List<Map<String, Object>> list = new ArrayList<>();
        for (ChatMessage m : flagged) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("message", chatService.toMessageView(m, null, true));
            item.put("contextBefore", context(m, true));
            item.put("contextAfter", context(m, false));
            Conversation conv = conversationDao.get(m.getConversationId());
            item.put("conversation", conv == null ? null : chatService.toView(conv));
            list.add(item);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("count", count);
        result.put("pageNo", pageNo);
        result.put("pageSize", size);
        return result;
    }

    /**
     * 哈希链校验：逐条按契约口径重算 self_hash，并校验 prev_hash 链接。
     * 任何被改动的记录标记 TAMPERED，返回被改记录 id 列表。
     */
    public Map<String, Object> verify(String convId) {
        chatService.ensureEnabled();
        Conversation conv = conversationDao.get(convId);
        if (conv == null) {
            throw ApiException.notFound("会话不存在");
        }
        List<ChatMessage> messages = chatMessageDao.findAllInOrder(convId);
        List<String> tamperedIds = ChatHashChain.verify(messages);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("conversationId", convId);
        result.put("total", messages.size());
        result.put("ok", tamperedIds.isEmpty());
        result.put("status", tamperedIds.isEmpty() ? "OK" : "TAMPERED");
        result.put("tamperedIds", tamperedIds);
        result.put("tamperedCount", tamperedIds.size());
        result.put("genesisHash", ChatMessage.GENESIS_HASH);
        result.put("lastHash", messages.isEmpty() ? ChatMessage.GENESIS_HASH
                : messages.get(messages.size() - 1).getSelfHash());
        return result;
    }

    /**
     * 会话干预：WARN 警告 / MUTE 禁言（targetRole=TENANT|LANDLORD）/ UNMUTE 解禁 /
     * CLOSE 关闭 / REOPEN 重新开启。
     * 状态机守卫：CLOSED 是终态，WARN/MUTE/UNMUTE 一律拒绝，只能显式 REOPEN；
     * 避免「一次警告把已关闭会话静默复活」。
     * 行锁：与 send() 一样用 getForUpdate，保证状态迁移与哈希链追加串行，
     * 消除 REPEATABLE READ 快照下同一 prev_hash 分叉（假阳性 TAMPERED）。
     * 每次干预在会话内插一条管理员系统消息（进哈希链），双方可见。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> moderate(String convId, String action, String targetRole, String reason) {
        chatService.ensureEnabled();
        if (action == null || action.trim().isEmpty()) {
            throw ApiException.bad("action 必填（WARN/MUTE/UNMUTE/CLOSE/REOPEN）");
        }
        String act = action.trim().toUpperCase();
        Conversation conv = conversationDao.getForUpdate(convId);
        if (conv == null) {
            throw ApiException.notFound("会话不存在");
        }
        int curStatus = conv.getStatus() == null ? Conversation.STATUS_NORMAL : conv.getStatus();
        if (curStatus == Conversation.STATUS_CLOSED && !"REOPEN".equals(act)) {
            throw ApiException.conflict("会话已关闭，管理动作已冻结；如确需恢复请使用 REOPEN");
        }

        int nextStatus;
        String notice;
        switch (act) {
            case "WARN":
                nextStatus = Conversation.STATUS_WARNED;
                notice = "平台警告：" + (reason == null || reason.trim().isEmpty() ? "请注意文明沟通，违规将被禁言或关闭会话。" : reason.trim());
                break;
            case "MUTE":
                String target = targetRole == null ? "" : targetRole.trim().toUpperCase();
                if ("TENANT".equals(target)) {
                    nextStatus = Conversation.STATUS_TENANT_MUTED;
                } else if ("LANDLORD".equals(target)) {
                    nextStatus = Conversation.STATUS_LANDLORD_MUTED;
                } else {
                    throw ApiException.bad("MUTE 必须指定 targetRole（TENANT/LANDLORD）");
                }
                notice = "平台禁言：" + (reason == null || reason.trim().isEmpty() ? "会话中存在违规内容。" : reason.trim());
                break;
            case "UNMUTE":
                if (curStatus != Conversation.STATUS_TENANT_MUTED && curStatus != Conversation.STATUS_LANDLORD_MUTED) {
                    throw ApiException.bad("当前会话没有处于禁言状态");
                }
                nextStatus = Conversation.STATUS_NORMAL;
                notice = "平台已解除禁言，请文明沟通。";
                break;
            case "CLOSE":
                if (curStatus == Conversation.STATUS_CLOSED) {
                    throw ApiException.conflict("会话已关闭");
                }
                nextStatus = Conversation.STATUS_CLOSED;
                notice = "平台已关闭该会话：" + (reason == null || reason.trim().isEmpty() ? "如需继续沟通请联系平台客服。" : reason.trim());
                break;
            case "REOPEN":
                if (curStatus != Conversation.STATUS_CLOSED) {
                    throw ApiException.bad("仅已关闭的会话可重新开启");
                }
                nextStatus = Conversation.STATUS_NORMAL;
                notice = "平台已重新开启该会话：" + (reason == null || reason.trim().isEmpty() ? "请遵守社区规范文明沟通。" : reason.trim());
                break;
            default:
                throw ApiException.bad("不支持的 action：" + act + "（仅 WARN/MUTE/UNMUTE/CLOSE/REOPEN）");
        }

        int rows = conversationDao.updateStatus(convId, nextStatus, "admin", conv.getVersion());
        if (rows == 0) {
            throw ApiException.conflict("会话状态已被其他操作变更，请刷新后重试");
        }

        // 管理员系统消息入链（双方可见，进哈希链作为干预证据）
        ChatMessage latest = chatMessageDao.findLatest(convId);
        String prevHash = latest == null ? ChatMessage.GENESIS_HASH : latest.getSelfHash();
        java.util.Date now = new java.util.Date();
        if (latest != null && latest.getCreateTime() != null && !now.after(latest.getCreateTime())) {
            now = new java.util.Date(latest.getCreateTime().getTime() + 1);
        }
        ChatMessage noticeMsg = new ChatMessage();
        noticeMsg.setId(chatService.newId());
        noticeMsg.setConversationId(convId);
        noticeMsg.setSenderId("admin");
        noticeMsg.setSenderRole(ChatMessage.ROLE_ADMIN);
        noticeMsg.setContentType("text");
        noticeMsg.setContent(notice.length() > ChatService.MAX_CONTENT ? notice.substring(0, ChatService.MAX_CONTENT) : notice);
        noticeMsg.setIsFlagged(0);
        noticeMsg.setModerationStatus(ChatMessage.MOD_PASS);
        noticeMsg.setPrevHash(prevHash);
        noticeMsg.setSelfHash(ChatHashChain.computeSelfHash(prevHash, "admin", noticeMsg.getContent()));
        noticeMsg.setCreateBy("admin");
        noticeMsg.setCreateTime(now);
        noticeMsg.setUpdateTime(now);
        chatMessageDao.insert(noticeMsg);
        conversationDao.touch(convId, now);

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("conversationId", convId);
        result.put("action", act);
        result.put("status", nextStatus);
        result.put("statusText", (nextStatus == Conversation.STATUS_WARNED ? "已警告"
                : nextStatus == Conversation.STATUS_TENANT_MUTED ? "租客禁言"
                : nextStatus == Conversation.STATUS_LANDLORD_MUTED ? "房东禁言"
                : nextStatus == Conversation.STATUS_CLOSED ? "已关闭" : "正常"));
        result.put("noticeMessageId", noticeMsg.getId());
        result.put("version", conv.getVersion() + 1);
        return result;
    }

    /** 目标消息前后各 n 条上下文（升序） */
    private List<Map<String, Object>> context(ChatMessage m, boolean before) {
        List<ChatMessage> rows = before
                ? chatMessageDao.findBefore(m.getConversationId(), m.getCreateTime(), m.getId(), CONTEXT_SIZE)
                : chatMessageDao.findAfter(m.getConversationId(), m.getCreateTime(), m.getId(), CONTEXT_SIZE);
        List<Map<String, Object>> list = new ArrayList<>();
        for (ChatMessage row : rows) {
            // 上下文对管理员展示原文
            list.add(chatService.toMessageView(row, null, true));
        }
        return list;
    }
}
