package com.wt.hrentSystem.chat.service;

import com.wt.hrentSystem.api.v2.ApiCodes;
import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.chat.dao.ChatMessageDao;
import com.wt.hrentSystem.chat.dao.ChatRelationDao;
import com.wt.hrentSystem.chat.dao.ConversationDao;
import com.wt.hrentSystem.chat.entity.ChatMessage;
import com.wt.hrentSystem.chat.entity.Conversation;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.dao.HouseResourceDao;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 聊天核心：会话 get-or-create、文本发送（DFA 标记 + 哈希链）、轮询拉取。
 * 契约要点：
 * - 只有会话双方（房东/租客）可见；第三方 403；
 * - 命中敏感词仍入库（电子证据），接收方看到占位「消息审核中，暂时无法查看」；
 * - self_hash = SHA-256(prev_hash + senderId + content)（契约口径，非审查文档伪代码）；
 * - append-only：无任何 update/delete 消息端点。
 */
@Service
public class ChatService {

    private static final Logger log = LoggerFactory.getLogger(ChatService.class);

    public static final int MAX_CONTENT = 2000;
    public static final int MAX_CLIENT_MSG_ID = 64;
    public static final int DEFAULT_LIMIT = 20;
    public static final int MAX_LIMIT = 100;

    @Resource
    private ConversationDao conversationDao;

    @Resource
    private ChatMessageDao chatMessageDao;

    @Resource
    private HouseResourceDao houseResourceDao;

    @Resource
    private ChatRelationDao chatRelationDao;

    @Resource
    private ChatModerationChecker moderationChecker;

    /** 总开关（FEATURE_CHAT_ENABLED）：false 时聊天接口整体拒绝，数据保留 */
    @Value("${hrent.feature.chat-enabled:false}")
    private boolean chatEnabled;

    // ---------- 会话 ----------

