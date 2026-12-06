package com.wt.hrentSystem.chat;

import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.chat.dao.ChatMessageDao;
import com.wt.hrentSystem.chat.dao.ConversationDao;
import com.wt.hrentSystem.chat.entity.ChatMessage;
import com.wt.hrentSystem.chat.entity.Conversation;
import com.wt.hrentSystem.chat.service.ChatHashChain;
import com.wt.hrentSystem.chat.service.ChatModerationChecker;
import com.wt.hrentSystem.chat.service.ChatService;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.chat.dao.ChatRelationDao;
import com.wt.hrentSystem.hrent.dao.HouseResourceDao;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;
import java.util.Collections;
import java.util.Date;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * [CHAT] 核心链路单测：越权/禁言/关闭/占位/幂等（Mockito，不启 Spring）。
 */
public class ChatServiceTest {

    private ChatService service;
    private ConversationDao conversationDao;
    private ChatMessageDao chatMessageDao;
    private HouseResourceDao houseResourceDao;
    private ChatRelationDao chatRelationDao;

    private User tenant;
    private User landlord;
    private User stranger;
    private Conversation conv;

    @BeforeEach
    public void setUp() throws Exception {
        service = new ChatService();
        conversationDao = mock(ConversationDao.class);
        chatMessageDao = mock(ChatMessageDao.class);
        houseResourceDao = mock(HouseResourceDao.class);
        chatRelationDao = mock(ChatRelationDao.class);
        ChatModerationChecker checker = new ChatModerationChecker(mock(com.wt.hrentSystem.ai.llm.AiGuardrail.class));
        inject(service, "conversationDao", conversationDao);
        inject(service, "chatMessageDao", chatMessageDao);
        inject(service, "houseResourceDao", houseResourceDao);
        inject(service, "chatRelationDao", chatRelationDao);
        inject(service, "moderationChecker", checker);
        inject(service, "chatEnabled", Boolean.TRUE);

        tenant = user("u-tenant", 0);
        landlord = user("u-landlord", 1);
        stranger = user("u-stranger", 0);

        // 默认：u-tenant 与 h1 有业务关系（get-or-create 放行）
        when(chatRelationDao.countHouseRelations("u-tenant", "h1")).thenReturn(1);
        when(chatRelationDao.countHouseRelations("u-stranger", "h1")).thenReturn(0);

        conv = new Conversation();
        conv.setId("c1");
        conv.setHouseId("h1");
        conv.setLandlordId("u-landlord");
        conv.setTenantId("u-tenant");
        conv.setStatus(Conversation.STATUS_NORMAL);
        conv.setVersion(0);
    }

    private static void inject(Object target, String field, Object value) throws Exception {
        Field f = target.getClass().getDeclaredField(field);
        f.setAccessible(true);
        f.set(target, value);
    }

    private static User user(String id, int role) {
        User u = new User();
        u.setId(id);
        u.setRole(role);
        return u;
    }

    private HouseResource house(String ownerId) {
        HouseResource h = new HouseResource();
        User owner = new User();
        owner.setId(ownerId);
        h.setCreateBy(owner);
        return h;
    }

    private void assertApiCode(int code, Runnable r) {
        try {
            r.run();
            fail("expect ApiException code=" + code);
        } catch (ApiException e) {
            assertEquals(code, e.getCode());
        }
    }

    // ---------- 会话 ----------

    @Test
    public void thirdPartyCannotSeeConversation() {
        when(conversationDao.get("c1")).thenReturn(conv);
        assertApiCode(403, () -> service.pull(stranger, "c1", null, null, 20));
    }

    @Test
    public void landlordCannotCreateSelfConversation() {
        when(houseResourceDao.get("h1")).thenReturn(house("u-landlord"));
        assertApiCode(400, () -> service.getOrCreateConversation(landlord, "h1"));
    }

    @Test
    public void getOrCreateReturnsExisting() {
        when(houseResourceDao.get("h1")).thenReturn(house("u-landlord"));
        when(conversationDao.findByParties("h1", "u-landlord", "u-tenant")).thenReturn(conv);
        Map<String, Object> view = service.getOrCreateConversation(tenant, "h1");
        assertEquals("c1", view.get("id"));
        verify(conversationDao, never()).insert(any(Conversation.class));
    }

    @Test
    public void getOrCreateCreatesNew() {
        when(houseResourceDao.get("h1")).thenReturn(house("u-landlord"));
        when(conversationDao.findByParties("h1", "u-landlord", "u-tenant")).thenReturn(null);
        Map<String, Object> view = service.getOrCreateConversation(tenant, "h1");
        ArgumentCaptor<Conversation> captor = ArgumentCaptor.forClass(Conversation.class);
        verify(conversationDao).insert(captor.capture());
        assertEquals("h1", captor.getValue().getHouseId());
        assertEquals("u-landlord", captor.getValue().getLandlordId());
        assertEquals("u-tenant", captor.getValue().getTenantId());
        assertEquals(view.get("id"), captor.getValue().getId());
    }

    @Test
    public void unrelatedUserCannotCreateConversation() {
        // 无任何租房/看房/申请关系（计数=0）→ 建会话 403（契约「仅该房源房东/租客」）
        when(houseResourceDao.get("h1")).thenReturn(house("u-landlord"));
        when(conversationDao.findByParties("h1", "u-landlord", "u-stranger")).thenReturn(null);
        assertApiCode(403, () -> service.getOrCreateConversation(stranger, "h1"));
        verify(conversationDao, never()).insert(any(Conversation.class));
    }

    // ---------- 发送 ----------

