package com.wt.hrentSystem.chat;

import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.chat.dao.ChatMessageDao;
import com.wt.hrentSystem.chat.dao.ConversationDao;
import com.wt.hrentSystem.chat.entity.ChatMessage;
import com.wt.hrentSystem.chat.entity.Conversation;
import com.wt.hrentSystem.chat.service.ChatAdminService;
import com.wt.hrentSystem.chat.service.ChatService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.fail;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * [CHAT] 管理端动作单测：警告/禁言/解禁/关闭 + 乐观锁冲突。
 */
public class ChatAdminServiceTest {

    private ChatAdminService adminService;
    private ConversationDao conversationDao;
    private ChatMessageDao chatMessageDao;
    private Conversation conv;

    @BeforeEach
    public void setUp() throws Exception {
        adminService = new ChatAdminService();
        conversationDao = mock(ConversationDao.class);
        chatMessageDao = mock(ChatMessageDao.class);
        ChatService chatService = new ChatService();
        inject(chatService, "chatEnabled", Boolean.TRUE);
        inject(adminService, "chatService", chatService);
        inject(adminService, "conversationDao", conversationDao);
        inject(adminService, "chatMessageDao", chatMessageDao);

        conv = new Conversation();
        conv.setId("c1");
        conv.setHouseId("h1");
        conv.setLandlordId("u-landlord");
        conv.setTenantId("u-tenant");
        conv.setStatus(Conversation.STATUS_NORMAL);
        conv.setVersion(3);
    }

    private static void inject(Object target, String field, Object value) throws Exception {
        Field f = target.getClass().getDeclaredField(field);
        f.setAccessible(true);
        f.set(target, value);
    }

    @Test
    public void warnSetsStatusAndInsertsNotice() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(conversationDao.updateStatus(eq("c1"), eq(Conversation.STATUS_WARNED), anyString(), eq(3))).thenReturn(1);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        java.util.Map<String, Object> r = adminService.moderate("c1", "WARN", null, "请文明沟通");
        assertEquals(Conversation.STATUS_WARNED, r.get("status"));
        ArgumentCaptor<ChatMessage> captor = ArgumentCaptor.forClass(ChatMessage.class);
        verify(chatMessageDao).insert(captor.capture());
        assertEquals(ChatMessage.ROLE_ADMIN, captor.getValue().getSenderRole());
        assertEquals("admin", captor.getValue().getSenderId());
    }

    @Test
    public void muteTenantRequiresTargetRole() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        try {
            adminService.moderate("c1", "MUTE", null, null);
            fail("expect 400");
        } catch (ApiException e) {
            assertEquals(400, e.getCode());
        }
    }

    @Test
    public void muteTenantSetsStatus2() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(conversationDao.updateStatus(eq("c1"), eq(Conversation.STATUS_TENANT_MUTED), anyString(), eq(3))).thenReturn(1);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        java.util.Map<String, Object> r = adminService.moderate("c1", "MUTE", "TENANT", "违规");
        assertEquals(Conversation.STATUS_TENANT_MUTED, r.get("status"));
    }

    @Test
    public void closeConversation() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(conversationDao.updateStatus(eq("c1"), eq(Conversation.STATUS_CLOSED), anyString(), eq(3))).thenReturn(1);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        java.util.Map<String, Object> r = adminService.moderate("c1", "CLOSE", null, "纠纷已处理");
        assertEquals(Conversation.STATUS_CLOSED, r.get("status"));
    }

    @Test
    public void versionConflictReturns409() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(conversationDao.updateStatus(eq("c1"), anyInt(), anyString(), eq(3))).thenReturn(0);
        try {
            adminService.moderate("c1", "WARN", null, "x");
            fail("expect 409");
        } catch (ApiException e) {
            assertEquals(409, e.getCode());
        }
    }

    @Test
    public void unmuteOnlyWhenMuted() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        try {
            adminService.moderate("c1", "UNMUTE", null, null);
            fail("expect 400");
        } catch (ApiException e) {
            assertEquals(400, e.getCode());
        }
    }

    @Test
    public void warnOnClosedConversationRejected() {
        conv.setStatus(Conversation.STATUS_CLOSED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        try {
            adminService.moderate("c1", "WARN", null, "x");
            fail("expect 409");
        } catch (ApiException e) {
            assertEquals(409, e.getCode());
        }
        verify(conversationDao, org.mockito.Mockito.never())
                .updateStatus(anyString(), anyInt(), anyString(), anyInt());
    }

    @Test
    public void muteOnClosedConversationRejected() {
        conv.setStatus(Conversation.STATUS_CLOSED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        try {
            adminService.moderate("c1", "MUTE", "TENANT", "x");
            fail("expect 409");
        } catch (ApiException e) {
            assertEquals(409, e.getCode());
        }
    }

    @Test
    public void reopenClosedConversation() {
        conv.setStatus(Conversation.STATUS_CLOSED);
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        when(conversationDao.updateStatus(eq("c1"), eq(Conversation.STATUS_NORMAL), anyString(), eq(3))).thenReturn(1);
        when(chatMessageDao.findLatest("c1")).thenReturn(null);
        java.util.Map<String, Object> r = adminService.moderate("c1", "REOPEN", null, "误关");
        assertEquals(Conversation.STATUS_NORMAL, r.get("status"));
    }

    @Test
    public void reopenNormalConversationRejected() {
        when(conversationDao.getForUpdate("c1")).thenReturn(conv);
        try {
            adminService.moderate("c1", "REOPEN", null, null);
            fail("expect 400");
        } catch (ApiException e) {
            assertEquals(400, e.getCode());
        }
    }

    @Test
    public void verifyMarksTampered() {
        when(conversationDao.get("c1")).thenReturn(conv);
        ChatMessage m1 = new ChatMessage();
        m1.setId("m1");
        m1.setPrevHash(ChatMessage.GENESIS_HASH);
        m1.setSenderId("u-tenant");
        m1.setContent("第一条");
        m1.setSelfHash(com.wt.hrentSystem.chat.service.ChatHashChain
                .computeSelfHash(ChatMessage.GENESIS_HASH, "u-tenant", "第一条"));
        ChatMessage m2 = new ChatMessage();
        m2.setId("m2");
        m2.setPrevHash(m1.getSelfHash());
        m2.setSenderId("u-landlord");
        m2.setContent("被改过的第二条");
        m2.setSelfHash(com.wt.hrentSystem.chat.service.ChatHashChain
                .computeSelfHash(m2.getPrevHash(), "u-landlord", "第二条"));
        when(chatMessageDao.findAllInOrder("c1")).thenReturn(java.util.Arrays.asList(m1, m2));
        java.util.Map<String, Object> r = adminService.verify("c1");
        assertEquals(false, r.get("ok"));
        assertEquals("TAMPERED", r.get("status"));
        assertEquals(java.util.Collections.singletonList("m2"), r.get("tamperedIds"));
    }
}
