package com.wt.hrentSystem.chat.dao;

import com.wt.hrentSystem.chat.entity.Conversation;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.Date;
import java.util.List;

@Mapper
public interface ConversationDao {

    /** 按 id 查询（未删） */
    Conversation get(@Param("id") String id);

    /** 按 id 加行锁查询（发送/状态迁移串行化，防哈希链并行分叉） */
    Conversation getForUpdate(@Param("id") String id);

    /** house + 双方 唯一查找（get-or-create 用） */
    Conversation findByParties(@Param("houseId") String houseId,
                               @Param("landlordId") String landlordId,
                               @Param("tenantId") String tenantId);

    /** 我参与的会话（房东侧或租客侧），按最后消息时间倒序 */
    List<Conversation> findByUserId(@Param("userId") String userId,
                                    @Param("offset") int offset,
                                    @Param("limit") int limit);

    /** 我参与的会话总数 */
    int countByUserId(@Param("userId") String userId);

    /** 管理端：全部会话（纠纷排查用），按最后消息时间倒序 */
    List<Conversation> findAll(@Param("offset") int offset,
                               @Param("limit") int limit);

    int countAll();

    int insert(Conversation conversation);

    /** 更新 last_message_at（触碰会话） */
    int touch(@Param("id") String id, @Param("at") Date at);

    /** 状态迁移（乐观锁 version）：status、update_by、version+1 */
    int updateStatus(@Param("id") String id,
                     @Param("status") int status,
                     @Param("updateBy") String updateBy,
                     @Param("expectVersion") int expectVersion);
}
