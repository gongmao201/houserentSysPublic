package com.wt.hrentSystem.common.entity;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Date;


/**
 * (SysUser)实体类
 *
 * @author makejava
 * @since 2021-08-19 10:52:31
 */
@Data
@AllArgsConstructor
@NoArgsConstructor
public class User extends BaseEntity<User> {
    private static final long serialVersionUID = 701316766510450438L;
    /**
     * 角色
     */
    private Integer role;
    //角色名字
    private String roleStr;
    /**
     * 用户名
     */
    private String name;
    /**
     * 登录名
     */
    private String loginName;
    /**
     * 密码：只允许反序列化（登录/新增时传入），任何接口都不再回传哈希
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String password;
    /**
     * 密码算法：md5（存量） / bcrypt（登录时静默升级后的目标态）
     */
    private String pwdAlgo;
    /**
     * 邮箱
     */
    private String email;
    /**
     * 电话号码
     */
    private String mobile;
    /**
     * 头像图片id
     */
    private String pId;
    /**
     * 头像图片地址
     */
    private String headUrl;
    /**
     * 性别（0：男，1：女）
     */
    private String sex;
    /**
     * 微信小程序用户唯一标识符openid
     * [P0-05] 只允许反序列化，不再回传：openid 曾随 /user/findAll 批量下发，
     * 配合已删除的 loginByOpenId 可接管任意账号。
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    private String openId;
    /**
     * 出生日期
     */
    @JsonFormat(pattern = "yyyy-MM-dd",timezone = "GMT+8")
    private Date birthday;
    /**
     * 登录时间(最近一次)
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private Date loginTime;

    /**
     * [P1-08] 首次登录需改密：1=需改。由登录后的 /user/getLoginData 回传，
     * 前端据此弹出改密框；改密成功由 /user/changePassword 置 0。
     */
    private Integer mustChangePassword;

    /**
     * [SEC-12] 全量令牌吊销时刻（V82 列）：签发时间早于此时刻的 token 一律拒绝。
     * 改密时由 TokenBlacklistService 写库，Redis 只做缓存——Redis 不可用时吊销依然生效。
     * 不回传给前端（WRITE_ONLY 口径同 password）。
     */
    @JsonProperty(access = JsonProperty.Access.WRITE_ONLY)
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private Date tokenRevokedAt;

    /**
     * 数据库之外的属性
     */
    /**
     * 该用户对应的菜单
     */

    //注册开始时间（前端查询条件）
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private Date startTime;

    //注册结束时间(前端查询条件)
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private Date endTime;

    //模糊查询条件
    private String condition;

    //用户拥有房源数量
    private Integer houseNum;

}