    @Test
    public void mutedTenantCannotSend() {
        conv.setStatus(Conversation.STATUS_TENANT_MUTED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        assertApiCode(403, () -> service.send(tenant, "c1", "hello", "cm-1"));
    }

    @Test
    public void mutedLandlordCannotSend() {
        conv.setStatus(Conversation.STATUS_LANDLORD_MUTED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        assertApiCode(403, () -> service.send(landlord, "c1", "hello", "cm-1"));
    }

    @Test
    public void closedConversationRejectsSend() {
        conv.setStatus(Conversation.STATUS_CLOSED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        assertApiCode(403, () -> service.send(tenant, "c1", "hello", "cm-1"));
    }

    @Test
    public void sendInsertsWithHashChain() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(chatMessageDao.findByClientMsgId("c1", "u-tenant", "cm-1")).thenReturn(null);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        service.send(tenant, "c1", "你好", "cm-1");
        ArgumentCaptor<ChatMessage> captor = ArgumentCaptor.forClass(ChatMessage.class);
        verify(chatMessageDao).insert(captor.capture());
        ChatMessage saved = captor.getValue();
        assertEquals(ChatMessage.GENESIS_HASH, saved.getPrevHash());
        assertEquals(ChatHashChain.computeSelfHash(ChatMessage.GENESIS_HASH, "u-tenant", "你好"),
                saved.getSelfHash());
        assertEquals("PASS", saved.getModerationStatus());
        assertEquals(0, saved.getIsFlagged());
    }

    @Test
    public void flaggedMessageStoredAndReceiverSeesPlaceholder() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(chatMessageDao.findByClientMsgId(anyString(), anyString(), anyString())).thenReturn(null);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        Map<String, Object> sent = service.send(tenant, "c1", "来做刷单返利", "cm-2");
        // 命中仍入库：REVIEW + 标记
        assertEquals("REVIEW", sent.get("moderationStatus"));
        assertEquals(1, sent.get("isFlagged"));
        // 发送方看原文
        assertEquals("来做刷单返利", sent.get("content"));
        assertEquals(false, sent.get("contentHidden"));

        // 接收方（房东）拉取 → 占位
        ChatMessage stored = new ChatMessage();
        stored.setId("m1");
        stored.setConversationId("c1");
        stored.setSenderId("u-tenant");
        stored.setSenderRole(0);
        stored.setContentType("text");
        stored.setContent("来做刷单返利");
        stored.setIsFlagged(1);
        stored.setModerationStatus("REVIEW");
        when(conversationDao.get("c1")).thenReturn(conv);
        when(chatMessageDao.findTimeline(eq("c1"), any(), any(), any(), any(), anyInt()))
                .thenReturn(Collections.singletonList(stored));
        Map<String, Object> pulled = service.pull(landlord, "c1", null, null, 20);
        @SuppressWarnings("unchecked")
        java.util.List<Map<String, Object>> list = (java.util.List<Map<String, Object>>) pulled.get("list");
        assertEquals(ChatMessage.PLACEHOLDER, list.get(0).get("content"));
        assertEquals(true, list.get(0).get("contentHidden"));
    }

    @Test
    public void clientMsgIdIsIdempotent() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        ChatMessage existed = new ChatMessage();
        existed.setId("m-dup");
        existed.setConversationId("c1");
        existed.setSenderId("u-tenant");
        existed.setContent("hello");
        existed.setIsFlagged(0);
        existed.setModerationStatus("PASS");
        when(chatMessageDao.findByClientMsgId("c1", "u-tenant", "cm-dup")).thenReturn(existed);
        Map<String, Object> result = service.send(tenant, "c1", "hello", "cm-dup");
        assertEquals("m-dup", result.get("id"));
        assertEquals(true, result.get("dedup"));
        verify(chatMessageDao, never()).insert(any(ChatMessage.class));
    }

    @Test
    public void featureFlagOffRejects() throws Exception {
        inject(service, "chatEnabled", Boolean.FALSE);
        assertApiCode(403, () -> service.pull(tenant, "c1", null, null, 20));
    }

    @Test
    public void sendValidatesInput() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        assertApiCode(400, () -> service.send(tenant, "c1", "  ", "cm-3"));
        assertApiCode(400, () -> service.send(tenant, "c1", "hello", null));
        StringBuilder longText = new StringBuilder();
        for (int i = 0; i < ChatService.MAX_CONTENT + 1; i++) {
            longText.append('a');
        }
        assertApiCode(400, () -> service.send(tenant, "c1", longText.toString(), "cm-4"));
    }

    @Test
    public void adminSeesRealContentOnPull() {
        when(conversationDao.get("c1")).thenReturn(conv);
        ChatMessage stored = new ChatMessage();
        stored.setId("m1");
        stored.setConversationId("c1");
        stored.setSenderId("u-tenant");
        stored.setContent("来做刷单返利");
        stored.setIsFlagged(1);
        stored.setModerationStatus("REVIEW");
        stored.setCreateTime(new Date());
        when(chatMessageDao.findTimeline(eq("c1"), any(), any(), any(), any(), anyInt()))
                .thenReturn(Collections.singletonList(stored));
        User admin = user("u-admin", 2);
        Map<String, Object> pulled = service.pull(admin, "c1", null, null, 20);
        @SuppressWarnings("unchecked")
        java.util.List<Map<String, Object>> list = (java.util.List<Map<String, Object>>) pulled.get("list");
        assertEquals("来做刷单返利", list.get(0).get("content"));
        assertEquals(false, list.get(0).get("contentHidden"));
    }
}
