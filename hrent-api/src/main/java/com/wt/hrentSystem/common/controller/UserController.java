package com.wt.hrentSystem.common.controller;


import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.MessageService;
import com.wt.hrentSystem.common.service.UserService;
import com.wt.hrentSystem.api.v2.FileService;
import com.wt.hrentSystem.common.util.MD5Utils;
import com.wt.hrentSystem.common.util.PasswordUtils;
import com.wt.hrentSystem.common.util.SensitiveUtils;
import com.wt.hrentSystem.common.util.TokenUtils;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.service.ApplyViewService;
import com.wt.hrentSystem.hrent.service.CollectionService;
import com.wt.hrentSystem.hrent.service.HouseRentingService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import org.apache.commons.lang.StringUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.io.UnsupportedEncodingException;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * (SysUser)表控制层
 *
 * @author makejava
 * @since 2021-08-19 10:52:38
 */
@RestController
@RequestMapping(value = "user", method = {RequestMethod.GET, RequestMethod.POST})
public class UserController {
    // [P3-02] 异常日志出口（替代 printStackTrace，便于带 traceId 排查）
    private static final Logger log = LoggerFactory.getLogger(UserController.class);

    /** [SEC-09] 注册限流阈值：单 IP 5 次/小时 */
    static final int REGISTER_LIMIT_PER_HOUR = 5;

    /** [SEC-09] Redis 不可用时的本地降级窗口（进程内兜底） */
    private final java.util.concurrent.ConcurrentHashMap<String, long[]> registerLocalWindow =
            new java.util.concurrent.ConcurrentHashMap<>();
    /**
     * 服务对象
     */
    @Resource
    private UserService userService;

    @Autowired
    private UserUtils userUtils;

    @Resource
    private FileService fileService;

    @Resource
    private com.wt.hrentSystem.common.security.LoginThrottle loginThrottle;

    @Resource
    private com.wt.hrentSystem.common.security.ClientIpResolver clientIpResolver;

    @Resource
    private com.wt.hrentSystem.common.service.TokenBlacklistService tokenBlacklistService;

    @Resource
    private org.springframework.data.redis.core.StringRedisTemplate stringRedisTemplate;

    @Autowired
    private HouseRentingService houseRentingService;

    @Autowired
    private HouseResourceService houseResourceService;

    @Autowired
    private MessageService messageService;

    @Autowired
    private CollectionService collectionService;

    @Autowired
    private ApplyViewService applyViewService;

