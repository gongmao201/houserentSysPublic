package com.wt.hrentSystem.common.dao;



import com.wt.hrentSystem.common.entity.User;
import org.apache.ibatis.annotations.Mapper;

/**
 * (SysUser)表数据库访问层
 *
 * @author makejava
 * @since 2021-08-19 10:52:33
 */
@Mapper
public interface UserDao extends PagedDao<User>{

    //通过openid查询用户
    User findUserByOpenid(String openId);

    /** [P2-05] 批量按 id 查用户：列表页一次查回，避免逐行 get 造成 N+1 */
    java.util.List<User> findByIds(@org.apache.ibatis.annotations.Param("ids") java.util.List<String> ids);

    /** [SEC-12] 吊销该用户全部令牌：写 sys_user.token_revoked_at（DB 是事实源，Redis 只是缓存） */
    int revokeAllTokens(@org.apache.ibatis.annotations.Param("id") String id,
                        @org.apache.ibatis.annotations.Param("revokedAt") java.util.Date revokedAt);

    /** [SEC-12] 轻量读取吊销时刻：Redis 降级时的兜底判定，不走 userCols 的重子查询 */
    java.util.Date getTokenRevokedAt(@org.apache.ibatis.annotations.Param("id") String id);
}

