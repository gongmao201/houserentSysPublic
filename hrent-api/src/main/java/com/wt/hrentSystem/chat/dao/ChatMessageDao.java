package com.wt.hrentSystem.chat.dao;

import com.wt.hrentSystem.chat.entity.ChatMessage;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Date;
import java.util.List;

@Mapper
public interface ChatMessageDao {

    /** 按 id 查询（含被标记消息，管理端证据用） */
    ChatMessage get(@Param("id") String id);

    int insert(ChatMessage message);

    /** 会话内最新一条（哈希链接力用，按 create_time,id 倒序取 1） */
    ChatMessage findLatest(@Param("conversationId") String conversationId);

    /** 幂等：同会话同发送者同 clientMsgId */
    ChatMessage findByClientMsgId(@Param("conversationId") String conversationId,
                                  @Param("senderId") String senderId,
                                  @Param("clientMsgId") String clientMsgId);

    /**
     * 按时间轴拉取：ascending 升序取 limit 条。
     * afterCreated/afterId 非空时取严格大于游标；beforeCreated/beforeId 非空时取严格小于游标。
     * 两者都为空：取最新 limit 条（升序返回）。
     */
    List<ChatMessage> findTimeline(@Param("conversationId") String conversationId,
                                   @Param("afterCreated") Date afterCreated,
                                   @Param("afterId") String afterId,
                                   @Param("beforeCreated") Date beforeCreated,
                                   @Param("beforeId") String beforeId,
                                   @Param("limit") int limit);

    /** 跨会话批量拉新（poll）：我参与的会话中，created_at 严格大于 since */
    List<ChatMessage> findSince(@Param("userId") String userId,
                                @Param("since") Date since,
                                @Param("limit") int limit);

    /** 管理端纠纷队列：命中标记的消息，按时间倒序 */
    List<ChatMessage> findFlagged(@Param("offset") int offset,
                                  @Param("limit") int limit);

    int countFlagged();

    /** 会话内某条消息之前 n 条（升序），管理端上下文 */
    List<ChatMessage> findBefore(@Param("conversationId") String conversationId,
                                 @Param("created") Date created,
                                 @Param("id") String id,
                                 @Param("limit") int limit);

    /** 会话内某条消息之后 n 条（升序），管理端上下文 */
    List<ChatMessage> findAfter(@Param("conversationId") String conversationId,
                                @Param("created") Date created,
                                @Param("id") String id,
                                @Param("limit") int limit);

    /** 会话全量消息（哈希链校验），按 create_time,id 升序 */
    List<ChatMessage> findAllInOrder(@Param("conversationId") String conversationId);

    int countByConversation(@Param("conversationId") String conversationId);
}