    /**
     * 注册用户
     * [SEC-09] 合并注册入口：/sysCommon/register 也走本方法；同 IP 注册限流 5 次/小时。
     * @param user
     * @return
     */
    @PostMapping("register")
    public ResponseResult Register(User user, HttpServletRequest request){
        // [P0-01] 注册只允许成为房东：必须走 register()（内部强制 role=1），
        // 不能再走 save()，否则请求体里的 role=2 会被直接写库，等于开放超管注册。
        if (user == null || StringUtils.isBlank(user.getLoginName())
                || StringUtils.isBlank(user.getPassword())) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "登录名和密码不能为空");
        }
        // [SEC-09] 注册限流：同 IP 5 次/小时（Redis INCR+EXPIRE，不可用时本地降级）
        String ip = clientIpResolver.resolve(request);
        if (!registerAllowed(ip)) {
            log.warn("[SEC-09] 注册限流拦截 ip={}", ip);
            return new ResponseResult(ResponseCodeCanstants.FAILED, "注册过于频繁，请稍后再试");
        }
        try {
            userService.register(user);
        }catch (Exception e){
            log.error("[P3-02] 操作异常", e);
            return new ResponseResult(ResponseCodeCanstants.FAILED,"失败");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /** [SEC-09] 注册限流：单 IP 5 次/小时；Redis 不可用时降级本地窗口计数并 WARN */
    private boolean registerAllowed(String ip) {
        String key = "hrent:register:limit:" + (ip == null ? "unknown" : ip);
        try {
            Long count = stringRedisTemplate.opsForValue().increment(key);
            if (count != null && count == 1L) {
                stringRedisTemplate.expire(key, 3600, java.util.concurrent.TimeUnit.SECONDS);
            }
            return count == null || count <= REGISTER_LIMIT_PER_HOUR;
        } catch (Exception e) {
            log.warn("[SEC-09] Redis 注册限流不可用，降级本地计数 ip={} reason={}", ip, e.getMessage());
            long now = System.currentTimeMillis();
            long[] window = registerLocalWindow.compute(ip == null ? "unknown" : ip, (k, v) -> {
                if (v == null || now - v[0] >= 3600_000L) {
                    return new long[]{now, 1L};
                }
                v[1]++;
                return v;
            });
            return window[1] <= REGISTER_LIMIT_PER_HOUR;
        }
    }

    /**
     * 根据id查询某个用户
     * 手机号：本人或管理员返回完整值，其他人看到 138****8000；password 由 @JsonProperty(WRITE_ONLY) 保证不回传。
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<User> get(String id, HttpServletRequest request){
        User user = userService.get(id);
        if(user!=null){
            User current = userUtils.getUser(request);
            boolean self = current.getId() != null && current.getId().equals(user.getId());
            if(!self && !userUtils.isAdmin(current)){
                // [SEC-PII] 原来只掩码手机号，邮箱整串下发；统一走 maskContact 避免字段口径漂移
                SensitiveUtils.maskContact(user);
            }
            return new ResponseResult(ResponseCodeCanstants.SUCCESS,user,"成功");
        }else{
            return new ResponseResult(ResponseCodeCanstants.FAILED,"没有该用户");
        }
    }

    /**
     * 分页查询
     * 列表一律脱敏手机号，避免管理员账号之外的任何登录用户批量导出手机号。
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(User user, HttpServletRequest request, HttpServletResponse response){
        Page<User> page = new Page<>(request, response);
        Page<User> page1 = userService.findPage(page, user);
        maskContact(page1);
        // [docs61-2.5 N7] 列表 DTO 化：User 实体继承 BaseEntity，page / sqlMap / condition
        // 等分页与查询字段会整串序列化进每一行（实测 1.4 KB/行，20 行 ≈28 KB）。
        // 列表页只消费 14 个业务字段，这里投影成行 Map；编辑弹窗走 /user/get 详情，不受影响。
        List<Map<String, Object>> rows = new java.util.ArrayList<>();
        if (page1.getList() != null) {
            for (User u : page1.getList()) {
                rows.add(toUserRow(u));
            }
        }
        Page<Map<String, Object>> out = new Page<>();
        out.setPageNo(page1.getPageNo());
        out.setPageSize(page1.getPageSize());
        out.setCount(page1.getCount());
        out.setList(rows);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,out,"成功");
    }

    /** [docs61-2.5 N7] 用户列表行投影：只留 UserManage 列表页用到的字段，目标 ≤300 B/行 */
    private static Map<String, Object> toUserRow(User u) {
        Map<String, Object> row = new java.util.LinkedHashMap<>();
        row.put("id", u.getId());
        row.put("name", u.getName());
        row.put("loginName", u.getLoginName());
        row.put("role", u.getRole());
        row.put("roleStr", u.getRoleStr());
        row.put("mobile", u.getMobile());
        row.put("email", u.getEmail());
        row.put("headUrl", u.getHeadUrl());
        row.put("openId", u.getOpenId());
        row.put("sex", u.getSex());
        row.put("birthday", u.getBirthday());
        row.put("loginTime", u.getLoginTime());
        row.put("createDate", u.getCreateDate());
        row.put("mustChangePassword", u.getMustChangePassword());
        return row;
    }

    /**
     * 获取登录用户信息
     */
    @RequestMapping(value = "getLoginData", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<User> getLoginData(HttpServletRequest request){
        String token = request.getHeader("token");
        String userId = TokenUtils.getUserId(token);
        User user = new User();
        if(StringUtils.isNotBlank(userId)){
            user = userService.get(userId);
        }
        if (user!=null){
            return new ResponseResult(ResponseCodeCanstants.SUCCESS,user,"成功");
        }else{
            return new ResponseResult(ResponseCodeCanstants.FAILED,"失败");
        }
    }

    /**
     *  查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<User>> findAll(User user, HttpServletRequest request, HttpServletResponse response){
        List<User> list = userService.findList(user);
        if(list != null){
            for(User item : list){
                SensitiveUtils.maskContact(item);
            }
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /**
     * 增加或修改用户。
     * [P0-02] 字段白名单：角色只能由管理员走 /user/changeRole 变更；
     * 非管理员只能改本人资料，且登录名/角色/删除标记/微信标识一律从入参剥离。
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(HttpServletRequest request, User user){
        User current = userUtils.getUser(request);
        boolean admin = userUtils.isAdmin(current);
        boolean creating = StringUtils.isBlank(user.getId());
        if (creating && !admin) {
            // 注册一律走 /user/register，普通用户不得直接造账号
            return new ResponseResult("403", null, "无权新增用户，请使用注册接口");
        }
        if (!creating && !admin && !user.getId().equals(current.getId())) {
            return new ResponseResult("403", null, "无权修改他人资料");
        }
        if (!admin) {
            user.setRole(null);
            user.setRoleStr(null);
            user.setLoginName(null);
            user.setOpenId(null);
            user.setDelFlag(null);
            user.setMustChangePassword(null);
        }
        user.setCurrentUser(current);
        userService.save(user);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * [P0-02] 角色变更专用接口：仅管理员可用。
     * 原来角色可以随 /user/save 一起提交，任何登录用户都能把自己改成超管。
     */
    @RequestMapping(value = "changeRole", method = RequestMethod.POST)
    public ResponseResult changeRole(String id, Integer role, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (!userUtils.isAdmin(current)) {
            return new ResponseResult("403", null, "仅管理员可变更角色");
        }
        if (StringUtils.isBlank(id)) {
            return new ResponseResult(ResponseCodeCanstants.BAD_REQUEST, "用户 id 不能为空");
        }
        if (role == null || (role != 0 && role != 1 && role != 2)) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "角色取值只能是 0/1/2");
        }
        if (id.equals(current.getId())) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "不能变更自己的角色");
        }
        User target = userService.get(id);
        if (target == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "用户不存在");
        }
        String roleStr = role == 2 ? "超级管理员" : (role == 1 ? "房东" : "租客");
        User update = new User();
        update.setId(id);
        update.setRole(role);
        update.setRoleStr(roleStr);
        update.setCurrentUser(current);
        userService.update(update);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, "角色已更新为" + roleStr);
    }

    /**
     * 微信小程序修改用户信息(json)。
     * [P0-02] 只允许改本人资料：id 强制取当前登录人，角色/登录名/删除标记一律剥离。
     */
    @RequestMapping(value = "wechatSave", method = RequestMethod.POST)
    public ResponseResult wechatSave(HttpServletRequest request, @RequestBody User user){
        User current = userUtils.getUser(request);
        if (current == null || StringUtils.isBlank(current.getId())) {
            return new ResponseResult("600", null, "未登录或登录已过期");
        }
        user.setId(current.getId());
        user.setRole(null);
        user.setRoleStr(null);
        user.setLoginName(null);
        user.setOpenId(null);
        user.setDelFlag(null);
        user.setCurrentUser(current);
        userService.save(user);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 删除用户。
     * [P0-09] id 为空直接拒绝，避免 mapper 的 1=1 退化成删全表；
     * [P1-07] 仅管理员可删除账号。
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(User user, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (!userUtils.isAdmin(current)) {
            return new ResponseResult("403", null, "仅管理员可删除用户");
        }
        if (user == null || StringUtils.isBlank(user.getId())) {
            return new ResponseResult(ResponseCodeCanstants.BAD_REQUEST, "用户 id 不能为空");
        }
        if (user.getId().equals(current.getId())) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "不能删除当前登录账号");
        }
        user.setCurrentUser(current);
        userService.delete(user);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 上传图片
     */
    @RequestMapping(value = "uploadHead",method = RequestMethod.POST)
    public ResponseResult uploadHead(HttpServletRequest request,MultipartFile file){
        // [P1-04] 收敛到 v2 FileService（白名单/5MB/重编码），不再走无校验的 FileUpLoadUtils
        try {
            java.util.Map<String, Object> uploaded = fileService.upload(file);
            return new ResponseResult(ResponseCodeCanstants.SUCCESS,
                    com.wt.hrentSystem.common.util.LegacyUploadPaths.toLegacy(String.valueOf(uploaded.get("url"))),
                    "上传成功");
        } catch (com.wt.hrentSystem.api.v2.ApiException e) {
            return new ResponseResult("400", null, e.getMessage());
        }
    }

    /**
     * 用戶登录
     */
    @RequestMapping(value = "login",method = RequestMethod.POST)
    public ResponseResult login(User user,HttpServletRequest request){
        // [P1-08] 登录限速：同 IP 5 次/分钟、同账号 10 次锁 15 分钟
        String ip = clientIp(request);
        String loginName = user == null ? null : user.getLoginName();
        String blocked = loginThrottle.check(ip, loginName);
        if (blocked != null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, blocked);
        }
        User queryUser = new User();
        queryUser.setLoginName(loginName);
        User queryUser1 = userService.getByEntity(queryUser);
        if(queryUser1==null){
            loginThrottle.onFailure(ip, loginName);
            // [SEC-ENUM] 原先返回「没有该用户」，与密码错误文案不同，
            // 攻击者可据此批量枚举有效账号；此处与密码错误合并为同一句话术，
            // 并空跑一次 BCrypt，避免「账号不存在」分支响应明显更快形成时间侧信道。
            PasswordUtils.equalize();
            return new ResponseResult(ResponseCodeCanstants.FAILED,"用户名或密码不正确");
        }else{
            try {
                String rawPassword = user.getPassword();
                String stored = queryUser1.getPassword();
                boolean bcryptStored = PasswordUtils.ALGO_BCRYPT.equalsIgnoreCase(queryUser1.getPwdAlgo())
                        || PasswordUtils.looksLikeBcrypt(stored);
                boolean matched = bcryptStored
                        ? PasswordUtils.matchesBcrypt(rawPassword, stored)
                        : MD5Utils.EncoderByMd5(rawPassword).equalsIgnoreCase(stored);
                if(!matched){
                    loginThrottle.onFailure(ip, loginName);
                    // [SEC-ENUM] 与「用户不存在」分支保持完全同一话术，避免通过文案差异枚举账号
                    return new ResponseResult(ResponseCodeCanstants.FAILED,"用户名或密码不正确");
                }
                loginThrottle.onSuccess(loginName);
                User t1 = userService.get("1");
                if(!bcryptStored){
                    // 双哈希：MD5 校验通过后静默升级为 BCrypt，失败不影响本次登录
                    User upgrade = new User();
                    upgrade.setId(queryUser1.getId());
                    upgrade.setPassword(PasswordUtils.encodeBcrypt(rawPassword));
                    upgrade.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
                    upgrade.setUpdateBy(t1);
                    userService.update(upgrade);
                    queryUser1.setPassword(upgrade.getPassword());
                    queryUser1.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
                }
                String token = TokenUtils.sign(queryUser1);
                if(token!=null){
                    //登录成功修改用户信息，修改登录时间
                    User updateUser = new User();
                    updateUser.setId(queryUser1.getId());
                    updateUser.setUpdateBy(t1);
                    userService.update(updateUser);
                    return new ResponseResult(ResponseCodeCanstants.SUCCESS,token,"登录成功");
                }
            } catch (NoSuchAlgorithmException e) {
                log.error("[P3-02] 操作异常", e);
            } catch (UnsupportedEncodingException e) {
                log.error("[P3-02] 操作异常", e);
            }
            return new ResponseResult(ResponseCodeCanstants.FAILED,"登录出现错误");
        }
    }

    /**
     * 用户登录，参数为json
     *
     */
    @RequestMapping(value = "loginJson",method = RequestMethod.POST)
    public ResponseResult loginJson(@RequestBody User user,HttpServletRequest request){
        return login(user,request);
    }

    /**
     * 查询个人基本信息的数量
     */
    @RequestMapping(value = "getBaseInfoCount", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getBaseInfoCount(HttpServletRequest request){
        User user = userUtils.getUser(request);
        //返回的结果集
        Map<String,Integer> resultMap = new HashMap<>();
        //我看过的数量
        Integer visited = applyViewService.findCountByUserId(user.getId());
        resultMap.put("visited",visited);
        //我收藏的数量
        Integer collection = collectionService.findCountByUserId(user.getId());
        resultMap.put("collection",collection);
        //我正在租的数量
        Integer myRent = houseRentingService.getCountByUserId(user.getId());
        resultMap.put("myRent",myRent);
        //我的房源数量
        Integer myHouse = houseResourceService.getCountByUserId(user.getId());
        resultMap.put("myHouse",myHouse);
        //我的消息数量
        Integer messageCount = messageService.getCountByUserId(user.getId());
        resultMap.put("messageCount",messageCount);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,resultMap,"查询成功");
    }

    /**
     * [P1-08][SEC-08] 取真实客户端 IP。
     * 统一走 ClientIpResolver：仅可信代理后才解析 X-Forwarded-For，直连伪造 XFF 不改变限流桶。
     */
    private String clientIp(HttpServletRequest request) {
        return clientIpResolver.resolve(request);
    }

    /**
     * [P1-08] 自助改密：校验原密码 -> 新密码强度 -> 清零 must_change_password。
     * 不经过 user/save，避免被字段白名单剥离 password 后「改了等于没改」。
     */
    @RequestMapping(value = "changePassword", method = RequestMethod.POST)
    public ResponseResult changePassword(String oldPassword, String newPassword, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (current == null || StringUtils.isBlank(current.getId())) {
            return new ResponseResult("600", null, "未登录或登录已过期");
        }
        if (StringUtils.isBlank(oldPassword) || StringUtils.isBlank(newPassword)) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "原密码和新密码不能为空");
        }
        if (newPassword.length() < 8) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "新密码至少 8 位");
        }
        if (newPassword.equals(oldPassword)) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "新密码不能与原密码相同");
        }
        User db = userService.get(current.getId());
        if (db == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "用户不存在");
        }
        boolean matched;
        try {
            boolean bcryptStored = PasswordUtils.ALGO_BCRYPT.equalsIgnoreCase(db.getPwdAlgo())
                    || PasswordUtils.looksLikeBcrypt(db.getPassword());
            matched = bcryptStored
                    ? PasswordUtils.matchesBcrypt(oldPassword, db.getPassword())
                    : MD5Utils.EncoderByMd5(oldPassword).equalsIgnoreCase(db.getPassword());
        } catch (Exception e) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "密码校验失败");
        }
        if (!matched) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "原密码不正确");
        }
        User update = new User();
        update.setId(current.getId());
        update.setPassword(PasswordUtils.encodeBcrypt(newPassword));
        update.setPwdAlgo(PasswordUtils.ALGO_BCRYPT);
        update.setMustChangePassword(0);
        update.setCurrentUser(current);
        userService.update(update);
        // [SEC-12] 改密成功即吊销该用户全部旧 token（含当前 token），前端引导重新登录
        boolean revoked = tokenBlacklistService.revokeAllOfUser(current.getId());
        if (!revoked) {
            log.warn("[SEC-12] 改密后用户级吊销写入失败（Redis 不可用），旧 token 可能仍有效 userId={}", current.getId());
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS, "密码已更新，请重新登录");
    }

    /** 列表统一脱敏，避免任何登录用户批量拿到手机号与邮箱 */
    private void maskContact(Page<User> page) {
        if (page == null || page.getList() == null) {
            return;
        }
        for (User item : page.getList()) {
            SensitiveUtils.maskContact(item);
        }
    }

}