    /** 我参与的会话列表（房东侧/租客侧），按最后消息时间倒序 */
    public Map<String, Object> listConversations(User user, Integer page, Integer pageSize) {
        ensureEnabled();
        int pageNo = page == null || page < 1 ? 1 : page;
        int size = pageSize == null || pageSize < 1 ? 10 : Math.min(pageSize, 50);
        int offset = (pageNo - 1) * size;
        List<Conversation> rows = conversationDao.findByUserId(user.getId(), offset, size);
        int count = conversationDao.countByUserId(user.getId());
        List<Map<String, Object>> list = new ArrayList<>();
        for (Conversation c : rows) {
            list.add(toView(c));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("count", count);
        result.put("pageNo", pageNo);
        result.put("pageSize", size);
        return result;
    }

    /**
     * get-or-create：以房源建立（房东, 我）会话。
     * 发起方只能是「非该房源房东」的登录用户（租客侧咨询入口）；房东侧从列表进入已有会话。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> getOrCreateConversation(User user, String houseId) {
        ensureEnabled();
        if (houseId == null || houseId.trim().isEmpty()) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "houseId 不能为空");
        }
        HouseResource house = houseResourceDao.get(houseId.trim());
        if (house == null) {
            throw ApiException.notFound("房源不存在");
        }
        User owner = house.getCreateBy();
        String landlordId = owner == null ? null : owner.getId();
        if (landlordId == null || landlordId.isEmpty()) {
            throw new ApiException(ApiCodes.SERVER_ERROR, "房源缺少归属房东，无法发起会话");
        }
        if (landlordId.equals(user.getId())) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "房东不能与自己发起咨询会话，请从会话列表进入");
        }
        if (user.getRole() != null && user.getRole() == 2) {
            throw ApiException.forbidden("管理员请从管理端查看会话");
        }
        Conversation existing = conversationDao.findByParties(houseId.trim(), landlordId, user.getId());
        if (existing != null) {
            return toView(existing);
        }
        // 契约「仅该房源房东/租客」：新建会话要求租客侧与该房源存在租房/看房/申请关系
        // （与 SEC-13 站内信业务关联同口径）；既有会话不再校验（租约结束后的纠纷期仍可继续）。
        if (!hasHouseRelation(user.getId(), houseId.trim())) {
            throw ApiException.forbidden("仅该房源房东或有租房/看房往来的用户可发起会话");
        }
        Date now = new Date();
        Conversation conv = new Conversation();
        conv.setId(newId());
        conv.setHouseId(houseId.trim());
        conv.setLandlordId(landlordId);
        conv.setTenantId(user.getId());
        conv.setStatus(Conversation.STATUS_NORMAL);
        conv.setCreateTime(now);
        conv.setUpdateTime(now);
        conv.setCreateBy(user.getId());
        conv.setUpdateBy(user.getId());
        conv.setDelFlag(0);
        conv.setVersion(0);
        try {
            conversationDao.insert(conv);
        } catch (DuplicateKeyException e) {
            // 并发 get-or-create：唯一键 uk_conv(house_id, landlord_id, tenant_id) 兜底，
            // 回读已存在会话返回，避免双击/并发下给用户 500。
            Conversation raced = conversationDao.findByParties(houseId.trim(), landlordId, user.getId());
            if (raced != null) {
                return toView(raced);
            }
            throw e;
        }
        return toView(conv);
    }

    /**
     * 租客侧与房源的业务关系：在租（hrent_house_renting）或租房/看房申请
     * （hrent_apply_rent / hrent_apply_view）任一命中即放行。
     * 单条计数 SQL，不水化实体；查询失败按无关系处理（安全方向），并记录原始异常。
     */
    private boolean hasHouseRelation(String userId, String houseId) {
        if (userId == null || userId.isEmpty() || houseId == null || houseId.isEmpty()) {
            return false;
        }
        try {
            return chatRelationDao.countHouseRelations(userId, houseId) > 0;
        } catch (Exception e) {
            // 关联查询失败按无关联处理（安全方向）；禁止静默吞错，记录原始异常
            log.error("[CHAT] 业务关系查询失败 userId={} houseId={}", userId, houseId, e);
            return false;
        }
    }

    // ---------- 消息 ----------

    /**
     * 发送文本消息。事务内对会话行加锁：同会话发送串行化，保证哈希链与 (create_time,id) 顺序一致。
     * clientMsgId 幂等：重复提交返回已存在消息（dedup=true）。
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> send(User user, String convId, String content, String clientMsgId) {
        ensureEnabled();
        if (content == null || content.trim().isEmpty()) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "消息内容不能为空");
        }
        if (content.length() > MAX_CONTENT) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "消息长度不能超过 " + MAX_CONTENT + " 字");
        }
        if (clientMsgId == null || clientMsgId.trim().isEmpty()) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "clientMsgId 不能为空");
        }
        if (clientMsgId.length() > MAX_CLIENT_MSG_ID) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "clientMsgId 过长");
        }
        Conversation conv = conversationDao.getForUpdate(convId);
        if (conv == null) {
            throw ApiException.notFound("会话不存在");
        }
        assertParty(user, conv);
        assertCanSend(conv, user);

        // 幂等：同一 clientMsgId 只落一条
        ChatMessage existed = chatMessageDao.findByClientMsgId(convId, user.getId(), clientMsgId.trim());
        if (existed != null) {
            Map<String, Object> view = toMessageView(existed, user.getId(), false);
            view.put("dedup", true);
            return view;
        }

        // ① 先审：DFA + 联系方式兜底；命中仍入库（证据留存），只打标记
        ChatModerationChecker.FlagResult flag = moderationChecker.scan(content);

        // ② 哈希链接力（契约口径 self_hash = SHA-256(prev_hash + senderId + content)）
        ChatMessage latest = chatMessageDao.findLatest(convId);
        String prevHash = latest == null ? ChatMessage.GENESIS_HASH : latest.getSelfHash();

        Date now = new Date();
        // 保证同会话 create_time 严格递增：与 (create_time,id) 排序 == 插入顺序，避免链顺序歧义
        if (latest != null && latest.getCreateTime() != null && !now.after(latest.getCreateTime())) {
            now = new Date(latest.getCreateTime().getTime() + 1);
        }

        ChatMessage msg = new ChatMessage();
        msg.setId(newId());
        msg.setConversationId(convId);
        msg.setSenderId(user.getId());
        msg.setSenderRole(roleOf(conv, user));
        msg.setContentType("text");
        msg.setContent(content);
        msg.setClientMsgId(clientMsgId.trim());
        msg.setIsFlagged(flag.isFlagged() ? 1 : 0);
        msg.setFlagReason(flag.getReason());
        msg.setModerationStatus(flag.isFlagged() ? ChatMessage.MOD_REVIEW : ChatMessage.MOD_PASS);
        msg.setPrevHash(prevHash);
        msg.setSelfHash(ChatHashChain.computeSelfHash(prevHash, user.getId(), content));
        msg.setCreateBy(user.getId());
        msg.setCreateTime(now);
        msg.setUpdateTime(now);
        try {
            chatMessageDao.insert(msg);
        } catch (DuplicateKeyException e) {
            // 并发同 clientMsgId：回读已存在记录
            ChatMessage raced = chatMessageDao.findByClientMsgId(convId, user.getId(), clientMsgId.trim());
            if (raced != null) {
                Map<String, Object> view = toMessageView(raced, user.getId(), false);
                view.put("dedup", true);
                return view;
            }
            throw e;
        }
        conversationDao.touch(convId, now);
        return toMessageView(msg, user.getId(), false);
    }

    /**
     * 按时间拉消息（轮询）。before/after 为消息 id 游标（严格不含游标本身）。
     * 接收方对命中且未过审的消息只看占位；发送方与管理员看原文。
     */
    public Map<String, Object> pull(User user, String convId, String before, String after, Integer limit) {
        ensureEnabled();
        Conversation conv = conversationDao.get(convId);
        if (conv == null) {
            throw ApiException.notFound("会话不存在");
        }
        assertParty(user, conv);
        int size = limit == null || limit < 1 ? DEFAULT_LIMIT : Math.min(limit, MAX_LIMIT);

        Date afterCreated = null;
        Date beforeCreated = null;
        String afterId = null;
        String beforeId = null;
        if (after != null && !after.trim().isEmpty()) {
            ChatMessage cursor = requireCursor(convId, after.trim());
            afterCreated = cursor.getCreateTime();
            afterId = cursor.getId();
        }
        if (before != null && !before.trim().isEmpty()) {
            ChatMessage cursor = requireCursor(convId, before.trim());
            beforeCreated = cursor.getCreateTime();
            beforeId = cursor.getId();
        }

        List<ChatMessage> rows = chatMessageDao.findTimeline(convId, afterCreated, afterId, beforeCreated, beforeId, size);
        boolean admin = user.getRole() != null && user.getRole() == 2;
        List<Map<String, Object>> list = new ArrayList<>();
        for (ChatMessage m : rows) {
            list.add(toMessageView(m, user.getId(), admin));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("count", list.size());
        result.put("conversation", toView(conv));
        return result;
    }

    /** 批量拉新（poll）：我参与的所有会话中，created_at 严格大于 after 的消息 */
    public Map<String, Object> poll(User user, String after, Integer limit) {
        ensureEnabled();
        Date since = parseSince(after);
        int size = limit == null || limit < 1 ? 50 : Math.min(limit, MAX_LIMIT);
        List<ChatMessage> rows = chatMessageDao.findSince(user.getId(), since, size);
        boolean admin = user.getRole() != null && user.getRole() == 2;
        List<Map<String, Object>> list = new ArrayList<>();
        for (ChatMessage m : rows) {
            list.add(toMessageView(m, user.getId(), admin));
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("list", list);
        result.put("count", list.size());
        return result;
    }

    // ---------- 内部：权限 / 视图 ----------

    void ensureEnabled() {
        if (!chatEnabled) {
            throw ApiException.forbidden("聊天功能未启用（FEATURE_CHAT_ENABLED=false）");
        }
    }

    /** 会话可见性：仅双方与管理员 */
    void assertParty(User user, Conversation conv) {
        boolean admin = user.getRole() != null && user.getRole() == 2;
        if (admin) {
            return;
        }
        if (!user.getId().equals(conv.getLandlordId()) && !user.getId().equals(conv.getTenantId())) {
            throw ApiException.forbidden("无权访问该会话");
        }
    }

    /** 发送资格：状态 4 已关闭；状态 2 租客禁言；状态 3 房东禁言 */
    void assertCanSend(Conversation conv, User sender) {
        Integer status = conv.getStatus() == null ? Conversation.STATUS_NORMAL : conv.getStatus();
        if (status == Conversation.STATUS_CLOSED) {
            throw ApiException.forbidden("会话已关闭，无法发送消息");
        }
        boolean isTenant = sender.getId().equals(conv.getTenantId());
        if (status == Conversation.STATUS_TENANT_MUTED && isTenant) {
            throw ApiException.forbidden("您已被禁言，无法发送消息");
        }
        if (status == Conversation.STATUS_LANDLORD_MUTED && !isTenant) {
            throw ApiException.forbidden("您已被禁言，无法发送消息");
        }
    }

    private ChatMessage requireCursor(String convId, String msgId) {
        ChatMessage cursor = chatMessageDao.get(msgId);
        if (cursor == null || !convId.equals(cursor.getConversationId())) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "游标消息不存在或不属于该会话");
        }
        return cursor;
    }

    private int roleOf(Conversation conv, User user) {
        if (user.getRole() != null && user.getRole() == 2) {
            return ChatMessage.ROLE_ADMIN;
        }
        return user.getId().equals(conv.getLandlordId()) ? ChatMessage.ROLE_LANDLORD : ChatMessage.ROLE_TENANT;
    }

    String newId() {
        return UUID.randomUUID().toString().replace("-", "");
    }

    Map<String, Object> toView(Conversation c) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.getId());
        m.put("houseId", c.getHouseId());
        m.put("landlordId", c.getLandlordId());
        m.put("tenantId", c.getTenantId());
        m.put("status", c.getStatus());
        m.put("statusText", c.statusText());
        m.put("lastMessageAt", c.getLastMessageAt());
        m.put("version", c.getVersion());
        m.put("createTime", c.getCreateTime());
        return m;
    }

    /**
     * 消息视图。占位规则：命中（is_flagged=1 且 moderation_status != PASS）时，
     * 非发送方且非管理员看到「消息审核中，暂时无法查看」，contentHidden=true。
     */
    Map<String, Object> toMessageView(ChatMessage m, String viewerId, boolean viewerIsAdmin) {
        boolean hidden = m.getIsFlagged() != null && m.getIsFlagged() == 1
                && !ChatMessage.MOD_PASS.equals(m.getModerationStatus())
                && !viewerIsAdmin
                && !m.getSenderId().equals(viewerId);
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("id", m.getId());
        v.put("conversationId", m.getConversationId());
        v.put("senderId", m.getSenderId());
        v.put("senderRole", m.getSenderRole());
        v.put("contentType", m.getContentType());
        v.put("content", hidden ? ChatMessage.PLACEHOLDER : m.getContent());
        v.put("contentHidden", hidden);
        v.put("isFlagged", m.getIsFlagged());
        v.put("flagReason", hidden ? null : m.getFlagReason());
        v.put("moderationStatus", m.getModerationStatus());
        v.put("createTime", m.getCreateTime());
        return v;
    }

    private Date parseSince(String after) {
        if (after == null || after.trim().isEmpty()) {
            // 默认兜底：最近 5 分钟
            return new Date(System.currentTimeMillis() - 5 * 60 * 1000L);
        }
        String s = after.trim();
        // 纯数字按 epoch 毫秒
        if (s.matches("\\d{10,}")) {
            return new Date(Long.parseLong(s));
        }
        String pattern = s.length() > 19 ? "yyyy-MM-dd HH:mm:ss.SSS" : "yyyy-MM-dd HH:mm:ss";
        try {
            return new SimpleDateFormat(pattern).parse(s);
        } catch (ParseException e) {
            throw new ApiException(ApiCodes.BAD_REQUEST, "after 时间格式非法（yyyy-MM-dd HH:mm:ss[.SSS] 或 epoch 毫秒）");
        }
    }
}
